import { describe, expect, it } from "vitest";
import { amountInMonth, monthlyRunRate, type Expense } from "@/lib/expenses";
import { computeMetrics, insights } from "@/lib/founder";
import { stockSeries } from "@/lib/stock-months";

const e = (x: Partial<Expense>): Expense => ({
  id: "e",
  title: "Rent",
  category: "Rent",
  amount: 30000,
  expense_date: "2026-10-05",
  recurrence: "monthly",
  end_date: null,
  paid_via: null,
  notes: null,
  ...x,
});

describe("expenses", () => {
  it("books recurring and one-off expenses in the right months", () => {
    expect(amountInMonth(e({}), "2026-09")).toBe(0);
    expect(amountInMonth(e({}), "2026-12")).toBe(30000);
    expect(amountInMonth(e({ end_date: "2026-11-30" }), "2026-12")).toBe(0);
    expect(amountInMonth(e({ recurrence: "quarterly" }), "2027-01")).toBe(30000);
    expect(amountInMonth(e({ recurrence: "quarterly" }), "2026-12")).toBe(0);
    expect(amountInMonth(e({ recurrence: "yearly" }), "2027-10")).toBe(30000);
    expect(amountInMonth(e({ recurrence: "none" }), "2026-10")).toBe(30000);
    expect(amountInMonth(e({ recurrence: "none" }), "2026-11")).toBe(0);
  });
  it("monthly run-rate spreads quarterly and yearly costs", () => {
    const list = [e({}), e({ amount: 12000, recurrence: "yearly" }), e({ amount: 9000, recurrence: "quarterly" })];
    expect(monthlyRunRate(list, "2026-12")).toBe(30000 + 1000 + 3000);
  });
});

describe("founder metrics", () => {
  const products = [
    { id: "a", code: "TC-1", friendly_name: "A", div: "TR", type: "CUP", stock: 40, landed: 100, selling: 250, created_at: "2026-08-01" },
    { id: "b", code: "TC-2", friendly_name: "B", div: "TR", type: "MED", stock: 100, landed: 50, selling: 120, created_at: "2026-08-01" },
  ];
  const sales = [
    { doc_kind: "invoice", doc_status: "paid", doc_no: "I1", doc_date: "2026-11-10", customer: "X", product_id: "a", qty: 10, rate: 250, amount: 2500 },
    { doc_kind: "invoice", doc_status: "paid", doc_no: "I2", doc_date: "2026-12-02", customer: "Y", product_id: "a", qty: 10, rate: 200, amount: 2000 },
  ];
  const months = ["2026-11", "2026-12"];
  const moves = [
    { product_id: "a", month: "2026-11-01", received: 0, sold: 10, adjusted: 0 },
    { product_id: "a", month: "2026-12-01", received: 0, sold: 10, adjusted: 0 },
  ];
  const m = computeMetrics({
    months,
    sales,
    products,
    series: stockSeries(products, moves, months),
    expenses: [e({ amount: 1000, expense_date: "2026-11-01" })],
    purchases: 0,
    payables: 0,
    targetMargin: 45,
    today: "2026-12-10",
    typeName: (p) => p.type,
  });
  it("P&L", () => {
    expect(m.revenue).toBe(4500);
    expect(m.cogs).toBe(2000);
    expect(m.gross).toBe(2500);
    expect(m.opex).toBe(2000);
    expect(m.net).toBe(500);
    expect(Math.round(m.netMargin!)).toBe(11);
    expect(m.invoices).toBe(2);
  });
  it("courier, printing and other sale costs come off gross profit", () => {
    const m2 = computeMetrics({
      months,
      sales,
      products,
      series: stockSeries(products, moves, months),
      expenses: [],
      purchases: 0,
      payables: 0,
      targetMargin: 45,
      today: "2026-12-10",
      typeName: (p) => p.type,
      saleCosts: [
        { cost_date: "2026-12-02", amount: 300 },
        { cost_date: "2025-01-01", amount: 999 },
      ],
    });
    expect(m2.sellCosts).toBe(300);
    expect(m2.gross).toBe(2200);
    expect(m2.byMonth[1]!.sell).toBe(300);
  });
  it("ratios", () => {
    // stock at cost: open a=60×100+b=100×50=11000, Nov 10000, Dec 9000 → avg 10000
    expect(m.avgInventory).toBe(10000);
    expect(m.turnover).toBeCloseTo((2000 * 6) / 10000);
    expect(m.discount).toBeCloseTo(10); // 4500 sold vs 5000 list
    // B never sold and is older than 60 days → dead stock
    expect(m.dead[0]!.p.code).toBe("TC-2");
  });
  it("insights flag slow stock and dead stock", () => {
    const t = insights(m).map((x) => x.title).join(" | ");
    expect(t).toMatch(/Stock turns only/);
    expect(t).toMatch(/hasn't sold in 90 days/);
  });
});
