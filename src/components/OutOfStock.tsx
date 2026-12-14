import { cn } from "@/lib/utils";

export const OUT_NOTE = "Can still be ordered — delivery takes longer";

/**
 * "Temporarily out of stock" stamp laid over a product photo (public and internal catalogue).
 * Sits inside a `relative` box; never blocks taps on the photo.
 */
export function OutStamp({ size = "md", className }: { size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-label={`Temporarily out of stock. ${OUT_NOTE}`}
      className={cn(
        "pointer-events-none absolute inset-x-0 top-1/2 z-[2] flex -translate-y-1/2 justify-center",
        className,
      )}
    >
      <span
        className={cn(
          "grid max-w-[92%] -rotate-6 place-items-center rounded-md border-[2.5px] border-[#C8102E] bg-white/90 text-center font-extrabold uppercase leading-none tracking-wide text-[#C8102E] shadow-sm backdrop-blur-[1px]",
          size === "sm"
            ? "gap-0.5 px-1.5 py-1 text-[10px]"
            : "gap-1 px-2.5 py-1.5 text-[13px] sm:text-[15px]",
        )}
      >
        <span className="grid gap-0.5">
          <span>Temporarily</span>
          <span>out of stock</span>
        </span>
        <span
          className={cn(
            "font-bold normal-case tracking-normal text-[#0B1B3F]",
            size === "sm" ? "max-w-[9rem] text-[8px] leading-tight" : "max-w-[12rem] text-[10px] leading-tight sm:text-[11px]",
          )}
        >
          {OUT_NOTE}
        </span>
      </span>
    </span>
  );
}
