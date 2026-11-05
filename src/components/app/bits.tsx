// Small shared visual pieces: covers, avatars, stars, rating picker, the
// universal manga card used by every grid in the app, plus the shared
// section header / empty state / sticky control bar / back-to-top button.
"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, BookOpen, Star, StarHalf } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
    <button
      type="button"
      onClick={onOpen}
      aria-label={`View ${item.title}`}
      className="group text-left focus-visible:outline-none"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-md border border-zinc-800/80 bg-zinc-900 shadow-sm transition-all duration-200 group-hover:-translate-y-1 group-hover:border-orange-500/40 group-hover:shadow-lg group-hover:shadow-orange-950/30 group-focus-visible:-translate-y-1 group-focus-visible:border-orange-500/60">
        <Cover src={item.cover} alt={item.title} className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
        {/* hairline gradient keeps titles readable on light covers; not a
            decoration — it's the scrim the badge sits on */}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-zinc-950/50 to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
        {meta && (
          <span className={cn("absolute right-1.5 top-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide shadow backdrop-blur-sm", meta.cls)}>
            {meta.label}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-1.5">
        <p className="line-clamp-2 text-[13px] font-medium leading-snug text-zinc-300 transition-colors group-hover:text-orange-200">{item.title}</p>
        {item.rating != null && <RatingChip rating={item.rating} />}
      </div>
    </button>
  );
}

export const statusBadgeCls = (key: ListKey) => LISTS.find(l => l.key === key)!.cls;

/** The universal shelf-genre dropdown: "All genres" + every genre that exists
 *  on the shelf being browsed, most common first with counts. One component
 *  so the home curated shelf, My shelf and every public profile shelf filter
 *  in exactly the same words. Each view renders it twice — once for the
 *  desktop sticky bar, once for the mobile filter row. */
export function GenreSelect({ value, onChange, counts, triggerCls, ariaLabel = "Filter by genre" }: {
  value: string; // "all" | a vocabulary genre (see src/lib/genres.ts)
  onChange: (v: string) => void;
  counts: [string, number][]; // genres present on the shelf, most common first
  triggerCls: string;
  ariaLabel?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={ariaLabel} className={triggerCls}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 border-zinc-800 bg-zinc-900">
        <SelectItem value="all">All genres</SelectItem>
        {counts.map(([g, n]) => (
          <SelectItem key={g} value={g}>
            {g} <span className="text-zinc-500">· {n}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** View header: small-caps eyebrow + title + one-line description. Gives every
 *  view the same typographic rhythm instead of each inventing its own. */
export function SectionHead({ eyebrow, title, sub, children }: {
  eyebrow: string;
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode; // right-aligned actions (desktop), full-width after (mobile)
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-400/90">
          <span aria-hidden className="inline-block size-1.5 rounded-full bg-orange-500" />
          {eyebrow}
        </p>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-50 sm:text-3xl">{title}</h1>
        {sub && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-zinc-400">{sub}</p>}
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}

/** Shared empty / error state: quiet icon plate, one plain sentence, optional
 *  explanation + actions. Used by every view so empties look deliberate. */
export function EmptyState({ icon: Icon, title, sub, children }: {
  icon: typeof BookOpen;
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-zinc-800 px-4 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-lg border border-zinc-800 bg-zinc-900/70 text-zinc-500">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-zinc-200">{title}</p>
        {sub && <p className="mx-auto max-w-sm text-xs leading-relaxed text-zinc-500">{sub}</p>}
      </div>
      {children && <div className="mt-1 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

/** Sticky control bar that docks under the navbar. A zero-height sentinel +
 *  IntersectionObserver toggle the blur/border so the bar only shows its
 *  "stuck" chrome when content is actually passing underneath — no layout
 *  shift, because sticky keeps its space in the flow. */
export function StickyControls({ children }: { children: ReactNode }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), { rootMargin: "-1px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <div ref={sentinel} aria-hidden className="h-0" />
      <div
        className={cn(
          "sticky top-14 z-20 -mx-1.5 -mt-1 px-1.5 py-1.5 transition-shadow",
          stuck && "bg-zinc-950/90 shadow-[0_1px_0_0_rgba(63,63,70,0.8)] backdrop-blur-md",
        )}
      >
        {children}
      </div>
    </>
  );
}

/** Floating back-to-top. Offsets clear the mobile tab bar (and matches the
 *  sonner toast line — toasts are transient and win on z, which is fine). */
export function BackToTop() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 640);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <button
      type="button"
      aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      className={cn(
        "fixed right-4 z-30 grid size-10 place-items-center rounded-full border border-zinc-700/80 bg-zinc-900/90 text-zinc-300 shadow-lg backdrop-blur transition-all duration-200 hover:border-orange-500/60 hover:text-orange-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/60 active:scale-95 md:right-6",
        "bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.75rem)] md:bottom-6",
        show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0",
      )}
    >
      <ArrowUp className="size-4" />
    </button>
  );
}
