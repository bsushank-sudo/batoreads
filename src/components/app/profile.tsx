// Public profile: any reader's shelf with their statuses and ratings, a like
// button, and (on your own profile) edit + MAL import + delete-account.
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, BookOpen, Crown, EyeOff, Flag, Heart, LibraryBig, Loader2, Pencil,
  Search, ShieldAlert, Trash2, Upload, UserRound, X,
} from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { GENRES, MAX_GENRES } from "@/lib/genres";
import { api, deleteProfile, fetchProfile, HIDE_MINE_KEY, mineKeys, norm } from "./api";
import { useApp } from "./ctx";
import { Avatar, EmptyState, GenreSelect, MangaCard } from "./bits";
import { FlagProfileDialog } from "./moderation";
import {
  ACCENTS, accentOf, fmtCount, isMod, LISTS, listMeta, monthYear, type LibItem, type ListKey, type ProfileSummary,
} from "./types";

type Full = { profile: ProfileSummary; items: LibItem[] };

function EditProfileDialog({ open, onOpenChange, profile, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; profile: ProfileSummary; onSaved: () => void }) {
  const [tagline, setTagline] = useState(profile.tagline);
  const [accent, setAccent] = useState(profile.accent);
  const [genres, setGenres] = useState<string[]>(profile.genres ?? []);
  const [busy, setBusy] = useState(false);

  // toggle a favourite genre: unselect always works, adding stops at 5 —
  // the server re-validates against the same vocabulary anyway
  const toggleGenre = (g: string) => {
    setGenres(prev => {
      if (prev.includes(g)) return prev.filter(x => x !== g);
      if (prev.length >= MAX_GENRES) {
        toast(`Up to ${MAX_GENRES} favourite genres — drop one first`);
        return prev;
      }
      return [...prev, g];
    });
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    // genres always sends the FULL array — the server cleans + caps it again
    const r = await api("/api/me", { method: "PATCH", body: JSON.stringify({ tagline, accent, genres }) });
    setBusy(false);
    if (r.ok) {
      toast.success("Profile updated");
      onSaved();
      onOpenChange(false);
    } else toast.error("Couldn't save — try again");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-zinc-800 bg-zinc-950 sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
          <DialogDescription className="text-zinc-500">A tagline, a colour and up to five favourite genres — that&apos;s the whole profile. No personal info here, ever.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="tagline">Tagline</Label>
            <Input
              id="tagline"
              value={tagline}
              maxLength={90}
              onChange={e => setTagline(e.target.value)}
              placeholder="e.g. slice-of-life enjoyer, coffee in hand"
              className="border-zinc-800 bg-zinc-900 focus-visible:ring-orange-500/30"
            />
            <p className="text-right text-[11px] text-zinc-600">{tagline.length}/90</p>
          </div>
          <div className="space-y-1.5">
            <Label>Avatar colour</Label>
            <div className="flex flex-wrap gap-2">
              {Object.entries(ACCENTS).map(([key, a]) => (
                <button
                  key={key}
                  type="button"
                  aria-label={`Colour ${key}`}
                  onClick={() => setAccent(key)}
                  className={cn("size-8 rounded-full bg-gradient-to-br ring-offset-2 ring-offset-zinc-950 transition-all", a.grad, accent === key ? cn("ring-2", a.ring, "scale-110") : "hover:scale-105")}
                />
              ))}
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label>Favourite genres</Label>
              <span className={cn("text-[11px] tabular-nums", genres.length === MAX_GENRES ? "text-orange-400" : "text-zinc-600")}>
                {genres.length}/{MAX_GENRES}
              </span>
            </div>
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto scroll-thin pr-1">
              {GENRES.map(g => {
                const on = genres.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleGenre(g)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                      on
                        ? "border-orange-500/60 bg-orange-500/15 text-orange-300"
                        : "border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200",
                    )}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-600">
              Shown on your card in Discover — pick a genre there to find readers with similar taste.
            </p>
          </div>
          <Button type="submit" disabled={busy} className="w-full bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">
            {busy && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProfileView({ username, from }: { username: string; from: "home" | "discover" | "rankings" | "mylib" }) {
  const { user, setAuthOpen, setView, liked, likeToggle, openDetail, setImportOpen, afterAccountDeleted, my, goBackOr } = useApp();
  const [data, setData] = useState<Full | null>(null);
  const [error, setError] = useState("");
  const [likeCount, setLikeCount] = useState(0);
  const [tab, setTab] = useState<"all" | ListKey>("all");
  const [sort, setSort] = useState<"new" | "rating" | "az">("new");
  const [q, setQ] = useState("");
  const [genre, setGenre] = useState<string>("all"); // "all" | a vocabulary genre
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [req, setReq] = useState(0);
  const [flagOpen, setFlagOpen] = useState(false);
  // owner removing one manga from this shelf — the pending item drives the
  // confirm dialog, so there's exactly one dialog for the whole grid
  const [pendingRemove, setPendingRemove] = useState<LibItem | null>(null);
  // "Hide manga I already have" — viewing preference, remembered per device.
  const [hideMine, setHideMine] = useState(() => {
    try { return localStorage.getItem(HIDE_MINE_KEY) === "1"; } catch { return false; }
  });
  const toggleHideMine = (on: boolean) => {
    setHideMine(on);
    try { localStorage.setItem(HIDE_MINE_KEY, on ? "1" : "0"); } catch { /* private mode — just don't remember */ }
  };

  // resets live in the handler; the effect only fetches
  const load = () => {
    setData(null);
    setError("");
    setReq(n => n + 1);
  };

  useEffect(() => {
    let alive = true;
    // fetchProfile tries /api/profiles/<u> and quietly retries the mirror at
    // /api/directory/<u> if this deployment's primary module is broken — the
    // same self-healing the directory list already has.
    fetchProfile(username)
      .then(d => {
        if (!alive) return;
        if (d.error) setError(d.error);
        else {
          setData(d);
          setLikeCount(d.profile.likes);
        }
      })
      .catch(() => { if (alive) setError("Couldn't load this profile right now"); });
    return () => { alive = false; };
  }, [username, req]);

  const self = user?.username === username;
  const isLiked = liked.has(username);

  const like = async () => {
    if (!user) {
      setAuthOpen(true);
      toast("Sign in to like shelves and climb the rankings");
      return;
    }
    setBusy(true);
    const r = await likeToggle(username);
    setBusy(false);
    if (r) {
      setLikeCount(r.likes);
      toast.success(r.liked ? `Liked @${username}'s shelf` : `Unliked @${username}'s shelf`);
    }
  };

  const removeProfile = async () => {
    // Same primary → mirror failover as the page load, for admin removals.
    try {
      await deleteProfile(username);
      toast(`Removed @${username}'s profile`);
      setView({ name: "discover" });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : "Couldn't remove that profile");
    }
  };

  /** Owner action: remove a single title from this shelf. Server records the
   *  removal so the reader's next sync can't re-add it, and leaves them one
   *  neutral notice. */
  const removeItem = async () => {
    if (!pendingRemove) return;
    const item = pendingRemove;
    setPendingRemove(null);
    const r = await api("/api/admin/items", { method: "DELETE", body: JSON.stringify({ username, mangaId: item.id }) });
    if (r.ok) {
      toast(`Removed “${item.title}” from @${username}'s shelf`);
      load();
    } else {
      const d = await r.json().catch(() => ({}) as Record<string, unknown>);
      toast.error(String(d.error || "Couldn't remove that title"));
    }
  };

  const items = data?.items ?? [];
  // genres present on this shelf, most common first — powers the dropdown
  // (same shared GenreSelect as the home shelf and My shelf). Titles still
  // awaiting genre data only show under "All genres".
  const genreCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) for (const g of i.genres ?? []) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);
  // a stale pick (e.g. navigating to a shelf without that genre) must never
  // wedge the grid into an unexplained empty list
  const effGenre = genre !== "all" && !genreCounts.some(([g]) => g === genre) ? "all" : genre;
  // "Hide mine" matches by id AND normalised title — the same manga can sit on
  // two shelves under different source ids (MangaDex vs AniList vs Kitsu).
  const owned = useMemo(() => mineKeys(my), [my]);
  const { visible, baseLen, hiddenInBase } = useMemo(() => {
    const iOwn = (i: LibItem) => owned.has(i.id) || owned.has(norm(i.title));
    const needle = q.trim().toLowerCase();
    const base = items.filter(i =>
      (tab === "all" || i.status === tab)
      && (effGenre === "all" || (i.genres ?? []).includes(effGenre))
      && (!needle || i.title.toLowerCase().includes(needle))
    );
    const hidden = hideMine && !self ? base.filter(iOwn) : [];
    const shown = hideMine && !self ? base.filter(i => !iOwn(i)) : base;
    if (sort === "rating") return { visible: [...shown].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1)), baseLen: base.length, hiddenInBase: hidden.length };
    if (sort === "az") return { visible: [...shown].sort((a, b) => a.title.localeCompare(b.title)), baseLen: base.length, hiddenInBase: hidden.length };
    return { visible: shown, baseLen: base.length, hiddenInBase: hidden.length }; // newest first (server order)
  }, [items, tab, q, sort, effGenre, hideMine, self, owned]);
  const everythingHidden = hideMine && !self && baseLen > 0 && baseLen === hiddenInBase;

  const completed = items.filter(i => i.status === "completed").length;
  const rated = items.filter(i => i.rating != null);
  const avg = rated.length ? Math.round((rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length) * 10) / 10 : null;

  const back = () => goBackOr({ name: from } as Parameters<typeof setView>[0]);

  return (
    <div className="space-y-5">
      <button
        type="button"
        onClick={back}
        className="flex items-center gap-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-orange-300"
      >
        <ArrowLeft className="size-4" /> {from === "discover" ? "Discover" : from === "rankings" ? "Rankings" : from === "mylib" ? "My shelf" : "The shelf"}
      </button>

      {error && (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <UserRound className="size-8 text-zinc-600" />
          <p className="text-sm text-zinc-400">{error}</p>
          <Button variant="outline" size="sm" onClick={load}>Try again</Button>
        </div>
      )}

      {!error && !data && (
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            <Skeleton className="size-16 rounded-full bg-zinc-900 sm:size-20" />
            <div className="flex-1 space-y-2"><Skeleton className="h-6 w-48 bg-zinc-900" /><Skeleton className="h-4 w-64 bg-zinc-900" /></div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="aspect-[2/3] w-full rounded-lg bg-zinc-900" />)}
          </div>
        </div>
      )}

      {data && (
        <>
          <div className="relative overflow-hidden rounded-xl border border-zinc-800/80 bg-zinc-900/40">
            {/* personal touch: a hairline in the reader's own accent colour */}
            <span aria-hidden className={cn("h-0.5 w-full bg-gradient-to-r", accentOf(data.profile.accent).grad)} />
            <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
            <Avatar name={data.profile.username} accent={data.profile.accent} size="lg" />
            <div className="min-w-0 flex-1">
              <h1 className="flex flex-wrap items-center gap-2 text-xl font-extrabold tracking-tight sm:text-2xl">
                @{data.profile.username}
                {data.profile.isAdmin && <Crown className="size-5 text-amber-400" aria-label="Site owner" />}
                {self && <span className="rounded border border-orange-500/40 bg-orange-500/10 px-1.5 py-px text-[10px] font-semibold text-orange-300">You</span>}
              </h1>
              <p className="mt-0.5 line-clamp-2 text-sm text-zinc-400">{data.profile.tagline || "Reader"}</p>
              <p className="mt-1 text-xs text-zinc-600">
                Joined {monthYear(data.profile.joinedAt)} · {items.length} manga · {completed} completed{avg != null ? ` · ★ ${avg}/10 avg` : ""}
              </p>
              {(data.profile.genres ?? []).length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {(data.profile.genres ?? []).map(g => (
                    <span key={g} className="rounded-full border border-zinc-700/70 bg-zinc-900/70 px-2 py-px text-[10px] font-medium text-zinc-400">
                      {g}
                    </span>
                  ))}
                </div>
              )}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {self ? (
                <>
                  <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setEditOpen(true)}>
                    <Pencil className="size-4" /> Edit profile
                  </Button>
                  <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => setImportOpen(true)}>
                    <Upload className="size-4" /> Import
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button size="sm" variant="ghost" className="text-red-400 hover:bg-red-500/10 hover:text-red-300">
                        <Trash2 className="size-4" /> <span className="hidden sm:inline">Delete account</span>
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="border-zinc-800 bg-zinc-950">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                        <AlertDialogDescription className="text-zinc-500">
                          This wipes your profile, shelf and likes from the community server and clears the copy on this device. There is no undo — your username becomes free again.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="border-zinc-800 bg-zinc-900 hover:bg-zinc-800">Keep my account</AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-red-600 font-semibold text-white hover:bg-red-500"
                          onClick={() => afterAccountDeleted(username)}
                        >
                          Delete everything
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => void like()}
                    className={cn(
                      "flex items-center gap-2 rounded-md border px-3.5 py-2 text-sm font-semibold transition-all active:scale-95",
                      isLiked
                        ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                        : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-rose-500/40 hover:text-rose-300",
                    )}
                  >
                    {busy ? <Loader2 className="size-4 animate-spin" /> : <Heart className={cn("size-4", isLiked && "fill-rose-400 text-rose-400")} />}
                    {isLiked ? "Liked" : "Like shelf"} · {fmtCount(likeCount)}
                  </button>
                  {/* moderators flag; the owner and other moderators are outside
                      the moderation system, and you can't flag yourself */}
                  {isMod(user) && data.profile.role === "user" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300"
                      onClick={() => setFlagOpen(true)}
                    >
                      <Flag className="size-4" /> <span className="hidden sm:inline">Flag profile</span>
                    </Button>
                  )}
                  {user?.isAdmin && !data.profile.isAdmin && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button size="sm" variant="ghost" className="text-zinc-500 hover:bg-red-500/10 hover:text-red-300" title="Owner moderation">
                          <ShieldAlert className="size-4" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent className="border-zinc-800 bg-zinc-950">
                        <AlertDialogHeader>
                          <AlertDialogTitle>Remove @{data.profile.username}&apos;s profile?</AlertDialogTitle>
                          <AlertDialogDescription className="text-zinc-500">
                            Owner action: this deletes the profile, its shelf and its likes. Make sure it&apos;s spam or a demo account first.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel className="border-zinc-800 bg-zinc-900 hover:bg-zinc-800">Cancel</AlertDialogCancel>
                          <AlertDialogAction className="bg-red-600 font-semibold text-white hover:bg-red-500" onClick={() => void removeProfile()}>
                            Remove profile
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </>
              )}
            </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder={`Search ${self ? "your" : `${data.profile.username}'s`} shelf…`}
                aria-label={self ? "Search your shelf" : `Search ${data.profile.username}'s shelf`}
                className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
              />
            </div>
            {/* phones: the two dropdowns share one row; sm+: `contents` makes
                them direct flex children next to the search, like the home
                shelf and My shelf control bars */}
            <div className={cn("grid gap-2 sm:contents", genreCounts.length ? "grid-cols-2" : "grid-cols-1")}>
              {genreCounts.length > 0 && (
                <GenreSelect
                  value={effGenre}
                  onChange={setGenre}
                  counts={genreCounts}
                  ariaLabel={self ? "Filter your shelf by genre" : `Filter ${data.profile.username}'s shelf by genre`}
                  triggerCls="w-full border-zinc-800 bg-zinc-900 sm:w-44"
                />
              )}
              <Select value={sort} onValueChange={v => setSort(v as "new" | "rating" | "az")}>
                <SelectTrigger aria-label="Sort" className="w-full border-zinc-800 bg-zinc-900 sm:w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-zinc-800 bg-zinc-900">
                  <SelectItem value="new">Recently added</SelectItem>
                  <SelectItem value="rating">Best rated</SelectItem>
                  <SelectItem value="az">A – Z</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {!self && (
            <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-zinc-800/70 bg-zinc-900/40 px-3 py-2">
              <label className="flex min-h-6 cursor-pointer items-center gap-2.5">
                <Switch
                  checked={hideMine}
                  disabled={!user || my.length === 0}
                  onCheckedChange={toggleHideMine}
                  className="data-[state=checked]:bg-orange-500"
                  aria-label="Hide manga I already have"
                />
                <span className={cn("text-[13px] font-medium", user && my.length > 0 ? "text-zinc-300" : "text-zinc-500")}>
                  Hide manga I already have
                </span>
              </label>
              {!user ? (
                <span className="text-xs text-zinc-500">
                  — <button type="button" onClick={() => setAuthOpen(true)} className="font-medium text-orange-400 hover:underline">create a free shelf</button> to filter titles you&apos;ve already read or saved
                </span>
              ) : my.length === 0 ? (
                <span className="text-xs text-zinc-500">— add a few titles to your shelf first</span>
              ) : hideMine && hiddenInBase > 0 ? (
                <span className="flex items-center gap-1.5 text-xs text-zinc-500">
                  <EyeOff className="size-3.5 text-zinc-600" aria-hidden />
                  {hiddenInBase} hidden because you already have {hiddenInBase === 1 ? "it" : "them"}
                </span>
              ) : null}
            </div>
          )}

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
                    {t.value === "all" ? items.length : items.filter(i => i.status === t.value).length}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {visible.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {visible.map(i => (
                <div key={i.id} className="relative">
                  <MangaCard
                    item={i}
                    badge={i.status}
                    onOpen={() => openDetail({ id: i.id, snap: i })}
                  />
                  {/* owner-only: remove this title from the reader's shelf */}
                  {user?.isAdmin && !self && !data.profile.isAdmin && (
                    <button
                      type="button"
                      aria-label={`Remove ${i.title} from this shelf`}
                      title="Remove from this shelf (owner action)"
                      onClick={() => setPendingRemove(i)}
                      className="absolute -right-1.5 -top-1.5 z-10 grid size-7 place-items-center rounded-full border border-zinc-700 bg-zinc-950/95 text-zinc-400 shadow-md transition-colors hover:border-red-500/60 hover:bg-red-500/15 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/50"
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState icon={BookOpen} title={self ? "Your shelf is empty" : `@${data.profile.username}'s shelf is empty`}>
              {self ? (
                <>
                  <p className="max-w-sm text-xs leading-relaxed text-zinc-500">
                    Your shelf is your personal library — it shows on your public profile. Search any title or import your MyAnimeList list to fill it up.
                  </p>
                  <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => setView({ name: "mylib" })}>
                    <LibraryBig className="size-4" /> Build my shelf
                  </Button>
                </>
              ) : (
                <p className="max-w-sm text-xs leading-relaxed text-zinc-500">Check back soon — shelves fill up fast.</p>
              )}
            </EmptyState>
          ) : hideMine && everythingHidden ? (
            <EmptyState icon={EyeOff} title="You already have all of this" sub={`Every manga on @${data.profile.username}'s shelf is already on yours — nothing new to discover here.`}>
              <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300" onClick={() => toggleHideMine(false)}>
                Show everything
              </Button>
            </EmptyState>
          ) : effGenre !== "all" ? (
            <EmptyState
              icon={BookOpen}
              title={`No ${effGenre} titles on this shelf`}
              sub={`Nothing here wears the ${effGenre} badge. Try another genre — titles still waiting for genre data only show under “All genres”.`}
            >
              <Button size="sm" variant="outline" className="border-zinc-700 bg-transparent hover:bg-zinc-900" onClick={() => setGenre("all")}>
                Show all genres
              </Button>
            </EmptyState>
          ) : (
            <EmptyState icon={X} title="Nothing here matches that filter" sub={q.trim() ? `Nothing on this shelf matches “${q.trim()}”.` : "Try a different status tab or sort."} />
          )}

          <EditProfileDialog key={`${data.profile.username}-${data.profile.tagline}-${data.profile.accent}-${(data.profile.genres ?? []).join(",")}`} open={editOpen} onOpenChange={setEditOpen} profile={data.profile} onSaved={load} />

          {/* moderator flag dialog (moderators only, never on owner/mod/self) */}
          <FlagProfileDialog open={flagOpen} onOpenChange={setFlagOpen} username={username} />

          {/* owner removing one title from this shelf */}
          <AlertDialog open={!!pendingRemove} onOpenChange={o => { if (!o) setPendingRemove(null); }}>
            <AlertDialogContent className="border-zinc-800 bg-zinc-950">
              <AlertDialogHeader>
                <AlertDialogTitle>Remove “{pendingRemove?.title}” from @{username}&apos;s shelf?</AlertDialogTitle>
                <AlertDialogDescription className="text-zinc-500">
                  Owner action: the title disappears from their public shelf and can&apos;t be re-added by a later sync. They&apos;ll see a short neutral notice on their next visit — no reason, no names.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="border-zinc-800 bg-zinc-900 hover:bg-zinc-800">Keep it</AlertDialogCancel>
                <AlertDialogAction className="bg-red-600 font-semibold text-white hover:bg-red-500" onClick={() => void removeItem()}>
                  Remove title
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  );
}
