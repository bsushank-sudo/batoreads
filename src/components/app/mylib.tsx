// My shelf: the signed-in reader's own library — statuses, ratings, search,
// sort, the genre dropdown filter, MAL import and the sync indicator. Guests
// get the signup pitch.
"use client";

import { useEffect, useMemo, useState } from "react";
import { BookOpen, CloudOff, Cloud, CheckCircle2, Loader2, Plus, Search, ShieldCheck, Upload, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { useApp } from "./ctx";
import { EmptyState, MangaCard, StickyControls } from "./bits";
import { LISTS, type ListKey } from "./types";

function SyncChip() {
  const { syncState } = useApp();
  if (syncState === "syncing")
    return <span className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/60 px-2.5 py-1 text-[11px] text-zinc-400"><Loader2 className="size-3 animate-spin" /> Syncing…</span>;
  if (syncState === "offline")
    return <span className="flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300"><CloudOff className="size-3" /> Offline — saved on this device</span>;
  if (syncState === "synced")
    return <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300"><CheckCircle2 className="size-3" /> Synced — visible to others</span>;
  return <span className="flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/60 px-2.5 py-1 text-[11px] text-zinc-400"><Cloud className="size-3" /> Saved on this device</span>;
}

/** The genre dropdown: "All genres" + every genre on the shelf (most common
 *  first, with counts). Rendered once for the desktop sticky bar, once for
 *  the mobile filter row. */
function GenreSelect({ value, onChange, counts, triggerCls }: {
  value: string;
  onChange: (v: string) => void;
  counts: [string, number][];
  triggerCls: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Filter by genre" className={triggerCls}>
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

/** The sort dropdown (same shape as the genre one so they read as a pair). */
function SortSelect({ value, onChange, triggerCls }: {
  value: "new" | "rating" | "az";
  onChange: (v: "new" | "rating" | "az") => void;
  triggerCls: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label="Sort your shelf" className={triggerCls}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="border-zinc-800 bg-zinc-900">
        <SelectItem value="new">Recently added</SelectItem>
        <SelectItem value="rating">Best rated</SelectItem>
        <SelectItem value="az">A – Z</SelectItem>
      </SelectContent>
    </Select>
  );
}

export function MyLibraryView() {
  const { user, booted, setAuthOpen, my, openDetail, openAdd, setImportOpen, openProfile, ensureGenres } = useApp();
  const [tab, setTab] = useState<"all" | ListKey>("all");
  const [sort, setSort] = useState<"new" | "rating" | "az">("new");
  const [genre, setGenre] = useState<string>("all"); // "all" | a vocabulary genre
  const [q, setQ] = useState("");

  // quiet genre backfill for the filter — resolves what it can this visit,
  // skips the rest, retries on the next visit (never blocks the UI)
  useEffect(() => {
    if (user && booted) void ensureGenres();
  }, [user, booted, my.length, ensureGenres]);

  // genres that exist on the shelf, most common first — powers the dropdown.
  // Items still awaiting genres (or with none in the vocabulary) only ever
  // show under "All genres".
  const genreCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of my) for (const g of i.genres ?? []) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [my]);
  // a stale pick (e.g. the last {genre} title was removed) must never wedge
  // the shelf into an unexplained empty list
  const effGenre = genre !== "all" && !genreCounts.some(([g]) => g === genre) ? "all" : genre;

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = my.filter(i =>
      (tab === "all" || i.status === tab)
      && (effGenre === "all" || (i.genres ?? []).includes(effGenre))
      && (!needle || i.title.toLowerCase().includes(needle))
    );
    if (sort === "rating") return [...filtered].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    if (sort === "az") return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    return [...filtered].sort((a, b) => b.addedAt - a.addedAt);
  }, [my, tab, q, sort, effGenre]);

  if (!booted) {
    return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {Array.from({ length: 10 }).map((_, i) => <div key={i} className="aspect-[2/3] animate-pulse rounded-lg bg-zinc-900" />)}
    </div>;
  }

  if (!user) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <span className="grid size-16 place-items-center rounded-2xl border border-orange-500/20 bg-orange-500/10 text-orange-400"><BookOpen className="size-8" /></span>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-50">Your own shelf</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Track what you read, rate it 0–10, and let others discover your shelf. A free account is just a username and password — your shelf lives on your device, a few kilobytes, no email, no tracking.
          </p>
        </div>
        {/* full-width stacked on phones (two side-by-side overflow at 320px),
            inline row from 420px up */}
        <div className="flex w-full max-w-xs flex-col gap-2 min-[420px]:w-auto min-[420px]:max-w-none min-[420px]:flex-row">
          <Button className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => setAuthOpen(true)}>
            <UserPlus className="size-4" /> Create your shelf
          </Button>
          <Button variant="outline" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => setImportOpen(true)}>
            <Upload className="size-4" /> Import from MAL
          </Button>
        </div>
        <p className="flex items-start gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/60 p-2.5 text-left text-[11px] leading-relaxed text-zinc-500">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
          We never collect personal data. Only your public shelf — username, covers, ratings, likes — syncs so other readers can find you. Delete your account and it&apos;s all gone.
        </p>
      </div>
    );
  }

  const completed = my.filter(i => i.status === "completed").length;
  const rated = my.filter(i => i.rating != null);
  const avg = rated.length ? Math.round((rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length) * 10) / 10 : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-orange-400/90">
            <span aria-hidden className="inline-block size-1.5 rounded-full bg-orange-500" />
            Your personal library
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-zinc-50 sm:text-3xl">My shelf</h1>
          <p className="mt-0.5 text-sm text-zinc-400">
            {my.length} manga · {completed} completed{avg != null ? ` · ★ ${avg}/10 avg` : ""} · your shelf is{" "}
            <button type="button" onClick={() => openProfile(user.username)} className="font-medium text-orange-400 hover:underline">
              visible to everyone
            </button>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SyncChip />
          <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setImportOpen(true)}>
            <Upload className="size-4" /> Import
          </Button>
          <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => openAdd()}>
            <Plus className="size-4" /> Add manga
          </Button>
        </div>
      </div>

      <StickyControls>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
            <Input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search your shelf…"
              aria-label="Search your shelf"
              className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
            />
          </div>
          {genreCounts.length > 0 && (
            <GenreSelect value={effGenre} onChange={setGenre} counts={genreCounts} triggerCls="hidden w-40 border-zinc-800 bg-zinc-900 sm:flex" />
          )}
          <SortSelect value={sort} onChange={setSort} triggerCls="hidden w-44 border-zinc-800 bg-zinc-900 sm:flex" />
        </div>
      </StickyControls>
      {/* mobile: the filters live outside the sticky bar so only one row docks */}
      <div className={cn("grid gap-2 sm:hidden", genreCounts.length ? "grid-cols-2" : "grid-cols-1")}>
        {genreCounts.length > 0 && (
          <GenreSelect value={effGenre} onChange={setGenre} counts={genreCounts} triggerCls="w-full border-zinc-800 bg-zinc-900" />
        )}
        <SortSelect value={sort} onChange={setSort} triggerCls="w-full border-zinc-800 bg-zinc-900" />
      </div>

      <Tabs value={tab} onValueChange={v => setTab(v as "all" | ListKey)}>
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-lg border border-zinc-800/70 bg-zinc-900/60 p-1 sm:w-auto">
          {[{ value: "all", label: "All" }, ...LISTS.map(l => ({ value: l.key, label: l.label }))].map(t => (
            <TabsTrigger
              key={t.value}
              value={t.value}
              className="gap-1.5 px-3 py-1.5 text-[13px] data-[state=active]:text-orange-300!"
            >
              {t.label}
              <span className="text-xs font-normal text-zinc-500">
                {t.value === "all" ? my.length : my.filter(i => i.status === t.value).length}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {visible.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {visible.map(i => (
            <MangaCard key={i.id} item={i} badge={i.status} onOpen={() => openDetail({ id: i.id, snap: i })} />
          ))}
        </div>
      ) : my.length === 0 ? (
        <EmptyState icon={BookOpen} title="Your shelf is empty" sub="Search any title, import your MyAnimeList list, or borrow ideas from other readers in Discover. Everything you add shows up on your public profile.">
          <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => openAdd()}>
            <Plus className="size-4" /> Add manga
          </Button>
          <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => setImportOpen(true)}>
            <Upload className="size-4" /> Import from MAL
          </Button>
        </EmptyState>
      ) : q.trim() ? (
        <EmptyState
          icon={Search}
          title={`Nothing on your shelf matches “${q.trim()}”`}
          sub="This search only looks through the titles you've already saved — search all manga to find something new."
        >
          <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => openAdd(q.trim())}>
            <Search className="size-4" /> Not on your shelf? Search all manga
          </Button>
        </EmptyState>
      ) : effGenre !== "all" ? (
        <EmptyState
          icon={BookOpen}
          title={`No ${effGenre} titles with these filters`}
          sub="Try another genre, or clear the ones you set — titles still waiting for genre data only show under “All genres”."
        >
          <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => setGenre("all")}>
            Show all genres
          </Button>
        </EmptyState>
      ) : (
        <EmptyState icon={BookOpen} title="Nothing here yet" sub="Open a title and pick a different status, or add something new." />
      )}
    </div>
  );
}
