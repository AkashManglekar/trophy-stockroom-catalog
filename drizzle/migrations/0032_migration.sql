-- 0032: change / add / remove a product's vendor code from the product page.
-- p_vendor null = the code it's known by before a vendor is set (products.alias_codes).
-- p_old = the code being replaced (null to add); p_code blank = remove.
-- p_all_sizes = do the same on every size / colour of the design.
create or replace function public.set_vendor_code(
  p_product uuid, p_vendor uuid, p_old text, p_code text, p_all_sizes boolean default false
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_fam uuid; v_new text := nullif(trim(coalesce(p_code, '')), ''); v_old text := nullif(trim(coalesce(p_old, '')), '');
  v_newkey text; v_oldkey text; t record; v_n integer := 0;
begin
  if not (select can_edit()) then raise exception 'Only editors can change vendor codes'; end if;
  select family_id into v_fam from products where id = p_product;
  if not found then raise exception 'Product not found'; end if;
  if v_new is null and v_old is null then return 0; end if;
  v_newkey := case when v_new is null then null else 'c:' || lower(v_new) end;
  v_oldkey := case when v_old is null then null else 'c:' || lower(v_old) end;

  for t in
    select p.id, p.friendly_name, p.alias_codes from products p
    where p.id = p_product
       or (p_all_sizes and v_fam is not null and p.family_id = v_fam and (
             v_old is null
             or (p_vendor is null and exists (select 1 from unnest(coalesce(p.alias_codes, '{}')) a where lower(a) = lower(v_old)))
             or (p_vendor is not null and exists (select 1 from vendor_codes c where c.product_id = p.id and c.vendor_id = p_vendor and c.match_key = v_oldkey))))
  loop
    if p_vendor is null then
      update products set alias_codes = (
          select coalesce(array_agg(distinct a), '{}') from unnest(
            array(select a from unnest(coalesce(t.alias_codes, '{}')) a where v_old is null or lower(a) <> lower(v_old))
            || case when v_new is null then '{}'::text[] else array[upper(v_new)] end) a),
        updated_at = now()
      where id = t.id;
    else
      if v_oldkey is not null and v_newkey is not null and v_oldkey <> v_newkey and not exists (
           select 1 from vendor_codes c where c.product_id = t.id and c.vendor_id = p_vendor and c.match_key = v_newkey) then
        update vendor_codes set match_key = v_newkey, vendor_item_code = v_new, updated_at = now()
         where product_id = t.id and vendor_id = p_vendor and match_key = v_oldkey;
      end if;
      if v_oldkey is not null and v_oldkey is distinct from v_newkey then
        delete from vendor_codes where product_id = t.id and vendor_id = p_vendor and match_key = v_oldkey;
      end if;
      if v_newkey is not null then
        insert into vendor_codes (vendor_id, match_key, vendor_item_code, description, product_id, updated_at)
        values (p_vendor, v_newkey, v_new, t.friendly_name, t.id, now())
        on conflict (vendor_id, match_key, product_id) do update set vendor_item_code = excluded.vendor_item_code, updated_at = now();
      end if;
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.set_vendor_code(uuid, uuid, text, text, boolean) from public, anon;
grant execute on function public.set_vendor_code(uuid, uuid, text, text, boolean) to authenticated;
