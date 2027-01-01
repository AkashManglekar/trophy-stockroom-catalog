import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { discountNow, inr, num, priceNow, today, type Product } from "@/lib/domain";
import { errMsg, useInvalidate } from "@/lib/data";
import { recordSale, updateSale } from "@/lib/zoho-sync.functions";
import { Card, CardTitle, Code, Field, Notice, Pill, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { GST_RATES } from "@/lib/gst";
import { SaleCostsEditor, costTotal, saveSaleCosts, type CostRow } from "@/components/SaleCosts";

/** gst: "" = the product's own GST %. */
type Line = { id: string; q: string; productId: string; qty: string; price: string; gst: string };
/** A sale kept here, opened for correction. Prices include GST (at the line's GST %). */
export type SaleEdit = {
  docId: string;
  date: string;
  customer: string;
  phone: string;
  note: string;
  lines: { productId: string; qty: number; price: number; gst?: number }[];
  costs?: CostRow[];
  /** A held order (stock set aside, not sold yet). */
  hold?: boolean;
};
const uid = () => Math.random().toString(36).slice(2, 9);
const blank = (): Line => ({ id: uid(), q: "", productId: "", qty: "1", price: "", gst: "" });
/** Services (Packaging & Transport…) are sold but never stocked. */
const isService = (p: { div: string }) => p.div === "SV";

/**
 * Sell from the stockroom: products, quantity, price and customer. Stock comes off at once; with
 * Zoho connected it is also created as a Zoho invoice (so it's on your books and the next sync
 * recognises it instead of counting it again).
 */
export function RecordSale({
  products,
  customers,
  zohoOn,
  preset,
  edit,
  onClose,
}: {
  products: Product[];
  customers: string[];
  zohoOn: boolean;
  preset?: string | undefined;
  edit?: SaleEdit | undefined;
  onClose: () => void;
}) {
  const inv = useInvalidate();
  const { canManageBills } = useAuth();
  const sellable = useMemo(
    () =>
      products.filter(
        (p) => p.status !== "Archived" && p.status !== "Discontinued" && !p.sample_piece,
      ),
    [products],
  );
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const first = preset ? byId.get(preset) : undefined;
  const [lines, setLines] = useState<Line[]>(() =>
    edit
      ? edit.lines.map((l) => {
          const p = byId.get(l.productId);
          return {
            id: uid(),
            q: p ? `${p.code} · ${p.friendly_name}` : "",
            productId: l.productId,
            qty: String(l.qty),
            price: String(Math.round(l.price * 100) / 100),
            gst: l.gst != null && l.gst !== Number(p?.gst ?? 18) ? String(l.gst) : "",
          };
        })
      : [
          first
            ? {
                ...blank(),
                q: `${first.code} · ${first.friendly_name}`,
                productId: first.id,
                price: priceNow(first) != null ? String(priceNow(first)) : "",
              }
            : blank(),
        ],
  );
  const [customer, setCustomer] = useState(edit?.customer ?? "");
  const [phone, setPhone] = useState(edit?.phone ?? "");
  const [gstin, setGstin] = useState("");
  const [business, setBusiness] = useState(false);
  const [date, setDate] = useState(edit?.date ?? today());
  const [note, setNote] = useState(edit?.note ?? "");
  /** Prices typed include GST (default) or are before GST. */
  const [incl, setIncl] = useState(true);
  const [costs, setCosts] = useState<CostRow[]>(edit?.costs ?? []);
  const pkt = useMemo(
    () => products.find((p) => p.div === "SV" && p.type === "PKT" && p.status !== "Archived"),
    [products],
  );
  // Units this sale already took out: available again while correcting it.
  const already = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of edit?.lines ?? []) m.set(l.productId, (m.get(l.productId) ?? 0) + l.qty);
    return m;
  }, [edit]);
  const [toZoho, setToZoho] = useState(zohoOn);
  const [entity, setEntity] = useState<"pvt" | "prop">("pvt");
  const [paid, setPaid] = useState(false);
  const [busy, setBusy] = useState(false);

  const upd = (id: string, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const pick = (id: string, text: string) => {
    const code = (text.split(" ")[0] ?? "").trim().toUpperCase();
    const p =
      sellable.find((x) => x.code === code) ??
      sellable.find((x) => (x.alias_codes ?? []).includes(code));
    upd(id, {
      q: text,
      productId: p?.id ?? "",
      ...(p ? { price: priceNow(p) != null ? String(priceNow(p)) : "", gst: "" } : {}),
    });
  };

  const rows = lines.map((l) => {
    const p = l.productId ? byId.get(l.productId) : undefined;
    const qty = num(l.qty);
    const price = num(l.price);
    const ownGst = Number(p?.gst ?? 18);
    const typedGst = l.gst.trim() === "" ? null : num(l.gst);
    const gst = typedGst ?? ownGst;
    // Everything below is kept including GST, whichever way the price was typed.
    const each = price == null ? null : incl ? price : price * (1 + gst / 100);
    const total = qty != null && each != null ? qty * each : 0;
    const problem = !p
      ? "pick a product"
      : qty == null || qty <= 0 || !Number.isInteger(qty)
        ? "whole quantity"
        : price == null || price < 0
          ? "price"
          : typedGst != null && (typedGst < 0 || typedGst > 40)
            ? "GST between 0 and 40%"
            : "";
    const short = p && !isService(p) && qty != null && qty > p.stock + (already.get(p.id) ?? 0);
    const belowFloor =
      p && each != null && p.floor_price != null && each / (1 + gst / 100) < Number(p.floor_price);
    return { l, p, qty, price, gst, ownGst, typedGst, total, problem, short, belowFloor };
  });
  const filled = rows.filter((r) => r.l.productId || r.l.q.trim());
  const total = filled.reduce((a, r) => a + r.total, 0);
  const beforeGst = filled.reduce((a, r) => a + r.total / (1 + r.gst / 100), 0);
  const units = filled.reduce((a, r) => a + (r.p && isService(r.p) ? 0 : (r.qty ?? 0)), 0);
  const extra = costTotal(costs);
  const goodsCost = filled.every((r) => r.p && r.p.landed != null)
    ? filled.reduce((a, r) => a + (r.qty ?? 0) * Number(r.p!.landed ?? 0), 0)
    : null;
  const profit = goodsCost != null && filled.length ? beforeGst - goodsCost - extra : null;
  async function keepCosts(source: string, docId: string) {
    if (!costs.length && !edit?.costs?.length) return;
    try {
      await saveSaleCosts({ source, kind: "invoice", docId, date }, costs);
    } catch (e) {
      toast.warning(`Sale saved, but its costs weren't: ${errMsg(e)}`);
    }
  }
  const bad = !filled.length || filled.some((r) => r.problem);
  const gstinBad = business && gstin.trim() !== "" && gstin.trim().length !== 15;

  async function submit(hold = false) {
    setBusy(true);
    if (edit) {
      try {
        await updateSale({
          data: {
            docId: edit.docId,
            date,
            customer: customer.trim() || "Walk-in customer",
            phone: phone.trim() || undefined,
            note: note.trim() || undefined,
            incl,
            lines: filled.map((x) => ({
              productId: x.l.productId,
              qty: x.qty ?? 0,
              price: x.price ?? 0,
              gst: x.gst,
            })),
          },
        });
        await keepCosts("app", edit.docId);
        toast.success(
          `${edit.docId} updated — ${edit.hold ? "held stock" : "stock"} adjusted for the changes`,
        );
        await inv("sales", "products", "adjustments", "reorder_flags");
        onClose();
      } catch (e) {
        toast.error(errMsg(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      const r = await recordSale({
        data: {
          date,
          customer: customer.trim() || "Walk-in customer",
          phone: phone.trim() || undefined,
          gstin: business ? gstin.trim().toUpperCase() || undefined : undefined,
          note: note.trim() || undefined,
          zoho: toZoho && entity === "pvt",
          entity,
          paid: !hold && paid,
          hold,
          incl,
          lines: filled.map((x) => ({
            productId: x.l.productId,
            qty: x.qty ?? 0,
            price: x.price ?? 0,
            gst: x.gst,
          })),
        },
      });
      await keepCosts(r.inZoho ? "zoho" : "app", r.docNo);
      if (hold)
        toast.success(
          `On hold — ${r.docNo} · ${r.units} units set aside. Confirm it on the Sales page once paid.`,
        );
      else if (r.inZoho)
        toast.success(`Sold — Zoho invoice ${r.docNo} · ${r.units} units out of stock`);
      else if (r.zohoError && toZoho && entity === "pvt")
        toast.warning(
          `Saved as ${r.docNo} and stock updated, but not in Zoho: ${r.zohoError}. Use "Send to Zoho" on the sale later.`,
          { duration: 12000 },
        );
      else toast.success(`Sold — ${r.docNo} · ${r.units} units out of stock`);
      await inv("sales", "products", "adjustments", "reorder_flags");
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-primary">
      <CardTitle
        right={
          <Button size="sm" variant="ghost" className="rounded-full" onClick={onClose}>
            Close
          </Button>
        }
      >
        {edit ? `Edit ${edit.hold ? "held order" : "sale"} ${edit.docId}` : "Record a sale"}
      </CardTitle>

      <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <Field label="Customer" hint="Blank = Walk-in customer">
          <TextInput
            list="sale-customers"
            value={customer}
            placeholder="Name or organisation"
            onChange={(e) => setCustomer(e.target.value)}
          />
          <datalist id="sale-customers">
            {customers.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Phone (optional)">
          <TextInput inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="Date">
          <TextInput type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {!edit && (
        <label className="flex w-fit items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={business}
            onChange={(e) => setBusiness(e.target.checked)}
          />
          Business customer — GST invoice with their GSTIN
        </label>
      )}
      {business && (
        <Field
          label="Customer GSTIN"
          hint={gstinBad ? "GSTIN has 15 characters" : "Their state sets CGST+SGST or IGST in Zoho"}
          className="max-w-sm"
        >
          <TextInput
            value={gstin}
            maxLength={15}
            className="uppercase"
            onChange={(e) => setGstin(e.target.value)}
          />
        </Field>
      )}

      <label className="flex w-fit items-center gap-2 text-sm">
        <input type="checkbox" checked={incl} onChange={(e) => setIncl(e.target.checked)} />
        Prices include GST
        <span className="text-xs text-muted-foreground">
          {incl ? "— what the customer pays" : "— GST is added on top"}
        </span>
      </label>

      <div className="grid gap-2">
        {rows.map(({ l, p, total: t, problem, short, belowFloor, ownGst }, i) => (
          <div
            key={l.id}
            className="grid gap-2 rounded-xl border p-2.5 sm:grid-cols-[minmax(0,1fr)_70px_120px_100px_110px_36px] sm:items-end"
          >
            <Field label={`Product ${i + 1}`}>
              <TextInput
                list="sale-products"
                value={l.q}
                autoFocus={i === lines.length - 1 && !preset}
                placeholder="type a code or name"
                onChange={(e) => pick(l.id, e.target.value)}
              />
            </Field>
            <Field label="Qty">
              <TextInput
                inputMode="numeric"
                value={l.qty}
                onChange={(e) => upd(l.id, { qty: e.target.value })}
              />
            </Field>
            <Field label={incl ? "Price each (incl. GST)" : "Price each (before GST)"}>
              <TextInput
                inputMode="decimal"
                value={l.price}
                onChange={(e) => upd(l.id, { price: e.target.value })}
              />
            </Field>
            <Field label="GST % (optional)">
              <Select
                aria-label={`GST for product ${i + 1}`}
                value={l.gst}
                onChange={(e) => upd(l.id, { gst: e.target.value })}
              >
                <option value="">{p ? `${ownGst}% (product)` : "Product's"}</option>
                {GST_RATES.map((r) => (
                  <option key={r} value={String(r)}>
                    {r}%
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-0.5 pb-1 text-right text-sm tabular-nums">
              <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
                Total incl. GST
              </span>
              <b>{inr(t)}</b>
            </div>
            <Button
              size="icon"
              variant="ghost"
              className="rounded-full"
              aria-label={`Remove product ${i + 1}`}
              disabled={lines.length === 1}
              onClick={() => setLines((ls) => ls.filter((x) => x.id !== l.id))}
            >
              <Trash2 className="size-4" />
            </Button>
            {(p || problem) && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground sm:col-span-6">
                {p && (
                  <>
                    <Code>{p.code}</Code>
                    <span>
                      {isService(p)
                        ? "service · price varies"
                        : `${p.stock} in stock · MRP ${inr(p.mrp)}${discountNow(p) ? ` · ${discountNow(p)}% off → ${inr(priceNow(p))}` : ""}`}{" "}
                      · GST {ownGst}%
                    </span>
                  </>
                )}
                {short && <Pill tone="warn">more than in stock</Pill>}
                {belowFloor && <Pill tone="warn">below floor price {inr(p?.floor_price)}</Pill>}
                {problem && (l.q.trim() || lines.length > 1) && <Pill tone="bad">{problem}</Pill>}
              </div>
            )}
          </div>
        ))}
        <datalist id="sale-products">
          {sellable.map((p) => (
            <option key={p.id} value={`${p.code} · ${p.friendly_name}`}>
              {isService(p) ? "service · price varies" : `${p.stock} in stock · ${inr(p.mrp)}`}
            </option>
          ))}
        </datalist>
        <Button
          size="sm"
          variant="outline"
          className="w-fit rounded-full"
          onClick={() => setLines((ls) => [...ls, blank()])}
        >
          <Plus className="size-4" /> Another product
        </Button>
        {pkt && !lines.some((l) => l.productId === pkt.id) && (
          <Button
            size="sm"
            variant="outline"
            className="w-fit rounded-full"
            title="Charged on the invoice at 18% GST; type what you charge, and add what it cost you below"
            onClick={() => {
              setLines((ls) => [
                ...ls.filter((l) => l.productId || l.q.trim()),
                {
                  ...blank(),
                  productId: pkt.id,
                  q: `${pkt.code} · ${pkt.friendly_name}`,
                },
              ]);
              setCosts((cs) =>
                cs.some((c) => c.category === "Packaging & Transport")
                  ? cs
                  : [...cs, { category: "Packaging & Transport", amount: "", remark: "" }],
              );
            }}
          >
            <Plus className="size-4" /> Packaging &amp; Transport
          </Button>
        )}
      </div>

      <SaleCostsEditor rows={costs} onChange={setCosts} />

      <Field label="Note (optional)">
        <TextInput
          value={note}
          placeholder="e.g. engraving, event name, paid by UPI"
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted p-3">
        <div className="flex flex-wrap gap-5 text-xs text-muted-foreground">
          <span>
            <b className="block text-base tabular-nums text-foreground">{inr(r2(total))}</b>
            total incl. GST
          </span>
          <span>
            <b className="block text-base tabular-nums text-foreground">{inr(r2(beforeGst))}</b>
            before GST
          </span>
          <span>
            <b className="block text-base tabular-nums text-foreground">{units}</b>
            units out of stock
          </span>
          {canManageBills && profit != null && (
            <span>
              <b
                className={cn(
                  "block text-base tabular-nums",
                  profit < 0 ? "text-destructive" : "text-foreground",
                )}
              >
                {inr(r2(profit))}
              </b>
              profit
              {beforeGst > 0 ? ` · ${((profit / beforeGst) * 100).toFixed(0)}%` : ""}
              {extra > 0 ? ` after ${inr(r2(extra))} costs` : ""}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!edit && (
            <span
              className="inline-flex rounded-full border p-0.5 text-xs font-semibold"
              role="radiogroup"
              aria-label="Billed by"
            >
              {(
                [
                  ["pvt", "Pvt Ltd · Zoho"],
                  ["prop", "Proprietorship · IDFC"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={entity === k}
                  className={cn(
                    "rounded-full px-3 py-1",
                    entity === k ? "bg-primary text-primary-foreground" : "text-muted-foreground",
                  )}
                  onClick={() => setEntity(k)}
                >
                  {label}
                </button>
              ))}
            </span>
          )}
          {!edit && entity === "pvt" && (
            <label
              className={cn("flex items-center gap-2 text-sm", !zohoOn && "opacity-60")}
              title={zohoOn ? "" : "Connect Zoho Books on this page first"}
            >
              <input
                type="checkbox"
                checked={toZoho && zohoOn}
                disabled={!zohoOn}
                onChange={(e) => setToZoho(e.target.checked)}
              />
              Create the invoice in Zoho
            </label>
          )}
          {!edit && (entity === "prop" || !(toZoho && zohoOn)) && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
              Payment received
            </label>
          )}
          {!edit && (
            <Button
              variant="outline"
              className="rounded-full font-bold uppercase"
              disabled={busy || bad || gstinBad}
              title="Order confirmed but not paid yet: stock is set aside so it can't be sold twice; it counts as a sale once you confirm it"
              onClick={() => submit(true)}
            >
              Hold stock
            </Button>
          )}
          <Button
            className="rounded-full font-bold uppercase"
            disabled={busy || bad || gstinBad}
            onClick={() => submit()}
          >
            {busy ? "Saving…" : edit ? "Save changes" : "Record sale"}
          </Button>
        </div>
      </div>
      {!edit && (
        <p className="text-xs text-muted-foreground">
          <b>Hold stock</b> sets the items aside for this customer (stock goes down, so nobody sells
          them twice) without counting a sale. Confirm it on the Sales page when the payment comes
          in.
        </p>
      )}
      {!zohoOn && !edit && (
        <Notice>
          Zoho Books isn't connected, so this sale is kept here and stock updates now. Once Zoho is
          connected, use <b>Send to Zoho</b> on the sale to create its invoice.
        </Notice>
      )}
    </Card>
  );
}

const r2 = (x: number) => Math.round(x * 100) / 100;
