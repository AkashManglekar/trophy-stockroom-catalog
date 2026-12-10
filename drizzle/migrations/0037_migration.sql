-- 0037: trophy dimensions per size — width, height, unit, shape and a note.
alter table public.products add column if not exists dim_width numeric(8,2);
alter table public.products add column if not exists dim_height numeric(8,2);
alter table public.products add column if not exists dim_unit text not null default 'in';
alter table public.products add column if not exists shape text;
alter table public.products add column if not exists dim_note text;
