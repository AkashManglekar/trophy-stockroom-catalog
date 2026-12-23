-- Sports Goods: a category bought in per order (rackets, balls…). Counted in sales, margins and
-- stock, but kept off the product listing and the public catalogue.
alter table public.divisions add column if not exists unlisted boolean not null default false;
--> statement-breakpoint
update public.divisions set name = 'Sports Goods', unlisted = true where code = 'EQ';
--> statement-breakpoint
insert into public.types(div, code, name, letter, size_unit, uom, hsn, gst, is_service, margin_override) values
  ('EQ', 'RKT', 'Racket', 'R', 'none', 'pcs', '95065990', 5, false, null),
  ('EQ', 'BAL', 'Ball', 'B', 'none', 'pcs', '95066990', 5, false, null),
  ('EQ', 'SHC', 'Shuttlecock', 'S', 'none', 'pcs', '95069990', 5, false, null),
  ('EQ', 'BAT', 'Bat', 'T', 'none', 'pcs', '95069990', 5, false, null),
  ('EQ', 'GEA', 'Sports Gear', 'G', 'none', 'pcs', '95069990', 5, false, null),
  ('EQ', 'ACC', 'Accessory', 'A', 'none', 'pcs', '95069990', 5, false, null)
on conflict do nothing;
--> statement-breakpoint
-- Designs in an unlisted category are always internal (never on the catalogue).
create or replace function public.force_unlisted_internal()
returns trigger language plpgsql set search_path = public as $function$
begin
  if exists (select 1 from divisions where code = new.div and unlisted) then
    new.internal := true;
  end if;
  return new;
end $function$;
--> statement-breakpoint
drop trigger if exists design_families_unlisted on public.design_families;
--> statement-breakpoint
create trigger design_families_unlisted before insert or update of div, internal on public.design_families
  for each row execute function public.force_unlisted_internal();
