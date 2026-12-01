-- 0024: contact-for-price items and photo-only listings.
-- price_on_request: the catalogue shows "Contact for price" instead of a price (customised items).
-- name_pending: a design listed from a photo before it had a name (placeholder "<Type> <code>").
alter table public.products add column if not exists price_on_request boolean not null default false;
alter table public.design_families add column if not exists name_pending boolean not null default false;

-- Renaming a design clears its "name needed" flag.
create or replace function public.rename_family(p_family uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare f record;
begin
  if not public.can_contribute() then raise exception 'No permission'; end if;
  if exists(select 1 from design_families where lower(design_name)=lower(trim(p_name)) and id<>p_family) then
    raise exception 'Design name "%" already belongs to another design family', p_name; end if;
  update design_families set design_name=trim(p_name), name_pending=false where id=p_family;
  update products set friendly_name = trim(p_name) || substring(friendly_name from position(' · ' in friendly_name)), updated_at=now()
    where family_id=p_family and position(' · ' in friendly_name) > 0;
  update products set friendly_name = trim(p_name), updated_at=now()
    where family_id=p_family and position(' · ' in friendly_name) = 0;
end $$;

-- A design listed from a photo without a name: call it "<Type> <design code>" until it gets one.
create or replace function public.set_placeholder_name(p_family uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.can_contribute() then raise exception 'No permission'; end if;
  select t.name || ' ' || f.code into v_name
    from design_families f join types t on t.div = f.div and t.code = f.type where f.id = p_family;
  if v_name is null then raise exception 'Design not found'; end if;
  update design_families set design_name = v_name, name_pending = true where id = p_family;
  update products set friendly_name = v_name || coalesce(substring(friendly_name from position(' · ' in friendly_name)), ''), updated_at = now()
    where family_id = p_family and position(' · ' in friendly_name) > 0;
  update products set friendly_name = v_name, updated_at = now()
    where family_id = p_family and position(' · ' in friendly_name) = 0;
  return v_name;
end $$;
revoke execute on function public.set_placeholder_name(uuid) from public, anon;
grant execute on function public.set_placeholder_name(uuid) to authenticated;

-- Catalogue: unpriced and contact-for-price items are listed too (price null = "Contact for price").
create or replace function public.get_catalogue()
 returns table(code text, name text, price numeric, description text, type_name text, photos text[], variants jsonb)
 language sql stable security definer set search_path to 'public'
as $function$
  with v as (
    select p.id, p.code sku, p.family_id fid, p.friendly_name, p.description,
           case when p.price_on_request or p.mrp is null or p.mrp <= 0 then null else p.mrp end mrp,
           p.size, p.finish, t.name type_name, t.size_unit, t.colour_variants, f.code fcode, f.design_name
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
      'price', v.mrp, 'sku', v.sku) order by v.size, v.finish) as variants
  from v join fam on fam.fid = v.fid
  group by v.fid
  order by min(v.type_name), coalesce(min(v.fcode), min(v.sku))
$function$;
