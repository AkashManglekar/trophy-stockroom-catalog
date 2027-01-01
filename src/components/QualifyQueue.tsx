import { useMemo, useState } from "react";
import { ProductSearch } from "@/components/ProductSearch";
import { toast } from "sonner";
import { CheckCircle2, EyeOff, Link2, Plus, Trash2, Undo2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { inr, type Product, type SaleLine } from "@/lib/domain";
import {
  errMsg,
  useCountAdjustments,
  useInvalidate,
  useIssues,
  useQualifications,
  useRefData,
  useSaleCosts,
  costKey,
  useSales,
  useZohoLines,
  type Qualification,
} from "@/lib/data";
import {
  draftFor,
  hintsFor,
  linkCandidates,
  matchInvoice,
  mismatch,
  type DraftLine,
  type Part,
  fillFromSale,
  nearbySales,
} from "@/lib/qualify";
import { Card, CardTitle, Code, Field, Pill, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { AddFromLine } from "@/components/AddFromLine";
import { SaleCostsEditor, costRowsFrom, saveSaleCosts, type CostRow } from "@/components/SaleCosts";
import { cn } from "@/lib/utils";

type Doc = {
  key: string;
  source: string;
  kind: string;
  docId: string;
  docNo: string;
  date: string;
  customer: string;
  status: string; // Zoho status
  lines: SaleLine[];
  q: Qualification | undefined;
};
const docKey = (s: { source: string; doc_kind: string; doc_id: string }) =>
  `${s.source}|${s.doc_kind}|${s.doc_id}`;

/**
 * Every Zoho invoice / credit note is qualified by hand (Super Admin or Admin) before it counts
 * in sales, profit and stock. Lines become stockroom products with quantity, the price sold at,
 * and whether stock still has to come off.
 */
export function QualifyQueue({
  products,
  canQualify,
}: {
  products: Product[];
  canQualify: boolean;
}) {
  const quals = useQualifications();
  const zl = useZohoLines();
  const sales = useSales(400);
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"new" | "done">("new");

  const docs = useMemo(() => {
    const qBy = new Map((quals.data ?? []).map((q) => [docKey(q), q]));
    const m = new Map<string, SaleLine[]>();
    for (const l of zl.data ?? []) m.set(docKey(l), [...(m.get(docKey(l)) ?? []), l]);
    return [...m.entries()]
      .map<Doc>(([key, lines]) => {
        const o = lines.find((l) => !l.split_of) ?? lines[0]!;
        return {
          key,
          source: o.source,
          kind: o.doc_kind,
          docId: o.doc_id,
          docNo: o.doc_no ?? o.doc_id,
          date: String(o.doc_date ?? ""),
          customer: o.customer ?? "",
          status: o.doc_status ?? "",
          lines,
          q: qBy.get(key),
        };
      })
      .filter((d) => d.lines.some((l) => !l.split_of && Number(l.qty) !== 0))
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [quals.data, zl.data]);
  const todo = docs.filter(
    (d) =>
      !["void", "draft", "hold"].includes(d.status) &&
      (!d.q || ["pending", "changed"].includes(d.q.status)),
  );
  const done = docs.filter((d) => d.q && ["qualified", "excluded"].includes(d.q.status));
  const appLines = useMemo(
    () => (sales.data ?? []).filter((s) => s.source === "app" && s.doc_kind === "invoice"),
    [sales.data],
  );

  if (!docs.length)
    return (
      <Card>
        <CardTitle>Zoho invoices</CardTitle>
        <p className="text-sm text-muted-foreground">No Zoho invoices synced yet.</p>
      </Card>
    );
  return (
    <Card className={cn(view === "new" && todo.length > 0 && "border-warning")}>
      <CardTitle>Zoho invoices</CardTitle>
      <div className="inline-flex w-fit gap-1 rounded-full border bg-muted p-1" role="tablist">
        {(
          [
            ["new", `New · ${todo.length}`],
            ["done", `Worked on · ${done.length}`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={view === k}
            onClick={() => {
              setView(k);
              setOpen(null);
            }}
            className={cn(
              "rounded-full px-3 py-1.5 text-[11px] font-bold uppercase text-muted-foreground",
              view === k && "bg-card text-primary shadow-sm",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {view === "new"
          ? "Nothing from Zoho counts in sales, profit or stock until it's qualified here. Pick the stockroom products and quantities for each line, the price each sold at, and whether stock still has to come off — or ignore an invoice that isn't stockroom business."
          : "Qualified and ignored invoices. Edit to change what counted; Undo sends it back to New (stock it took is given back)."}
      </p>
      {view === "new" && todo.length === 0 && <p className="text-sm">All done — nothing new.</p>}
      {view === "done" && done.length === 0 && (
        <p className="text-sm">Nothing qualified or ignored yet.</p>
      )}
      {view === "new" && (
        <div className="grid gap-2">
          {todo.map((d) =>
            open === d.key ? (
              <DocEditor
                key={d.key}
                doc={d}
                products={products}
                appLines={appLines}
                canQualify={canQualify}
                onClose={() => setOpen(null)}
              />
            ) : (
              <DocRow key={d.key} doc={d} onOpen={() => setOpen(d.key)} canQualify={canQualify} />
            ),
          )}
        </div>
      )}
      {view === "done" && (
        <div className="grid gap-2">
          {done.map((d) =>
            open === d.key ? (
              <DocEditor
                key={d.key}
                doc={d}
                products={products}
                appLines={appLines}
                canQualify={canQualify}
                onClose={() => setOpen(null)}
              />
            ) : (
              <DoneRow key={d.key} doc={d} canQualify={canQualify} onEdit={() => setOpen(d.key)} />
            ),
          )}
        </div>
      )}
    </Card>
  );
}

const total = (d: Doc) =>
  d.lines.filter((l) => !l.split_of).reduce((a, l) => a + Number(l.amount ?? 0), 0);

function DocRow({
  doc,
  onOpen,
  canQualify,
}: {
  doc: Doc;
  onOpen: () => void;
  canQualify: boolean;
}) {
  const n = doc.lines.filter((l) => !l.split_of && Number(l.qty) !== 0).length;
  const inv = useInvalidate();
  const [busy, setBusy] = useState(false);
  async function ignore() {
    setBusy(true);
    const { error } = await supabase.rpc("qualify_sale_doc", {
      p_source: doc.source,
      p_kind: doc.kind,
      p_doc: doc.docId,
      p_lines: doc.lines
        .filter((l) => !l.split_of && Number(l.qty) !== 0)
        .map((l) => ({ line_id: l.id, exclude: true, parts: [] })) as never,
      p_reason: "Ignored — not stockroom",
    });
    setBusy(false);
    if (error) toast.error(errMsg(error));
    else {
      await saveSaleCosts(
        { source: doc.source, kind: doc.kind, docId: doc.docId, date: doc.date },
        [],
      ).catch(() => undefined);
      toast.success(`${doc.docNo} ignored — find it under Worked on`);
      await inv("sales", "products", "adjustments");
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-2.5 text-sm">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">{doc.date}</span>
        <Code>{doc.docNo}</Code>
        <b>{doc.customer}</b>
        {doc.kind === "credit" && <Pill tone="warn">credit note</Pill>}
        {doc.q?.status === "changed" && <Pill tone="bad">changed in Zoho</Pill>}
        <span className="text-muted-foreground">
          {n} line{n === 1 ? "" : "s"}
        </span>
        {doc.q?.status === "changed" && doc.q.auto_note && (
          <span className="basis-full text-xs text-destructive">
            Zoho: {doc.q.auto_note} — couldn't be matched to stockroom products automatically,
            please qualify again.
          </span>
        )}
      </span>
      <span className="flex items-center gap-2">
        <b className="tabular-nums">{inr(Math.round(total(doc)))}</b>
        {canQualify && (
          <>
            <Button
              size="sm"
              variant="ghost"
              className="rounded-full"
              disabled={busy}
              title="Not stockroom business — it won't count in sales, profit or stock"
              onClick={() => void ignore()}
            >
              <EyeOff className="size-4" /> Ignore
            </Button>
            <Button size="sm" className="rounded-full" onClick={onOpen}>
              Qualify
            </Button>
          </>
        )}
      </span>
    </div>
  );
}

function DoneRow({
  doc,
  canQualify,
  onEdit,
}: {
  doc: Doc;
  canQualify: boolean;
  onEdit: () => void;
}) {
  const inv = useInvalidate();
  const [busy, setBusy] = useState(false);
  const parts = doc.lines.filter((l) => l.split_of && l.qualified);
  return (
    <div className="grid gap-1 rounded-xl border p-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-1.5">
          <Pill tone={doc.q?.status === "qualified" ? "ok" : "mute"}>
            {doc.q?.status === "qualified" ? "qualified" : "ignored"}
          </Pill>
          <span className="text-xs text-muted-foreground">{doc.date}</span>
          <Code>{doc.docNo}</Code>
          <b>{doc.customer}</b>
          {doc.q?.linked_doc && <Pill tone="info">= {doc.q.linked_doc}</Pill>}
          {doc.q?.auto_updated_at && (
            <Pill tone="info">
              updated from Zoho{" "}
              {new Date(doc.q.auto_updated_at).toLocaleDateString("en-IN", {
                day: "numeric",
                month: "short",
              })}
            </Pill>
          )}
        </span>
        {canQualify && (
          <span className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={onEdit}>
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const { error } = await supabase.rpc("unqualify_sale_doc", {
                  p_source: doc.source,
                  p_kind: doc.kind,
                  p_doc: doc.docId,
                });
                setBusy(false);
                if (error) toast.error(errMsg(error));
                else {
                  toast.success(`${doc.docNo} back to qualify — its stock was given back`);
                  await inv("sales", "products", "adjustments");
                }
              }}
            >
              <Undo2 className="size-4" /> Undo
            </Button>
          </span>
        )}
      </div>
      {doc.q?.auto_updated_at && doc.q.auto_note && (
        <p className="text-xs text-muted-foreground">Zoho edit carried over: {doc.q.auto_note}</p>
      )}
      {parts.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {parts
            .map(
              (p) =>
                `${p.sku} ×${Number(p.qty)} ${inr(Math.round(Number(p.amount ?? 0)))}${p.stock_mode === "already" ? " (stock already reduced)" : ""}`,
            )
            .join(" · ")}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {doc.q?.qualified_by_email ?? ""} ·{" "}
        {doc.q?.qualified_at?.slice(0, 16).replace("T", " ") ?? ""}
        {doc.q?.reason ? ` · “${doc.q.reason}”` : ""}
      </p>
    </div>
  );
}

function DocEditor({
  doc,
  products,
  appLines,
  canQualify,
  onClose,
}: {
  doc: Doc;
  products: Product[];
  appLines: SaleLine[];
  canQualify: boolean;
  onClose: () => void;
}) {
  const inv = useInvalidate();
  const ref = useRefData();
  const counts = useCountAdjustments();
  const issues = useIssues();
  const [lines, setLines] = useState<DraftLine[]>(() => draftFor(doc.lines as never));
  const [link, setLink] = useState<string | null>(doc.q?.linked_doc ?? null);
  const [reason, setReason] = useState(doc.q?.reason ?? "");
  const allCosts = useSaleCosts();
  const costsOf = (source: string, docId: string) =>
    (allCosts.data ?? []).filter(
      (c) => costKey(c) === costKey({ source, doc_kind: "invoice", doc_id: docId }),
    );
  const [costs, setCosts] = useState<CostRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const credit = doc.kind === "credit";
  // A Packaging & Transport line is charged at a price typed per order; what it cost goes in a
  // sale cost, so one is opened for it.
  const pktIds = useMemo(
    () => new Set(products.filter((p) => p.div === "SV" && p.type === "PKT").map((p) => p.id)),
    [products],
  );
  const savedCosts = costRowsFrom(
    costsOf(doc.source, doc.docId).filter((c) => c.doc_kind === doc.kind),
  );
  const needsPkt =
    !credit &&
    costs === null &&
    lines.some((l) => l.parts.some((p) => pktIds.has(p.productId))) &&
    !savedCosts.some((c) => c.category === "Packaging & Transport");
  const costRows =
    costs ??
    (needsPkt
      ? [...savedCosts, { category: "Packaging & Transport", amount: "", remark: "" }]
      : savedCosts);
  const choices = useMemo(
    () =>
      products
        .filter((p) => p.status !== "Archived" && !p.is_sample)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [products],
  );
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const candidates = useMemo(
    () =>
      credit
        ? []
        : linkCandidates(
            {
              date: doc.date,
              customer: doc.customer,
              productIds: lines.flatMap((l) => l.parts.map((p) => p.productId)).filter(Boolean),
              lines: lines.map((l) => ({ qty: l.qty, amount: l.amount })),
            },
            appLines as never,
          ).slice(0, 3),
    [credit, doc.date, doc.customer, lines, appLines],
  );
  const linkedProducts = new Set(
    appLines.filter((a) => a.doc_id === link).map((a) => a.product_id ?? ""),
  );
  const hintCtx = {
    appLines: appLines as never,
    counts: counts.data ?? [],
    issues: (issues.data ?? []) as never,
    linkedDoc: link,
  };
  const mism = lines.map(mismatch);
  const anyMismatch = mism.some((x) => x.qty !== 0 || Math.abs(x.amount) >= 1);
  const incomplete = lines.some(
    (l) => !l.exclude && l.parts.some((p) => !p.productId || !(Number(p.qty) > 0)),
  );

  const setLine = (i: number, f: (l: DraftLine) => DraftLine) =>
    setLines((ls) => ls.map((l, j) => (j === i ? f(l) : l)));
  const setPart = (i: number, k: number, patch: Partial<Part>) =>
    setLine(i, (l) => ({ ...l, parts: l.parts.map((p, j) => (j === k ? { ...p, ...patch } : p)) }));

  const others = useMemo(
    () =>
      credit
        ? []
        : nearbySales(doc.date, appLines as never).filter(
            (x) => !candidates.some((c) => c.docId === x.docId),
          ),
    [credit, doc.date, appLines, candidates],
  );
  function chooseLink(id: string | null) {
    setLink(id);
    if (!id) return;
    // The sale's costs (courier, printing…) move to the invoice.
    const linked = costsOf("app", id);
    if (linked.length && !costRows.length) setCosts(costRowsFrom(linked));
    setLines((ls) => fillFromSale(ls, appLines.filter((a) => a.doc_id === id) as never));
  }

  async function save(excludeAll = false) {
    if (!excludeAll && incomplete) {
      toast.error("Pick a product and quantity for every part, or mark the line not stockroom");
      return;
    }
    if (!excludeAll && anyMismatch && !reason.trim()) {
      toast.error("The products don't add up to the invoice — give a reason or match the invoice");
      return;
    }
    setBusy(true);
    const { error } = await supabase.rpc("qualify_sale_doc", {
      p_source: doc.source,
      p_kind: doc.kind,
      p_doc: doc.docId,
      p_lines: lines.map((l) => ({
        line_id: l.lineId,
        exclude: excludeAll || l.exclude,
        parts:
          excludeAll || l.exclude
            ? []
            : l.parts.map((p) => ({
                part_id: p.partId ?? null,
                product_id: p.productId,
                qty: Number(p.qty),
                amount: Number(p.amount) || 0,
                stock_mode: p.stockMode,
              })),
      })),
      p_reason: (reason.trim() || null) as string, // function accepts null
      p_link: (excludeAll ? null : link) as string, // function accepts null
    });
    setBusy(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    try {
      const had = costsOf(doc.source, doc.docId).length > 0;
      if (excludeAll) {
        if (had)
          await saveSaleCosts(
            { source: doc.source, kind: doc.kind, docId: doc.docId, date: doc.date },
            [],
          );
      } else if (costs !== null || had || (link && costsOf("app", link).length)) {
        await saveSaleCosts(
          { source: doc.source, kind: doc.kind, docId: doc.docId, date: doc.date },
          costRows,
        );
        if (link && costsOf("app", link).length)
          await saveSaleCosts({ source: "app", kind: "invoice", docId: link, date: doc.date }, []);
      }
    } catch (e) {
      toast.warning(`Qualified, but the sale's costs weren't saved: ${errMsg(e)}`);
    }
    toast.success(
      excludeAll ? `${doc.docNo} ignored` : `${doc.docNo} qualified — counted in sales and stock`,
    );
    await inv("sales", "products", "adjustments");
    onClose();
  }

  return (
    <div className="grid gap-3 rounded-xl border-2 border-primary p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">{doc.date}</span>
          <Code>{doc.docNo}</Code>
          <b>{doc.customer}</b>
          {credit && <Pill tone="warn">credit note — a return</Pill>}
        </span>
        <b className="tabular-nums">{inr(Math.round(total(doc)))} before GST</b>
      </div>

      {!credit && (candidates.length > 0 || others.length > 0 || link) && (
        <div className="grid gap-1.5 rounded-lg bg-muted/60 p-2.5 text-sm">
          <b className="flex items-center gap-1.5">
            <Link2 className="size-4" /> Recorded here already?
          </b>
          <label className="flex items-center gap-2">
            <input type="radio" checked={!link} onChange={() => chooseLink(null)} /> No — a separate
            sale
          </label>
          {candidates.map((c) => (
            <label key={c.docId} className="flex items-center gap-2">
              <input type="radio" checked={link === c.docId} onChange={() => chooseLink(c.docId)} />
              Same sale as <Code>{c.docId}</Code> · {c.date} · {c.customer} · {c.units} units
            </label>
          ))}
          {(others.length > 0 || (link && !candidates.some((c) => c.docId === link))) && (
            <label className="flex flex-wrap items-center gap-2">
              <span>Another sale recorded here:</span>
              <select
                aria-label="Another sale recorded here"
                className="h-8 max-w-full rounded-lg border bg-card px-2 text-sm"
                value={link && !candidates.some((c) => c.docId === link) ? link : ""}
                onChange={(e) => chooseLink(e.target.value || null)}
              >
                <option value="">Pick a sale…</option>
                {link &&
                  !candidates.some((c) => c.docId === link) &&
                  !others.some((o) => o.docId === link) && <option value={link}>{link}</option>}
                {others.map((o) => (
                  <option key={o.docId} value={o.docId}>
                    {o.docId} · {o.date} · {o.customer} · {o.units} units · {inr(o.amount)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {link && (
            <span className="text-xs text-muted-foreground">
              {link} stops counting on its own (no double sales); its stock stays reduced, so
              matching products below are set to “already reduced”.
            </span>
          )}
        </div>
      )}

      {lines.map((l, i) => {
        const mm = mism[i]!;
        return (
          <div
            key={l.lineId}
            className={cn("grid gap-2 rounded-lg border p-2.5", l.exclude && "opacity-60")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>
                <b className="wrap-any">{l.name}</b>{" "}
                <span className="text-muted-foreground">
                  · {l.qty} · {inr(Math.round(l.amount))}
                </span>
              </span>
              <div
                className="inline-flex gap-1 rounded-full border bg-muted p-0.5 text-xs"
                role="group"
              >
                {[
                  [false, "Count it"],
                  [true, "Not stockroom"],
                ].map(([v, t]) => (
                  <button
                    key={String(v)}
                    aria-pressed={l.exclude === v}
                    className={cn(
                      "rounded-full px-2.5 py-1 font-semibold",
                      l.exclude === v && "bg-card shadow-sm",
                    )}
                    onClick={() => setLine(i, (x) => ({ ...x, exclude: v as boolean }))}
                  >
                    {t as string}
                  </button>
                ))}
              </div>
            </div>
            {!l.exclude && (
              <>
                {canQualify &&
                  ref.data &&
                  !credit &&
                  l.parts.every((p) => !p.productId) &&
                  (() => {
                    const src = doc.lines.find((x) => x.id === l.lineId);
                    return (
                      <AddFromLine
                        line={{
                          name: l.name,
                          qty: l.qty,
                          amount: l.amount,
                          zohoItemId: src?.zoho_item_id ?? null,
                          gst: src?.gst != null ? Number(src.gst) : null,
                        }}
                        docNo={doc.docNo}
                        docDate={doc.date}
                        customer={doc.customer}
                        ref_={ref.data}
                        onCreated={(id) =>
                          setLine(i, (x) => ({
                            ...x,
                            parts: [
                              {
                                partId: x.parts[0]?.partId,
                                productId: id,
                                qty: String(x.qty),
                                amount: String(x.amount),
                                stockMode: "reduce",
                              },
                            ],
                          }))
                        }
                      />
                    );
                  })()}
                {l.parts.map((p, k) => {
                  const hints = hintsFor(p.productId, doc.date, hintCtx);
                  const prod = byId.get(p.productId);
                  return (
                    <div key={k} className="grid gap-1">
                      <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,2.2fr)_80px_110px_minmax(0,1.2fr)_auto]">
                        <Field
                          label={k === 0 ? "Product" : ""}
                          className="col-span-2 sm:col-span-1"
                        >
                          <ProductSearch
                            aria-label={`${l.name} product ${k + 1}`}
                            products={choices}
                            value={p.productId}
                            onChange={(id) => {
                              setPart(i, k, {
                                productId: id,
                                ...(linkedProducts.has(id)
                                  ? { stockMode: "already" as const }
                                  : {}),
                              });
                            }}
                          />
                        </Field>
                        <Field label={k === 0 ? "Qty" : ""}>
                          <TextInput
                            aria-label={`${l.name} qty ${k + 1}`}
                            inputMode="numeric"
                            value={p.qty}
                            onChange={(e) => setPart(i, k, { qty: e.target.value })}
                          />
                        </Field>
                        <Field label={k === 0 ? "Sold for ₹" : ""}>
                          <TextInput
                            aria-label={`${l.name} amount ${k + 1}`}
                            inputMode="decimal"
                            value={p.amount}
                            onChange={(e) => setPart(i, k, { amount: e.target.value })}
                          />
                        </Field>
                        <Field label={k === 0 ? "Stock" : ""}>
                          <Select
                            aria-label={`${l.name} stock ${k + 1}`}
                            value={p.stockMode}
                            onChange={(e) =>
                              setPart(i, k, { stockMode: e.target.value as Part["stockMode"] })
                            }
                          >
                            <option value="reduce">
                              {credit ? "Put back in stock" : "Reduce stock"}
                            </option>
                            <option value="already">
                              {credit ? "Not back in stock" : "Already reduced"}
                            </option>
                          </Select>
                        </Field>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label="Remove product"
                          disabled={l.parts.length === 1}
                          onClick={() =>
                            setLine(i, (x) => ({ ...x, parts: x.parts.filter((_, j) => j !== k) }))
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                      {prod && Number(p.qty) > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {inr(Math.round((Number(p.amount) || 0) / Number(p.qty)))} each before GST
                          {prod.selling ? ` · list ${inr(Number(prod.selling))}` : ""}
                        </span>
                      )}
                      {hints.map((h, j) => (
                        <span
                          key={j}
                          className={cn(
                            "text-xs",
                            h.already && p.stockMode === "reduce"
                              ? "text-warning"
                              : "text-muted-foreground",
                          )}
                        >
                          ⚠ {h.text}
                          {h.already && p.stockMode === "reduce" && !credit && (
                            <button
                              className="ml-1 font-semibold text-primary underline"
                              onClick={() => setPart(i, k, { stockMode: "already" })}
                            >
                              mark already reduced
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-full"
                    onClick={() =>
                      setLine(i, (x) => ({
                        ...x,
                        parts: [
                          ...x.parts,
                          {
                            productId: "",
                            qty: String(
                              Math.max(
                                0,
                                x.qty - x.parts.reduce((a, q) => a + (Number(q.qty) || 0), 0),
                              ),
                            ),
                            amount: "",
                            stockMode: "reduce",
                          },
                        ],
                      }))
                    }
                  >
                    <Plus className="size-4" /> Another product
                  </Button>
                  {mm.qty !== 0 || Math.abs(mm.amount) >= 1 ? (
                    <span className="flex flex-wrap items-center gap-2 text-xs text-warning">
                      {mm.qty !== 0 && `${mm.qty > 0 ? "+" : ""}${mm.qty} units`}
                      {mm.qty !== 0 && Math.abs(mm.amount) >= 1 && " · "}
                      {Math.abs(mm.amount) >= 1 &&
                        `${mm.amount > 0 ? "+" : "−"}${inr(Math.round(Math.abs(mm.amount)))}`}{" "}
                      vs the invoice
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-full"
                        onClick={() => setLine(i, matchInvoice)}
                      >
                        Match invoice
                      </Button>
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-xs text-success">
                      <CheckCircle2 className="size-3.5" /> matches the invoice
                    </span>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })}

      {!credit && <SaleCostsEditor rows={costRows} onChange={setCosts} />}

      {anyMismatch && (
        <Field label="Why it differs from the invoice (required)">
          <TextInput
            placeholder="e.g. 10 extra medals given free, price includes engraving…"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !canQualify} onClick={() => void save()}>
          {busy ? "Saving…" : "Qualify invoice"}
        </Button>
        <Button variant="outline" disabled={busy || !canQualify} onClick={() => void save(true)}>
          Ignore whole invoice
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
