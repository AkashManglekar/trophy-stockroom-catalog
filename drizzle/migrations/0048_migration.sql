-- Packaging & Transport: an internal service line for invoices and sales (18% GST, SAC 999651).
-- Price and cost change per order — the price is typed on the sale and the cost is a sale cost.
-- Services never move stock.
insert into public.types(div, code, name, letter, size_unit, uom, hsn, gst, is_service, margin_override)
select 'SV', 'PKT', 'Packaging & Transport', 'T', 'none', 'pcs', '999651', 18, true, null
where not exists (select 1 from public.types where div = 'SV' and code = 'PKT');
--> statement-breakpoint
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
  -- Services (packaging & transport, engraving…) are sold, never stocked.
  if exists (select 1 from products p join types t on t.div = p.div and t.code = p.type
             where p.id = s.product_id and t.is_service) then
    v_want := 0;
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

--> statement-breakpoint
-- The product: re-home the one made from a Zoho line (Sports Goods → Accessory, EA-1001) if it is
-- there, else create it. Its stock goes to 0 and the cost it carried moves onto that sale.
do $$
declare v_fam uuid; v_prod uuid; v_old text; l record; v int;
begin
  select id into v_fam from design_families where lower(design_name) = 'packaging & transport';
  if v_fam is null then
    insert into design_families(div, type, mat, sport, design_no, design_name, code, internal)
    values ('SV', 'PKT', 'NA', 'GEN', 1, 'Packaging & Transport', 'ST-1001', true) returning id into v_fam;
  else
    update design_families set div = 'SV', type = 'PKT', mat = 'NA', sport = 'GEN', design_no = 1,
      code = 'ST-1001', internal = true where id = v_fam;
  end if;
  select id, code into v_prod, v_old from products where family_id = v_fam order by created_at limit 1;
  if v_prod is null then
    insert into products(code, prefix, family_id, div, type, mat, sport, size, finish, spec_code,
      friendly_name, status, unit_cost, landed, stock, gst, gst_manual, price_mode, price_rule,
      customisable, is_sample, price_on_request, listed_only, sample_piece, alias_codes)
    values ('ST-1001', 'ST', v_fam, 'SV', 'PKT', 'NA', 'GEN', 'NA', 'NA', 'SV-PKT-NA-GEN-001-NA-NA',
      'Packaging & Transport', 'Active', 0, 0, 0, 18, true, 'auto', 'Variable — typed on each sale',
      false, false, false, false, false, '{}')
    returning id into v_prod;
  else
    -- The cost it carried becomes a sale cost on each sale that used it.
    for l in select s.source, s.doc_kind, s.doc_id, s.doc_date, s.qty, p.landed
               from sales_lines s join products p on p.id = s.product_id
              where s.product_id = v_prod and coalesce(p.landed, 0) > 0 and s.qty > 0
                and (s.source = 'app' or s.split_of is not null)
                and coalesce(s.doc_status, '') not in ('draft', 'void') loop
      if not exists (select 1 from sale_costs c where c.source = l.source and c.doc_kind = l.doc_kind
                      and c.doc_id = l.doc_id and c.category = 'Packaging & Transport') then
        insert into sale_costs(source, doc_kind, doc_id, cost_date, category, amount, remark, created_by_email)
        values (l.source, l.doc_kind, l.doc_id, coalesce(l.doc_date, current_date), 'Packaging & Transport',
                round(l.landed * l.qty, 2), 'moved from the product cost', 'system');
      end if;
    end loop;
    update products set code = 'ST-1001', prefix = 'ST', div = 'SV', type = 'PKT', mat = 'NA', sport = 'GEN',
      size = 'NA', finish = 'NA', spec_code = 'SV-PKT-NA-GEN-001-NA-NA', friendly_name = 'Packaging & Transport',
      unit_cost = 0, landed = 0, selling = null, mrp = null, floor_price = null, bulk_price = null,
      gst = 18, gst_manual = true, price_rule = 'Variable — typed on each sale', status = 'Active',
      alias_codes = case when v_old is distinct from 'ST-1001' and not (coalesce(alias_codes, '{}') @> array[v_old])
                         then coalesce(alias_codes, '{}') || v_old else alias_codes end,
      updated_at = now()
     where id = v_prod;
  end if;
  -- Give back what sales of it took off stock, then keep it at 0.
  for l in select id from sales_lines where product_id = v_prod and applied_qty <> 0 loop
    v := public.apply_sale_line(l.id);
  end loop;
  select stock into v from products where id = v_prod;
  if v <> 0 then
    update products set stock = 0, updated_at = now() where id = v_prod;
    insert into adjustments(product_id, qty, reason, note, created_by_email)
    values (v_prod, -v, 'Correction', 'Packaging & Transport is a service — not stocked', 'system');
  end if;
  -- Zoho's existing "Packaging & Transport" item is this product.
  insert into zoho_item_map(zoho_key, product_id) values ('i:4233177000000408001', v_prod)
  on conflict (zoho_key) do update set product_id = excluded.product_id;
end $$;
