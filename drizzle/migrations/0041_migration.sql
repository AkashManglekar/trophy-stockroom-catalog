-- Remember which stockroom product a Zoho item is (set while qualifying an invoice).
create or replace function public.remember_zoho_item(p_item text, p_product uuid)
returns void language plpgsql security definer set search_path = public as $function$
begin
  if not public.is_owner_or_admin() then raise exception 'Only the Super Admin or an Admin can do this'; end if;
  if coalesce(p_item, '') = '' then return; end if;
  if not exists (select 1 from products where id = p_product) then raise exception 'Product not found'; end if;
  insert into zoho_item_map(zoho_key, product_id) values ('i:' || p_item, p_product)
  on conflict (zoho_key) do update set product_id = excluded.product_id;
end $function$;
--> statement-breakpoint
revoke all on function public.remember_zoho_item(text, uuid) from public, anon;
--> statement-breakpoint
grant execute on function public.remember_zoho_item(text, uuid) to authenticated;
