import { useState } from "react";
import { toast } from "sonner";
import { UploadCloud } from "lucide-react";
import { errMsg, useInvalidate } from "@/lib/data";
import { pushCatalogueToZoho, type CataloguePush as Push } from "@/lib/zoho-sync.functions";
import { Card, CardTitle } from "@/components/kit";
import { Button } from "@/components/ui/button";

/** Create / refresh one Zoho item per product size (SKU = code, rate = selling price). */
export function CataloguePush() {
  const inv = useInvalidate();
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null);
  const [res, setRes] = useState<{
    created: number;
    updated: number;
    unchanged: number;
    failed: string[];
  } | null>(null);

  async function run() {
    setBusy(true);
    setRes(null);
    const t = { created: 0, updated: 0, unchanged: 0, failed: [] as string[] };
    try {
      let offset: number | null = 0;
      while (offset != null) {
        const r: Push = await pushCatalogueToZoho({ data: { offset } });
        t.created += r.created;
        t.updated += r.updated;
        t.unchanged += r.unchanged;
        t.failed.push(...r.failed);
        setProg({ done: r.next ?? r.total, total: r.total });
        offset = r.next;
      }
      setRes(t);
      toast.success(
        `Catalogue in Zoho: ${t.created} created · ${t.updated} price${t.updated === 1 ? "" : "s"} updated · ${t.unchanged} already right`,
      );
      await inv("sales");
    } catch (e) {
      setRes(t);
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>Catalogue in Zoho</CardTitle>
      <p className="text-sm text-muted-foreground">
        Every active product size becomes a Zoho item with its code as the SKU and its selling price
        (before GST) as the rate. Invoice trophies, jerseys and infrastructure with these items — on
        any invoice, events included — and stock comes off by itself. Run again after price changes;
        existing items only get their price refreshed.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={() => void run()}>
          <UploadCloud className="size-4" /> {busy ? "Sending…" : "Send catalogue & prices to Zoho"}
        </Button>
        {prog && (
          <span className="text-sm tabular-nums text-muted-foreground">
            {prog.done} of {prog.total} sizes
          </span>
        )}
      </div>
      {res && (
        <p className="text-sm">
          {res.created} created · {res.updated} prices updated · {res.unchanged} already right
          {res.failed.length > 0 && (
            <span className="block text-destructive">
              Not sent: {res.failed.slice(0, 6).join("; ")}
              {res.failed.length > 6 ? ` +${res.failed.length - 6} more` : ""}
            </span>
          )}
        </p>
      )}
    </Card>
  );
}
