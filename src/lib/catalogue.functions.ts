import { createServerFn } from "@tanstack/react-start";
import { stripTax } from "@/lib/naming";

export type CatalogueVariant = {
  /** Size and colour together, e.g. "50mm Gold" (what goes on a quote). */
  label: string;
  size: string;
  /** Colour/finish name when the design comes in several (medals: Gold, Silver, Bronze). */
  colour: string;
  /** This variant's own main photo, when it has one. */
  photo: string | null;
  /** null = "Contact for price" (customised, or not priced yet). What the customer pays today. */
  price: number | null;
  /** The MRP before the discount, when this size is on offer. */
  mrp: number | null;
  /** Discount % in force today, when on offer. */
  off: number | null;
  sku: string;
  /** false = none on the shelf right now (can still be ordered; takes longer). */
  inStock: boolean;
};
export type CatalogueItem = {
  /** Design code, shared by all sizes. */
  code: string;
  /** Design name; "" when the catalogue is set to show product codes only. */
  name: string;
  /** Lowest price across sizes; null when none has a price ("Contact for price"). */
  price: number | null;
  maxPrice: number | null;
  /** Sizes (and finishes) with their prices, smallest first. */
  variants: CatalogueVariant[];
  description: string;
  group: string;
  /** Sport name ("Cricket"), "" when generic. */
  sport: string;
  material: string;
  /** When the design was first listed (ISO). */
  addedAt: string;
  /** Cached photo addresses (full size). Add `?w=t` for the small copy. */
  photos: string[];
  /** Some size is on the shelf right now. */
  inStock: boolean;
  /** Biggest discount % across its sizes, when any is on offer. */
  off: number | null;
};
export type CatalogueData = { items: CatalogueItem[]; updatedAt: string };

// Warm workers reuse the last answer for a short while so busy moments don't hit the database
// on every visit. Stockroom changes show up within this window.
const TTL_MS = 60_000;
let memo: { at: number; data: CatalogueData } | null = null;

/** Public, read-only catalogue: one database call, no internal fields. */
export const getCatalogue = createServerFn({ method: "GET" }).handler(
  async (): Promise<CatalogueData> => {
    if (memo && Date.now() - memo.at < TTL_MS) return memo.data;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [{ data, error }, cfg] = await Promise.all([
      supabaseAdmin.rpc("get_catalogue"),
      supabaseAdmin.from("app_settings").select("data").eq("id", 1).maybeSingle(),
    ]);
    const showNames =
      (cfg.data?.data as { catalogue_show_names?: unknown } | null)?.catalogue_show_names === true;
    if (error) {
      if (memo) return memo.data; // serve the last good copy rather than an error
      throw new Error("Catalogue is unavailable right now.");
    }
    const out: CatalogueData = {
      items: (data ?? []).map((r) => {
        const variants = ((r.variants as Partial<CatalogueVariant>[] | null) ?? []).map((v) => ({
          label: String(v.label ?? ""),
          size: String(v.size ?? v.label ?? ""),
          colour: String(v.colour ?? ""),
          photo: v.photo ? `/media/${v.photo}` : null,
          price: v.price == null ? null : Number(v.price),
          mrp: v.mrp == null ? null : Number(v.mrp),
          off: v.off == null ? null : Number(v.off),
          sku: String(v.sku ?? ""),
          inStock: (v as { in_stock?: unknown }).in_stock !== false,
        }));
        const prices = variants
          .map((v) => v.price)
          .filter((n): n is number => n != null && Number.isFinite(n));
        return {
          code: r.code,
          name: showNames ? r.name : "",
          price: prices.length ? Math.min(...prices) : null,
          maxPrice: prices.length ? Math.max(...prices) : null,
          variants,
          description: stripTax(r.description),
          group: r.type_name,
          sport: r.sport && r.sport !== "Generic" ? String(r.sport) : "",
          material: r.material && r.material !== "Not applicable" ? String(r.material) : "",
          addedAt: String(r.added_at ?? ""),
          photos: (r.photos ?? []).filter(Boolean).map((p) => `/media/${p}`),
          inStock: variants.some((v) => v.inStock),
          off: variants.reduce<number | null>(
            (a, v) => (v.off != null && v.price != null && (a == null || v.off > a) ? v.off : a),
            null,
          ),
        };
      }),
      updatedAt: new Date().toISOString(),
    };
    memo = { at: Date.now(), data: out };
    return out;
  },
);

/** Public: a visitor likes (or un-likes) a design. One like per browser per design. */
export const likeDesign = createServerFn({ method: "POST" })
  .validator((d: { code: string; visitor: string; on: boolean }) => d)
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const code = String(data.code ?? "")
      .trim()
      .slice(0, 40);
    const visitor = String(data.visitor ?? "").trim();
    if (!/^[A-Za-z0-9.-]{2,40}$/.test(code)) return { ok: false };
    if (!/^[0-9a-f-]{20,40}$/i.test(visitor)) return { ok: false };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.on) {
      const { data: fam } = await supabaseAdmin
        .from("design_families")
        .select("id")
        .eq("code", code)
        .eq("internal", false)
        .maybeSingle();
      if (!fam) return { ok: false };
      const { error } = await supabaseAdmin
        .from("catalogue_likes")
        .upsert({ code, visitor }, { onConflict: "code,visitor", ignoreDuplicates: true });
      return { ok: !error };
    }
    const { error } = await supabaseAdmin
      .from("catalogue_likes")
      .delete()
      .eq("code", code)
      .eq("visitor", visitor);
    return { ok: !error };
  });
