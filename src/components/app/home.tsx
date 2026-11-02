// Home: the owner's curated shelf — the site's front page — plus community
// stats and entry points into Discover / Rankings.
"use client";

import { useMemo, useState } from "react";
import { BookOpen, Heart, Plus, Search, Sparkles, Trophy, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApp } from "./ctx";
import { MangaCard } from "./bits";
import { fmtCount, LISTS, listMeta, type ListKey } from "./types";

export function HomeView() {
  const {
    user, setAuthOpen, setView, setAddOpen,
    shelf, shelfOwner, shelfStats, shelfLoading, shelfError, loadShelf,
    my, openDetail,
  } = useApp();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | ListKey>("all");
  const [sort, setSort] = useState<"new" | "az">("new");

  const myIds = useMemo(() => new Map(my.map(i => [i.id, i])), [my]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = shelf.filter(m =>
      (tab === "all" || myIds.get(m.id)?.status === tab) && m.title.toLowerCase().includes(needle)
    );
    return sort === "az" ? [...filtered].sort((a, b) => a.title.localeCompare(b.title)) : filtered;
  }, [shelf, myIds, tab, q, sort]);

  const instagram = (
    <a href="https://instagram.com/batoreads" target="_blank" rel="noreferrer" className="font-medium text-orange-400 hover:underline">
      @batoreads
    </a>
  );

  return (
    <div className="space-y-5">
      <section className="-mx-4 border-b border-zinc-800/60 bg-gradient-to-b from-orange-950/25 via-zinc-950 to-zinc-950 px-4 py-8 sm:py-10">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Hand-picked manga, worth your time.</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-zinc-400">
          {shelf.length ? `${shelf.length} titles` : "A growing shelf"} curated by {instagram} — and a community of{" "}
          <span className="font-medium text-zinc-200">{shelfStats.readers} readers</span> building their own.
          Create yours, rate what you read and climb the like rankings. Covers stream live from MangaDex, AniList and Kitsu, so this site stays featherlight.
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
            <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setAddOpen(true)}>
              <Plus className="size-4" /> Add manga
            </Button>
          )}
        </div>
        {shelfOwner && (
          <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
            <span className="flex items-center gap-1.5"><BookOpen className="size-3.5" /> {fmtCount(shelfStats.tracked)} manga tracked across all shelves</span>
            <span className="flex items-center gap-1.5"><Heart className="size-3.5 text-rose-400" /> {fmtCount(shelfStats.likes)} shelf likes given</span>
            <button type="button" onClick={() => setView({ name: "profile", username: shelfOwner.username, from: "home" })} className="font-medium text-orange-400 hover:underline">
              View @{shelfOwner.username}&apos;s profile →
            </button>
          </p>
        )}
      </section>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
          <Input
            value={q}
            onChange={e => setQ(e.target.value)}
            placeholder="Search the shelf..."
            aria-label="Search the shelf"
            className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
          />
        </div>
        <Select value={sort} onValueChange={v => setSort(v as "new" | "az")}>
          <SelectTrigger aria-label="Sort" className="w-full border-zinc-800 bg-zinc-900 sm:w-40">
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
                <Skeleton className="aspect-[2/3] w-full rounded-lg bg-zinc-900" />
                <Skeleton className="mt-2 h-4 w-4/5 bg-zinc-900" />
              </div>
            ))}
          </div>
        ) : shelfError ? (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-zinc-400">Couldn&apos;t load the shelf right now.</p>
            <p className="max-w-sm text-xs leading-relaxed text-zinc-500">
              If it keeps failing, the site&apos;s server may be misconfigured —{" "}
              <a href="/api/health" className="font-medium text-orange-400 hover:underline">/api/health</a>{" "}
              shows exactly what&apos;s wrong.
            </p>
            <Button variant="outline" size="sm" onClick={loadShelf}>Try again</Button>
          </div>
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
        ) : (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <BookOpen className="size-8 text-zinc-600" />
            <p className="text-sm font-medium text-zinc-300">
              {q.trim() ? `Nothing on the shelf matches \u201C${q.trim()}\u201D` : tab !== "all" ? `Nothing in your ${listMeta(tab as ListKey).label} list yet` : "The shelf is empty"}
            </p>
            <p className="max-w-xs text-xs text-zinc-500">
              {q.trim() ? "Try another spelling — romaji titles work best." : tab !== "all" ? "Open a title and add it to your list." : "New picks land here regularly."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
