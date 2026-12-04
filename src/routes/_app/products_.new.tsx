import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Camera, ImagePlus, Plus, Save, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { AWARD_CLASSES, inr, num, pct, today, type Product } from "@/lib/domain";
import {
  errMsg,
  priceFor,
  useFamilies,
  useInvalidate,
  usePhotoMap,
  useProductDrafts,
  useProducts,
  useRefData,
  useSources,
  useVendorCodes,
  useVendors,
  variantLabel,
} from "@/lib/data";
import { newDraft, newLine, type Draft } from "@/lib/draft";
import { billCosts, lineGstRate, planDraft, type LinePlan, type PlanCtx } from "@/lib/receive-plan";
import { createZohoItems, zohoSyncStatus } from "@/lib/zoho-sync.functions";
import { normDesc, normaliseSize } from "@/lib/naming";
import { pricePayload } from "@/lib/pricing";
import { GST_RATES, SUPPLY_LABEL, supplyTypeFor } from "@/lib/gst";
import {
  Card,
  CardTitle,
  Code,
  Empty,
  Field,
  Notice,
  PageHead,
  Pill,
  Select,
  TextInput,
} from "@/components/kit";
import { PhotoButtons } from "@/components/photos";
import { CodeHits, FormPhotos, SavedProductDrafts } from "@/components/AddProductParts";
import {
  deleteProductDraft,
  findCodeHits,
  removeUnusedPhotos,
  loadProductDraft,
  saveProductDraft,
  type AddForm,
  type AddRow,
  type FormPhoto,
} from "@/lib/product-drafts";
import { photoUrl, uploadProductPhotos } from "@/lib/photos";
import { nameUnnamedDesigns } from "@/lib/placeholder-names";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/products_/new")({
  head: () => ({ meta: [{ title: "Add product · Sportagon Stockroom" }] }),
  validateSearch: (
    s: Record<string, unknown>,
  ): {
    family?: string | undefined;
    quick?: boolean | undefined;
    photos?: boolean | undefined;
    listing?: boolean | undefined;
    draft?: string | undefined;
  } => ({
    listing: s["listing"] === true || s["listing"] === "1" || s["listing"] === 1 ? true : undefined,
    photos: s["photos"] === true || s["photos"] === "1" || s["photos"] === 1 ? true : undefined,
    family: typeof s["family"] === "string" ? s["family"] : undefined,
    draft: typeof s["draft"] === "string" ? s["draft"] : undefined,
    quick: s["quick"] === true || s["quick"] === "1" || s["quick"] === 1 ? true : undefined,
  }),
  component: AddProductPage,
});

type Row = AddRow;
const uid = () => Math.random().toString(36).slice(2, 10);
const blankRow = (o: Partial<Row> = {}): Row => ({
  id: uid(),
  size: "",
  finish: "",
  qty: "",
  cost: "",
  mrp: "",
  vitem: "",
  ...o,
});
type Created = {
  product_id: string;
  code: string;
  friendly_name: string;
  qty: number;
  line_no: number;
};

function AddProductPage() {
  const { canPublish, canContribute, email } = useAuth();
  const search = Route.useSearch();
  const nav = useNavigate();
  const ref = useRefData();
  const products = useProducts();
  const families = useFamilies();
  const vendors = useVendors();
  const vcodes = useVendorCodes();
  const sources = useSources();
  const photoMap = usePhotoMap();
  const inv = useInvalidate();
  const counters = useQuery({
    queryKey: ["counters"],
    queryFn: async () => {
      const { data } = await supabase.from("code_counters").select("*");
      return Object.fromEntries((data ?? []).map((c) => [c.prefix, c.next_no])) as Record<
        string,
        number
      >;
    },
  });

  // ---- what it is ----
  const [famId, setFamId] = useState(search.family ?? "");
  const [famQ, setFamQ] = useState("");
  const [div, setDiv] = useState("");
  const [type, setType] = useState("");
  const [mat, setMat] = useState("");
  const [sport, setSport] = useState("GEN");
  const [designName, setDesignName] = useState("");
  const [description, setDescription] = useState("");
  const [internal, setInternal] = useState(false);
  // ---- variants ----
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [defCost, setDefCost] = useState("");
  // ---- source & details ----
  /**
   * bill = bought on a vendor bill (GST, what you owe, cost, vendor); stock = no bill;
   * quick = go live now with stock and selling price — vendor, cost and purchase date later.
   */
  const [how, setHow] = useState<"bill" | "stock" | "quick" | "photos" | "listing">(
    search.photos ? "photos" : search.quick ? "quick" : search.listing ? "listing" : "bill",
  );
  /** On the catalogue, not in stock: bought from the vendor when ordered (stock stays 0). */
  const listing = how === "listing";
  const quick = how === "quick";
  /** Photos only: each photo becomes its own product; everything else can come later. */
  const photosMode = how === "photos";
  /** Catalogue shows "Contact for price" (customised items). */
  const [por, setPor] = useState(false);
  const [toZoho, setToZoho] = useState(true);
  const zoho = useQuery({ queryKey: ["zoho-status"], queryFn: () => zohoSyncStatus() });
  const [vendorId, setVendorId] = useState("");
  const [refNo, setRefNo] = useState("");
  const [date, setDate] = useState(today());
  const [gst, setGst] = useState("");
  const [location, setLocation] = useState("");
  const [reorder, setReorder] = useState("");
  const [award, setAward] = useState("");
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Created[] | null>(null);
  // ---- photos & drafts ----
  const [photos, setPhotos] = useState<FormPhoto[]>([]);
  const [draftId, setDraftId] = useState<string | undefined>(undefined);
  const [savedPaths, setSavedPaths] = useState<string[]>([]);
  const [draftBusy, setDraftBusy] = useState("");
  const [photosAdded, setPhotosAdded] = useState(0);
  const drafts = useProductDrafts(canContribute);

  const fams = useMemo(() => families.data ?? [], [families.data]);
  const fam = famId ? fams.find((f) => f.id === famId) : undefined;
  const d = fam?.div ?? div;
  const t = fam?.type ?? type;
  const r = ref.data;
  const typ = r?.types.find((x) => x.div === d && x.code === t);
  const unit = typ?.size_unit ?? "none";
  const existingSizes = fam ? (products.data ?? []).filter((p) => p.family_id === fam.id) : [];

  const ctx: PlanCtx | null = useMemo(
    () =>
      r
        ? {
            ref: r,
            products: products.data ?? [],
            families: fams,
            vendorCodes: vcodes.data ?? [],
            counters: counters.data ?? {},
            sources: sources.data ?? [],
            vendors: vendors.data ?? [],
            allowNoCost: how === "quick" || how === "photos",
            allowNoSize: how === "photos",
          }
        : null,
    [r, products.data, fams, vcodes.data, counters.data, sources.data, vendors.data, how],
  );

  // The form is turned into a "new items" receipt, planned and saved exactly like Receive does —
  // same codes, names, duplicate checks and prices.
  const draft: Draft = useMemo(() => {
    const first = rows[0]?.id;
    return {
      ...newDraft(),
      type: how === "bill" ? "bill" : "opening",
      vendorId,
      billNo: refNo,
      billDate: date,
      lines: rows.map((row, i) =>
        photosMode
          ? newLine({
              id: row.id,
              vitem: row.vitem,
              desc: "",
              billed: row.qty.trim() === "" ? "0" : row.qty,
              received: "",
              cost: "",
              location,
              gst,
              mode: "new",
              cls: {
                div: d,
                type: t,
                mat: "NA",
                sport: "GEN",
                size: "",
                finish: "NA",
                family: "new",
                // Blank = "<Type> <code>"; the product is known by its codes.
                designName: row.name?.trim() ?? "",
                description: "",
                internal: "",
              },
            })
          : newLine({
              id: row.id,
              vitem: row.vitem,
              desc: "",
              billed: listing || row.qty.trim() === "" ? "0" : row.qty,
              received: "",
              cost: quick ? "" : row.cost.trim() || defCost,
              location,
              gst,
              mode: "new",
              cls: {
                div: d,
                type: t,
                mat: fam?.mat ?? mat,
                sport: fam?.sport ?? sport,
                size: unit === "none" ? "" : row.size,
                finish: typ?.is_service ? "NA" : row.finish,
                family: fam ? `f:${fam.id}` : i === 0 || !first ? "new" : `l:${first}`,
                designName: fam ? (fam.design_name ?? designName) : designName,
                description,
                internal: internal ? "1" : "",
              },
            }),
      ),
    };
  }, [
    how,
    quick,
    photosMode,
    rows,
    vendorId,
    refNo,
    date,
    defCost,
    location,
    gst,
    d,
    t,
    mat,
    sport,
    fam,
    designName,
    description,
    internal,
    unit,
    typ,
  ]);
  const plans = useMemo(() => (ctx ? planDraft(draft, ctx) : {}), [draft, ctx]);

  // Vendor's code already used somewhere (a product, a saved draft, another row)?
  const hits = useMemo(
    () =>
      Object.fromEntries(
        rows.map((row, i) => [
          row.id,
          findCodeHits(row.vitem, i, {
            rows,
            products: products.data ?? [],
            vendorCodes: vcodes.data ?? [],
            vendors: vendors.data ?? [],
            drafts: drafts.data ?? [],
            draftId,
            vendorId: vendorId || undefined,
            familyId: famId || undefined,
            sameVariant: (p) =>
              normaliseSize(row.size, unit) === p.size && (!row.finish || row.finish === p.finish),
          }),
        ]),
      ),
    [rows, products.data, vcodes.data, vendors.data, drafts.data, draftId, vendorId, famId, unit],
  );

  // ---- drafts ----
  const formNow = (): Omit<AddForm, "photos"> => ({
    how,
    por,
    famId,
    div,
    type,
    mat,
    sport,
    designName,
    description,
    internal,
    rows,
    defCost,
    vendorId,
    refNo,
    date,
    gst,
    location,
    reorder,
    award,
    custom,
    toZoho,
  });
  function loadForm(f: Partial<AddForm>) {
    setHow(f.how ?? "quick");
    setPor(!!f.por);
    setFamId(f.famId ?? "");
    setFamQ("");
    setDiv(f.div ?? "");
    setType(f.type ?? "");
    setMat(f.mat ?? "");
    setSport(f.sport ?? "GEN");
    setDesignName(f.designName ?? "");
    setDescription(f.description ?? "");
    setInternal(!!f.internal);
    setRows(f.rows?.length ? f.rows : [blankRow()]);
    setDefCost(f.defCost ?? "");
    setVendorId(f.vendorId ?? "");
    setRefNo(f.refNo ?? "");
    setDate(f.date || today());
    setGst(f.gst ?? "");
    setLocation(f.location ?? "");
    setReorder(f.reorder ?? "");
    setAward(f.award ?? "");
    setCustom(!!f.custom);
    setToZoho(f.toZoho ?? true);
    setPhotos(
      (f.photos ?? []).map((p) => ({
        id: crypto.randomUUID(),
        path: p.path,
        url: photoUrl(p.path) ?? "",
        row: p.row,
      })),
    );
  }
  function resetForm() {
    loadForm({ how });
    setDraftId(undefined);
    setSavedPaths([]);
  }
  const fam0 = famId ? fams.find((f) => f.id === famId) : undefined;
  const draftTitle = photosMode
    ? `${rows.length} photo listing${rows.length === 1 ? "" : "s"}` +
      (typ ? ` · ${typ.name}` : "") +
      (rows.some((x) => x.name?.trim())
        ? ` (${rows
            .map((x) => x.name?.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join(", ")})`
        : "")
    : (fam0?.design_name ?? designName.trim()) || "";
  const hasWork =
    !!famId ||
    !!designName.trim() ||
    photos.length > 0 ||
    rows.some((x) => x.size || x.qty || x.mrp || x.cost || x.vitem);

  async function saveDraft(opts: { reset: boolean }) {
    const res = await saveProductDraft({
      id: draftId,
      form: formNow(),
      photos,
      title: draftTitle,
      email,
      previousPaths: savedPaths,
    });
    await inv("product_drafts");
    if (opts.reset) resetForm();
    else {
      setDraftId(res.id);
      setPhotos(res.photos);
      setSavedPaths(res.photos.map((p) => p.path!));
    }
    return res.id;
  }
  async function onSaveDraft() {
    setDraftBusy("save");
    try {
      await saveDraft({ reset: true });
      toast.success("Saved to drafts — open it from Saved drafts any time");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDraftBusy("");
    }
  }
  async function openDraft(id: string) {
    setDraftBusy(id);
    try {
      if (hasWork && draftId !== id) {
        await saveDraft({ reset: false });
        toast.success("What you were on is saved in drafts");
      }
      const f = await loadProductDraft(id);
      loadForm(f);
      setDraftId(id);
      setSavedPaths((f.photos ?? []).map((p) => p.path));
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDraftBusy("");
    }
  }
  async function removeDraft(id: string, label: string) {
    if (!confirm(`Delete the draft ${label} and its photos? This can't be undone.`)) return;
    setDraftBusy(id);
    try {
      await deleteProductDraft(id);
      if (draftId === id) {
        setDraftId(undefined);
        setSavedPaths([]);
        setPhotos((ps) => ps.filter((p) => !p.path));
      }
      toast.success("Draft deleted");
      await inv("product_drafts");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setDraftBusy("");
    }
  }
  // Opened from a link to one draft (?draft=…).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !search.draft || !r) return;
    opened.current = true;
    void openDraft(search.draft);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.draft, r]);

  if (!r || products.isLoading) return <Empty>Loading…</Empty>;
  if (!canPublish)
    return (
      <>
        <PageHead title="Add product" lede="" />
        <Notice>
          Adding products directly needs publish rights.{" "}
          {canContribute ? (
            <>
              Use{" "}
              <Link to="/receive" className="font-semibold text-primary">
                Receive → New items
              </Link>{" "}
              — it goes for approval.
            </>
          ) : null}
        </Notice>
      </>
    );

  const upd = (id: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  // Quick add: no cost yet, so the selling price (MRP) has to be typed instead.
  const errorsOf = (id: string) => {
    const row = rows.find((x) => x.id === id);
    const dup =
      !row?.dupOk && (hits[id] ?? []).some((h) => h.kind === "product" && !h.sibling)
        ? ["possible duplicate (vendor code)"]
        : [];
    const e = [...((plans[id] as LinePlan | undefined)?.errors ?? []), ...dup];
    if (!quick && !photosMode) return e;
    // Quick add & photo listings: no cost yet; a blank price shows "Contact for price".
    return e.filter((x) => x !== "unit cost");
  };
  const allErr = rows.flatMap((x) => errorsOf(x.id));
  const headErr =
    photosMode && !photos.length
      ? "Add photos — each one becomes a product"
      : !d || !t
        ? "Pick the division and type"
        : !fam && !mat && !photosMode
          ? "Pick the material"
          : (how === "bill" || listing) && !vendorId
            ? listing
              ? "Pick the vendor you order it from"
              : "Pick the vendor (or choose 'Already in stock — no bill')"
            : how === "bill" && !refNo.trim()
              ? "Enter the bill / invoice number"
              : "";
  const vend = (vendors.data ?? []).find((v) => v.id === vendorId);
  const supply = vend && r ? supplyTypeFor(vend, r.settings.company_state) : null;
  const effGst = num(gst) ?? (typ?.gst != null ? Number(typ.gst) : null);
  const units = rows.reduce((a, x) => a + (num(x.qty) ?? 0), 0);
  const value = rows.reduce(
    (a, x) => a + (num(x.qty) ?? 0) * (num(x.cost.trim() || defCost) ?? 0),
    0,
  );

  function addAllSizes() {
    const finish = rows[0]?.finish ?? "";
    const have = new Set(rows.map((x) => x.size.toUpperCase()));
    const add = (r?.sizes ?? [])
      .filter((s) => !have.has(s.code))
      .map((s) => blankRow({ size: s.code, finish }));
    setRows((rs) => [...rs.filter((x) => x.size || x.qty || x.cost), ...add]);
  }
  function addMedalColours() {
    const want = ["GD", "SV", "BZ"].filter((c) => r?.finishes.some((f) => f.code === c));
    const sizes = [...new Set(rows.map((x) => x.size).filter(Boolean))];
    if (!sizes.length) {
      toast.error("Enter a size first");
      return;
    }
    const have = new Set(rows.map((x) => `${x.size}|${x.finish}`));
    const add = sizes.flatMap((s) =>
      want.filter((c) => !have.has(`${s}|${c}`)).map((c) => blankRow({ size: s, finish: c })),
    );
    setRows((rs) => [...rs.filter((x) => x.finish), ...add]);
  }

  async function save() {
    if (!ctx) return;
    setBusy(true);
    try {
      const p2 = planDraft(draft, ctx);
      for (const l of draft.lines) {
        const pv = p2[l.id]?.preview;
        if (pv?.renameFamily && pv.familyId && l.cls.designName.trim()) {
          const { error } = await supabase.rpc("rename_family", {
            p_family: pv.familyId,
            p_name: l.cls.designName.trim(),
          });
          if (error) throw new Error(error.message);
          break;
        }
      }
      const lines = draft.lines.map((l, i) => {
        const P = p2[l.id]!;
        const pv = P.preview!;
        return {
          line_no: i + 1,
          received_qty: P.received ?? 0,
          billed_qty: num(l.billed),
          unit_cost: num(l.cost),
          extra_cost: null,
          gst_rate: how === "bill" ? lineGstRate(l, P, ctx) : null,
          vendor_item_code: l.vitem.trim() || null,
          description: description.trim() || pv.friendly,
          norm_desc: l.vitem.trim() ? normDesc(pv.friendly) : null,
          location: location.trim() || null,
          new: {
            div: l.cls.div,
            type: l.cls.type,
            mat: l.cls.mat,
            sport: l.cls.sport,
            size: pv.size,
            finish: l.cls.finish,
            design_mode: pv.familyMode,
            family_id: pv.familyMode === "existing" ? pv.familyId : null,
            same_as_line: pv.familyMode === "same" && pv.sameAs != null ? String(pv.sameAs) : null,
            design_name: pv.designName,
            internal: pv.familyMode === "new" && internal,
            friendly_name: pv.friendly,
            description: description.trim() || null,
          },
          prices: pricePayload(pv.price),
        };
      });
      const c2 = how === "bill" ? billCosts(draft, p2, ctx, supply) : null;
      const { data, error } = await supabase.rpc("receive_stock", {
        payload: {
          receipt_type: how === "bill" ? "bill" : "opening",
          vendor_id: vendorId || null,
          bill_no: refNo.trim() || null,
          bill_date: date,
          notes: listing
            ? "Listed on the catalogue — not in stock"
            : photosMode
              ? "Photo listing — details pending"
              : quick
                ? "Quick add — purchase details pending"
                : "Added from Products",
          ...(c2
            ? {
                bill_total: c2.goods,
                charges: [],
                goods_value: c2.goods,
                charges_total: 0,
                gst_total: c2.gst,
                gst_type: c2.gstType,
                gst_breakup: c2.breakup,
                total_cost: c2.total,
              }
            : {}),
          lines,
        },
      });
      if (error) throw new Error(error.message);
      const res = data as { created: Created[] };
      // Details the receipt doesn't carry: low-stock level, award class, customisable, MRP held.
      const fresh = await supabase
        .from("products")
        .select("*")
        .in(
          "id",
          res.created.map((c) => c.product_id),
        );
      for (const c of res.created) {
        const row = rows[c.line_no - 1];
        const p = fresh.data?.find((x) => x.id === c.product_id);
        if (!row || !p) continue;
        const mrp = num(row.mrp);
        const patch: Partial<Product> = {
          ...(reorder.trim() !== "" ? { reorder_point: num(reorder) } : {}),
          ...(award ? { award_class: award } : {}),
          ...(custom ? { customisable: true } : {}),
          ...(por ? { price_on_request: true } : {}),
          ...(listing ? { listed_only: true } : {}),
          ...(gst !== "" ? { gst_manual: true } : {}),
          // No vendor yet: keep the vendor's code on the product so it can be found and matched later.
          ...(!vendorId && row.vitem.trim()
            ? { alias_codes: [...new Set([...(p.alias_codes ?? []), row.vitem.trim()])] }
            : {}),
        };
        if (mrp != null && mrp > 0) {
          const pr = priceFor({ ...p, price_mode: "mrp", price_value: mrp }, r!);
          const pl = pr ? pricePayload(pr) : null;
          Object.assign(patch, {
            price_mode: "mrp",
            price_value: mrp,
            ...(pl
              ? {
                  landed: pl.landed,
                  selling: pl.selling,
                  mrp: pl.mrp,
                  floor_price: pl.floor,
                  bulk_price: pl.bulk,
                  gst: pl.gst,
                  price_rule: pl.rule,
                }
              : {}),
          });
        }
        if (Object.keys(patch).length) await supabase.from("products").update(patch).eq("id", p.id);
      }
      // No design name typed: "<Type> <design code>" with the code it actually got.
      await nameUnnamedDesigns(
        res.created,
        draft.lines.map((x) => x.id),
        p2,
      );
      // Photos picked on the form: each goes on the size it shows ("All sizes" → the first size;
      // the other sizes of the design share it).
      let added = 0;
      try {
        const first = rows[0]!.id;
        for (const c of res.created) {
          const row = rows[c.line_no - 1];
          if (!row) continue;
          const mine = photos.filter(
            (ph) => (ph.row && rows.some((x) => x.id === ph.row) ? ph.row : first) === row.id,
          );
          let n = 0;
          for (const ph of mine.filter((x) => x.path)) {
            const ins = await supabase.from("product_photos").insert({
              product_id: c.product_id,
              url: ph.path!,
              path: ph.path!,
              is_main: n === 0,
              sort: n,
            });
            if (ins.error) throw new Error(ins.error.message);
            n++;
          }
          const files = mine.filter((x) => !x.path && x.file).map((x) => x.file!);
          if (files.length) n += await uploadProductPhotos(c.product_id, files, n);
          added += n;
        }
      } catch (e) {
        toast.warning(
          `Product added, but a photo didn't upload: ${errMsg(e)} — add it on the next screen`,
        );
      }
      // Went live from a draft: the draft is done (its photos now belong to the products).
      if (draftId) {
        await deleteProductDraft(draftId, true).catch(() => undefined);
        await removeUnusedPhotos(
          savedPaths.filter((p) => !photos.some((ph) => ph.path === p)),
        ).catch(() => undefined);
      }
      setPhotosAdded(added);
      setDraftId(undefined);
      setSavedPaths([]);
      setPhotos([]);
      await inv(
        "products",
        "families",
        "vendor_codes",
        "receipts",
        "counters",
        "photos",
        "product_drafts",
      );
      toast.success(
        `${res.created.length} product${res.created.length === 1 ? "" : "s"} added` +
          (how === "bill"
            ? ` — bill ${refNo.trim()} recorded`
            : quick || photosMode
              ? " — live on the catalogue, details pending"
              : ""),
      );
      if (toZoho && !quick && !photosMode && zoho.data?.configured) {
        try {
          const z = await createZohoItems({
            data: { productIds: res.created.map((c) => c.product_id) },
          });
          if (z.failed.length) toast.warning(`Zoho: ${z.failed.join("; ")}`, { duration: 12000 });
          else toast.success(`${z.done} item${z.done === 1 ? "" : "s"} created in Zoho Books`);
        } catch (e) {
          toast.warning(`Not created in Zoho: ${errMsg(e)}`, { duration: 12000 });
        }
      }
      setDone(res.created);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const firstFam = (products.data ?? []).find((p) => p.id === done[0]?.product_id)?.family_id;
    return (
      <>
        <PageHead
          title={
            listing
              ? `${done.length === 1 ? "Product" : `${done.length} products`} listed on the catalogue`
              : photosMode
                ? `${done.length} product${done.length === 1 ? " is" : "s are"} live`
                : quick
                  ? "Product is live"
                  : "Product added"
          }
          lede={
            (photosAdded && photosMode
              ? `${photosAdded} photo${photosAdded === 1 ? "" : "s"} attached. `
              : photosAdded
                ? `${photosAdded} photo${photosAdded === 1 ? "" : "s"} added — every size of the design shows ${photosAdded === 1 ? "it" : "them"}. `
                : quick
                  ? "Add a photo now — one photo covers every size of the design. "
                  : "Add photos now so staff and customers can recognise it. ") +
            (quick || photosMode
              ? "On the catalogue straight away (no price yet shows “Contact for price”). Fill in the rest later from Products → Status: Details pending."
              : "")
          }
        />
        <Card className="border-success">
          <CardTitle>
            {done.length} new code{done.length === 1 ? "" : "s"}
          </CardTitle>
          <ul className="grid gap-2">
            {done.map((c) => {
              const p = (products.data ?? []).find((x) => x.id === c.product_id);
              return (
                <li
                  key={c.product_id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border p-2.5"
                >
                  <Code>{c.code}</Code>
                  <span className="wrap-any min-w-0 flex-1 text-sm">{c.friendly_name}</span>
                  <span className="text-xs text-muted-foreground">
                    {c.qty} in stock{p?.mrp != null ? ` · ${inr(p.mrp)}` : ""}
                  </span>
                  <PhotoButtons
                    productId={c.product_id}
                    count={photoMap.get(c.product_id)?.length ?? 0}
                    compact
                  />
                  <Link
                    to="/products"
                    search={{ sel: c.product_id }}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    Open
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              className="rounded-full"
              onClick={() => {
                setDone(null);
                resetForm();
              }}
            >
              <Plus className="size-4" /> Add another product
            </Button>
            {firstFam && (
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => {
                  setDone(null);
                  setRows([blankRow()]);
                  setFamId(firstFam);
                }}
              >
                Add more sizes / colours to this design
              </Button>
            )}
            <Button
              variant="ghost"
              className="rounded-full"
              onClick={() => nav({ to: "/products" })}
            >
              Back to products
            </Button>
          </div>
        </Card>
      </>
    );
  }

  /** Photos only: every new photo starts its own product (row). */
  function addListingPhotos(files: FileList | null) {
    const fs = [...(files ?? [])].filter((f) => f.type.startsWith("image/")).slice(0, 40);
    if (!fs.length) return;
    const made = fs.map((f) => ({ row: blankRow({ finish: "NA" }), file: f }));
    setRows((rs) => {
      // The blank starter row (no photo yet) gives way to the photo rows.
      const keep = rs.filter((x) => photos.some((ph) => ph.row === x.id));
      return [...keep, ...made.map((m) => m.row)];
    });
    setPhotos((ps) => [
      ...ps,
      ...made.map((m) => ({
        id: crypto.randomUUID(),
        url: URL.createObjectURL(m.file),
        file: m.file,
        row: m.row.id,
      })),
    ]);
  }

  const famOptions = fams
    .filter((f) => f.code)
    .sort((a, b) => (a.code ?? "").localeCompare(b.code ?? ""));
  return (
    <>
      <PageHead
        title="Add product"
        lede="Create a product directly — quick add to go live now, or with its bill and cost. Codes and names are worked out the same way as on Receive."
        right={
          <Link
            to="/products"
            className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-primary hover:underline"
          >
            <ArrowLeft className="size-4" /> Products
          </Link>
        }
      />

      <SavedProductDrafts
        drafts={drafts.data ?? []}
        openId={draftId}
        busy={draftBusy}
        onOpen={openDraft}
        onDelete={removeDraft}
      />

      <Card>
        <CardTitle>How are you adding it?</CardTitle>
        <div
          className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5"
          role="group"
          aria-label="How it came in"
        >
          {(
            [
              [
                "photos",
                "Photos only — list now",
                "Just photos: each becomes a product on the catalogue. Name, size, price and the rest later.",
              ],
              [
                "quick",
                "Quick add — go live now",
                "Design, sizes, stock and price (optional). Vendor, cost and purchase date later.",
              ],
              [
                "bill",
                "Bought on a vendor bill",
                "GST input, what you owe, the vendor's price — exports to Zoho like any bill.",
              ],
              [
                "stock",
                "Already in stock — no bill",
                "Opening count or samples, with a known cost. Vendor optional.",
              ],
              [
                "listing",
                "On the catalogue, not in stock",
                "Vendor, their code, cost, price, sizes, photos — stock 0. Their bill later brings it into stock.",
              ],
            ] as const
          ).map(([k, label, hint]) => (
            <button
              key={k}
              type="button"
              aria-pressed={how === k}
              onClick={() => setHow(k)}
              className={cn(
                "grid gap-0.5 rounded-xl border p-3 text-left text-sm hover:bg-muted/60",
                how === k && "border-primary bg-primary/5 ring-1 ring-primary",
              )}
            >
              <b className={cn(how === k && "text-primary")}>{label}</b>
              <span className="text-xs text-muted-foreground">{hint}</span>
            </button>
          ))}
        </div>
      </Card>

      {photosMode ? (
        <>
          <Card>
            <CardTitle>What are they?</CardTitle>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Division">
                <Select
                  value={div}
                  onChange={(e) => {
                    setDiv(e.target.value);
                    setType("");
                  }}
                >
                  <option value="">—</option>
                  {r.divisions.map((x) => (
                    <option key={x.code} value={x.code}>
                      {x.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Type"
                hint="Same for every photo in this batch — change it later per product"
              >
                <Select value={type} onChange={(e) => setType(e.target.value)} disabled={!div}>
                  <option value="">—</option>
                  {r.types
                    .filter((x) => x.div === div && !x.is_service)
                    .map((x) => (
                      <option key={x.code} value={x.code}>
                        {x.name}
                      </option>
                    ))}
                </Select>
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input type="checkbox" checked={por} onChange={(e) => setPor(e.target.checked)} />
                Customised — <b>contact for price</b>
              </label>
            </div>
            <p className="text-sm text-muted-foreground">
              Everything below the photo is optional. Blank name shows as “{typ?.name ?? "Type"} +
              code”, blank price shows “Contact for price”. Size, colour, material, vendor and cost
              are added later; each product is tagged <b>details pending</b> until then.
            </p>
          </Card>

          <Card>
            <CardTitle right={rows.length && photos.length ? <Pill>{rows.length}</Pill> : null}>
              Photos — one product each
            </CardTitle>
            {photos.length > 0 && (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {rows.map((row) => {
                  const mine = photos.filter((ph) => ph.row === row.id);
                  const pv = (plans[row.id] as LinePlan | undefined)?.preview;
                  const errs = errorsOf(row.id);
                  return (
                    <li
                      key={row.id}
                      className="grid content-start gap-2 rounded-xl border bg-card p-2.5"
                    >
                      <div className="relative">
                        {mine[0] ? (
                          <img
                            src={mine[0].url}
                            alt=""
                            className="aspect-square w-full rounded-lg object-cover"
                          />
                        ) : (
                          <div className="grid aspect-square place-items-center rounded-lg bg-muted text-xs text-muted-foreground">
                            no photo
                          </div>
                        )}
                        {mine.length > 1 && (
                          <span className="absolute left-2 top-2 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-bold">
                            {mine.length} photos
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label="Remove this product"
                          className="absolute right-2 top-2 grid size-7 place-items-center rounded-full bg-background/90 shadow"
                          onClick={() => {
                            setRows((rs) => {
                              const left = rs.filter((x) => x.id !== row.id);
                              return left.length ? left : [blankRow()];
                            });
                            setPhotos((ps) => ps.filter((x) => x.row !== row.id));
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {pv && <Code>{pv.code.split("-").slice(0, 2).join("-")}</Code>}
                        <span>{row.name?.trim() || `${typ?.name ?? ""} — name later`}</span>
                        <label className="ml-auto cursor-pointer font-semibold text-primary hover:underline">
                          + photo
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            hidden
                            onChange={(e) => {
                              const fs = [...(e.target.files ?? [])].filter((f) =>
                                f.type.startsWith("image/"),
                              );
                              setPhotos((ps) => [
                                ...ps,
                                ...fs.map((f) => ({
                                  id: crypto.randomUUID(),
                                  url: URL.createObjectURL(f),
                                  file: f,
                                  row: row.id,
                                })),
                              ]);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      </div>
                      <Field label="Name (optional)">
                        <TextInput
                          value={row.name ?? ""}
                          placeholder="e.g. Titan Crown"
                          onChange={(e) => upd(row.id, { name: e.target.value })}
                        />
                      </Field>
                      <div className="grid grid-cols-2 gap-2">
                        <Field label="Price ₹ (optional)">
                          <TextInput
                            inputMode="decimal"
                            placeholder={por ? "contact for price" : "MRP incl. GST"}
                            value={row.mrp}
                            onChange={(e) => upd(row.id, { mrp: e.target.value })}
                          />
                        </Field>
                        <Field label="Stock">
                          <TextInput
                            inputMode="numeric"
                            placeholder="0"
                            value={row.qty}
                            onChange={(e) =>
                              upd(row.id, { qty: e.target.value.replace(/[^\d]/g, "") })
                            }
                          />
                        </Field>
                      </div>
                      <Field label="Vendor's code (optional)">
                        <TextInput
                          value={row.vitem}
                          onChange={(e) => upd(row.id, { vitem: e.target.value, dupOk: false })}
                        />
                      </Field>
                      <CodeHits
                        hits={hits[row.id] ?? []}
                        code={row.vitem}
                        ref_={r}
                        dupOk={!!row.dupOk}
                        setDupOk={(v) => upd(row.id, { dupOk: v })}
                      />
                      {errs
                        .filter((e) => !e.startsWith("possible duplicate"))
                        .map((e) => (
                          <Pill key={e} tone="warn">
                            {e}
                          </Pill>
                        ))}
                    </li>
                  );
                })}
              </ul>
            )}
            <span className="inline-flex flex-wrap items-center gap-2">
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-accent bg-accent px-4 text-[11.5px] font-bold uppercase tracking-wide text-accent-foreground">
                <ImagePlus className="size-4" />{" "}
                {photos.length ? "Add more photos" : "Choose photos"}
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    addListingPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-[11.5px] font-bold uppercase tracking-wide hover:border-primary">
                <Camera className="size-4" /> Take photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                    addListingPhotos(e.target.files);
                    e.target.value = "";
                  }}
                />
              </label>
              <span className="text-xs text-muted-foreground">
                Pick many at once — one product per photo. Use “+ photo” on a card for more angles.
              </span>
            </span>
          </Card>
        </>
      ) : (
        <>
          <FormPhotos
            photos={photos}
            setPhotos={setPhotos}
            rows={rows}
            rowLabel={(row, i) =>
              [
                row.size && unit !== "none" ? `${row.size}${unit === "size" ? "" : unit}` : "",
                r.finishes.find((x) => x.code === row.finish)?.name ?? "",
              ]
                .filter(Boolean)
                .join(" · ") || `Row ${i + 1}`
            }
          />

          <Card>
            <CardTitle>1 · What is it?</CardTitle>
            <div
              className="inline-flex w-fit gap-1 rounded-full border bg-muted p-1"
              role="group"
              aria-label="Design"
            >
              {[
                { k: "new", label: "New design" },
                { k: "existing", label: "New size / colour of an existing design" },
              ].map((o) => {
                const on = (o.k === "existing") === (!!famId || famQ !== "");
                return (
                  <button
                    key={o.k}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      if (o.k === "new") {
                        setFamId("");
                        setFamQ("");
                      } else setFamQ(" ");
                    }}
                    className={cn(
                      "rounded-full px-4 py-2 text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground",
                      on && "bg-card text-primary shadow-sm",
                    )}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>

            {famId || famQ ? (
              <div className="grid gap-3">
                <Field label="Existing design — type its code or name">
                  <TextInput
                    list="add-fams"
                    value={fam ? `${fam.code} · ${fam.design_name ?? ""}` : famQ.trim()}
                    placeholder="e.g. TC-1005 or Symbol"
                    onChange={(e) => {
                      const code = (e.target.value.split(" ")[0] ?? "").trim().toUpperCase();
                      const f = famOptions.find((x) => x.code === code);
                      setFamId(f?.id ?? "");
                      setFamQ(f ? "" : e.target.value || " ");
                    }}
                  />
                  <datalist id="add-fams">
                    {famOptions.map((f) => (
                      <option key={f.id} value={`${f.code} · ${f.design_name ?? ""}`} />
                    ))}
                  </datalist>
                </Field>
                {fam && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted p-3 text-sm">
                    <Code>{fam.code}</Code>
                    <b>{fam.design_name}</b>
                    <span className="text-xs text-muted-foreground">
                      {r.divisions.find((x) => x.code === fam.div)?.name} · {typ?.name} ·{" "}
                      {r.materials.find((m) => m.code === fam.mat)?.name}
                      {fam.internal ? " · internal stock" : ""}
                    </span>
                    <span className="w-full text-xs text-muted-foreground">
                      Already has:{" "}
                      {existingSizes.map((p) => variantLabel(p, r, true) || p.code).join(", ") ||
                        "—"}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Division">
                    <Select
                      value={div}
                      onChange={(e) => {
                        setDiv(e.target.value);
                        setType("");
                      }}
                    >
                      <option value="">—</option>
                      {r.divisions.map((x) => (
                        <option key={x.code} value={x.code}>
                          {x.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Type">
                    <Select
                      value={type}
                      onChange={(e) => {
                        setType(e.target.value);
                        setRows((rs) => rs.map((x) => ({ ...x, size: "" })));
                      }}
                    >
                      <option value="">—</option>
                      {r.types
                        .filter((x) => !div || x.div === div)
                        .map((x) => (
                          <option key={x.id} value={x.code}>
                            {x.name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  <Field label="Material">
                    <Select value={mat} onChange={(e) => setMat(e.target.value)}>
                      <option value="">—</option>
                      {r.materials.map((x) => (
                        <option key={x.code} value={x.code}>
                          {x.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Sport">
                    <Select value={sport} onChange={(e) => setSport(e.target.value)}>
                      {r.sports.map((x) => (
                        <option key={x.code} value={x.code}>
                          {x.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_2fr]">
                  <Field
                    label="Design name (optional)"
                    hint={`Blank = “${typ?.name ?? "Type"} + code”; it's found by the vendor's code and our code`}
                  >
                    <TextInput
                      value={designName}
                      placeholder="e.g. Aurora, Titan Cup"
                      onChange={(e) => setDesignName(e.target.value)}
                    />
                  </Field>
                  <Field label="Customer description (optional)" hint="Shown on the catalogue">
                    <TextInput
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </Field>
                </div>
                <label className="flex w-fit items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={internal}
                    onChange={(e) => setInternal(e.target.checked)}
                  />
                  Internal stock only — never on the public catalogue (staff kit, marketing caps…)
                </label>
              </>
            )}
          </Card>

          <Card>
            <CardTitle>2 · Sizes, colours, stock and {quick ? "price" : "cost"}</CardTitle>
            {!d || !t ? (
              <p className="text-sm text-muted-foreground">Pick the design first.</p>
            ) : (
              <>
                <div
                  className={cn("grid gap-3 sm:items-end", !quick && "sm:grid-cols-[180px_1fr]")}
                >
                  {!quick && (
                    <Field label="Unit cost ₹ (all rows)" hint="Each row can override it">
                      <TextInput
                        inputMode="decimal"
                        value={defCost}
                        onChange={(e) => setDefCost(e.target.value)}
                      />
                    </Field>
                  )}
                  <p className="text-sm text-muted-foreground">
                    One row per size / colour.{" "}
                    {quick
                      ? "Type the selling price as it goes on the tag (incl. GST) — it stays fixed when the cost is added later. Leave it blank to show “Contact for price” for now."
                      : "Stock can be 0 to list a product before it arrives."}
                    {unit !== "none" && unit !== "size" ? ` Sizes in ${unit}.` : ""}
                  </p>
                </div>
                <div className="grid gap-2">
                  {rows.map((row, i) => {
                    const P = plans[row.id] as LinePlan | undefined;
                    const pv = P?.preview;
                    const errs = errorsOf(row.id);
                    return (
                      <div
                        key={row.id}
                        className={cn(
                          "grid gap-2 rounded-xl border border-l-4 p-2.5",
                          errs.length ? "border-l-warning" : "border-l-success",
                        )}
                      >
                        <div
                          className={cn(
                            "grid grid-cols-2 gap-2 sm:items-end",
                            quick
                              ? "sm:grid-cols-[110px_130px_80px_150px_1fr_36px]"
                              : "sm:grid-cols-[110px_130px_80px_100px_110px_1fr_36px]",
                          )}
                        >
                          {unit === "none" ? (
                            <span className="hidden sm:block" />
                          ) : (
                            <Field label={unit === "size" ? "Size" : `Size (${unit})`}>
                              {unit === "size" ? (
                                <Select
                                  value={row.size}
                                  onChange={(e) => upd(row.id, { size: e.target.value })}
                                >
                                  <option value="">—</option>
                                  {r.sizes.map((s) => (
                                    <option key={s.code} value={s.code}>
                                      {s.name}
                                    </option>
                                  ))}
                                </Select>
                              ) : (
                                <TextInput
                                  inputMode="decimal"
                                  value={row.size}
                                  onChange={(e) => upd(row.id, { size: e.target.value })}
                                />
                              )}
                            </Field>
                          )}
                          {typ?.is_service ? (
                            <span className="hidden sm:block" />
                          ) : (
                            <Field label="Finish / colour">
                              <Select
                                value={row.finish}
                                onChange={(e) => upd(row.id, { finish: e.target.value })}
                              >
                                <option value="">—</option>
                                {r.finishes.map((f) => (
                                  <option key={f.code} value={f.code}>
                                    {f.name}
                                  </option>
                                ))}
                              </Select>
                            </Field>
                          )}
                          {listing ? (
                            <Field label="Stock">
                              <TextInput value="0" title="Not stocked — stock stays 0" disabled />
                            </Field>
                          ) : (
                            <Field label="Stock">
                              <TextInput
                                inputMode="numeric"
                                placeholder="0"
                                value={row.qty}
                                onChange={(e) =>
                                  upd(row.id, { qty: e.target.value.replace(/[^\d]/g, "") })
                                }
                              />
                            </Field>
                          )}
                          {!quick && (
                            <Field label="Cost ₹">
                              <TextInput
                                inputMode="decimal"
                                placeholder={defCost || ""}
                                value={row.cost}
                                onChange={(e) => upd(row.id, { cost: e.target.value })}
                              />
                            </Field>
                          )}
                          <Field label={quick ? "Selling price ₹ (optional)" : "MRP ₹ (optional)"}>
                            <TextInput
                              inputMode="decimal"
                              placeholder={
                                quick
                                  ? por
                                    ? "contact for price"
                                    : "MRP incl. GST"
                                  : pv?.price.mrp != null
                                    ? String(pv.price.mrp)
                                    : "auto"
                              }
                              value={row.mrp}
                              onChange={(e) => upd(row.id, { mrp: e.target.value })}
                            />
                          </Field>
                          <Field
                            label={
                              listing
                                ? "Vendor's code (matches their bill later)"
                                : quick
                                  ? "Vendor's code"
                                  : "Vendor's code (optional)"
                            }
                          >
                            <TextInput
                              value={row.vitem}
                              onChange={(e) => upd(row.id, { vitem: e.target.value, dupOk: false })}
                            />
                          </Field>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="rounded-full"
                            aria-label={`Remove row ${i + 1}`}
                            disabled={rows.length === 1}
                            onClick={() => setRows((rs) => rs.filter((x) => x.id !== row.id))}
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                          {pv ? (
                            <>
                              <Code>{pv.code}</Code>
                              <span className="wrap-any">{pv.friendly}</span>
                              {(!quick || num(row.mrp) != null) && (
                                <Pill tone="ok">
                                  MRP {inr(num(row.mrp) ?? pv.price.mrp)}
                                  {num(row.mrp) != null ? " (held)" : ""}
                                </Pill>
                              )}
                              {quick && <Pill tone="warn">vendor &amp; cost pending</Pill>}
                              {quick && num(row.mrp) == null && (
                                <Pill tone={por ? "info" : "warn"}>
                                  {por
                                    ? "contact for price"
                                    : "no price yet · shows Contact for price"}
                                </Pill>
                              )}
                              {num(row.mrp) == null && !quick && (
                                <span>
                                  landed {inr(pv.price.landed)} · {pv.price.rule} ·{" "}
                                  {pct(pv.price.margin)} margin · GST {pv.price.gst}%
                                </span>
                              )}
                            </>
                          ) : null}
                          {(!pv || quick) &&
                            errs.map((e) => (
                              <Pill key={e} tone="warn">
                                {e}
                              </Pill>
                            ))}
                        </div>
                        <CodeHits
                          hits={hits[row.id] ?? []}
                          code={row.vitem}
                          ref_={r}
                          dupOk={!!row.dupOk}
                          setDupOk={(v) => upd(row.id, { dupOk: v })}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() =>
                      setRows((rs) => [
                        ...rs,
                        blankRow({ finish: rs[rs.length - 1]?.finish ?? "" }),
                      ])
                    }
                  >
                    <Plus className="size-4" /> Another size / colour
                  </Button>
                  {unit === "size" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="rounded-full"
                      onClick={addAllSizes}
                    >
                      Add every size ({r.sizes.map((s) => s.code).join(", ")})
                    </Button>
                  )}
                  {typ?.colour_variants && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="rounded-full"
                      onClick={addMedalColours}
                    >
                      Gold, Silver &amp; Bronze for each size
                    </Button>
                  )}
                </div>
              </>
            )}
          </Card>

          <Card>
            <CardTitle>
              3 · {quick ? "GST & details" : "Where it came from, GST & details"}
            </CardTitle>
            <div className="grid gap-3 sm:grid-cols-4">
              {!quick && (
                <>
                  <Field
                    label={
                      how === "bill"
                        ? "Vendor"
                        : listing
                          ? "Vendor you order it from"
                          : "Vendor (optional)"
                    }
                    hint={
                      how === "bill" && supply
                        ? SUPPLY_LABEL[supply]
                        : how === "bill"
                          ? "Their state decides IGST or CGST + SGST"
                          : "Becomes its preferred vendor"
                    }
                  >
                    <Select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                      <option value="">
                        {how === "bill" || listing ? "Select vendor…" : "No vendor"}
                      </option>
                      {(vendors.data ?? [])
                        .filter((v) => v.status !== "Archived")
                        .map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.display_name}
                          </option>
                        ))}
                    </Select>
                  </Field>
                  {!listing && (
                    <>
                      <Field
                        label={how === "bill" ? "Bill / invoice no." : "Reference (optional)"}
                        hint={
                          how === "bill" ? "As printed on the bill" : "Count sheet, challan no.…"
                        }
                      >
                        <TextInput value={refNo} onChange={(e) => setRefNo(e.target.value)} />
                      </Field>
                      <Field label={how === "bill" ? "Bill date" : "Date"}>
                        <TextInput
                          type="date"
                          value={date}
                          onChange={(e) => setDate(e.target.value)}
                        />
                      </Field>
                    </>
                  )}
                </>
              )}
              <Field
                label="GST %"
                hint={`${how === "bill" ? "On the bill and when selling" : "Selling GST"} · HSN ${typ?.hsn || "—"}${gst === "" && typ?.gst != null ? ` · type's usual ${typ.gst}%` : ""}`}
              >
                <Select value={gst} onChange={(e) => setGst(e.target.value)}>
                  <option value="">
                    {typ?.gst != null
                      ? `${typ.gst}% (usual for ${typ.name})`
                      : "Usual for the type"}
                  </option>
                  {GST_RATES.map((g) => (
                    <option key={g} value={String(g)}>
                      {g}%
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Shelf location">
                <TextInput
                  value={location}
                  placeholder="e.g. Rack B2"
                  onChange={(e) => setLocation(e.target.value)}
                />
              </Field>
              <Field
                label="Low-stock alert at"
                hint={
                  reorder === ""
                    ? r.settings.reorder?.[`${d}:${t}`]?.low
                      ? `Category level (${r.settings.reorder[`${d}:${t}`]!.low})`
                      : "Category level"
                    : reorder === "0"
                      ? "Never reminds"
                      : "This product's own level"
                }
              >
                <TextInput
                  inputMode="numeric"
                  value={reorder}
                  placeholder="blank = category"
                  onChange={(e) => setReorder(e.target.value.replace(/[^\d]/g, ""))}
                />
              </Field>
              <Field label="Award class (optional)">
                <Select value={award} onChange={(e) => setAward(e.target.value)}>
                  <option value="">—</option>
                  {AWARD_CLASSES.map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Customisable">
                <Select
                  value={custom ? "Y" : "N"}
                  onChange={(e) => setCustom(e.target.value === "Y")}
                >
                  <option value="N">No</option>
                  <option value="Y">Yes — engraving / printing</option>
                </Select>
              </Field>
            </div>
            {how === "bill" && value > 0 && (
              <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-xl bg-muted p-3 text-xs text-muted-foreground">
                <span>
                  <b className="block text-base tabular-nums text-foreground">{inr(value)}</b>goods
                  before GST
                </span>
                <span>
                  <b className="block text-base tabular-nums text-foreground">
                    {inr(Math.round(value * (effGst ?? 0)) / 100)}
                  </b>
                  GST {effGst ?? "—"}%
                  {supply ? ` · ${supply === "igst" ? "IGST" : "CGST + SGST"}` : ""}
                </span>
                <span>
                  <b className="block text-base tabular-nums text-foreground">
                    {inr(Math.round(value * (100 + (effGst ?? 0))) / 100)}
                  </b>
                  bill total
                </span>
              </div>
            )}
            <label className="flex w-fit items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={por}
                onChange={(e) => setPor(e.target.checked)}
              />
              <span>
                Customised — catalogue shows <b>Contact for price</b> instead of a price (any price
                above still guides sales).
              </span>
            </label>
            {quick ? (
              <p className="text-sm text-muted-foreground">
                Tagged <b>details pending</b> until someone adds the vendor, cost and purchase date
                on the product page.
                {zoho.data?.configured
                  ? " It's created in Zoho Books then, with the real cost."
                  : ""}
              </p>
            ) : (
              <label
                className={cn(
                  "flex w-fit items-center gap-2 text-sm",
                  !zoho.data?.configured && "opacity-60",
                )}
              >
                <input
                  type="checkbox"
                  checked={toZoho && !!zoho.data?.configured}
                  disabled={!zoho.data?.configured}
                  onChange={(e) => setToZoho(e.target.checked)}
                />
                Create the items in Zoho Books now (SKU, selling &amp; purchase rate, HSN, GST)
                {!zoho.data?.configured && (
                  <span className="text-xs text-muted-foreground">
                    — connect Zoho on the Sales page
                  </span>
                )}
              </label>
            )}
            <p className="text-xs text-muted-foreground">
              Several different products on one bill, or shipping charges? Use{" "}
              <Link to="/receive" className="font-semibold text-primary">
                Receive
              </Link>{" "}
              — it handles many items, charges and bill photos.
            </p>
          </Card>
        </>
      )}

      <div className="panel sticky bottom-20 z-10 flex flex-wrap items-center justify-between gap-3 p-3 lg:bottom-3">
        <span className="text-xs text-muted-foreground">
          <b className="block text-base tabular-nums text-foreground">
            {rows.length} product{rows.length === 1 ? "" : "s"} · {units} in stock
            {listing
              ? " · listed, not stocked"
              : quick || photosMode
                ? " · goes live now"
                : ` · ${inr(value)} at cost`}
          </b>
          {headErr ||
            (allErr.length
              ? `${allErr.length} thing${allErr.length === 1 ? "" : "s"} to fix above`
              : "Ready to add")}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {draftId && <Pill tone="info">editing a saved draft</Pill>}
          <Button
            variant="outline"
            className="rounded-full"
            disabled={busy || !!draftBusy || !hasWork}
            onClick={onSaveDraft}
          >
            <Save className="size-4" /> {draftBusy === "save" ? "Saving…" : "Save draft"}
          </Button>
          <Button
            className="rounded-full font-bold uppercase"
            disabled={busy || !!draftBusy || !!headErr || allErr.length > 0}
            onClick={save}
          >
            {busy
              ? "Adding…"
              : `${listing ? "List" : quick || photosMode ? "Go live with" : "Add"} ${rows.length === 1 ? "product" : `${rows.length} products`}`}
          </Button>
        </span>
      </div>
    </>
  );
}
