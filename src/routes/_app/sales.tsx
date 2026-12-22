import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  FileUp,
  Hourglass,
  Pencil,
  RefreshCw,
  Send,
  ShoppingCart,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { inr, today, type Product, type SaleLine } from "@/lib/domain";
import {
  costKey,
  errMsg,
  useInvalidate,
  useProducts,
  useQualifications,
  useSaleCosts,
  useSaleMeta,
  useSales,
  type SaleCost,
} from "@/lib/data";
import { costRowsFrom } from "@/components/SaleCosts";
import { parseSalesRows } from "@/lib/sales";
import {
  cancelSale,
  confirmHeldSale,
  connectZoho,
  disconnectZoho,
  pushSaleToZoho,
  syncZohoSales,
  importSalesDocs,
  zohoSyncStatus,
  type SyncResult,
} from "@/lib/zoho-sync.functions";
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
import { Button } from "@/components/ui/button";
import { RecordSale, type SaleEdit } from "@/components/RecordSale";
import { QualifyQueue } from "@/components/QualifyQueue";
import { CataloguePush } from "@/components/CataloguePush";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_app/sales")({
  head: () => ({ meta: [{ title: "Sales · Sportagon Stockroom" }] }),
  validateSearch: (
    s: Record<string, unknown>,
  ): { sell?: string | undefined; tab?: "zoho" | undefined } => ({
    sell: typeof s["sell"] === "string" ? s["sell"] : undefined,
    tab: s["tab"] === "zoho" ? "zoho" : undefined,
  }),
  component: SalesPage,
});

const keyOf = (s: SaleLine) =>
  s.zoho_item_id ? `i:${s.zoho_item_id}` : `n:${(s.item_name ?? "").trim().toLowerCase()}`;
const month = (d: string | null) => String(d ?? "").slice(0, 7);

function SalesPage() {
  const { canPublish, canManageBills } = useAuth();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [selling, setSelling] = useState(!!search.sell);
  const [editing, setEditing] = useState<SaleEdit | null>(null);
  const sales = useSales(400);
  const products = useProducts();
  const inv = useInvalidate();
  const status = useQuery({ queryKey: ["zoho-status"], queryFn: () => zohoSyncStatus() });
  const [busy, setBusy] = useState("");
  const [from, setFrom] = useState("");
  const [q, setQ] = useState("");
  const prodById = useMemo(
    () => new Map((products.data ?? []).map((p) => [p.id, p])),
    [products.data],
  );

  const lines = (sales.data ?? []).filter((s) => Number(s.qty) !== 0);
  const live = lines.filter((s) => !["draft", "void", "hold"].includes(s.doc_status ?? ""));
  const thisMonth = new Date().toISOString().slice(0, 7);
  const mSales = live.filter((s) => s.doc_kind === "invoice" && month(s.doc_date) === thisMonth);
  const mReturns = live.filter((s) => s.doc_kind === "credit" && month(s.doc_date) === thisMonth);
  const revenue =
    mSales.reduce((a, s) => a + Number(s.amount ?? 0), 0) -
    mReturns.reduce((a, s) => a + Number(s.amount ?? 0), 0);
  const meta = useSaleMeta();
  const metaBy = useMemo(() => new Map((meta.data ?? []).map((m) => [costKey(m), m])), [meta.data]);
  /** Pvt Ltd (every Zoho invoice) or Proprietorship; null = sale here not tagged yet. */
  const entityOf = (d: SaleLine): Entity =>
    d.source === "app" ? ((metaBy.get(costKey(d))?.entity as Entity) ?? null) : "pvt";
  const paidOf = (d: SaleLine) =>
    d.source === "app" ? !!metaBy.get(costKey(d))?.paid_at : d.doc_status === "paid";
  const split = { pvt: 0, prop: 0, none: 0 };
  for (const s of [...mSales, ...mReturns]) {
    const e = entityOf(s) ?? "none";
    split[e] += (s.doc_kind === "credit" ? -1 : 1) * Number(s.amount ?? 0);
  }
  const quals = useQualifications();
  const saleCosts = useSaleCosts();
  const costsBy = useMemo(() => {
    const m = new Map<string, SaleCost[]>();
    for (const c of saleCosts.data ?? []) m.set(costKey(c), [...(m.get(costKey(c)) ?? []), c]);
    return m;
  }, [saleCosts.data]);
  const toReview = (quals.data ?? []).filter((q) =>
    ["pending", "changed"].includes(q.status),
  ).length;
  const shown = lines.filter((s) => {
    const t = q.trim().toLowerCase();
    if (!t) return true;
    const p = s.product_id ? prodById.get(s.product_id) : undefined;
    return `${s.doc_no} ${s.customer} ${s.item_name} ${p?.code ?? ""} ${p?.friendly_name ?? ""}`
      .toLowerCase()
      .includes(t);
  });

  // One row per document (invoice / credit note / sale made here).
  const docs = useMemo(() => {
    const m = new Map<string, SaleLine[]>();
    for (const s of shown) {
      const k = `${s.source}|${s.doc_kind}|${s.doc_id}`;
      m.set(k, [...(m.get(k) ?? []), s]);
    }
    return [...m.values()].sort(
      (a, b) =>
        String(b[0]!.doc_date ?? "").localeCompare(String(a[0]!.doc_date ?? "")) ||
        String(b[0]!.updated_at).localeCompare(String(a[0]!.updated_at)),
    );
  }, [shown]);
  const held = docs.filter((ls) => ls[0]!.doc_status === "hold");
  const allDone = docs.filter((ls) => ls[0]!.doc_status !== "hold");
  const [fil, setFil] = useState<"all" | "pvt" | "prop" | "none" | "unpaid">("all");
  const isOff = (d: SaleLine) => ["draft", "void"].includes(d.doc_status ?? "");
  const unpaidDocs = allDone.filter(
    (ls) => ls[0]!.doc_kind === "invoice" && !isOff(ls[0]!) && !paidOf(ls[0]!),
  );
  const toCollect = unpaidDocs.reduce(
    (a, ls) => a + ls.reduce((b, s) => b + Number(s.amount ?? 0), 0),
    0,
  );
  const done = allDone.filter((ls) => {
    const d = ls[0]!;
    if (fil === "all") return true;
    if (fil === "unpaid") return d.doc_kind === "invoice" && !isOff(d) && !paidOf(d);
    return (entityOf(d) ?? "none") === fil;
  });
  const setMeta = (d: SaleLine, entity: Entity | undefined, paid: boolean | undefined) =>
    act(`meta:${d.source}|${d.doc_id}`, async () => {
      const { error } = await supabase.rpc("set_sale_meta", {
        p_source: d.source,
        p_kind: d.doc_kind,
        p_doc: d.doc_id,
        p_entity: (entity ?? null) as string, // function accepts null
        p_paid: (paid ?? null) as boolean, // function accepts null
      });
      if (error) throw new Error(errMsg(error));
      return paid === true
        ? `${d.doc_no} marked paid`
        : paid === false
          ? `${d.doc_no} marked unpaid`
          : `${d.doc_no} → ${entity === "prop" ? "Proprietorship" : "Pvt Ltd"}`;
    });
  const heldValue = (sales.data ?? [])
    .filter((s) => s.doc_status === "hold" && Number(s.qty) > 0)
    .reduce((a, s) => a + Number(s.amount ?? 0), 0);
  const heldCount = new Set(
    (sales.data ?? [])
      .filter((s) => s.doc_status === "hold" && Number(s.qty) > 0)
      .map((s) => s.doc_id),
  ).size;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  function startEdit(d: SaleLine, ls: SaleLine[]) {
    const byId = new Map((products.data ?? []).map((p) => [p.id, p]));
    setSelling(false);
    setEditing({
      hold: d.doc_status === "hold",
      costs: costRowsFrom(costsBy.get(costKey(d)) ?? []),
      docId: d.doc_id,
      date: String(d.doc_date ?? ""),
      customer: d.customer ?? "",
      phone: d.customer_phone ?? "",
      note: d.note ?? "",
      lines: ls
        .filter((r) => r.product_id && Number(r.qty) > 0)
        .map((r) => ({
          productId: r.product_id!,
          qty: Number(r.qty),
          price:
            Number(r.rate ?? 0) * (1 + Number(r.gst ?? byId.get(r.product_id!)?.gst ?? 18) / 100),
          gst: Number(r.gst ?? byId.get(r.product_id!)?.gst ?? 18),
        })),
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  const customers = useMemo(
    () =>
      [...new Set((sales.data ?? []).map((s) => (s.customer ?? "").trim()).filter(Boolean))].sort(),
    [sales.data],
  );
  async function act(key: string, fn: () => Promise<string>) {
    setBusy(key);
    try {
      toast.success(await fn());
      await inv("sales", "products", "adjustments");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  }
  const closeSell = () => {
    setSelling(false);
    if (search.sell) navigate({ search: (x) => ({ ...x, sell: undefined }), replace: true });
  };

  async function sync() {
    setBusy("sync");
    try {
      const r = await syncZohoSales({
        data: { force: true, fromDate: from ? new Date(from).toISOString() : undefined },
      });
      if (r.error) throw new Error(r.error);
      if (!r.configured) {
        toast.error("Zoho isn't connected yet — see the steps below");
        return;
      }
      toast.success(
        `Synced ${r.docs} document${r.docs === 1 ? "" : "s"} · ${r.unitsApplied} unit${r.unitsApplied === 1 ? "" : "s"} moved` +
          (r.unmatched ? ` · ${r.unmatched} line(s) to review` : ""),
      );
      await inv("sales", "products", "adjustments", "zoho-status");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  }
  async function importFile(f: File | undefined) {
    if (!f) return;
    setBusy("file");
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: false });
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0] ?? ""]!, {
        header: 1,
        raw: false,
        defval: "",
      });
      const { docs, problems } = parseSalesRows(rows);
      if (problems.length) throw new Error(problems.join("; "));
      if (!docs.length) throw new Error("No invoice lines found in that file");
      const r = await importSalesDocs({ data: { docs: docs as never } });
      const units = r.units;
      const unm = r.review;
      toast.success(
        `Imported ${docs.length} ${docs[0]!.kind === "credit" ? "credit note" : "invoice"}${docs.length === 1 ? "" : "s"} · ${units} units moved` +
          (unm ? ` · ${unm} line(s) to review` : "") +
          (r.dropped ? ` · ${r.dropped} service line(s) left out` : ""),
      );
      await inv("sales", "products", "adjustments");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const st = status.data;
  return (
    <>
      <PageHead
        title="Sales"
        lede="Record a sale here or invoice in Zoho Books — either way stock comes off once. Sales made here become Zoho invoices; Zoho invoices and credit notes flow back in, and voided or edited invoices correct themselves."
        right={
          canPublish ? (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                className="rounded-full bg-accent text-accent-foreground hover:bg-accent/90"
                onClick={() => setSelling(true)}
              >
                <ShoppingCart className="size-4" /> Record a sale
              </Button>
              <Button size="sm" className="rounded-full" disabled={!!busy} onClick={sync}>
                <RefreshCw className={cn("size-4", busy === "sync" && "animate-spin")} /> Sync now
              </Button>
              <label
                className={cn(
                  "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold hover:border-primary",
                  busy && "pointer-events-none opacity-60",
                )}
              >
                <FileUp className="size-4" /> Import Zoho export
                <input
                  type="file"
                  hidden
                  accept=".csv,.xlsx,.xls"
                  onChange={(e) => {
                    importFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          ) : null
        }
      />

      {editing && canPublish && products.data && (
        <RecordSale
          key={editing.docId}
          products={products.data}
          customers={customers}
          zohoOn={!!st?.configured}
          edit={editing}
          onClose={() => setEditing(null)}
        />
      )}
      {selling && !editing && canPublish && products.data && (
        <RecordSale
          products={products.data}
          customers={customers}
          zohoOn={!!st?.configured}
          preset={search.sell}
          onClose={closeSell}
        />
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Tile
          k="Sales this month"
          v={inr(Math.round(revenue))}
          sub={`Pvt Ltd ${inr(Math.round(split.pvt))} · Prop ${inr(Math.round(split.prop))}${
            Math.round(split.none) ? ` · untagged ${inr(Math.round(split.none))}` : ""
          } · before GST`}
        />
        <button
          className="text-left"
          onClick={() => {
            setFil("unpaid");
            navigate({ search: (x) => ({ ...x, tab: undefined }), replace: true });
          }}
        >
          <Tile
            k="To collect"
            v={unpaidDocs.length ? inr(Math.round(toCollect)) : "—"}
            sub={
              unpaidDocs.length
                ? `${unpaidDocs.length} sale${unpaidDocs.length === 1 ? "" : "s"} not paid yet`
                : "Everything is paid"
            }
            warn={unpaidDocs.length > 0}
          />
        </button>
        <Tile k="Units sold this month" v={String(mSales.reduce((a, s) => a + Number(s.qty), 0))} />
        <Tile
          k="On hold"
          v={heldCount ? inr(Math.round(heldValue)) : "—"}
          sub={
            heldCount
              ? `${heldCount} order${heldCount === 1 ? "" : "s"} · stock set aside, not counted`
              : "No orders on hold"
          }
          warn={heldCount > 0}
        />
        <Tile
          k="Last sync"
          v={
            st?.at
              ? new Date(st.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
              : "Never"
          }
          sub={st?.source === "app" ? "Zoho connected" : "Zoho not connected"}
        />
        <button
          className="text-left"
          onClick={() => navigate({ search: (x) => ({ ...x, tab: "zoho" }), replace: true })}
        >
          <Tile
            k="To qualify"
            v={String(toReview)}
            sub="Zoho invoices not counted yet"
            warn={toReview > 0}
          />
        </button>
      </div>

      <div className="inline-flex w-fit gap-1 rounded-full border bg-muted p-1" role="tablist">
        {(
          [
            [undefined, "Sales"],
            ["zoho", `Zoho invoices${toReview ? ` · ${toReview} new` : ""}`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={label}
            role="tab"
            aria-selected={search.tab === k}
            onClick={() => navigate({ search: (x) => ({ ...x, tab: k }), replace: true })}
            className={cn(
              "rounded-full px-4 py-1.5 text-xs font-bold uppercase text-muted-foreground",
              search.tab === k && "bg-card text-primary shadow-sm",
              k === "zoho" && toReview > 0 && search.tab !== k && "text-warning",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {search.tab === "zoho" && st && (
        <ZohoConnect status={st} onChange={() => inv("zoho-status")} />
      )}
      {search.tab === "zoho" && canPublish && st?.source === "app" && !st.at && (
        <Card>
          <CardTitle>First sync</CardTitle>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[220px_1fr] sm:items-end">
            <Field label="Bring in sales from" hint="Default: the last 30 days">
              <TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <p className="text-sm text-muted-foreground">
              Pick the date you started counting stock here, so older sales don't reduce stock
              twice. After this, syncing picks up only what changed and runs by itself every 15
              minutes while someone has the app open.
            </p>
          </div>
        </Card>
      )}

      {search.tab === "zoho" && products.data && (
        <QualifyQueue products={products.data} canQualify={canManageBills} />
      )}
      {search.tab === "zoho" && canPublish && st?.source === "app" && <CataloguePush />}

      {search.tab !== "zoho" && held.length > 0 && (
        <Card className="border-warning">
          <CardTitle>
            <span className="inline-flex items-center gap-2">
              <Hourglass className="size-4 text-warning" /> On hold — waiting for payment
            </span>
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            Stock is set aside for these orders so they can't be sold twice. They count as sales
            only after you confirm them.
          </p>
          <ul className="grid gap-2">
            {held.map((ls) => (
              <SaleRow
                key={`${ls[0]!.source}|${ls[0]!.doc_id}`}
                ls={ls}
                open={open.has(`${ls[0]!.source}|${ls[0]!.doc_id}`)}
                onToggle={() => toggle(`${ls[0]!.source}|${ls[0]!.doc_id}`)}
                prodById={prodById}
                costs={costsBy.get(costKey(ls[0]!)) ?? []}
                entity={entityOf(ls[0]!)}
                paid={paidOf(ls[0]!)}
              >
                {canPublish && (
                  <>
                    <ConfirmHeld
                      busy={!!busy}
                      zohoOn={!!st?.configured}
                      onConfirm={(date) =>
                        act(`confirm:${ls[0]!.doc_id}`, async () => {
                          const r = await confirmHeldSale({
                            data: { docId: ls[0]!.doc_id, date },
                          });
                          if (r.inZoho) return `Sold — Zoho invoice ${r.docNo}`;
                          if (r.zohoError && st?.configured)
                            toast.warning(
                              `Counted as a sale, but not in Zoho: ${r.zohoError}. Use "Send to Zoho" on it later.`,
                              { duration: 12000 },
                            );
                          return `${r.docNo} confirmed — counted as a sale`;
                        })
                      }
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-full"
                      disabled={!!busy}
                      onClick={() => startEdit(ls[0]!, ls)}
                    >
                      <Pencil className="size-4" /> Edit
                    </Button>
                    <CancelButton
                      label="Release"
                      sureLabel="Tap again — stock goes back"
                      busy={!!busy}
                      onConfirm={() =>
                        act(`cancel:${ls[0]!.doc_id}`, async () => {
                          const r = await cancelSale({
                            data: { source: "app", docId: ls[0]!.doc_id },
                          });
                          return `${ls[0]!.doc_no} released — ${r.units} back in stock`;
                        })
                      }
                    />
                  </>
                )}
              </SaleRow>
            ))}
          </ul>
        </Card>
      )}

      {search.tab !== "zoho" && (
        <Card>
          <CardTitle
            right={
              <TextInput
                type="search"
                className="h-9 w-56"
                placeholder="Invoice, customer, code…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            }
          >
            What's sold
          </CardTitle>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "All"],
                ["pvt", "Pvt Ltd"],
                ["prop", "Proprietorship"],
                ["none", "Not tagged"],
                ["unpaid", `Unpaid · ${unpaidDocs.length}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                aria-pressed={fil === k}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-semibold",
                  fil === k
                    ? "border-primary bg-primary text-primary-foreground"
                    : "text-muted-foreground",
                )}
                onClick={() => setFil(k)}
              >
                {label}
              </button>
            ))}
          </div>
          {sales.isLoading ? (
            <Empty>Loading…</Empty>
          ) : !done.length ? (
            <Empty>
              {fil === "all"
                ? "No sales yet. Record a sale, sync with Zoho or import an export."
                : "Nothing here."}
            </Empty>
          ) : (
            <ul className="grid gap-2">
              {done.slice(0, 200).map((ls) => {
                const d = ls[0]!;
                const off = ["draft", "void"].includes(d.doc_status ?? "");
                const here = d.source === "app";
                const key = `${d.source}|${d.doc_id}`;
                return (
                  <SaleRow
                    key={key}
                    ls={ls}
                    open={open.has(key) || !!q.trim()}
                    onToggle={() => toggle(key)}
                    prodById={prodById}
                    costs={costsBy.get(costKey(d)) ?? []}
                    entity={entityOf(d)}
                    paid={paidOf(d)}
                  >
                    {canPublish && here && !off && d.doc_kind === "invoice" && (
                      <>
                        <select
                          aria-label="Billed by"
                          className="h-8 rounded-full border bg-background px-2 text-xs"
                          value={entityOf(d) ?? ""}
                          disabled={!!busy}
                          onChange={(e) => setMeta(d, e.target.value as "pvt" | "prop", undefined)}
                        >
                          {!entityOf(d) && <option value="">Pick entity…</option>}
                          <option value="pvt">Pvt Ltd</option>
                          <option value="prop">Proprietorship</option>
                        </select>
                        <Button
                          size="sm"
                          variant={paidOf(d) ? "outline" : "default"}
                          className="rounded-full"
                          disabled={!!busy}
                          title={paidOf(d) ? "Tap to mark unpaid" : "Payment received"}
                          onClick={() => setMeta(d, undefined, !paidOf(d))}
                        >
                          <CheckCircle2 className="size-4" /> {paidOf(d) ? "Paid" : "Mark paid"}
                        </Button>
                      </>
                    )}
                    {canPublish && here && !off && entityOf(d) !== "prop" && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          disabled={!!busy || !st?.configured}
                          title={st?.configured ? "" : "Connect Zoho Books first"}
                          onClick={() =>
                            act(`push:${key}`, async () => {
                              const r = await pushSaleToZoho({ data: { docId: d.doc_id } });
                              return `In Zoho as ${r.docNo}`;
                            })
                          }
                        >
                          <Send className="size-4" /> Send to Zoho
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          disabled={!!busy}
                          onClick={() => startEdit(d, ls)}
                        >
                          <Pencil className="size-4" /> Edit
                        </Button>
                        <CancelButton
                          busy={!!busy}
                          onConfirm={() =>
                            act(`cancel:${key}`, async () => {
                              const r = await cancelSale({
                                data: { source: "app", docId: d.doc_id },
                              });
                              return `${d.doc_no} cancelled — ${r.units} back in stock`;
                            })
                          }
                        />
                      </>
                    )}
                    {canPublish && !here && !off && d.doc_kind === "invoice" && d.zoho_doc_id && (
                      <CancelButton
                        label="Void in Zoho"
                        busy={!!busy}
                        onConfirm={() =>
                          act(`cancel:${key}`, async () => {
                            const r = await cancelSale({
                              data: { source: "zoho", docId: d.doc_id },
                            });
                            return `${d.doc_no} voided in Zoho — ${r.units} back in stock`;
                          })
                        }
                      />
                    )}
                  </SaleRow>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </>
  );
}

function Tile({ k, v, sub, warn }: { k: string; v: string; sub?: string; warn?: boolean }) {
  return (
    <div className={cn("panel grid gap-0.5 p-3", warn && "border-warning")}>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        {k}
      </span>
      <b className="wrap-any text-lg tabular-nums">{v}</b>
      {sub && <span className="text-[11px] text-muted-foreground">{sub}</span>}
    </div>
  );
}

/** One-time Zoho Books connection, done by the owner from here — no server secrets to edit. */
function ZohoConnect({ status, onChange }: { status: SyncResult; onChange: () => void }) {
  const { isOwner } = useAuth();
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const SCOPE =
    "ZohoBooks.invoices.ALL,ZohoBooks.creditnotes.READ,ZohoBooks.contacts.ALL,ZohoBooks.settings.ALL";

  if (status.source === "app")
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>Zoho Books connected</CardTitle>
          <Pill tone="ok">{status.orgName ?? "Organisation 60089715531"}</Pill>
        </div>
        <p className="text-sm text-muted-foreground">
          Connected
          {status.connectedAt
            ? ` on ${new Date(status.connectedAt).toLocaleDateString("en-IN", { dateStyle: "medium" })}`
            : ""}
          {status.connectedBy ? ` by ${status.connectedBy}` : ""}. Invoices take stock out and
          credit notes put it back, automatically.
        </p>
        {isOwner && (
          <Button
            size="sm"
            variant={sure ? "destructive" : "ghost"}
            className="w-fit rounded-full"
            disabled={busy}
            onClick={async () => {
              if (!sure) {
                setSure(true);
                return;
              }
              setBusy(true);
              try {
                await disconnectZoho();
                toast.success("Zoho Books disconnected");
                onChange();
              } catch (e) {
                toast.error(errMsg(e));
              } finally {
                setBusy(false);
                setSure(false);
              }
            }}
          >
            {sure ? "Yes, disconnect" : "Disconnect"}
          </Button>
        )}
      </Card>
    );

  return (
    <Card>
      <CardTitle>Connect Zoho Books (one time, about 3 minutes)</CardTitle>
      {!isOwner ? (
        <p className="text-sm text-muted-foreground">
          The owner connects Zoho Books from this page. Until then, use Import Zoho export.
        </p>
      ) : (
        <>
          {status.source === "secrets" && (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              Zoho keys saved earlier in Lovable aren't working. Connect here instead — this
              replaces them.
            </p>
          )}
          <ol className="grid list-decimal gap-2 pl-5 text-sm">
            <li>
              Open{" "}
              <a
                href="https://api-console.zoho.in/"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-primary underline-offset-2 hover:underline"
              >
                api-console.zoho.in
              </a>{" "}
              (signed in to the Zoho account that owns Sportagon Books) → <b>Add Client</b> →{" "}
              <b>Self Client</b> → <b>Create</b>. Open the <b>Client Secret</b> tab and copy the
              Client ID and Client Secret below.
            </li>
            <li>
              Open the <b>Generate Code</b> tab. In <b>Scope</b> paste{" "}
              <button
                type="button"
                className="inline"
                onClick={() =>
                  navigator.clipboard?.writeText(SCOPE).then(() => toast.success("Scope copied"))
                }
              >
                <Code>{SCOPE}</Code>
              </button>
              , time duration <b>10 minutes</b>, description “Stockroom” → <b>Create</b>, choose the
              Sportagon organisation, and copy the code.
            </li>
            <li>
              Paste it below and press <b>Connect</b> within 10 minutes.
            </li>
          </ol>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Client ID">
              <TextInput
                value={clientId}
                autoComplete="off"
                spellCheck={false}
                placeholder="1000.XXXX…"
                onChange={(e) => setClientId(e.target.value)}
              />
            </Field>
            <Field label="Client Secret">
              <TextInput
                type="password"
                value={secret}
                autoComplete="off"
                onChange={(e) => setSecret(e.target.value)}
              />
            </Field>
            <Field label="Generated code">
              <TextInput
                value={code}
                autoComplete="off"
                spellCheck={false}
                placeholder="1000.xxxx…"
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              className="rounded-full"
              disabled={busy || !clientId.trim() || !secret.trim() || !code.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await connectZoho({
                    data: { clientId, clientSecret: secret, code },
                  });
                  toast.success(`Zoho Books connected${r.orgName ? ` — ${r.orgName}` : ""}`);
                  setClientId("");
                  setSecret("");
                  setCode("");
                  onChange();
                } catch (e) {
                  toast.error(errMsg(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Connecting…" : "Connect"}
            </Button>
            <span className="text-xs text-muted-foreground">
              Reads invoices and credit notes, and creates invoices (with their customer and item)
              for sales recorded here. Keys are stored on the server only — never shown again or
              sent to the browser.
            </span>
          </div>
        </>
      )}
      <Notice>
        No connection yet? Export Invoices (and Credit Notes) from Zoho Books as CSV/XLSX and use{" "}
        <b>Import Zoho export</b>. Re-importing the same file never double-counts.
      </Notice>
    </Card>
  );
}

function CancelButton({
  label = "Cancel sale",
  sureLabel = "Tap again — stock goes back",
  busy,
  onConfirm,
}: {
  label?: string;
  sureLabel?: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const [sure, setSure] = useState(false);
  return (
    <Button
      size="sm"
      variant={sure ? "destructive" : "ghost"}
      className="rounded-full"
      disabled={busy}
      onBlur={() => setSure(false)}
      onClick={() => {
        if (!sure) {
          setSure(true);
          return;
        }
        setSure(false);
        onConfirm();
      }}
    >
      <Ban className="size-4" /> {sure ? sureLabel : label}
    </Button>
  );
}

type Entity = "pvt" | "prop" | null;

/** One sale (or held order): a one-line summary; its products, note and costs open on tap. */
function SaleRow({
  ls,
  open,
  onToggle,
  prodById,
  costs,
  entity,
  paid,
  children,
}: {
  ls: SaleLine[];
  open: boolean;
  onToggle: () => void;
  prodById: Map<string, Product>;
  costs: SaleCost[];
  entity: Entity;
  paid: boolean;
  children?: React.ReactNode;
}) {
  const d = ls[0]!;
  const off = ["draft", "void"].includes(d.doc_status ?? "");
  const hold = d.doc_status === "hold";
  const amount = ls.reduce((a, s) => a + Number(s.amount ?? 0), 0);
  const units = ls.reduce((a, s) => a + Number(s.qty), 0);
  const here = d.source === "app";
  const unmapped = ls.some((s) => !s.product_id);
  return (
    <li
      className={cn(
        "grid gap-2 rounded-xl border p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start",
        off && "opacity-60",
      )}
    >
      <div className="grid min-w-0 gap-1">
        <button
          type="button"
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-left text-sm"
          aria-expanded={open}
          onClick={onToggle}
        >
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-muted-foreground transition-transform",
              !open && "-rotate-90",
            )}
          />
          <span className="text-xs text-muted-foreground">{d.doc_date ?? "—"}</span>
          <span className={cn("font-mono text-xs font-semibold", off && "line-through")}>
            {d.doc_no}
          </span>
          {hold ? (
            <Pill tone="warn">on hold</Pill>
          ) : d.doc_kind === "credit" ? (
            <Pill tone="info">return</Pill>
          ) : entity === "prop" ? (
            <Pill tone="info">Proprietorship</Pill>
          ) : entity === "pvt" && here ? (
            <Pill tone="warn">Pvt Ltd — not in Zoho yet</Pill>
          ) : here ? (
            <Pill tone="warn">not tagged</Pill>
          ) : (
            <Pill tone="ok">Pvt Ltd · Zoho</Pill>
          )}
          {off && <Pill>{d.doc_status}</Pill>}
          {!off && !hold && d.doc_kind === "invoice" && (
            <Pill tone={paid ? "ok" : "bad"}>
              {paid ? "paid" : d.doc_status === "overdue" ? "overdue" : "unpaid"}
            </Pill>
          )}
          <b className="wrap-any">{d.customer || "—"}</b>
          {d.customer_phone && (
            <span className="text-xs text-muted-foreground">{d.customer_phone}</span>
          )}
          {!open && (
            <span className="text-xs text-muted-foreground">
              · {ls.length} item{ls.length === 1 ? "" : "s"}
              {unmapped ? " · needs a product" : ""}
            </span>
          )}
        </button>
        {open && (
          <>
            <div className="flex flex-wrap gap-1.5 pl-6">
              {ls.map((s) => {
                const p = s.product_id ? prodById.get(s.product_id) : undefined;
                return p ? (
                  <Link
                    key={s.id}
                    to="/products"
                    search={{ sel: p.id }}
                    className="inline-flex items-center gap-1 rounded-lg bg-muted px-2 py-0.5 text-xs hover:underline"
                  >
                    <Code>{p.code}</Code>
                    <span className="wrap-any">{p.friendly_name}</span>
                    <b className="tabular-nums">
                      {s.doc_kind === "credit" ? "+" : "×"}
                      {Number(s.qty)}
                    </b>
                    <span className="tabular-nums text-muted-foreground">
                      {inr(Number(s.amount ?? 0))}
                    </span>
                  </Link>
                ) : (
                  <Pill key={s.id} tone="warn">
                    {s.item_name} ×{Number(s.qty)}
                  </Pill>
                );
              })}
            </div>
            {(d.note || d.recorded_by) && (
              <span className="wrap-any pl-6 text-xs text-muted-foreground">
                {d.note}
                {d.note && d.recorded_by ? " · " : ""}
                {d.recorded_by ? `recorded by ${d.recorded_by.split("@")[0]}` : ""}
              </span>
            )}
            {costs.length > 0 && (
              <span className="wrap-any pl-6 text-xs text-muted-foreground">
                Costs:{" "}
                {costs
                  .map(
                    (c) =>
                      `${c.category} ${inr(Number(c.amount))}${c.remark ? ` (${c.remark})` : ""}`,
                  )
                  .join(" · ")}
              </span>
            )}
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <span className="text-right text-sm tabular-nums">
          <b>{inr(amount)}</b>
          <span className="block text-[11px] text-muted-foreground">
            {units} unit{units === 1 ? "" : "s"} · before GST
          </span>
        </span>
        {children}
      </div>
    </li>
  );
}

/** Confirm a held order as a sale, on the day the payment came in (default today). */
function ConfirmHeld({
  busy,
  zohoOn,
  onConfirm,
}: {
  busy: boolean;
  zohoOn: boolean;
  onConfirm: (date: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [date, setDate] = useState(today());
  if (!asking)
    return (
      <Button
        size="sm"
        className="rounded-full bg-accent text-accent-foreground hover:bg-accent/90"
        disabled={busy}
        onClick={() => setAsking(true)}
      >
        <CheckCircle2 className="size-4" /> Confirm sale
      </Button>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2 py-1">
      <span className="text-[11px] text-muted-foreground">Sale date</span>
      <TextInput
        type="date"
        className="h-7 w-36"
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <Button
        size="sm"
        className="h-7 rounded-full"
        disabled={busy || !date}
        title={zohoOn ? "Counts the sale and creates its Zoho invoice" : "Counts the sale"}
        onClick={() => {
          setAsking(false);
          onConfirm(date);
        }}
      >
        Confirm
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 rounded-full"
        onClick={() => setAsking(false)}
      >
        Back
      </Button>
    </span>
  );
}
