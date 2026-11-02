// Small shared visual pieces: covers, avatars, stars, rating picker, and the
// universal manga card used by every grid in the app.
"use client";

import { useState } from "react";
import { BookOpen, Star, StarHalf } from "lucide-react";
import { cn } from "@/lib/utils";
import { accentOf, LISTS, listMeta, type LibItem, type ListKey } from "./types";

export function Cover({ src, alt, className }: { src: string | null; alt: string; className?: string }) {
  const [err, setErr] = useState(false);
  if (!src || err)
    return (
      <div className={cn("flex items-center justify-center bg-gradient-to-br from-zinc-800 to-zinc-900", className)} aria-hidden>
        <BookOpen className="size-8 text-zinc-700" />
      </div>
    );
  return <img src={src} alt={alt} loading="lazy" className={className} onError={() => setErr(true)} />;
}

export function Avatar({ name, accent, size = "md", className }: { name: string; accent: string; size?: "sm" | "md" | "lg"; className?: string }) {
  const a = accentOf(accent);
  return (
    <span
      className={cn(
        "grid shrink-0 select-none place-items-center rounded-full bg-gradient-to-br font-bold text-zinc-950 shadow-inner",
        a.grad,
        size === "sm" && "size-8 text-sm",
        size === "md" && "size-10 text-base",
        size === "lg" && "size-16 text-2xl sm:size-20 sm:text-3xl",
        className,
      )}
      aria-hidden
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

/** 5-star display of a 0-10 rating (half-star precision). */
export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-px", className)} aria-label={`Rated ${value} out of 10`}>
      {[1, 2, 3, 4, 5].map(i => {
        if (value >= i * 2) return <Star key={i} className="size-3.5 fill-amber-400 text-amber-400" />;
        if (value >= i * 2 - 1) return <StarHalf key={i} className="size-3.5 fill-amber-400 text-amber-400" />;
        return <Star key={i} className="size-3.5 text-amber-400/40" />;
      })}
    </span>
  );
}

/** Compact "★ 8" chip shown under card titles. */
export function RatingChip({ rating }: { rating: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
      <Star className="size-3 fill-amber-400 text-amber-400" />
      {rating}/10
    </span>
  );
}

/** 10-star rating picker — click a star to rate, click it again to clear. */
export function RatingPicker({ value, onChange }: { value: number | null; onChange: (n: number | null) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-0.5" onMouseLeave={() => setHover(null)} role="radiogroup" aria-label="Your rating out of 10">
        {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} out of 10`}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(value === n ? null : n)}
            className="rounded-sm p-1.5 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/50 sm:p-1"
          >
            <Star
              className={cn(
                "size-5 transition-colors sm:size-4",
                n <= shown ? "fill-amber-400 text-amber-400" : "text-zinc-600 hover:text-amber-400/60",
              )}
            />
          </button>
        ))}
      </div>
      <span className="min-w-11 text-sm font-semibold text-amber-300">{(hover ?? value) != null ? `${shown}/10` : "–"}</span>
    </div>
  );
}

/**
 * The universal manga grid card.
 * `badge` is whose list-status the corner chip shows (the viewer's on the home
 * shelf, the shelf owner's on profiles); `rating` is the shelf owner's rating.
 */
export function MangaCard({
  item, badge, onOpen,
}: {
  item: Pick<LibItem, "id" | "title" | "cover" | "rating">;
  badge: ListKey | null;
  onOpen: () => void;
}) {
  const meta = badge ? listMeta(badge) : null;
  return (
    <button type="button" onClick={onOpen} aria-label={`View ${item.title}`} className="group text-left focus-visible:outline-none">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg border border-zinc-800/80 bg-zinc-900 shadow-sm transition-all duration-200 group-hover:-translate-y-1 group-hover:border-orange-500/50 group-hover:shadow-lg group-hover:shadow-orange-950/40 group-focus-visible:border-orange-500/60">
        <Cover src={item.cover} alt={item.title} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        {meta && (
          <span className={cn("absolute right-1.5 top-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold shadow backdrop-blur-sm", meta.cls)}>
            {meta.label}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-1.5">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug text-zinc-300 transition-colors group-hover:text-orange-300">{item.title}</p>
        {item.rating != null && <RatingChip rating={item.rating} />}
      </div>
    </button>
  );
}

export const statusBadgeCls = (key: ListKey) => LISTS.find(l => l.key === key)!.cls;
