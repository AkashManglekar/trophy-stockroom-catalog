/** Expenses for the founder's P&L: one-off, or repeating monthly / quarterly / yearly. */
export type Expense = {
  id: string;
  title: string;
  category: string;
  amount: number;
  expense_date: string; // the date of a one-off; the first occurrence of a recurring one
  recurrence: "none" | "monthly" | "quarterly" | "yearly" | string;
  end_date: string | null;
  paid_via: string | null;
  notes: string | null;
};

export const EXPENSE_CATEGORIES = [
  "Salary",
  "Rent",
  "Electricity",
  "Internet & phone",
  "Marketing",
  "Packaging & consumables",
  "Transport & delivery",
  "Repairs & maintenance",
  "Software & subscriptions",
  "Professional fees",
  "Bank & payment charges",
  "Other",
] as const;

export const RECURRENCE = [
  ["none", "One-off"],
  ["monthly", "Every month"],
  ["quarterly", "Every 3 months"],
  ["yearly", "Every year"],
] as const;

const STEP: Record<string, number> = { monthly: 1, quarterly: 3, yearly: 12 };
const mIndex = (ym: string) => {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return y * 12 + (m - 1);
};

/** Amount booked in month `ym` ("YYYY-MM") by one expense. */
export function amountInMonth(e: Expense, ym: string): number {
  const start = e.expense_date.slice(0, 7);
  if (e.recurrence === "none" || !STEP[e.recurrence]) return start === ym ? Number(e.amount) : 0;
  const step = STEP[e.recurrence]!;
  const d = mIndex(ym) - mIndex(start);
  if (d < 0 || d % step !== 0) return 0;
  if (e.end_date && ym > e.end_date.slice(0, 7)) return 0;
  return Number(e.amount);
}

/** Total expenses per month for the given months, and per category. */
export function expensesByMonth(list: Expense[], months: string[]) {
  const total = months.map((m) => list.reduce((a, e) => a + amountInMonth(e, m), 0));
  const byCat = new Map<string, number>();
  for (const e of list)
    for (const m of months) {
      const v = amountInMonth(e, m);
      if (v) byCat.set(e.category, (byCat.get(e.category) ?? 0) + v);
    }
  return { total, byCat };
}

/** What recurring expenses cost per month on average (quarterly / 3, yearly / 12), as of `ym`. */
export function monthlyRunRate(list: Expense[], ym: string): number {
  return list.reduce((a, e) => {
    const step = STEP[e.recurrence];
    if (!step) return a;
    if (e.expense_date.slice(0, 7) > ym) return a;
    if (e.end_date && e.end_date.slice(0, 7) < ym) return a;
    return a + Number(e.amount) / step;
  }, 0);
}

export const isActiveRecurring = (e: Expense, ym: string) =>
  e.recurrence !== "none" && !(e.end_date && e.end_date.slice(0, 7) < ym);
