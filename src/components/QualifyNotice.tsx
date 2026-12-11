import { Link } from "@tanstack/react-router";
import { useQualifications } from "@/lib/data";

/** Dashboard nudge: Zoho invoices that don't count until someone qualifies them. */
export function QualifyNotice() {
  const q = useQualifications();
  const n = (q.data ?? []).filter((x) => ["pending", "changed"].includes(x.status)).length;
  if (!n) return null;
  return (
    <Link
      to="/sales"
      search={{ tab: "zoho" }}
      className="flex items-center justify-between gap-2 rounded-xl border border-warning bg-warning/10 p-3 text-sm hover:bg-warning/15"
    >
      <span>
        <b>
          {n} Zoho invoice{n === 1 ? "" : "s"} to qualify
        </b>{" "}
        — sales, profit and stock below don't include {n === 1 ? "it" : "them"} yet.
      </span>
      <span className="font-semibold text-primary">Qualify →</span>
    </Link>
  );
}
