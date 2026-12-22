import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { inr, type Product } from "@/lib/domain";
import { Card, CardTitle, Code } from "@/components/kit";
import { cn } from "@/lib/utils";

type Line = {
  source?: string;
  doc_id?: string;
  doc_kind: string;
  doc_status: string | null;
  doc_no: string | null;
  doc_date: string;
  customer: string | null;
  product_id: string | null;
  item_name: string | null;
  qty: number;
  amount: number | null;
};

const sign = (k: string) => (k === "credit" ? -1 : 1);
const k = (v: number) =>
  v >= 1e5
    ? `₹${(v / 1e5).toFixed(1)}L`
    : v >= 1e3
      ? `₹${(v / 1e3).toFixed(0)}k`
      : `₹${Math.round(v)}`;

/** This month's sales in detail: pace, invoices, customers, top items, collections. */
export function SalesThisMonth({
  sales,
  products,
  showMargin,
  costs = [],
  tags,
}: {
  sales: Line[];
  products: Product[];
  showMargin: boolean;
  /** courier, printing… paid to complete sales */
  costs?: { cost_date: string; amount: number }[];
  /** Pvt Ltd / Proprietorship and paid flags (see saleTags) */
  tags?: {
    entityOf: (s: Line) => "pvt" | "prop" | null;
    paidOf: (s: Line) => boolean;
  };
}) {
  const d = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const mo = now.getMonth();
    const thisM = `${y}-${String(mo + 1).padStart(2, "0")}`;
    const prev = new Date(y, mo - 1, 1);
    const prevM = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
    const day = now.getDate();
    const daysIn = new Date(y, mo + 1, 0).getDate();
    const live = sales.filter(
      (s) => Number(s.qty) !== 0 && !["draft", "void", "hold"].includes(s.doc_status ?? ""),
    );
    const cur = live.filter((s) => s.doc_date.slice(0, 7) === thisM);
    const prevToDate = live.filter(
      (s) => s.doc_date.slice(0, 7) === prevM && Number(s.doc_date.slice(8, 10)) <= day,
    );
    const amt = (s: Line) => sign(s.doc_kind) * Number(s.amount ?? 0);
    const revenue = cur.reduce((a, s) => a + amt(s), 0);
    const prevRev = prevToDate.reduce((a, s) => a + amt(s), 0);
    const byId = new Map(products.map((p) => [p.id, p]));
    const daily = Array.from({ length: daysIn }, (_, i) => ({ d: String(i + 1), Sales: 0 }));
    const items = new Map<
      string,
      { label: string; code?: string; qty: number; rev: number; cost: number }
    >();
    const cust = new Map<string, { name: string; rev: number; docs: Set<string> }>();
    const docs = new Set<string>();
    let units = 0,
      cost = 0,
      linkedRev = 0,
      paid = 0,
      unpaid = 0,
      overdue = 0,
      unlinked = 0,
      pvt = 0,
      prop = 0;
    for (const s of cur) {
      const a = amt(s);
      if (tags?.entityOf(s) === "prop") prop += a;
      else pvt += a;
      const dd = Number(s.doc_date.slice(8, 10));
      if (daily[dd - 1]) daily[dd - 1]!.Sales += a;
      if (s.doc_no && s.doc_kind === "invoice") docs.add(s.doc_no);
      const p = s.product_id ? byId.get(s.product_id) : undefined;
      const key = p?.id ?? `n:${(s.item_name ?? "Other").toLowerCase()}`;
      const it = items.get(key) ?? {
        label: p ? p.friendly_name : (s.item_name ?? "Other"),
        ...(p ? { code: p.code } : {}),
        qty: 0,
        rev: 0,
        cost: 0,
      };
      const q = sign(s.doc_kind) * Number(s.qty);
      it.qty += q;
      it.rev += a;
      if (p) {
        it.cost += q * Number(p.landed ?? 0);
        cost += q * Number(p.landed ?? 0);
        linkedRev += a;
        units += q;
      } else unlinked += a;
      items.set(key, it);
      if (s.customer && s.doc_kind === "invoice") {
        const ck = s.customer.trim().toLowerCase();
        const c = cust.get(ck) ?? { name: s.customer.trim(), rev: 0, docs: new Set<string>() };
        c.rev += a;
        if (s.doc_no) c.docs.add(s.doc_no);
        cust.set(ck, c);
      }
      if (s.doc_kind === "invoice") {
        if (tags ? tags.paidOf(s) : s.doc_status === "paid") paid += a;
        else {
          unpaid += a;
          if (s.doc_status === "overdue") overdue += a;
        }
      }
    }
    const extra = costs
      .filter((c) => c.cost_date.slice(0, 7) === thisM)
      .reduce((a, c) => a + Number(c.amount ?? 0), 0);
    return {
      revenue,
      prevRev,
      change: prevRev > 0 ? ((revenue - prevRev) / prevRev) * 100 : null,
      projected: day > 0 ? (revenue / day) * daysIn : revenue,
      day,
      daysIn,
      invoices: docs.size,
      avg: docs.size ? revenue / docs.size : null,
      customers: cust.size,
      units,
      margin: linkedRev > 0 ? ((linkedRev - cost - extra) / linkedRev) * 100 : null,
      extra,
      daily: daily.map((x) => ({ ...x, Sales: Math.round(x.Sales) })),
      items: [...items.values()].sort((a, b) => b.rev - a.rev).slice(0, 6),
      customersTop: [...cust.values()].sort((a, b) => b.rev - a.rev).slice(0, 5),
      paid,
      unpaid,
      overdue,
      pvt,
      prop,
      unlinked,
      monthName: now.toLocaleString("en-IN", { month: "long" }),
    };
  }, [sales, products, costs]);

  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle>Sales this month · {d.monthName}</CardTitle>
        <Link to="/sales" className="text-xs font-semibold text-primary hover:underline">
          All sales →
        </Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label="Sales so far"
          value={inr(Math.round(d.revenue))}
          sub={`${
            d.change != null
              ? `${d.change >= 0 ? "▲" : "▼"} ${Math.abs(d.change).toFixed(0)}% vs same days last month`
              : `day ${d.day} of ${d.daysIn}`
          }${
            Math.round(d.prop)
              ? ` · Pvt Ltd ${inr(Math.round(d.pvt))} · Prop ${inr(Math.round(d.prop))}`
              : ""
          }`}
          tone={d.change != null && d.change < 0 ? "bad" : undefined}
        />
        <Stat
          label="On pace for"
          value={inr(Math.round(d.projected))}
          sub={`at today's daily rate`}
        />
        <Stat
          label="Invoices"
          value={String(d.invoices)}
          sub={d.avg != null ? `avg ${inr(Math.round(d.avg))}` : "—"}
        />
        <Stat
          label="Customers"
          value={String(d.customers)}
          sub={`${d.units} units of stock sold`}
        />
        {showMargin && (
          <Stat
            label="Margin on stock items"
            value={d.margin != null ? `${d.margin.toFixed(0)}%` : "—"}
            sub={
              d.extra > 0.5
                ? `at landed cost, after ${inr(Math.round(d.extra))} courier & other costs`
                : "at landed cost"
            }
          />
        )}
        <Stat
          label="Still to collect"
          value={inr(Math.round(d.unpaid))}
          sub={
            d.overdue > 0.5
              ? `${inr(Math.round(d.overdue))} overdue`
              : `${inr(Math.round(d.paid))} paid`
          }
          tone={d.overdue > 0.5 ? "bad" : undefined}
        />
      </div>
      <figure className="grid gap-1">
        <figcaption className="text-xs font-semibold text-muted-foreground">
          Sales by day
        </figcaption>
        <div className="h-40">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.daily} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey="d" tickLine={false} axisLine={false} fontSize={10} interval={2} />
              <YAxis tickLine={false} axisLine={false} fontSize={10} width={44} tickFormatter={k} />
              <Tooltip
                formatter={(v: number) => inr(v)}
                labelFormatter={(l) => `${d.monthName} ${l}`}
                contentStyle={{
                  background: "var(--card)",
                  border: "1px solid var(--border)",
                  borderRadius: 10,
                  fontSize: 12,
                }}
                cursor={{ fill: "var(--muted)", opacity: 0.5 }}
              />
              <Bar dataKey="Sales" fill="var(--primary)" radius={[3, 3, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
            Top items
          </h4>
          {d.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No sales yet this month.</p>
          ) : (
            d.items.map((it) => (
              <div
                key={(it.code ?? "") + it.label}
                className="flex items-center justify-between gap-2 text-sm"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {it.code && <Code>{it.code}</Code>}
                  <span className="truncate">{it.label}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {it.qty} · <b className="text-foreground">{inr(Math.round(it.rev))}</b>
                </span>
              </div>
            ))
          )}
          {d.unlinked > 0.5 && (
            <p className="text-xs text-muted-foreground">
              {inr(Math.round(d.unlinked))} of sales are items not linked to a product —{" "}
              <Link to="/sales" className="text-primary hover:underline">
                link them
              </Link>{" "}
              for accurate margins.
            </p>
          )}
        </div>
        <div className="grid content-start gap-1.5">
          <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
            Top customers
          </h4>
          {d.customersTop.length === 0 ? (
            <p className="text-sm text-muted-foreground">—</p>
          ) : (
            d.customersTop.map((c) => (
              <div key={c.name} className="flex items-center justify-between gap-2 text-sm">
                <span className="truncate">{c.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {c.docs.size} inv · <b className="text-foreground">{inr(Math.round(c.rev))}</b>
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </Card>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "bad" | undefined;
}) {
  return (
    <div className="grid content-start gap-0.5 rounded-xl bg-muted/60 p-2.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </span>
      <b className="text-lg tabular-nums">{value}</b>
      <span className={cn("text-xs text-muted-foreground", tone === "bad" && "text-destructive")}>
        {sub}
      </span>
    </div>
  );
}
