-- 0035: month-wise stock movements for the dashboard's stock drilldown.
-- Every stock change is either a received bill / opening line or an adjustments row (sales,
-- counts, opening fixes), so month-end stock is current stock minus later movements.
create or replace function public.stock_movements_by_month()
returns table (product_id uuid, month date, received integer, sold integer, adjusted integer)
language sql stable security invoker set search_path = public as $$
  select x.product_id, x.month, sum(x.received)::int, sum(x.sold)::int, sum(x.adjusted)::int
  from (
    select rl.product_id,
           date_trunc('month', case when r.receipt_type = 'bill' and r.bill_date is not null
                                    then r.bill_date::timestamp
                                    else (r.created_at at time zone 'Asia/Kolkata') end)::date as month,
           rl.received_qty as received, 0 as sold, 0 as adjusted
    from receipt_lines rl join receipts r on r.id = rl.receipt_id
    where r.reversed_at is null and rl.product_id is not null and rl.received_qty <> 0
    union all
    select a.product_id,
           date_trunc('month', a.created_at at time zone 'Asia/Kolkata')::date,
           0,
           case when a.reason ilike 'sale%' then -a.qty else 0 end,
           case when a.reason ilike 'sale%' then 0 else a.qty end
    from adjustments a
    where a.qty <> 0 and a.product_id is not null
  ) x
  group by x.product_id, x.month;
$$;
revoke all on function public.stock_movements_by_month() from public, anon;
grant execute on function public.stock_movements_by_month() to authenticated;
