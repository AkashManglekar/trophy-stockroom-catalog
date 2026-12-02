import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Page numbers to show: first, last, current ±1, with gaps ("…"). */
export function pageList(page: number, pages: number): (number | "…")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const out: (number | "…")[] = [];
  let prev = 0;
  for (const n of [...keep].sort((a, b) => a - b)) {
    if (n - prev > 1) out.push("…");
    out.push(n);
    prev = n;
  }
  return out;
}

/** Clamp a requested page into range for `total` items. */
export const pageCount = (total: number, size: number) => Math.max(1, Math.ceil(total / size));

/** "Showing 25–48 of 123" with previous / numbered / next buttons. */
export function Pager({
  page,
  total,
  size,
  onPage,
  noun = "products",
  className,
}: {
  page: number;
  total: number;
  size: number;
  onPage: (p: number) => void;
  noun?: string;
  className?: string;
}) {
  const pages = pageCount(total, size);
  if (total <= size) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const btn =
    "inline-grid h-9 min-w-9 place-items-center rounded-full border bg-card px-2.5 text-sm font-semibold disabled:opacity-40";
  return (
    <nav
      aria-label="Pages"
      className={cn("flex flex-wrap items-center justify-between gap-2", className)}
    >
      <span className="text-xs text-muted-foreground">
        Showing {from}–{to} of {total} {noun}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={btn}
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" />
        </button>
        {pageList(page, pages).map((n, i) =>
          n === "…" ? (
            <span key={`g${i}`} className="px-1 text-muted-foreground">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              className={cn(btn, n === page && "border-primary bg-primary text-primary-foreground")}
              aria-current={n === page ? "page" : undefined}
              onClick={() => onPage(n)}
            >
              {n}
            </button>
          ),
        )}
        <button
          type="button"
          className={btn}
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" />
        </button>
      </span>
    </nav>
  );
}
