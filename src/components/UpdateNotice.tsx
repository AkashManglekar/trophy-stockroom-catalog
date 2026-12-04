import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

declare const __BUILD_ID__: string | undefined;
const MINE = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";
const EVERY = 5 * 60 * 1000;

/**
 * An open tab keeps running the version it loaded. This checks which build is live (every few
 * minutes and whenever the tab comes back into view) and offers a refresh when a newer one is out.
 */
export function UpdateNotice() {
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (MINE === "dev") return;
    let alive = true;
    const check = async () => {
      try {
        const r = await fetch("/__build", { cache: "no-store" });
        if (!r.ok) return;
        const { build } = (await r.json()) as { build?: string };
        if (alive && build && build !== "dev" && build !== MINE) setStale(true);
      } catch {
        /* offline — try again later */
      }
    };
    const onShow = () => {
      if (document.visibilityState === "visible") void check();
    };
    void check();
    const t = window.setInterval(check, EVERY);
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      window.clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  if (!stale) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-20 z-50 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-full bg-primary px-4 py-2 text-sm text-primary-foreground shadow-lg sm:bottom-6"
    >
      <span>A new version of the app is out.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="inline-flex items-center gap-1 rounded-full bg-primary-foreground px-3 py-1 text-xs font-bold uppercase tracking-wide text-primary"
      >
        <RefreshCw className="size-3.5" /> Refresh
      </button>
    </div>
  );
}
