import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Scissors, Trash2, Undo2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { inr, type Product, type SaleLine } from "@/lib/domain";
import { errMsg, useInvalidate, useReviewLines } from "@/lib/data";
import { Card, CardTitle, Code, Field, Pill, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const keyOf = (s: SaleLine) =>
  s.zoho_item_id ? `i:${s.zoho_item_id}` : `n:${(s.item_name ?? "").trim().toLowerCase()}`;

/**
 * Zoho invoice lines that aren't a stockroom product (e.g. a generic "Medals" item on an event
 * invoice). Until reviewed they don't count as stockroom sales and don't move stock.
 *  - Split into products: pick the actual sizes / colours; stock comes off for each.
 *  - Always one product: map the Zoho item for good (only when it really is one product).
 *  - Not stockroom: leave it out.
 */
export function ReviewQueue({
  products,
  canPublish,
}: {
  products: Product[];
  canPublish: boolean;
}) {
  const lines = useReviewLines();
  const inv = useInvalidate();
  const [splitting, setSplitting] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [busy, setBusy] = useState("");
  const live = (lines.data ?? []).filter((s) => !["void", "draft"].includes(s.doc_status ?? ""));
  const open = live.filter((s) => s.review_status === "review");
  const done = live.filter((s) => s.review_status !== "review");
  const groups = useMemo(() => {
    const m = new Map<string, { key: string; name: string; lines: SaleLine[] }>();
    for (const s of open) {
      const k = keyOf(s);
      const g = m.get(k) ?? { key: k, name: s.item_name ?? s.sku ?? "?", lines: [] };
      g.lines.push(s);
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.lines.length - a.lines.length);
  }, [open]);
  const choices = useMemo(
    () =>
      products
        .filter((p) => p.status !== "Archived" && !p.is_sample && !p.sample_piece)
        .sort((a, b) => a.code.localeCompare(b.code)),
    [products],
  );

  async function run(
    label: string,
    f: () => PromiseLike<{ error: unknown; data?: unknown }>,
    ok: string,
  ) {
    setBusy(label);
    const { error } = await f();
    setBusy("");
    if (error) {
      toast.error(errMsg(error));
      return false;
    }
    toast.success(ok);
    await inv("sales", "products", "adjustments");
    return true;
  }
  const dismiss = (ids: string[], status: "dismissed" | "review") =>
    run(
      `d${ids[0]}`,
      () => supabase.rpc("set_review_status", { p_lines: ids, p_status: status }),
      status === "dismissed"
        ? `${ids.length} line${ids.length === 1 ? "" : "s"} marked not stockroom`
        : "Back in review",
    );

  if (!open.length && !done.length) return null;
  return (
    <Card className={cn(open.length > 0 && "border-warning")}>
      <CardTitle
        right={
          done.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setShowDone((v) => !v)}>
              {showDone ? "Hide reviewed" : `Reviewed · ${done.length}`}
            </Button>
          ) : undefined
        }
      >
        Zoho lines to review · {open.length}
      </CardTitle>
      <p className="text-sm text-muted-foreground">
        These sold in Zoho under an item that isn't a stockroom product. They don't count as
        stockroom sales or move stock until you split them into the actual products — or mark them
        not stockroom. Service items (events, food, rentals, EOS) never come in.
      </p>
      {open.length === 0 && <p className="text-sm">All reviewed.</p>}
      <div className="grid gap-3">
        {groups.map((g) => (
          <div key={g.key} className="grid gap-2 rounded-xl border p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="wrap-any">{g.name}</strong>
              {canPublish && (
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label={`Always map ${g.name} to one product`}
                    className="h-8 w-56 text-xs"
                    defaultValue=""
                    disabled={!!busy}
                    onChange={(e) => {
                      const id = e.target.value;
                      if (!id) return;
                      void run(
                        `m${g.key}`,
                        () => supabase.rpc("map_sale_item", { p_key: g.key, p_product: id }),
                        `“${g.name}” now always means ${products.find((p) => p.id === id)?.code}`,
                      );
                    }}
                  >
                    <option value="">Always one product…</option>
                    {choices.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} · {p.friendly_name}
                      </option>
                    ))}
                  </Select>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!!busy}
                    onClick={() =>
                      void dismiss(
                        g.lines.map((l) => l.id),
                        "dismissed",
                      )
                    }
                  >
                    <X className="size-4" /> All not stockroom
                  </Button>
                </div>
              )}
            </div>
            {g.lines.map((l) => (
              <div key={l.id} className="grid gap-2 rounded-lg bg-muted/50 p-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-muted-foreground">{l.doc_date}</span>
                    <Code>{l.doc_no ?? l.doc_id}</Code>
                    <span>{l.customer}</span>
                    {l.doc_kind === "credit" && <Pill tone="warn">credit note</Pill>}
                  </span>
                  <span className="flex items-center gap-2">
                    <b className="tabular-nums">
                      {Number(l.qty)} · {inr(Math.round(Number(l.amount ?? 0)))}
                    </b>
                    {canPublish && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          className="rounded-full"
                          disabled={!!busy}
                          onClick={() => setSplitting(splitting === l.id ? null : l.id)}
                        >
                          <Scissors className="size-4" /> Split into products
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={!!busy}
                          onClick={() => void dismiss([l.id], "dismissed")}
                        >
                          Not stockroom
                        </Button>
                      </>
                    )}
                  </span>
                </div>
                {splitting === l.id && (
                  <SplitEditor
                    line={l}
                    choices={choices}
                    busy={busy === `s${l.id}`}
                    onCancel={() => setSplitting(null)}
                    onSave={async (parts) => {
                      const ok = await run(
                        `s${l.id}`,
                        () =>
                          supabase.rpc("split_sale_line", {
                            p_line: l.id,
                            p_parts: parts.map((p) => ({ product_id: p.productId, qty: p.qty })),
                          }),
                        `Split into ${parts.length} product${parts.length === 1 ? "" : "s"} — stock updated`,
                      );
                      if (ok) setSplitting(null);
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      {showDone && done.length > 0 && (
        <div className="grid gap-1.5 border-t pt-2">
          {done.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="flex flex-wrap items-center gap-1.5">
                <Pill tone={l.review_status === "resolved" ? "ok" : "mute"}>
                  {l.review_status === "resolved" ? "split" : "not stockroom"}
                </Pill>
                <span>{l.item_name}</span>
                <Code>{l.doc_no ?? l.doc_id}</Code>
                <span className="text-muted-foreground">
                  {Number(l.qty)} · {inr(Math.round(Number(l.amount ?? 0)))}
                </span>
              </span>
              {canPublish && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!busy}
                  onClick={() =>
                    l.review_status === "resolved"
                      ? void run(
                          `u${l.id}`,
                          () => supabase.rpc("unsplit_sale_line", { p_line: l.id }),
                          "Split undone — stock given back",
                        )
                      : void dismiss([l.id], "review")
                  }
                >
                  <Undo2 className="size-4" /> Undo
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function SplitEditor({
  line,
  choices,
  busy,
  onCancel,
  onSave,
}: {
  line: SaleLine;
  choices: Product[];
  busy: boolean;
  onCancel: () => void;
  onSave: (parts: { productId: string; qty: number }[]) => void;
}) {
  const total = Number(line.qty);
  const [rows, setRows] = useState([{ productId: "", qty: String(total) }]);
  const parts = rows
    .map((r) => ({ productId: r.productId, qty: Number(r.qty) }))
    .filter((r) => r.productId && r.qty > 0);
  const sum = parts.reduce((a, r) => a + r.qty, 0);
  const valid = parts.length === rows.length && Number.isInteger(sum) && sum > 0;
  return (
    <div className="grid gap-2 rounded-lg border bg-card p-2.5">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_90px_auto] items-end gap-2">
          <Field label={i === 0 ? "Product" : ""}>
            <Select
              aria-label={`Product ${i + 1}`}
              value={r.productId}
              onChange={(e) =>
                setRows(rows.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))
              }
            >
              <option value="">Choose…</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.friendly_name} · {p.stock} in stock
                </option>
              ))}
            </Select>
          </Field>
          <Field label={i === 0 ? "Qty" : ""}>
            <TextInput
              aria-label={`Quantity ${i + 1}`}
              inputMode="numeric"
              value={r.qty}
              onChange={(e) =>
                setRows(rows.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))
              }
            />
          </Field>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Remove"
            disabled={rows.length === 1}
            onClick={() => setRows(rows.filter((_, j) => j !== i))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          size="sm"
          variant="outline"
          className="rounded-full"
          onClick={() =>
            setRows([...rows, { productId: "", qty: String(Math.max(0, total - sum)) }])
          }
        >
          <Plus className="size-4" /> Another product
        </Button>
        <span className={cn("text-xs", sum !== total ? "text-warning" : "text-muted-foreground")}>
          {sum} of {total} on the invoice
          {sum !== total ? " — the amount is shared by quantity" : ""}
        </span>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={!valid || busy} onClick={() => onSave(parts)}>
          {busy ? "Saving…" : "Split and take stock"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
