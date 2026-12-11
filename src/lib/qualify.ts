/**
 * Qualifying a Zoho invoice / credit note by hand: each synced line becomes "parts" — stockroom
 * product, quantity, amount, and whether stock still has to come off. Pure helpers for the screen.
 */
export type Part = {
  partId?: string | undefined;
  productId: string;
  qty: string;
  amount: string;
  stockMode: "reduce" | "already";
};
export type DraftLine = {
  lineId: string;
  name: string;
  qty: number;
  amount: number;
  exclude: boolean;
  parts: Part[];
};
type L = {
  id: string;
  split_of: string | null;
  product_id: string | null;
  item_name: string | null;
  qty: number;
  amount: number | null;
  stock_mode?: string | null;
  review_status?: string | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Start from what's already there: existing parts, else the synced product, else a blank part. */
export function draftFor(lines: L[]): DraftLine[] {
  const originals = lines.filter((l) => !l.split_of && Number(l.qty) !== 0);
  return originals.map((o) => {
    const parts = lines
      .filter((p) => p.split_of === o.id)
      .map<Part>((p) => ({
        partId: p.id,
        productId: p.product_id ?? "",
        qty: String(Number(p.qty)),
        amount: String(r2(Number(p.amount ?? 0))),
        stockMode: p.stock_mode === "already" ? "already" : "reduce",
      }));
    return {
      lineId: o.id,
      name: o.item_name ?? "?",
      qty: Number(o.qty),
      amount: r2(Number(o.amount ?? 0)),
      exclude: o.review_status === "dismissed",
      parts: parts.length
        ? parts
        : [
            {
              productId: o.product_id ?? "",
              qty: String(Number(o.qty)),
              amount: String(r2(Number(o.amount ?? 0))),
              stockMode: "reduce",
            },
          ],
    };
  });
}

/** How far the parts are from the invoice line (0 = matches). */
export function mismatch(l: DraftLine) {
  if (l.exclude) return { qty: 0, amount: 0 };
  const q = l.parts.reduce((a, p) => a + (Number(p.qty) || 0), 0);
  const a = l.parts.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return { qty: r2(q - l.qty), amount: r2(a - l.amount) };
}

/** Make the parts add up to the invoice line: one part takes the line; several share the amount by quantity. */
export function matchInvoice(l: DraftLine): DraftLine {
  if (l.parts.length === 1)
    return { ...l, parts: [{ ...l.parts[0]!, qty: String(l.qty), amount: String(l.amount) }] };
  const total = l.parts.reduce((a, p) => a + (Number(p.qty) || 0), 0);
  if (!total) return l;
  let left = l.amount;
  const parts = l.parts.map((p, i) => {
    const share =
      i === l.parts.length - 1 ? r2(left) : r2((l.amount * (Number(p.qty) || 0)) / total);
    left -= share;
    return { ...p, amount: String(share) };
  });
  return { ...l, parts };
}

export type Hint = { text: string; already: boolean };
type AppLine = {
  doc_id: string;
  doc_date: string | null;
  product_id: string | null;
  qty: number;
  customer: string | null;
  amount?: number | null;
};
const sameLine = (a: { qty: number; amount: number }, b: AppLine) =>
  Number(b.qty) === Number(a.qty) && Math.abs(Number(b.amount ?? NaN) - a.amount) < 1;

const days = (a: string, b: string) =>
  Math.abs(Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`)) /
  86_400_000;

/** Signs that stock for this product already came off for this sale. */
export function hintsFor(
  productId: string,
  invoiceDate: string,
  ctx: {
    appLines: AppLine[];
    counts: { product_id: string; created_at: string | null }[];
    issues: {
      product_id: string;
      qty: number;
      issued_on: string | null;
      purpose: string | null;
      issued_to: string | null;
    }[];
    linkedDoc: string | null;
  },
): Hint[] {
  if (!productId) return [];
  const out: Hint[] = [];
  for (const a of ctx.appLines)
    if (a.product_id === productId && a.doc_date && days(a.doc_date, invoiceDate) <= 10)
      out.push({
        text: `Recorded here as ${a.doc_id} on ${a.doc_date} · ${Number(a.qty)} units${a.doc_id === ctx.linkedDoc ? " (linked)" : ""}`,
        already: a.doc_id === ctx.linkedDoc,
      });
  const count = ctx.counts
    .filter(
      (c) => c.product_id === productId && c.created_at && c.created_at.slice(0, 10) >= invoiceDate,
    )
    .sort((x, y) => String(x.created_at).localeCompare(String(y.created_at)))[0];
  if (count)
    out.push({
      text: `Physically counted on ${count.created_at!.slice(0, 10)}, after this sale — the count already reflects it`,
      already: true,
    });
  for (const i of ctx.issues)
    if (i.product_id === productId && i.issued_on && days(i.issued_on, invoiceDate) <= 15)
      out.push({
        text: `Issued from stock on ${i.issued_on} · ${i.qty} units${i.purpose ? ` · ${i.purpose}` : ""}${i.issued_to ? ` to ${i.issued_to}` : ""}`,
        already: true,
      });
  return out;
}

/** Sales recorded here that are probably this invoice: close in date, same customer or products. */
export function linkCandidates(
  doc: {
    date: string;
    customer: string;
    productIds: string[];
    /** invoice lines: same quantity + amount on a sale here is a strong match */
    lines?: { qty: number; amount: number }[];
  },
  appLines: AppLine[],
): { docId: string; date: string; customer: string; units: number; score: number }[] {
  const byDoc = new Map<string, AppLine[]>();
  for (const a of appLines) byDoc.set(a.doc_id, [...(byDoc.get(a.doc_id) ?? []), a]);
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9 ]/g, " ")
        .split(/\s+/)
        .filter(
          (w) =>
            w.length > 2 && !["pvt", "private", "limited", "ltd", "the", "mr", "mrs"].includes(w),
        ),
    );
  const cw = words(doc.customer);
  const out = [];
  for (const [docId, ls] of byDoc) {
    const d = ls[0]!.doc_date ?? "";
    if (!d || days(d, doc.date) > 14) continue;
    const sameCustomer = [...words(ls[0]!.customer ?? "")].some((w) => cw.has(w));
    const sameProducts = ls.some((l) => l.product_id && doc.productIds.includes(l.product_id));
    const docLines = doc.lines ?? [];
    const lineHits = docLines.filter((dl) => ls.some((l) => sameLine(dl, l))).length;
    if (!sameCustomer && !sameProducts && !lineHits) continue;
    out.push({
      docId,
      date: d,
      customer: ls[0]!.customer ?? "",
      units: ls.reduce((a, l) => a + Number(l.qty), 0),
      score:
        (sameCustomer ? 2 : 0) +
        (sameProducts ? 2 : 0) +
        (docLines.length ? (3 * lineHits) / docLines.length : 0) -
        days(d, doc.date) / 14,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Linking to a sale recorded here: an invoice line with the same quantity and amount as a line of
 * that sale takes its product (stock already reduced). Other parts whose product is on the sale
 * are marked "already reduced".
 */
export function fillFromSale(lines: DraftLine[], sale: AppLine[]): DraftLine[] {
  const used = new Set<number>();
  const prods = new Set(sale.map((a) => a.product_id ?? ""));
  return lines.map((l) => {
    if (l.exclude) return l;
    const k = sale.findIndex(
      (a, i) => !used.has(i) && a.product_id && sameLine({ qty: l.qty, amount: l.amount }, a),
    );
    if (k >= 0) {
      used.add(k);
      return {
        ...l,
        parts: [
          {
            partId: l.parts[0]?.partId,
            productId: sale[k]!.product_id!,
            qty: String(l.qty),
            amount: String(r2(l.amount)),
            stockMode: "already",
          },
        ],
      };
    }
    return {
      ...l,
      parts: l.parts.map((p) => (prods.has(p.productId) ? { ...p, stockMode: "already" } : p)),
    };
  });
}

/** Sales recorded here near an invoice's date, nearest first — for picking a link by hand. */
export function nearbySales(
  date: string,
  appLines: AppLine[],
  withinDays = 60,
): { docId: string; date: string; customer: string; units: number; amount: number }[] {
  const byDoc = new Map<string, AppLine[]>();
  for (const a of appLines) byDoc.set(a.doc_id, [...(byDoc.get(a.doc_id) ?? []), a]);
  return [...byDoc.entries()]
    .map(([docId, ls]) => ({
      docId,
      date: ls[0]!.doc_date ?? "",
      customer: ls[0]!.customer ?? "",
      units: ls.reduce((a, l) => a + Number(l.qty), 0),
      amount: r2(ls.reduce((a, l) => a + Number(l.amount ?? 0), 0)),
    }))
    .filter((x) => x.date && days(x.date, date) <= withinDays)
    .sort((a, b) => days(a.date, date) - days(b.date, date));
}

const TYPE_WORDS: [RegExp, string, string][] = [
  [/jersey/i, "AP", "JRS"],
  [/t-?shirt|tee\b/i, "AP", "TSH"],
  [/polo/i, "AP", "POL"],
  [/jacket/i, "AP", "JKT"],
  [/\bcap\b/i, "AP", "CAP"],
  [/short/i, "AP", "SHT"],
  [/track/i, "AP", "TRK"],
  [/sock/i, "AP", "SCK"],
  [/\bkit\b/i, "AP", "KIT"],
  [/ribbon/i, "TR", "RIB"],
  [/medal/i, "TR", "MED"],
  [/memento|momento/i, "TR", "MOM"],
  [/shield/i, "TR", "SHD"],
  [/plaque/i, "TR", "PLQ"],
  [/badge/i, "TR", "BDG"],
  [/turf/i, "IN", "TRF"],
  [/floor/i, "IN", "FLR"],
  [/\bnet\b/i, "IN", "NET"],
  [/\bmat\b/i, "IN", "MAT"],
  [/goal/i, "IN", "GPT"],
  [/fenc/i, "IN", "FEN"],
  [/light/i, "IN", "LGT"],
  [/paint|marking/i, "IN", "MRK"],
  [/trophy|cup/i, "TR", "CUP"],
];
/** Best guess of the product type from a Zoho line's name ("Sports Jersey" → Apparel · Jersey). */
export function guessType<T extends { div: string; code: string; name: string }>(
  name: string,
  types: T[],
): T | undefined {
  const byName = types.find((t) => new RegExp(`\\b${t.name}\\b`, "i").test(name));
  if (byName) return byName;
  for (const [re, div, code] of TYPE_WORDS)
    if (re.test(name)) {
      const t = types.find((x) => x.div === div && x.code === code);
      if (t) return t;
    }
  return undefined;
}
