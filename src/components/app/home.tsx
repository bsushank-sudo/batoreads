// Home: the owner's curated shelf — the site's front page — plus community
// stats and entry points into Discover / Rankings. The grid carries the same
// search / sort / genre-dropdown controls as My shelf and every public
// profile shelf (one shared GenreSelect, see bits.tsx).
"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, Heart, Plus, Search, Sparkles, Trophy, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useApp } from "./ctx";
import { EmptyState, GenreSelect, MangaCard, StickyControls } from "./bits";
import { fmtCount, LISTS, listMeta, type ListKey } from "./types";

export function HomeView() {
  const {
    user, setAuthOpen, setView, openAdd, booted, ensureGenres,
    shelf, shelfOwner, shelfStats, shelfLoading, shelfError, loadShelf,
    my, openDetail,
  } = useApp();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | ListKey>("all");
  const [sort, setSort] = useState<"new" | "az">("new");
  const [genre, setGenre] = useState<string>("all"); // "all" | a vocabulary genre

  const myIds = useMemo(() => new Map(my.map(i => [i.id, i])), [my]);

  // genres present on the curated shelf, most common first — powers the
  // dropdown. Picks still awaiting genre data only show under "All genres".
  const genreCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of shelf) for (const g of i.genres ?? []) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [shelf]);
  // a stale pick (the last {genre} title was removed) must never wedge the
  // shelf into an unexplained empty grid
  const effGenre = genre !== "all" && !genreCounts.some(([g]) => g === genre) ? "all" : genre;

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = shelf.filter(m =>
      (tab === "all" || myIds.get(m.id)?.status === tab)
      && (effGenre === "all" || (m.genres ?? []).includes(effGenre))
      && m.title.toLowerCase().includes(needle)
    );
    return sort === "az" ? [...filtered].sort((a, b) => a.title.localeCompare(b.title)) : filtered;
  }, [shelf, myIds, tab, q, sort, effGenre]);

  // The curated shelf's genre filter is powered by the same quiet backfill
  // that powers My shelf (see ensureGenres): when the owner visits, picks
  // without genres get tagged — device copy + server mirror. The mirror sync
  // lands ~700ms after the last commit, so the shelf re-fetches one beat
  // later and the dropdown's counts go live on this very visit. Guests never
  // trigger this — only the owner's device can tag the curated picks.
  useEffect(() => {
    if (!user?.isAdmin || !booted) return;
    let alive = true;
    void ensureGenres().then(() => {
      if (alive) setTimeout(() => { if (alive) loadShelf(); }, 1500);
    });
    return () => { alive = false; };
  }, [user, booted, ensureGenres, loadShelf]);

  const instagram = (
    <a href="https://instagram.com/batoreads" target="_blank" rel="noreferrer" className="font-medium text-orange-400 hover:underline">
      @batoreads
    </a>
  );

  return (
    <div className="space-y-5">
      {/* editorial hero: a flat plate with a thin brand rule on top — no
          gradient blobs. The stats strip is a hairline-divided colophon, which
          reads more “curated magazine masthead” than generic card soup. */}
      <section className="-mx-4 border-t-2 border-orange-500/80 bg-zinc-900/30 px-4 py-7 sm:py-9">
        <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-400/90">
          <span aria-hidden className="inline-block size-1.5 rounded-full bg-orange-500" />
          The curated shelf · updated by {instagram}
        </p>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-zinc-50 sm:text-3xl">
          Hand-picked manga, worth your time.
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
          {shelf.length ? `${shelf.length} titles` : "A growing shelf"} picked by hand — and a community of{" "}
          <span className="font-medium text-zinc-200">{shelfStats.readers} readers</span> building shelves of
          their own. Create yours, rate what you read and climb the like rankings. Covers stream live from
          MangaDex, AniList and Kitsu, so this site stays featherlight.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {!user && (
            <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => setAuthOpen(true)}>
              <Sparkles className="size-4" /> Start your shelf
            </Button>
          )}
          <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setView({ name: "discover" })}>
            <Users className="size-4" /> Discover readers
          </Button>
          <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-amber-300" onClick={() => setView({ name: "rankings" })}>
            <Trophy className="size-4" /> Rankings
          </Button>
          {user?.isAdmin && (
            <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => openAdd()}>
              <Plus className="size-4" /> Add manga
            </Button>
          )}
        </div>
        {shelfOwner && (
          <div className="mt-5 flex max-w-xl flex-wrap items-stretch divide-x divide-zinc-800 rounded-lg border border-zinc-800/70 bg-zinc-950/60 text-center">
            <div className="min-w-24 flex-1 px-3 py-2.5">
              <p className="text-base font-bold tabular-nums text-zinc-100">{fmtCount(shelfStats.tracked)}</p>
              <p className="mt-px flex items-center justify-center gap-1 text-[11px] text-zinc-500"><BookOpen className="size-3" aria-hidden /> tracked across shelves</p>
            </div>
            <div className="min-w-24 flex-1 px-3 py-2.5">
              <p className="text-base font-bold tabular-nums text-zinc-100">{fmtCount(shelfStats.likes)}</p>
              <p className="mt-px flex items-center justify-center gap-1 text-[11px] text-zinc-500"><Heart className="size-3 text-rose-400" aria-hidden /> shelf likes given</p>
            </div>
            <button
              type="button"
              onClick={() => setView({ name: "profile", username: shelfOwner.username, from: "home" })}
              className="min-w-24 flex-1 px-3 py-2.5 text-[11px] font-medium text-orange-400 transition-colors hover:bg-orange-500/10 hover:text-orange-300"
            >
              <span className="mt-0.5 block">Curator: @{shelfOwner.username} →</span>
            </button>
          </div>
        )}
      </section>

      <StickyControls>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
            <Input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search this shelf…"
              aria-label="Search the curated shelf"
              className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
            />
          </div>
          {genreCounts.length > 0 && (
            <GenreSelect value={effGenre} onChange={setGenre} counts={genreCounts} ariaLabel="Filter this shelf by genre" triggerCls="hidden w-40 border-zinc-800 bg-zinc-900 sm:flex" />
          )}
          <Select value={sort} onValueChange={v => setSort(v as "new" | "az")}>
            <SelectTrigger aria-label="Sort shelf" className="hidden w-40 border-zinc-800 bg-zinc-900 sm:flex">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-zinc-800 bg-zinc-900">
              <SelectItem value="new">Newest first</SelectItem>
              <SelectItem value="az">A – Z</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </StickyControls>
      {/* mobile: the filters live outside the sticky bar so only one row docks */}
      <div className={cn("grid gap-2 sm:hidden", genreCounts.length ? "grid-cols-2" : "grid-cols-1")}>
        {genreCounts.length > 0 && (
          <GenreSelect value={effGenre} onChange={setGenre} counts={genreCounts} ariaLabel="Filter this shelf by genre" triggerCls="w-full border-zinc-800 bg-zinc-900" />
        )}
        <Select value={sort} onValueChange={v => setSort(v as "new" | "az")}>
          <SelectTrigger aria-label="Sort shelf" className="w-full border-zinc-800 bg-zinc-900">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="border-zinc-800 bg-zinc-900">
            <SelectItem value="new">Newest first</SelectItem>
            <SelectItem value="az">A – Z</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Tabs value={tab} onValueChange={v => setTab(v as "all" | ListKey)}>
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-lg border border-zinc-800/70 bg-zinc-900/60 p-1 sm:w-auto">
          {[{ value: "all", label: "All" }, ...LISTS.map(l => ({ value: l.key, label: `My ${l.label}` }))].map(t => (
            <TabsTrigger
              key={t.value}
              value={t.value}
              className="gap-1.5 px-3 py-1.5 text-[13px] data-[state=active]:text-orange-300!"
            >
              {t.label}
              <span className="text-xs font-normal text-zinc-500">
                {t.value === "all"
                  ? shelf.length
                  : shelf.filter(m => myIds.get(m.id)?.status === t.value).length}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div>
        {shelfLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i}>
                <Skeleton className="aspect-[2/3] w-full rounded-md bg-zinc-900" />
                <Skeleton className="mt-2 h-4 w-4/5 bg-zinc-900" />
              </div>
            ))}
          </div>
        ) : shelfError ? (
          <EmptyState icon={BookOpen} title="Couldn’t load the shelf right now." sub={<>If it keeps failing, the site’s server may be misconfigured — <a href="/api/health" className="font-medium text-orange-400 hover:underline">/api/health</a> shows exactly what’s wrong.</>}>
            <Button variant="outline" size="sm" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={loadShelf}>Try again</Button>
          </EmptyState>
        ) : visible.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {visible.map(m => (
              <MangaCard
                key={m.id}
                item={m}
                badge={myIds.get(m.id)?.status ?? null}
                onOpen={() => openDetail({ id: m.id, snap: m })}
              />
            ))}
          </div>
        ) : q.trim() ? (
          <EmptyState
            icon={Search}
            title={`Nothing on the curated shelf matches “${q.trim()}”`}
            sub="This search only looks at the curated picks above — search all manga to find something new for your own shelf."
          >
            <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => openAdd(q.trim())}>
              <Search className="size-4" /> Not on this shelf? Search all manga
            </Button>
          </EmptyState>
        ) : effGenre !== "all" ? (
          <EmptyState
            icon={BookOpen}
            title={`No ${effGenre} titles on this shelf`}
            sub="The curator hasn’t picked one yet — try another genre. Titles still waiting for genre data only show under “All genres”."
          >
            <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => setGenre("all")}>
              Show all genres
            </Button>
          </EmptyState>
        ) : (
          <EmptyState
            icon={BookOpen}
            title={tab !== "all" ? `Nothing in your ${listMeta(tab as ListKey).label} list yet` : "The shelf is empty"}
            sub={tab !== "all" ? "Open a title and add it to your list." : "New picks land here regularly."}
          />
        )}
      </div>
    </div>
  );
}
