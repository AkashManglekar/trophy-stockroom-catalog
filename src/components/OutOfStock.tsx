import { cn } from "@/lib/utils";

export const OUT_NOTE = "Can still be ordered — delivery takes longer";

/**
 * Small "Out of stock" stamp in the bottom-left corner of a product photo (public and internal
 * catalogue). Sits inside a `relative` box; never blocks taps on the photo.
 */
export function OutStamp({ size = "md", className }: { size?: "sm" | "md"; className?: string }) {
  return (
    <span
      aria-label={`Temporarily out of stock. ${OUT_NOTE}`}
      title={`Temporarily out of stock. ${OUT_NOTE}`}
      className={cn(
        "pointer-events-none absolute bottom-2 left-2 z-[2] -rotate-3 rounded-[3px] border-[1.5px] border-[#C8102E] bg-white/90 px-1 py-[1px] font-extrabold uppercase leading-tight tracking-wide text-[#C8102E] shadow-sm",
        size === "sm" ? "text-[8px]" : "text-[9px] sm:text-[10px]",
        className,
      )}
    >
      Out of stock
    </span>
  );
}
