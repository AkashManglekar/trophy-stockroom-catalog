-- 0028: Super Admin force delete — removes a product or vendor even with history attached.
-- Product: its bill lines, stock history, issues, photos and codes go with it (bill headers stay);
-- sales keep their lines without the product link. Vendor: bills stay, without a vendor.
create or replace function public.force_delete_product(p_product uuid)
returns text[] language plpgsql security definer set search_path = public as $$
declare p record; v_paths text[];
begin
  if not exists (select 1 from user_roles where user_id = auth.uid() and role::text = 'owner') then
    raise exception 'Only the Super Admin can force delete';
  end if;
  select * into p from products where id = p_product for update;
  if p.id is null then raise exception 'Product not found'; end if;
  select coalesce(array_agg(path) filter (where path is not null), '{}') into v_paths
    from product_photos where product_id = p_product;
  delete from products where id = p_product;
  delete from design_families f where f.id = p.family_id
    and not exists (select 1 from products x where x.family_id = f.id);
  return v_paths;
end $$;
revoke execute on function public.force_delete_product(uuid) from public, anon;
grant execute on function public.force_delete_product(uuid) to authenticated;

create or replace function public.force_delete_vendor(p_vendor uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if not exists (select 1 from user_roles where user_id = auth.uid() and role::text = 'owner') then
    raise exception 'Only the Super Admin can force delete';
  end if;
  select code into v_code from vendors where id = p_vendor;
  if v_code is null then raise exception 'Vendor not found'; end if;
  delete from vendors where id = p_vendor;
  return v_code;
end $$;
revoke execute on function public.force_delete_vendor(uuid) from public, anon;
grant execute on function public.force_delete_vendor(uuid) to authenticated;
