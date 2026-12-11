-- Costs paid to complete a sale (courier, printing, engraving…): they come off the sale's margin.
create table if not exists public.sale_costs (
  id uuid primary key default gen_random_uuid(),
  source text not null,
  doc_kind text not null default 'invoice',
  doc_id text not null,
  cost_date date not null,
  category text not null,
  amount numeric not null check (amount >= 0),
  remark text,
  created_by_email text,
  created_at timestamptz not null default now()
);
--> statement-breakpoint
create index if not exists sale_costs_doc on public.sale_costs (source, doc_kind, doc_id);
--> statement-breakpoint
alter table public.sale_costs enable row level security;
--> statement-breakpoint
drop policy if exists "members read sale costs" on public.sale_costs;
--> statement-breakpoint
create policy "members read sale costs" on public.sale_costs for select to authenticated
  using ((select public.is_member()));
--> statement-breakpoint
grant select on public.sale_costs to authenticated;
--> statement-breakpoint
-- Replace a sale's costs in one go.
create or replace function public.set_sale_costs(
  p_source text, p_kind text, p_doc text, p_date date, p_costs jsonb)
returns integer language plpgsql security definer set search_path = public as $function$
declare c jsonb; n int := 0; v_email text;
begin
  if not (public.can_publish() or public.is_owner_or_admin()) then
    raise exception 'You do not have permission to record sale costs';
  end if;
  select email into v_email from user_roles where user_id = auth.uid();
  delete from sale_costs where source = p_source and doc_kind = p_kind and doc_id = p_doc;
  for c in select * from jsonb_array_elements(coalesce(p_costs, '[]'::jsonb)) loop
    if coalesce((c->>'amount')::numeric, 0) <= 0 then continue; end if;
    insert into sale_costs(source, doc_kind, doc_id, cost_date, category, amount, remark, created_by_email)
    values (p_source, p_kind, p_doc, coalesce(p_date, current_date),
            coalesce(nullif(trim(c->>'category'), ''), 'Other'), round((c->>'amount')::numeric, 2),
            nullif(trim(c->>'remark'), ''), v_email);
    n := n + 1;
  end loop;
  return n;
end $function$;
--> statement-breakpoint
revoke all on function public.set_sale_costs(text, text, text, date, jsonb) from public, anon;
--> statement-breakpoint
grant execute on function public.set_sale_costs(text, text, text, date, jsonb) to authenticated;
