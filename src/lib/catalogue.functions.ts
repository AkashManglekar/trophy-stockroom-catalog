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
  /** null = "Contact for price" (customised, or not priced yet). */
  price: number | null;
  sku: string;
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
          sku: String(v.sku ?? ""),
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
        };
      }),
      updatedAt: new Date().toISOString(),
    };
    memo = { at: Date.now(), data: out };
    return out;
  },
);
