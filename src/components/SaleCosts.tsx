import { Plus, Trash2 } from "lucide-react";
import { inr, num } from "@/lib/domain";
import { supabase } from "@/integrations/supabase/client";
import type { SaleCost } from "@/lib/data";
import { Field, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";

export const COST_TYPES = [
  "Packaging & Transport",
  "Courier",
  "Printing",
  "Engraving",
  "Packaging",
  "Installation",
  "Transport",
  "Commission",
  "Other",
] as const;
export type CostRow = { category: string; amount: string; remark: string };
export const blankCost = (): CostRow => ({ category: "Courier", amount: "", remark: "" });
export const costRowsFrom = (cs: SaleCost[]): CostRow[] =>
  cs.map((c) => ({
    category: c.category,
    amount: String(Number(c.amount)),
    remark: c.remark ?? "",
  }));
export const costTotal = (rows: CostRow[]) =>
  rows.reduce((a, r) => a + Math.max(0, num(r.amount) ?? 0), 0);

/** Save a sale's costs (replaces what was there). */
export async function saveSaleCosts(
  doc: { source: string; kind: string; docId: string; date: string },
  rows: CostRow[],
) {
  const { error } = await supabase.rpc("set_sale_costs", {
    p_source: doc.source,
    p_kind: doc.kind,
    p_doc: doc.docId,
    p_date: doc.date,
    p_costs: rows
      .filter((r) => (num(r.amount) ?? 0) > 0)
      .map((r) => ({
        category: r.category,
        amount: num(r.amount),
        remark: r.remark.trim(),
      })),
  });
  if (error) throw new Error(error.message);
}

/**
 * Courier, printing, engraving… paid to complete this sale. They come off its margin; the remark
 * says what each one was for.
 */
export function SaleCostsEditor({
  rows,
  onChange,
}: {
  rows: CostRow[];
  onChange: (rows: CostRow[]) => void;
}) {
  const set = (i: number, patch: Partial<CostRow>) =>
    onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const total = costTotal(rows);
  return (
    <div className="grid gap-2 rounded-xl border border-dashed p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <b>Costs of this sale (optional)</b>
        <span className="text-xs text-muted-foreground">
          Courier, printing and the like — counted against the margin
          {total > 0 ? ` · ${inr(total)}` : ""}
        </span>
      </div>
      {rows.map((r, i) => (
        <div
          key={i}
          className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[150px_120px_minmax(0,1fr)_36px]"
        >
          <Field label={i === 0 ? "Paid for" : ""}>
            <Select
              aria-label={`Cost ${i + 1} type`}
              value={r.category}
              onChange={(e) => set(i, { category: e.target.value })}
            >
              {COST_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
          </Field>
          <Field label={i === 0 ? "Amount ₹" : ""}>
            <TextInput
              aria-label={`Cost ${i + 1} amount`}
              inputMode="decimal"
              value={r.amount}
              onChange={(e) => set(i, { amount: e.target.value })}
            />
          </Field>
          <Field label={i === 0 ? "Remark" : ""} className="col-span-2 sm:col-span-1">
            <TextInput
              aria-label={`Cost ${i + 1} remark`}
              value={r.remark}
              placeholder="e.g. DTDC to Pune, name printing on 21 jerseys"
              onChange={(e) => set(i, { remark: e.target.value })}
            />
          </Field>
          <Button
            size="icon"
            variant="ghost"
            className="rounded-full"
            aria-label={`Remove cost ${i + 1}`}
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ))}
      <Button
        size="sm"
        variant="outline"
        className="w-fit rounded-full"
        onClick={() => onChange([...rows, blankCost()])}
      >
        <Plus className="size-4" /> {rows.length ? "Another cost" : "Add a cost"}
      </Button>
    </div>
  );
}
