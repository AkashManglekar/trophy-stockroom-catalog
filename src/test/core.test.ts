import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  type Division,
  type Product,
  type ProductType,
  type RefData,
} from "@/lib/domain";
import { computePrice } from "@/lib/pricing";
import {
  designNameProblem,
  friendlyName,
  matchKey,
  normaliseSize,
  specCode,
  stripTax,
} from "@/lib/naming";
import { gstinAutofill, vendorIssues } from "@/lib/gst";
import { type Draft } from "@/lib/draft";
import { planDraft } from "@/lib/receive-plan";
import { pendingDetails } from "@/lib/data";

const TR: Division = {
  code: "TR",
  name: "Trophies & Awards",
  letter: "T",
  freight_pct: 5,
  packaging: 20,
  rounding: 10,
  target_margin: 45,
  floor_margin: 30,
  bulk_pct: 10,
  bulk_min_qty: 25,
  pricing_mode: "bands",
  sort: 1,
  unlisted: false,
};
const AP: Division = {
  ...TR,
  code: "AP",
  name: "Apparel",
  letter: "A",
  freight_pct: 4,
  packaging: 15,
  target_margin: 40,
  floor_margin: 25,
  bulk_pct: 12,
  bulk_min_qty: 15,
};
const CUP: ProductType = {
  id: "1",
  div: "TR",
  code: "CUP",
  name: "Cup Trophy",
  letter: "C",
  colour_variants: false,
  size_unit: "in",
  uom: "pcs",
  hsn: "83062920",
  gst: 18,
  is_service: false,
  margin_override: null,
};
const JRS: ProductType = {
  ...CUP,
  div: "AP",
  code: "JRS",
  name: "Jersey",
  letter: "J",
  size_unit: "size",
  gst: null,
};
const S = DEFAULT_SETTINGS;

describe("pricing bands", () => {
  it("prices under ₹1,000 landed at ×2.5", () => {
    const r = computePrice({ unitCost: 420, division: TR, type: CUP, settings: S });
    expect(r.landed).toBe(461);
    expect(r.selling).toBe(1160);
    expect(r.mrp).toBe(1370);
    expect(r.rule).toBe("Band ×2.5");
  });
  it("uses ×2 from ₹1,000 and ×1.5 from ₹2,001", () => {
    expect(computePrice({ unitCost: 1000, division: TR, type: CUP, settings: S }).selling).toBe(
      2140,
    );
    expect(computePrice({ unitCost: 2000, division: TR, type: CUP, settings: S }).selling).toBe(
      3180,
    );
  });
  it("edge protection never prices below the band beneath", () => {
    const r = computePrice({
      unitCost: 1000,
      division: TR,
      type: CUP,
      settings: { ...S, edge_protection: true },
    });
    expect(r.selling).toBe(2510);
  });
  it("supports custom multiplier, margin and fixed price", () => {
    expect(
      computePrice({ unitCost: 420, division: TR, type: CUP, settings: S, mode: "mult", value: 3 })
        .selling,
    ).toBe(1390);
    expect(
      computePrice({
        unitCost: 420,
        division: TR,
        type: CUP,
        settings: S,
        mode: "margin",
        value: 50,
      }).selling,
    ).toBe(930);
    const f = computePrice({
      unitCost: 420,
      division: TR,
      type: CUP,
      settings: S,
      mode: "fixed",
      value: 300,
    });
    expect(f.selling).toBe(300);
    expect(f.belowCost).toBe(true);
    expect(f.floor).toBe(300);
  });
  it("applies apparel GST by the price threshold", () => {
    expect(computePrice({ unitCost: 290, division: AP, type: JRS, settings: S }).gst).toBe(5);
    expect(computePrice({ unitCost: 1200, division: AP, type: JRS, settings: S }).gst).toBe(18);
  });
  it("falls back to target margin when the division uses margins", () => {
    const r = computePrice({
      unitCost: 420,
      division: { ...TR, pricing_mode: "margin" },
      type: CUP,
      settings: S,
    });
    expect(r.selling).toBe(840);
  });
  it("returns no price without a cost", () => {
    expect(
      computePrice({ unitCost: null, division: TR, type: CUP, settings: S }).selling,
    ).toBeNull();
  });
});

const ref = {
  divisions: [TR, AP],
  types: [CUP, JRS],
  materials: [{ kind: "material", code: "MT", name: "Metal", sort: 1 }],
  sports: [{ kind: "sport", code: "CRK", name: "Cricket", sort: 1 }],
  finishes: [
    { kind: "finish", code: "GD", name: "Gold", sort: 1 },
    { kind: "finish", code: "CL", name: "Clear", sort: 2 },
  ],
  sizes: [{ kind: "apparel_size", code: "MED", name: "M", sort: 1 }],
  settings: S,
} as RefData;

describe("naming", () => {
  it("normalises sizes by unit", () => {
    expect(normaliseSize("12", "in")).toBe("012");
    expect(normaliseSize("65mm", "mm")).toBe("065");
    expect(normaliseSize("med", "size")).toBe("MED");
    expect(normaliseSize("", "none")).toBe("000");
  });
  it("builds friendly names and spec codes", () => {
    expect(friendlyName("Champion Cup", "012", "in", "GD", ref)).toBe("Champion Cup · 12in · Gold");
    expect(friendlyName("Velocity", "MED", "size", "NA", ref)).toBe("Velocity · M");
    expect(specCode("TR", "CUP", "MT", "CRK", 1, "012", "GD")).toBe("TR-CUP-MT-CRK-001-012-GD");
  });
  it("rejects category-only design names", () => {
    expect(designNameProblem("Cup Trophy", ref, false)).toMatch(/category/);
    expect(designNameProblem("Gold Cup Trophy", ref, false)).toMatch(/category/);
    expect(designNameProblem("", ref, false)).toMatch(/name/);
    expect(designNameProblem("Titan Cup", ref, false)).toBeNull();
    expect(designNameProblem("", ref, true)).toBeNull();
  });
  it("strips tax references from customer text", () => {
    expect(stripTax("Item 3617 (HSN 8306)")).toBe("Item 3617");
    expect(stripTax("Crystal award, HSN: 70139900, gift box")).toBe("Crystal award, gift box");
    expect(stripTax("Price incl. GST")).toBe("Price");
    expect(stripTax("Metal medal with ribbon")).toBe("Metal medal with ribbon");
  });
  it("builds vendor match keys", () => {
    expect(matchKey(" STW-CC12 ", "x")).toBe("c:stw-cc12");
    expect(matchKey("", "Cricket Cup, 12 inch!")).toBe("d:cricket cup 12 inch");
  });
});

describe("vendors", () => {
  it("fills state, source of supply and PAN from GSTIN", () => {
    const v: Record<string, unknown> = gstinAutofill({
      display_name: "X",
      gstin: "27aabcs1429b1z1",
      gst_treatment: "business_unregistered",
    });
    expect(v["source_of_supply"]).toBe("MH");
    expect(v["pan"]).toBe("AABCS1429B");
    expect(v["gst_treatment"]).toBe("business_registered_regular");
    expect(vendorIssues(v as never)).toEqual([]);
  });
  it("lists missing Zoho fields", () => {
    expect(vendorIssues({ gst_treatment: "business_registered_regular" })).toEqual([
      "display name",
      "source of supply",
    ]);
  });
});

import { sizeTag, variantSku } from "@/lib/naming";
import { chargeAllocation } from "@/lib/receive-plan";
import { newDraft, newLine } from "@/lib/draft";

describe("one code per design", () => {
  const sizes = [{ code: "LRG", name: "L" }] as never;
  it("builds variant SKUs from the design code", () => {
    expect(sizeTag("011", "in", sizes)).toBe("11");
    expect(sizeTag("LRG", "size", sizes)).toBe("L");
    expect(sizeTag("000", "none", sizes)).toBe("");
    expect(variantSku("TC-1005", "014", "in", "GD", sizes, new Set())).toBe("TC-1005-14");
    expect(variantSku("TC-1005", "014", "in", "SL", sizes, new Set(["TC-1005-14"]))).toBe(
      "TC-1005-14-SL",
    );
    expect(variantSku("TS-1001", "000", "none", "NA", sizes, new Set())).toBe("TS-1001");
  });
});

describe("bill charges", () => {
  it("spreads charges over lines by value, per billed unit", () => {
    const d = {
      ...newDraft(),
      charges: [{ id: "a", label: "Shipping / freight", amount: "300", gst: "18" }],
      lines: [
        newLine({ id: "x", cost: "100", billed: "10" }), // value 1000
        newLine({ id: "y", cost: "500", billed: "4" }), // value 2000
      ],
    };
    const a = chargeAllocation(d);
    expect(a.net).toBe(300);
    expect(a.gst).toBe(54);
    expect(a.perUnit).toEqual({ x: 10, y: 50 }); // 100 over 10 units, 200 over 4 units
  });
  it("uses estimates when the bill has no charges", () => {
    expect(
      chargeAllocation({ ...newDraft(), lines: [newLine({ cost: "1", billed: "1" })] }).perUnit,
    ).toBeNull();
  });
});

import { supplyTypeFor, vendorStateCode } from "@/lib/gst";

describe("GST type per bill", () => {
  it("reads the vendor state from GSTIN and picks IGST or CGST+SGST", () => {
    expect(vendorStateCode({ gstin: "24ABCDE1234F1Z5" })).toBe("24");
    expect(supplyTypeFor({ gstin: "27ABCDE1234F1Z5" }, "MH")).toBe("intra");
    expect(supplyTypeFor({ gstin: "24ABCDE1234F1Z5" }, "MH")).toBe("igst");
    expect(supplyTypeFor({ source_of_supply: "KA" }, "MH")).toBe("igst");
    expect(supplyTypeFor({}, "MH")).toBeNull();
  });
});

describe("price bands by product type", () => {
  const MED: ProductType = { ...CUP, id: "m", code: "MED", name: "Medal", letter: "M" };
  const medalBands = {
    "TR:MED": [
      { from: 0, mult: 4 },
      { from: 100, mult: 3 },
    ],
  };
  it("medals use their own bands, other types keep the main ones", () => {
    const S2 = { ...S, type_bands: medalBands };
    // landed = 40 × 1.05 + 20 packaging = 62 → ×4 = 248 → rounded up to 250
    const m = computePrice({ unitCost: 40, division: TR, type: MED, settings: S2 });
    expect(m.landed).toBe(62);
    expect(m.selling).toBe(250);
    expect(m.rule).toBe("Medal band ×4");
    const m2 = computePrice({ unitCost: 100, division: TR, type: MED, settings: S2 });
    expect(m2.rule).toBe("Medal band ×3");
    const cup = computePrice({ unitCost: 420, division: TR, type: CUP, settings: S2 });
    expect(cup.rule).toBe("Band ×2.5");
  });
  it("a custom price on the product still wins over type bands", () => {
    const S2 = { ...S, type_bands: medalBands };
    expect(
      computePrice({
        unitCost: 40,
        division: TR,
        type: MED,
        settings: S2,
        mode: "fixed",
        value: 199,
      }).selling,
    ).toBe(199);
  });
});

describe("selling GST follows the bill", () => {
  it("uses the product's GST % instead of the type's", () => {
    // Medal billed at 5%: selling stays the same, the price on the tag carries 5% GST
    const r = computePrice({ unitCost: 25, division: TR, type: CUP, settings: S, gstRate: 5 });
    expect(r.gst).toBe(5);
    expect(r.mrp).toBe(Math.ceil(((r.selling ?? 0) * 1.05) / 10) * 10);
    const def = computePrice({ unitCost: 25, division: TR, type: CUP, settings: S });
    expect(def.gst).toBe(18);
    expect(def.selling).toBe(r.selling);
  });
});

describe("fixed MRP: tax changes, tag price stays", () => {
  it("holds the MRP and works the price before GST back from it", () => {
    const at18 = computePrice({
      unitCost: 25,
      division: TR,
      type: CUP,
      settings: S,
      mode: "mrp",
      value: 130,
      gstRate: 18,
    });
    expect(at18.mrp).toBe(130);
    expect(at18.selling).toBe(110.17);
    const at5 = computePrice({
      unitCost: 25,
      division: TR,
      type: CUP,
      settings: S,
      mode: "mrp",
      value: 130,
      gstRate: 5,
    });
    expect(at5.mrp).toBe(130);
    expect(at5.selling).toBe(123.81);
    expect(at5.gst).toBe(5);
    expect(at5.rule).toBe("Fixed MRP");
  });
});

import { billTotalBeforeGst, totalCheck } from "@/lib/receive-plan";
describe("bill total cross-check", () => {
  // EAW bill: goods 16,000 + freight 600 = 16,600 before GST; + 5% GST 830 = 17,430
  it("accepts the total typed after GST", () => {
    expect(totalCheck(17430, 16600, 17430)).toEqual({ ok: true, diff: 0, basis: "incl. GST" });
    expect(billTotalBeforeGst(17430, 16600, 17430)).toBe(16600);
  });
  it("accepts the total typed before GST", () => {
    expect(totalCheck(16600, 16600, 17430)).toMatchObject({ ok: true, basis: "before GST" });
    expect(billTotalBeforeGst(16600, 16600, 17430)).toBe(16600);
  });
  it("reports a real gap against the nearer total", () => {
    expect(totalCheck(17930, 16600, 17430)).toEqual({ ok: false, diff: 500, basis: "incl. GST" });
    expect(totalCheck(16100, 16600, 17430)).toEqual({ ok: false, diff: -500, basis: "before GST" });
  });
});

describe("quick add — live now, vendor and cost later", () => {
  const draft = (cost: string): Draft => ({
    ...newDraft(),
    type: "opening",
    lines: [
      newLine({
        billed: "5",
        received: "",
        cost,
        mode: "new",
        cls: {
          div: "TR",
          type: "CUP",
          mat: "MT",
          sport: "CRK",
          size: "12",
          finish: "GD",
          family: "new",
          designName: "Titan Cup",
          description: "",
          internal: "",
        },
      }),
    ],
  });
  const ctx = { ref, products: [], families: [], vendorCodes: [], counters: {} };

  it("needs a cost normally, but not in quick add", () => {
    const d = draft("");
    const normal = planDraft(d, ctx)[d.lines[0]!.id]!;
    expect(normal.errors).toContain("unit cost");
    const quick = planDraft(d, { ...ctx, allowNoCost: true })[d.lines[0]!.id]!;
    expect(quick.errors).toEqual([]);
    expect(quick.preview?.code).toMatch(/^TC-\d+/);
    expect(quick.preview?.price.mrp).toBeNull();
  });

  it("tags a product as details pending until vendor and cost are in", () => {
    const base = {
      status: "Active",
      div: "TR",
      type: "CUP",
      mrp: 999,
      price_on_request: false,
      size: "012",
      family_id: "f1",
    };
    expect(pendingDetails({ ...base, unit_cost: null, preferred_vendor_id: null }, ref)).toEqual([
      "vendor",
      "cost",
    ]);
    expect(pendingDetails({ ...base, unit_cost: 400, preferred_vendor_id: null }, ref)).toEqual([
      "vendor",
    ]);
    expect(pendingDetails({ ...base, unit_cost: 400, preferred_vendor_id: "v1" }, ref)).toEqual([]);
    expect(
      pendingDetails(
        { ...base, status: "Archived", unit_cost: null, preferred_vendor_id: null },
        ref,
      ),
    ).toEqual([]);
  });

  it("flags size and price on photo-only listings; contact-for-price isn't missing a price", () => {
    const p = {
      status: "Active",
      div: "TR",
      type: "CUP",
      mrp: null,
      price_on_request: false,
      size: "000",
      family_id: "f1",
      unit_cost: null,
      preferred_vendor_id: null,
    };
    // Design names are optional: an unnamed design is known by its codes.
    expect(pendingDetails(p, ref)).toEqual(["size", "price", "vendor", "cost"]);
    expect(pendingDetails({ ...p, price_on_request: true }, ref)).not.toContain("price");
    expect(pendingDetails({ ...p, size: "012", mrp: 999 }, ref)).toEqual(["vendor", "cost"]);
    // A showroom sample wasn't bought: no vendor or cost needed.
    expect(pendingDetails({ ...p, size: "012", mrp: 999, sample_piece: true }, ref)).toEqual([]);
  });

  it("keeps a fixed selling price when there is no cost", () => {
    const r = computePrice({
      unitCost: null,
      division: TR,
      type: CUP,
      settings: S,
      mode: "mrp",
      value: 999,
      gstRate: 18,
    });
    expect(r.mrp).toBe(999);
    expect(r.selling).toBeCloseTo(846.61, 1);
    expect(r.landed).toBeNull();
  });
});

describe("duplicate listings — same vendor + vendor code", () => {
  const prod = (id: string, extra: Partial<Product> = {}) =>
    ({
      id,
      code: id.toUpperCase(),
      status: "Active",
      alias_codes: [],
      preferred_vendor_id: null,
      ...extra,
    }) as Product;
  it("flags products sharing a vendor and code, ignoring case and punctuation", async () => {
    const { vendorCodeClashes } = await import("@/lib/duplicates");
    const products = [
      prod("a", { family_id: "fa" }),
      prod("b", { alias_codes: ["ess 101"], preferred_vendor_id: "v1", family_id: "fb" }),
      prod("c", { family_id: "fc" }),
      prod("d", { status: "Archived", family_id: "fd" }),
    ];
    const codes = [
      { vendor_id: "v1", vendor_item_code: "ESS-101", product_id: "a" },
      { vendor_id: "v2", vendor_item_code: "ESS-101", product_id: "c" },
      { vendor_id: "v1", vendor_item_code: "ESS-101", product_id: "d" },
    ] as never[];
    const m = vendorCodeClashes(products, codes, []);
    expect(m.get("a")?.[0]?.others).toEqual(["b"]);
    expect(m.get("b")?.[0]?.others).toEqual(["a"]);
    // Same code from another vendor is a different item; archived products are left out.
    expect(m.has("c")).toBe(false);
    expect(m.has("d")).toBe(false);
  });

  it("never flags sizes or colours of the same design sharing a vendor's code", async () => {
    const { vendorCodeClashes } = await import("@/lib/duplicates");
    const products = [
      prod("s12", { family_id: "f1" }),
      prod("s13", { family_id: "f1" }),
      prod("x", { family_id: "f2" }),
    ];
    const codes = [
      { vendor_id: "v1", vendor_item_code: "X280/1", product_id: "s12" },
      { vendor_id: "v1", vendor_item_code: "X280/1", product_id: "s13" },
    ] as never[];
    expect(vendorCodeClashes(products, codes, []).size).toBe(0);
    const withOther = [
      ...codes,
      { vendor_id: "v1", vendor_item_code: "x280-1", product_id: "x" },
    ] as never[];
    const m = vendorCodeClashes(products, withOther, []);
    expect(m.get("x")?.[0]?.others.sort()).toEqual(["s12", "s13"]);
    expect(m.get("s12")?.[0]?.others).toEqual(["x"]);
  });
});

describe("vendor code + size", () => {
  const p = (id: string, size: string, extra: Partial<Product> = {}) =>
    ({
      id,
      code: `TC-1005-${size}`,
      div: "TR",
      type: "CUP",
      size,
      finish: "GD",
      family_id: "f1",
      status: "Active",
      alias_codes: [],
      friendly_name: `Cup ${size}`,
      spec_code: `TR-CUP-MT-CRK-005-${size}-GD`,
      stock: 3,
      ...extra,
    }) as Product;
  const products = [p("a", "011"), p("b", "014")];
  const vendorCodes = [
    { vendor_id: "v1", match_key: "c:sw-1105", product_id: "a" },
    { vendor_id: "v1", match_key: "c:sw-1105", product_id: "b" },
  ] as never[];
  const families = [
    {
      id: "f1",
      div: "TR",
      type: "CUP",
      mat: "MT",
      sport: "CRK",
      code: "TC-1005",
      design_no: 5,
      design_name: "",
    },
  ] as never[];
  const ctx = { ref, products, families, vendorCodes, counters: {} };
  const line = (size: string, family = "new") =>
    newLine({
      vitem: "SW-1105",
      billed: "2",
      cost: "400",
      mode: "new",
      cls: {
        div: "TR",
        type: "CUP",
        mat: "MT",
        sport: "CRK",
        size,
        finish: "GD",
        family,
        designName: "",
        description: "",
        internal: "",
      },
    });
  const plan = (l: ReturnType<typeof newLine>) =>
    planDraft({ ...newDraft(), type: "bill", vendorId: "v1", lines: [l] }, ctx)[l.id]!;

  it("picks the size the line names", () => {
    const r = plan(line("14"));
    expect(r.kind).toBe("known");
    expect(r.productId).toBe("b");
  });
  it("asks which size when the line doesn't say", () => {
    const r = plan(line(""));
    expect(r.choices).toEqual(["a", "b"]);
    expect(r.errors.some((e) => e.includes("pick the size"))).toBe(true);
  });
  it("a size the design doesn't have yet becomes a new size, not a match", () => {
    const r = plan(line("18", "f:f1"));
    expect(r.kind).toBe("new");
    expect(r.choices).toBeUndefined();
  });
  it("uses the size picked by hand", () => {
    const r = plan({ ...line(""), mode: "link", linkId: "a" });
    expect(r.kind).toBe("link");
    expect(r.productId).toBe("a");
  });
});
