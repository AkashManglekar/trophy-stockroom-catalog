-- 0039: qualify every Zoho invoice / credit note by hand before it counts.
-- Zoho lines themselves never move stock or count as revenue any more. Qualifying an invoice turns
-- each line into "parts" (split_of = the Zoho line): product, quantity, amount, and whether stock
-- still has to come off ('reduce') or already did ('already'). Only qualified parts count. Sales
-- recorded here count straight away; when their Zoho invoice is qualified they are linked
-- ('merged') so the sale isn't counted twice — their stock stays as it is.

create table if not exists public.sale_qualifications (
  source text not null,
  doc_kind text not null,
  doc_id text not null,
  status text not null default 'pending' check (status in ('pending', 'qualified', 'excluded', 'changed')),
  reason text,
  linked_doc text,
  qualified_by_email text,
  qualified_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (source, doc_kind, doc_id)
);
alter table public.sale_qualifications enable row level security;
drop policy if exists "members read qualifications" on public.sale_qualifications;
create policy "members read qualifications" on public.sale_qualifications for select to authenticated
  using ((select public.is_member()));
grant select on public.sale_qualifications to authenticated;

alter table public.sales_lines add column if not exists qualified boolean not null default false;
alter table public.sales_lines add column if not exists stock_mode text not null default 'reduce';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_lines_stock_mode_check') then
    alter table public.sales_lines add constraint sales_lines_stock_mode_check check (stock_mode in ('reduce', 'already'));
  end if;
  alter table public.sales_lines drop constraint if exists sales_lines_review_status_check;
  alter table public.sales_lines add constraint sales_lines_review_status_check
    check (review_status in ('catalogue', 'review', 'dismissed', 'resolved', 'merged'));
end $$;

-- Stock rules.
--  Sales recorded here: as before.
--  Zoho line as synced: never moves stock.
--  Qualified part: void / draft invoice → back to 0; 'already' → 0; else -qty (invoice) / +qty (credit).
--  Part not (yet) qualified: left as it is.
create or replace function public.apply_sale_line(p_line uuid)
returns integer language plpgsql security definer set search_path = public as $function$
declare s record; v_want int; v_delta int; v_active boolean;
begin
  select * into s from sales_lines where id = p_line for update;
  if s.id is null then return 0; end if;
  if s.product_id is null and s.split_of is null then
    update sales_lines set product_id = public.resolve_sale_product(s.zoho_item_id, s.sku, s.item_name) where id = s.id
      returning * into s;
  end if;
  if s.product_id is null then return 0; end if;
  if s.review_status = 'merged' then return 0; end if; -- linked to its Zoho invoice: stock stays
  v_active := coalesce(s.doc_status, '') not in ('draft', 'void');
  if s.source = 'app' then
    v_want := case when not v_active then 0
                   when s.doc_kind = 'invoice' then -round(s.qty)::int else round(s.qty)::int end;
  elsif s.split_of is null then
    v_want := 0;
  elsif not v_active then
    v_want := 0;
  elsif not s.qualified then
    return 0;
  elsif s.stock_mode = 'already' then
    v_want := 0;
  else
    v_want := case when s.doc_kind = 'invoice' then -round(s.qty)::int else round(s.qty)::int end;
  end if;
  v_delta := v_want - s.applied_qty;
  if v_delta <> 0 then
    update products set stock = stock + v_delta, updated_at = now() where id = s.product_id;
    insert into adjustments(product_id, qty, reason, note, created_by_email)
    values (s.product_id, v_delta,
      case when s.source = 'app' and v_delta < 0 then 'Sale'
           when s.source = 'app' then 'Sale cancelled / moved to Zoho'
           when s.doc_kind = 'invoice' and v_delta < 0 then 'Sale (Zoho)'
           when s.doc_kind = 'credit' and v_delta > 0 then 'Return (Zoho credit note)'
           else 'Zoho correction' end,
      coalesce(s.doc_no, s.doc_id) || coalesce(' · ' || s.customer, ''), coalesce(s.recorded_by, 'zoho-sync'));
    update sales_lines set applied_qty = v_want, updated_at = now() where id = s.id;
  end if;
  return v_delta;
end $function$;

create or replace function public.refresh_review_status(p_line uuid)
returns void language sql security definer set search_path = public as $$
  update sales_lines set review_status = case
      when review_status in ('dismissed', 'resolved', 'merged') then review_status
      when split_of is not null or product_id is not null then 'catalogue'
      else 'review' end
  where id = p_line;
$$;

-- Sync: as 0038, plus every Zoho document gets a qualification row, and a qualified one that
-- changes in Zoho is flagged 'changed' (its parts keep counting until re-qualified).
create or replace function public.apply_sales(p_docs jsonb, p_source text default 'zoho')
returns jsonb language plpgsql security definer set search_path = public as $function$
declare d jsonb; ln jsonb; v_id uuid; keys text[]; applied int := 0; lines int := 0; x record;
        old record; changed boolean;
begin
  if not (coalesce(auth.role(),'') = 'service_role' or public.can_publish()) then
    raise exception 'Only people who can publish bills can import sales';
  end if;
  for d in select * from jsonb_array_elements(coalesce(p_docs,'[]'::jsonb)) loop
    keys := '{}';
    changed := false;
    for ln in select * from jsonb_array_elements(coalesce(d->'lines','[]'::jsonb)) loop
      lines := lines + 1;
      keys := keys || (ln->>'line_key');
      select qty, amount, zoho_item_id into old from sales_lines
       where source = p_source and doc_kind = d->>'kind' and doc_id = d->>'doc_id' and line_key = ln->>'line_key';
      if not found then changed := true;
      elsif old.qty is distinct from coalesce((ln->>'qty')::numeric, 0)
         or old.amount is distinct from nullif(ln->>'amount','')::numeric
         or old.zoho_item_id is distinct from nullif(ln->>'item_id','') then changed := true;
      end if;
      insert into sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                              zoho_item_id, item_name, sku, qty, rate, amount, updated_at,
                              recorded_by, customer_phone, note, zoho_doc_id, qualified)
      values (p_source, d->>'kind', d->>'doc_id', d->>'doc_no', nullif(d->>'date','')::date, d->>'status', d->>'customer',
              ln->>'line_key', nullif(ln->>'item_id',''), ln->>'name', nullif(ln->>'sku',''),
              coalesce((ln->>'qty')::numeric,0), nullif(ln->>'rate','')::numeric, nullif(ln->>'amount','')::numeric, now(),
              nullif(d->>'recorded_by',''), nullif(d->>'phone',''), nullif(d->>'note',''), nullif(d->>'zoho_id',''),
              p_source = 'app')
      on conflict (source, doc_kind, doc_id, line_key) do update set
        doc_no = excluded.doc_no, doc_date = excluded.doc_date, doc_status = excluded.doc_status, customer = excluded.customer,
        zoho_item_id = excluded.zoho_item_id, item_name = excluded.item_name, sku = excluded.sku,
        qty = excluded.qty, rate = excluded.rate, amount = excluded.amount, updated_at = now(),
        recorded_by = coalesce(sales_lines.recorded_by, excluded.recorded_by),
        customer_phone = coalesce(excluded.customer_phone, sales_lines.customer_phone),
        note = coalesce(excluded.note, sales_lines.note),
        zoho_doc_id = coalesce(excluded.zoho_doc_id, sales_lines.zoho_doc_id)
      returning id into v_id;
      applied := applied + abs(public.apply_sale_line(v_id));
      perform public.refresh_review_status(v_id);
      update sales_lines c set doc_status = d->>'status', doc_date = nullif(d->>'date','')::date,
        customer = d->>'customer', updated_at = now()
       where c.split_of = v_id;
      for x in select id from sales_lines where split_of = v_id loop
        applied := applied + abs(public.apply_sale_line(x.id));
      end loop;
    end loop;
    for x in select id from sales_lines where source = p_source and doc_kind = d->>'kind' and doc_id = d->>'doc_id'
             and split_of is null and not (line_key = any(keys)) and qty <> 0 loop
      changed := true;
      update sales_lines set qty = 0, updated_at = now() where id = x.id;
      applied := applied + abs(public.apply_sale_line(x.id));
      update sales_lines set qty = 0, updated_at = now() where split_of = x.id;
      for v_id in select id from sales_lines where split_of = x.id loop
        applied := applied + abs(public.apply_sale_line(v_id));
      end loop;
    end loop;
    if p_source <> 'app' then
      insert into sale_qualifications(source, doc_kind, doc_id) values (p_source, d->>'kind', d->>'doc_id')
      on conflict (source, doc_kind, doc_id) do update set
        status = case when changed and sale_qualifications.status in ('qualified', 'excluded') then 'changed'
                      else sale_qualifications.status end,
        updated_at = case when changed then now() else sale_qualifications.updated_at end;
    end if;
  end loop;
  return jsonb_build_object('lines', lines, 'units_applied', applied,
    'unmatched', (select count(*) from sale_qualifications where status in ('pending', 'changed')));
end $function$;

-- Qualify one Zoho document.
-- p_lines: [{ line_id, exclude: bool, parts: [{ part_id?, product_id, qty, amount, stock_mode }] }]
-- p_link: a sale recorded here that this invoice is (its lines become 'merged').
create or replace function public.qualify_sale_doc(
  p_source text, p_kind text, p_doc text, p_lines jsonb, p_reason text default null, p_link text default null)
returns integer language plpgsql security definer set search_path = public as $function$
declare ln jsonb; pt jsonb; o record; v_id uuid; moved int := 0; i int; keep uuid[]; v_email text; x record;
begin
  if not public.is_owner_or_admin() then raise exception 'Only the Super Admin or an Admin can qualify invoices'; end if;
  select email into v_email from user_roles where user_id = auth.uid();
  for ln in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into o from sales_lines where id = (ln->>'line_id')::uuid and source = p_source
       and doc_kind = p_kind and doc_id = p_doc and split_of is null for update;
    if o.id is null then raise exception 'Line not on this invoice'; end if;
    keep := '{}';
    if not coalesce((ln->>'exclude')::boolean, false) then
      i := 0;
      for pt in select * from jsonb_array_elements(coalesce(ln->'parts', '[]'::jsonb)) loop
        i := i + 1;
        if coalesce((pt->>'qty')::numeric, 0) <= 0 then raise exception 'Each product needs a quantity'; end if;
        if (pt->>'product_id') is null then raise exception 'Pick a product for every part'; end if;
        v_id := nullif(pt->>'part_id', '')::uuid;
        if v_id is not null and exists (select 1 from sales_lines where id = v_id and split_of = o.id) then
          update sales_lines p set product_id = (pt->>'product_id')::uuid, qty = (pt->>'qty')::numeric,
              amount = round(coalesce((pt->>'amount')::numeric, 0), 2),
              rate = round(coalesce((pt->>'amount')::numeric, 0) / (pt->>'qty')::numeric, 2),
              stock_mode = coalesce(pt->>'stock_mode', 'reduce'), qualified = true, review_status = 'catalogue',
              item_name = pr.friendly_name, sku = pr.code, updated_at = now()
            from products pr where p.id = v_id and pr.id = (pt->>'product_id')::uuid;
        else
          insert into sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                                  item_name, sku, product_id, qty, rate, amount, updated_at, recorded_by,
                                  customer_phone, note, zoho_doc_id, split_of, review_status, qualified, stock_mode)
          select o.source, o.doc_kind, o.doc_id, o.doc_no, o.doc_date, o.doc_status, o.customer,
                 o.line_key || '#q' || substr(md5(random()::text), 1, 8), pr.friendly_name, pr.code, pr.id,
                 (pt->>'qty')::numeric, round(coalesce((pt->>'amount')::numeric, 0) / (pt->>'qty')::numeric, 2),
                 round(coalesce((pt->>'amount')::numeric, 0), 2), now(), v_email, o.customer_phone, o.note,
                 o.zoho_doc_id, o.id, 'catalogue', true, coalesce(pt->>'stock_mode', 'reduce')
            from products pr where pr.id = (pt->>'product_id')::uuid
          returning id into v_id;
          if v_id is null then raise exception 'Product not found'; end if;
        end if;
        keep := keep || v_id;
        moved := moved + abs(public.apply_sale_line(v_id));
      end loop;
    end if;
    -- Parts no longer wanted: give their stock back, then remove them.
    for x in select id from sales_lines where split_of = o.id and not (id = any(keep)) loop
      update sales_lines set qty = 0 where id = x.id;
      moved := moved + abs(public.apply_sale_line(x.id));
      delete from sales_lines where id = x.id;
    end loop;
    update sales_lines set review_status = case when coalesce((ln->>'exclude')::boolean, false) or cardinality(keep) = 0
                                                 then 'dismissed' else 'resolved' end, updated_at = now()
     where id = o.id;
  end loop;
  if p_link is not null then
    update sales_lines set review_status = 'merged', qualified = false, note = coalesce(note, '') ||
           case when coalesce(note, '') = '' then '' else ' · ' end || 'Invoiced in Zoho as ' || p_doc, updated_at = now()
     where source = 'app' and doc_id = p_link and review_status <> 'merged';
  end if;
  insert into sale_qualifications(source, doc_kind, doc_id, status, reason, linked_doc, qualified_by_email, qualified_at, updated_at)
  values (p_source, p_kind, p_doc,
          case when exists (select 1 from sales_lines where source = p_source and doc_kind = p_kind and doc_id = p_doc
                              and split_of is not null and qualified) then 'qualified' else 'excluded' end,
          nullif(trim(coalesce(p_reason, '')), ''), p_link, v_email, now(), now())
  on conflict (source, doc_kind, doc_id) do update set status = excluded.status, reason = excluded.reason,
    linked_doc = excluded.linked_doc, qualified_by_email = excluded.qualified_by_email,
    qualified_at = excluded.qualified_at, updated_at = now();
  return moved;
end $function$;

-- Undo: parts go (stock given back), linked sale recorded here counts again, back to pending.
create or replace function public.unqualify_sale_doc(p_source text, p_kind text, p_doc text)
returns integer language plpgsql security definer set search_path = public as $function$
declare x record; moved int := 0; q record;
begin
  if not public.is_owner_or_admin() then raise exception 'Only the Super Admin or an Admin can change qualified invoices'; end if;
  select * into q from sale_qualifications where source = p_source and doc_kind = p_kind and doc_id = p_doc;
  for x in select id from sales_lines where source = p_source and doc_kind = p_kind and doc_id = p_doc and split_of is not null loop
    update sales_lines set qty = 0 where id = x.id;
    moved := moved + abs(public.apply_sale_line(x.id));
    delete from sales_lines where id = x.id;
  end loop;
  update sales_lines set review_status = 'review', updated_at = now()
   where source = p_source and doc_kind = p_kind and doc_id = p_doc and split_of is null;
  for x in select id from sales_lines where source = p_source and doc_kind = p_kind and doc_id = p_doc and split_of is null loop
    perform public.refresh_review_status(x.id);
  end loop;
  if q.linked_doc is not null then
    update sales_lines set review_status = 'catalogue', qualified = true, updated_at = now()
     where source = 'app' and doc_id = q.linked_doc and review_status = 'merged';
  end if;
  update sale_qualifications set status = 'pending', reason = null, linked_doc = null,
    qualified_by_email = null, qualified_at = null, updated_at = now()
   where source = p_source and doc_kind = p_kind and doc_id = p_doc;
  return moved;
end $function$;

revoke all on function public.qualify_sale_doc(text, text, text, jsonb, text, text) from public, anon;
revoke all on function public.unqualify_sale_doc(text, text, text) from public, anon;
grant execute on function public.qualify_sale_doc(text, text, text, jsonb, text, text) to authenticated;
grant execute on function public.unqualify_sale_doc(text, text, text) to authenticated;

-- ---- Existing data ----
-- Sales recorded here count.
update public.sales_lines set qualified = true where source = 'app' and review_status <> 'merged';
-- Zoho lines whose stock an earlier sync already took: that stock moves onto a qualified part
-- (no stock change), so nothing is reduced twice.
insert into public.sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                               item_name, sku, product_id, qty, rate, amount, applied_qty, updated_at, recorded_by,
                               customer_phone, note, zoho_doc_id, split_of, review_status, qualified, stock_mode)
select s.source, s.doc_kind, s.doc_id, s.doc_no, s.doc_date, s.doc_status, s.customer, s.line_key || '#q0',
       p.friendly_name, p.code, s.product_id, s.qty, s.rate, s.amount, s.applied_qty, now(), s.recorded_by,
       s.customer_phone, s.note, s.zoho_doc_id, s.id, 'catalogue', true, 'reduce'
  from public.sales_lines s join public.products p on p.id = s.product_id
 where s.source <> 'app' and s.split_of is null and s.applied_qty <> 0
   and not exists (select 1 from public.sales_lines c where c.split_of = s.id);
update public.sales_lines set applied_qty = 0, review_status = 'resolved'
 where source <> 'app' and split_of is null and applied_qty <> 0;
-- Earlier review splits count as qualified parts.
update public.sales_lines set qualified = true where split_of is not null;
-- Every Zoho document needs qualifying (those already partly taken stay pending with their parts).
insert into public.sale_qualifications(source, doc_kind, doc_id)
select distinct source, doc_kind, doc_id from public.sales_lines where source <> 'app'
on conflict do nothing;
