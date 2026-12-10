import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { num, type Product } from "@/lib/domain";
import { errMsg, useInvalidate } from "@/lib/data";
import { Field, Select, TextInput } from "@/components/kit";
import { Button } from "@/components/ui/button";

export const SHAPES = [
  "Rectangle",
  "Square",
  "Trapezium",
  "Round",
  "Oval",
  "Triangle",
  "Shield",
  "Star",
  "Cup",
  "Irregular",
] as const;
const UNITS = [
  ["in", "inches"],
  ["cm", "cm"],
  ["mm", "mm"],
] as const;

/** "8 × 11 in · Trapezium" for headers and lists. */
export function dimLabel(p: Pick<Product, "dim_width" | "dim_height" | "dim_unit" | "shape">) {
  const w = p.dim_width != null ? Number(p.dim_width) : null;
  const h = p.dim_height != null ? Number(p.dim_height) : null;
  const size =
    w != null && h != null
      ? `${w} × ${h} ${p.dim_unit ?? "in"}`
      : w != null
        ? `W ${w} ${p.dim_unit ?? "in"}`
        : h != null
          ? `H ${h} ${p.dim_unit ?? "in"}`
          : "";
  return [size, p.shape].filter(Boolean).join(" · ");
}

/** Width, height, unit, shape and a note for one size; shape can be copied to every size. */
export function Dimensions({
  p,
  siblings,
  ro,
  save,
}: {
  p: Product;
  siblings: Product[];
  ro: boolean;
  save: (patch: Partial<Product>, msg?: string) => Promise<void> | void;
}) {
  const inv = useInvalidate();
  const [busy, setBusy] = useState(false);
  const others = siblings.filter((x) => x.id !== p.id && x.shape !== p.shape);
  const numBlur = (k: "dim_width" | "dim_height") => (e: { target: { value: string } }) => {
    const v = e.target.value.trim() === "" ? null : num(e.target.value);
    if (v !== null && (v == null || v <= 0)) {
      toast.error("Enter a size above 0, or leave it blank");
      return;
    }
    if (v !== (p[k] != null ? Number(p[k]) : null)) void save({ [k]: v }, "Dimensions saved");
  };
  return (
    <div className="col-span-2 grid gap-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
          Dimensions · {p.code}
        </span>
        {dimLabel(p) && <span className="text-sm font-semibold">{dimLabel(p)}</span>}
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Width">
          <TextInput
            disabled={ro}
            inputMode="decimal"
            defaultValue={p.dim_width ?? ""}
            onBlur={numBlur("dim_width")}
          />
        </Field>
        <Field label="Height">
          <TextInput
            disabled={ro}
            inputMode="decimal"
            defaultValue={p.dim_height ?? ""}
            onBlur={numBlur("dim_height")}
          />
        </Field>
        <Field label="Unit">
          <Select
            disabled={ro}
            value={p.dim_unit ?? "in"}
            onChange={(e) => void save({ dim_unit: e.target.value }, "Unit saved")}
          >
            {UNITS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
        <Field label="Shape">
          <Select
            disabled={ro}
            value={p.shape ?? ""}
            onChange={(e) => void save({ shape: e.target.value || null }, "Shape saved")}
          >
            <option value="">—</option>
            {SHAPES.map((s) => (
              <option key={s}>{s}</option>
            ))}
            {p.shape && !(SHAPES as readonly string[]).includes(p.shape) && (
              <option>{p.shape}</option>
            )}
          </Select>
        </Field>
        <Field label="Dimension note">
          <TextInput
            disabled={ro}
            placeholder="e.g. base 4 × 4 in, plate area 3 × 2 in"
            defaultValue={p.dim_note ?? ""}
            onBlur={(e) => {
              if (e.target.value !== (p.dim_note ?? ""))
                void save({ dim_note: e.target.value.trim() || null }, "Note saved");
            }}
          />
        </Field>
      </div>
      {!ro && p.shape && others.length > 0 && (
        <Button
          size="sm"
          variant="outline"
          className="w-fit rounded-full"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const { error } = await supabase
              .from("products")
              .update({ shape: p.shape, updated_at: new Date().toISOString() })
              .in(
                "id",
                others.map((x) => x.id),
              );
            setBusy(false);
            if (error) toast.error(errMsg(error));
            else {
              toast.success(
                `Shape ${p.shape} set on ${others.length} other size${others.length === 1 ? "" : "s"}`,
              );
              await inv("products");
            }
          }}
        >
          Same shape ({p.shape}) on the other {others.length} size{others.length === 1 ? "" : "s"}
        </Button>
      )}
    </div>
  );
}
