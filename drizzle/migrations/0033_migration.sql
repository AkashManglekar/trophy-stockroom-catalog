-- 0033: fix merge_products (Link to another code). 0031 added a vendor_codes cleanup whose table
-- aliases "a"/"b" clashed with the function's record variables a/b, so linking failed with
-- 'record "a" has no field "product_id"'.
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public.merge_products(uuid,uuid)'::regprocedure);
  n := replace(d,
    'delete from vendor_codes a where a.product_id = p_from and exists (select 1 from vendor_codes b where b.product_id = p_into and b.vendor_id = a.vendor_id and b.match_key = a.match_key);',
    'delete from vendor_codes vc_from where vc_from.product_id = p_from and exists (select 1 from vendor_codes vc_into where vc_into.product_id = p_into and vc_into.vendor_id = vc_from.vendor_id and vc_into.match_key = vc_from.match_key);');
  if n <> d then execute n; end if;
end
$mig$;
