-- Discounted prices are whole rupees (₹1,582.50 → ₹1,583).
create or replace function public.get_catalogue()
 returns table(code text, name text, price numeric, description text, type_name text, photos text[], variants jsonb,
               sport text, material text, added_at timestamptz)
 language sql stable security definer set search_path to 'public'
as $function$
  with v0 as (
    select p.id, p.code sku, p.family_id fid, p.friendly_name, p.description,
           case when p.price_on_request or p.mrp is null or p.mrp <= 0 then null else p.mrp end mrp,
           public.active_discount(p.discount_pct, p.discount_until) off,
           p.size, p.finish, t.name type_name, t.size_unit, t.colour_variants, f.code fcode, f.design_name,
           p.sport, p.mat, p.created_at, (p.stock > 0 or p.sample_piece) as in_stock
    from products p
    join types t on t.div=p.div and t.code=p.type
    join design_families f on f.id=p.family_id
    where p.status='Active' and not p.is_sample and not f.internal
      and p.div in (select jsonb_array_elements_text(coalesce((select data->'catalogue_divisions' from app_settings where id=1),'["TR"]'::jsonb)))
  ), v as (
    select v0.*, case when v0.mrp is not null and v0.off is not null
                      then round(v0.mrp * (1 - v0.off / 100)) else v0.mrp end as price_now
    from v0
  ), fam as (
    select fid, count(distinct finish) nfin, bool_or(colour_variants) bycol from v group by fid
  )
  select
    coalesce(min(v.fcode), min(v.sku)) as code,
    coalesce(min(v.design_name), min(v.friendly_name)) as name,
    min(v.price_now) as price,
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
      'price', v.price_now,
      'mrp', case when v.off is not null and v.mrp is not null then v.mrp end,
      'off', case when v.mrp is not null then v.off end,
      'sku', v.sku, 'in_stock', v.in_stock) order by v.size, v.finish) as variants,
    (select cl.name from code_lists cl where cl.kind='sport' and cl.code=min(v.sport)) as sport,
    (select cl.name from code_lists cl where cl.kind='material' and cl.code=min(v.mat)) as material,
    min(v.created_at) as added_at
  from v join fam on fam.fid = v.fid
  group by v.fid
  order by min(v.type_name), coalesce(min(v.fcode), min(v.sku))
$function$;
--> statement-breakpoint
grant execute on function public.get_catalogue() to anon, authenticated, service_role;
