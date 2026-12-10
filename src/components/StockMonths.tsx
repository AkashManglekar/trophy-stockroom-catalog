import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { inr, type Family, type Product, type RefData } from "@/lib/domain";
import { variantLabel } from "@/lib/data";
import {
  lastMonthKeys,
  monthKeys,
  stockSeries,
  sumSeries,
  type MonthMove,
  type Series,
} from "@/lib/stock-months";
import { Card, CardTitle, Code } from "@/components/kit";
import { cn } from "@/lib/utils";

type Level = "div" | "type" | "family" | "product";
const NEXT: Record<Level, Level | null> = {
  div: "type",
  type: "family",
  family: "product",
  product: null,
};
const LEVEL_NAME: Record<Level, string> = {
  div: "Division",
  type: "Type",
  family: "Design",
  product: "Size / colour",
};
type Crumb = { level: Level; key: string; label: string };

export const useMoves = () =>
  useQuery({
    queryKey: ["stock_months"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("stock_movements_by_month");
      if (error) throw new Error(error.message);
      return (data ?? []) as MonthMove[];
    },
  });

const label = (k: string) =>
  new Date(`${k}-01T00:00:00`).toLocaleString("en-IN", { month: "short", year: "2-digit" });
const compact = (v: number, value: boolean) =>
  value
    ? v >= 1e5
      ? `₹${(v / 1e5).toFixed(1)}L`
      : v >= 1e3
        ? `₹${(v / 1e3).toFixed(1)}k`
        : `₹${Math.round(v)}`
    : Math.round(v).toLocaleString("en-IN");

/**
 * Month-wise stock with drilldown: all stock → division → type → design → size. Month-end stock
 * is rebuilt from bills and stock movements; value uses today's landed cost.
 */
export function StockMonths({
  products,
  families,
  ref_,
}: {
  products: Product[];
  families: Family[];
  ref_: RefData;
}) {
  const moves = useMoves();
  const [range, setRange] = useState<6 | 12 | 24 | 0>(12);
  const [value, setValue] = useState(false);
  const [path, setPath] = useState<Crumb[]>([]);

  const nowKey = new Date().toISOString().slice(0, 7);
  const firstKey = useMemo(() => {
    const ks = (moves.data ?? []).map((m) => m.month.slice(0, 7)).sort();
    return ks[0] ?? nowKey;
  }, [moves.data, nowKey]);
  const months = useMemo(() => {
    const all = monthKeys(firstKey < nowKey ? firstKey : nowKey, nowKey);
    if (!range) return all;
    const want = lastMonthKeys(range, nowKey);
    // Don't show empty months before the first stock arrived.
    return want.filter((k) => k >= all[0]!);
  }, [firstKey, nowKey, range]);

  const series = useMemo(
    () => stockSeries(products, moves.data ?? [], months),
    [products, moves.data, months],
  );
  const famBy = useMemo(() => new Map(families.map((f) => [f.id, f])), [families]);
  const level: Level = path.length ? (NEXT[path[path.length - 1]!.level] ?? "product") : "div";

  // Products inside the current node.
  const inNode = useMemo(
    () =>
      products.filter((p) =>
        path.every((c) =>
          c.level === "div"
            ? p.div === c.key
            : c.level === "type"
              ? `${p.div}|${p.type}` === c.key
              : c.level === "family"
                ? (p.family_id ?? p.id) === c.key
                : p.id === c.key,
        ),
      ),
    [products, path],
  );

  const keyOf = (p: Product): { key: string; label: string; sub?: string | undefined } => {
    if (level === "div")
      return { key: p.div, label: ref_.divisions.find((d) => d.code === p.div)?.name ?? p.div };
    if (level === "type")
      return {
        key: `${p.div}|${p.type}`,
        label: ref_.types.find((t) => t.div === p.div && t.code === p.type)?.name ?? p.type,
      };
    if (level === "family") {
      const f = p.family_id ? famBy.get(p.family_id) : undefined;
      const code = f?.code ?? p.code;
      return {
        key: p.family_id ?? p.id,
        label: code,
        ...(ref_.settings.show_names && f?.design_name ? { sub: f.design_name } : {}),
      };
    }
    return { key: p.id, label: p.code, sub: variantLabel(p, ref_, true) || undefined };
  };

  const n = months.length;
  const weight = (p: Product) => (value ? Number(p.landed ?? 0) : 1);
  const total = useMemo(
    () =>
      sumSeries(
        inNode.map((p) => ({ s: series.get(p.id)!, w: weight(p) })).filter((x) => x.s),
        n,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inNode, series, n, value],
  );
  const rows = useMemo(() => {
    const g = new Map<
      string,
      { key: string; label: string; sub?: string | undefined; items: Product[] }
    >();
    for (const p of inNode) {
      const k = keyOf(p);
      const r = g.get(k.key) ?? { ...k, items: [] };
      r.items.push(p);
      g.set(k.key, r);
    }
    return [...g.values()]
      .map((r) => ({
        ...r,
        s: sumSeries(
          r.items.map((p) => ({ s: series.get(p.id)!, w: weight(p) })).filter((x) => x.s),
          n,
        ),
      }))
      .filter((r) => r.s.end.some((v) => v !== 0) || r.s.received.some((v) => v !== 0))
      .sort((a, b) => (b.s.end[n - 1] ?? 0) - (a.s.end[n - 1] ?? 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inNode, series, n, value, level]);

  const fmt = (v: number) => (value ? inr(Math.round(v)) : Math.round(v).toLocaleString("en-IN"));
  const chart = months.map((k, i) => ({
    m: label(k),
    Stock: Math.round(total.end[i] ?? 0),
    Received: Math.round(total.received[i] ?? 0),
    Sold: Math.round(total.sold[i] ?? 0),
  }));
  const sum = (s: Series, f: keyof Series) => s[f].reduce((a, b) => a + b, 0);
  const startOf = (s: Series) =>
    (s.end[0] ?? 0) - (s.received[0] ?? 0) + (s.sold[0] ?? 0) - (s.adjusted[0] ?? 0);
  const nodeName = path.length ? path[path.length - 1]!.label : "All stock";
  const productHref = level === "product";

  const tip = {
    contentStyle: {
      background: "var(--card)",
      border: "1px solid var(--border)",
      borderRadius: 10,
      fontSize: 12,
    },
    formatter: (v: number) => fmt(v),
    cursor: { fill: "var(--muted)", opacity: 0.5 },
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Stock by month</CardTitle>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div
            className="inline-flex gap-1 rounded-full border bg-muted p-1"
            role="group"
            aria-label="Measure"
          >
            {[
              [false, "Units"],
              [true, "Value (cost)"],
            ].map(([v, l]) => (
              <button
                key={String(l)}
                aria-pressed={value === v}
                className={cn(
                  "rounded-full px-3 py-1 font-semibold",
                  value === v && "bg-card shadow-sm",
                )}
                onClick={() => setValue(v as boolean)}
              >
                {l as string}
              </button>
            ))}
          </div>
          <select
            aria-label="Months"
            className="rounded-full border bg-card px-3 py-1.5"
            value={range}
            onChange={(e) => setRange(Number(e.target.value) as 6 | 12 | 24 | 0)}
          >
            <option value={6}>Last 6 months</option>
            <option value={12}>Last 12 months</option>
            <option value={24}>Last 24 months</option>
            <option value={0}>Since the start</option>
          </select>
        </div>
      </div>

      <nav aria-label="Drilldown" className="flex flex-wrap items-center gap-1 text-sm">
        <button
          className={cn("rounded px-1.5 py-0.5 hover:bg-muted", !path.length && "font-bold")}
          onClick={() => setPath([])}
        >
          All stock
        </button>
        {path.map((c, i) => (
          <span key={c.key} className="flex items-center gap-1">
            <ChevronRight className="size-3.5 text-muted-foreground" />
            <button
              className={cn(
                "rounded px-1.5 py-0.5 hover:bg-muted",
                i === path.length - 1 && "font-bold",
              )}
              onClick={() => setPath(path.slice(0, i + 1))}
            >
              {c.label}
            </button>
          </span>
        ))}
      </nav>

      {moves.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading stock history…</p>
      ) : moves.error ? (
        <p className="text-sm text-destructive">
          Couldn't load stock history: {String(moves.error)}
        </p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <figure className="grid gap-1">
              <figcaption className="text-xs font-semibold text-muted-foreground">
                {nodeName} · month-end stock {value ? "value" : "units"}
              </figcaption>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="m" tickLine={false} axisLine={false} fontSize={11} />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={48}
                      tickFormatter={(v: number) => compact(v, value)}
                    />
                    <Tooltip {...tip} />
                    <Bar
                      dataKey="Stock"
                      fill="var(--primary)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </figure>
            <figure className="grid gap-1">
              <figcaption className="text-xs font-semibold text-muted-foreground">
                {nodeName} · received vs sold each month
              </figcaption>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chart}
                    margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
                    barGap={2}
                  >
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="m" tickLine={false} axisLine={false} fontSize={11} />
                    <YAxis
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={48}
                      tickFormatter={(v: number) => compact(v, value)}
                    />
                    <Tooltip {...tip} />
                    <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
                    <Bar
                      dataKey="Received"
                      fill="var(--primary)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="Sold"
                      fill="var(--accent)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </figure>
          </div>

          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr>
                  <th className="sticky left-0 bg-muted p-2">{LEVEL_NAME[level]}</th>
                  <th className="p-2 text-right">Opening</th>
                  <th className="p-2 text-right">Received</th>
                  <th className="p-2 text-right">Sold</th>
                  <th className="p-2 text-right" title="Physical counts and other corrections">
                    Adjusted
                  </th>
                  {months.map((k) => (
                    <th key={k} className="whitespace-nowrap p-2 text-right">
                      {label(k)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const inner = (
                    <span className="flex flex-wrap items-center gap-1.5">
                      {level === "family" || level === "product" ? (
                        <Code>{r.label}</Code>
                      ) : (
                        <b>{r.label}</b>
                      )}
                      {r.sub && <span className="text-xs text-muted-foreground">{r.sub}</span>}
                      {!productHref && <ChevronRight className="size-3.5 text-muted-foreground" />}
                    </span>
                  );
                  return (
                    <tr key={r.key} className="border-t hover:bg-muted/60">
                      <td className="sticky left-0 bg-card p-2">
                        {productHref ? (
                          <Link to="/products" search={{ sel: r.key }} className="hover:underline">
                            {inner}
                          </Link>
                        ) : (
                          <button
                            className="text-left"
                            onClick={() =>
                              setPath([...path, { level, key: r.key, label: r.label }])
                            }
                          >
                            {inner}
                          </button>
                        )}
                      </td>
                      <td className="p-2 text-right tabular-nums">{fmt(startOf(r.s))}</td>
                      <td className="p-2 text-right tabular-nums">{fmt(sum(r.s, "received"))}</td>
                      <td className="p-2 text-right tabular-nums">{fmt(sum(r.s, "sold"))}</td>
                      <td className="p-2 text-right tabular-nums">{fmt(sum(r.s, "adjusted"))}</td>
                      {r.s.end.map((v, i) => (
                        <td
                          key={months[i]}
                          className={cn(
                            "p-2 text-right tabular-nums",
                            i === n - 1 && "font-semibold",
                            v < 0 && "text-destructive",
                          )}
                        >
                          {fmt(v)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
                <tr className="border-t bg-muted/50 font-semibold">
                  <td className="sticky left-0 bg-muted p-2">Total</td>
                  <td className="p-2 text-right tabular-nums">{fmt(startOf(total))}</td>
                  <td className="p-2 text-right tabular-nums">{fmt(sum(total, "received"))}</td>
                  <td className="p-2 text-right tabular-nums">{fmt(sum(total, "sold"))}</td>
                  <td className="p-2 text-right tabular-nums">{fmt(sum(total, "adjusted"))}</td>
                  {total.end.map((v, i) => (
                    <td key={months[i]} className="p-2 text-right tabular-nums">
                      {fmt(v)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">
            Month columns show stock at the end of each month (this month: today). Tap a row to
            drill down. Opening = stock at the start of the first month shown. Value uses each
            size's current landed cost. Received counts bills and opening stock; Adjusted is
            physical counts and corrections.
          </p>
        </>
      )}
    </Card>
  );
}
