import type { Product, ProductSource, VendorCode } from "@/lib/domain";
import { normCode } from "@/lib/product-drafts";

export type VendorCodeClash = {
  vendorId: string;
  /** The vendor's code as written on one of the records. */
  code: string;
  /** The other products carrying the same vendor + code. */
  others: string[];
};

const gone = (p: Pick<Product, "status">) => p.status === "Archived" || p.status === "Discontinued";

/**
 * Products that share a vendor + vendor's code with a product of ANOTHER design — almost always
 * the same item listed twice. Sizes and colours of one design often share the vendor's code, so
 * those are never flagged. Looks at vendor code mappings, codes on that vendor's bills and purchases, and
 * codes a product is known by (with its preferred vendor). Archived products are left out.
 */
export function vendorCodeClashes(
  products: Product[],
  vendorCodes: VendorCode[],
  sources: ProductSource[],
): Map<string, VendorCodeClash[]> {
  const live = new Map(products.filter((p) => !gone(p)).map((p) => [p.id, p]));
  const groups = new Map<string, { vendorId: string; code: string; ids: Set<string> }>();
  const add = (vendorId: string | null, code: string | null, productId: string | null) => {
    if (!vendorId || !code || !productId || !live.has(productId)) return;
    const n = normCode(code);
    if (n.length < 2) return;
    const k = `${vendorId}|${n}`;
    const g = groups.get(k) ?? { vendorId, code: code.trim(), ids: new Set<string>() };
    g.ids.add(productId);
    groups.set(k, g);
  };
  for (const vc of vendorCodes) add(vc.vendor_id, vc.vendor_item_code, vc.product_id);
  for (const s of sources) add(s.vendor_id, s.vendor_code, s.product_id);
  for (const p of live.values())
    for (const a of p.alias_codes ?? []) add(p.preferred_vendor_id, a, p.id);
  const out = new Map<string, VendorCodeClash[]>();
  for (const g of groups.values()) {
    if (g.ids.size < 2) continue;
    for (const id of g.ids) {
      const fam = live.get(id)?.family_id;
      const others = [...g.ids].filter((x) => x !== id && live.get(x)?.family_id !== fam);
      if (!others.length) continue;
      const list = out.get(id) ?? [];
      list.push({ vendorId: g.vendorId, code: g.code, others });
      out.set(id, list);
    }
  }
  return out;
}
