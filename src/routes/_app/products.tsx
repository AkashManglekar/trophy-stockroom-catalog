import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment } from "react";
import { OutStamp } from "@/components/OutOfStock";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Archive,
  ArchiveRestore,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  LayoutGrid,
  List,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
  ShoppingCart,
  Shirt,
  Plus,
  Check,
  ListChecks,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import {
  AWARD_CLASSES,
  HIDDEN_STATUSES,
  PRODUCT_STATUSES,
  discountNow,
  inr,
  num,
  priceNow,
  pct,
  type Photo,
  type Product,
  type RefData,
} from "@/lib/domain";
import {
  attentionReasons,
  errMsg,
  pendingDetails,
  useProductDrafts,
  priceFor,
  useAdjustments,
  useBills,
  useFamilies,
  useInvalidate,
  type SharedPhoto,
  usePhotoMap,
  useProducts,
  useRefData,
  usePhotoUrls,
  variantLabel,
  useVendorCodes,
  useSources,
  useVendors,
  useLikes,
} from "@/lib/data";
import { designNameProblem, sizeLabel } from "@/lib/naming";
import { pricePayload } from "@/lib/pricing";
import { removePhoto, setMainPhoto, withThumbs } from "@/lib/photos";
import { Card, Code, Empty, Field, PageHead, Pill, Select, TextInput } from "@/components/kit";
import { PhotoButtons, Thumb } from "@/components/photos";
import { BrandMark } from "@/components/BrandMark";
import {
  LinkToProduct,
  ProductSourcing,
  ReorderLevelField,
  VendorCodesEditor,
} from "@/components/ProductSourcing";
import { BulkActions } from "@/components/BulkActions";
import { Dimensions, dimLabel } from "@/components/Dimensions";
import { swatchOf } from "@/lib/variants";
import { BulkAdjust, StockAdjustForm } from "@/components/StockAdjust";
import { AddStockForm } from "@/components/AddStock";
import { EditDetails } from "@/components/EditDetails";
import { CompletePurchase, SampleNotice } from "@/components/CompletePurchase";
import { vendorCodeClashes, type VendorCodeClash } from "@/lib/duplicates";
import { SizesManager, deleteProduct } from "@/components/SizesManager";
import { DuplicateNotice, ListedNotice } from "@/components/ProductNotices";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { publicCatalogueUrl } from "@/lib/hosts";
import { GST_RATES } from "@/lib/gst";

type Search = {
  q?: string | undefined;
  div?: string | undefined;
  type?: string | undefined;
  status?: string | undefined;
  vendor?: string | undefined;
  stock?: "in" | "out" | "low" | undefined;
  photo?: "with" | "without" | undefined;
  pmin?: number | undefined;
  pmax?: number | undefined;
  sort?: string | undefined;
  view?: "grid" | "list" | undefined;
  sel?: string | undefined;
};

const SORTS = [
  ["", "Code"],
  ["name", "Name A–Z"],
  ["price-asc", "Price: low to high"],
  ["price-desc", "Price: high to low"],
  ["liked", "Most liked"],
  ["stock-desc", "Most stock"],
  ["stock-asc", "Least stock"],
  ["new", "Newest first"],
  ["updated", "Recently updated"],
] as const;
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const posNum = (v: unknown) => {
  const n = Number(v);
  return v !== undefined && v !== "" && Number.isFinite(n) && n >= 0 ? n : undefined;
};

export const Route = createFileRoute("/_app/products")({
  head: () => ({ meta: [{ title: "Products · Sportagon Stockroom" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    q: typeof s["q"] === "string" ? s["q"] : undefined,
    div: typeof s["div"] === "string" ? s["div"] : undefined,
    type: str(s["type"]),
    status: typeof s["status"] === "string" ? s["status"] : undefined,
    vendor: str(s["vendor"]),
    stock:
      s["stock"] === "in" || s["stock"] === "out" || s["stock"] === "low" ? s["stock"] : undefined,
    photo: s["photo"] === "with" || s["photo"] === "without" ? s["photo"] : undefined,
    pmin: posNum(s["pmin"]),
    pmax: posNum(s["pmax"]),
    sort: str(s["sort"]),
    view: s["view"] === "list" ? "list" : undefined,
    sel: typeof s["sel"] === "string" ? s["sel"] : undefined,
  }),
  component: ProductsPage,
});

function ProductsPage() {
  const search = Route.useSearch();
  const nav = Route.useNavigate();
  const set = (patch: Partial<Search>) =>
    nav({
      search: (s: Search) => ({
        ...s,
        ...patch,
      }),
      replace: true,
      resetScroll: false, // opening a product must not jump the page to the top
    });
  const ref = useRefData();
  const products = useProducts();
  const { canPublish, canContribute, isOwner } = useAuth();
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const togglePick = (key: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  const productDrafts = useProductDrafts(canContribute);
  const [bulk, setBulk] = useState(false);
  const families = useFamilies();
  const likes = useLikes();
  const vendors = useVendors();
  const photoMap = usePhotoMap();
  const [qLocal, setQLocal] = useState(search.q ?? "");
  const allCodes = useVendorCodes();
  const allSources = useSources();
  /** Products sharing a vendor + vendor's code with another product (likely duplicates). */
  const clashes = useMemo(
    () => vendorCodeClashes(products.data ?? [], allCodes.data ?? [], allSources.data ?? []),
    [products.data, allCodes.data, allSources.data],
  );
  /** Vendors' codes per product: codes it's known by + codes vendors bill it under. */
  const vendorCodesOf = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of products.data ?? []) if (p.alias_codes?.length) m.set(p.id, [...p.alias_codes]);
    for (const vc of allCodes.data ?? []) {
      if (!vc.product_id || !vc.vendor_item_code) continue;
      const l = m.get(vc.product_id) ?? [];
      if (!l.some((x) => x.toLowerCase() === vc.vendor_item_code!.toLowerCase()))
        l.push(vc.vendor_item_code);
      m.set(vc.product_id, l);
    }
    return m;
  }, [products.data, allCodes.data]);

  const unlisted = useMemo(
    () => new Set((ref.data?.divisions ?? []).filter((d) => d.unlisted).map((d) => d.code)),
    [ref.data],
  );
  const rows = useMemo(() => {
    if (!ref.data) return [];
    const q = qLocal.trim().toLowerCase();
    return (products.data ?? [])
      .map((p) => ({
        p,
        attn: attentionReasons(p, ref.data!, families.data ?? [], photoMap.get(p.id)?.length ?? 0),
        pend: pendingDetails(p, ref.data!),
        dup: clashes.has(p.id),
      }))
      .filter(({ p, attn, pend }) => {
        const internal = !!families.data?.find((f) => f.id === p.family_id)?.internal;
        // Off-listing categories (Sports Goods) only show when picked in Division.
        if (unlisted.has(p.div) && search.div !== p.div) return false;
        const shown = !HIDDEN_STATUSES.includes(p.status);
        const price = Number(p.mrp) > 0 ? Number(p.mrp) : null;
        const nPhotos = photoMap.get(p.id)?.length ?? 0;
        return (
          (!search.div || p.div === search.div) &&
          (!search.type || p.type === search.type) &&
          (!search.vendor ||
            (search.vendor === "none"
              ? !p.preferred_vendor_id
              : p.preferred_vendor_id === search.vendor)) &&
          (!search.stock ||
            (search.stock === "in"
              ? p.stock > 0
              : search.stock === "out"
                ? p.stock <= 0
                : attn.includes("low stock"))) &&
          (!search.photo || (search.photo === "with" ? nPhotos > 0 : nPhotos === 0)) &&
          (search.pmin === undefined || (price != null && price >= search.pmin)) &&
          (search.pmax === undefined || (price != null && price <= search.pmax)) &&
          (!search.status
            ? shown
            : search.status === "ATTN"
              ? attn.length > 0 && shown
              : search.status === "PENDING"
                ? pend.length > 0 && shown
                : search.status === "DUPES"
                  ? clashes.has(p.id) && shown
                  : search.status === "LISTED"
                    ? p.listed_only && shown
                    : search.status === "INTERNAL"
                      ? internal && shown
                      : search.status === "PUBLIC"
                        ? !internal && shown
                        : p.status === search.status)
        );
      })
      .filter(
        ({ p }) =>
          !q ||
          [
            p.code,
            families.data?.find((f) => f.id === p.family_id)?.code,
            p.friendly_name,
            p.spec_code,
            p.description,
            ...(vendorCodesOf.get(p.id) ?? []),
            vendors.data?.find((v) => v.id === p.preferred_vendor_id)?.display_name,
          ]
            .join(" ")
            .toLowerCase()
            .includes(q),
      )
      .sort((a, b) => a.p.code.localeCompare(b.p.code, undefined, { numeric: true }));
  }, [
    ref.data,
    unlisted,
    products.data,
    families.data,
    photoMap,
    vendors.data,
    vendorCodesOf,
    qLocal,
    search.div,
    search.type,
    search.status,
    search.vendor,
    search.stock,
    search.photo,
    search.pmin,
    search.pmax,
  ]);

  // One listing per design: sizes (and finishes) of the same design share its product code.
  const groups = useMemo(() => {
    const m = new Map<string, Row[]>();
    for (const r of rows) {
      const k = r.p.family_id ?? r.p.id;
      const g = m.get(k) ?? [];
      g.push(r);
      m.set(k, g);
    }
    return [...m.entries()]
      .map(([k, items]) => {
        items.sort(
          (a, b) => a.p.size.localeCompare(b.p.size) || a.p.finish.localeCompare(b.p.finish),
        );
        const fam = families.data?.find((f) => f.id === k);
        const prices = items.map((x) => x.p.mrp).filter((n): n is number => n != null);
        const withPhoto = items.find((x) => photoMap.get(x.p.id)?.length);
        return {
          key: k,
          items,
          code: fam?.code ?? items[0]!.p.code,
          name: ref.data?.settings.show_names ? fam?.design_name || items[0]!.p.friendly_name : "",
          typeName:
            ref.data?.types.find((t) => t.div === items[0]!.p.div && t.code === items[0]!.p.type)
              ?.name ?? "",
          minP: prices.length ? Math.min(...prices) : null,
          maxP: prices.length ? Math.max(...prices) : null,
          stock: items.reduce((a, x) => a + x.p.stock, 0),
          // showroom samples never count as out of stock
          outSizes: items.filter((x) => x.p.stock <= 0 && !x.p.sample_piece && x.p.div !== "SV")
            .length,
          // biggest discount in force across its sizes
          off: items.reduce<number | null>((a, x) => {
            const d = discountNow(x.p);
            return d != null && (a == null || d > a) ? d : a;
          }, null),
          // services (Packaging & Transport…) are never stocked
          service: items[0]!.p.div === "SV",
          likes: likes.data?.get(fam?.code ?? items[0]!.p.code) ?? 0,
          photo: withPhoto ? (photoMap.get(withPhoto.p.id)?.[0]?.path ?? "") : "",
          attn: [...new Set(items.flatMap((x) => x.attn))],
          pend: [...new Set(items.flatMap((x) => x.pend))],
          dup: items.some((x) => x.dup),
          listed: items.every((x) => x.p.listed_only),
          vcodes: [...new Set(items.flatMap((x) => vendorCodesOf.get(x.p.id) ?? []))],
          sizes: items
            .map((x) => variantLabel(x.p, ref.data, hasManyFinishes(items)))
            .filter(Boolean),
          sample: items.some((x) => x.p.is_sample || x.p.sample_piece),
          internal: !!fam?.internal,
          byColour: hasManyFinishes(items),
          created: items.reduce((m, x) => {
            const c = x.p.created_at ?? "";
            return c && c < m ? c : m;
          }, "9999"),
          updated: items.reduce((m, x) => {
            const u = x.p.updated_at ?? "";
            return u > m ? u : m;
          }, ""),
        };
      })
      .sort((a, b) => {
        const byCode = a.code.localeCompare(b.code, undefined, { numeric: true });
        switch (search.sort) {
          case "name":
            return (a.name || a.typeName).localeCompare(b.name || b.typeName) || byCode;
          case "price-asc":
            return (a.minP ?? Infinity) - (b.minP ?? Infinity) || byCode;
          case "price-desc":
            return (b.minP ?? -Infinity) - (a.minP ?? -Infinity) || byCode;
          case "liked":
            return b.likes - a.likes || byCode;
          case "stock-desc":
            return b.stock - a.stock || byCode;
          case "stock-asc":
            return a.stock - b.stock || byCode;
          case "new":
            return b.created.localeCompare(a.created) || byCode;
          case "updated":
            return b.updated.localeCompare(a.updated) || byCode;
          default:
            return byCode;
        }
      });
  }, [rows, families.data, photoMap, ref.data, search.sort, vendorCodesOf]);
  const filtersOn = !!(
    qLocal.trim() ||
    search.div ||
    search.type ||
    search.status ||
    search.vendor ||
    search.stock ||
    search.photo ||
    search.pmin !== undefined ||
    search.pmax !== undefined ||
    search.sort
  );

  const mainPaths = useMemo(() => groups.map((g) => g.photo).filter(Boolean), [groups]);
  const urls = usePhotoUrls(mainPaths);
  const sel = search.sel ? (products.data ?? []).find((p) => p.id === search.sel) : undefined;
  const siblings = sel
    ? (products.data ?? [])
        .filter(
          (x) => x.family_id === sel.family_id && (x.status !== "Archived" || x.id === sel.id),
        )
        .sort((a, b) => a.size.localeCompare(b.size) || a.finish.localeCompare(b.finish))
    : [];
  const allSizes = sel
    ? (products.data ?? [])
        .filter((x) => x.family_id === sel.family_id)
        .sort((a, b) => a.size.localeCompare(b.size) || a.finish.localeCompare(b.finish))
    : [];
  const [panelTab, setPanelTab] = useState<PanelTab>("details");
  const open = (g: (typeof groups)[number]) =>
    picking
      ? togglePick(g.key)
      : set({ sel: g.items.find((x) => x.p.id === sel?.id)?.p.id ?? g.items[0]!.p.id });
  const pickedGroups = groups.filter((g) => picked.has(g.key));
  const selIdx = sel ? groups.findIndex((g) => g.items.some((x) => x.p.id === sel.id)) : -1;
  const step = (d: number) => {
    const g = groups[selIdx + d];
    if (g) set({ sel: g.items[0]!.p.id });
  };
  const panel =
    sel && !picking && ref.data ? (
      <ProductPanel
        key={sel.id}
        p={sel}
        siblings={siblings}
        allSizes={allSizes}
        clashes={clashes.get(sel.id) ?? []}
        tab={panelTab}
        setTab={setPanelTab}
        onPick={(id) => set({ sel: id })}
        ref_={ref.data}
        photos={photoMap.get(sel.id) ?? []}
        onClose={() => set({ sel: undefined })}
        onPrev={selIdx > 0 ? () => step(-1) : undefined}
        onNext={selIdx >= 0 && selIdx < groups.length - 1 ? () => step(1) : undefined}
      />
    ) : null;
  const endPicking = () => {
    setPicked(new Set());
    setPicking(false);
  };
  const grid = search.view !== "list";
  const stockValue = rows.reduce((a, { p }) => a + (p.landed ?? 0) * p.stock, 0);
  const low = rows.filter(({ attn }) => attn.includes("low stock")).length;
  const noPhoto = rows.filter(({ attn }) => attn.includes("photo")).length;
  const pendingCount = rows.filter(({ pend }) => pend.length > 0).length;
  const dupCount = rows.filter(({ dup }) => dup).length;
  const listedCount = rows.filter(({ p }) => p.listed_only).length;
  const savedDrafts = productDrafts.data?.length ?? 0;
  const archived = (products.data ?? []).filter((p) => p.status === "Archived").length;
  const internalCount = (families.data ?? []).filter(
    (f) =>
      f.internal &&
      (products.data ?? []).some(
        (p) => p.family_id === f.id && !HIDDEN_STATUSES.includes(p.status),
      ),
  ).length;

  if (!ref.data) return <Empty>Loading…</Empty>;
  return (
    <>
      <PageHead
        title="Products"
        lede="Your master list — one listing per design, with its sizes inside. Open a product to see everything behind its code."
        right={
          <div className="flex flex-wrap gap-2">
            {canPublish && (
              <Button
                size="sm"
                className="rounded-full bg-accent text-accent-foreground hover:bg-accent/90"
                asChild
              >
                <Link to="/products/new" search={{}}>
                  <Plus className="size-4" /> Add product
                </Link>
              </Button>
            )}
            {canPublish && (
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link to="/products/new" search={{ quick: true }}>
                  <Plus className="size-4" /> Quick add
                </Link>
              </Button>
            )}
            {canPublish && (
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link to="/products/new" search={{ photos: true }}>
                  <Plus className="size-4" /> Photos only
                </Link>
              </Button>
            )}
            {canPublish && (
              <Button size="sm" variant="outline" className="rounded-full" asChild>
                <Link to="/products/new" search={{ listing: true }}>
                  <Plus className="size-4" /> List (not stocked)
                </Link>
              </Button>
            )}
            {canPublish && (
              <Button
                size="sm"
                className="rounded-full"
                onClick={() => setBulk((v) => !v)}
                aria-pressed={bulk}
              >
                <SlidersHorizontal className="size-4" /> Add / adjust stock
              </Button>
            )}
            <Button variant="outline" size="sm" className="rounded-full" asChild>
              <a href={publicCatalogueUrl()} target="_blank" rel="noopener">
                <ExternalLink className="size-4" /> Public catalogue
              </a>
            </Button>
          </div>
        }
      />
      {bulk && canPublish && (
        <BulkAdjust products={products.data ?? []} onClose={() => setBulk(false)} />
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_200px_180px]">
        <Field label="Search vendor's code, our code, name" className="col-span-2 sm:col-span-1">
          <TextInput
            type="search"
            value={qLocal}
            placeholder="Vendor's code, TC-1001, name, vendor…"
            onChange={(e) => setQLocal(e.target.value)}
            onBlur={() => set({ q: qLocal || undefined })}
          />
        </Field>
        <Field label="Division">
          <Select
            value={search.div ?? ""}
            onChange={(e) => set({ div: e.target.value || undefined })}
          >
            <option value="">All divisions</option>
            {ref.data.divisions.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name}
                {d.unlisted ? " (not listed)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Status">
          <Select
            value={search.status ?? ""}
            onChange={(e) => set({ status: e.target.value || undefined })}
          >
            <option value="">Any status (not archived)</option>
            <option value="ATTN">Needs attention</option>
            <option value="PENDING">Details pending (name, price, vendor, cost)</option>
            <option value="LISTED">On the catalogue, not stocked</option>
            <option value="DUPES">Possible duplicates (same vendor &amp; code)</option>
            <option value="PUBLIC">On the catalogue</option>
            <option value="INTERNAL">Internal stock</option>
            {PRODUCT_STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[1fr_1fr_150px_150px_100px_100px_1fr]">
        <Field label="Type">
          <Select
            value={search.type ?? ""}
            onChange={(e) => set({ type: e.target.value || undefined })}
          >
            <option value="">All types</option>
            {ref.data.types
              .filter((t) => !search.div || t.div === search.div)
              .map((t) => (
                <option key={`${t.div}-${t.code}`} value={t.code}>
                  {t.name}
                  {search.div ? "" : ` (${t.div})`}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Vendor">
          <Select
            value={search.vendor ?? ""}
            onChange={(e) => set({ vendor: e.target.value || undefined })}
          >
            <option value="">Any vendor</option>
            <option value="none">No vendor yet</option>
            {(vendors.data ?? [])
              .filter((v) => v.status !== "Archived")
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.display_name}
                </option>
              ))}
          </Select>
        </Field>
        <Field label="Stock">
          <Select
            value={search.stock ?? ""}
            onChange={(e) => set({ stock: (e.target.value || undefined) as Search["stock"] })}
          >
            <option value="">Any</option>
            <option value="in">In stock</option>
            <option value="low">Low (reorder)</option>
            <option value="out">Out of stock</option>
          </Select>
        </Field>
        <Field label="Photos">
          <Select
            value={search.photo ?? ""}
            onChange={(e) => set({ photo: (e.target.value || undefined) as Search["photo"] })}
          >
            <option value="">Any</option>
            <option value="with">With photo</option>
            <option value="without">No photo</option>
          </Select>
        </Field>
        <Field label="MRP from ₹">
          <TextInput
            key={`min-${search.pmin ?? ""}`}
            inputMode="numeric"
            defaultValue={search.pmin ?? ""}
            placeholder="0"
            onBlur={(e) => {
              const v = num(e.target.value) ?? undefined;
              if (v !== search.pmin) set({ pmin: v });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </Field>
        <Field label="to ₹">
          <TextInput
            key={`max-${search.pmax ?? ""}`}
            inputMode="numeric"
            defaultValue={search.pmax ?? ""}
            placeholder="any"
            onBlur={(e) => {
              const v = num(e.target.value) ?? undefined;
              if (v !== search.pmax) set({ pmax: v });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </Field>
        <Field label="Sort by">
          <Select
            value={search.sort ?? ""}
            onChange={(e) => set({ sort: e.target.value || undefined })}
          >
            {SORTS.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          <Pill>
            {groups.length} {groups.length === 1 ? "product" : "products"} · {rows.length}{" "}
            {rows.length === 1 ? "size" : "sizes"}
          </Pill>
          {filtersOn && (
            <button
              onClick={() => {
                setQLocal("");
                nav({ search: (s: Search) => ({ view: s.view, sel: s.sel }), replace: true });
              }}
            >
              <Pill tone="info" className="cursor-pointer underline-offset-2 hover:underline">
                Clear filters
              </Pill>
            </button>
          )}
          <Pill>stock value {inr(Math.round(stockValue))}</Pill>
          {low ? (
            <button
              aria-pressed={search.stock === "low"}
              onClick={() => set({ stock: search.stock === "low" ? undefined : "low" })}
            >
              <Pill
                tone="warn"
                className={cn(
                  "cursor-pointer underline-offset-2 hover:underline",
                  search.stock === "low" && "ring-2 ring-warning",
                )}
              >
                {low} at or below reorder
              </Pill>
            </button>
          ) : null}
          {noPhoto ? (
            <button
              aria-pressed={search.photo === "without"}
              onClick={() => set({ photo: search.photo === "without" ? undefined : "without" })}
            >
              <Pill
                className={cn(
                  "cursor-pointer underline-offset-2 hover:underline",
                  search.photo === "without" && "ring-2 ring-primary",
                )}
              >
                {noPhoto} without photos
              </Pill>
            </button>
          ) : null}
          {savedDrafts ? (
            <Link to="/products/new" search={{}}>
              <Pill tone="info" className="cursor-pointer underline-offset-2 hover:underline">
                {savedDrafts} saved draft{savedDrafts === 1 ? "" : "s"} — not live yet
              </Pill>
            </Link>
          ) : null}
          {dupCount && search.status !== "DUPES" ? (
            <button onClick={() => set({ status: "DUPES" })}>
              <Pill tone="bad" className="cursor-pointer underline-offset-2 hover:underline">
                {dupCount} possible duplicate{dupCount === 1 ? "" : "s"}
              </Pill>
            </button>
          ) : null}
          {listedCount && search.status !== "LISTED" ? (
            <button onClick={() => set({ status: "LISTED" })}>
              <Pill tone="info" className="cursor-pointer underline-offset-2 hover:underline">
                {listedCount} listed, not stocked
              </Pill>
            </button>
          ) : null}
          {pendingCount && search.status !== "PENDING" ? (
            <button onClick={() => set({ status: "PENDING" })}>
              <Pill tone="warn" className="cursor-pointer underline-offset-2 hover:underline">
                {pendingCount} {pendingCount === 1 ? "size needs" : "sizes need"} details
              </Pill>
            </button>
          ) : null}
          {internalCount && search.status !== "INTERNAL" ? (
            <button onClick={() => set({ status: "INTERNAL" })}>
              <Pill className="cursor-pointer underline-offset-2 hover:underline">
                {internalCount} internal
              </Pill>
            </button>
          ) : null}
          {archived && search.status !== "Archived" ? (
            <button onClick={() => set({ status: "Archived" })}>
              <Pill className="cursor-pointer underline-offset-2 hover:underline">
                {archived} archived
              </Pill>
            </button>
          ) : null}
        </div>
        {isOwner && (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant={picking ? "default" : "outline"}
              aria-pressed={picking}
              onClick={() => (picking ? endPicking() : setPicking(true))}
            >
              <ListChecks className="size-4" /> {picking ? "Done selecting" : "Select"}
            </Button>
            {picking && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setPicked(
                    picked.size === groups.length ? new Set() : new Set(groups.map((g) => g.key)),
                  )
                }
              >
                {picked.size === groups.length ? "Select none" : `Select all ${groups.length}`}
              </Button>
            )}
          </div>
        )}
        <div className="inline-flex gap-1 rounded-full border bg-muted p-1">
          <button
            aria-pressed={grid}
            onClick={() => set({ view: undefined })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase text-muted-foreground",
              grid && "bg-card text-primary shadow-sm",
            )}
          >
            <LayoutGrid className="size-3.5" />
            Photos
          </button>
          <button
            aria-pressed={!grid}
            onClick={() => set({ view: "list" })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase text-muted-foreground",
              !grid && "bg-card text-primary shadow-sm",
            )}
          >
            <List className="size-3.5" />
            List
          </button>
        </div>
      </div>
      <div className="grid items-start gap-5">
        <div className="min-w-0">
          {!rows.length ? (
            <Empty>
              {products.data?.length
                ? "No products match."
                : "No products yet. Receive your first bill to create codes."}
            </Empty>
          ) : grid ? (
            /* Dense flow: the details open full-width under the clicked card's row, and the
               cards after it fill the rest of that row — the page never jumps. */
            <div className="grid grid-flow-row-dense grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {groups.map((g) => {
                const url = urls[g.photo];
                const on = g.items.some((x) => x.p.id === sel?.id);
                const isPicked = picked.has(g.key);
                return (
                  <Fragment key={g.key}>
                    <button
                      onClick={() => open(g)}
                      aria-pressed={picking ? isPicked : undefined}
                      aria-label={picking ? `Select ${g.code}` : undefined}
                      className={cn(
                        "card-lift relative grid min-w-0 overflow-hidden text-left",
                        g.pend.length > 0 && "outline-2 outline-dashed outline-warning",
                        on && !picking && "ring-2 ring-accent",
                        isPicked && "ring-4 ring-primary",
                      )}
                    >
                      {picking && (
                        <span
                          className={cn(
                            "absolute left-2 top-2 z-10 grid size-6 place-items-center rounded-md border-2 bg-card",
                            isPicked && "border-primary bg-primary text-primary-foreground",
                          )}
                        >
                          {isPicked && <Check className="size-4" />}
                        </span>
                      )}
                      {url ? (
                        <span className="relative block">
                          <img
                            src={url}
                            alt=""
                            loading="lazy"
                            className="aspect-square w-full bg-white object-contain"
                          />
                          <BrandMark size="xs" />
                          {g.stock <= 0 && !g.sample && !g.service && <OutStamp size="sm" />}
                        </span>
                      ) : (
                        <span className="relative grid aspect-square place-items-center bg-muted text-xs text-muted-foreground">
                          <span className="code-tag">{g.code}</span>no photo
                          {g.stock <= 0 && !g.sample && !g.service && <OutStamp size="sm" />}
                        </span>
                      )}
                      <span className="grid min-w-0 gap-1 p-3 text-[12.5px]">
                        <Code>{g.code}</Code>
                        {g.vcodes.length > 0 && (
                          <span className="wrap-any text-[11.5px] text-muted-foreground">
                            Vendor code{" "}
                            <b className="text-foreground">{g.vcodes.slice(0, 2).join(", ")}</b>
                            {g.vcodes.length > 2 ? ` +${g.vcodes.length - 2}` : ""}
                          </span>
                        )}
                        {g.name && <strong className="wrap-any">{g.name}</strong>}
                        <span className="text-muted-foreground">
                          {inr(g.items[0]!.p.mrp)}
                          {g.sizes[0] ? ` · ${g.sizes[0]}` : ""} · stock {g.stock}
                        </span>
                        {g.items.length > 1 && (
                          <Pill tone="info" className="w-fit">
                            {g.items.length} {g.byColour ? "variants" : "sizes"}
                          </Pill>
                        )}
                        {g.stock > 0 && g.outSizes > 0 && (
                          <Pill tone="bad" className="w-fit">
                            {g.outSizes} {g.outSizes === 1 ? "size" : "sizes"} out of stock
                          </Pill>
                        )}
                        {g.likes > 0 && (
                          <span className="text-[11.5px] font-semibold text-[#E11D48]">
                            ♥ {g.likes} {g.likes === 1 ? "like" : "likes"} on the catalogue
                          </span>
                        )}
                        {g.attn.includes("name") && (
                          <Pill tone="warn" className="w-fit">
                            name needed
                          </Pill>
                        )}
                        {g.dup && (
                          <Pill tone="bad" className="w-fit">
                            duplicate?
                          </Pill>
                        )}
                        {g.listed && (
                          <Pill tone="info" className="w-fit">
                            not stocked
                          </Pill>
                        )}
                        {g.pend.length > 0 && (
                          <Pill tone="warn" className="w-fit">
                            details pending · {g.pend.join(", ")}
                          </Pill>
                        )}
                        {g.sample && <Pill className="w-fit">sample</Pill>}
                        {g.off != null && (
                          <Pill tone="ok" className="w-fit">
                            {g.off}% off
                          </Pill>
                        )}
                        {g.internal && (
                          <Pill className="w-fit">
                            <EyeOff className="size-3" /> internal
                          </Pill>
                        )}
                      </span>
                    </button>
                    {on && panel && <div className="col-span-full min-w-0">{panel}</div>}
                  </Fragment>
                );
              })}
            </div>
          ) : (
            <div className="panel overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="p-2.5" />
                    <th className="p-2.5">Code</th>
                    <th className="p-2.5">{ref.data?.settings.show_names ? "Name" : "Type"}</th>
                    <th className="hidden p-2.5 sm:table-cell">Sizes</th>
                    <th className="p-2.5 text-right">Stock</th>
                    <th className="p-2.5 text-right">Price</th>
                    <th className="hidden p-2.5 md:table-cell">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => {
                    const on = g.items.some((x) => x.p.id === sel?.id);
                    const statuses = [...new Set(g.items.map((x) => x.p.status))];
                    const isPicked = picked.has(g.key);
                    return (
                      <Fragment key={g.key}>
                        <tr
                          onClick={() => open(g)}
                          className={cn(
                            "cursor-pointer border-t hover:bg-muted/60",
                            g.pend.length > 0 && "border-l-4 border-l-warning",
                            on && !picking && "bg-accent/10",
                            isPicked && "bg-primary/10",
                          )}
                        >
                          <td className="p-2">
                            {picking && (
                              <input
                                type="checkbox"
                                aria-label={`Select ${g.code}`}
                                className="mr-2 size-4 align-middle"
                                checked={isPicked}
                                onClick={(e) => e.stopPropagation()}
                                onChange={() => togglePick(g.key)}
                              />
                            )}
                            <Thumb url={urls[g.photo]} label={g.code} />
                          </td>
                          <td className="p-2.5">
                            <Code>{g.code}</Code>
                            {g.vcodes.length > 0 && (
                              <span className="mt-0.5 block text-[11px] text-muted-foreground">
                                {g.vcodes.slice(0, 2).join(", ")}
                                {g.vcodes.length > 2 ? ` +${g.vcodes.length - 2}` : ""}
                              </span>
                            )}
                          </td>
                          <td className="p-2.5">
                            {g.name || g.typeName}{" "}
                            {g.attn.includes("name") && <Pill tone="warn">name needed</Pill>}
                            {g.internal && <Pill className="ml-1">internal</Pill>}
                            {g.off != null && (
                              <Pill tone="ok" className="ml-1">
                                {g.off}% off
                              </Pill>
                            )}
                            {g.pend.length > 0 && (
                              <Pill tone="warn" className="ml-1">
                                details pending
                              </Pill>
                            )}
                          </td>
                          <td className="hidden p-2.5 text-xs sm:table-cell">
                            {g.sizes[0] || "—"}
                            {g.items.length > 1 && (
                              <Pill tone="info" className="ml-1.5">
                                {g.items.length} {g.byColour ? "variants" : "sizes"}
                              </Pill>
                            )}
                          </td>
                          <td className="p-2.5 text-right tabular-nums">
                            {g.stock}
                            {g.attn.includes("low stock") && (
                              <Pill tone="warn" className="ml-1">
                                low
                              </Pill>
                            )}
                          </td>
                          <td className="whitespace-nowrap p-2.5 text-right tabular-nums">
                            {inr(g.items[0]!.p.mrp)}
                          </td>
                          <td className="hidden p-2.5 md:table-cell">
                            {statuses.map((st) => (
                              <StatusPill key={st} s={st} />
                            ))}
                          </td>
                        </tr>
                        {on && panel && (
                          <tr>
                            <td colSpan={7} className="bg-muted/40 p-2 sm:p-3">
                              {panel}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {picking && picked.size > 0 && ref.data && (
            <BulkActions
              products={pickedGroups.flatMap((g) => g.items.map((x) => x.p))}
              families={families.data ?? []}
              ref_={ref.data}
              onClear={() => setPicked(new Set())}
            />
          )}
        </div>
        {/* Selected product hidden by the current filters: show it above the list. */}
        {panel && selIdx < 0 && <div className="order-first">{panel}</div>}
      </div>
    </>
  );
}

/** The bills (and no-bill receipts) this product came in on, newest first, linking to Bills. */
function ProductBills({ productId }: { productId: string }) {
  const bills = useBills();
  const vendors = useVendors();
  const rows = (bills.data ?? []).flatMap((b) =>
    b.lines.filter((l) => l.product_id === productId).map((l) => ({ b, l })),
  );
  return (
    <section className="grid gap-2">
      <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
        Bills · {rows.filter((r) => r.b.receipt_type === "bill").length}
      </h4>
      {rows.length ? (
        <ul className="grid gap-1 text-sm">
          {rows.map(({ b, l }) => (
            <li key={l.id}>
              <Link
                to="/bills"
                search={{ sel: b.id }}
                className={cn(
                  "flex flex-wrap items-baseline gap-x-2 rounded-lg px-2 py-1 hover:bg-muted",
                  b.reversed_at && "line-through opacity-60",
                )}
              >
                <span className="text-xs text-muted-foreground">
                  {String(b.bill_date ?? b.created_at).slice(0, 10)}
                </span>
                <span className="wrap-any font-medium">
                  {b.receipt_type === "bill"
                    ? `${vendors.data?.find((v) => v.id === b.vendor_id)?.display_name ?? "Vendor"}${b.bill_no ? ` · ${b.bill_no}` : ""}`
                    : "No bill (new item)"}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {l.received_qty} in{l.unit_cost != null ? ` @ ${inr(Number(l.unit_cost))}` : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">Not on any bill yet.</p>
      )}
    </section>
  );
}

type Row = { p: Product; attn: string[]; pend: string[]; dup: boolean };
const hasManyFinishes = (items: Row[]) => new Set(items.map((x) => x.p.finish)).size > 1;

export function StatusPill({ s }: { s: string }) {
  return (
    <Pill
      tone={
        s === "Active"
          ? "ok"
          : s === "Discontinued" || s === "Archived"
            ? "bad"
            : s === "Clearance"
              ? "warn"
              : "mute"
      }
    >
      {s}
    </Pill>
  );
}

const PANEL_TABS = [
  ["details", "Details"],
  ["money", "Money"],
  ["stock", "Stock"],
  ["sourcing", "Sourcing"],
] as const;
type PanelTab = (typeof PANEL_TABS)[number][0];

function ProductPanel({
  p,
  siblings,
  allSizes,
  clashes,
  tab,
  setTab,
  onPick,
  ref_,
  photos,
  onClose,
  onPrev,
  onNext,
}: {
  p: Product;
  siblings: Product[];
  /** Every size of the design, archived ones included (for the size list). */
  allSizes: Product[];
  /** Other products with the same vendor + vendor's code (likely duplicates of this one). */
  clashes: VendorCodeClash[];
  tab: PanelTab;
  setTab: (t: PanelTab) => void;
  onPick: (id: string) => void;
  ref_: RefData;
  photos: Photo[];
  onClose: () => void;
  onPrev?: (() => void) | undefined;
  onNext?: (() => void) | undefined;
}) {
  const { canContribute, canEdit, canPublish, isOwner } = useAuth();
  const box = useRef<HTMLElement>(null);
  // Opened from a card low on the screen: bring the details up just enough to start reading.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (top > window.innerHeight * 0.75)
      window.scrollBy({ top: top - window.innerHeight * 0.3, behavior: "smooth" });
  }, []);
  const families = useFamilies();
  const vendors = useVendors();
  const vcodes = useVendorCodes();
  const adj = useAdjustments(p.id);
  const inv = useInvalidate();
  const urls = usePhotoUrls(
    photos.map((x) => x.path ?? ""),
    false,
  );
  const [big, setBig] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const fam = families.data?.find((f) => f.id === p.family_id);
  const [editDetails, setEditDetails] = useState(false);
  const [mergeInto, setMergeInto] = useState<string | undefined>(undefined);
  const manyFinishes = new Set(siblings.map((x) => x.finish)).size > 1;
  const t = ref_.types.find((x) => x.div === p.div && x.code === p.type);
  const d = ref_.divisions.find((x) => x.code === p.div);
  const live = priceFor(p, ref_);
  const allProducts = useProducts();
  const ro = !canContribute;
  const [sureDel, setSureDel] = useState(false);
  const [deleting, setDeleting] = useState(false);
  async function remove() {
    if (!sureDel) {
      setSureDel(true);
      return;
    }
    setDeleting(true);
    const ok = await deleteProduct(p, isOwner);
    setDeleting(false);
    setSureDel(false);
    if (!ok) return;
    onClose();
    inv("products", "photos", "vendor_codes", "families");
  }

  // Selling GST: follows the GST % on the latest bill line unless set by hand (owner/editor).
  const billsQ = useBills();
  const lastBillGst = useMemo(() => {
    let best: { at: string; rate: number } | null = null;
    for (const b of billsQ.data ?? []) {
      if (b.receipt_type !== "bill" || b.reversed_at) continue;
      const at = b.created_at ?? "";
      for (const ln of b.lines)
        if (ln.product_id === p.id && ln.gst_rate != null && (!best || at > best.at))
          best = { at, rate: Number(ln.gst_rate) };
    }
    return best?.rate ?? null;
  }, [billsQ.data, p.id]);
  async function setGst(rate: number | null, manual: boolean) {
    const targets = siblings.length ? siblings : [p];
    for (const x of targets) {
      const gst = manual ? rate : (rate ?? x.gst);
      // Changing the tax keeps the tag price: hold the MRP, the price before GST adjusts.
      const keep =
        gst != null && Number(gst) !== Number(x.gst) && x.mrp != null
          ? {
              price_mode: "mrp",
              price_value: x.price_mode === "mrp" && x.price_value ? x.price_value : x.mrp,
            }
          : {};
      const pr = priceFor({ ...x, ...keep, gst }, ref_);
      const pl = pr ? pricePayload(pr) : null;
      const { error } = await supabase
        .from("products")
        .update({
          gst,
          gst_manual: manual,
          ...keep,
          ...(pl
            ? {
                mrp: pl.mrp,
                selling: pl.selling,
                floor_price: pl.floor,
                bulk_price: pl.bulk,
                price_rule: pl.rule,
              }
            : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", x.id);
      if (error) {
        toast.error(error.message);
        return;
      }
    }
    toast.success(
      manual
        ? `Selling GST set to ${rate}% for ${targets.length > 1 ? `all ${targets.length} sizes` : p.code}`
        : `Selling GST follows the bill again${rate != null ? ` (${rate}%)` : ""}`,
    );
    inv("products");
  }

  async function setPriceOnRequest(on: boolean) {
    const { error } = await supabase
      .from("products")
      .update({ price_on_request: on, updated_at: new Date().toISOString() })
      .eq("family_id", p.family_id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      on
        ? "Catalogue shows “Contact for price” for this design"
        : "Catalogue shows the price again",
    );
    await inv("products");
  }
  async function save(patch: Partial<Product>, msg = "Saved") {
    const next = { ...p, ...patch };
    const pr = priceFor(next, ref_);
    const pl = pr ? pricePayload(pr) : null;
    const { error } = await supabase
      .from("products")
      .update({
        ...patch,
        ...(pl
          ? {
              landed: pl.landed,
              selling: pl.selling,
              mrp: pl.mrp,
              floor_price: pl.floor,
              bulk_price: pl.bulk,
              bulk_min_qty: pl.bulk_min,
              gst: pl.gst,
              price_rule: pl.rule,
            }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", p.id);
    if (error) {
      toast.error(
        error.message.includes("friendly")
          ? "Another product already has that name"
          : error.message,
      );
      return;
    }
    toast.success(msg);
    inv("products");
  }
  async function setInternal(internal: boolean) {
    if (!fam) return;
    const { error } = await supabase.from("design_families").update({ internal }).eq("id", fam.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(
      internal
        ? `${fam.code ?? p.code} is now internal stock — hidden from the catalogue`
        : `${fam.code ?? p.code} will show on the catalogue`,
    );
    inv("families");
  }
  async function rename(name: string) {
    if (!fam || name.trim() === (fam.design_name ?? "")) return;
    const prob = designNameProblem(name, ref_, !!t?.is_service);
    if (prob) {
      toast.error(prob);
      return;
    }
    const { error } = await supabase.rpc("rename_family", {
      p_family: fam.id,
      p_name: name.trim(),
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Renamed the whole design family");
    inv("products", "families");
  }
  const main = photos[0];
  /** This size has no photo of its own and shows another size's (see usePhotoMap). */
  const shared = (photos[0] as SharedPhoto | undefined)?.shared_from;
  return (
    <aside
      ref={box}
      className="panel grid min-w-0 content-start gap-4 p-4 ring-2 ring-accent/50 lg:p-5"
      aria-label="Product detail"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Code big>{fam?.code ?? p.code}</Code>
          {ref_.settings.show_names && (
            <h3 className="wrap-any mt-1 text-lg font-bold">
              {fam?.design_name || p.friendly_name}
            </h3>
          )}
          <p className="mt-0.5 text-xs text-muted-foreground">
            This size: <span className="font-mono">{p.code}</span>
            {variantLabel(p, ref_, manyFinishes) ? ` · ${variantLabel(p, ref_, manyFinishes)}` : ""}
            {dimLabel(p) ? ` · ${dimLabel(p)}` : ""}
          </p>
          {(p.alias_codes ?? []).length > 0 && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Also found by: <span className="font-mono">{p.alias_codes.join(", ")}</span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button
            size="icon"
            variant="outline"
            className="rounded-full"
            title="Copy code"
            onClick={() =>
              navigator.clipboard?.writeText(p.code).then(
                () => toast.success("Copied " + p.code),
                () => toast(p.code),
              )
            }
          >
            <Copy className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            className="rounded-full"
            title="Previous product"
            aria-label="Previous product"
            disabled={!onPrev}
            onClick={onPrev}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="outline"
            className="rounded-full"
            title="Next product"
            aria-label="Next product"
            disabled={!onNext}
            onClick={onNext}
          >
            <ChevronRight className="size-4" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="rounded-full"
            title="Close"
            aria-label="Close"
            onClick={onClose}
          >
            <X className="size-4" />
          </Button>
        </div>
      </div>
      {siblings.length > 1 && (manyFinishes || t?.colour_variants) ? (
        <VariantMatrix
          items={siblings}
          current={p.id}
          ref_={ref_}
          sizeUnit={t?.size_unit ?? "none"}
          onPick={onPick}
        />
      ) : siblings.length > 1 ? (
        <div className="grid gap-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Sizes · {siblings.length}
          </span>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Sizes">
            {siblings.map((x) => (
              <button
                key={x.id}
                role="tab"
                aria-selected={x.id === p.id}
                onClick={() => onPick(x.id)}
                className={cn(
                  "grid rounded-xl border px-3 py-1.5 text-left text-xs tabular-nums",
                  x.id === p.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "bg-card hover:border-primary",
                )}
              >
                <b className="text-[13px]">{variantLabel(x, ref_, manyFinishes) || x.code}</b>
                <span className={x.id === p.id ? "opacity-85" : "text-muted-foreground"}>
                  {inr(x.mrp)} · {x.stock} in stock
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {p.status === "Archived" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2.5 text-sm">
          <span>Archived — hidden from the product list and the public catalogue.</span>
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => save({ status: "Active" }, `${p.code} restored`)}
            >
              <ArchiveRestore className="size-4" /> Restore
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        <Pill tone="ok">Price {inr(p.mrp)}</Pill>
        <StatusPill s={p.status} />
        {(p.is_sample || p.sample_piece) && (
          <Pill>{p.sample_piece ? "showroom sample" : "sample"}</Pill>
        )}
      </div>

      {main && urls[main.path ?? ""] ? (
        <div className="relative">
          <img
            src={urls[main.path ?? ""]}
            alt={p.friendly_name}
            className="h-56 w-full cursor-zoom-in rounded-xl border bg-white object-contain"
            onClick={() => setBig(urls[main.path ?? ""] ?? null)}
          />
          <BrandMark size="sm" />
        </div>
      ) : (
        <div className="grid h-24 place-items-center rounded-xl border bg-muted p-4 text-center text-sm text-muted-foreground">
          <span>
            <strong className="block">No photo yet</strong>Add one so staff can confirm this item by
            sight.
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((ph, i) => (
          <span key={ph.id} className="relative">
            <img
              src={urls[ph.path ?? ""]}
              alt={`Photo ${i + 1}`}
              className={cn(
                "size-14 cursor-zoom-in rounded-lg border bg-white object-cover",
                i === 0 && "ring-2 ring-accent",
              )}
              onClick={() => setBig(urls[ph.path ?? ""] ?? null)}
            />
            {!ro && !shared && (
              <>
                {i > 0 && (
                  <button
                    className="absolute -left-2 -top-2 grid size-6 place-items-center rounded-full border bg-card"
                    title="Make main photo"
                    aria-label="Make main photo"
                    onClick={async () => {
                      try {
                        await setMainPhoto(p.id, ph.id);
                        inv("photos");
                      } catch (e) {
                        toast.error(errMsg(e));
                      }
                    }}
                  >
                    <Star className="size-3" />
                  </button>
                )}
                <button
                  className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full border bg-card text-xs"
                  title="Remove photo"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={async () => {
                    if (confirmDel !== ph.id) {
                      setConfirmDel(ph.id);
                      toast("Tap × again to remove this photo");
                      return;
                    }
                    try {
                      await removePhoto(ph);
                      inv("photos");
                      toast.success("Photo removed");
                    } catch (e) {
                      toast.error(errMsg(e));
                    }
                  }}
                >
                  {confirmDel === ph.id ? "!" : "×"}
                </button>
              </>
            )}
          </span>
        ))}
        {!ro && <PhotoButtons productId={p.id} count={shared ? 0 : photos.length} />}
      </div>
      {shared && (
        <p className="-mt-2 text-xs text-muted-foreground">
          Photo from <span className="font-mono">{shared}</span> (same design) — shown for this size
          on Products and the catalogue. Add a photo here to give this size its own.
        </p>
      )}

      <CompletePurchase key={p.id} p={p} siblings={siblings} ref_={ref_} canEdit={canEdit} />
      <SampleNotice key={`s${p.id}`} p={p} ref_={ref_} canEdit={canEdit} />
      <ListedNotice p={p} vendors={vendors.data ?? []} />
      <DuplicateNotice
        clashes={clashes}
        products={allProducts.data ?? []}
        vendors={vendors.data ?? []}
        onOpen={onPick}
        onMerge={(code) => {
          setMergeInto(code);
          setTab("details");
          window.setTimeout(
            () => document.getElementById("merge")?.scrollIntoView({ behavior: "smooth" }),
            80,
          );
        }}
      />

      <div
        className="-mx-1 flex min-h-10 shrink-0 gap-1 overflow-x-auto overflow-y-hidden rounded-full border bg-muted p-1 [scrollbar-width:none]"
        role="tablist"
        aria-label="Product sections"
      >
        {PANEL_TABS.map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "shrink-0 flex-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground sm:px-3",
              tab === k && "bg-card text-primary shadow-sm",
            )}
          >
            {label}
            {k === "stock" ? ` · ${p.stock}` : ""}
          </button>
        ))}
      </div>

      {tab === "details" && (
        <>
          {fam && (
            <CatalogueVisibility
              internal={!!fam.internal}
              divOnCatalogue={ref_.settings.catalogue_divisions.includes(p.div)}
              divName={d?.name ?? p.div}
              sizes={siblings.length}
              canEdit={canEdit}
              onChange={setInternal}
            />
          )}
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
                What it is
              </h4>
              {canEdit && !editDetails && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-full px-3 text-xs"
                  onClick={() => setEditDetails(true)}
                >
                  Edit details
                </Button>
              )}
            </div>
            {editDetails && (
              <EditDetails
                key={p.id}
                p={p}
                fam={fam}
                siblings={siblings}
                ref_={ref_}
                onClose={() => setEditDetails(false)}
              />
            )}
            <dl className="grid grid-cols-[minmax(110px,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
              <dt className="text-muted-foreground">Spec code</dt>
              <dd className="code-tag wrap-any">{p.spec_code}</dd>
              <dt className="text-muted-foreground">Division</dt>
              <dd>{d?.name}</dd>
              <dt className="text-muted-foreground">Type</dt>
              <dd>{t?.name}</dd>
              <dt className="text-muted-foreground">Material</dt>
              <dd>{ref_.materials.find((m) => m.code === p.mat)?.name}</dd>
              <dt className="text-muted-foreground">Sport</dt>
              <dd>{ref_.sports.find((m) => m.code === p.sport)?.name}</dd>
              <dt className="text-muted-foreground">Size</dt>
              <dd>{sizeLabel(p.size, t?.size_unit ?? "none", ref_.sizes) || "—"}</dd>
              <dt className="text-muted-foreground">Finish</dt>
              <dd>{ref_.finishes.find((m) => m.code === p.finish)?.name}</dd>
              <dt className="text-muted-foreground">HSN</dt>
              <dd>{t?.hsn || "—"}</dd>
            </dl>
          </section>

          <section className="grid gap-3">
            <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
              Details
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Design name (optional, whole family)" className="col-span-2">
                <TextInput
                  disabled={ro}
                  defaultValue={fam?.design_name ?? ""}
                  onBlur={(e) => rename(e.target.value)}
                />
              </Field>
              <Field label="Status">
                <Select
                  disabled={ro}
                  value={p.status}
                  onChange={(e) => save({ status: e.target.value })}
                >
                  {PRODUCT_STATUSES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </Select>
              </Field>
              <ReorderLevelField
                p={p}
                ref_={ref_}
                ro={ro}
                onSave={(v) =>
                  save(
                    { reorder_point: v },
                    v === 0
                      ? "No low-stock reminders for this product"
                      : v == null
                        ? "Follows the category's low-stock level"
                        : `Reminds at ${v} or fewer`,
                  )
                }
              />
              <Field label="Shelf location">
                <TextInput
                  disabled={ro}
                  defaultValue={p.location ?? ""}
                  onBlur={(e) => {
                    if (e.target.value !== (p.location ?? ""))
                      save({ location: e.target.value || null });
                  }}
                />
              </Field>
              <Field label="Award class">
                <Select
                  disabled={ro}
                  value={p.award_class ?? ""}
                  onChange={(e) => save({ award_class: e.target.value || null })}
                >
                  <option value="">—</option>
                  {AWARD_CLASSES.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Customisable">
                <Select
                  disabled={ro}
                  value={p.customisable ? "Y" : "N"}
                  onChange={(e) => save({ customisable: e.target.value === "Y" })}
                >
                  <option value="N">No</option>
                  <option value="Y">Yes</option>
                </Select>
              </Field>
              <Field label="Customer description" className="col-span-2">
                <TextInput
                  disabled={ro}
                  defaultValue={p.description ?? ""}
                  onBlur={(e) => {
                    if (e.target.value !== (p.description ?? ""))
                      save({ description: e.target.value || null });
                  }}
                />
              </Field>
              <Dimensions key={`dim-${p.id}`} p={p} siblings={allSizes} ro={ro} save={save} />
            </div>
            <p className="text-xs text-muted-foreground">
              Changes save when you leave a field. The code never changes and is never reused.
            </p>
          </section>

          <SizesManager
            p={p}
            all={allSizes}
            ref_={ref_}
            manyFinishes={manyFinishes}
            onPick={onPick}
            onClose={onClose}
          />
          {canEdit && (
            <LinkToProduct
              key={mergeInto ?? "none"}
              suggest={mergeInto}
              p={p}
              products={allProducts.data ?? []}
              ref_={ref_}
              onDone={(id) => onPick(id)}
            />
          )}

          {canEdit && (
            <section className="grid gap-2 rounded-xl border border-dashed p-3">
              <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
                Remove from use
              </h4>
              <p className="text-xs text-muted-foreground">
                <b>Archive</b> hides it everywhere (list, catalogue, Zoho shows it inactive) but
                keeps its history — you can restore it. <b>Delete</b> erases it completely and only
                works for items never received on a bill and with zero stock, e.g. a mistake or
                sample
                {isOwner
                  ? " — as Super Admin you can force delete anything (you'll be asked to confirm)"
                  : ""}
                .
              </p>
              <div className="flex flex-wrap gap-2">
                {p.status !== "Archived" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => save({ status: "Archived" }, `${p.code} archived`)}
                  >
                    <Archive className="size-4" /> Archive
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-destructive"
                  disabled={deleting}
                  onClick={remove}
                  onBlur={() => setSureDel(false)}
                >
                  <Trash2 className="size-4" />{" "}
                  {deleting ? "Deleting…" : sureDel ? `Tap again to delete ${p.code}` : "Delete"}
                </Button>
              </div>
            </section>
          )}
        </>
      )}

      {tab === "money" && (
        <>
          <section className="grid gap-2">
            <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
              Money
            </h4>
            <dl className="grid grid-cols-[minmax(110px,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm tabular-nums">
              <dt className="text-muted-foreground">Selling GST</dt>
              <dd>
                <SellingGst
                  p={p}
                  sizes={siblings.length}
                  lastBillGst={lastBillGst}
                  canEdit={canEdit}
                  onSet={setGst}
                />
              </dd>
              <dt className="text-muted-foreground">Unit cost</dt>
              <dd>
                {inr(p.unit_cost)}
                {p.preferred_vendor_id && (
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · {vendors.data?.find((v) => v.id === p.preferred_vendor_id)?.display_name}{" "}
                    (lowest vendor)
                  </span>
                )}
              </dd>
              <dt className="text-muted-foreground">Bill charges</dt>
              <dd>
                {p.extra_cost != null ? (
                  `${inr(p.extra_cost)} / unit (that vendor's last bill)`
                ) : (
                  <span className="text-muted-foreground">estimated freight + packaging</span>
                )}
              </dd>
              <dt className="text-muted-foreground">Landed</dt>
              <dd>{inr(live?.landed)}</dd>
              <dt className="text-muted-foreground">Price rule</dt>
              <dd>
                {live?.rule}
                {live?.belowCost && (
                  <Pill tone="bad" className="ml-1">
                    below cost
                  </Pill>
                )}
              </dd>
              <dt className="text-muted-foreground">Selling ex-GST</dt>
              <dd>
                {inr(live?.selling)} ({pct(live?.margin)} margin)
              </dd>
              <dt className="text-muted-foreground">Price (MRP)</dt>
              <dd>{inr(live?.mrp)}</dd>
              <dt className="text-muted-foreground">Floor</dt>
              <dd>{inr(live?.floor)}</dd>
              <dt className="text-muted-foreground">Bulk</dt>
              <dd>
                {inr(live?.bulk)} at {live?.bulkMin}+
              </dd>
            </dl>
          </section>

          <section className="grid gap-2">
            <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
              Pricing
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <Field
                className="col-span-2"
                label="Unit cost ₹"
                hint={
                  p.sample_piece
                    ? "Showroom sample — internal reference only"
                    : "Follows the lowest vendor price on bills"
                }
              >
                <TextInput
                  disabled={ro}
                  inputMode="decimal"
                  defaultValue={p.unit_cost ?? ""}
                  onBlur={(e) => {
                    const v = num(e.target.value);
                    if (v !== p.unit_cost) save({ unit_cost: v }, "Cost updated — re-priced");
                  }}
                />
              </Field>
              <Field label="Price rule">
                <Select
                  disabled={ro}
                  value={p.price_mode}
                  onChange={(e) =>
                    save(
                      {
                        price_mode: e.target.value,
                        price_value:
                          e.target.value === "auto"
                            ? null
                            : e.target.value === "mrp"
                              ? (p.mrp ?? p.price_value)
                              : e.target.value === "fixed" && p.price_mode === "mrp"
                                ? p.selling
                                : p.price_value,
                      },
                      "Price rule updated",
                    )
                  }
                >
                  <option value="auto">Automatic</option>
                  <option value="mult">Custom multiplier</option>
                  <option value="margin">Custom margin %</option>
                  <option value="fixed">Fixed selling price</option>
                  <option value="mrp">Fixed MRP (incl. GST)</option>
                </Select>
              </Field>
              {p.price_mode !== "auto" && (
                <Field
                  label={
                    p.price_mode === "mult"
                      ? "× landed"
                      : p.price_mode === "margin"
                        ? "Margin %"
                        : p.price_mode === "mrp"
                          ? "MRP ₹ incl. GST"
                          : "Selling ₹ before GST"
                  }
                >
                  <TextInput
                    disabled={ro}
                    inputMode="decimal"
                    defaultValue={p.price_value ?? ""}
                    onBlur={(e) => {
                      const v = num(e.target.value);
                      if (v == null || v <= 0) {
                        toast.error("Enter a positive number");
                        return;
                      }
                      if (p.price_mode === "mult" && v <= 1) {
                        toast.error("Multiplier must be more than 1");
                        return;
                      }
                      if (p.price_mode === "margin" && v >= 100) {
                        toast.error("Margin must be under 100");
                        return;
                      }
                      if (v !== p.price_value) save({ price_value: v }, "Price updated");
                    }}
                  />
                </Field>
              )}
            </div>
            <label className="flex w-fit items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                disabled={ro}
                checked={p.price_on_request}
                onChange={(e) => setPriceOnRequest(e.target.checked)}
              />
              <span>
                <b>Contact for price</b> on the catalogue — for customised items. Applies to every
                size of this design; the price above still guides sales.
              </span>
            </label>
            <DiscountEditor p={p} ro={ro} save={save} floor={live?.floor ?? null} />
          </section>
        </>
      )}

      {tab === "stock" && (
        <>
          <section className="grid gap-2" id="stock">
            <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
              Stock · {p.stock} {t?.uom}
            </h4>
            {canPublish && p.status !== "Archived" && (
              <div className="flex flex-wrap gap-2">
                <Link
                  to="/sales"
                  search={{ sell: p.id }}
                  className="inline-flex w-fit items-center gap-1.5 rounded-full bg-accent px-3 py-1.5 text-xs font-bold uppercase tracking-wide text-accent-foreground hover:bg-accent/90"
                >
                  <ShoppingCart className="size-4" /> Sell this
                </Link>
                {p.stock > 0 && (
                  <Link
                    to="/issued"
                    search={{ issue: p.id }}
                    className="inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold uppercase tracking-wide hover:border-primary"
                  >
                    <Shirt className="size-4" /> Issue to someone
                  </Link>
                )}
                <Link
                  to="/products/new"
                  search={{ family: p.family_id, quick: true }}
                  className="inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold uppercase tracking-wide hover:border-primary"
                >
                  <Plus className="size-4" /> Add a size / colour (no bill needed)
                </Link>
              </div>
            )}
            {!t?.is_service && canPublish && p.status !== "Archived" && (
              <AddStockForm key={p.id} p={p} ref_={ref_} />
            )}
            {!t?.is_service && canPublish && (
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Correct stock — returns, found, damaged, recount
              </span>
            )}
            {!t?.is_service &&
              (canPublish ? (
                <StockAdjustForm p={p} unit={t?.uom} />
              ) : canContribute ? (
                <p className="text-xs text-muted-foreground">
                  Stock changes need publish rights — ask the owner.
                </p>
              ) : null)}
            {(adj.data ?? []).length ? (
              <ul className="grid gap-1 text-xs">
                {adj.data!.map((a) => (
                  <li key={a.id} className="flex flex-wrap gap-x-2">
                    <span className="tabular-nums font-semibold">
                      {a.qty > 0 ? "+" : ""}
                      {a.qty}
                    </span>
                    <span>
                      {a.reason}
                      {a.note ? ` · ${a.note}` : ""}
                    </span>
                    <span className="text-muted-foreground">
                      {String(a.created_at).slice(0, 10)} · {a.created_by_email}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted-foreground">
                Stock = everything received minus adjustments. Sales are recorded in Zoho.
              </p>
            )}
          </section>
        </>
      )}

      {tab === "sourcing" && (
        <>
          <ProductSourcing p={p} />
          {canEdit && <VendorCodesEditor key={p.id} p={p} />}

          <ProductBills productId={p.id} />
        </>
      )}

      {big && (
        <div
          className="fixed inset-0 z-50 grid cursor-zoom-out place-items-center bg-[#050B1C] p-4"
          onClick={() => setBig(null)}
          role="dialog"
          aria-label="Photo"
        >
          <img src={big} alt="" className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      )}
    </aside>
  );
}

/** Whether this design (all its sizes) appears on the public catalogue, or stays internal stock. */
function CatalogueVisibility({
  internal,
  divOnCatalogue,
  divName,
  sizes,
  canEdit,
  onChange,
}: {
  internal: boolean;
  divOnCatalogue: boolean;
  divName: string;
  sizes: number;
  canEdit: boolean;
  onChange: (internal: boolean) => void;
}) {
  const note = internal
    ? "Internal stock — tracked here, never shown on the catalogue or in quotes."
    : divOnCatalogue
      ? "Shown on the public catalogue when active and priced."
      : `Not on the catalogue — ${divName} isn't a catalogue division (Settings → Public catalogue).`;
  return (
    <div className="grid gap-2 rounded-xl border px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Public catalogue{sizes > 1 ? ` · all ${sizes} variants` : ""}
        </span>
        <div className="inline-flex gap-1 rounded-full border bg-muted p-1" role="radiogroup">
          {[
            { v: false, label: "Show", icon: Eye },
            { v: true, label: "Internal only", icon: EyeOff },
          ].map(({ v, label, icon: Icon }) => (
            <button
              key={label}
              role="radio"
              aria-checked={internal === v}
              disabled={!canEdit}
              onClick={() => internal !== v && onChange(v)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold uppercase text-muted-foreground disabled:cursor-not-allowed",
                internal === v && "bg-card text-primary shadow-sm",
              )}
            >
              <Icon className="size-3.5" /> {label}
            </button>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

/** Colour × size grid for designs with colour variants (medals): each cell is its own SKU and stock. */
function VariantMatrix({
  items,
  current,
  ref_,
  sizeUnit,
  onPick,
}: {
  items: Product[];
  current: string;
  ref_: RefData;
  sizeUnit: string;
  onPick: (id: string) => void;
}) {
  const sizeOf = (x: Product) => sizeLabel(x.size, sizeUnit as never, ref_.sizes) || "One size";
  const colourOf = (x: Product) => ref_.finishes.find((f) => f.code === x.finish)?.name ?? x.finish;
  const sizes = [...new Map(items.map((x) => [x.size, sizeOf(x)])).entries()].sort((a, b) =>
    a[0].localeCompare(b[0], undefined, { numeric: true }),
  );
  const colours = [...new Map(items.map((x) => [x.finish, colourOf(x)])).entries()];
  const total = items.reduce((a, x) => a + x.stock, 0);
  return (
    <div className="grid gap-1.5">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Variants · {items.length} · {total} in stock
      </span>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-xs tabular-nums">
          <thead className="bg-muted text-[10.5px] uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="p-2 text-left">Colour</th>
              {sizes.map(([k, l]) => (
                <th key={k} className="p-2 text-left">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {colours.map(([fc, name]) => (
              <tr key={fc} className="border-t">
                <th className="whitespace-nowrap p-2 text-left font-semibold">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="size-3.5 rounded-full ring-1 ring-black/15"
                      style={{ background: swatchOf(name) }}
                    />
                    {name}
                  </span>
                </th>
                {sizes.map(([sk]) => {
                  const x = items.find((i) => i.finish === fc && i.size === sk);
                  if (!x)
                    return (
                      <td key={sk} className="p-2 text-muted-foreground">
                        —
                      </td>
                    );
                  const on = x.id === current;
                  return (
                    <td key={sk} className="p-1">
                      <button
                        onClick={() => onPick(x.id)}
                        aria-pressed={on}
                        title={x.code}
                        className={cn(
                          "grid w-full min-w-16 rounded-lg border px-2 py-1 text-left",
                          on
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-card hover:border-primary",
                          !on && x.stock <= 0 && "text-muted-foreground",
                        )}
                      >
                        <b className="text-[12.5px]">{x.stock} pcs</b>
                        <span className={on ? "opacity-85" : "text-muted-foreground"}>
                          {inr(x.mrp)}
                        </span>
                        {x.unit_cost != null && (
                          <span
                            className={cn(
                              "text-[10.5px]",
                              on ? "opacity-75" : "text-muted-foreground",
                            )}
                          >
                            cost {inr(x.unit_cost)}
                          </span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Selling GST %: shows where it comes from; owner/editors can set it (all sizes of the design). */
function SellingGst({
  p,
  sizes,
  lastBillGst,
  canEdit,
  onSet,
}: {
  p: Product;
  sizes: number;
  lastBillGst: number | null;
  canEdit: boolean;
  onSet: (rate: number | null, manual: boolean) => void;
}) {
  const source = p.gst_manual
    ? "set by hand"
    : lastBillGst != null
      ? "from the bill"
      : "type's usual rate";
  if (!canEdit)
    return (
      <span>
        {pct(p.gst)} <span className="text-xs text-muted-foreground">· {source}</span>
      </span>
    );
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Select
        className="h-8 w-24 py-0 text-sm"
        aria-label="Selling GST %"
        value={p.gst == null ? "" : String(Number(p.gst))}
        onChange={(e) => e.target.value !== "" && onSet(Number(e.target.value), true)}
      >
        {p.gst == null && <option value="">—</option>}
        {[...new Set([...GST_RATES, ...(p.gst != null ? [Number(p.gst)] : [])])]
          .sort((a, b) => a - b)
          .map((r) => (
            <option key={r} value={String(r)}>
              {r}%
            </option>
          ))}
      </Select>
      <span className="text-xs text-muted-foreground">
        {source}
        {sizes > 1 ? ` · applies to all ${sizes} sizes` : ""}
      </span>
      {p.gst_manual && (
        <button
          type="button"
          className="text-xs font-semibold text-primary underline-offset-2 hover:underline"
          onClick={() => onSet(lastBillGst, false)}
        >
          Follow bill{lastBillGst != null ? ` (${lastBillGst}%)` : ""}
        </button>
      )}
    </span>
  );
}

/** % off the MRP for this size, optionally until a date; shown struck-through on the catalogue. */
function DiscountEditor({
  p,
  ro,
  save,
  floor,
}: {
  p: Product;
  ro: boolean;
  save: (patch: Partial<Product>, msg?: string) => Promise<void>;
  floor: number | null;
}) {
  const now = discountNow(p);
  const pay = priceNow(p);
  const exGst = pay != null ? pay / (1 + Number(p.gst ?? 18) / 100) : null;
  const belowFloor = now != null && exGst != null && floor != null && exGst < floor;
  const belowCost = now != null && exGst != null && p.landed != null && exGst < Number(p.landed);
  const ended = p.discount_pct != null && now == null;
  return (
    <div className="grid gap-2 rounded-xl border border-dashed p-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Discount % off MRP" hint="Blank = no discount">
          <TextInput
            key={`d${p.id}${p.discount_pct ?? ""}`}
            disabled={ro}
            inputMode="decimal"
            placeholder="e.g. 25"
            defaultValue={p.discount_pct ?? ""}
            onBlur={(e) => {
              const v = e.target.value.trim() === "" ? null : num(e.target.value);
              if (v != null && (v <= 0 || v >= 90)) {
                toast.error("Discount must be between 0 and 90%");
                return;
              }
              if (v !== (p.discount_pct == null ? null : Number(p.discount_pct)))
                void save(
                  { discount_pct: v, ...(v == null ? { discount_until: null } : {}) },
                  v == null ? "Discount removed" : `${v}% off — on the catalogue now`,
                );
            }}
          />
        </Field>
        <Field label="Until (optional)" hint="Last day of the offer">
          <TextInput
            key={`u${p.id}${p.discount_until ?? ""}`}
            disabled={ro || p.discount_pct == null}
            type="date"
            defaultValue={p.discount_until ?? ""}
            onBlur={(e) => {
              const v = e.target.value || null;
              if (v !== p.discount_until)
                void save({ discount_until: v }, v ? `Offer ends ${v}` : "Offer has no end date");
            }}
          />
        </Field>
      </div>
      {now != null && pay != null && (
        <p className="text-sm">
          Customer pays <s className="text-muted-foreground">{inr(p.mrp)}</s>{" "}
          <b className="text-[#0A7D3B]">{inr(pay)}</b> incl. GST ({inr(exGst)} before GST)
          {p.discount_until ? ` · until ${p.discount_until}` : ""}
        </p>
      )}
      {belowCost ? (
        <Pill tone="bad" className="w-fit">
          below landed cost
        </Pill>
      ) : belowFloor ? (
        <Pill tone="warn" className="w-fit">
          below floor price {inr(floor)}
        </Pill>
      ) : null}
      {ended && (
        <p className="text-xs text-muted-foreground">
          The {Number(p.discount_pct)}% offer ended on {p.discount_until} — the catalogue shows the
          full price.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        For this size only. To put a whole design (or many) on offer, select them and use the bulk
        action “Set discount”.
      </p>
    </div>
  );
}
