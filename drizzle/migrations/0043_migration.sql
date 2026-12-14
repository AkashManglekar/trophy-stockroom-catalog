-- Catalogue: whether each size is in stock (yes/no only — never the count), and visitors' likes.
create table if not exists public.catalogue_likes (
  code text not null,
  visitor text not null,
  created_at timestamptz not null default now(),
  primary key (code, visitor)
);
--> statement-breakpoint
alter table public.catalogue_likes enable row level security;
--> statement-breakpoint
drop policy if exists "members read likes" on public.catalogue_likes;
--> statement-breakpoint
create policy "members read likes" on public.catalogue_likes for select to authenticated
  using ((select public.is_member()));
--> statement-breakpoint
grant select on public.catalogue_likes to authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.get_catalogue()
 RETURNS TABLE(code text, name text, price numeric, description text, type_name text, photos text[], variants jsonb, sport text, material text, added_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with v as (
    select p.id, p.code sku, p.family_id fid, p.friendly_name, p.description,
           case when p.price_on_request or p.mrp is null or p.mrp <= 0 then null else p.mrp end mrp,
           p.size, p.finish, t.name type_name, t.size_unit, t.colour_variants, f.code fcode, f.design_name,
           p.sport, p.mat, p.created_at, p.stock > 0 as in_stock
    from products p
    join types t on t.div=p.div and t.code=p.type
    join design_families f on f.id=p.family_id
    where p.status='Active' and not p.is_sample and not f.internal
      and p.div in (select jsonb_array_elements_text(coalesce((select data->'catalogue_divisions' from app_settings where id=1),'["TR"]'::jsonb)))
  ), fam as (
    select fid, count(distinct finish) nfin, bool_or(colour_variants) bycol from v group by fid
  )
  select
    coalesce(min(v.fcode), min(v.sku)) as code,
    coalesce(min(v.design_name), min(v.friendly_name)) as name,
    min(v.mrp) as price,
    nullif(trim(regexp_replace(coalesce(min(v.description),''), '(HSN|SAC|GST|IGST|CGST|SGST)[^.,;\n]*', '', 'gi')),'') as description,
    min(v.type_name) as type_name,
    coalesce((select array_agg(ph.url order by x.size, x.finish, ph.is_main desc, ph.sort, ph.created_at)
              from product_photos ph join v x on x.id = ph.product_id where x.fid = v.fid), '{}') as photos,
    jsonb_agg(jsonb_build_object(
      'label', trim(concat_ws(' ', nullif(public.size_label(v.size, v.size_unit),''),
                 case when fam.nfin > 1 or fam.bycol then (select cl.name from code_lists cl where cl.kind='finish' and cl.code=v.finish) end)),
      'size', coalesce(public.size_label(v.size, v.size_unit), ''),
      'colour', case when fam.nfin > 1 or fam.bycol then coalesce((select cl.name from code_lists cl where cl.kind='finish' and cl.code=v.finish), '') else '' end,
      'finish', v.finish,
      'photo', (select ph.url from product_photos ph join products s on s.id = ph.product_id
                where s.family_id = v.fid
                order by (s.id = v.id) desc, (s.finish = v.finish) desc, (s.size = v.size) desc,
                         ph.is_main desc, ph.sort, ph.created_at
                limit 1),
      'price', v.mrp, 'sku', v.sku, 'in_stock', v.in_stock) order by v.size, v.finish) as variants,
    (select cl.name from code_lists cl where cl.kind='sport' and cl.code=min(v.sport)) as sport,
    (select cl.name from code_lists cl where cl.kind='material' and cl.code=min(v.mat)) as material,
    min(v.created_at) as added_at
  from v join fam on fam.fid = v.fid
  group by v.fid
  order by min(v.type_name), coalesce(min(v.fcode), min(v.sku))
$function$;
