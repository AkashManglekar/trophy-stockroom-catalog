-- 0036: expenses (Super Admin only) for the founder's P&L. One row per expense; recurring ones
-- repeat monthly / quarterly / yearly from expense_date until end_date (open-ended when null).
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null,
  amount numeric(12,2) not null check (amount > 0),
  expense_date date not null default current_date,
  recurrence text not null default 'none' check (recurrence in ('none','monthly','quarterly','yearly')),
  end_date date,
  paid_via text,
  notes text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= expense_date)
);
alter table public.expenses enable row level security;
drop policy if exists "owner reads expenses" on public.expenses;
create policy "owner reads expenses" on public.expenses for select to authenticated using ((select public.can_configure()));
drop policy if exists "owner adds expenses" on public.expenses;
create policy "owner adds expenses" on public.expenses for insert to authenticated with check ((select public.can_configure()));
drop policy if exists "owner edits expenses" on public.expenses;
create policy "owner edits expenses" on public.expenses for update to authenticated using ((select public.can_configure())) with check ((select public.can_configure()));
drop policy if exists "owner deletes expenses" on public.expenses;
create policy "owner deletes expenses" on public.expenses for delete to authenticated using ((select public.can_configure()));
grant select, insert, update, delete on public.expenses to authenticated;
