-- 0026: Admin role — everything except settings and Zoho; approves and edits bills.
-- Roles are compared as text below so this runs safely in the same transaction that adds 'admin'.
alter type public.app_role add value if not exists 'admin' before 'editor';
--> statement-breakpoint
-- Owner or admin: full day-to-day control (bills, approvals, vendors), but not settings or Zoho.
create or replace function public.can_edit() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role::text in ('owner','admin','editor')) $$;
create or replace function public.can_contribute() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role::text in ('owner','admin','editor','contributor')) $$;
create or replace function public.can_publish() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid()
    and (role::text in ('owner','admin') or (role::text in ('editor','contributor') and can_publish))) $$;
create or replace function public.can_approve() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid()
    and (role::text in ('owner','admin') or (role::text = 'editor' and can_publish))) $$;
-- Settings (pricing, codes, divisions, types, lists): owner and editors — not admins.
create or replace function public.can_configure() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role::text in ('owner','editor')) $$;
-- Owner-or-admin actions: edit / delete bills, delete vendors.
create or replace function public.is_owner_or_admin() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role::text in ('owner','admin')) $$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.update_bill(uuid,jsonb,jsonb)'::regprocedure);
  d := replace(d, $q$if public.my_role() is distinct from 'owner' then raise exception 'Only the owner can edit bills'; end if;$q$,
                  $q$if not public.is_owner_or_admin() then raise exception 'Only the owner or an admin can edit bills'; end if;$q$);
  execute d;
  d := pg_get_functiondef('public.delete_bill(uuid)'::regprocedure);
  d := replace(d, $q$if public.my_role() is distinct from 'owner' then raise exception 'Only the owner can delete bills'; end if;$q$,
                  $q$if not public.is_owner_or_admin() then raise exception 'Only the owner or an admin can delete bills'; end if;$q$);
  execute d;
  d := pg_get_functiondef('public.delete_vendor(uuid)'::regprocedure);
  d := replace(d, $q$if not exists (select 1 from user_roles where user_id = auth.uid() and role = 'owner') then
    raise exception 'Only the owner can delete vendors';$q$,
                  $q$if not public.is_owner_or_admin() then
    raise exception 'Only the owner or an admin can delete vendors';$q$);
  execute d;
  d := pg_get_functiondef('public.guard_owner_role()'::regprocedure);
  if position($q$'admin'$q$ in d) = 0 then
    d := replace(d, $q$if new.role = 'owner' then new.can_publish := true; end if;$q$,
                    $q$if new.role::text in ('owner','admin') then new.can_publish := true; end if;$q$);
  end if;
  execute d;
end $$;

drop policy if exists "editors write" on public.app_settings;
create policy "editors write" on public.app_settings for all using ((select can_configure())) with check ((select can_configure()));
drop policy if exists "editors write" on public.divisions;
create policy "editors write" on public.divisions for all using ((select can_configure())) with check ((select can_configure()));
drop policy if exists "editors write" on public.types;
create policy "editors write" on public.types for all using ((select can_configure())) with check ((select can_configure()));
drop policy if exists "editors write" on public.code_lists;
create policy "editors write" on public.code_lists for all using ((select can_configure())) with check ((select can_configure()));
