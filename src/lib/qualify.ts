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
};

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
  doc: { date: string; customer: string; productIds: string[] },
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
    if (!sameCustomer && !sameProducts) continue;
    out.push({
      docId,
      date: d,
      customer: ls[0]!.customer ?? "",
      units: ls.reduce((a, l) => a + Number(l.qty), 0),
      score: (sameCustomer ? 2 : 0) + (sameProducts ? 2 : 0) - days(d, doc.date) / 14,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}
