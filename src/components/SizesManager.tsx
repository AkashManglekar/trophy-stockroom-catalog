import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Archive, ArchiveRestore, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { inr, type Product, type RefData } from "@/lib/domain";
import { useInvalidate, variantLabel } from "@/lib/data";
import { withThumbs } from "@/lib/photos";
import { Code, Pill } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Delete a product; the Super Admin can force it through when history blocks a normal delete. */
export async function deleteProduct(
  p: Pick<Product, "id" | "code">,
  isOwner: boolean,
): Promise<boolean> {
  const { data, error } = await supabase.rpc("delete_product", { p_product: p.id });
  if (!error) {
    if (data?.length) await supabase.storage.from("media").remove(withThumbs(data));
    toast.success(`${p.code} deleted`);
    return true;
  }
  if (!isOwner) {
    toast.error(error.message);
    return false;
  }
  if (
    !window.confirm(
      `${error.message}\n\nForce delete ${p.code}? As Super Admin you can remove it anyway: its bill lines, stock history, issues, photos and codes are deleted too (bill headers and sales stay). This can't be undone.`,
    )
  )
    return false;
  const f = await supabase.rpc("force_delete_product", { p_product: p.id });
  if (f.error) {
    toast.error(f.error.message);
    return false;
  }
  if (f.data?.length) await supabase.storage.from("media").remove(withThumbs(f.data));
  toast.success(`${p.code} force deleted`);
  return true;
}

/** Every size / colour of the design: open, archive or restore, delete. */
export function SizesManager({
  p,
  all,
  ref_,
  manyFinishes,
  onPick,
  onClose,
}: {
  p: Product;
  all: Product[];
  ref_: RefData;
  manyFinishes: boolean;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const { canEdit, canPublish, isOwner } = useAuth();
  const inv = useInvalidate();
  const [busy, setBusy] = useState("");

  async function setStatus(x: Product, status: string) {
    setBusy(x.id);
    const { error } = await supabase
      .from("products")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", x.id);
    setBusy("");
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`${x.code} ${status === "Archived" ? "archived" : "restored"}`);
    await inv("products");
  }
  async function remove(x: Product) {
    if (!window.confirm(`Delete ${x.code}? This can't be undone.`)) return;
    setBusy(x.id);
    const ok = await deleteProduct(x, isOwner);
    setBusy("");
    if (!ok) return;
    const left = all.filter((y) => y.id !== x.id && y.status !== "Archived");
    if (x.id === p.id) {
      if (left[0]) onPick(left[0].id);
      else onClose();
    }
    await inv("products", "photos", "vendor_codes", "families");
  }

  return (
    <section className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-extrabold uppercase tracking-[0.1em] text-muted-foreground">
          Sizes &amp; colours · {all.length}
        </h4>
        {canPublish && (
          <Link
            to="/products/new"
            search={{ family: p.family_id, quick: true }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <Plus className="size-3.5" /> Add a size (no bill needed)
          </Link>
        )}
      </div>
      <ul className="grid gap-1.5">
        {all.map((x) => {
          const archived = x.status === "Archived";
          return (
            <li
              key={x.id}
              className={cn(
                "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border px-2.5 py-1.5 text-sm",
                x.id === p.id && "border-primary bg-primary/5",
                archived && "opacity-70",
              )}
            >
              <button
                type="button"
                className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 text-left"
                onClick={() => onPick(x.id)}
              >
                <b>{variantLabel(x, ref_, manyFinishes) || "—"}</b>
                <Code>{x.code}</Code>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {x.stock} in stock · {inr(x.mrp)}
                </span>
                {archived && <Pill>archived</Pill>}
              </button>
              {canEdit && (
                <span className="flex gap-1">
                  {archived ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-full px-2 text-xs"
                      disabled={!!busy}
                      onClick={() => setStatus(x, "Active")}
                    >
                      <ArchiveRestore className="size-3.5" /> Restore
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 rounded-full px-2 text-xs"
                      disabled={!!busy}
                      onClick={() => setStatus(x, "Archived")}
                    >
                      <Archive className="size-3.5" /> Archive
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 rounded-full px-2 text-xs text-destructive"
                    disabled={!!busy}
                    aria-label={`Delete ${x.code}`}
                    onClick={() => remove(x)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">
        Archive hides a size everywhere and keeps its history; delete only works for sizes never
        received on a bill and with no stock
        {isOwner ? " — as Super Admin you can force delete anything" : ""}.
      </p>
    </section>
  );
}
