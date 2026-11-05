// Discover: browse every reader's shelf. Cards show a cover mosaic, stats,
// genre badges and a like button; clicking one opens the full public profile.
// A sticky bar carries the reader search (username/tagline, filtered right
// here in the page — no extra API call) and two dropdowns: the taste filter
// (a favourite genre, or "My taste" for readers who share your favourites)
// and the sort. The current list — search and filters included — exports to
// CSV without a single extra request.
"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowRight, BookOpen, Compass, Download, Heart, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { GENRES } from "@/lib/genres";
import { fetchDirectory } from "./api";
import { downloadCsv, slug } from "./csv";
import { useApp } from "./ctx";
import { Avatar, Cover, EmptyState, SectionHead, StickyControls } from "./bits";
import { fmtCount, type ProfileSummary } from "./types";

const SORTS = [
  { value: "likes", label: "Most liked" },
  { value: "new", label: "Newest readers" },
  { value: "items", label: "Most manga" },
] as const;

type ProfilesRes = { profiles?: ProfileSummary[]; genreCounts?: Record<string, number>; mineCount?: number | null };

/** The taste dropdown — always present, whatever the community looks like:
 *  All genres, the viewer's "My taste" shortcut (when they've picked
 *  favourites), then the FULL community vocabulary — genres readers already
 *  wear first (with their counts), the unclaimed ones after (no count shown).
 *  Picking an unclaimed genre lands on the "be the first to wear this badge"
 *  empty state, which is a growth loop, not a dead end. */
function GenreSelect({ value, onValueChange, options, mineCount, triggerCls }: {
  value: string | null; // null = everyone
  onValueChange: (v: string | null) => void;
  options: [string, number][];
  mineCount: number | null;
  triggerCls: string;
}) {
  return (
    <Select value={value ?? "all"} onValueChange={v => onValueChange(v === "all" ? null : v)}>
      <SelectTrigger aria-label="Filter readers by taste" className={triggerCls}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-72 border-zinc-800 bg-zinc-900">
        <SelectItem value="all">All genres</SelectItem>
        {mineCount != null && (
          <SelectItem value="mine" title="Readers who share at least one of your favourite genres">
            <Heart className="size-3.5" /> My taste <span className="text-zinc-500">· {mineCount}</span>
          </SelectItem>
        )}
        {options.map(([g, n]) => (
          <SelectItem key={g} value={g}>
            {g} {n > 0 && <span className="text-zinc-500">· {n}</span>}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The sort dropdown (same shape as the taste one so they read as a pair). */
function SortSelect({ value, onValueChange, triggerCls }: {
  value: (typeof SORTS)[number]["value"];
  onValueChange: (v: (typeof SORTS)[number]["value"]) => void;
  triggerCls: string;
}) {
  return (
    <Select value={value} onValueChange={onValueChange}>
      <SelectTrigger aria-label="Sort readers" className={triggerCls}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="border-zinc-800 bg-zinc-900">
        {SORTS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function DiscoverView() {
  const { user, setAuthOpen, openProfile, liked, likeToggle } = useApp();
  const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("likes");
  // null = everyone; "mine" = taste-mates of the viewer; otherwise a genre name
  const [genre, setGenre] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [genreCounts, setGenreCounts] = useState<Record<string, number> | null>(null);
  const [mineCount, setMineCount] = useState<number | null>(null);
  const [error, setError] = useState(false);
  // What actually went wrong: HTTP status (0 = network-level failure) + the
  // server's own error message when it sent one. Every failure mode used to
  // look identical here — now the card says exactly what to check.
  const [fail, setFail] = useState<{ status: number; msg: string | null } | null>(null);
  const [req, setReq] = useState(0);

  // resets live in handlers; the effect only fetches (async setState only)
  const changeSort = (s: (typeof SORTS)[number]["value"]) => {
    setSort(s);
    setProfiles(null);
    setError(false);
    setFail(null);
    setReq(n => n + 1);
  };

  // dropdown semantics — no toggle: picking is explicit, "All genres" clears
  const changeGenre = (g: string | null) => {
    if (g === genre) return;
    setGenre(g);
    setProfiles(null);
    setError(false);
    setFail(null);
    setReq(n => n + 1);
  };

  const retry = () => {
    setProfiles(null);
    setError(false);
    setFail(null);
    setReq(n => n + 1);
  };

  useEffect(() => {
    let alive = true;
    fetchDirectory(`?sort=${sort}${genre ? `&genre=${encodeURIComponent(genre)}` : ""}`)
      .then(async r => {
        // Unparseable body (e.g. an HTML error page) must degrade to the
        // generic failure, never throw past the catch below. r === null means
        // the request never reached the site (network error).
        const d: ProfilesRes | null = r ? await r.json().catch(() => null) : null;
        if (!alive) return;
        if (r && r.ok && Array.isArray(d?.profiles)) {
          setProfiles(d!.profiles);
          setGenreCounts(d!.genreCounts ?? {});
          setMineCount(d!.mineCount ?? null);
        } else {
          setError(true);
          setFail(r
            ? { status: r.status, msg: (d && "error" in d) ? String(d.error) : null }
            : { status: 0, msg: null }); // null = network-level failure
        }
      })
      .catch(() => { if (alive) { setError(true); setFail({ status: 0, msg: null }); } });
    return () => { alive = false; };
    // `user` re-runs the fetch when the session changes mid-visit: signing in
    // from Discover must bring "My taste", the per-genre counts and the liked
    // state without a reload (and signing out must drop them again)
  }, [sort, genre, req, user]);

  // every genre in the fixed vocabulary, wearing its live reader count:
  // claimed genres first (most popular), unclaimed ones after — the dropdown
  // is always meaningful, even in a community where nobody has picked
  // favourites yet (picking an unclaimed one shows the "be the first" state)
  const genreOptions = useMemo<[string, number][]>(() => {
    const counts = genreCounts ?? {};
    return GENRES
      .map(g => [g, counts[g] ?? 0] as [string, number])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [genreCounts]);

  // reader search: username + tagline, client-side over the fetched list —
  // the same privacy story as the shelf search (nothing extra leaves the page)
  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => {
    if (!profiles || !needle) return profiles;
    return profiles.filter(p =>
      p.username.toLowerCase().includes(needle) || (p.tagline || "").toLowerCase().includes(needle));
  }, [profiles, needle]);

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

  /** Export the currently displayed list — search + taste filter included —
   *  as a CSV file. Only data the page already shows publicly: username,
   *  tagline, favourite genres, manga count, likes, join date. */
  const exportCsv = () => {
    if (!shown?.length) return;
    downloadCsv(
      `batoreads-readers${genre ? `-${slug(genre)}` : ""}.csv`,
      ["Username", "Tagline", "Genres", "Manga", "Likes", "Joined"],
      shown.map(p => [
        p.username,
        p.tagline,
        (p.genres ?? []).join(" / "),
        p.itemCount,
        p.likes,
        p.joinedAt.slice(0, 10),
      ]),
    );
    toast.success(`Exported ${shown.length} ${shown.length === 1 ? "reader" : "readers"} to CSV`);
  };

  return (
    <div className="space-y-5">
      <SectionHead
        eyebrow="The community"
        title="Discover readers"
        sub={<>Every reader&apos;s shelf is public — see what they&apos;re reading, borrow ideas for your own, and like the collections you enjoy. Search by name or filter by a favourite genre to find readers who share your taste.</>}
      >
        <Button
          size="sm"
          variant="outline"
          disabled={!shown || shown.length === 0}
          onClick={exportCsv}
          className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300"
        >
          <Download className="size-4" /> Export CSV
        </Button>
      </SectionHead>

      <StickyControls>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
            <Input
              value={q}
              onChange={e => setQ(e.target.value)}
              placeholder="Search readers…"
              aria-label="Search readers by name"
              className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
            />
          </div>
          <GenreSelect value={genre} onValueChange={changeGenre} options={genreOptions} mineCount={mineCount} triggerCls="hidden w-44 border-zinc-800 bg-zinc-900 sm:flex" />
          <SortSelect value={sort} onValueChange={changeSort} triggerCls="hidden w-44 border-zinc-800 bg-zinc-900 sm:flex" />
        </div>
      </StickyControls>
      {/* mobile: the dropdowns live outside the sticky bar so only one row docks */}
      <div className="grid grid-cols-2 gap-2 sm:hidden">
        <GenreSelect value={genre} onValueChange={changeGenre} options={genreOptions} mineCount={mineCount} triggerCls="w-full border-zinc-800 bg-zinc-900" />
        <SortSelect value={sort} onValueChange={changeSort} triggerCls="w-full border-zinc-800 bg-zinc-900" />
      </div>

      {user && mineCount == null && (
        <p className="-mt-2 text-xs text-zinc-600">
          Tip: <button type="button" onClick={() => openProfile(user.username)} className="font-medium text-orange-400/90 hover:underline">pick favourite genres on your profile</button> and “My taste” finds your taste-mates here.
        </p>
      )}

      {profiles === null && !error && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map(i => <Skeleton key={i} className="h-56 w-full rounded-xl bg-zinc-900" />)}
        </div>
      )}
      {error && (
        <EmptyState
          icon={Compass}
          title="Couldn’t load the community right now."
          sub={
            <>
              The directory API didn’t answer properly
              {fail ? <> — <span className="font-semibold text-zinc-300">{fail.status === 0 ? "network error" : `HTTP ${fail.status}`}</span></> : null}
              {fail?.msg ? <> · {fail.msg}</> : null}.
              Open <a href="/api/health" target="_blank" rel="noreferrer" className="font-medium text-orange-400 hover:underline">/api/health</a> in a new tab — if it reports a problem, its advice is the fix list; if it’s fine, the Try again button usually resolves a hiccup.
            </>
          }
        >
          <Button variant="outline" size="sm" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={retry}>Try again</Button>
        </EmptyState>
      )}
      {profiles && profiles.length === 0 && !genre && (
        <EmptyState icon={Users} title="No readers yet — be the first." sub="Create a free shelf and you’ll appear here for everyone to discover." />
      )}
      {profiles && profiles.length === 0 && genre && (
        <EmptyState
          icon={genre === "mine" ? Heart : Compass}
          title={genre === "mine" ? "No taste-mates yet." : `No ${genre} readers yet.`}
          sub={genre === "mine"
            ? "Nobody shares your current favourite genres — you’re one of a kind. As other readers pick the same genres, they’ll appear here."
            : `Be the first to wear this badge — add ${genre} to your favourite genres from your profile and you’ll show up here.`}
        >
          <Button variant="outline" size="sm" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => changeGenre(null)}>
            Show all readers
          </Button>
        </EmptyState>
      )}
      {shown && shown.length === 0 && needle && (
        <EmptyState
          icon={Search}
          title={`No readers match “${q.trim()}”`}
          sub="The search looks at usernames and taglines. Try a shorter name, or clear it to browse everyone."
        >
          <Button variant="outline" size="sm" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => setQ("")}>
            Clear search
          </Button>
        </EmptyState>
      )}
      {shown && shown.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map(p => {
            const isLiked = liked.has(p.username) || p.liked;
            const self = user?.username === p.username;
            const genres = p.genres ?? [];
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

                {genres.length > 0 && (
                  <div className="flex min-h-0 flex-wrap gap-1">
                    {genres.slice(0, 3).map(g => (
                      <span key={g} className="rounded-full border border-zinc-700/70 bg-zinc-900/70 px-2 py-px text-[10px] font-medium text-zinc-400">
                        {g}
                      </span>
                    ))}
                    {genres.length > 3 && (
                      <span className="rounded-full border border-zinc-700/70 bg-zinc-900/70 px-2 py-px text-[10px] font-medium text-zinc-500">
                        +{genres.length - 3}
                      </span>
                    )}
                  </div>
                )}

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
