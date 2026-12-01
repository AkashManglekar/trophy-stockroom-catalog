import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { inr, num, type Family, type Product, type RefData } from "@/lib/domain";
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
  fams,
  canEdit,
}: {
  p: Product;
  siblings: Product[];
  ref_: RefData;
  fams: Family[];
  canEdit: boolean;
}) {
  const vendors = useVendors();
  const inv = useInvalidate();
  const zoho = useQuery({ queryKey: ["zoho-status"], queryFn: () => zohoSyncStatus() });
  const needsBuy = (x: Product) =>
    pendingDetails(x, ref_, fams).some((m) => m === "vendor" || m === "cost");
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
  const missing = pendingDetails(p, ref_, fams);
  if (!missing.length) return null;
  const buyMissing = missing.filter((m) => m === "vendor" || m === "cost");
  const hints = [
    missing.includes("name") && "name → Details: Design name",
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
          p_date: date || null,
          p_vendor_code: r.vcode.trim() || null,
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
        {canEdit && !open && buyMissing.length > 0 && (
          <Button size="sm" className="rounded-full" onClick={() => setOpen(true)}>
            Add purchase details
          </Button>
        )}
      </div>
      {!canEdit && (
        <p className="text-xs text-muted-foreground">The owner or an editor can fill these in.</p>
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
