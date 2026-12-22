-- Which business a sale was billed by (Sportagon Pvt Ltd → Zoho, or the proprietorship → IDFC /
-- Odoo), and whether a sale kept here has been paid. Zoho invoices take "paid" from Zoho itself.
create table if not exists public.sale_meta (
  source text not null,
  doc_kind text not null default 'invoice',
  doc_id text not null,
  entity text check (entity in ('pvt', 'prop')),
  paid_at timestamptz,
  paid_by_email text,
  updated_at timestamptz not null default now(),
  primary key (source, doc_kind, doc_id)
);
--> statement-breakpoint
alter table public.sale_meta enable row level security;
--> statement-breakpoint
drop policy if exists "members read sale meta" on public.sale_meta;
--> statement-breakpoint
create policy "members read sale meta" on public.sale_meta for select to authenticated
  using ((select public.is_member()));
--> statement-breakpoint
grant select on public.sale_meta to authenticated;
--> statement-breakpoint
-- Set a sale's entity and/or paid flag. Pass null to leave a field as it is.
create or replace function public.set_sale_meta(
  p_source text, p_kind text, p_doc text, p_entity text, p_paid boolean)
returns void language plpgsql security definer set search_path = public as $function$
declare v_email text;
begin
  if not (public.can_publish() or public.is_owner_or_admin()) then
    raise exception 'You do not have permission to change this sale';
  end if;
  if p_entity is not null and p_entity not in ('pvt', 'prop') then
    raise exception 'Unknown entity %', p_entity;
  end if;
  if p_entity = 'prop' and p_source = 'zoho' then
    raise exception 'Zoho invoices are Sportagon Pvt Ltd sales';
  end if;
  select email into v_email from user_roles where user_id = auth.uid();
  insert into sale_meta(source, doc_kind, doc_id, entity, paid_at, paid_by_email)
  values (p_source, p_kind, p_doc, p_entity,
          case when p_paid then now() end, case when p_paid then v_email end)
  on conflict (source, doc_kind, doc_id) do update set
    entity = coalesce(p_entity, sale_meta.entity),
    paid_at = case when p_paid is null then sale_meta.paid_at
                   when p_paid then coalesce(sale_meta.paid_at, now()) else null end,
    paid_by_email = case when p_paid is null then sale_meta.paid_by_email
                         when p_paid then coalesce(sale_meta.paid_by_email, v_email) else null end,
    updated_at = now();
end $function$;
--> statement-breakpoint
revoke all on function public.set_sale_meta(text, text, text, text, boolean) from public, anon;
--> statement-breakpoint
grant execute on function public.set_sale_meta(text, text, text, text, boolean) to authenticated;
