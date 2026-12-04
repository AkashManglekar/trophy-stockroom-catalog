import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { Product, ProductDraft, Vendor, VendorCode } from "@/lib/domain";
import { shrinkImage, thumbPath, withThumbs } from "@/lib/photos";

/** One size / colour row on the Add product form. */
export type AddRow = {
  id: string;
  size: string;
  finish: string;
  qty: string;
  cost: string;
  mrp: string;
  vitem: string;
  /** Photo listings: this product's own design name (blank = "<Type> <code>" until named). */
  name?: string | undefined;
  /** The vendor's code matches an existing product and someone confirmed it's a different one. */
  dupOk?: boolean | undefined;
};

/** A photo picked on the form: still on this device (`file`) or already saved with a draft (`path`). */
export type FormPhoto = {
  id: string;
  url: string;
  file?: File | undefined;
  path?: string | undefined;
  /** Row the photo shows; "" = the whole design (it goes on the first size, the others share it). */
  row: string;
};

/** Everything on the Add product form, as saved in a draft. */
export type AddForm = {
  how: "bill" | "stock" | "quick" | "photos" | "listing";
  /** Catalogue shows "Contact for price" (customised items). */
  por?: boolean | undefined;
  famId: string;
  div: string;
  type: string;
  mat: string;
  sport: string;
  designName: string;
  description: string;
  internal: boolean;
  rows: AddRow[];
  defCost: string;
  vendorId: string;
  refNo: string;
  date: string;
  gst: string;
  location: string;
  reorder: string;
  award: string;
  custom: boolean;
  toZoho: boolean;
  photos: { path: string; row: string }[];
};

/** Vendor codes are compared without case, spaces or punctuation: "SW-777" = "sw 777". */
export const normCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export type CodeHit =
  | {
      kind: "product";
      product: Product;
      via: string;
      /** Another size / colour of the design being added to: expected, not a duplicate. */
      sibling?: boolean | undefined;
    }
  | { kind: "draft"; id: string; title: string }
  | { kind: "row"; index: number };

/**
 * Where else this vendor's code already appears: an existing product (its own code, a code it's
 * known by, or any vendor's code mapped to it), another saved draft, or another row on the form.
 */
export function findCodeHits(
  code: string,
  rowIndex: number,
  ctx: {
    rows: AddRow[];
    products: Product[];
    vendorCodes: VendorCode[];
    vendors: Vendor[];
    drafts: Omit<ProductDraft, "data">[];
    draftId?: string | undefined;
    /** Vendor picked on the form: a match with the same vendor + code is a near-certain duplicate. */
    vendorId?: string | undefined;
    /** Design (family) this row is being added to, when adding a size to an existing design. */
    familyId?: string | undefined;
    /** True when the existing product is the same size + colour as this row. */
    sameVariant?: ((p: Product) => boolean) | undefined;
  },
): CodeHit[] {
  const n = normCode(code);
  if (n.length < 2) return [];
  const hits: CodeHit[] = [];
  const seen = new Set<string>();
  const add = (p: Product | undefined, via: string) => {
    if (!p || seen.has(p.id)) return;
    seen.add(p.id);
    const sibling =
      !!ctx.familyId && p.family_id === ctx.familyId && !(ctx.sameVariant?.(p) ?? false);
    hits.push({ kind: "product", product: p, via, sibling });
  };
  for (const p of ctx.products) {
    if (normCode(p.code) === n) add(p, "its product code");
    else if ((p.alias_codes ?? []).some((a) => normCode(a) === n)) add(p, "a code it's known by");
  }
  for (const vc of ctx.vendorCodes) {
    if (!vc.vendor_item_code || !vc.product_id || normCode(vc.vendor_item_code) !== n) continue;
    const v = ctx.vendors.find((x) => x.id === vc.vendor_id)?.display_name;
    add(
      ctx.products.find((p) => p.id === vc.product_id),
      ctx.vendorId && vc.vendor_id === ctx.vendorId
        ? `the same vendor and code (${v ?? "this vendor"})`
        : v
          ? `${v}'s code`
          : "a vendor's code",
    );
  }
  for (const d of ctx.drafts) {
    if (d.id === ctx.draftId) continue;
    if (d.vendor_codes.some((c) => normCode(c) === n))
      hits.push({ kind: "draft", id: d.id, title: d.title || "Untitled draft" });
  }
  ctx.rows.forEach((r, i) => {
    if (i !== rowIndex && normCode(r.vitem) === n) hits.push({ kind: "row", index: i });
  });
  return hits;
}

/** Saves a picked photo with a draft (same sizes as product photos, plus the small copy). */
async function uploadDraftPhoto(draftId: string, file: File): Promise<string> {
  const [blob, small] = await Promise.all([shrinkImage(file), shrinkImage(file, 480, 0.78)]);
  const path = `products/draft-${draftId}/${crypto.randomUUID()}.jpg`;
  const up = await supabase.storage
    .from("media")
    .upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (up.error) throw new Error(up.error.message);
  await supabase.storage
    .from("media")
    .upload(thumbPath(path), small, { contentType: "image/jpeg", upsert: true });
  return path;
}

/** Files no product uses any more (a removed draft photo, a deleted draft). */
export async function removeUnusedPhotos(paths: string[]) {
  if (!paths.length) return;
  const { data } = await supabase.from("product_photos").select("path").in("path", paths);
  const used = new Set((data ?? []).map((x) => x.path));
  const gone = paths.filter((p) => !used.has(p));
  if (gone.length) await supabase.storage.from("media").remove(withThumbs(gone));
}

/**
 * Saves the form as a draft (updating its saved copy when it came from one). Photos still on this
 * device are uploaded with it, so the draft can be opened on any phone or computer.
 */
export async function saveProductDraft(args: {
  id?: string | undefined;
  form: Omit<AddForm, "photos">;
  photos: FormPhoto[];
  title: string;
  email: string | null;
  /** Photo files the saved copy had before (to clear the ones taken off). */
  previousPaths: string[];
}): Promise<{ id: string; photos: FormPhoto[] }> {
  let id = args.id;
  let exists = false;
  if (id) {
    const { data } = await supabase.from("product_drafts").select("id").eq("id", id);
    exists = !!data?.length;
  }
  id ??= crypto.randomUUID();
  const photos: FormPhoto[] = [];
  for (const ph of args.photos) {
    if (ph.path) photos.push(ph);
    else if (ph.file)
      photos.push({ ...ph, path: await uploadDraftPhoto(id, ph.file), file: undefined });
  }
  const form: AddForm = {
    ...args.form,
    photos: photos.map((p) => ({ path: p.path!, row: p.row })),
  };
  const row = {
    title: args.title || null,
    mode: form.how,
    row_count: form.rows.length,
    units: form.rows.reduce((a, r) => a + (Number(r.qty) || 0), 0),
    vendor_codes: [...new Set(form.rows.map((r) => r.vitem.trim()).filter(Boolean))],
    photo_paths: form.photos.map((p) => p.path),
    data: form as unknown as NonNullable<Json>,
    updated_at: new Date().toISOString(),
    updated_by_email: args.email,
  };
  const up = exists
    ? await supabase.from("product_drafts").update(row).eq("id", id)
    : await supabase.from("product_drafts").insert({ id, ...row, created_by_email: args.email });
  if (up.error) throw new Error(up.error.message);
  await removeUnusedPhotos(args.previousPaths.filter((p) => !row.photo_paths.includes(p)));
  return { id, photos };
}

export async function loadProductDraft(id: string): Promise<AddForm> {
  const { data, error } = await supabase
    .from("product_drafts")
    .select("data")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message);
  return data.data as unknown as AddForm;
}

/** Deletes a draft. Its photos go too, unless `keepPhotos` (they now belong to live products). */
export async function deleteProductDraft(id: string, keepPhotos = false) {
  const { data } = await supabase.from("product_drafts").select("photo_paths").eq("id", id);
  const { error } = await supabase.from("product_drafts").delete().eq("id", id);
  if (error) throw new Error(error.message);
  if (!keepPhotos) await removeUnusedPhotos(data?.[0]?.photo_paths ?? []);
}
