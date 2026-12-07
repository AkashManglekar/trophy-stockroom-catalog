-- 0034: showroom samples — products that weren't bought from a vendor. They stay on the catalogue
-- (with "Contact for price" when price_on_request is set), keep a cost for internal reference,
-- and are never invoiced (Sell and Zoho skip them). Separate from is_sample (demo data).
alter table public.products add column if not exists sample_piece boolean not null default false;
