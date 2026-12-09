import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { inr, num, type Product, type RefData } from "@/lib/domain";
import {
  errMsg,
  pendingDetails,
  repriceProducts,
  useInvalidate,
  useVendors,
  variantLabel,
} from "@/lib/data";
import { createZohoItems, zohoSyncStatus } from "@/lib/zoho-sync.functions";
import { Code, Field, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";

type Row = { cost: string; vcode: string };

/**
 * A product that went live without purchase details (quick add) is tagged "details pending".
 * This fills in the vendor, cost, purchase date and vendor's code — for this size and any other
 * pending sizes of the same design at once. The selling price stays as it was set.
 */
export function CompletePurchase({
  p,
  siblings,
  ref_,
  canEdit,
}: {
  p: Product;
  siblings: Product[];
  ref_: RefData;
  canEdit: boolean;
}) {
  const vendors = useVendors();
  const inv = useInvalidate();
  const zoho = useQuery({ queryKey: ["zoho-status"], queryFn: () => zohoSyncStatus() });
  const needsBuy = (x: Product) =>
    pendingDetails(x, ref_).some((m) => m === "vendor" || m === "cost");
  const pending = [p, ...siblings.filter((x) => x.id !== p.id)].filter(needsBuy);
  const [open, setOpen] = useState(false);
  const [vendorId, setVendorId] = useState(p.preferred_vendor_id ?? "");
  const [date, setDate] = useState("");
  const [rows, setRows] = useState<Record<string, Row>>(() =>
    Object.fromEntries(
      pending.map((x) => [
        x.id,
        { cost: x.unit_cost != null ? String(x.unit_cost) : "", vcode: x.alias_codes?.[0] ?? "" },
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [asSample, setAsSample] = useState(false);
  const missing = pendingDetails(p, ref_);
  if (!missing.length) return null;
  const buyMissing = missing.filter((m) => m === "vendor" || m === "cost");
  const hints = [
    missing.includes("size") && "size, colour, material → Edit details",
    missing.includes("price") && "price → Pricing: Fixed MRP, or tick Contact for price",
  ].filter(Boolean) as string[];

  const rowOf = (id: string): Row => rows[id] ?? { cost: "", vcode: "" };
  const upd = (id: string, patch: Partial<Row>) =>
    setRows((r) => ({ ...r, [id]: { ...rowOf(id), ...patch } }));
  const ready = pending.filter((x) => num(rowOf(x.id).cost) != null);

  async function save() {
    if (!vendorId) {
      toast.error("Pick the vendor");
      return;
    }
    if (!ready.length) {
      toast.error("Enter the cost for at least one size");
      return;
    }
    setBusy(true);
    try {
      for (const x of ready) {
        const r = rowOf(x.id);
        const { error } = await supabase.rpc("complete_purchase_details", {
          p_product: x.id,
          p_vendor: vendorId,
          p_cost: num(r.cost)!,
          p_date: (date || null) as string, // function accepts null
          p_vendor_code: (r.vcode.trim() || null) as string, // function accepts null
        });
        if (error) throw new Error(`${x.code}: ${error.message}`);
      }
      const ids = ready.map((x) => x.id);
      const fresh = await supabase.from("products").select("*").in("id", ids);
      if (fresh.data) await repriceProducts(fresh.data as Product[], ref_);
      await inv("products", "receipts", "vendor_codes", "adjustments", "bills");
      toast.success(
        `Purchase details saved for ${ready.length} size${ready.length === 1 ? "" : "s"} — selling price unchanged`,
      );
      if (zoho.data?.configured) {
        try {
          const z = await createZohoItems({ data: { productIds: ids } });
          if (z.failed.length) toast.warning(`Zoho: ${z.failed.join("; ")}`, { duration: 12000 });
          else if (z.done)
            toast.success(`${z.done} item${z.done === 1 ? "" : "s"} added to Zoho Books`);
        } catch (e) {
          toast.warning(`Not added to Zoho yet: ${errMsg(e)}`, { duration: 12000 });
        }
      }
      setOpen(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-2 rounded-xl border-2 border-dashed border-warning bg-warning/10 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-warning-foreground">
            Details pending
          </h4>
          <p className="text-sm">
            Live on the catalogue
            {p.price_on_request || !(Number(p.mrp) > 0)
              ? " as “Contact for price”"
              : ` at ${inr(p.mrp)}`}
            . Still missing: <b>{missing.join(", ").replace(/, ([^,]*)$/, " and $1")}</b>
            {buyMissing.length && pending.length > 1
              ? ` (vendor / cost for ${pending.length} sizes of this design)`
              : ""}
            .
          </p>
          {hints.length > 0 && (
            <p className="text-xs text-muted-foreground">Fill in: {hints.join(" · ")}</p>
          )}
        </div>
        {canEdit && !open && !asSample && buyMissing.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="rounded-full" onClick={() => setOpen(true)}>
              Add purchase details
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setAsSample(true)}
            >
              It's a sample (not bought)
            </Button>
          </div>
        )}
      </div>
      {asSample && <MarkSample products={pending} ref_={ref_} onDone={() => setAsSample(false)} />}
      {!canEdit && (
        <p className="text-xs text-muted-foreground">
          The Super Admin, an admin or an editor can fill these in.
        </p>
      )}
      {open && (
        <div className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Bought from (vendor)">
              <Select value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">Select vendor…</option>
                {(vendors.data ?? [])
                  .filter((v) => v.status !== "Archived")
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.display_name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Purchase date" hint="Blank = the day it was added">
              <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-2">
            {pending.map((x) => (
              <div
                key={x.id}
                className="grid grid-cols-2 items-end gap-2 rounded-lg bg-card p-2 sm:grid-cols-[1fr_110px_140px]"
              >
                <span className="col-span-2 flex min-w-0 flex-wrap items-center gap-1.5 text-sm sm:col-span-1">
                  <Code>{x.code}</Code>
                  {variantLabel(x, ref_, true) || x.friendly_name}
                  <span className="text-xs text-muted-foreground">
                    · {x.stock} in stock · {inr(x.mrp)}
                  </span>
                </span>
                <Field label="Cost ₹ (before GST)">
                  <TextInput
                    inputMode="decimal"
                    value={rowOf(x.id).cost}
                    onChange={(e) => upd(x.id, { cost: e.target.value })}
                  />
                </Field>
                <Field label="Vendor's code">
                  <TextInput
                    value={rowOf(x.id).vcode}
                    onChange={(e) => upd(x.id, { vcode: e.target.value })}
                  />
                </Field>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Stock already counted isn't added again. The cost and vendor show under Sourcing, and
            the selling price stays as set.
            {zoho.data?.configured
              ? " The items are then created in Zoho Books with this cost."
              : ""}{" "}
            Sizes left without a cost stay pending.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button className="rounded-full" disabled={busy} onClick={save}>
              {busy
                ? "Saving…"
                : `Save for ${ready.length || pending.length} size${(ready.length || pending.length) === 1 ? "" : "s"}`}
            </Button>
            <Button variant="ghost" className="rounded-full" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Mark sizes as showroom samples: not bought from a vendor, never invoiced (Sell and Zoho skip
 * them), cost kept for internal reference only. The catalogue still lists them, with
 * "Contact for price" when that's ticked.
 */
function MarkSample({
  products,
  ref_,
  onDone,
}: {
  products: Product[];
  ref_: RefData;
  onDone: () => void;
}) {
  const inv = useInvalidate();
  const [cost, setCost] = useState("");
  const [por, setPor] = useState(true);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      const ids = products.map((x) => x.id);
      const c = num(cost);
      const { error } = await supabase
        .from("products")
        .update({
          sample_piece: true,
          price_on_request: por,
          ...(c != null ? { unit_cost: c } : {}),
          updated_at: new Date().toISOString(),
        })
        .in("id", ids);
      if (error) throw new Error(error.message);
      if (c != null) {
        const fresh = await supabase.from("products").select("*").in("id", ids);
        if (fresh.data) await repriceProducts(fresh.data as Product[], ref_);
      }
      await inv("products");
      toast.success(
        `${ids.length === 1 ? products[0]!.code : `${ids.length} sizes`} marked as showroom sample — not invoiced`,
      );
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-3 rounded-lg bg-card p-3">
      <p className="text-sm">
        Showroom sample: not bought from a vendor and never put on an invoice. It stays on the
        catalogue.
        {products.length > 1 ? ` Applies to ${products.length} sizes of this design.` : ""}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Cost (internal reference, optional)">
          <TextInput
            inputMode="decimal"
            className="w-36"
            placeholder="₹"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          />
        </Field>
        <label className="flex items-center gap-2 pb-2.5 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={por}
            onChange={(e) => setPor(e.target.checked)}
          />
          Show “Contact for price” on the catalogue
        </label>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void save()}>
          {busy ? "Saving…" : "Mark as sample"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** A showroom sample: edit its internal cost and catalogue price option, or turn it back. */
export function SampleNotice({
  p,
  ref_,
  canEdit,
}: {
  p: Product;
  ref_: RefData;
  canEdit: boolean;
}) {
  const inv = useInvalidate();
  const [cost, setCost] = useState(p.unit_cost != null ? String(p.unit_cost) : "");
  const [busy, setBusy] = useState(false);
  if (!p.sample_piece) return null;
  async function patch(v: Partial<Product>, msg: string, reprice = false) {
    setBusy(true);
    try {
      const { error } = await supabase
        .from("products")
        .update({ ...v, updated_at: new Date().toISOString() })
        .eq("id", p.id);
      if (error) throw new Error(error.message);
      if (reprice) {
        const fresh = await supabase.from("products").select("*").eq("id", p.id);
        if (fresh.data) await repriceProducts(fresh.data as Product[], ref_);
      }
      await inv("products");
      toast.success(msg);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-2.5 rounded-xl border-2 border-dashed border-border bg-muted/50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h4 className="text-xs font-extrabold uppercase tracking-[0.1em]">Showroom sample</h4>
          <p className="text-sm text-muted-foreground">
            Not bought, never invoiced · cost{" "}
            <b className="text-foreground">{p.unit_cost != null ? inr(p.unit_cost) : "not set"}</b>{" "}
            (internal)
          </p>
        </div>
        {canEdit && (
          <Button
            size="sm"
            variant="outline"
            className="shrink-0 rounded-full"
            disabled={busy}
            onClick={() => void patch({ sample_piece: false }, `${p.code} is no longer a sample`)}
          >
            Undo
          </Button>
        )}
      </div>
      {canEdit ? (
        <>
          <div className="flex items-stretch gap-2">
            <TextInput
              aria-label="Internal cost ₹"
              inputMode="decimal"
              placeholder="Cost ₹"
              className="min-w-0 flex-1"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
            <Button
              variant="outline"
              className="h-auto shrink-0"
              disabled={busy || num(cost) === (p.unit_cost ?? null)}
              onClick={() => void patch({ unit_cost: num(cost) }, "Internal cost saved", true)}
            >
              Save cost
            </Button>
          </div>
          <label className="flex items-center gap-2.5 rounded-lg bg-card px-3 py-2.5 text-sm">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              disabled={busy}
              checked={!!p.price_on_request}
              onChange={(e) =>
                void patch(
                  { price_on_request: e.target.checked },
                  e.target.checked
                    ? "Catalogue shows “Contact for price”"
                    : "Catalogue shows the price",
                )
              }
            />
            <span>
              Catalogue shows <b>{p.price_on_request ? "“Contact for price”" : inr(p.mrp)}</b>
              <span className="block text-xs text-muted-foreground">
                Tick for “Contact for price”
              </span>
            </span>
          </label>
        </>
      ) : (
        <p className="text-sm">
          Catalogue: {p.price_on_request ? "“Contact for price”" : inr(p.mrp)}
        </p>
      )}
    </section>
  );
}
