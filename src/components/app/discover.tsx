// Discover: browse every reader's shelf. Cards show a cover mosaic, stats and
// a like button; clicking one opens the full public profile.
"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, BookOpen, Compass, Heart, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api } from "./api";
import { useApp } from "./ctx";
import { Avatar, Cover, EmptyState, SectionHead } from "./bits";
import { fmtCount, type ProfileSummary } from "./types";

const SORTS = [
  { value: "likes", label: "Most liked" },
  { value: "new", label: "Newest readers" },
  { value: "items", label: "Most manga" },
] as const;

export function DiscoverView() {
  const { user, setAuthOpen, openProfile, liked, likeToggle } = useApp();
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("likes");
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [req, setReq] = useState(0);

  // resets live in handlers; the effect only fetches (async setState only)
  const changeSort = (s: (typeof SORTS)[number]["value"]) => {
    setSort(s);
    setProfiles(null);
    setError(false);
    setReq(n => n + 1);
  };

  useEffect(() => {
    let alive = true;
    api(`/api/profiles?sort=${sort}`)
      .then(r => r.json())
      .then((d: { profiles?: ProfileSummary[] }) => {
        if (!alive) return;
        if (Array.isArray(d.profiles)) setProfiles(d.profiles);
        else setError(true);
      })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [sort, req]);

  const like = async (p: ProfileSummary) => {
    if (!user) {
      setAuthOpen(true);
      toast("Sign in to like shelves and climb the rankings");
      return;
    }
    const r = await likeToggle(p.username);
    if (r) {
      setProfiles(prev => prev?.map(x => x.username === p.username ? { ...x, likes: r.likes, liked: r.liked } : x) ?? prev);
      toast.success(r.liked ? `Liked @${p.username}'s shelf` : `Unliked @${p.username}'s shelf`);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="The community"
        title="Discover readers"
        sub={<>Every reader&apos;s shelf is public — see what they&apos;re reading, borrow ideas for your own, and like the collections you enjoy. Likes decide the rankings.</>}
      />

      <div className="flex gap-1.5 overflow-x-auto pb-0.5 scroll-thin">
        {SORTS.map(s => (
          <button
            key={s.value}
            type="button"
            onClick={() => changeSort(s.value)}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors",
              sort === s.value
                ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200",
            )}
          >
            {s.label}
          </button>
        ))}
      </div>

      {profiles === null && !error && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-56 w-full rounded-xl bg-zinc-900" />)}
        </div>
      )}
      {error && (
        <EmptyState icon={Compass} title="Couldn’t load the community right now." >
          <Button variant="outline" size="sm" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => changeSort(sort)}>Try again</Button>
        </EmptyState>
      )}
      {profiles && profiles.length === 0 && (
        <EmptyState icon={Users} title="No readers yet — be the first." sub="Create a free shelf and you’ll appear here for everyone to discover." />
      )}
      {profiles && profiles.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {profiles.map(p => {
            const isLiked = liked.has(p.username) || p.liked;
            const self = user?.username === p.username;
            return (
              <div
                key={p.username}
                className="group flex min-w-0 flex-col gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4 transition-colors hover:border-orange-500/40 hover:bg-zinc-900/70"
              >
                <button type="button" onClick={() => openProfile(p.username)} className="flex items-center gap-3 text-left focus-visible:outline-none">
                  <Avatar name={p.username} accent={p.accent} className="ring-2 ring-zinc-800 group-hover:ring-orange-500/30" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-sm font-bold text-zinc-100 group-hover:text-orange-300">
                      @{p.username}
                      {p.isAdmin && <span title="Site owner" className="text-amber-400">👑</span>}
                      {self && <span className="rounded border border-orange-500/40 bg-orange-500/10 px-1.5 py-px text-[10px] font-semibold text-orange-300">You</span>}
                    </span>
                    <span className="line-clamp-1 block text-xs text-zinc-500">{p.tagline || `${p.itemCount} manga on the shelf`}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => openProfile(p.username)}
                  aria-label={`View @${p.username}'s shelf`}
                  className="flex h-24 items-center justify-center gap-1.5 rounded-lg border border-zinc-800/70 bg-zinc-950/60 px-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 group-hover:border-zinc-700/70"
                >
                  {p.top.length > 0 ? p.top.slice(0, 4).map((t, i) => (
                    <span key={t.id} className={i === 0 ? "" : "-ml-5"}>
                      <Cover src={t.cover} alt={t.title} className="h-20 w-14 rounded-md border border-zinc-800 object-cover shadow-md transition-transform duration-300 group-hover:scale-[1.02]" />
                    </span>
                  )) : (
                    <span className="flex items-center gap-2 text-xs text-zinc-600"><BookOpen className="size-4" /> Empty shelf</span>
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
                  <p className="text-xs text-zinc-500">
                    <span className="font-semibold text-zinc-300">{p.itemCount}</span> manga ·{" "}
                    <span className="font-semibold text-rose-300">{fmtCount(p.likes)}</span> likes
                  </p>
                  <div className="flex items-center gap-1.5">
                    {!self && (
                      <button
                        type="button"
                        onClick={() => void like(p)}
                        aria-label={isLiked ? `Unlike @${p.username}'s shelf` : `Like @${p.username}'s shelf`}
                        className={cn(
                          "flex h-9 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition-all active:scale-95 sm:h-8",
                          isLiked
                            ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                            : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-rose-500/40 hover:text-rose-300",
                        )}
                      >
                        <Heart className={cn("size-3.5", isLiked && "fill-rose-400 text-rose-400")} />
                        {fmtCount(p.likes)}
                      </button>
                    )}
                    <Button size="sm" variant="secondary" className="h-9 gap-1 px-2.5 text-xs sm:h-8" onClick={() => openProfile(p.username)}>
                      Shelf <ArrowRight className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
