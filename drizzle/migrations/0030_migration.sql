-- 0030: catalogue listings not in stock yet ("listed only"): vendor, vendor code, cost and price
-- are known, stock is 0. The flag clears by itself the first time the product gets stock.
alter table public.products add column if not exists listed_only boolean not null default false;

create or replace function public.clear_listed_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.listed_only and new.stock > 0 then new.listed_only := false; end if;
  return new;
end $$;
drop trigger if exists products_clear_listed_only on public.products;
create trigger products_clear_listed_only before update of stock on public.products
  for each row execute function public.clear_listed_only();
