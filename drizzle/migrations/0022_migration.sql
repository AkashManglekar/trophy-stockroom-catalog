-- 0022: quick add — list a product with photo, stock and price now; add vendor, cost and purchase
-- date later. A product without a cost or a vendor shows as "details pending" in the app.

-- Purchases recorded without a bill (opening stock with a vendor and cost) count as sourcing too.
create or replace view public.product_sources with (security_invoker = true) as
 WITH l AS (
         SELECT rl.product_id, r.vendor_id, r.id AS receipt_id, rl.unit_cost, rl.extra_cost,
            rl.vendor_item_code, rl.received_qty, rl.line_no, r.created_at,
            COALESCE(r.bill_date, (r.created_at)::date) AS bill_date
           FROM (receipt_lines rl JOIN receipts r ON ((r.id = rl.receipt_id)))
          WHERE ((r.receipt_type = ANY (ARRAY['bill'::text, 'opening'::text])) AND (r.reversed_at IS NULL)
                 AND (r.vendor_id IS NOT NULL) AND (rl.product_id IS NOT NULL))
        ), latest AS (
         SELECT DISTINCT ON (l.product_id, l.vendor_id) l.product_id, l.vendor_id,
            l.unit_cost AS last_cost, l.extra_cost AS last_extra, l.bill_date AS last_date
           FROM l
          WHERE (l.unit_cost IS NOT NULL)
          ORDER BY l.product_id, l.vendor_id, l.bill_date DESC, l.created_at DESC, l.line_no DESC
        ), stats AS (
         SELECT l.product_id, l.vendor_id,
            (count(DISTINCT l.receipt_id))::integer AS bills,
            (COALESCE(sum(l.received_qty), (0)::bigint))::integer AS units,
            round((sum((l.unit_cost * (l.received_qty)::numeric)) FILTER (WHERE (l.unit_cost IS NOT NULL)) / (NULLIF(sum(l.received_qty) FILTER (WHERE (l.unit_cost IS NOT NULL)), 0))::numeric), 2) AS avg_cost,
            min(l.unit_cost) AS min_cost,
            max(l.bill_date) AS last_bill,
            (array_agg(l.vendor_item_code ORDER BY l.bill_date DESC, l.created_at DESC) FILTER (WHERE (l.vendor_item_code IS NOT NULL)))[1] AS vendor_code,
            max(l.created_at) AS received_at
           FROM l
          GROUP BY l.product_id, l.vendor_id
        )
 SELECT s.product_id, s.vendor_id, s.bills, s.units, s.avg_cost, s.min_cost, s.last_bill, s.vendor_code,
    la.last_cost, la.last_extra, la.last_date, s.received_at
   FROM (stats s LEFT JOIN latest la USING (product_id, vendor_id));

-- Fill in who it was bought from, at what cost and when, for stock that was added without those.
-- The stock already counted stays as it is: the quick-add line moves onto a purchase record for the
-- vendor (dated the purchase date), so sourcing, cost and history all line up.
create or replace function public.complete_purchase_details(
  p_product uuid, p_vendor uuid, p_cost numeric, p_date date, p_vendor_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p record; ln record; v_email text; v_rid uuid; n int; v_code text := nullif(trim(coalesce(p_vendor_code, '')), '');
begin
  if not public.can_edit() then raise exception 'Only the owner or editors can complete product details'; end if;
  select * into p from products where id = p_product for update;
  if p.id is null then raise exception 'Product not found'; end if;
  if not exists (select 1 from vendors where id = p_vendor) then raise exception 'Pick the vendor'; end if;
  if p_cost is null or p_cost < 0 then raise exception 'Enter the cost'; end if;
  select email into v_email from user_roles where user_id = auth.uid();

  -- The line that brought this product in without a vendor or cost (oldest first).
  select rl.id, rl.receipt_id into ln
    from receipt_lines rl join receipts r on r.id = rl.receipt_id
   where rl.product_id = p.id and r.receipt_type = 'opening' and r.reversed_at is null
     and r.vendor_id is null and rl.unit_cost is null
   order by r.created_at limit 1;

  if ln.id is not null then
    select count(*) into n from receipt_lines where receipt_id = ln.receipt_id;
    if n = 1 then
      update receipts set vendor_id = p_vendor, bill_date = coalesce(p_date, bill_date),
             notes = trim(both ' ·' from coalesce(notes, '') || ' · purchase details added later')
       where id = ln.receipt_id;
      v_rid := ln.receipt_id;
    else
      insert into receipts(receipt_type, vendor_id, bill_date, notes, created_by, created_by_email)
      values ('opening', p_vendor, coalesce(p_date, current_date), 'Purchase details added later', auth.uid(), v_email)
      returning id into v_rid;
      update receipt_lines set receipt_id = v_rid, line_no = 1 where id = ln.id;
    end if;
    update receipt_lines set unit_cost = p_cost, vendor_item_code = coalesce(v_code, vendor_item_code)
     where id = ln.id;
  else
    -- Nothing to attach to (e.g. stock came in another way): record the vendor's price on its own.
    insert into receipts(receipt_type, vendor_id, bill_date, notes, created_by, created_by_email)
    values ('opening', p_vendor, coalesce(p_date, current_date), 'Purchase details added later', auth.uid(), v_email)
    returning id into v_rid;
    insert into receipt_lines(receipt_id, line_no, product_id, vendor_item_code, description, billed_qty, received_qty, unit_cost, created_new)
    values (v_rid, 1, p.id, v_code, p.friendly_name, 0, 0, p_cost, false);
  end if;

  update products set unit_cost = p_cost, preferred_vendor_id = p_vendor, updated_at = now() where id = p.id;

  if v_code is not null then
    insert into vendor_codes(vendor_id, match_key, vendor_item_code, description, product_id, last_cost, updated_at)
    values (p_vendor, 'c:' || lower(v_code), v_code, p.friendly_name, p.id, p_cost, now())
    on conflict (vendor_id, match_key) do update set product_id = excluded.product_id,
      last_cost = excluded.last_cost, description = excluded.description, updated_at = now();
  end if;

  insert into adjustments(product_id, qty, reason, note, created_by, created_by_email)
  values (p.id, 0, 'Details changed',
          'Purchase details: ' || (select display_name from vendors where id = p_vendor) || ' @ ₹' || p_cost
          || coalesce(' on ' || to_char(p_date, 'DD Mon YYYY'), '') || coalesce(' · their code ' || v_code, ''),
          auth.uid(), v_email);
  return jsonb_build_object('receipt_id', v_rid);
end $$;
revoke execute on function public.complete_purchase_details(uuid, uuid, numeric, date, text) from public, anon;
grant execute on function public.complete_purchase_details(uuid, uuid, numeric, date, text) to authenticated;
