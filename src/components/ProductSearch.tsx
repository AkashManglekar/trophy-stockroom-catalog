import { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type SearchableProduct = {
  id: string;
  code: string;
  friendly_name: string;
  stock?: number | null;
  alias_codes?: string[] | null;
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[\s·\-_/]+/g, " ")
    .trim();

/** Ranked matches for a typed query: every word must appear in the code, aliases or name. */
export function searchProducts<P extends SearchableProduct>(
  products: P[],
  q: string,
  max = 30,
): P[] {
  const words = norm(q).split(" ").filter(Boolean);
  if (!words.length) return products.slice(0, max);
  const scored: { p: P; s: number }[] = [];
  for (const p of products) {
    const code = p.code.toLowerCase();
    const hay = norm(`${p.code} ${(p.alias_codes ?? []).join(" ")} ${p.friendly_name}`);
    if (!words.every((w) => hay.includes(w))) continue;
    const q0 = q.trim().toLowerCase();
    const s =
      code === q0
        ? 0
        : code.startsWith(q0)
          ? 1
          : (p.alias_codes ?? []).some((a) => a.toLowerCase() === q0)
            ? 2
            : 3;
    scored.push({ p, s });
  }
  return scored
    .sort((a, b) => a.s - b.s || a.p.code.localeCompare(b.p.code, undefined, { numeric: true }))
    .slice(0, max)
    .map((x) => x.p);
}

/** Type a code or name to find a product — for long product lists where a dropdown is unusable. */
export function ProductSearch<P extends SearchableProduct>({
  products,
  value,
  onChange,
  placeholder = "Search code or name…",
  className,
  disabled,
  showStock = true,
  "aria-label": ariaLabel,
}: {
  products: P[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  showStock?: boolean;
  "aria-label"?: string;
}) {
  const sel = products.find((p) => p.id === value);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const list = useMemo(() => searchProducts(products, q), [products, q]);
  const ref = useRef<HTMLInputElement>(null);
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    setQ("");
  };
  const label = (p: P) =>
    `${p.code} · ${p.friendly_name}${showStock && p.stock != null ? ` · ${p.stock} in stock` : ""}`;
  return (
    <div className={cn("relative", className)}>
      <input
        ref={ref}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-autocomplete="list"
        disabled={disabled}
        className={cn(
          "h-10 w-full rounded-xl border bg-background px-3 pr-8 text-sm outline-none focus:ring-2 focus:ring-ring",
          sel && !open && "font-medium",
        )}
        placeholder={sel ? label(sel) : placeholder}
        value={open ? q : sel ? label(sel) : ""}
        onFocus={() => {
          setOpen(true);
          setQ("");
          setHi(0);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onChange={(e) => {
          setQ(e.target.value);
          setHi(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(h + 1, list.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter") {
            const p = list[hi];
            if (open && p) {
              e.preventDefault();
              choose(p.id);
              ref.current?.blur();
            }
          } else if (e.key === "Escape") {
            setOpen(false);
            ref.current?.blur();
          }
        }}
      />
      {sel && !disabled && (
        <button
          type="button"
          aria-label="Clear product"
          className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          onMouseDown={(e) => {
            e.preventDefault();
            onChange("");
          }}
        >
          <X className="size-4" />
        </button>
      )}
      {open && (
        <ul
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full min-w-64 overflow-auto rounded-xl border bg-popover p-1 text-sm shadow-lg"
        >
          {list.length === 0 ? (
            <li className="px-3 py-2 text-muted-foreground">No product matches “{q}”</li>
          ) : (
            list.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={p.id === value}
                className={cn(
                  "flex cursor-pointer items-baseline gap-2 rounded-lg px-2.5 py-1.5",
                  i === hi && "bg-muted",
                  p.id === value && "font-semibold",
                )}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(p.id);
                  ref.current?.blur();
                }}
              >
                <span className="font-mono text-xs">{p.code}</span>
                <span className="min-w-0 flex-1 truncate">{p.friendly_name}</span>
                {showStock && p.stock != null && (
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {p.stock} in stock
                  </span>
                )}
              </li>
            ))
          )}
          {list.length === 30 && (
            <li className="px-3 py-1.5 text-xs text-muted-foreground">
              Keep typing to narrow down…
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
