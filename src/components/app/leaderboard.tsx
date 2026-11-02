// Rankings: the community leaderboard, ordered by shelf likes. Top 3 get a
// podium; everyone else runs in ranked rows.
"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Heart, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { api } from "./api";
import { useApp } from "./ctx";
import { Avatar, Cover } from "./bits";
import { fmtCount, monthYear, type ProfileSummary } from "./types";

const MEDALS = [
  "border-amber-400/60 bg-gradient-to-b from-amber-500/15 to-transparent",
  "border-zinc-400/50 bg-gradient-to-b from-zinc-300/10 to-transparent",
  "border-orange-600/50 bg-gradient-to-b from-orange-700/15 to-transparent",
];
const MEDAL_TEXT = ["text-amber-300", "text-zinc-300", "text-orange-300"];

export function RankingsView() {
  const { user, setAuthOpen, openProfile, liked, likeToggle } = useApp();
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [req, setReq] = useState(0);

  // resets live in the handler; the effect only fetches
  const load = () => {
    setProfiles(null);
    setError(false);
    setReq(n => n + 1);
  };

  useEffect(() => {
    let alive = true;
    api("/api/profiles?sort=likes")
      .then(r => r.json())
      .then((d: { profiles?: ProfileSummary[] }) => {
        if (!alive) return;
        if (Array.isArray(d.profiles)) setProfiles(d.profiles);
        else setError(true);
      })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [req]);

  const like = async (p: ProfileSummary) => {
    if (!user) {
      setAuthOpen(true);
      toast("Sign in to like shelves and climb the rankings");
      return;
    }
    setBusy(p.username);
    const r = await likeToggle(p.username);
    setBusy(null);
    if (r) {
      setProfiles(prev => prev?.map(x => x.username === p.username ? { ...x, likes: r.likes, liked: r.liked } : x) ?? prev);
      if (r.liked) toast.success(`Liked @${p.username}'s shelf`);
    }
  };

  const PodiumCard = ({ p, rank }: { p: ProfileSummary; rank: number }) => {
    const isLiked = liked.has(p.username) || p.liked;
    const self = user?.username === p.username;
    return (
      // On phones the podium runs horizontal (rank · avatar · name · like on
      // one line, covers under it) — three stacked vertical cards used to eat
      // ~850px of the first screen before the ranked list even began. From sm
      // up the classic centred podium card returns.
      <div className={cn("flex min-w-0 flex-col gap-3 rounded-xl border p-3.5 sm:items-center sm:gap-2 sm:p-4 sm:text-center", MEDALS[rank - 1])}>
        <div className="flex items-center gap-3 sm:flex-col sm:items-center sm:gap-2">
          <span className={cn("text-2xl font-black tabular-nums sm:text-3xl", MEDAL_TEXT[rank - 1])}>#{rank}</span>
          <button type="button" onClick={() => openProfile(p.username)} className="focus-visible:outline-none" aria-label={`View @${p.username}'s shelf`}>
            <Avatar name={p.username} accent={p.accent} size="lg" className="size-14 sm:size-20" />
          </button>
          <div className="min-w-0 flex-1 sm:max-w-none">
            <button type="button" onClick={() => openProfile(p.username)} className="block max-w-full truncate text-sm font-bold text-zinc-100 hover:text-orange-300">
              @{p.username}{p.isAdmin && <span className="ml-1" title="Site owner">👑</span>}
              {self && <span className="ml-1.5 rounded border border-orange-500/40 bg-orange-500/10 px-1.5 py-px text-[10px] font-semibold text-orange-300">You</span>}
            </button>
            <p className="truncate text-xs text-zinc-500">{p.tagline || `${p.itemCount} manga`}</p>
          </div>
          {!self ? (
            <button
              type="button"
              onClick={() => void like(p)}
              aria-label={isLiked ? `Unlike @${p.username}'s shelf` : `Like @${p.username}'s shelf`}
              className={cn(
                "flex h-9 shrink-0 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-all active:scale-95 sm:h-auto sm:py-1.5",
                isLiked ? "border-rose-500/50 bg-rose-500/15 text-rose-300" : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-rose-500/40 hover:text-rose-300",
              )}
            >
              {busy === p.username ? "…" : <><Heart className={cn("size-3.5", isLiked && "fill-rose-400 text-rose-400")} /> {fmtCount(p.likes)}</>}
            </button>
          ) : (
            <span className="flex h-9 shrink-0 items-center rounded-md border border-zinc-800 bg-zinc-900/60 px-3 text-xs font-semibold text-rose-300 sm:h-auto sm:py-1.5">
              <Heart className="mr-1 inline size-3.5 fill-rose-400 text-rose-400" /> {fmtCount(p.likes)}
            </span>
          )}
        </div>
        <div className="flex h-12 items-center justify-center sm:h-16">
          {p.top.slice(0, 3).map((t, i) => (
            <span key={t.id} className={i === 0 ? "" : "-ml-3.5 sm:-ml-4"}>
              <Cover src={t.cover} alt={t.title} className="h-12 w-8 rounded border border-zinc-800 object-cover shadow sm:h-16 sm:w-11" />
            </span>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight sm:text-3xl">
          <Trophy className="size-7 text-amber-400" /> Rankings
        </h1>
        <p className="max-w-2xl text-sm text-zinc-400">
          The most-liked shelves in the community. Like the collections you enjoy — every heart is a vote that lifts a reader up the board.
        </p>
      </div>

      {profiles === null && !error && (
        <div className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-72 w-full rounded-xl bg-zinc-900" />)}</div>
          {[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full rounded-lg bg-zinc-900" />)}
        </div>
      )}
      {error && (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <Trophy className="size-8 text-zinc-600" />
          <p className="text-sm text-zinc-400">Couldn&apos;t load the rankings right now.</p>
          <Button variant="outline" size="sm" onClick={load}>Try again</Button>
        </div>
      )}
      {profiles && profiles.length === 0 && (
        <div className="flex flex-col items-center gap-2 py-16 text-center">
          <Trophy className="size-8 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-300">No shelves to rank yet.</p>
        </div>
      )}
      {profiles && profiles.length > 0 && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            {profiles.slice(0, 3).map((p, i) => <PodiumCard key={p.username} p={p} rank={i + 1} />)}
          </div>
          {profiles.length > 3 && (
            <div className="overflow-hidden rounded-xl border border-zinc-800/80">
              {profiles.slice(3).map((p, i) => {
                const isLiked = liked.has(p.username) || p.liked;
                const self = user?.username === p.username;
                return (
                  <div key={p.username} className={cn("flex items-center gap-3 border-zinc-800/80 p-3 sm:p-4", i > 0 && "border-t")}>
                    <span className="w-8 shrink-0 text-center text-sm font-bold tabular-nums text-zinc-500">{i + 4}</span>
                    <button type="button" onClick={() => openProfile(p.username)} className="focus-visible:outline-none" aria-label={`View @${p.username}'s shelf`}>
                      <Avatar name={p.username} accent={p.accent} size="sm" />
                    </button>
                    <button type="button" onClick={() => openProfile(p.username)} className="min-w-0 flex-1 text-left focus-visible:outline-none">
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-zinc-100 hover:text-orange-300">
                        @{p.username}{p.isAdmin && <span title="Site owner">👑</span>}
                        {self && <span className="rounded border border-orange-500/40 bg-orange-500/10 px-1.5 py-px text-[10px] font-semibold text-orange-300">You</span>}
                      </span>
                      <span className="block truncate text-xs text-zinc-500">
                        {p.tagline || "Reader"} · {p.itemCount} manga · since {monthYear(p.joinedAt)}
                      </span>
                    </button>
                    <div className="hidden h-10 items-center md:flex">
                      {p.top.slice(0, 3).map((t, j) => (
                        <span key={t.id} className={j === 0 ? "" : "-ml-4"}>
                          <Cover src={t.cover} alt={t.title} className="h-10 w-7 rounded border border-zinc-800 object-cover" />
                        </span>
                      ))}
                    </div>
                    {!self ? (
                      <button
                        type="button"
                        onClick={() => void like(p)}
                        aria-label={isLiked ? `Unlike @${p.username}'s shelf` : `Like @${p.username}'s shelf`}
                        className={cn(
                          "flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-semibold transition-all active:scale-95",
                          isLiked ? "border-rose-500/50 bg-rose-500/15 text-rose-300" : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:border-rose-500/40 hover:text-rose-300",
                        )}
                      >
                        <Heart className={cn("size-3.5", isLiked && "fill-rose-400 text-rose-400")} /> {fmtCount(p.likes)}
                      </button>
                    ) : (
                      <span className="flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/60 px-2.5 py-1.5 text-xs font-semibold text-rose-300">
                        <Heart className="size-3.5 fill-rose-400 text-rose-400" /> {fmtCount(p.likes)}
                      </span>
                    )}
                    <Button size="sm" variant="ghost" className="shrink-0 gap-1 text-xs text-zinc-400" onClick={() => openProfile(p.username)}>
                      <span className="hidden sm:inline">Shelf</span> <ArrowRight className="size-3.5" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
