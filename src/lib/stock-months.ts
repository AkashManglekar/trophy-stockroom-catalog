/**
 * Month-wise stock. Every stock change is a received bill / opening line or an adjustment
 * (sales, physical counts…), so the stock at the end of a month is today's stock minus the net
 * movement of every later month.
 */
export type MonthMove = {
  product_id: string;
  month: string; // YYYY-MM-DD (first of month)
  received: number;
  sold: number;
  adjusted: number;
};

export type Series = {
  end: number[]; // month-end stock
  received: number[];
  sold: number[];
  adjusted: number[];
};

/** "YYYY-MM" keys from `from` to `to` inclusive. */
export function monthKeys(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

/** The last `n` month keys ending at `to` ("YYYY-MM"). */
export function lastMonthKeys(n: number, to: string): string[] {
  const [y, m] = to.split("-").map(Number) as [number, number];
  const start = new Date(Date.UTC(y, m - 1 - (n - 1), 1));
  return monthKeys(start.toISOString().slice(0, 7), to);
}

/**
 * Per product: month-end stock and the month's movements for each of `months` (ascending,
 * ending at the current month). Movements after the last month are subtracted too.
 */
export function stockSeries(
  products: { id: string; stock: number }[],
  moves: MonthMove[],
  months: string[],
): Map<string, Series> {
  const byP = new Map<string, Map<string, MonthMove>>();
  for (const mv of moves) {
    const k = mv.month.slice(0, 7);
    const m = byP.get(mv.product_id) ?? new Map<string, MonthMove>();
    const prev = m.get(k);
    m.set(
      k,
      prev
        ? {
            ...prev,
            received: prev.received + mv.received,
            sold: prev.sold + mv.sold,
            adjusted: prev.adjusted + mv.adjusted,
          }
        : mv,
    );
    byP.set(mv.product_id, m);
  }
  const last = months[months.length - 1] ?? "";
  const out = new Map<string, Series>();
  for (const p of products) {
    const m = byP.get(p.id) ?? new Map<string, MonthMove>();
    const net = (k: string) => {
      const x = m.get(k);
      return x ? x.received - x.sold + x.adjusted : 0;
    };
    // Movements dated after the window (shouldn't happen when the window ends today).
    let later = 0;
    for (const [k] of m) if (k > last) later += net(k);
    const n = months.length;
    const s: Series = {
      end: new Array<number>(n).fill(0),
      received: months.map((k) => m.get(k)?.received ?? 0),
      sold: months.map((k) => m.get(k)?.sold ?? 0),
      adjusted: months.map((k) => m.get(k)?.adjusted ?? 0),
    };
    let level = p.stock - later;
    for (let i = n - 1; i >= 0; i--) {
      s.end[i] = level;
      level -= net(months[i]!);
    }
    out.set(p.id, s);
  }
  return out;
}

/** Add series together, each multiplied by a weight (1 for units, landed cost for value). */
export function sumSeries(list: { s: Series; w: number }[], n: number): Series {
  const z = (): number[] => new Array<number>(n).fill(0);
  const t: Series = { end: z(), received: z(), sold: z(), adjusted: z() };
  for (const { s, w } of list)
    for (let i = 0; i < n; i++) {
      t.end[i]! += s.end[i]! * w;
      t.received[i]! += s.received[i]! * w;
      t.sold[i]! += s.sold[i]! * w;
      t.adjusted[i]! += s.adjusted[i]! * w;
    }
  return t;
}
