-- Zoho edits to an invoice that was already qualified (or ignored) are carried over on sync
-- whenever the change is unambiguous; only what can't be worked out goes back to "changed in Zoho".
alter table public.sale_qualifications add column if not exists auto_updated_at timestamptz;
--> statement-breakpoint
alter table public.sale_qualifications add column if not exists auto_note text;
--> statement-breakpoint
-- Bring one Zoho invoice line's qualified parts in line with the line as Zoho now has it.
-- p_old_qty: the line's qty before this sync. Returns true when handled, false when a person
-- has to qualify the line again.
create or replace function public.reconcile_zoho_line(p_line uuid, p_old_qty numeric, p_qstatus text)
returns boolean language plpgsql security definer set search_path = public as $function$
declare o record; n int; f numeric; prod uuid; tot numeric; qsum numeric; acc numeric := 0; i int := 0; x record; amt numeric;
begin
  select * into o from sales_lines where id = p_line and split_of is null;
  if o.id is null then return true; end if;
  if o.review_status = 'dismissed' then return true; end if; -- ignored line: nothing counts from it
  select count(*) into n from sales_lines where split_of = p_line;
  if n = 0 then
    if coalesce(o.qty, 0) = 0 then return true; end if;
    -- Ignored invoice, or the same item was ignored elsewhere on it → ignore this line too.
    if p_qstatus = 'excluded' or exists (
         select 1 from sales_lines r where r.source = o.source and r.doc_kind = o.doc_kind and r.doc_id = o.doc_id
           and r.split_of is null and r.id <> o.id and r.review_status = 'dismissed'
           and (r.zoho_item_id = o.zoho_item_id or lower(trim(r.item_name)) = lower(trim(o.item_name)))) then
      update sales_lines set review_status = 'dismissed', updated_at = now() where id = p_line;
      return true;
    end if;
    -- A product this Zoho item is known as (remembered link, or the same item qualified on this invoice).
    prod := coalesce(o.product_id, (
      select p.product_id from sales_lines r join sales_lines p on p.split_of = r.id
       where r.source = o.source and r.doc_kind = o.doc_kind and r.doc_id = o.doc_id and r.id <> o.id
         and r.zoho_item_id = o.zoho_item_id and p.product_id is not null
         and (select count(*) from sales_lines c where c.split_of = r.id) = 1
       limit 1));
    if prod is null then return false; end if;
    insert into sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                            item_name, sku, product_id, qty, rate, amount, updated_at, recorded_by,
                            customer_phone, note, zoho_doc_id, split_of, review_status, qualified, stock_mode)
    select o.source, o.doc_kind, o.doc_id, o.doc_no, o.doc_date, o.doc_status, o.customer,
           o.line_key || '#q' || substr(md5(random()::text), 1, 8), pr.friendly_name, pr.code, pr.id,
           o.qty, round(coalesce(o.amount, 0) / o.qty, 2), round(coalesce(o.amount, 0), 2), now(), 'zoho-sync',
           o.customer_phone, o.note, o.zoho_doc_id, o.id, 'catalogue', true, 'reduce'
      from products pr where pr.id = prod;
    update sales_lines set review_status = 'resolved', updated_at = now() where id = p_line;
    return true;
  end if;
  -- Qty changed: scale every part, but only when each still comes out a whole number.
  if o.qty is distinct from p_old_qty then
    if coalesce(p_old_qty, 0) = 0 then return false; end if;
    f := coalesce(o.qty, 0) / p_old_qty;
    if exists (select 1 from sales_lines where split_of = p_line and qty * f <> round(qty * f)) then return false; end if;
    update sales_lines set qty = round(qty * f), updated_at = now() where split_of = p_line;
  end if;
  -- Amount: share the line's amount across its parts as before (by amount, else by qty).
  select sum(amount), sum(qty) into tot, qsum from sales_lines where split_of = p_line;
  for x in select id, qty, amount from sales_lines where split_of = p_line order by id loop
    i := i + 1;
    if i = n then amt := round(coalesce(o.amount, 0) - acc, 2);
    elsif coalesce(tot, 0) > 0 then amt := round(coalesce(o.amount, 0) * coalesce(x.amount, 0) / tot, 2);
    elsif coalesce(qsum, 0) > 0 then amt := round(coalesce(o.amount, 0) * x.qty / qsum, 2);
    else amt := round(coalesce(o.amount, 0) / n, 2);
    end if;
    acc := acc + amt;
    update sales_lines set amount = amt, rate = case when qty > 0 then round(amt / qty, 2) else rate end,
           updated_at = now()
     where id = x.id;
  end loop;
  return true;
end $function$;
--> statement-breakpoint
create or replace function public.apply_sales(p_docs jsonb, p_source text default 'zoho')
returns jsonb language plpgsql security definer set search_path = public as $function$
declare d jsonb; ln jsonb; v_id uuid; keys text[]; applied int := 0; lines int := 0; x record;
        old record; changed boolean; line_changed boolean; unresolved boolean; qs text; notes text[];
        was_new boolean; old_qty numeric; old_item text;
begin
  if not (coalesce(auth.role(),'') = 'service_role' or public.can_publish()) then
    raise exception 'Only people who can publish bills can import sales';
  end if;
  for d in select * from jsonb_array_elements(coalesce(p_docs,'[]'::jsonb)) loop
    keys := '{}';
    changed := false;
    unresolved := false;
    notes := '{}';
    qs := null;
    if p_source <> 'app' then
      select status into qs from sale_qualifications
       where source = p_source and doc_kind = d->>'kind' and doc_id = d->>'doc_id';
    end if;
    for ln in select * from jsonb_array_elements(coalesce(d->'lines','[]'::jsonb)) loop
      lines := lines + 1;
      keys := keys || (ln->>'line_key');
      line_changed := false;
      select qty, amount, zoho_item_id into old from sales_lines
       where source = p_source and doc_kind = d->>'kind' and doc_id = d->>'doc_id' and line_key = ln->>'line_key';
      was_new := not found;
      old_qty := case when was_new then null else old.qty end;
      old_item := case when was_new then null else old.zoho_item_id end;
      if was_new then
        line_changed := true;
        notes := notes || ('added ' || coalesce(ln->>'name', 'a line') || ' ×' || coalesce(ln->>'qty', '0'));
      elsif old.qty is distinct from coalesce((ln->>'qty')::numeric, 0)
         or old.amount is distinct from nullif(ln->>'amount','')::numeric
         or old.zoho_item_id is distinct from nullif(ln->>'item_id','') then
        line_changed := true;
        notes := notes || (coalesce(ln->>'name', 'a line') ||
          case when old.qty is distinct from coalesce((ln->>'qty')::numeric, 0)
               then ' qty ' || trim(to_char(old.qty, 'FM999999990.##')) || '→' || coalesce(ln->>'qty', '0') else '' end ||
          case when old.amount is distinct from nullif(ln->>'amount','')::numeric
               then ' ₹' || trim(to_char(coalesce(old.amount, 0), 'FM99999999990.##')) || '→₹' || coalesce(ln->>'amount', '0') else '' end ||
          case when old.zoho_item_id is distinct from nullif(ln->>'item_id','') then ' (item changed)' else '' end);
      end if;
      changed := changed or line_changed;
      insert into sales_lines(source, doc_kind, doc_id, doc_no, doc_date, doc_status, customer, line_key,
                              zoho_item_id, item_name, sku, qty, rate, amount, updated_at,
                              recorded_by, customer_phone, note, zoho_doc_id, qualified, gst)
      values (p_source, d->>'kind', d->>'doc_id', d->>'doc_no', nullif(d->>'date','')::date, d->>'status', d->>'customer',
              ln->>'line_key', nullif(ln->>'item_id',''), ln->>'name', nullif(ln->>'sku',''),
              coalesce((ln->>'qty')::numeric,0), nullif(ln->>'rate','')::numeric, nullif(ln->>'amount','')::numeric, now(),
              nullif(d->>'recorded_by',''), nullif(d->>'phone',''), nullif(d->>'note',''), nullif(d->>'zoho_id',''),
              p_source = 'app', nullif(ln->>'gst','')::numeric)
      on conflict (source, doc_kind, doc_id, line_key) do update set
        doc_no = excluded.doc_no, doc_date = excluded.doc_date, doc_status = excluded.doc_status, customer = excluded.customer,
        zoho_item_id = excluded.zoho_item_id, item_name = excluded.item_name, sku = excluded.sku,
        qty = excluded.qty, rate = excluded.rate, amount = excluded.amount, updated_at = now(),
        recorded_by = coalesce(sales_lines.recorded_by, excluded.recorded_by),
        customer_phone = coalesce(excluded.customer_phone, sales_lines.customer_phone),
        note = coalesce(excluded.note, sales_lines.note),
        zoho_doc_id = coalesce(excluded.zoho_doc_id, sales_lines.zoho_doc_id),
        gst = coalesce(excluded.gst, sales_lines.gst)
      returning id into v_id;
      applied := applied + abs(public.apply_sale_line(v_id));
      perform public.refresh_review_status(v_id);
      -- Carry the edit over to what was qualified (item swaps always need a person).
      if line_changed and qs in ('qualified', 'excluded', 'changed') then
        if not was_new and old_item is distinct from nullif(ln->>'item_id','')
           and exists (select 1 from sales_lines where split_of = v_id) then
          unresolved := true;
        elsif not public.reconcile_zoho_line(v_id, old_qty,
                                             case when qs = 'changed' then 'qualified' else qs end) then
          unresolved := true;
        end if;
      end if;
      update sales_lines c set doc_status = d->>'status', doc_date = nullif(d->>'date','')::date,
        customer = d->>'customer', updated_at = now()
       where c.split_of = v_id;
      for x in select id from sales_lines where split_of = v_id loop
        applied := applied + abs(public.apply_sale_line(x.id));
      end loop;
    end loop;
    for x in select id, item_name from sales_lines where source = p_source and doc_kind = d->>'kind' and doc_id = d->>'doc_id'
             and split_of is null and not (line_key = any(keys)) and qty <> 0 loop
      changed := true;
      notes := notes || ('removed ' || coalesce(x.item_name, 'a line'));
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
        status = case
          when not changed or sale_qualifications.status not in ('qualified', 'excluded', 'changed')
            then sale_qualifications.status
          when unresolved then 'changed'
          when sale_qualifications.status <> 'changed' then sale_qualifications.status
          -- was flagged before; everything now lines up again
          when exists (select 1 from sales_lines s where s.source = p_source and s.doc_kind = d->>'kind'
                        and s.doc_id = d->>'doc_id' and s.split_of is not null and s.qualified) then 'qualified'
          else 'excluded' end,
        auto_updated_at = case when changed and not unresolved
                                and sale_qualifications.status in ('qualified', 'excluded', 'changed')
                               then now() else sale_qualifications.auto_updated_at end,
        auto_note = case when changed and sale_qualifications.status in ('qualified', 'excluded', 'changed')
                         then left(array_to_string(notes, ' · '), 500) else sale_qualifications.auto_note end,
        updated_at = case when changed then now() else sale_qualifications.updated_at end;
    end if;
  end loop;
  return jsonb_build_object('lines', lines, 'units_applied', applied,
    'unmatched', (select count(*) from sale_qualifications where status in ('pending', 'changed')));
end $function$;
--> statement-breakpoint
-- Invoices already flagged: settle the ones whose new lines can be worked out now.
do $$
declare q record; l record; ok boolean; moved int;
begin
  for q in select * from sale_qualifications where status = 'changed' loop
    ok := true;
    for l in select id, qty from sales_lines where source = q.source and doc_kind = q.doc_kind and doc_id = q.doc_id
             and split_of is null loop
      if not public.reconcile_zoho_line(l.id, l.qty,
           case when exists (select 1 from sales_lines s where s.source = q.source and s.doc_kind = q.doc_kind
                              and s.doc_id = q.doc_id and s.split_of is not null and s.qualified)
                then 'qualified' else 'excluded' end) then
        ok := false;
      end if;
    end loop;
    for l in select id from sales_lines where source = q.source and doc_kind = q.doc_kind and doc_id = q.doc_id
             and split_of is not null loop
      moved := public.apply_sale_line(l.id);
    end loop;
    if ok then
      update sale_qualifications set
        status = case when exists (select 1 from sales_lines s where s.source = q.source and s.doc_kind = q.doc_kind
                                    and s.doc_id = q.doc_id and s.split_of is not null and s.qualified)
                      then 'qualified' else 'excluded' end,
        auto_updated_at = now(), auto_note = coalesce(auto_note, 'Zoho edit carried over'), updated_at = now()
       where source = q.source and doc_kind = q.doc_kind and doc_id = q.doc_id;
    end if;
  end loop;
end $$;
