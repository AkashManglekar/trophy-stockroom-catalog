import { describe, expect, it } from "vitest";
import {
  draftFor,
  fillFromSale,
  guessType,
  hintsFor,
  linkCandidates,
  matchInvoice,
  mismatch,
} from "@/lib/qualify";

const line = (x: object) => ({
  id: "o1",
  split_of: null,
  product_id: null,
  item_name: "Medals",
  qty: 768,
  amount: 93672,
  ...x,
});

describe("qualify", () => {
  it("drafts: synced product prefilled, generic line blank, existing parts kept", () => {
    expect(
      draftFor([line({ product_id: "p1", qty: 10, amount: 1000 })])[0]!.parts[0],
    ).toMatchObject({ productId: "p1", qty: "10", amount: "1000" });
    expect(draftFor([line({})])[0]!.parts[0]!.productId).toBe("");
    const d = draftFor([
      line({}),
      {
        id: "c1",
        split_of: "o1",
        product_id: "p2",
        item_name: "x",
        qty: 300,
        amount: 36000,
        stock_mode: "already",
      },
    ]);
    expect(d[0]!.parts).toEqual([
      { partId: "c1", productId: "p2", qty: "300", amount: "36000", stockMode: "already" },
    ]);
  });
  it("mismatch and match invoice", () => {
    const d = draftFor([line({})])[0]!;
    const two = {
      ...d,
      parts: [
        { ...d.parts[0]!, productId: "a", qty: "400", amount: "1" },
        { productId: "b", qty: "368", amount: "1", stockMode: "reduce" as const },
      ],
    };
    expect(mismatch(two)).toEqual({ qty: 0, amount: 2 - 93672 });
    const m = matchInvoice(two);
    expect(m.parts.map((p) => Number(p.amount)).reduce((a, b) => a + b, 0)).toBeCloseTo(93672);
    expect(Number(m.parts[0]!.amount)).toBeCloseTo((93672 * 400) / 768, 1);
    expect(mismatch(m)).toEqual({ qty: 0, amount: 0 });
  });
  it("hints: recorded here, counted after, issued", () => {
    const h = hintsFor("p1", "2026-12-05", {
      appLines: [
        {
          doc_id: "SGN-S-1002",
          doc_date: "2026-12-04",
          product_id: "p1",
          qty: 600,
          customer: "Hamza",
        },
      ],
      counts: [{ product_id: "p1", created_at: "2026-12-08T10:00:00Z" }],
      issues: [
        { product_id: "p1", qty: 50, issued_on: "2026-12-05", purpose: "Event", issued_to: "WNS" },
      ],
      linkedDoc: "SGN-S-1002",
    });
    expect(h.map((x) => x.already)).toEqual([true, true, true]);
    expect(h[1]!.text).toMatch(/counted on 2026-12-08/);
  });
  it("link candidates: same customer near the date", () => {
    const c = linkCandidates({ date: "2026-12-10", customer: "HAMZA SPORTS", productIds: [] }, [
      {
        doc_id: "SGN-S-1002",
        doc_date: "2026-12-10",
        product_id: "p1",
        qty: 600,
        customer: "Hamza",
      },
      { doc_id: "SGN-S-0900", doc_date: "2026-10-01", product_id: "p1", qty: 1, customer: "Hamza" },
    ]);
    expect(c.map((x) => x.docId)).toEqual(["SGN-S-1002"]);
  });
});

describe("linking an invoice to a sale recorded here", () => {
  const sale = [
    {
      doc_id: "SGN-S-1003",
      doc_date: "2026-12-11",
      customer: "BNY",
      product_id: "a",
      qty: 6,
      amount: 3960,
    },
    {
      doc_id: "SGN-S-1003",
      doc_date: "2026-12-11",
      customer: "BNY",
      product_id: "b",
      qty: 2,
      amount: 1640,
    },
    {
      doc_id: "SGN-S-1003",
      doc_date: "2026-12-11",
      customer: "BNY",
      product_id: "c",
      qty: 2,
      amount: 1400,
    },
    {
      doc_id: "SGN-S-1003",
      doc_date: "2026-12-11",
      customer: "BNY",
      product_id: "d",
      qty: 6,
      amount: 4440,
    },
  ];
  const inv = [
    { lineId: "1", name: "Trophy", qty: 2, amount: 1640 },
    { lineId: "2", name: "Trophy", qty: 2, amount: 1400 },
    { lineId: "3", name: "Trophy", qty: 6, amount: 3960 },
    { lineId: "4", name: "Trophy", qty: 6, amount: 4440 },
  ].map((l) => ({
    ...l,
    exclude: false,
    parts: [
      { productId: "", qty: String(l.qty), amount: String(l.amount), stockMode: "reduce" as const },
    ],
  }));
  it("finds the sale by matching lines even when the customer name differs", () => {
    const c = linkCandidates(
      { date: "2026-12-10", customer: "Tanish Kantrod", productIds: [], lines: inv },
      sale,
    );
    expect(c[0]?.docId).toBe("SGN-S-1003");
  });
  it("fills each generic line with the sale's product, stock already reduced", () => {
    const out = fillFromSale(inv, sale);
    expect(out.map((l) => l.parts[0]!.productId)).toEqual(["b", "c", "a", "d"]);
    expect(out.every((l) => l.parts[0]!.stockMode === "already")).toBe(true);
  });
});

describe("guessing the product type from a Zoho line", () => {
  const types = [
    { div: "AP", code: "JRS", name: "Jersey" },
    { div: "TR", code: "MED", name: "Medal" },
    { div: "TR", code: "CUP", name: "Cup Trophy" },
  ];
  it("reads the line name", () => {
    expect(guessType("Sports Jersey", types)?.code).toBe("JRS");
    expect(guessType("Medals", types)?.code).toBe("MED");
    expect(guessType("Trophy", types)?.code).toBe("CUP");
    expect(guessType("Engraving", types)).toBeUndefined();
  });
});
