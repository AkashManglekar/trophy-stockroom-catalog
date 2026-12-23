import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, CheckCircle2, Lightbulb, XCircle } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { inr } from "@/lib/domain";
import {
  countedCosts,
  saleTags,
  useBills,
  usePayments,
  useProducts,
  useRefData,
  useSaleCosts,
  useSaleMeta,
  useSales,
} from "@/lib/data";
import { billMoney } from "@/lib/finance";
import { useExpenses } from "@/lib/expenses-data";
import { computeMetrics, insights, type Insight, type Metrics } from "@/lib/founder";
import { lastMonthKeys, stockSeries } from "@/lib/stock-months";
import { useMoves } from "@/components/StockMonths";
import { Card, CardTitle, Code, Empty, Notice, PageHead } from "@/components/kit";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/founder")({
  head: () => ({ meta: [{ title: "Founder's dashboard · Sportagon Stockroom" }] }),
  component: FounderPage,
});

const PERIODS = [
  ["this", "This month"],
  ["last", "Last month"],
  ["3", "Last 3 months"],
  ["6", "Last 6 months"],
  ["12", "Last 12 months"],
  ["fy", "This financial year"],
] as const;
type PeriodKey = (typeof PERIODS)[number][0];

function periodMonths(k: PeriodKey, now = new Date()): string[] {
  const cur = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  if (k === "this") return [cur];
  if (k === "last") return lastMonthKeys(2, cur).slice(0, 1);
  if (k === "fy") {
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    const n = (now.getFullYear() - fyStartYear) * 12 + now.getMonth() - 3 + 1;
    return lastMonthKeys(n, cur);
  }
  return lastMonthKeys(Number(k), cur);
}
const mLabel = (k: string) =>
  new Date(`${k}-01T00:00:00`).toLocaleString("en-IN", { month: "short", year: "2-digit" });
const rs = (v: number) => (v < -0.5 ? `−${inr(Math.round(-v))}` : inr(Math.round(v)));
const short = (v: number) => {
  const a = Math.abs(v);
  const s =
    a >= 1e5
      ? `₹${(a / 1e5).toFixed(1)}L`
      : a >= 1e3
        ? `₹${(a / 1e3).toFixed(0)}k`
        : `₹${Math.round(a)}`;
  return v < -0.5 ? `−${s}` : s;
};

function FounderPage() {
  const { isOwner } = useAuth();
  const ref = useRefData();
  const products = useProducts();
  const sales = useSales(400);
  const saleMeta = useSaleMeta();
  const saleCosts = useSaleCosts();
  const bills = useBills();
  const payments = usePayments();
  const expenses = useExpenses(isOwner);
  const moves = useMoves();
  const [period, setPeriod] = useState<PeriodKey>("3");

  const m = useMemo(() => {
    if (!ref.data || !products.data || !sales.data || !moves.data) return null;
    const months = periodMonths(period);
    const ps = products.data.filter((p) => !p.is_sample);
    const live = sales.data.filter(
      (s) => Number(s.qty) !== 0 && !["draft", "void", "hold"].includes(s.doc_status ?? ""),
    );
    const inP = new Set(months);
    const activeBills = (bills.data ?? []).filter(
      (b) => b.receipt_type === "bill" && !b.reversed_at,
    );
    const purchases = activeBills
      .filter((b) => inP.has(String(b.bill_date ?? b.created_at).slice(0, 7)))
      .reduce((a, b) => a + Number(b.goods_value ?? 0) + Number(b.charges_total ?? 0), 0);
    const payables = activeBills.reduce((a, b) => a + billMoney(b, payments.data ?? []).balance, 0);
    const divs = ref.data.divisions.filter((d) => ps.some((p) => p.div === d.code));
    const targetMargin = divs.length
      ? Math.round(divs.reduce((a, d) => a + Number(d.target_margin ?? 45), 0) / divs.length)
      : 45;
    // Off-listing categories (Sports Goods) are reported as one line.
    const typeName = (p: { div: string; type: string }) => {
      const d = ref.data!.divisions.find((x) => x.code === p.div);
      if (d?.unlisted) return d.name;
      return ref.data!.types.find((t) => t.div === p.div && t.code === p.type)?.name ?? p.type;
    };
    return computeMetrics({
      months,
      sales: live as never,
      products: ps as never,
      series: stockSeries(ps, moves.data, months),
      expenses: expenses.data ?? [],
      purchases,
      payables,
      targetMargin,
      today: new Date().toISOString().slice(0, 10),
      typeName,
      entityOf: saleTags(saleMeta.data ?? []).entityOf as never,
      saleCosts: countedCosts(saleCosts.data ?? [], sales.data ?? []).map((c) => ({
        cost_date: c.cost_date,
        amount: Number(c.amount),
      })),
    });
  }, [
    saleMeta.data,
    saleCosts.data,
    ref.data,
    products.data,
    sales.data,
    moves.data,
    bills.data,
    payments.data,
    expenses.data,
    period,
  ]);

  if (!isOwner)
    return (
      <>
        <PageHead title="Founder's dashboard" />
        <Notice>Visible to the Super Admin only.</Notice>
      </>
    );
  if (!m) return <Empty>Loading the numbers…</Empty>;
  const tips = insights(m);

  return (
    <>
      <PageHead
        title="Founder's dashboard"
        lede="Profit, efficiency and where to improve — for the Experience Centre as a business."
      />
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period">
        {PERIODS.map(([k, l]) => (
          <button
            key={k}
            aria-pressed={period === k}
            onClick={() => setPeriod(k)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-semibold",
              period === k
                ? "border-primary bg-primary text-primary-foreground"
                : "bg-card hover:border-primary",
            )}
          >
            {l}
          </button>
        ))}
        <span className="self-center text-xs text-muted-foreground">
          {mLabel(m.months[0]!)}
          {m.n > 1 ? ` – ${mLabel(m.months[m.n - 1]!)}` : ""}
        </span>
      </div>

      {/* P&L headline */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <Tile
          k="Revenue"
          v={rs(m.revenue)}
          sub={`${m.invoices} invoices · before GST${
            Math.round(m.revenueProp)
              ? ` · Pvt Ltd ${rs(m.revenue - m.revenueProp)} · Prop ${rs(m.revenueProp)}`
              : ""
          }`}
        />
        <Tile
          k="Gross profit"
          v={rs(m.gross)}
          sub={
            m.grossMargin != null
              ? `${m.grossMargin.toFixed(1)}% margin · target ${m.targetMargin}%`
              : "—"
          }
          tone={m.grossMargin != null && m.grossMargin < m.targetMargin - 5 ? "bad" : "ok"}
        />
        <Tile
          k="Expenses"
          v={rs(m.opex)}
          sub={m.opexRatio != null ? `${m.opexRatio.toFixed(0)}% of revenue` : "—"}
        />
        <Tile
          k="Net profit"
          v={rs(m.net)}
          sub={m.netMargin != null ? `${m.netMargin.toFixed(1)}% net margin` : "—"}
          tone={m.net < 0 ? "bad" : "ok"}
        />
        <Tile
          k="Break-even sales"
          v={m.breakEven != null ? `${rs(m.breakEven)}/mo` : "—"}
          sub={`costs ${rs(m.monthlyOpex)}/mo · selling ${rs(m.revenue / m.n)}/mo`}
          tone={m.breakEven != null && m.revenue / m.n < m.breakEven ? "bad" : undefined}
        />
      </div>

      {/* Insights */}
      <Card>
        <CardTitle>
          <span className="flex items-center gap-1.5">
            <Lightbulb className="size-4" /> Insights & opportunities
          </span>
        </CardTitle>
        <div className="grid gap-2 lg:grid-cols-2">
          {tips.map((t, i) => (
            <InsightCard key={i} t={t} />
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Profit by month</CardTitle>
          <ProfitChart m={m} />
        </Card>
        <Card>
          <CardTitle>P&L</CardTitle>
          <PnlTable m={m} />
        </Card>
      </div>

      {/* Ratios */}
      <Card>
        <CardTitle>Commerce ratios</CardTitle>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Ratio
            k="Inventory turnover"
            v={m.turnover != null ? `${m.turnover.toFixed(1)}× / yr` : "—"}
            good={m.turnover != null ? m.turnover >= 4 : null}
            how="Cost of goods sold ÷ average stock (at cost), annualised. Trophy & gifting retail: 3–6×."
          />
          <Ratio
            k="Days of inventory"
            v={m.dio != null ? `${Math.round(m.dio)} days` : "—"}
            good={m.dio != null ? m.dio <= 90 : null}
            how="How long stock sits before it sells (365 ÷ turnover). Under 90 is healthy."
          />
          <Ratio
            k="GMROI"
            v={m.gmroi != null ? m.gmroi.toFixed(2) : "—"}
            good={m.gmroi != null ? m.gmroi >= 2.5 : null}
            how="Gross profit a year per ₹1 of average stock. 2.5+ strong, under 1.5 weak."
          />
          <Ratio
            k="Sell-through"
            v={m.sellThrough != null ? `${m.sellThrough.toFixed(0)}%` : "—"}
            good={m.sellThrough != null ? m.sellThrough >= 20 * m.n : null}
            how="Units sold ÷ (opening stock + units received) in the period."
          />
          <Ratio
            k="Gross margin (stock items)"
            v={m.stockMargin != null ? `${m.stockMargin.toFixed(1)}%` : "—"}
            good={m.stockMargin != null ? m.stockMargin >= m.targetMargin - 5 : null}
            how={`Margin on sales linked to a product, at landed cost. Target ${m.targetMargin}%.`}
          />
          <Ratio
            k="Net margin"
            v={m.netMargin != null ? `${m.netMargin.toFixed(1)}%` : "—"}
            good={m.netMargin != null ? m.netMargin >= 8 : null}
            how="Profit after all expenses ÷ revenue. Speciality retail typically 8–15%."
          />
          <Ratio
            k="Operating cost ratio"
            v={m.opexRatio != null ? `${m.opexRatio.toFixed(0)}%` : "—"}
            good={m.opexRatio != null ? m.opexRatio <= 35 : null}
            how="Expenses ÷ revenue. Lean stores stay under 30–35%."
          />
          <Ratio
            k="Average discount"
            v={m.discount != null ? `${m.discount.toFixed(1)}%` : "—"}
            good={m.discount != null ? m.discount <= 8 : null}
            how="How far below list (selling) price items actually went out."
          />
          <Ratio
            k="Months of stock cover"
            v={m.monthsCover != null ? m.monthsCover.toFixed(1) : "—"}
            good={m.monthsCover != null ? m.monthsCover <= 4 : null}
            how="Stock at cost ÷ cost of goods sold per month."
          />
          <Ratio
            k="Dead stock"
            v={m.deadShare != null ? `${m.deadShare.toFixed(0)}%` : "—"}
            good={m.deadShare != null ? m.deadShare <= 15 : null}
            how={`${rs(m.deadValue)} of stock unsold for 90+ days (items older than 60 days).`}
          />
          <Ratio
            k="Average invoice"
            v={m.avgInvoice != null ? rs(m.avgInvoice) : "—"}
            good={null}
            how={`${m.invoices} invoices to ${m.customers} customers in the period.`}
          />
          <Ratio
            k="Buying vs selling"
            v={m.buyToCogs != null ? `${m.buyToCogs.toFixed(2)}×` : "—"}
            good={m.buyToCogs != null ? m.buyToCogs <= 1.3 : null}
            how={`Purchases ${rs(m.purchases)} ÷ cost of goods sold ${rs(m.cogs)}. Above 1 = building stock.`}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Stock is valued at today's landed cost.{" "}
          {m.cogsEstimated &&
            `${rs(m.revenueOther)} of sales aren't linked to a product; their cost is estimated at the stock items' margin. `}
          Owed to vendors now: {rs(m.payables)} · unpaid invoices in the period: {rs(m.unpaid)}.
        </p>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Categories</CardTitle>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">Type</th>
                  <th className="p-2 text-right">Revenue</th>
                  <th className="p-2 text-right">Margin</th>
                  <th className="p-2 text-right">Stock</th>
                  <th className="p-2 text-right" title="Gross profit a year per ₹1 of stock">
                    GMROI
                  </th>
                </tr>
              </thead>
              <tbody>
                {m.categories.map((c) => (
                  <tr key={c.name} className="border-t">
                    <td className="p-2">{c.name}</td>
                    <td className="p-2 text-right tabular-nums">{rs(c.rev)}</td>
                    <td className="p-2 text-right tabular-nums">
                      {c.margin != null ? `${c.margin.toFixed(0)}%` : "—"}
                    </td>
                    <td className="p-2 text-right tabular-nums">{rs(c.stock)}</td>
                    <td
                      className={cn(
                        "p-2 text-right tabular-nums",
                        c.gmroi != null && c.gmroi < 1 && "text-destructive",
                      )}
                    >
                      {c.gmroi != null ? c.gmroi.toFixed(2) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card>
          <CardTitle>Where the money goes</CardTitle>
          {m.opexByCat.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No expenses in this period.{" "}
              <Link to="/expenses" className="text-primary hover:underline">
                Add expenses
              </Link>{" "}
              to see net profit.
            </p>
          ) : (
            <div className="grid gap-1.5">
              {m.opexByCat.map(([c, v]) => (
                <div key={c} className="grid gap-0.5">
                  <div className="flex justify-between text-sm">
                    <span>{c}</span>
                    <span className="tabular-nums">
                      {rs(v)}{" "}
                      <span className="text-xs text-muted-foreground">
                        ({m.revenue ? ((v / m.revenue) * 100).toFixed(0) : "—"}% of sales)
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted">
                    <div
                      className="h-1.5 rounded-full bg-primary"
                      style={{ width: `${(v / m.opex) * 100}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Top earners</CardTitle>
          {m.topProducts.length === 0 ? (
            <p className="text-sm text-muted-foreground">No linked sales in this period.</p>
          ) : (
            m.topProducts.map((x) => (
              <Link
                key={x.p.id}
                to="/products"
                search={{ sel: x.p.id }}
                className="flex items-center justify-between gap-2 text-sm hover:underline"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Code>{x.p.code}</Code>
                  <span className="truncate text-muted-foreground">{x.qty} sold</span>
                </span>
                <span className="tabular-nums">
                  {rs(x.rev)} ·{" "}
                  <span className="text-muted-foreground">
                    {x.rev ? (((x.rev - x.cogs) / x.rev) * 100).toFixed(0) : 0}%
                  </span>
                </span>
              </Link>
            ))
          )}
        </Card>
        <Card>
          <CardTitle>Cash stuck in slow stock</CardTitle>
          {m.dead.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing unsold for 90+ days.</p>
          ) : (
            m.dead.map((x) => (
              <Link
                key={x.p.id}
                to="/products"
                search={{ sel: x.p.id }}
                className="flex items-center justify-between gap-2 text-sm hover:underline"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Code>{x.p.code}</Code>
                  <span className="truncate text-muted-foreground">{x.p.stock} in stock</span>
                </span>
                <b className="tabular-nums">{rs(x.value)}</b>
              </Link>
            ))
          )}
        </Card>
      </div>
    </>
  );
}

function Tile({
  k,
  v,
  sub,
  tone,
}: {
  k: string;
  v: string;
  sub: string;
  tone?: "ok" | "bad" | undefined;
}) {
  return (
    <div className="panel grid content-start gap-1 p-3">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {k}
      </span>
      <b className={cn("text-xl tabular-nums sm:text-2xl", tone === "bad" && "text-destructive")}>
        {v}
      </b>
      <span className="text-[11.5px] text-muted-foreground">{sub}</span>
    </div>
  );
}

function Ratio({ k, v, good, how }: { k: string; v: string; good: boolean | null; how: string }) {
  return (
    <div className="grid content-start gap-1 rounded-xl border p-3">
      <span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {k}
        {good === true && (
          <span className="rounded-full bg-success/15 px-2 py-0.5 text-[10px] text-success">
            good
          </span>
        )}
        {good === false && (
          <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] text-destructive">
            watch
          </span>
        )}
      </span>
      <b className="text-xl tabular-nums">{v}</b>
      <span className="text-xs text-muted-foreground">{how}</span>
    </div>
  );
}

function InsightCard({ t }: { t: Insight }) {
  const Icon = t.tone === "good" ? CheckCircle2 : t.tone === "warn" ? AlertTriangle : XCircle;
  return (
    <div
      className={cn(
        "grid gap-1 rounded-xl border-l-4 bg-muted/40 p-3",
        t.tone === "good"
          ? "border-l-success"
          : t.tone === "warn"
            ? "border-l-warning"
            : "border-l-destructive",
      )}
    >
      <b className="flex items-start gap-1.5 text-sm">
        <Icon
          className={cn(
            "mt-0.5 size-4 shrink-0",
            t.tone === "good"
              ? "text-success"
              : t.tone === "warn"
                ? "text-warning"
                : "text-destructive",
          )}
          aria-label={t.tone === "good" ? "Good" : t.tone === "warn" ? "Watch" : "Problem"}
        />
        {t.title}
      </b>
      <p className="text-sm text-muted-foreground">{t.detail}</p>
      {t.action && (
        <p className="text-sm">
          <span className="font-semibold">Do: </span>
          {t.action}
        </p>
      )}
    </div>
  );
}

function ProfitChart({ m }: { m: Metrics }) {
  const data = m.byMonth.map((x) => ({
    m: mLabel(x.m),
    Revenue: Math.round(x.revenue),
    "Gross profit": Math.round(x.gross),
    "Net profit": Math.round(x.net),
  }));
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="m" tickLine={false} axisLine={false} fontSize={11} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} width={52} tickFormatter={short} />
          <ReferenceLine y={0} stroke="var(--border)" />
          <Tooltip
            formatter={(v: number) => inr(v)}
            contentStyle={{
              background: "var(--card)",
              border: "1px solid var(--border)",
              borderRadius: 10,
              fontSize: 12,
            }}
            cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="Revenue" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Gross profit" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={22} />
          <Bar dataKey="Net profit" fill="var(--success)" radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function PnlTable({ m }: { m: Metrics }) {
  const rows: [string, (x: Metrics["byMonth"][number]) => number, boolean?][] = [
    ["Revenue", (x) => x.revenue, true],
    ["Cost of goods", (x) => -x.cogs],
    ["Selling costs (courier, printing…)", (x) => -x.sell],
    ["Gross profit", (x) => x.gross, true],
    ["Expenses", (x) => -x.opex],
    ["Net profit", (x) => x.net, true],
  ];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="p-2 text-left" />
            {m.byMonth.map((x) => (
              <th key={x.m} className="whitespace-nowrap p-2 text-right">
                {mLabel(x.m)}
              </th>
            ))}
            {m.n > 1 && <th className="p-2 text-right">Total</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(([l, f, bold]) => {
            const total = m.byMonth.reduce((a, x) => a + f(x), 0);
            return (
              <tr key={l} className={cn("border-t", bold && "font-semibold")}>
                <td className="whitespace-nowrap p-2">{l}</td>
                {m.byMonth.map((x) => (
                  <td
                    key={x.m}
                    className={cn(
                      "p-2 text-right tabular-nums",
                      f(x) < 0 && l === "Net profit" && "text-destructive",
                    )}
                  >
                    {short(f(x))}
                  </td>
                ))}
                {m.n > 1 && (
                  <td
                    className={cn(
                      "p-2 text-right tabular-nums",
                      total < 0 && l === "Net profit" && "text-destructive",
                    )}
                  >
                    {short(total)}
                  </td>
                )}
              </tr>
            );
          })}
          <tr className="border-t text-xs text-muted-foreground">
            <td className="p-2">Net margin</td>
            {m.byMonth.map((x) => (
              <td key={x.m} className="p-2 text-right tabular-nums">
                {x.revenue ? `${((x.net / x.revenue) * 100).toFixed(0)}%` : "—"}
              </td>
            ))}
            {m.n > 1 && (
              <td className="p-2 text-right tabular-nums">
                {m.netMargin != null ? `${m.netMargin.toFixed(0)}%` : "—"}
              </td>
            )}
          </tr>
        </tbody>
      </table>
    </div>
  );
}
