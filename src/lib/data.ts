import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  normaliseSettings,
  type Adjustment,
  type AppSettings,
  type Family,
  type Photo,
  type Product,
  type Receipt,
  type ReceiptLine,
  type RefData,
  type Submission,
  type BillPayment,
  type VendorReview,
  type VendorNote,
  type SaleLine,
  type QuoteRequest,
  type ProductSource,
  type ReorderFlag,
  type BillDraft,
  type ProductDraft,
  type StockIssue,
  type Vendor,
  type VendorCode,
} from "./domain";
import { computePrice, pricePayload } from "./pricing";
import { designNameProblem, sizeLabel } from "./naming";
import { photoUrl } from "./photos";
import { isLow } from "./sourcing";

const STALE = 30_000;

async function all<T>(
  q: PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export function useRefData() {
  return useQuery({
    queryKey: ["ref"],
    staleTime: STALE,
    queryFn: async (): Promise<RefData> => {
      const [divisions, types, lists, settings] = await Promise.all([
        all(supabase.from("divisions").select("*").order("sort")),
        all(supabase.from("types").select("*").order("div").order("name")),
        all(supabase.from("code_lists").select("*").order("sort")),
        supabase.from("app_settings").select("data").eq("id", 1).maybeSingle(),
      ]);
      return {
        divisions,
        types,
        materials: lists.filter((x) => x.kind === "material"),
        sports: lists.filter((x) => x.kind === "sport"),
        finishes: lists.filter((x) => x.kind === "finish"),
        sizes: lists.filter((x) => x.kind === "apparel_size"),
        settings: normaliseSettings(settings.data?.data),
      };
    },
  });
}

export const useProducts = () =>
  useQuery({
    queryKey: ["products"],
    staleTime: STALE,
    queryFn: () => all<Product>(supabase.from("products").select("*").order("code")),
  });
export const useFamilies = () =>
  useQuery({
    queryKey: ["families"],
    staleTime: STALE,
    queryFn: () => all<Family>(supabase.from("design_families").select("*")),
  });
export const useVendors = () =>
  useQuery({
    queryKey: ["vendors"],
    staleTime: STALE,
    queryFn: () => all<Vendor>(supabase.from("vendors").select("*").order("code")),
  });
export const usePhotos = () =>
  useQuery({
    queryKey: ["photos"],
    staleTime: STALE,
    queryFn: () =>
      all<Photo>(
        supabase
          .from("product_photos")
          .select("*")
          .order("is_main", { ascending: false })
          .order("sort")
          .order("created_at"),
      ),
  });
export const useVendorCodes = () =>
  useQuery({
    queryKey: ["vendor_codes"],
    staleTime: STALE,
    queryFn: () => all<VendorCode>(supabase.from("vendor_codes").select("*")),
  });
/** Every vendor's latest price and history per product (from received bills). */
export const useSources = () =>
  useQuery({
    queryKey: ["sources"],
    staleTime: STALE,
    queryFn: () => all<ProductSource>(supabase.from("product_sources").select("*")),
  });
/** Dashboard decisions on low-stock items: ordered / ignored. */
export const useReorderFlags = () =>
  useQuery({
    queryKey: ["reorder_flags"],
    staleTime: STALE,
    queryFn: () => all<ReorderFlag>(supabase.from("reorder_flags").select("*")),
  });
/** Issue register: internal stock handed to people. */
export const useIssues = () =>
  useQuery({
    queryKey: ["issues"],
    staleTime: STALE,
    queryFn: () =>
      all<StockIssue>(
        supabase
          .from("stock_issues")
          .select("*")
          .order("issued_on", { ascending: false })
          .order("created_at", { ascending: false }),
      ),
  });
/** Bills parked as drafts (without their full contents). */
export const useBillDrafts = (enabled = true) =>
  useQuery({
    queryKey: ["bill_drafts"],
    staleTime: STALE,
    enabled,
    queryFn: () =>
      all<Omit<BillDraft, "data">>(
        supabase
          .from("bill_drafts")
          .select(
            "id,vendor_name,bill_no,bill_date,line_count,value,note,created_by,created_by_email,created_at,updated_at,updated_by_email",
          )
          .order("updated_at", { ascending: false }),
      ),
  });
/** Add-product forms saved half-done (without their full contents). */
export const useProductDrafts = (enabled = true) =>
  useQuery({
    queryKey: ["product_drafts"],
    staleTime: STALE,
    enabled,
    queryFn: () =>
      all<Omit<ProductDraft, "data">>(
        supabase
          .from("product_drafts")
          .select(
            "id,title,mode,row_count,units,vendor_codes,photo_paths,note,created_by,created_by_email,created_at,updated_at,updated_by_email",
          )
          .order("updated_at", { ascending: false }),
      ),
  });
/** The 40 latest bills with their lines, in one request. */
export const useReceipts = () =>
  useQuery({
    queryKey: ["receipts"],
    staleTime: STALE,
    queryFn: () => fetchBills(40),
  });

async function fetchBills(limit: number): Promise<BillWithLines[]> {
  const { data, error } = await supabase
    .from("receipts")
    .select("*, lines:receipt_lines(*)")
    .order("created_at", { ascending: false })
    .order("line_no", { referencedTable: "receipt_lines", ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as BillWithLines[];
}
/** Bills submitted for approval: approvers see everyone's, others see their own. */
export const useSubmissions = (enabled = true) =>
  useQuery({
    queryKey: ["submissions"],
    enabled,
    staleTime: 15_000,
    refetchInterval: 60_000,
    queryFn: () =>
      all<Submission>(
        supabase
          .from("bill_submissions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(60),
      ),
  });
/** Every bill / receipt with its lines (newest first) — the bill history. */
export const useBills = () =>
  useQuery({
    queryKey: ["receipts", "all"],
    staleTime: STALE,
    queryFn: () => fetchBills(1000),
  });
export type BillWithLines = Receipt & { lines: ReceiptLine[] };

export const usePayments = () =>
  useQuery({
    queryKey: ["payments"],
    staleTime: STALE,
    queryFn: () =>
      all<BillPayment>(
        supabase.from("bill_payments").select("*").order("paid_on", { ascending: false }),
      ),
  });
export const useReviews = () =>
  useQuery({
    queryKey: ["reviews"],
    staleTime: STALE,
    queryFn: () =>
      all<VendorReview>(
        supabase.from("vendor_reviews").select("*").order("created_at", { ascending: false }),
      ),
  });
/** Notes, links and documents kept on a vendor (newest first, pinned on top). */
export const useVendorNotes = (vendorId: string | null) =>
  useQuery({
    queryKey: ["vendor_notes", vendorId],
    enabled: !!vendorId,
    staleTime: STALE,
    queryFn: () =>
      all<VendorNote>(
        supabase
          .from("vendor_notes")
          .select("*")
          .eq("vendor_id", vendorId!)
          .order("pinned", { ascending: false })
          .order("created_at", { ascending: false }),
      ),
  });
/** Sales lines (Zoho invoices / credit notes) from the last `days` days. */
/** Zoho lines that aren't a stockroom product yet (plus dismissed / resolved ones). */
export const useReviewLines = () =>
  useQuery({
    queryKey: ["sales", "review"],
    staleTime: STALE,
    queryFn: async () =>
      all<SaleLine>(
        supabase
          .from("sales_lines")
          .select("*")
          .in("review_status", ["review", "dismissed", "resolved"])
          .neq("qty", 0)
          .order("doc_date", { ascending: false })
          .range(0, 1999),
      ),
  });

export type Qualification = Tables<"sale_qualifications">;
/** Qualification state of every Zoho invoice / credit note. */
export const useQualifications = () =>
  useQuery({
    queryKey: ["sales", "qualifications"],
    staleTime: STALE,
    queryFn: async () =>
      all<Qualification>(
        supabase
          .from("sale_qualifications")
          .select("*")
          .order("updated_at", { ascending: false })
          .range(0, 1999),
      ),
  });

/** Every Zoho line (as synced, and the qualified parts made from them). */
export const useZohoLines = () =>
  useQuery({
    queryKey: ["sales", "zoho-lines"],
    staleTime: STALE,
    queryFn: async () => {
      const out: SaleLine[] = [];
      for (let from = 0; ; from += 1000) {
        const page = await all<SaleLine>(
          supabase
            .from("sales_lines")
            .select("*")
            .neq("source", "app")
            .order("doc_date", { ascending: false })
            .range(from, from + 999),
        );
        out.push(...page);
        if (page.length < 1000) break;
      }
      return out;
    },
  });

/** Physical counts (for the "already reduced?" check). */
/** Likes from catalogue visitors, per design code. */
export const useLikes = () =>
  useQuery({
    queryKey: ["catalogue-likes"],
    staleTime: STALE,
    queryFn: async () => {
      const rows = await all<{ code: string }>(
        supabase.from("catalogue_likes").select("code").range(0, 19999),
      );
      const m = new Map<string, number>();
      for (const r of rows) m.set(r.code, (m.get(r.code) ?? 0) + 1);
      return m;
    },
  });

export type SaleCost = Tables<"sale_costs">;
/** Costs paid to complete sales (courier, printing…), last ~400 days. Key: source|kind|doc. */
export const useSaleCosts = () =>
  useQuery({
    queryKey: ["sales", "costs"],
    staleTime: STALE,
    queryFn: async () =>
      all<SaleCost>(
        supabase
          .from("sale_costs")
          .select("*")
          .gte("cost_date", new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10))
          .order("created_at")
          .range(0, 4999),
      ),
  });
export type SaleMeta = Tables<"sale_meta">;
/** Entity (Pvt Ltd / Proprietorship) and paid flag per sale. Key: costKey. */
export const useSaleMeta = () =>
  useQuery({
    queryKey: ["sales", "meta"],
    staleTime: STALE,
    queryFn: async () => all<SaleMeta>(supabase.from("sale_meta").select("*").range(0, 9999)),
  });
export type Entity = "pvt" | "prop" | null;
/** Who billed a sale and whether it is paid: Zoho invoices are Pvt Ltd and paid per Zoho; sales
 *  kept here carry the tag and tick set on the Sales page. */
export function saleTags(meta: SaleMeta[]) {
  const by = new Map(meta.map((m) => [costKey(m), m]));
  const key = (s: { source?: string; doc_kind: string; doc_id?: string }) =>
    `${s.source ?? ""}|${s.doc_kind}|${s.doc_id ?? ""}`;
  return {
    entityOf: (s: { source?: string; doc_kind: string; doc_id?: string }): Entity =>
      s.source === "app" ? ((by.get(key(s))?.entity as Entity) ?? null) : "pvt",
    paidOf: (s: {
      source?: string;
      doc_kind: string;
      doc_id?: string;
      doc_status: string | null;
    }) => (s.source === "app" ? !!by.get(key(s))?.paid_at : s.doc_status === "paid"),
  };
}
export const costKey = (c: { source: string; doc_kind: string; doc_id: string }) =>
  `${c.source}|${c.doc_kind}|${c.doc_id}`;

/** Statuses that are not (yet) a sale: draft and voided documents, and orders held for a customer
 *  (their stock is set aside, but they count only once confirmed). */
export const NOT_SOLD = ["draft", "void", "hold"];
export const isSold = (status: string | null | undefined) => !NOT_SOLD.includes(status ?? "");
/** Costs of sales that count — a held order's courier/printing costs wait for its confirmation. */
export function countedCosts<C extends { source: string; doc_kind: string; doc_id: string }>(
  costs: C[],
  sales: { source: string; doc_kind: string; doc_id: string; doc_status: string | null }[],
): C[] {
  const held = new Set(sales.filter((s) => s.doc_status === "hold").map(costKey));
  return costs.filter((c) => !held.has(costKey(c)));
}

export const useCountAdjustments = () =>
  useQuery({
    queryKey: ["adjustments", "counts"],
    staleTime: STALE,
    queryFn: async () =>
      all<{ product_id: string; qty: number; created_at: string | null }>(
        supabase
          .from("adjustments")
          .select("product_id,qty,created_at")
          .eq("reason", "Physical count")
          .gte("created_at", new Date(Date.now() - 400 * 86_400_000).toISOString())
          .range(0, 4999),
      ),
  });

export const useSales = (days = 400) =>
  useQuery({
    queryKey: ["sales", days],
    staleTime: STALE,
    queryFn: async () => {
      const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      const out: SaleLine[] = [];
      for (let from = 0; ; from += 1000) {
        const page = await all<SaleLine>(
          supabase
            .from("sales_lines")
            .select("*")
            .eq("review_status", "catalogue")
            .eq("qualified", true)
            .or(`doc_date.gte.${since},doc_date.is.null`)
            .order("doc_date", { ascending: false })
            .range(from, from + 999),
        );
        out.push(...page);
        if (page.length < 1000) break;
      }
      return out;
    },
  });
export const useQuotes = () =>
  useQuery({
    queryKey: ["quotes"],
    staleTime: 15_000,
    refetchInterval: 60_000,
    queryFn: () =>
      all<QuoteRequest>(
        supabase
          .from("quote_requests")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(500),
      ),
  });

export const useAdjustments = (productId: string | null) =>
  useQuery({
    queryKey: ["adjustments", productId],
    enabled: !!productId,
    queryFn: () =>
      all<Adjustment>(
        supabase
          .from("adjustments")
          .select("*")
          .eq("product_id", productId!)
          .order("created_at", { ascending: false })
          .limit(20),
      ),
  });

/** Photos grouped by product, main photo first. */
/** A photo shown for a size that has none of its own, borrowed from another size of the design. */
export type SharedPhoto = Photo & { shared_from?: string };

/**
 * Photos per product. A size or colour without its own photo shows its design's photos — the
 * same colour first (a Gold medal shows the Gold photo), then the same size, then any size.
 */
export function usePhotoMap() {
  const q = usePhotos();
  const products = useProducts();
  return useMemo(() => {
    const m = new Map<string, SharedPhoto[]>();
    for (const p of q.data ?? []) {
      const list = m.get(p.product_id) ?? [];
      list.push(p);
      m.set(p.product_id, list);
    }
    const byFam = new Map<string, Product[]>();
    for (const p of products.data ?? [])
      byFam.set(p.family_id, [...(byFam.get(p.family_id) ?? []), p]);
    for (const sibs of byFam.values()) {
      if (sibs.length < 2) continue;
      const withPhoto = sibs.filter((x) => m.get(x.id)?.length);
      if (!withPhoto.length) continue;
      for (const p of sibs) {
        if (m.get(p.id)?.length) continue;
        const src =
          withPhoto.find((x) => x.finish === p.finish) ??
          withPhoto.find((x) => x.size === p.size) ??
          withPhoto[0]!;
        m.set(
          p.id,
          (m.get(src.id) ?? []).map((ph) => ({ ...ph, shared_from: src.code })),
        );
      }
    }
    return m;
  }, [q.data, products.data]);
}

/** Stable, cacheable photo addresses (no network round-trip). `thumb` = small copy for grids. */
export function usePhotoUrls(paths: string[], thumb = true): Record<string, string> {
  const key = paths.filter(Boolean).join("|");
  return useMemo(
    () => Object.fromEntries(key ? key.split("|").map((p) => [p, photoUrl(p, thumb)!]) : []),
    [key, thumb],
  );
}

export function useInvalidate() {
  const qc = useQueryClient();
  return (...keys: string[]) => {
    // Vendor prices per product come from bills, so they refresh whenever bills or products do.
    const all = new Set(keys);
    if (all.has("receipts") || all.has("products") || all.has("vendors")) all.add("sources");
    return Promise.all([...all].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  };
}

export async function saveSettings(next: AppSettings) {
  const { error } = await supabase
    .from("app_settings")
    .update({ data: next, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) throw new Error(error.message);
}

/** Recomputes stored prices for products whose computed price changed. Returns the number updated. */
export async function repriceProducts(products: Product[], ref: RefData): Promise<number> {
  let n = 0;
  for (const p of products) {
    const d = ref.divisions.find((x) => x.code === p.div);
    const t = ref.types.find((x) => x.div === p.div && x.code === p.type);
    if (!d || !t) continue;
    const r = computePrice({
      unitCost: p.unit_cost,
      division: d,
      type: t,
      settings: ref.settings,
      mode: p.price_mode,
      value: p.price_value,
      extraPerUnit: p.extra_cost,
      gstRate: p.gst,
    });
    const pl = pricePayload(r);
    const same =
      p.landed === pl.landed &&
      p.selling === pl.selling &&
      p.mrp === pl.mrp &&
      p.floor_price === pl.floor &&
      p.bulk_price === pl.bulk &&
      p.gst === pl.gst &&
      p.price_rule === pl.rule;
    if (same) continue;
    const { error } = await supabase
      .from("products")
      .update({
        landed: pl.landed,
        selling: pl.selling,
        mrp: pl.mrp,
        floor_price: pl.floor,
        bulk_price: pl.bulk,
        bulk_min_qty: pl.bulk_min,
        gst: pl.gst,
        price_rule: pl.rule,
        updated_at: new Date().toISOString(),
      })
      .eq("id", p.id);
    if (error) throw new Error(error.message);
    n++;
  }
  return n;
}

export function priceFor(
  p: Pick<Product, "div" | "type" | "unit_cost" | "price_mode" | "price_value"> & {
    extra_cost?: number | null | undefined;
    /** Selling GST % kept on the product (bill line GST, or set by hand). */
    gst?: number | null | undefined;
  },
  ref: RefData,
) {
  const d = ref.divisions.find((x) => x.code === p.div);
  const t = ref.types.find((x) => x.div === p.div && x.code === p.type);
  if (!d || !t) return null;
  return computePrice({
    unitCost: p.unit_cost,
    division: d,
    type: t,
    settings: ref.settings,
    mode: p.price_mode,
    value: p.price_value,
    extraPerUnit: p.extra_cost ?? null,
    gstRate: p.gst ?? null,
  });
}

/** Reasons a product needs attention (empty when fine). */
export function attentionReasons(
  p: Product,
  ref: RefData,
  families: Family[],
  photoCount: number,
): string[] {
  if (p.status === "Discontinued" || p.status === "Archived") return [];
  const t = ref.types.find((x) => x.div === p.div && x.code === p.type);
  const fam = families.find((f) => f.id === p.family_id);
  const out: string[] = [];
  if (ref.settings.show_names && designNameProblem(fam?.design_name ?? "", ref, !!t?.is_service))
    out.push("name");
  if (p.unit_cost == null) out.push("cost");
  if (!t?.is_service) {
    if (!p.location) out.push("location");
    if (!photoCount) out.push("photo");
    if (isLow(p, ref.settings, t)) out.push("low stock");
  }
  if (p.selling != null && p.landed != null && p.selling <= p.landed) out.push("below cost");
  return out;
}

/**
 * Details still missing on a product that is already live (quick add / photo listing): its
 * size, selling price, who it was bought from and at what cost. Empty when complete. "Contact for
 * price" products aren't missing a price. Services carry no purchase details.
 */
export function pendingDetails(
  p: Pick<
    Product,
    | "unit_cost"
    | "preferred_vendor_id"
    | "status"
    | "div"
    | "type"
    | "mrp"
    | "price_on_request"
    | "size"
  > & { sample_piece?: boolean | undefined },
  ref: RefData,
): string[] {
  if (p.status === "Discontinued" || p.status === "Archived") return [];
  const t = ref.types.find((x) => x.div === p.div && x.code === p.type);
  if (t?.is_service) return [];
  const out: string[] = [];
  if (t && t.size_unit !== "none" && (!p.size || /^0+$/.test(p.size))) out.push("size");
  if (!p.price_on_request && !(Number(p.mrp) > 0)) out.push("price");
  // A showroom sample wasn't bought from anyone: no vendor, and its cost is optional.
  if (!p.sample_piece && !p.preferred_vendor_id) out.push("vendor");
  if (!p.sample_piece && p.unit_cost == null) out.push("cost");
  return out;
}

/** The product code shared by every size of a design (falls back to the SKU). */
export function designCode(p: Pick<Product, "code" | "family_id">, families: Family[]): string {
  return families.find((f) => f.id === p.family_id)?.code ?? p.code;
}

/** "14in", "14in · Silver" when the design comes in several finishes, "" when the type has no size. */
export function variantLabel(
  p: Pick<Product, "size" | "finish" | "div" | "type">,
  ref: RefData | undefined,
  withFinish = false,
): string {
  if (!ref) return "";
  const t = ref.types.find((x) => x.div === p.div && x.code === p.type);
  const s = sizeLabel(p.size, t?.size_unit ?? "none", ref.sizes);
  const f = withFinish ? ref.finishes.find((x) => x.code === p.finish)?.name : "";
  return [s, f].filter(Boolean).join(" · ");
}

export function errMsg(e: unknown) {
  if (e && typeof e === "object" && "message" in e)
    return String((e as { message: string }).message);
  return String(e);
}
