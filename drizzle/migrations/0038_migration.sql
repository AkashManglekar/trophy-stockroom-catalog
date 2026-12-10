-- 0038: Zoho sync scope. Only catalogue lines (a stockroom product: its SKU / Zoho item / mapping)
-- count as stockroom sales and move stock. Other goods lines wait for review; services are never
-- imported (filtered by the sync). Review lines can be split into products, mapped, or dismissed.
alter table public.sales_lines add column if not exists review_status text not null default 'catalogue';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sales_lines_review_status_check') then
    alter table public.sales_lines add constraint sales_lines_review_status_check
      check (review_status in ('catalogue', 'review', 'dismissed', 'resolved'));
  end if;
end $$;
alter table public.sales_lines add column if not exists split_of uuid references public.sales_lines(id) on delete cascade;
create index if not exists sales_lines_review_idx on public.sales_lines (review_status) where review_status <> 'catalogue';

-- Status follows the product link; a reviewer's decision (dismissed / resolved) is kept.
create or replace function public.refresh_review_status(p_line uuid)
returns void language sql security definer set search_path = public as $$
  update sales_lines set review_status = case
      when split_of is not null or product_id is not null then 'catalogue'
      when review_status in ('dismissed', 'resolved') then review_status
      else 'review' end
  where id = p_line;
$$;

create or replace function public.apply_sales(p_docs jsonb, p_source text default 'zoho')
returns jsonb language plpgsql security definer set search_path = public as $function$
declare d jsonb; ln jsonb; v_id uuid; keys text[]; applied int := 0; lines int := 0; x record;
begin
  if not (coalesce(auth.role(),'') = 'service_role' or public.can_publish()) then
    raise exception 'Only people who can publish bills can import sales';
  end if;
  for d in select * from jsonb_array_elements(coalesce(p_docs,'[]'::jsonb)) loop
    keys := '{}';
    for ln in select * from jsonb_array_elements(coalesce(d->'lines','[]'::jsonb)) loop
      lines := lines + 1;
      keys := keys || (ln->>'line_key');
      insert into sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                              zoho_item_id, item_name, sku, qty, rate, amount, updated_at,
                              recorded_by, customer_phone, note, zoho_doc_id)
      values (p_source, d->>'kind', d->>'doc_id', d->>'doc_no', nullif(d->>'date','')::date, d->>'status', d->>'customer',
              ln->>'line_key', nullif(ln->>'item_id',''), ln->>'name', nullif(ln->>'sku',''),
              coalesce((ln->>'qty')::numeric,0), nullif(ln->>'rate','')::numeric, nullif(ln->>'amount','')::numeric, now(),
              nullif(d->>'recorded_by',''), nullif(d->>'phone',''), nullif(d->>'note',''), nullif(d->>'zoho_id',''))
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
      -- A split line follows its invoice's status (paid, void…).
      update sales_lines c set doc_status = d->>'status', doc_date = nullif(d->>'date','')::date,
        customer = d->>'customer', updated_at = now()
       where c.split_of = v_id;
      for x in select id from sales_lines where split_of = v_id loop
        applied := applied + abs(public.apply_sale_line(x.id));
      end loop;
    end loop;
    for x in select id from sales_lines where source = p_source and doc_kind = d->>'kind' and doc_id = d->>'doc_id'
             and split_of is null and not (line_key = any(keys)) loop
      update sales_lines set qty = 0, updated_at = now() where id = x.id;
      applied := applied + abs(public.apply_sale_line(x.id));
      -- The invoice line is gone in Zoho: its split parts go too.
      update sales_lines set qty = 0, updated_at = now() where split_of = x.id;
      for v_id in select id from sales_lines where split_of = x.id loop
        applied := applied + abs(public.apply_sale_line(v_id));
      end loop;
    end loop;
  end loop;
  return jsonb_build_object('lines', lines, 'units_applied', applied,
    'unmatched', (select count(*) from sales_lines where review_status = 'review' and qty <> 0));
end $function$;

create or replace function public.map_sale_item(p_key text, p_product uuid)
returns integer language plpgsql security definer set search_path = public as $function$
declare x record; n int := 0;
begin
  if not public.can_publish() then raise exception 'Only people who can publish bills can map items'; end if;
  insert into zoho_item_map(zoho_key, product_id) values (p_key, p_product)
  on conflict (zoho_key) do update set product_id = excluded.product_id;
  for x in select id from sales_lines where product_id is null and split_of is null
           and review_status in ('review', 'dismissed')
           and (('i:' || zoho_item_id) = p_key or ('n:' || lower(trim(item_name))) = p_key) loop
    perform public.apply_sale_line(x.id);
    update sales_lines set review_status = 'review' where id = x.id and review_status = 'dismissed';
    perform public.refresh_review_status(x.id);
    n := n + 1;
  end loop;
  return n;
end $function$;

-- Split a review line into stockroom products: each part takes its stock out; the invoice line
-- is marked resolved. Amount is shared in proportion to quantity.
create or replace function public.split_sale_line(p_line uuid, p_parts jsonb)
returns integer language plpgsql security definer set search_path = public as $function$
declare s record; pt jsonb; i int := 0; v_id uuid; v_total numeric := 0; moved int := 0;
begin
  if not public.can_publish() then raise exception 'Only people who can publish bills can split sales'; end if;
  select * into s from sales_lines where id = p_line for update;
  if s.id is null then raise exception 'Line not found'; end if;
  if s.split_of is not null or s.product_id is not null then raise exception 'This line is already a stockroom product'; end if;
  if exists (select 1 from sales_lines where split_of = p_line) then raise exception 'Already split — undo first'; end if;
  for pt in select * from jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) loop
    if coalesce((pt->>'qty')::numeric, 0) <= 0 then raise exception 'Each part needs a quantity'; end if;
    v_total := v_total + (pt->>'qty')::numeric;
  end loop;
  if v_total <= 0 then raise exception 'Add at least one product'; end if;
  for pt in select * from jsonb_array_elements(p_parts) loop
    i := i + 1;
    insert into sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                            item_name, sku, product_id, qty, rate, amount, updated_at, recorded_by,
                            customer_phone, note, zoho_doc_id, split_of, review_status)
    select s.source, s.doc_kind, s.doc_id, s.doc_no, s.doc_date, s.doc_status, s.customer,
           s.line_key || '#split' || i, p.friendly_name, p.code, p.id, (pt->>'qty')::numeric,
           case when s.qty <> 0 then round(coalesce(s.amount, 0) / s.qty, 2) else s.rate end,
           round(coalesce(s.amount, 0) * (pt->>'qty')::numeric / v_total, 2), now(),
           (select email from user_roles where user_id = auth.uid()), s.customer_phone, s.note, s.zoho_doc_id,
           s.id, 'catalogue'
      from products p where p.id = (pt->>'product_id')::uuid
    returning id into v_id;
    if v_id is null then raise exception 'Product not found'; end if;
    moved := moved + abs(public.apply_sale_line(v_id));
  end loop;
  update sales_lines set review_status = 'resolved', updated_at = now() where id = p_line;
  return moved;
end $function$;

create or replace function public.unsplit_sale_line(p_line uuid)
returns integer language plpgsql security definer set search_path = public as $function$
declare x record; moved int := 0;
begin
  if not public.can_publish() then raise exception 'Only people who can publish bills can change sales'; end if;
  for x in select id from sales_lines where split_of = p_line loop
    update sales_lines set qty = 0 where id = x.id;
    moved := moved + abs(public.apply_sale_line(x.id));
  end loop;
  delete from sales_lines where split_of = p_line;
  update sales_lines set review_status = 'review', updated_at = now() where id = p_line;
  return moved;
end $function$;

create or replace function public.set_review_status(p_lines uuid[], p_status text)
returns integer language plpgsql security definer set search_path = public as $function$
declare n int;
begin
  if not public.can_publish() then raise exception 'Only people who can publish bills can review sales'; end if;
  if p_status not in ('review', 'dismissed') then raise exception 'Unknown status'; end if;
  update sales_lines set review_status = p_status, updated_at = now()
   where id = any(p_lines) and product_id is null and split_of is null
     and review_status in ('review', 'dismissed');
  get diagnostics n = row_count;
  return n;
end $function$;

revoke all on function public.split_sale_line(uuid, jsonb) from public, anon;
revoke all on function public.unsplit_sale_line(uuid) from public, anon;
revoke all on function public.set_review_status(uuid[], text) from public, anon;
revoke all on function public.refresh_review_status(uuid) from public, anon;
grant execute on function public.split_sale_line(uuid, jsonb) to authenticated;
grant execute on function public.unsplit_sale_line(uuid) to authenticated;
grant execute on function public.set_review_status(uuid[], text) to authenticated;

-- Existing lines: linked ones stay catalogue, the rest wait for review.
update public.sales_lines set review_status = 'review'
 where product_id is null and split_of is null and review_status = 'catalogue';
