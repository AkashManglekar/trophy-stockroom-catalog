import { useId, useState } from "react";
import { Camera, ExternalLink, FolderOpen, ImagePlus, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/auth";
import type { ProductDraft, RefData } from "@/lib/domain";
import { variantLabel } from "@/lib/data";
import { photoUrl } from "@/lib/photos";
import type { AddRow, CodeHit, FormPhoto } from "@/lib/product-drafts";
import { Card, CardTitle, Code, Pill } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const MAX_FORM_PHOTOS = 12;
const MODE_LABEL: Record<string, string> = {
  quick: "Quick add",
  photos: "Photos only",
  listing: "Listed, not stocked",
  bill: "Vendor bill",
  stock: "In stock",
};

/** Saved Add product drafts: open one to carry on, or delete it. */
export function SavedProductDrafts({
  drafts,
  openId,
  busy,
  onOpen,
  onDelete,
}: {
  drafts: Omit<ProductDraft, "data">[];
  openId: string | undefined;
  busy: string;
  onOpen: (id: string) => void;
  onDelete: (id: string, label: string) => void;
}) {
  const { userId, canEdit } = useAuth();
  if (!drafts.length) return null;
  return (
    <Card>
      <CardTitle right={<Pill tone="warn">{drafts.length}</Pill>}>Saved drafts</CardTitle>
      <ul className="grid gap-2">
        {drafts.map((r) => {
          const label = r.title || "Untitled draft";
          const isOpen = openId === r.id;
          const thumb = r.photo_paths[0];
          return (
            <li
              key={r.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-card p-2.5"
            >
              {thumb ? (
                <img
                  src={photoUrl(thumb)}
                  alt=""
                  className="size-10 shrink-0 rounded-lg border object-cover"
                />
              ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-muted text-[9px] text-muted-foreground">
                  no photo
                </span>
              )}
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="wrap-any text-sm font-semibold">
                  {label}
                  <Pill className="ml-2">{MODE_LABEL[r.mode] ?? r.mode}</Pill>
                  {isOpen && (
                    <Pill tone="info" className="ml-1">
                      open now
                    </Pill>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">
                  {r.row_count} size{r.row_count === 1 ? "" : "s"} · {r.units} in stock ·{" "}
                  {r.photo_paths.length} photo{r.photo_paths.length === 1 ? "" : "s"}
                  {r.vendor_codes.length ? ` · ${r.vendor_codes.join(", ")}` : ""} · saved{" "}
                  {new Date(r.updated_at).toLocaleString("en-IN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                  {(r.updated_by_email ?? r.created_by_email)
                    ? ` by ${(r.updated_by_email ?? r.created_by_email ?? "").split("@")[0]}`
                    : ""}
                </span>
              </div>
              {!isOpen && (
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  disabled={!!busy}
                  onClick={() => onOpen(r.id)}
                >
                  <FolderOpen className="size-4" /> Open
                </Button>
              )}
              {(r.created_by === userId || canEdit) && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-full text-muted-foreground"
                  disabled={!!busy}
                  aria-label={`Delete draft ${label}`}
                  onClick={() => onDelete(r.id, label)}
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Photos picked before the product exists. They're attached when it goes live. */
export function FormPhotos({
  photos,
  setPhotos,
  rows,
  rowLabel,
}: {
  photos: FormPhoto[];
  setPhotos: (fn: (p: FormPhoto[]) => FormPhoto[]) => void;
  rows: AddRow[];
  rowLabel: (r: AddRow, i: number) => string;
}) {
  const id = useId();
  function pick(files: FileList | null) {
    if (!files?.length) return;
    const imgs = [...files].filter((f) => f.type.startsWith("image/"));
    setPhotos((ps) => [
      ...ps,
      ...imgs.slice(0, Math.max(0, MAX_FORM_PHOTOS - ps.length)).map((f) => ({
        id: crypto.randomUUID(),
        url: URL.createObjectURL(f),
        file: f,
        row: "",
      })),
    ]);
  }
  const btn =
    "inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold uppercase tracking-wide hover:border-primary";
  return (
    <Card>
      <CardTitle>Photos (optional)</CardTitle>
      <p className="text-sm text-muted-foreground">
        Start with a photo if you like, or add them later. One photo covers every size of the
        design; pick a size or colour only when a photo shows that one.
      </p>
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((ph) => (
            <li key={ph.id} className="grid gap-1 rounded-lg border bg-card p-1.5">
              <div className="relative">
                <img src={ph.url} alt="" className="aspect-square w-full rounded object-cover" />
                <button
                  type="button"
                  aria-label="Remove photo"
                  className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-background/90 shadow"
                  onClick={() => setPhotos((ps) => ps.filter((x) => x.id !== ph.id))}
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <select
                aria-label="Which size this photo shows"
                className="h-8 rounded-md border bg-background px-1.5 text-xs"
                value={ph.row}
                onChange={(e) =>
                  setPhotos((ps) =>
                    ps.map((x) => (x.id === ph.id ? { ...x, row: e.target.value } : x)),
                  )
                }
              >
                <option value="">All sizes</option>
                {rows.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    {rowLabel(r, i)}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
      {photos.length < MAX_FORM_PHOTOS && (
        <span className="inline-flex flex-wrap items-center gap-2">
          <label
            htmlFor={`${id}-f`}
            className={cn(btn, "border-accent bg-accent text-accent-foreground")}
          >
            <ImagePlus className="size-4" /> {photos.length ? "Add more" : "Add photos"}
          </label>
          <input
            id={`${id}-f`}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              pick(e.target.files);
              e.target.value = "";
            }}
          />
          <label htmlFor={`${id}-c`} className={btn}>
            <Camera className="size-4" /> Take photo
          </label>
          <input
            id={`${id}-c`}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              pick(e.target.files);
              e.target.value = "";
            }}
          />
        </span>
      )}
    </Card>
  );
}

/** Warns when a row's vendor code already belongs to a product, a saved draft or another row. */
export function CodeHits({
  hits,
  code,
  ref_,
  dupOk,
  setDupOk,
}: {
  hits: CodeHit[];
  code: string;
  ref_: RefData;
  dupOk: boolean;
  setDupOk: (v: boolean) => void;
}) {
  type ProdHit = Extract<CodeHit, { kind: "product" }>;
  const isProd = (h: CodeHit): h is ProdHit => h.kind === "product";
  const prods = hits.filter(isProd).filter((h) => !h.sibling);
  const sibs = hits.filter(isProd).filter((h) => h.sibling);
  const others = hits.filter((h) => h.kind !== "product");
  if (!hits.length) return null;
  return (
    <div className="grid gap-1.5 text-xs">
      {sibs.length > 0 && (
        <div className="grid gap-1 rounded-lg border border-border bg-muted/50 p-2">
          <b>Same vendor code as other sizes of this design — fine</b>
          <span className="text-muted-foreground">
            {sibs
              .map(
                (h) =>
                  `${h.product.code}${variantLabel(h.product, ref_, true) ? ` (${variantLabel(h.product, ref_, true)})` : ""} · ${h.product.stock} in stock`,
              )
              .join(" · ")}
          </span>
        </div>
      )}
      {prods.length > 0 && (
        <div
          className={cn(
            "grid gap-1.5 rounded-lg border p-2",
            dupOk ? "border-border bg-muted/50" : "border-destructive bg-destructive/10",
          )}
        >
          <b className={cn(!dupOk && "text-destructive")}>
            Vendor code “{code.trim()}” already exists — this may be a duplicate
          </b>
          <ul className="grid gap-1">
            {prods.map((h) => (
              <li key={h.product.id} className="flex flex-wrap items-center gap-1.5">
                <Code>{h.product.code}</Code>
                <span className="wrap-any">
                  {h.product.friendly_name || variantLabel(h.product, ref_, true)}
                </span>
                <span className="text-muted-foreground">
                  · {h.product.stock} in stock · matched on {h.via}
                  {h.product.status !== "Active" ? ` · ${h.product.status}` : ""}
                </span>
                <a
                  href={`/products?sel=${h.product.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-primary hover:underline"
                >
                  Open it <ExternalLink className="size-3" />
                </a>
              </li>
            ))}
          </ul>
          <span className="text-muted-foreground">
            Same product? Add stock to it instead (open it → Add / adjust stock) and remove this
            row.
          </span>
          <label className="flex w-fit items-center gap-2 font-semibold">
            <input type="checkbox" checked={dupOk} onChange={(e) => setDupOk(e.target.checked)} />
            It's a different product — add it anyway
          </label>
        </div>
      )}
      {others.map((h) =>
        h.kind === "draft" ? (
          <span key={`d${h.id}`} className="text-warning-foreground dark:text-warning">
            Same code is in the saved draft “{h.title}”.
          </span>
        ) : h.kind === "row" ? (
          <span key={`r${h.index}`} className="text-muted-foreground">
            Same code as row {h.index + 1} — fine if they're colours or sizes of one item.
          </span>
        ) : null,
      )}
    </div>
  );
}
