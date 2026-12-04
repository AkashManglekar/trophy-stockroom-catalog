-- Vendor code + size: one vendor code can belong to several sizes / colours of a design.
-- vendor_codes was unique per (vendor, code) so the last size received "took" the code; now each
-- product keeps its own row and the app picks the size when a code is on more than one.

alter table public.vendor_codes drop constraint if exists vendor_codes_vendor_id_match_key_key;
drop index if exists public.vendor_codes_vendor_id_match_key_key;
create unique index if not exists vendor_codes_vendor_key_product
  on public.vendor_codes (vendor_id, match_key, product_id);
create index if not exists vendor_codes_vendor_key on public.vendor_codes (vendor_id, match_key);

-- Writers: upsert per product instead of moving the code to the newest product.
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.receive_stock_core(jsonb)'::regprocedure);
  if position('on conflict (vendor_id,match_key,product_id)' in d) = 0 then
    n := replace(d, 'on conflict (vendor_id,match_key) do update set product_id=excluded.product_id,',
                    'on conflict (vendor_id,match_key,product_id) do update set');
    if n = d then raise exception 'receive_stock_core: vendor_codes upsert not found'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('public.complete_purchase_details(uuid,uuid,numeric,date,text)'::regprocedure);
  if position('on conflict (vendor_id, match_key, product_id)' in d) = 0 then
    n := replace(d, 'on conflict (vendor_id, match_key) do update set product_id = excluded.product_id,',
                    'on conflict (vendor_id, match_key, product_id) do update set');
    if n = d then raise exception 'complete_purchase_details: vendor_codes upsert not found'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('public.merge_products(uuid,uuid)'::regprocedure);
  if position('delete from vendor_codes a where a.product_id = p_from' in d) = 0 then
    n := replace(d, 'update vendor_codes set product_id = p_into where product_id = p_from;',
      'delete from vendor_codes a where a.product_id = p_from and exists (select 1 from vendor_codes b'
      || ' where b.product_id = p_into and b.vendor_id = a.vendor_id and b.match_key = a.match_key);'
      || chr(10) || '  update vendor_codes set product_id = p_into where product_id = p_from;');
    if n = d then raise exception 'merge_products: vendor_codes update not found'; end if;
    execute n;
  end if;
end
$mig$;

-- Give back the codes earlier sizes lost: every size billed under a vendor's code keeps it.
insert into public.vendor_codes (vendor_id, match_key, vendor_item_code, description, product_id, last_cost, updated_at)
select distinct on (r.vendor_id, lower(trim(rl.vendor_item_code)), rl.product_id)
  r.vendor_id, 'c:' || lower(trim(rl.vendor_item_code)), trim(rl.vendor_item_code), rl.description,
  rl.product_id, rl.unit_cost, now()
from public.receipt_lines rl
join public.receipts r on r.id = rl.receipt_id
join public.products p on p.id = rl.product_id
where nullif(trim(rl.vendor_item_code), '') is not null
  and r.vendor_id is not null and r.reversed_at is null
order by r.vendor_id, lower(trim(rl.vendor_item_code)), rl.product_id, r.created_at desc
on conflict (vendor_id, match_key, product_id) do nothing;
