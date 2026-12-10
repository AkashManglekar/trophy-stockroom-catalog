import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  BookOpen,
  Gauge,
  Inbox,
  Menu,
  TrendingUp,
  LayoutGrid,
  LogOut,
  PackagePlus,
  ReceiptText,
  Settings,
  Shirt,
  Store,
  UploadCloud,
  LineChart,
  Wallet,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { LOGO_WHITE } from "@/lib/domain";
import { UpdateNotice } from "@/components/UpdateNotice";

export type NavKey =
  | "/dashboard"
  | "/receive"
  | "/bills"
  | "/products"
  | "/sales"
  | "/issued"
  | "/enquiries"
  | "/vendors"
  | "/export"
  | "/founder"
  | "/expenses"
  | "/settings"
  | "/guide";
const NAV: { to: NavKey; label: string; short: string; icon: typeof Store; main?: boolean }[] = [
  { to: "/dashboard", label: "Dashboard", short: "Home", icon: Gauge, main: true },
  { to: "/receive", label: "Receive", short: "Receive", icon: PackagePlus, main: true },
  { to: "/bills", label: "Bills", short: "Bills", icon: ReceiptText },
  { to: "/products", label: "Products", short: "Products", icon: LayoutGrid, main: true },
  { to: "/sales", label: "Sales", short: "Sales", icon: TrendingUp },
  { to: "/issued", label: "Issued", short: "Issued", icon: Shirt },
  { to: "/enquiries", label: "Enquiries", short: "Enquiries", icon: Inbox, main: true },
  { to: "/vendors", label: "Vendors", short: "Vendors", icon: Store },
  { to: "/founder", label: "Founder", short: "Founder", icon: LineChart },
  { to: "/expenses", label: "Expenses", short: "Expenses", icon: Wallet },
  { to: "/export", label: "Zoho", short: "Zoho", icon: UploadCloud },
  { to: "/settings", label: "Settings", short: "Settings", icon: Settings },
  { to: "/guide", label: "Guide", short: "Guide", icon: BookOpen },
];

export function AppShell({
  children,
  badges,
}: {
  children: ReactNode;
  badges: Partial<Record<NavKey, number>>;
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const { email, role, signOut } = useAuth();
  const [more, setMore] = useState(false);
  const router = useRouter();
  // Fetch every page's code while the app is idle, so switching tabs never waits for a download.
  useEffect(() => {
    const idle =
      (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback ??
      ((cb: () => void) => window.setTimeout(cb, 1200));
    idle(() => {
      for (const n of NAV) router.preloadRoute({ to: n.to }).catch(() => undefined);
    });
  }, [router]);
  // Zoho is the Super Admin's alone (Settings shows everyone else just their own account).
  const OWNER_ONLY: NavKey[] = ["/export", "/founder", "/expenses"];
  const nav = role === "owner" ? NAV : NAV.filter((n) => !OWNER_ONLY.includes(n.to));
  const extra = nav.filter((n) => !n.main);
  const extraOn = extra.some((n) => path.startsWith(n.to));
  const extraBadge = extra.reduce((a, n) => a + (badges[n.to] ?? 0), 0);
  return (
    <div className="min-h-dvh">
      <header
        className="sticky top-0 z-30 bg-primary text-primary-foreground shadow-sm"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-2.5 xl:max-w-7xl xl:gap-3">
          <Link to="/dashboard" className="flex items-center gap-2.5">
            <img
              src={LOGO_WHITE}
              alt="Sportagon"
              width={799}
              height={160}
              className="h-6 w-auto sm:h-7"
            />
            <span className="border-l border-white/30 pl-2.5 text-[10px] font-semibold uppercase tracking-[0.14em] opacity-75 lg:hidden 2xl:inline">
              Stockroom
            </span>
          </Link>
          <nav className="ml-auto hidden gap-0.5 lg:flex" aria-label="Sections">
            {nav.map((n) => {
              const on = path.startsWith(n.to);
              const b = badges[n.to];
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  className={cn(
                    "relative whitespace-nowrap rounded-full px-1.5 py-1.5 text-[11px] font-bold uppercase tracking-[0.04em] transition-colors xl:px-2.5 xl:text-[11.5px] xl:tracking-wide",
                    on
                      ? "bg-accent text-accent-foreground"
                      : "opacity-80 hover:bg-white/10 hover:opacity-100",
                  )}
                >
                  {n.label}
                  {b ? (
                    <span className="ml-1.5 rounded-full bg-warning px-1.5 text-[10px] text-warning-foreground">
                      {b}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-2 lg:ml-2">
            <span
              className="hidden max-w-40 truncate text-[11px] opacity-80 2xl:inline"
              title={email ?? ""}
            >
              {email} · {role}
            </span>
            <button
              onClick={signOut}
              className="rounded-full p-2 opacity-80 hover:bg-white/10 hover:opacity-100"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-5 px-4 py-5 pb-safe lg:pb-12">{children}</main>
      <UpdateNotice />
      {more && (
        <div
          className="fixed inset-0 z-40 bg-[#050B1C]/40 lg:hidden"
          onClick={() => setMore(false)}
        >
          <div
            className="absolute inset-x-2 grid grid-cols-3 gap-1 rounded-2xl bg-card p-2 shadow-2xl"
            style={{ bottom: "calc(76px + env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            {extra.map((n) => {
              const I = n.icon;
              const b = badges[n.to];
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  onClick={() => setMore(false)}
                  className={cn(
                    "relative grid justify-items-center gap-1 rounded-xl p-3 text-[11px] font-bold uppercase tracking-wide",
                    path.startsWith(n.to) ? "bg-primary text-primary-foreground" : "hover:bg-muted",
                  )}
                >
                  <I className="size-5" />
                  {n.short}
                  {b ? (
                    <span className="absolute right-2 top-2 min-w-4 rounded-full bg-warning px-1 text-center text-[9px] leading-4 text-warning-foreground">
                      {b}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      )}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 bg-primary px-1 pt-1.5 text-primary-foreground shadow-[0_-4px_18px_rgba(0,0,0,.18)] lg:hidden"
        style={{ paddingBottom: "calc(6px + env(safe-area-inset-bottom))" }}
        aria-label="Sections"
      >
        {nav
          .filter((n) => n.main)
          .map((n) => {
            const on = path.startsWith(n.to);
            const b = badges[n.to];
            const I = n.icon;
            return (
              <Link
                key={n.to}
                to={n.to}
                onClick={() => setMore(false)}
                className={cn(
                  "grid min-w-0 justify-items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[10px] font-bold uppercase tracking-wide",
                  on ? "bg-white/15" : "opacity-75",
                )}
              >
                <span className="relative">
                  <I className={cn("size-[22px]", on && "text-accent")} />
                  {b ? (
                    <span className="absolute -right-3 -top-1.5 min-w-4 rounded-full bg-warning px-1 text-center text-[9px] leading-4 text-warning-foreground">
                      {b}
                    </span>
                  ) : null}
                </span>
                <span className="max-w-full truncate">{n.short}</span>
              </Link>
            );
          })}
        <button
          onClick={() => setMore((v) => !v)}
          aria-expanded={more}
          className={cn(
            "grid min-w-0 justify-items-center gap-0.5 rounded-xl px-0.5 py-1.5 text-[10px] font-bold uppercase tracking-wide",
            more || extraOn ? "bg-white/15" : "opacity-75",
          )}
        >
          <span className="relative">
            <Menu className={cn("size-[22px]", (more || extraOn) && "text-accent")} />
            {extraBadge ? (
              <span className="absolute -right-3 -top-1.5 min-w-4 rounded-full bg-warning px-1 text-center text-[9px] leading-4 text-warning-foreground">
                {extraBadge}
              </span>
            ) : null}
          </span>
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
