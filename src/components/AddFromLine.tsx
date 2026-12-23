import { useState } from "react";
import { toast } from "sonner";
import { PackagePlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { inr, num, type RefData } from "@/lib/domain";
import { errMsg, useInvalidate } from "@/lib/data";
import { GST_RATES } from "@/lib/gst";
import { guessType } from "@/lib/qualify";
import { Field, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";

/**
 * A Zoho invoice line that isn't a stockroom product yet → create it right here. Bought for this
 * order: the quantity comes in at the cost given (so margins are real) and the invoice takes it
 * out again when qualified, leaving stock at zero. Internal by default (not on the catalogue).
 */
export function AddFromLine({
  line,
  docNo,
  docDate,
  customer,
  ref_,
  onCreated,
}: {
  line: {
    name: string;
    qty: number;
    amount: number;
    zohoItemId: string | null;
    gst: number | null;
  };
  docNo: string;
  docDate: string;
  customer: string;
  ref_: RefData;
  onCreated: (productId: string) => void;
}) {
  const inv = useInvalidate();
  const types = ref_.types.filter((t) => !t.is_service);
  const g = guessType(line.name, types);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState(g ? `${g.div}:${g.code}` : "");
  const [name, setName] = useState(`${line.name} · ${customer}`.slice(0, 80));
  const [cost, setCost] = useState("");
  const t = types.find((x) => `${x.div}:${x.code}` === type);
  const [gst, setGst] = useState(String(line.gst ?? t?.gst ?? 18));
  const [internal, setInternal] = useState(true);
  // Sports goods sit on generic Zoho items ("Racket" for squash and pickleball alike), so
  // linking the Zoho item to one product would mismatch later orders — off by default there.
  const isUnlisted = (v: string) =>
    !!ref_.divisions.find((d) => d.code === v.split(":")[0])?.unlisted;
  const [remember, setRemember] = useState(!isUnlisted(type));
  const [busy, setBusy] = useState(false);

  const each = line.qty > 0 ? line.amount / line.qty : 0;
  const c = num(cost);
  const margin = c != null && each > 0 ? ((each - c) / each) * 100 : null;

  async function create(): Promise<void> {
    if (!t) {
      toast.error("Pick what kind of product it is");
      return;
    }
    if (!name.trim()) {
      toast.error("Give it a name");
      return;
    }
    if (c == null || c < 0) {
      toast.error("Enter the cost per unit (before GST)");
      return;
    }
    setBusy(true);
    try {
      const g2 = num(gst) ?? 18;
      const r2 = (x: number) => Math.round(x * 100) / 100;
      const { data, error } = await supabase.rpc("receive_stock", {
        payload: {
          receipt_type: "opening",
          vendor_id: null,
          bill_no: null,
          bill_date: docDate,
          notes: `Bought for ${docNo} · ${customer}`,
          lines: [
            {
              line_no: 1,
              product_id: null,
              billed_qty: line.qty,
              received_qty: line.qty,
              unit_cost: c,
              extra_cost: null,
              gst_rate: null,
              vendor_item_code: null,
              description: name.trim(),
              norm_desc: null,
              location: null,
              new: {
                div: t.div,
                type: t.code,
                mat: "NA",
                sport: "GEN",
                size: "Assorted",
                finish: "NA",
                design_mode: "new",
                family_id: null,
                same_as_line: null,
                design_name: name.trim(),
                internal,
                friendly_name: name.trim(),
                description: null,
              },
              prices: {
                landed: c,
                selling: r2(each),
                mrp: r2(each * (1 + g2 / 100)),
                gst: g2,
                rule: "From Zoho invoice",
              },
            },
          ],
        } as never,
      });
      if (error) throw new Error(error.message);
      const made = (data as { created?: { product_id: string; code: string }[] }).created?.[0];
      if (!made) throw new Error("The product wasn't created");
      if (remember && line.zohoItemId) {
        const { error: e2 } = await supabase.rpc("remember_zoho_item", {
          p_item: line.zohoItemId,
          p_product: made.product_id,
        });
        if (e2) toast.warning(`Created, but the Zoho item wasn't remembered: ${e2.message}`);
      }
      toast.success(`${made.code} created — ${line.qty} in at ${inr(c)}; qualify to sell them`);
      await inv("products", "families", "bills");
      onCreated(made.product_id);
      setOpen(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!open)
    return (
      <Button
        size="sm"
        variant="outline"
        className="w-fit rounded-full"
        onClick={() => setOpen(true)}
      >
        <PackagePlus className="size-4" /> Add “{line.name}” as a new product
      </Button>
    );
  return (
    <div className="grid gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/5 p-2.5">
      <b className="text-sm">New product from this line</b>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Field label="What is it">
          <Select
            aria-label="Product type"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setRemember(!isUnlisted(e.target.value));
            }}
          >
            <option value="">Choose…</option>
            {ref_.divisions
              .filter((d) => types.some((x) => x.div === d.code))
              .map((d) => (
                <optgroup key={d.code} label={d.name}>
                  {types
                    .filter((x) => x.div === d.code)
                    .map((x) => (
                      <option key={x.code} value={`${x.div}:${x.code}`}>
                        {x.name}
                      </option>
                    ))}
                </optgroup>
              ))}
          </Select>
        </Field>
        <Field label="Name">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[140px_110px_minmax(0,1fr)]">
        <Field
          label="Cost each ₹ (before GST)"
          hint={
            margin != null
              ? `Sold at ${inr(Math.round(each))} each · margin ${margin.toFixed(0)}%`
              : `Sold at ${inr(Math.round(each))} each`
          }
        >
          <TextInput
            aria-label="Cost each"
            inputMode="decimal"
            value={cost}
            autoFocus
            onChange={(e) => setCost(e.target.value)}
          />
        </Field>
        <Field label="GST %">
          <Select aria-label="GST" value={gst} onChange={(e) => setGst(e.target.value)}>
            {GST_RATES.map((r) => (
              <option key={r} value={String(r)}>
                {r}%
              </option>
            ))}
          </Select>
        </Field>
        <div className="col-span-2 grid content-end gap-1 text-sm sm:col-span-1">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={internal}
              onChange={(e) => setInternal(e.target.checked)}
            />
            Internal — keep off the public catalogue
          </label>
          {line.zohoItemId && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              Next Zoho invoices with “{line.name}” → this product
            </label>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Size “Assorted”. {line.qty} come in at this cost and go out with this invoice — stock ends
        at zero, margin counts.
      </p>
      <div className="flex gap-2">
        <Button size="sm" className="rounded-full" disabled={busy} onClick={() => void create()}>
          {busy ? "Creating…" : "Create product"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
