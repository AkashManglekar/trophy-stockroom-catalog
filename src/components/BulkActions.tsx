import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PRODUCT_STATUSES, type Family, type Product, type RefData } from "@/lib/domain";
import { errMsg, repriceProducts, useInvalidate, useVendors } from "@/lib/data";
import { friendlyName } from "@/lib/naming";
import { GST_RATES } from "@/lib/gst";
import { newLine, setDraft } from "@/lib/draft";
import { withThumbs } from "@/lib/photos";
import { Field, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";

/** What a bulk action does, and what it applies to. */
export const BULK_ACTIONS = [
  { k: "status", label: "Change status (archive, clearance…)" },
  { k: "vendor", label: "Change preferred vendor" },
  { k: "gst", label: "Change selling GST" },
  { k: "price", label: "Change price rule" },
  { k: "discount", label: "Set discount (% off MRP)" },
  { k: "por", label: "Contact for price on / off" },
  { k: "custom", label: "Customisable yes / no" },
  { k: "sample", label: "Showroom sample (not bought, not invoiced) yes / no" },
  { k: "catalogue", label: "Show on catalogue / internal only" },
  { k: "type", label: "Change division + type (whole design)" },
  { k: "mat", label: "Change material (whole design)" },
  { k: "sport", label: "Change sport (whole design)" },
  { k: "finish", label: "Change finish / colour" },
  { k: "location", label: "Change shelf location" },
  { k: "reorder", label: "Change reorder level" },
  { k: "bill", label: "Add to a bill (Receive)" },
  { k: "delete", label: "Delete" },
] as const;
export type BulkKey = (typeof BULK_ACTIONS)[number]["k"];

const now = () => new Date().toISOString();

/**
 * Super Admin: act on many products at once. Selection is by design, so every size / colour of a
 * selected design is included. Design-level fields (division, type, material, sport) always apply
 * to the whole design; size, HSN, design name, code and cost are deliberately not bulk-editable.
 */
export function BulkActions({
  products,
  families,
  ref_,
  onClear,
}: {
  products: Product[];
  families: Family[];
  ref_: RefData;
  onClear: () => void;
}) {
  const inv = useInvalidate();
  const navigate = useNavigate();
  const vendors = useVendors();
  const [k, setK] = useState<BulkKey | "">("");
  const [v, setV] = useState("");
  const [v2, setV2] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const ids = products.map((p) => p.id);
  const famIds = [...new Set(products.map((p) => p.family_id).filter((x): x is string => !!x))];
  const designs = famIds.length || products.length;
  const typeOf = (p: { div: string; type: string }) =>
    ref_.types.find((t) => t.div === p.div && t.code === p.type);

  const reset = () => {
    setV("");
    setV2("");
    setSure(false);
  };

  async function update(patch: Record<string, unknown>) {
    const { error } = await supabase
      .from("products")
      .update({ ...patch, updated_at: now() })
      .in("id", ids);
    if (error) throw new Error(error.message);
  }
  async function reprice(only = ids) {
    const fresh = await supabase.from("products").select("*").in("id", only);
    if (fresh.error) throw new Error(fresh.error.message);
    return repriceProducts(fresh.data ?? [], ref_);
  }
  /** Change one design-level field on every selected design. */
  async function reclassify(change: (f: Family) => Partial<Family> | string) {
    let done = 0;
    const skipped: string[] = [];
    for (const id of famIds) {
      const f = families.find((x) => x.id === id);
      if (!f) continue;
      const c = change(f);
      if (typeof c === "string") {
        skipped.push(`${f.code} (${c})`);
        continue;
      }
      const n = { ...f, ...c };
      if (n.div === f.div && n.type === f.type && n.mat === f.mat && n.sport === f.sport) continue;
      const { error } = await supabase.rpc("reclassify_design", {
        p_family: f.id,
        p_div: n.div,
        p_type: n.type,
        p_mat: n.mat,
        p_sport: n.sport,
      });
      if (error) skipped.push(`${f.code} (${error.message})`);
      else done++;
    }
    const all = await supabase.from("products").select("*").in("family_id", famIds);
    if (all.data) await repriceProducts(all.data, ref_);
    return { done, skipped };
  }

  async function run() {
    if (!k) return;
    setBusy(true);
    let msg = "";
    try {
      switch (k) {
        case "status":
          await update({ status: v });
          msg = `${ids.length} products set to ${v}`;
          break;
        case "vendor":
          await update({ preferred_vendor_id: v || null });
          msg = `Preferred vendor set on ${ids.length} products`;
          break;
        case "gst":
          await update({ gst: Number(v), gst_manual: true });
          await reprice();
          msg = `Selling GST ${v}% on ${ids.length} products, prices updated`;
          break;
        case "price": {
          const value = v === "auto" ? null : Number(v2);
          await update({ price_mode: v, price_value: value });
          await reprice();
          msg = `Price rule changed on ${ids.length} products`;
          break;
        }
        case "discount": {
          const pctOff = v.trim() === "" ? null : Number(v);
          await update({
            discount_pct: pctOff,
            discount_until: pctOff == null ? null : v2 || null,
          });
          msg =
            pctOff == null
              ? `Discount removed from ${ids.length} products`
              : `${pctOff}% off on ${ids.length} products${v2 ? ` until ${v2}` : ""} — on the catalogue now`;
          break;
        }
        case "por":
          await update({ price_on_request: v === "on" });
          msg =
            v === "on"
              ? `${ids.length} products show “Contact for price”`
              : `${ids.length} products show their price again`;
          break;
        case "custom":
          await update({ customisable: v === "yes" });
          msg = `Customisable ${v === "yes" ? "on" : "off"} for ${ids.length} products`;
          break;
        case "sample":
          await update({ sample_piece: v === "yes" });
          msg =
            v === "yes"
              ? `${ids.length} products marked as showroom samples — not invoiced`
              : `${ids.length} products are no longer samples`;
          break;
        case "location":
          await update({ location: v.trim() || null });
          msg = `Location set on ${ids.length} products`;
          break;
        case "reorder":
          await update({
            reorder_point: v.trim() === "" ? null : Math.max(0, Math.round(Number(v))),
          });
          msg = `Reorder level set on ${ids.length} products`;
          break;
        case "catalogue": {
          const { error } = await supabase
            .from("design_families")
            .update({ internal: v === "internal" })
            .in("id", famIds);
          if (error) throw new Error(error.message);
          msg =
            v === "internal"
              ? `${famIds.length} designs hidden from the catalogue`
              : `${famIds.length} designs back on the catalogue`;
          break;
        }
        case "type":
        case "mat":
        case "sport": {
          const r = await reclassify((f) => {
            if (k === "mat") return { mat: v };
            if (k === "sport") return { sport: v };
            const [div, type] = v.split("|") as [string, string];
            const from = typeOf(f)?.size_unit ?? "none";
            const to = typeOf({ div, type })?.size_unit ?? "none";
            if (from !== to) return "sizes are measured differently — change it on the product";
            return { div, type };
          });
          msg = `${r.done} design${r.done === 1 ? "" : "s"} updated`;
          if (r.skipped.length)
            toast.warning(`Skipped: ${r.skipped.join("; ")}`, { duration: 12000 });
          break;
        }
        case "finish": {
          let done = 0;
          const skipped: string[] = [];
          for (const p of products) {
            if (p.finish === v) continue;
            const clash = products
              .concat([])
              .find(
                (x) =>
                  x.id !== p.id &&
                  x.family_id === p.family_id &&
                  x.size === p.size &&
                  x.finish === v,
              );
            if (clash) {
              skipped.push(`${p.code} (${clash.code} is already that colour)`);
              continue;
            }
            const fam = families.find((f) => f.id === p.family_id);
            const design = fam?.design_name || p.friendly_name.split(" · ")[0] || p.friendly_name;
            const unit = typeOf(p)?.size_unit ?? "none";
            const { error } = await supabase.rpc("edit_variant", {
              p_product: p.id,
              p_size: p.size,
              p_finish: v,
              p_name: friendlyName(design, p.size === "000" ? "" : p.size, unit, v, ref_),
            });
            if (error) skipped.push(`${p.code} (${error.message})`);
            else done++;
          }
          msg = `Finish changed on ${done} products`;
          if (skipped.length) toast.warning(`Skipped: ${skipped.join("; ")}`, { duration: 12000 });
          break;
        }
        case "bill":
          setDraft((d) => ({
            ...d,
            type: "bill",
            lines: [
              ...d.lines,
              ...products.map((p) =>
                newLine({
                  mode: "link",
                  linkId: p.id,
                  desc: p.friendly_name,
                  billed: "1",
                  cost: p.unit_cost != null ? String(p.unit_cost) : "",
                }),
              ),
            ],
          }));
          toast.success(
            `${products.length} lines added to the bill — pick the vendor and quantities`,
          );
          onClear();
          void navigate({ to: "/receive" });
          return;
        case "delete": {
          let done = 0;
          const failed: string[] = [];
          for (const p of products) {
            let r = await supabase.rpc("delete_product", { p_product: p.id });
            if (r.error && v === "force")
              r = await supabase.rpc("force_delete_product", { p_product: p.id });
            if (r.error) failed.push(`${p.code} (${r.error.message})`);
            else {
              done++;
              if (r.data?.length) await supabase.storage.from("media").remove(withThumbs(r.data));
            }
          }
          msg = `${done} deleted`;
          if (failed.length)
            toast.warning(`Not deleted: ${failed.join("; ")}`, { duration: 15000 });
          break;
        }
      }
      toast.success(msg);
      await inv("products", "families", "vendor_codes", "adjustments");
      reset();
      if (k === "delete") onClear();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const needsValue = k !== "bill";
  const ready =
    !!k &&
    (!needsValue ||
      (k === "location" || k === "reorder" || k === "vendor"
        ? true
        : k === "price"
          ? !!v && (v === "auto" || Number(v2) > 0)
          : k === "discount"
            ? v.trim() === "" || (Number(v) > 0 && Number(v) < 90)
            : k === "delete"
              ? !!v && sure
              : !!v));
  const scope =
    k === "type" || k === "mat" || k === "sport" || k === "catalogue"
      ? `${designs} design${designs === 1 ? "" : "s"} (all their sizes)`
      : `${ids.length} product${ids.length === 1 ? "" : "s"} (${designs} design${designs === 1 ? "" : "s"})`;

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="panel sticky bottom-3 z-30 grid gap-2 border-primary p-3 shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b>
          {designs} design{designs === 1 ? "" : "s"} selected · {ids.length} size
          {ids.length === 1 ? "" : "s"}
        </b>
        <Button size="sm" variant="ghost" onClick={onClear}>
          <X className="size-3.5" /> Clear
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Bulk action" className="min-w-56">
          <Select
            aria-label="Bulk action"
            value={k}
            onChange={(e) => {
              setK(e.target.value as BulkKey);
              reset();
            }}
          >
            <option value="">Choose…</option>
            {BULK_ACTIONS.map((a) => (
              <option key={a.k} value={a.k}>
                {a.label}
              </option>
            ))}
          </Select>
        </Field>

        {k === "status" && (
          <Field label="Status">
            <Select aria-label="New status" value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              {PRODUCT_STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Select>
          </Field>
        )}
        {k === "vendor" && (
          <Field label="Preferred vendor">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">None</option>
              {(vendors.data ?? [])
                .filter((x) => x.status !== "Archived")
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.display_name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        {k === "gst" && (
          <Field label="Selling GST">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              {GST_RATES.map((r) => (
                <option key={r} value={r}>
                  {r}%
                </option>
              ))}
            </Select>
          </Field>
        )}
        {k === "price" && (
          <>
            <Field label="Price rule">
              <Select value={v} onChange={(e) => setV(e.target.value)}>
                <option value="">Choose…</option>
                <option value="auto">Automatic</option>
                <option value="mult">Custom multiplier</option>
                <option value="margin">Custom margin %</option>
                <option value="fixed">Fixed selling price</option>
                <option value="mrp">Fixed MRP (incl. GST)</option>
              </Select>
            </Field>
            {v && v !== "auto" && (
              <Field
                label={
                  v === "mult"
                    ? "× landed"
                    : v === "margin"
                      ? "Margin %"
                      : v === "mrp"
                        ? "MRP ₹ incl. GST"
                        : "Selling ₹"
                }
              >
                <TextInput
                  inputMode="decimal"
                  className="w-28"
                  value={v2}
                  onChange={(e) => setV2(e.target.value)}
                />
              </Field>
            )}
          </>
        )}
        {k === "discount" && (
          <>
            <Field label="% off MRP" hint="Blank removes the discount">
              <TextInput
                aria-label="Discount percent"
                inputMode="decimal"
                className="w-24"
                placeholder="e.g. 25"
                value={v}
                onChange={(e) => setV(e.target.value)}
              />
            </Field>
            <Field label="Until (optional)">
              <TextInput
                aria-label="Discount until"
                type="date"
                className="w-40"
                value={v2}
                disabled={v.trim() === ""}
                onChange={(e) => setV2(e.target.value)}
              />
            </Field>
          </>
        )}
        {k === "por" && (
          <Field label="Catalogue price">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              <option value="on">Contact for price</option>
              <option value="off">Show the price</option>
            </Select>
          </Field>
        )}
        {k === "custom" && (
          <Field label="Customisable">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </Select>
          </Field>
        )}
        {k === "sample" && (
          <Field label="Showroom sample">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              <option value="yes">Yes — not bought, never invoiced</option>
              <option value="no">No — normal stock</option>
            </Select>
          </Field>
        )}
        {k === "catalogue" && (
          <Field label="Catalogue">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              <option value="show">Show on catalogue</option>
              <option value="internal">Internal only (hide)</option>
            </Select>
          </Field>
        )}
        {k === "type" && (
          <Field label="Division + type">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              {ref_.divisions.map((d) => (
                <optgroup key={d.code} label={d.name}>
                  {ref_.types
                    .filter((t) => t.div === d.code)
                    .map((t) => (
                      <option key={t.code} value={`${d.code}|${t.code}`}>
                        {t.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          </Field>
        )}
        {k === "mat" && (
          <Field label="Material">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              {ref_.materials.map((x) => (
                <option key={x.code} value={x.code}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {k === "sport" && (
          <Field label="Sport">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              {ref_.sports.map((x) => (
                <option key={x.code} value={x.code}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {k === "finish" && (
          <Field label="Finish / colour">
            <Select value={v} onChange={(e) => setV(e.target.value)}>
              <option value="">Choose…</option>
              {ref_.finishes.map((x) => (
                <option key={x.code} value={x.code}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {k === "location" && (
          <Field label="Location (blank = clear)">
            <TextInput className="w-40" value={v} onChange={(e) => setV(e.target.value)} />
          </Field>
        )}
        {k === "reorder" && (
          <Field label="Reorder at (blank = off)">
            <TextInput
              inputMode="numeric"
              className="w-28"
              value={v}
              onChange={(e) => setV(e.target.value)}
            />
          </Field>
        )}
        {k === "delete" && (
          <>
            <Field label="How">
              <Select value={v} onChange={(e) => setV(e.target.value)}>
                <option value="">Choose…</option>
                <option value="normal">Delete (skip any with bills or stock)</option>
                <option value="force">Force delete everything selected</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 pb-2.5 text-xs">
              <input
                type="checkbox"
                className="size-4"
                checked={sure}
                onChange={(e) => setSure(e.target.checked)}
              />
              I understand this can't be undone
            </label>
          </>
        )}

        {k && (
          <Button
            disabled={!ready || busy}
            variant={k === "delete" ? "destructive" : "default"}
            onClick={() => void run()}
          >
            {busy ? "Working…" : k === "bill" ? "Open bill" : `Apply to ${scope}`}
          </Button>
        )}
      </div>
      {k === "type" && (
        <p className="text-xs text-muted-foreground">
          Codes stay the same; names, spec codes and prices follow. Designs whose sizes are measured
          differently in the new type (e.g. inches → S/M/L) are skipped.
        </p>
      )}
      {k === "finish" && (
        <p className="text-xs text-muted-foreground">
          A size that already has that colour in the same design is skipped.
        </p>
      )}
      {k === "delete" && v === "force" && (
        <p className="text-xs text-destructive">
          Force delete removes bill lines, stock history, photos and codes of every selected
          product. Bill headers and sales stay.
        </p>
      )}
    </div>
  );
}
