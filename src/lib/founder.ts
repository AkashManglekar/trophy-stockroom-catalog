/**
 * Founder's dashboard: P&L, commerce ratios and rule-based insights for the Experience Centre.
 * Pure functions so the numbers are testable; the page gathers the inputs.
 */
import { expensesByMonth, monthlyRunRate, type Expense } from "@/lib/expenses";
import type { Series } from "@/lib/stock-months";

export type SaleLine = {
  doc_kind: string;
  doc_status: string | null;
  doc_no: string | null;
  doc_date: string;
  customer: string | null;
  product_id: string | null;
  qty: number;
  rate: number | null;
  amount: number | null;
};
export type Prod = {
  id: string;
  code: string;
  friendly_name: string;
  div: string;
  type: string;
  stock: number;
  landed: number | null;
  selling: number | null;
  created_at: string;
  sample_piece?: boolean | null;
};

export type Inputs = {
  months: string[]; // the period, "YYYY-MM", ascending
  sales: SaleLine[]; // all non-draft, non-void lines (any date)
  products: Prod[];
  series: Map<string, Series>; // month-end stock per product over `months`
  expenses: Expense[];
  purchases: number; // bills (goods + charges, ex GST) in the period
  payables: number; // owed to vendors now
  targetMargin: number; // % gross margin aimed for (settings)
  today: string; // YYYY-MM-DD
  typeName: (p: Prod) => string;
  /** courier, printing… paid to complete sales (count against gross profit) */
  saleCosts?: { cost_date: string; amount: number }[];
  /** which business billed the sale (see saleTags) */
  entityOf?: (s: SaleLine) => "pvt" | "prop" | null;
};

const ym = (d: string) => d.slice(0, 7);
const sign = (k: string) => (k === "credit" ? -1 : 1);
const pct = (a: number, b: number) => (b ? (a / b) * 100 : null);

export function computeMetrics(i: Inputs) {
  const n = i.months.length;
  const inP = new Set(i.months);
  const byId = new Map(i.products.map((p) => [p.id, p]));
  const lines = i.sales.filter((s) => inP.has(ym(s.doc_date)) && Number(s.qty) !== 0);

  // ----- P&L by month
  const z = () => new Array<number>(n).fill(0);
  const rev = z(),
    revStock = z(),
    cogs = z();
  let listValue = 0,
    soldValue = 0,
    unitsSold = 0;
  const docs = new Set<string>();
  let revenueProp = 0;
  const customers = new Set<string>();
  const byProd = new Map<string, { qty: number; rev: number; cogs: number }>();
  for (const s of lines) {
    const k = i.months.indexOf(ym(s.doc_date));
    const amt = sign(s.doc_kind) * Number(s.amount ?? 0);
    rev[k]! += amt;
    if (i.entityOf?.(s) === "prop") revenueProp += amt;
    if (s.doc_no && s.doc_kind === "invoice") docs.add(s.doc_no);
    if (s.customer && s.doc_kind === "invoice") customers.add(s.customer.trim().toLowerCase());
    const p = s.product_id ? byId.get(s.product_id) : undefined;
    if (!p) continue;
    const q = sign(s.doc_kind) * Number(s.qty);
    const c = q * Number(p.landed ?? 0);
    revStock[k]! += amt;
    cogs[k]! += c;
    unitsSold += q;
    const x = byProd.get(p.id) ?? { qty: 0, rev: 0, cogs: 0 };
    x.qty += q;
    x.rev += amt;
    x.cogs += c;
    byProd.set(p.id, x);
    if (Number(p.selling ?? 0) > 0 && s.rate != null && s.doc_kind === "invoice") {
      listValue += Number(p.selling) * Number(s.qty);
      soldValue += Number(s.rate) * Number(s.qty);
    }
  }
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const revenue = sum(rev);
  const revenueStock = sum(revStock);
  const revenueOther = revenue - revenueStock;
  const cogsKnown = sum(cogs);
  // Lines not linked to a product have no known cost: assume the stock items' margin.
  const stockMargin =
    revenueStock > 0 ? (revenueStock - cogsKnown) / revenueStock : i.targetMargin / 100;
  const cogsM = i.months.map((_, k) => cogs[k]! + (rev[k]! - revStock[k]!) * (1 - stockMargin));
  const cogsTotal = sum(cogsM);
  const exp = expensesByMonth(i.expenses, i.months);
  const opexM = exp.total;
  const opex = sum(opexM);
  const sellM = z();
  for (const c of i.saleCosts ?? []) {
    const k = i.months.indexOf(ym(c.cost_date));
    if (k >= 0) sellM[k]! += Number(c.amount ?? 0);
  }
  const sellCosts = sum(sellM);
  const grossM = i.months.map((_, k) => rev[k]! - cogsM[k]! - sellM[k]!);
  const netM = i.months.map((_, k) => grossM[k]! - opexM[k]!);
  const gross = sum(grossM);
  const net = sum(netM);
  const grossMargin = pct(gross, revenue);
  const netMargin = pct(net, revenue);
  const runRate = monthlyRunRate(i.expenses, i.months[n - 1] ?? ym(i.today));
  const monthlyOpex = Math.max(opex / Math.max(1, n), runRate);
  const breakEven = grossMargin && grossMargin > 0 ? monthlyOpex / (grossMargin / 100) : null;

  // ----- Inventory (at today's landed cost)
  const invEnd = z(),
    unitsEnd = z();
  let openUnits = 0,
    openValue = 0,
    received = 0;
  for (const p of i.products) {
    const s = i.series.get(p.id);
    if (!s) continue;
    const w = Number(p.landed ?? 0);
    for (let k = 0; k < n; k++) {
      invEnd[k]! += Math.max(0, s.end[k]!) * w;
      unitsEnd[k]! += Math.max(0, s.end[k]!);
    }
    const open = s.end[0]! - s.received[0]! + s.sold[0]! - s.adjusted[0]!;
    openUnits += Math.max(0, open);
    openValue += Math.max(0, open) * w;
    received += sum(s.received);
  }
  const endingInventory = invEnd[n - 1] ?? 0;
  const avgInventory = (openValue + sum(invEnd)) / (n + 1);
  const yearFactor = 12 / Math.max(1, n);
  const turnover = avgInventory > 0 ? (cogsTotal * yearFactor) / avgInventory : null;
  const dio = turnover && turnover > 0 ? 365 / turnover : null;
  const gmroi = avgInventory > 0 ? (gross * yearFactor) / avgInventory : null;
  const sellThrough = pct(unitsSold, openUnits + received);
  const monthlyCogs = cogsTotal / Math.max(1, n);
  const monthsCover = monthlyCogs > 0 ? endingInventory / monthlyCogs : null;

  // ----- Dead / slow stock: in stock, older than 60 days, no sale in 90 days
  const since90 = shiftDays(i.today, -90);
  const since60 = shiftDays(i.today, -60);
  const sold90 = new Set(
    i.sales.filter((s) => s.product_id && s.doc_date >= since90).map((s) => s.product_id!),
  );
  const stockValue = i.products.reduce(
    (a, p) => a + Math.max(0, p.stock) * Number(p.landed ?? 0),
    0,
  );
  const dead = i.products
    .filter((p) => p.stock > 0 && !sold90.has(p.id) && p.created_at.slice(0, 10) <= since60)
    .map((p) => ({ p, value: p.stock * Number(p.landed ?? 0) }))
    .sort((a, b) => b.value - a.value);
  const deadValue = dead.reduce((a, x) => a + x.value, 0);

  // ----- Stock-out risk: sold in the last 30 days, stock below 30 days of sales
  const since30 = shiftDays(i.today, -30);
  const sold30 = new Map<string, number>();
  for (const s of i.sales)
    if (s.product_id && s.doc_date >= since30)
      sold30.set(s.product_id, (sold30.get(s.product_id) ?? 0) + sign(s.doc_kind) * Number(s.qty));
  const stockout = [...sold30.entries()]
    .map(([id, q]) => ({ p: byId.get(id), q }))
    .filter((x): x is { p: Prod; q: number } => !!x.p && x.q > 0 && x.p.stock < x.q)
    .sort((a, b) => b.q - a.q);

  // ----- Categories
  const cat = new Map<string, { rev: number; gross: number; stock: number }>();
  for (const [id, x] of byProd) {
    const p = byId.get(id)!;
    const k = i.typeName(p);
    const c = cat.get(k) ?? { rev: 0, gross: 0, stock: 0 };
    c.rev += x.rev;
    c.gross += x.rev - x.cogs;
    cat.set(k, c);
  }
  for (const p of i.products) {
    const k = i.typeName(p);
    const c = cat.get(k) ?? { rev: 0, gross: 0, stock: 0 };
    c.stock += Math.max(0, p.stock) * Number(p.landed ?? 0);
    cat.set(k, c);
  }
  const categories = [...cat.entries()]
    .map(([name, c]) => ({
      name,
      ...c,
      margin: pct(c.gross, c.rev),
      gmroi: c.stock > 0 ? (c.gross * yearFactor) / c.stock : null,
    }))
    .filter((c) => c.rev || c.stock)
    .sort((a, b) => b.rev - a.rev || b.stock - a.stock);

  const topProducts = [...byProd.entries()]
    .map(([id, x]) => ({ p: byId.get(id)!, ...x }))
    .sort((a, b) => b.rev - a.rev);
  const top5Share = pct(
    topProducts.slice(0, 5).reduce((a, x) => a + x.rev, 0),
    revenueStock,
  );
  const unpaid = lines
    .filter(
      (s) =>
        s.doc_kind === "invoice" &&
        ["overdue", "sent", "partially_paid"].includes(s.doc_status ?? ""),
    )
    .reduce((a, s) => a + Number(s.amount ?? 0), 0);
  const overdue = lines
    .filter((s) => s.doc_kind === "invoice" && s.doc_status === "overdue")
    .reduce((a, s) => a + Number(s.amount ?? 0), 0);

  return {
    n,
    months: i.months,
    revenue,
    revenueProp,
    revenueStock,
    revenueOther,
    cogs: cogsTotal,
    sellCosts,
    cogsEstimated: revenueOther > 0,
    gross,
    grossMargin,
    stockMargin: revenueStock > 0 ? stockMargin * 100 : null,
    opex,
    opexByCat: [...exp.byCat.entries()].sort((a, b) => b[1] - a[1]),
    opexRatio: pct(opex, revenue),
    net,
    netMargin,
    runRate,
    monthlyOpex,
    breakEven,
    byMonth: i.months.map((m, k) => ({
      m,
      revenue: rev[k]!,
      cogs: cogsM[k]!,
      sell: sellM[k]!,
      gross: grossM[k]!,
      opex: opexM[k]!,
      net: netM[k]!,
    })),
    invoices: docs.size,
    customers: customers.size,
    avgInvoice: docs.size ? revenue / docs.size : null,
    unitsSold,
    discount: listValue > 0 ? (1 - soldValue / listValue) * 100 : null,
    stockValue,
    endingInventory,
    avgInventory,
    turnover,
    dio,
    gmroi,
    sellThrough,
    monthsCover,
    dead: dead.slice(0, 8),
    deadValue,
    deadShare: pct(deadValue, stockValue),
    stockout: stockout.slice(0, 8),
    categories,
    topProducts: topProducts.slice(0, 8),
    topProductCount: topProducts.length,
    top5Share,
    purchases: i.purchases,
    buyToCogs: cogsTotal > 0 ? i.purchases / cogsTotal : null,
    payables: i.payables,
    unpaid,
    overdue,
    targetMargin: i.targetMargin,
  };
}
export type Metrics = ReturnType<typeof computeMetrics>;

function shiftDays(d: string, days: number) {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
}

export type Insight = {
  tone: "good" | "warn" | "bad";
  title: string;
  detail: string;
  action?: string;
};

const r = (v: number) =>
  `${v < -0.5 ? "−" : ""}₹${Math.round(Math.abs(v)).toLocaleString("en-IN")}`;

/** Commerce insights from the ratios and trends, most important first. */
export function insights(m: Metrics): Insight[] {
  const out: (Insight & { w: number })[] = [];
  const add = (w: number, x: Insight) => out.push({ ...x, w });

  if (m.revenue <= 0) {
    add(100, {
      tone: "warn",
      title: "No sales recorded in this period",
      detail: "Ratios need sales. Record sales in Sales or sync Zoho invoices.",
    });
    return out;
  }

  // Profitability
  if (m.net < 0 && m.breakEven != null) {
    const gap = m.breakEven - m.revenue / m.n;
    add(95, {
      tone: "bad",
      title: `Running at a loss: ${r(-m.net)} in this period`,
      detail: `At a ${m.grossMargin?.toFixed(0)}% gross margin the centre needs about ${r(m.breakEven)} of sales a month to cover ${r(m.monthlyOpex)} of monthly costs — ${r(Math.max(0, gap))} more a month than now.`,
      action:
        "Lift sales (corporate / school tie-ups, events), raise margin on fast movers, or trim the largest fixed cost.",
    });
  } else if (m.net > 0 && m.netMargin != null) {
    add(40, {
      tone: m.netMargin >= 10 ? "good" : "warn",
      title: `Net margin ${m.netMargin.toFixed(1)}% — profit ${r(m.net)}`,
      detail:
        m.netMargin >= 10
          ? "Healthy for a speciality retail store (8–15% is typical)."
          : "Profitable but thin; small cost or price changes swing it.",
    });
  }
  if (m.opex === 0)
    add(90, {
      tone: "warn",
      title: "No expenses entered",
      detail: "Net profit equals gross profit until rent, salaries and bills are in Expenses.",
      action: "Add recurring costs in Expenses so net margin is real.",
    });

  if (m.grossMargin != null && m.grossMargin < m.targetMargin - 5)
    add(80, {
      tone: "bad",
      title: `Gross margin ${m.grossMargin.toFixed(0)}% is below your ${m.targetMargin}% target`,
      detail:
        m.discount != null && m.discount > 8
          ? `Sales are going out ${m.discount.toFixed(0)}% below list price on average — discounting is the main leak.`
          : "Prices or landed costs are off target.",
      action:
        "Review price rules on top sellers, cap discounts (use the floor price), and renegotiate with the costliest vendors.",
    });
  else if (m.discount != null && m.discount > 10)
    add(60, {
      tone: "warn",
      title: `Average discount ${m.discount.toFixed(0)}% off list`,
      detail:
        "Every 5% of discount at a 45% margin needs ~12% more volume to break even on profit.",
      action: "Offer bulk price tiers instead of ad-hoc discounts.",
    });

  if (m.opexRatio != null && m.opexRatio > 40)
    add(70, {
      tone: "warn",
      title: `Costs take ${m.opexRatio.toFixed(0)}% of sales`,
      detail: `Largest: ${m.opexByCat
        .slice(0, 2)
        .map(([c, v]) => `${c} ${r(v)}`)
        .join(", ")}. Lean stores keep operating costs under 30–35% of sales.`,
      action: "Grow sales per staff hour (B2B orders, online catalogue) before adding fixed costs.",
    });

  // Inventory efficiency
  if (m.turnover != null) {
    if (m.turnover < 3)
      add(75, {
        tone: "bad",
        title: `Stock turns only ${m.turnover.toFixed(1)}× a year (${Math.round(m.dio ?? 0)} days of stock)`,
        detail: `${r(m.avgInventory)} sits in stock on average. Trophy & gifting retail usually turns 3–6× a year.`,
        action:
          "Buy smaller, more often; push slow designs; order customised items against advance.",
      });
    else if (m.turnover >= 6)
      add(30, {
        tone: "good",
        title: `Fast stock turn: ${m.turnover.toFixed(1)}× a year`,
        detail: "Cash isn't stuck in stock. Watch for stock-outs on best sellers.",
      });
  }
  if (m.gmroi != null)
    add(m.gmroi < 1.5 ? 65 : 20, {
      tone: m.gmroi >= 2.5 ? "good" : m.gmroi >= 1.5 ? "warn" : "bad",
      title: `GMROI ${m.gmroi.toFixed(2)} — every ₹1 in stock earns ₹${m.gmroi.toFixed(2)} gross profit a year`,
      detail:
        "Above 2.5 is strong for speciality retail; below 1.5 means stock is too heavy for its margin.",
      ...(m.categories.length > 1
        ? {
            action: `Best category: ${[...m.categories].filter((c) => c.gmroi != null).sort((a, b) => (b.gmroi ?? 0) - (a.gmroi ?? 0))[0]?.name ?? "—"} — give it more range and display space.`,
          }
        : {}),
    });
  if (m.deadShare != null && m.deadShare > 15)
    add(72, {
      tone: m.deadShare > 30 ? "bad" : "warn",
      title: `${m.deadShare.toFixed(0)}% of stock (${r(m.deadValue)}) hasn't sold in 90 days`,
      detail: `Biggest: ${m.dead
        .slice(0, 3)
        .map((x) => x.p.code)
        .join(", ")}.`,
      action:
        "Bundle them into tournament kits, mark Clearance, or return/exchange with the vendor.",
    });
  if (m.stockout.length)
    add(68, {
      tone: "warn",
      title: `${m.stockout.length} best seller${m.stockout.length === 1 ? "" : "s"} below one month of stock`,
      detail: m.stockout
        .slice(0, 4)
        .map((x) => `${x.p.code} (${x.p.stock} left, sold ${x.q} in 30 days)`)
        .join(", "),
      action: "Reorder these first — a stock-out on a best seller loses the sale and the customer.",
    });
  if (m.buyToCogs != null && m.buyToCogs > 1.5 && m.purchases > 0)
    add(55, {
      tone: "warn",
      title: `Buying ${m.buyToCogs.toFixed(1)}× faster than selling`,
      detail: `${r(m.purchases)} bought vs ${r(m.cogs)} of stock sold (at cost) in this period.`,
      action:
        "Fine for a season build-up; otherwise pause reorders on categories with over 3 months of cover.",
    });
  if (m.monthsCover != null && m.monthsCover > 6)
    add(50, {
      tone: "warn",
      title: `${m.monthsCover.toFixed(1)} months of stock on hand`,
      detail: "At the current selling pace, stock lasts over half a year.",
      action: "Shift buying to made-to-order for low-volume designs.",
    });

  // Sales mix and cash
  if (m.top5Share != null && m.top5Share > 60 && m.topProductCount >= 8)
    add(35, {
      tone: "warn",
      title: `Top 5 items make ${m.top5Share.toFixed(0)}% of stock sales`,
      detail: "Sales are concentrated; a supplier issue on one hurts.",
      action: "Keep a second vendor for each top seller.",
    });
  if (m.revenue > 0 && m.overdue / m.revenue > 0.2)
    add(62, {
      tone: "bad",
      title: `${r(m.overdue)} of invoices overdue (${((m.overdue / m.revenue) * 100).toFixed(0)}% of sales)`,
      detail: "Profit on paper isn't cash in the bank.",
      action: "Chase overdue invoices weekly; take 50% advance on custom orders.",
    });
  if (m.revenueOther / m.revenue > 0.3)
    add(45, {
      tone: "warn",
      title: `${((m.revenueOther / m.revenue) * 100).toFixed(0)}% of sales aren't linked to a product`,
      detail:
        "Their cost is estimated at the stock items' margin, so margins and turnover are approximate.",
      action: "Link Zoho items to products in Sales so every sale has a real cost.",
    });
  if (m.n >= 2) {
    const a = m.byMonth[m.n - 2]!.revenue;
    const b = m.byMonth[m.n - 1]!.revenue;
    if (a > 0) {
      const g = ((b - a) / a) * 100;
      if (Math.abs(g) >= 15)
        add(42, {
          tone: g > 0 ? "good" : "warn",
          title: `Sales ${g > 0 ? "up" : "down"} ${Math.abs(g).toFixed(0)}% month on month`,
          detail: `${r(b)} vs ${r(a)} the month before${g < 0 ? " (the current month may still be in progress)" : ""}.`,
        });
    }
  }
  if (m.avgInvoice != null && m.customers > 0)
    add(15, {
      tone: "good",
      title: `${m.invoices} invoices · average ${r(m.avgInvoice)}`,
      detail: `${m.customers} customers in this period. Bigger tickets come from institutions — schools, corporates, academies.`,
      action: "Pitch annual award contracts to repeat customers.",
    });

  return out.sort((a, b) => b.w - a.w).map(({ w: _w, ...x }) => x);
}
