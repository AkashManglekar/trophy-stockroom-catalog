-- 0027: clear hierarchy — Super Admin (owner) > Admin > Editor > Contributor > Viewer.
-- Settings (pricing, codes, divisions, types, lists) are the Super Admin's alone.
create or replace function public.can_configure() returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists(select 1 from public.user_roles where user_id = auth.uid() and role::text = 'owner') $$;
