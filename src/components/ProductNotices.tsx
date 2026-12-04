import { Copy, PackageOpen } from "lucide-react";
import type { Product, Vendor } from "@/lib/domain";
import type { VendorCodeClash } from "@/lib/duplicates";
import { Code } from "@/components/kit";
import { Button } from "@/components/ui/button";

/** On the catalogue but not in stock: who to order from, and how it comes into stock. */
export function ListedNotice({ p, vendors }: { p: Product; vendors: Vendor[] }) {
  if (!p.listed_only) return null;
  const v = vendors.find((x) => x.id === p.preferred_vendor_id);
  const code = p.alias_codes?.[0];
  return (
    <div className="flex gap-2 rounded-xl border border-accent/40 bg-accent/10 p-3 text-sm">
      <PackageOpen className="mt-0.5 size-4 shrink-0 text-accent" />
      <p>
        <b>On the catalogue, not stocked.</b> Ordered from{" "}
        {v ? <b>{v.display_name}</b> : "the vendor"}
        {code ? (
          <>
            {" "}
            (their code <Code>{code}</Code>)
          </>
        ) : null}
        . When their bill comes in on Receive, it matches this product by vendor and code and the
        stock lands here.
      </p>
    </div>
  );
}

/** Same vendor + same vendor's code on another product: almost certainly listed twice. */
export function DuplicateNotice({
  clashes,
  products,
  vendors,
  onOpen,
  onMerge,
}: {
  clashes: VendorCodeClash[];
  products: Product[];
  vendors: Vendor[];
  onOpen: (id: string) => void;
  onMerge: (code: string) => void;
}) {
  if (!clashes.length) return null;
  return (
    <div className="grid gap-2 rounded-xl border-2 border-destructive/60 bg-destructive/5 p-3 text-sm">
      <b className="flex items-center gap-1.5 text-destructive">
        <Copy className="size-4" /> Possible duplicate
      </b>
      {clashes.map((c) => {
        const v = vendors.find((x) => x.id === c.vendorId)?.display_name ?? "a vendor";
        return (
          <div key={`${c.vendorId}${c.code}`} className="grid gap-1">
            <span className="text-xs">
              {v}'s code <Code>{c.code}</Code> is also on:
            </span>
            {c.others.map((id) => {
              const o = products.find((x) => x.id === id);
              if (!o) return null;
              return (
                <div key={id} className="flex flex-wrap items-center gap-2 text-xs">
                  <Code>{o.code}</Code>
                  <span className="wrap-any">{o.friendly_name}</span>
                  <span className="text-muted-foreground">· {o.stock} in stock</span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 rounded-full px-2 text-xs"
                    onClick={() => onOpen(id)}
                  >
                    Open
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 rounded-full px-2 text-xs"
                    onClick={() => onMerge(o.code)}
                  >
                    Keep {o.code}, merge this into it
                  </Button>
                </div>
              );
            })}
          </div>
        );
      })}
      <p className="text-xs text-muted-foreground">
        Merging moves this product's stock, bills, vendor prices, photos and sales to the one you
        keep; this code still finds it.
      </p>
    </div>
  );
}
