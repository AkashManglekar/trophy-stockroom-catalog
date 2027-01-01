import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  Heart,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Search,
  X,
} from "lucide-react";
import { likeDesign, type CatalogueData, type CatalogueItem } from "@/lib/catalogue.functions";
import { OUT_NOTE, OutStamp } from "@/components/OutOfStock";
import { cn } from "@/lib/utils";
import { QuoteCart, useQuoteCart } from "@/components/QuoteCart";
import { LOGO_BLUE, LOGO_MARK, LOGO_WHITE } from "@/lib/domain";
import { BrandMark } from "@/components/BrandMark";
import { swatchOf, variantAxes } from "@/lib/variants";
/** Hearts kept in this browser; each like/unlike is counted on the server (one per browser). */
const LIKES_KEY = "sgn-likes";
const VISITOR_KEY = "sgn-visitor";
function useLikes() {
  const [liked, setLiked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    try {
      setLiked(new Set(JSON.parse(localStorage.getItem(LIKES_KEY) ?? "[]") as string[]));
    } catch {
      /* private mode */
    }
  }, []);
  const toggle = (code: string) => {
    const on = !liked.has(code);
    const next = new Set(liked);
    if (on) next.add(code);
    else next.delete(code);
    setLiked(next);
    let visitor = "";
    try {
      localStorage.setItem(LIKES_KEY, JSON.stringify([...next]));
      visitor = localStorage.getItem(VISITOR_KEY) ?? "";
      if (!visitor) {
        visitor = crypto.randomUUID();
        localStorage.setItem(VISITOR_KEY, visitor);
      }
    } catch {
      visitor = visitor || crypto.randomUUID();
    }
    void likeDesign({ data: { code, visitor, on } }).catch(() => undefined);
  };
  return { liked, toggle };
}

const PRICE_BANDS = [
  { k: "", label: "Any price" },
  { k: "u500", label: "Under ₹500", lo: 0, hi: 499.99 },
  { k: "500-1000", label: "₹500 – ₹1,000", lo: 500, hi: 1000 },
  { k: "1000-2500", label: "₹1,000 – ₹2,500", lo: 1000.01, hi: 2500 },
  { k: "2500+", label: "Above ₹2,500", lo: 2500.01, hi: Infinity },
  { k: "por", label: "Contact for price" },
  { k: "offer", label: "On offer" },
] as const;
const SORTS = [
  { k: "", label: "Featured" },
  { k: "price-asc", label: "Price: low to high" },
  { k: "price-desc", label: "Price: high to low" },
  { k: "new", label: "Newest first" },
  { k: "name", label: "A–Z" },
] as const;
type Filters = { q: string; g: string; sport: string; price: string; sort: string };
const NO_FILTERS: Filters = { q: "", g: "", sport: "", price: "", sort: "" };

/** Does any size of the item fall in the price band? */
function inBand(it: CatalogueItem, band: string) {
  if (!band) return true;
  if (band === "por") return it.variants.some((v) => v.price == null) || it.price == null;
  if (band === "offer") return it.off != null;
  const b = PRICE_BANDS.find((x) => x.k === band);
  if (!b || !("lo" in b)) return true;
  return it.variants.some((v) => v.price != null && v.price >= b.lo && v.price <= b.hi);
}

const SITE = "https://catalogue.sportagon.in";
const PHONE = "+91 72760 88888";
const PHONE_E164 = "+917276088888";
const SHARE_TITLE = "Sportagon Trophy Catalogue — Trophies, Medals & Awards";
const SHARE_DESC =
  "Browse Sportagon's trophies, medals and mementos for tournaments, schools and corporate events — with codes, prices and photos. Enquiries: +91 72760 88888.";
const SHARE_IMAGE = `${SITE}/brand/og-catalogue.jpg`;

/** Page title, search snippet and link preview (WhatsApp, Facebook, LinkedIn, X, iMessage). */
export const catalogueHead = () => ({
  meta: [
    { title: SHARE_TITLE },
    { name: "description", content: SHARE_DESC },
    { name: "robots", content: "index, follow" },
    { property: "og:site_name", content: "Sportagon" },
    { property: "og:type", content: "website" },
    { property: "og:locale", content: "en_IN" },
    { property: "og:url", content: SITE },
    { property: "og:title", content: SHARE_TITLE },
    { property: "og:description", content: SHARE_DESC },
    { property: "og:image", content: SHARE_IMAGE },
    { property: "og:image:secure_url", content: SHARE_IMAGE },
    { property: "og:image:type", content: "image/jpeg" },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { property: "og:image:alt", content: "Sportagon Trophy Catalogue" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: SHARE_TITLE },
    { name: "twitter:description", content: SHARE_DESC },
    { name: "twitter:image", content: SHARE_IMAGE },
  ],
  links: [{ rel: "canonical", href: SITE }],
});

export function CatalogueError() {
  return (
    <div className="grid min-h-dvh place-items-center p-6 text-center text-sm text-muted-foreground">
      The catalogue is being updated. Please check back soon.
    </div>
  );
}

const inr = (n: number) =>
  "₹" +
  Number(n).toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
    maximumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2,
  });
/** Price with the MRP struck through and the % off, when on offer. */
function PriceTag({
  now,
  was,
  off,
  dark,
}: {
  now: number | null;
  was: number | null;
  off: number | null;
  dark?: boolean;
}) {
  if (now == null) return <>{priceText(now)}</>;
  if (was == null || !off) return <>{inr(now)}</>;
  return (
    <span className="inline-flex flex-wrap items-baseline justify-end gap-x-1.5">
      <s
        className={cn(
          "text-[12px] font-semibold sm:text-[13px]",
          dark ? "text-white/60" : "text-muted-foreground",
        )}
        aria-label={`MRP ${inr(was)}`}
      >
        {inr(was)}
      </s>
      <span className={dark ? "" : "text-[#0A7D3B]"}>{inr(now)}</span>
    </span>
  );
}
/** "25% OFF" on the photo of an item on offer. */
function OfferBadge({ off, className }: { off: number | null; className?: string }) {
  if (!off) return null;
  return (
    <span
      className={cn(
        "pointer-events-none absolute left-12 top-3 z-[3] rounded-full bg-[#0A7D3B] px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-white shadow-sm",
        className,
      )}
    >
      {Number.isInteger(off) ? off : off.toFixed(1)}% off
    </span>
  );
}
/** A price, or "Contact for price" for customised / not-yet-priced items. */
const priceText = (n: number | null) => (n == null ? "Contact for price" : inr(n));

/** The public trophy catalogue page body (used on catalogue.sportagon.in and /catalogue). */
export function CatalogueView({ data }: { data: CatalogueData }) {
  const likes = useLikes();
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const { q, g } = f;
  const upd = (patch: Partial<Filters>) => setF((x) => ({ ...x, ...patch }));
  const setQ = (v: string) => upd({ q: v });
  const setG = (v: string) => upd({ g: v });
  const [lb, setLb] = useState<{ item: CatalogueItem; i: number; size: number } | null>(null);
  const groups = useMemo(() => [...new Set(data.items.map((x) => x.group))], [data.items]);
  const sports = useMemo(
    () => [...new Set(data.items.map((x) => x.sport).filter(Boolean))].sort(),
    [data.items],
  );

  // Filters live in the address, so a filtered view can be shared or bookmarked.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    setF({
      q: u.get("q") ?? "",
      g: u.get("type") ?? "",
      sport: u.get("sport") ?? "",
      price: u.get("price") ?? "",
      sort: u.get("sort") ?? "",
    });
  }, []);
  useEffect(() => {
    const u = new URLSearchParams(window.location.search);
    const put = (k: string, v: string) => (v ? u.set(k, v) : u.delete(k));
    put("q", f.q.trim());
    put("type", f.g);
    put("sport", f.sport);
    put("price", f.price);
    put("sort", f.sort);
    u.delete("page");
    const qs = u.toString();
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`)
      window.history.replaceState(window.history.state, "", next);
  }, [f]);

  const base = data.items.filter(
    (x) =>
      (!f.sport || x.sport === f.sport) &&
      inBand(x, f.price) &&
      (!q.trim() ||
        `${x.code} ${x.name} ${x.description} ${x.sport} ${x.material} ${x.variants.map((v) => `${v.sku} ${v.label}`).join(" ")}`
          .toLowerCase()
          .includes(q.trim().toLowerCase())),
  );
  const filtered = base.filter((x) => !g || x.group === g);
  const list = useMemo(() => {
    const out = [...filtered];
    // Sorted by the "from" price shown on the card; contact-for-price items go last.
    const p = (x: CatalogueItem, desc: boolean) => x.price ?? (desc ? -Infinity : Infinity);
    if (f.sort === "price-asc") out.sort((a, b) => p(a, false) - p(b, false));
    else if (f.sort === "price-desc") out.sort((a, b) => p(b, true) - p(a, true));
    else if (f.sort === "new") out.sort((a, b) => b.addedAt.localeCompare(a.addedAt));
    else if (f.sort === "name")
      out.sort((a, b) => (a.name || a.code).localeCompare(b.name || b.code));
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.items, f]);
  const active = !!(f.q.trim() || f.g || f.sport || f.price || f.sort);

  return (
    <div className="min-h-dvh bg-background">
      <header className="bg-hero text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="mx-auto flex max-w-6xl flex-col-reverse gap-5 px-4 py-7 sm:flex-row sm:items-center sm:justify-between sm:gap-8 sm:py-10">
          <div className="grid min-w-0 gap-2">
            <h1 className="heading text-3xl sm:text-5xl">Trophy catalogue</h1>
            <p className="max-w-xl text-sm opacity-85">
              Trophies, medals and mementos for tournaments, schools and corporate events. Quote the
              product code when you enquire.
            </p>
          </div>
          <img
            src={LOGO_WHITE}
            alt="Sportagon"
            width={799}
            height={160}
            className="h-8 w-auto max-w-[55vw] shrink-0 self-start object-contain sm:h-11 sm:self-center"
          />
        </div>
      </header>
      <div
        className="sticky top-0 z-20 border-b bg-background/95 backdrop-blur"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="mx-auto grid max-w-6xl gap-2.5 px-4 py-3">
          <label className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <span className="sr-only">Search by product code, sport or size</span>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by product code, sport or size"
              className="h-11 w-full rounded-full border bg-card pl-10 pr-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          {groups.length > 1 && (
            <div
              className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]"
              role="group"
              aria-label="Type"
            >
              {["", ...groups].map((x) => (
                <button
                  key={x || "all"}
                  onClick={() => setG(x)}
                  aria-pressed={g === x}
                  className={cn(
                    "shrink-0 rounded-full border px-3.5 py-2 text-[11.5px] font-bold uppercase tracking-wide text-muted-foreground",
                    g === x && "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {x || "All"}{" "}
                  <span className="opacity-70">
                    {x ? base.filter((i) => i.group === x).length : base.length}
                  </span>
                </button>
              ))}
            </div>
          )}
          <div className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
            {sports.length > 0 && (
              <FilterSelect
                label="Sport"
                value={f.sport}
                onChange={(v) => upd({ sport: v })}
                options={[
                  { k: "", label: "All sports" },
                  ...sports.map((x) => ({ k: x, label: x })),
                ]}
              />
            )}
            <FilterSelect
              label="Price"
              value={f.price}
              onChange={(v) => upd({ price: v })}
              options={PRICE_BANDS.map((b) => ({ k: b.k, label: b.label }))}
            />
            <FilterSelect
              label="Sort"
              value={f.sort}
              onChange={(v) => upd({ sort: v })}
              options={SORTS.map((x) => ({ k: x.k, label: x.label }))}
            />
            {active && (
              <button
                type="button"
                onClick={() => setF(NO_FILTERS)}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-[11.5px] font-bold uppercase tracking-wide text-primary"
              >
                <X className="size-3.5" /> Clear
              </button>
            )}
          </div>
        </div>
      </div>
      <main className="mx-auto grid max-w-6xl gap-4 px-4 py-5">
        <p className="text-xs text-muted-foreground">
          {list.length === data.items.length
            ? `${data.items.length} products`
            : `${list.length} of ${data.items.length} products`}{" "}
          · Prices in INR
        </p>
        {!data.items.length ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            The catalogue is being updated. Please check back soon.
          </div>
        ) : !list.length ? (
          <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            {q.trim()
              ? `No trophies match “${q.trim()}”. Try a product code like TC-1001 or a word from the name.`
              : "No trophies match these filters."}{" "}
            {active && (
              <button
                type="button"
                className="font-semibold text-primary underline"
                onClick={() => setF(NO_FILTERS)}
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 min-[341px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 lg:gap-4">
            {list.map((it) => (
              <ItemCard
                key={it.code}
                it={it}
                onOpen={(i, size) => setLb({ item: it, i, size })}
                liked={likes.liked.has(it.code)}
                onLike={() => likes.toggle(it.code)}
              />
            ))}
          </div>
        )}
      </main>
      <footer
        className="border-t bg-card pb-20"
        style={{ paddingBottom: "calc(5rem + env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-[1.3fr_1fr_1fr] sm:gap-10">
          <div className="grid content-start gap-3">
            <img
              src={LOGO_BLUE}
              alt="Sportagon"
              width={794}
              height={160}
              loading="lazy"
              className="h-8 w-auto self-start justify-self-start"
            />
            <p className="max-w-sm text-sm text-muted-foreground">
              Trophies, medals and mementos for tournaments, schools and corporate events —
              engraving and custom awards on request.
            </p>
          </div>
          <div className="grid content-start gap-3">
            <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-muted-foreground">
              Enquiries
            </h2>
            <ul className="grid gap-2.5 text-sm">
              <li>
                <a
                  href={`tel:${PHONE_E164}`}
                  className="inline-flex items-center gap-2.5 hover:text-primary"
                >
                  <Phone className="size-4 text-primary" /> {PHONE}
                </a>
              </li>
              <li>
                <a
                  href={`https://wa.me/${PHONE_E164.slice(1)}?text=${encodeURIComponent("Hi Sportagon, I'd like a quote for: ")}`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-2.5 hover:text-primary"
                >
                  <MessageCircle className="size-4 text-primary" /> WhatsApp us
                </a>
              </li>
              <li>
                <a
                  href="mailto:play@sportagon.in"
                  className="inline-flex items-center gap-2.5 hover:text-primary"
                >
                  <Mail className="size-4 text-primary" /> play@sportagon.in
                </a>
              </li>
              <li>
                <a
                  href="https://www.sportagon.in"
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-2.5 hover:text-primary"
                >
                  <Globe className="size-4 text-primary" /> www.sportagon.in
                </a>
              </li>
            </ul>
          </div>
          <div className="grid content-start gap-3">
            <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-muted-foreground">
              Ordering
            </h2>
            <ul className="grid gap-2 text-sm text-muted-foreground">
              <li>Quote the product code when you enquire.</li>
              <li>Engraving and customisation are quoted separately.</li>
              <li>Prices in INR. Prices and availability may change.</li>
            </ul>
          </div>
        </div>
        <div className="border-t">
          <p className="mx-auto max-w-6xl px-4 py-4 text-xs text-muted-foreground">
            © {new Date().getFullYear()} Sportagon Technologies Pvt. Ltd.
          </p>
        </div>
      </footer>
      {lb && <Lightbox item={lb.item} start={lb.i} size={lb.size} onClose={() => setLb(null)} />}
      <QuoteCart phoneE164={PHONE_E164} />
    </div>
  );
}

function ItemCard({
  it,
  onOpen,
  liked,
  onLike,
}: {
  it: CatalogueItem;
  onOpen: (i: number, size: number) => void;
  liked: boolean;
  onLike: () => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);
  const [size, setSize] = useState(0);
  const cart = useQuoteCart();
  const v = it.variants[size];
  const inCart = v ? (cart.lines.find((l) => l.sku === v.sku)?.qty ?? 0) : 0;
  const out = v ? !v.inStock : !it.inStock;
  const heart = (
    <button
      type="button"
      onClick={onLike}
      aria-pressed={liked}
      aria-label={liked ? `Unlike ${it.code}` : `Like ${it.code}`}
      title={liked ? "You like this" : "Like"}
      className={cn(
        "absolute left-2 top-2 z-[3] grid size-9 place-items-center rounded-full border bg-white/90 shadow-sm transition-transform active:scale-90",
        liked ? "border-[#E11D48]/40 text-[#E11D48]" : "text-[#0B1B3F]/70 hover:text-[#E11D48]",
      )}
    >
      <Heart className={cn("size-[18px]", liked && "fill-current")} />
    </button>
  );
  const step = (d: number) =>
    track.current?.scrollBy({ left: d * track.current.clientWidth, behavior: "smooth" });
  // Picking a colour or size shows that variant's own photo when it has one.
  const pick = (i: number) => {
    setSize(i);
    const at = photoIndex(it, i);
    const t = track.current;
    if (at >= 0 && t) t.scrollTo({ left: at * t.clientWidth, behavior: "smooth" });
  };
  return (
    <article className="card-lift grid min-w-0 content-start overflow-hidden">
      {it.photos.length ? (
        <div className="group relative border-b bg-white">
          <div
            ref={track}
            className="flex aspect-square snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
            onScroll={(e) =>
              setIdx(
                Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)),
              )
            }
          >
            {it.photos.map((u, i) => (
              <img
                key={u}
                src={`${u}?w=t`}
                alt={`${it.name || it.code} photo ${i + 1}`}
                loading="lazy"
                decoding="async"
                width={480}
                height={480}
                onClick={() => onOpen(i, size)}
                className="h-full w-full flex-[0_0_100%] cursor-zoom-in snap-center bg-white object-contain"
              />
            ))}
          </div>
          <BrandMark size="sm" />
          {out && <OutStamp />}
          <OfferBadge off={v?.off ?? it.off} />
          {heart}
          {it.photos.length > 1 && (
            <>
              <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-[#0B1B3F]/75 px-2 py-0.5 text-[11px] font-bold text-white">
                {it.photos.length} photos
              </span>
              <span className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center gap-1.5">
                {it.photos.map((_, i) => (
                  <i
                    key={i}
                    className={cn(
                      "size-[7px] rounded-full",
                      i === idx ? "bg-primary" : "bg-[#0B1B3F]/25",
                    )}
                  />
                ))}
              </span>
              <button
                onClick={() => step(-1)}
                className="absolute left-2 top-1/2 hidden size-8 -translate-y-1/2 place-items-center rounded-full border bg-white/90 text-[#0B1B3F] opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:hover)]:grid"
                aria-label="Previous photo"
              >
                <ChevronLeft className="size-4" />
              </button>
              <button
                onClick={() => step(1)}
                className="absolute right-2 top-1/2 hidden size-8 -translate-y-1/2 place-items-center rounded-full border bg-white/90 text-[#0B1B3F] opacity-0 transition-opacity group-hover:opacity-100 [@media(hover:hover)]:grid"
                aria-label="Next photo"
              >
                <ChevronRight className="size-4" />
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="relative grid aspect-square place-items-center content-center gap-1 border-b bg-muted p-4 text-center text-xs text-muted-foreground">
          <img src={LOGO_MARK} alt="" loading="lazy" className="mx-auto size-10 opacity-30" />
          Photo coming soon
          {out && <OutStamp />}
          <OfferBadge off={v?.off ?? it.off} />
          {heart}
        </div>
      )}
      <div className="grid min-w-0 gap-1.5 p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-1.5">
          <span className="code-tag rounded-md bg-accent/20 px-2 py-0.5 text-xs text-accent-foreground dark:text-accent">
            {it.code}
          </span>
          <span className="whitespace-nowrap text-base font-extrabold tabular-nums sm:text-lg">
            {priceOf(it, size) == null ? (
              <span className="text-sm font-bold text-primary sm:text-[15px]">
                Contact for price
              </span>
            ) : (
              <PriceTag now={priceOf(it, size)} was={wasOf(it, size)} off={offOf(it, size)} />
            )}
          </span>
        </div>
        <div className="grid min-w-0 gap-0.5">
          {it.name && (
            <h3 className="wrap-any text-[14.5px] font-bold leading-snug sm:text-base">
              {it.name}
            </h3>
          )}
        </div>
        <SizePicker it={it} sel={size} onSel={pick} />
        {out && (
          <p className="text-[12px] font-semibold text-[#C8102E]">
            {v?.label ? `${v.label} is ` : ""}out of stock right now. {OUT_NOTE}.
          </p>
        )}
        {usefulDescription(it) && (
          <p className="wrap-any line-clamp-3 text-[12.5px] text-muted-foreground sm:text-[13px]">
            {it.description}
          </p>
        )}
        {v && (
          <button
            type="button"
            onClick={() =>
              cart.add({
                sku: v.sku,
                code: it.code,
                name: it.name || it.code,
                size: v.label,
                price: v.price,
                out: !v.inStock,
              })
            }
            className={cn(
              "mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-[12.5px] font-bold",
              inCart
                ? "border-primary bg-primary/10 text-primary"
                : "border-primary text-primary hover:bg-primary hover:text-primary-foreground",
            )}
          >
            <Plus className="size-3.5" />
            {inCart
              ? `${inCart} in quote · add`
              : v.price == null
                ? "Ask for a price"
                : "Add to quote"}
          </button>
        )}
      </div>
    </article>
  );
}

const priceOf = (it: CatalogueItem, i: number): number | null =>
  it.variants[i] ? it.variants[i].price : it.price;
/** The size shown when none is picked: the one at the "from" price. */
const shownVariant = (it: CatalogueItem, i: number) =>
  it.variants[i] ?? it.variants.find((v) => v.price === it.price);
const wasOf = (it: CatalogueItem, i: number) => shownVariant(it, i)?.mrp ?? null;
const offOf = (it: CatalogueItem, i: number) => shownVariant(it, i)?.off ?? null;
/** Hide descriptions that only repeat the type ("Medal") or a size/colour. */
const usefulDescription = (it: CatalogueItem) => {
  const d = it.description.trim().toLowerCase();
  if (!d || d === it.group.toLowerCase() || (!!it.name && d === it.name.toLowerCase()))
    return false;
  return !it.variants.some((v) => d.endsWith(v.label.toLowerCase()) && v.label);
};
const photoIndex = (it: CatalogueItem, i: number) => {
  const p = it.variants[i]?.photo;
  return p ? it.photos.indexOf(p) : -1;
};

/** What's selected, in words: "3in · Gold". */

/**
 * Compact variant choice: colour dots and size chips on one wrapping row. Sizes not made in the
 * chosen colour are dimmed (picking one switches to a colour that has it).
 */
function SizePicker({
  it,
  sel,
  onSel,
  dark,
}: {
  it: CatalogueItem;
  sel: number;
  onSel: (i: number) => void;
  dark?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const vs = it.variants;
  const cur = vs[sel] ?? vs[0];
  if (!cur || (vs.length < 2 && !cur.label)) return null;
  const ax = variantAxes(vs);
  const byColour = ax.colours.length > 1;
  const sizes = byColour ? ax.sizes : vs.map((v) => v.label);
  const many = !byColour && sizes.length > 6;
  const chip = (on: boolean, dim: boolean, out = false) =>
    cn(
      out && !on && "border-dashed border-[#C8102E]/60 text-[#C8102E]",
      "min-w-9 rounded-md border px-2 py-0.5 text-center text-[11.5px] font-semibold tabular-nums transition-colors",
      on
        ? dark
          ? "border-white bg-white text-[#0B1B3F]"
          : "border-primary bg-primary text-primary-foreground"
        : dark
          ? "border-white/30 text-white hover:border-white"
          : "bg-card hover:border-primary",
      dim && !on && "opacity-40",
    );
  const sizeChips = (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Size">
      {byColour
        ? ax.sizes.map((s) => {
            const at = ax.find(s, cur.colour);
            const exists = at >= 0;
            const gone = exists && vs[at]?.inStock === false;
            return (
              <button
                key={s || "one"}
                type="button"
                role="radio"
                aria-checked={cur.size === s}
                title={
                  !exists
                    ? `${s} — not in ${cur.colour}`
                    : gone
                      ? `${s} — out of stock, can be ordered`
                      : s
                }
                onClick={() => onSel(ax.choose(sel, { size: s }))}
                className={chip(cur.size === s, !exists, gone)}
              >
                {s || "One size"}
              </button>
            );
          })
        : vs.map((v, i) => (
            <button
              key={v.sku}
              type="button"
              role="radio"
              aria-checked={i === sel}
              onClick={() => {
                onSel(i);
                setOpen(false);
              }}
              title={v.inStock ? v.label : `${v.label} — out of stock, can be ordered`}
              className={chip(i === sel, false, !v.inStock)}
            >
              {v.label}
            </button>
          ))}
    </div>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {byColour && (
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Colour">
          {ax.colours.map((c) => {
            const on = cur.colour === c;
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={c}
                title={c}
                onClick={() => onSel(ax.choose(sel, { colour: c }))}
                className={cn(
                  "size-6 shrink-0 rounded-full ring-1 ring-black/15 transition-shadow",
                  on &&
                    (dark
                      ? "ring-2 ring-white ring-offset-2 ring-offset-[#050B1C]"
                      : "ring-2 ring-primary ring-offset-2 ring-offset-card"),
                )}
                style={{ background: swatchOf(c) }}
              />
            );
          })}
        </div>
      )}
      {(byColour ? ax.sizes.length > 1 : true) &&
        (many ? (
          <div className="grid gap-1.5">
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              className={chip(false, false) + " inline-flex items-center gap-1"}
            >
              {vs.length} sizes
              <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
            </button>
            {open && sizeChips}
          </div>
        ) : (
          sizeChips
        ))}
    </div>
  );
}

function Lightbox({
  item,
  start,
  size: size0,
  onClose,
}: {
  item: CatalogueItem;
  start: number;
  size: number;
  onClose: () => void;
}) {
  const [size, setSize] = useState(size0);
  const track = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(start);
  useEffect(() => {
    const t = track.current;
    if (t) t.scrollLeft = start * t.clientWidth;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") t?.scrollBy({ left: t.clientWidth, behavior: "smooth" });
      if (e.key === "ArrowLeft") t?.scrollBy({ left: -t.clientWidth, behavior: "smooth" });
    };
    window.addEventListener("keydown", key);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", key);
    };
  }, [start, onClose]);
  const step = (d: number) =>
    track.current?.scrollBy({ left: d * track.current.clientWidth, behavior: "smooth" });
  return (
    <div
      className="fixed inset-0 z-50 grid grid-rows-[auto_1fr_auto] bg-[#050B1C] text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`${item.name || item.code} photos`}
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-3"
        style={{ paddingTop: "max(.75rem, env(safe-area-inset-top))" }}
      >
        <span className="code-tag rounded-md bg-white/10 px-2 py-0.5 text-sm text-accent">
          {item.code}
        </span>
        <span className="text-sm opacity-80">
          {item.photos.length > 1 ? `${i + 1} / ${item.photos.length}` : ""}
        </span>
        <button
          onClick={onClose}
          className="grid size-10 place-items-center rounded-full bg-white/10"
          aria-label="Close"
          autoFocus
        >
          <X className="size-5" />
        </button>
      </div>
      <div className="relative grid min-h-0">
        <div
          ref={track}
          className="flex min-h-0 snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
          onScroll={(e) =>
            setI(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))
          }
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          {item.photos.map((u, k) => (
            <img
              key={u}
              src={u}
              alt={`${item.name || item.code} photo ${k + 1}`}
              className="h-full w-full flex-[0_0_100%] snap-center object-contain p-2"
            />
          ))}
        </div>
        <BrandMark size="md" className="bottom-3 right-3" />
        {(item.variants[size] ? !item.variants[size].inStock : !item.inStock) && <OutStamp />}
        <OfferBadge off={offOf(item, size) ?? item.off} className="left-3" />
        {item.photos.length > 1 && (
          <>
            <button
              onClick={() => step(-1)}
              className="absolute left-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-white/15"
              aria-label="Previous photo"
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              onClick={() => step(1)}
              className="absolute right-3 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-white/15"
              aria-label="Next photo"
            >
              <ChevronRight className="size-5" />
            </button>
          </>
        )}
      </div>
      <div
        className="flex items-center justify-between gap-3 px-4 py-3"
        style={{ paddingBottom: "max(.875rem, env(safe-area-inset-bottom))" }}
      >
        <span className="grid min-w-0 gap-1.5">
          <span className="wrap-any font-bold">
            <span className="code-tag mr-2 text-xs opacity-80">{item.code}</span>
            {item.name}
          </span>
          <SizePicker
            it={item}
            sel={size}
            onSel={(k) => {
              setSize(k);
              const at = photoIndex(item, k);
              const t = track.current;
              if (at >= 0 && t) t.scrollTo({ left: at * t.clientWidth, behavior: "smooth" });
            }}
            dark
          />
        </span>
        <span className="whitespace-nowrap text-lg font-extrabold">
          <PriceTag
            now={priceOf(item, size)}
            was={wasOf(item, size)}
            off={offOf(item, size)}
            dark
          />
        </span>
      </div>
    </div>
  );
}

/** A compact pill-shaped select for the catalogue filter bar. */
function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { k: string; label: string }[];
}) {
  return (
    <label
      className={cn(
        "relative inline-flex h-9 shrink-0 items-center rounded-full border bg-card pl-3 pr-8 text-[12.5px] font-semibold",
        value && "border-primary text-primary",
      )}
    >
      <span className="sr-only">{label}</span>
      <span aria-hidden className="mr-1 text-muted-foreground">
        {label}:
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
        aria-label={label}
      >
        {options.map((o) => (
          <option key={o.k} value={o.k}>
            {o.label}
          </option>
        ))}
      </select>
      <span>{options.find((o) => o.k === value)?.label ?? options[0]?.label}</span>
      <ChevronDown className="pointer-events-none absolute right-2.5 size-3.5 text-muted-foreground" />
    </label>
  );
}
