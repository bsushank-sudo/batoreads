// Public profile: any reader's shelf with their statuses and ratings, a like
// button, and (on your own profile) edit + MAL import + delete-account.
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, BookOpen, Crown, Heart, LibraryBig, Loader2, Pencil,
  Search, ShieldAlert, Trash2, Upload, UserRound, X,
} from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { api } from "./api";
import { useApp } from "./ctx";
import { Avatar, MangaCard } from "./bits";
import {
  ACCENTS, fmtCount, LISTS, listMeta, monthYear, type LibItem, type ListKey, type ProfileSummary,
} from "./types";

type Full = { profile: ProfileSummary; items: LibItem[] };

function EditProfileDialog({ open, onOpenChange, profile, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; profile: ProfileSummary; onSaved: () => void }) {
  const [tagline, setTagline] = useState(profile.tagline);
  const [accent, setAccent] = useState(profile.accent);
  const [busy, setBusy] = useState(false);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await api("/api/me", { method: "PATCH", body: JSON.stringify({ tagline, accent }) });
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
          <DialogDescription className="text-zinc-500">A tagline and a colour — that&apos;s the whole profile. No personal info here, ever.</DialogDescription>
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
          <Button type="submit" disabled={busy} className="w-full bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400">
            {busy && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ProfileView({ username, from }: { username: string; from: "home" | "discover" | "rankings" | "mylib" }) {
  const { user, setAuthOpen, view, setView, liked, likeToggle, openDetail, setImportOpen, afterAccountDeleted } = useApp();
  const [data, setData] = useState<Full | null>(null);
  const [error, setError] = useState("");
  const [likeCount, setLikeCount] = useState(0);
  const [tab, setTab] = useState<"all" | ListKey>("all");
  const [sort, setSort] = useState<"new" | "rating" | "az">("new");
  const [q, setQ] = useState("");
  const [editOpen, setEditOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [req, setReq] = useState(0);

  // resets live in the handler; the effect only fetches
  const load = () => {
    setData(null);
    setError("");
    setReq(n => n + 1);
  };

  useEffect(() => {
    let alive = true;
    api(`/api/profiles/${encodeURIComponent(username)}`)
      .then(r => r.json())
      .then((d: Full & { error?: string }) => {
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
    const r = await api(`/api/profiles/${encodeURIComponent(username)}`, { method: "DELETE" });
    if (r.ok) {
      toast(`Removed @${username}'s profile`);
      setView({ name: "discover" });
    } else {
      const d = await r.json().catch(() => ({}) as Record<string, unknown>);
      toast.error(String(d.error || "Couldn't remove that profile"));
    }
  };

  const items = data?.items ?? [];
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = items.filter(i =>
      (tab === "all" || i.status === tab) && (!needle || i.title.toLowerCase().includes(needle))
    );
    if (sort === "rating") return [...filtered].sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    if (sort === "az") return [...filtered].sort((a, b) => a.title.localeCompare(b.title));
    return filtered; // newest first (server order)
  }, [items, tab, q, sort]);

  const completed = items.filter(i => i.status === "completed").length;
  const rated = items.filter(i => i.rating != null);
  const avg = rated.length ? Math.round((rated.reduce((s, i) => s + (i.rating ?? 0), 0) / rated.length) * 10) / 10 : null;

  const back = () => setView({ name: from } as typeof view);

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
          <div className="flex flex-col gap-4 rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-4 sm:flex-row sm:items-center sm:p-5">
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

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500" />
              <Input
                value={q}
                onChange={e => setQ(e.target.value)}
                placeholder={`Search ${self ? "your" : `${data.profile.username}'s`} shelf...`}
                aria-label="Search this shelf"
                className="border-zinc-800 bg-zinc-900 pl-9 focus-visible:ring-orange-500/30"
              />
            </div>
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
                <MangaCard
                  key={i.id}
                  item={i}
                  badge={i.status}
                  onOpen={() => openDetail({ id: i.id, snap: i })}
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <BookOpen className="size-8 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">
                {self ? "Your shelf is empty" : `@${data.profile.username}'s shelf is empty`}
              </p>
              <p className="max-w-xs text-xs text-zinc-500">
                {self ? "Search any title or import your MyAnimeList list to fill it up." : "Check back soon — shelves fill up fast."}
              </p>
              {self && (
                <div className="mt-2 flex gap-2">
                  <Button size="sm" className="bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => setView({ name: "mylib" })}>
                    <LibraryBig className="size-4" /> Build my shelf
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 py-16 text-center">
              <X className="size-8 text-zinc-600" />
              <p className="text-sm font-medium text-zinc-300">Nothing here matches that filter.</p>
            </div>
          )}

          <EditProfileDialog key={`${data.profile.username}-${data.profile.tagline}-${data.profile.accent}`} open={editOpen} onOpenChange={setEditOpen} profile={data.profile} onSaved={load} />
        </>
      )}
    </div>
  );
}
