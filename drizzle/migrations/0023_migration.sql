-- 0023: product drafts — the Add product form (including Quick add) can be saved half-done,
-- with or without photos, and picked up later by anyone on the team.
create table if not exists public.product_drafts (
  id uuid primary key default gen_random_uuid(),
  title text,
  mode text not null default 'quick',
  row_count int not null default 0,
  units int not null default 0,
  vendor_codes text[] not null default '{}',
  photo_paths text[] not null default '{}',
  note text,
  data jsonb not null,
  created_by uuid not null default auth.uid(),
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by_email text
);
create index if not exists product_drafts_updated_idx on public.product_drafts (updated_at desc);
alter table public.product_drafts enable row level security;
drop policy if exists "contrib read" on public.product_drafts;
create policy "contrib read" on public.product_drafts for select using ((select can_contribute()));
drop policy if exists "contrib add" on public.product_drafts;
create policy "contrib add" on public.product_drafts for insert with check ((select can_contribute()) and created_by = (select auth.uid()));
drop policy if exists "contrib change" on public.product_drafts;
create policy "contrib change" on public.product_drafts for update using ((select can_contribute())) with check ((select can_contribute()));
drop policy if exists "author or editor delete" on public.product_drafts;
create policy "author or editor delete" on public.product_drafts for delete using ((select can_edit()) or created_by = (select auth.uid()));
