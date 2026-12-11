-- GST % per sale line (optional override; null = the product's GST).
alter table public.sales_lines add column if not exists gst numeric;
--> statement-breakpoint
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
