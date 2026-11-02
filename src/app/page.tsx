"use client";

// BatoReads — a community manga shelf.
// One page, one state tree: the owner's curated shelf up front, every reader's
// own library on their device (localStorage, synced to a tiny public mirror),
// discover/rankings/likes on top of it.
//
// Privacy model, stated plainly because it's the product:
//   • password: scrypt-hashed server-side so sign-in works again
//   • library master copy: the reader's own device (a few KB)
//   • public mirror: username, covers, ratings, likes — the whole point of a
//     community shelf. No email, no personal data, no trackers. Delete
//     account = everything gone.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  BookOpen, Compass, Crown, LibraryBig, Loader2, LogOut, Megaphone, Plus, ShieldCheck, Trophy, UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { api, fromDTO, LEGACY_KEY, LIB_KEY, LIKED_KEY, TOKEN_KEY } from "@/components/app/api";
import { AppProvider, useApp, type AppState, type SyncState } from "@/components/app/ctx";
import { AuthDialog } from "@/components/app/auth";
import { AnnounceDialog, AnnouncementBanner } from "@/components/app/announce";
import { AddDialog } from "@/components/app/add";
import { ImportDialog } from "@/components/app/import";
import { DetailDialog } from "@/components/app/detail";
import { HomeView } from "@/components/app/home";
import { DiscoverView } from "@/components/app/discover";
import { RankingsView } from "@/components/app/leaderboard";
import { ProfileView } from "@/components/app/profile";
import { MyLibraryView } from "@/components/app/mylib";
import { DownloadsBar } from "@/components/app/downloads";
import { listMeta, type Announcement, type LibItem, type ListKey, type SearchCard, type ShelfOwner, type User, type View } from "@/components/app/types";

type CardSnap = Pick<SearchCard, "id" | "title" | "cover" | "year" | "status">;
type ItemDTO = Parameters<typeof fromDTO>[0];
type ShelfResponse = {
  owner: ShelfOwner | null;
  items: ItemDTO[];
  stats: { readers: number; tracked: number; likes: number };
};

const NAV = [
  { name: "home", label: "The Shelf", short: "Shelf", icon: BookOpen },
  { name: "discover", label: "Discover", short: "Discover", icon: Compass },
  { name: "rankings", label: "Rankings", short: "Rankings", icon: Trophy },
  { name: "mylib", label: "My Shelf", short: "Mine", icon: LibraryBig },
] as const;

function Navbar() {
  const { user, view, setView, openProfile, setAuthOpen, setAddOpen, setAnnOpen, logout } = useApp();
  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/60 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-3 sm:px-4">
        <button
          type="button"
          onClick={() => setView({ name: "home" })}
          className="flex shrink-0 items-center gap-2.5"
          aria-label="BatoReads home"
        >
          <span className="grid size-8 place-items-center rounded-lg bg-orange-500/15 text-orange-400">
            <BookOpen className="size-4" />
          </span>
          <span className="hidden text-lg font-extrabold tracking-tight sm:block">
            Bato<span className="text-orange-400">Reads</span>
          </span>
        </button>

        {/* desktop: inline nav. phones + small tablets use the bottom tab bar
            (at 640–768px the four tabs + logo + sign-in don't fit — they used
            to get clipped at the right edge, which read as "cut off"). */}
        <nav className="scroll-thin mx-1 hidden flex-1 items-center gap-1 overflow-x-auto md:flex" aria-label="Main">
          {NAV.map(n => {
            const active = view.name === n.name;
            return (
              <button
                key={n.name}
                type="button"
                onClick={() => setView({ name: n.name } as View)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold transition-colors",
                  active ? "bg-orange-500/15 text-orange-300" : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100",
                )}
              >
                <n.icon className="size-4" />
                <span>{n.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="ms-auto flex shrink-0 items-center gap-1.5 sm:ms-0 sm:gap-2">
          {user?.isAdmin && (
            <Button
              size="sm"
              variant="outline"
              aria-label="Add manga"
              className="h-9 border-zinc-700 bg-transparent px-2.5 hover:border-orange-500/50 hover:bg-orange-500/10 hover:text-orange-300 sm:px-3"
              onClick={() => setAddOpen(true)}
            >
              <Plus className="size-4" /> <span className="hidden sm:inline">Add manga</span>
            </Button>
          )}
          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="secondary" className="max-w-40 gap-1.5">
                  {user.isAdmin && <Crown className="size-3.5 shrink-0 text-amber-400" />}
                  <span className="truncate">@{user.username}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="border-zinc-800 bg-zinc-900">
                {user.isAdmin && (
                  <DropdownMenuItem onClick={() => setAnnOpen(true)} className="text-zinc-200">
                    <Megaphone className="size-4" /> Announcement
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => openProfile(user.username)} className="text-zinc-200">
                  <UserRound className="size-4" /> My profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void logout()} className="text-zinc-200 focus:text-red-300">
                  <LogOut className="size-4" /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button size="sm" className="h-9 bg-orange-500 font-semibold text-zinc-950 hover:bg-orange-400" onClick={() => setAuthOpen(true)}>
              Sign in
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}

/** Bottom tab bar for phones + small tablets — the four main views live in
 *  the thumb zone. Hidden from `md:` up, where the inline header nav appears. */
function MobileTabBar() {
  const { view, setView } = useApp();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-zinc-800/70 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-4">
        {NAV.map(n => {
          const active = view.name === n.name;
          return (
            <button
              key={n.name}
              type="button"
              onClick={() => setView({ name: n.name } as View)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex h-14 min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors active:scale-95",
                active ? "text-orange-400" : "text-zinc-500 active:text-zinc-200",
              )}
            >
              <n.icon className={cn("size-5 transition-transform", active && "scale-110")} aria-hidden />
              <span className="leading-none">{n.short}</span>
              <span aria-hidden className={cn("absolute top-0 h-0.5 rounded-full bg-orange-400 transition-all", active ? "w-8" : "w-0")} />
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default function Home() {
  // session
  const [user, setUser] = useState<User>(null);
  const [booted, setBooted] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  // navigation
  const [view, setViewRaw] = useState<View>({ name: "home" });
  // owner shelf
  const [shelf, setShelf] = useState<LibItem[]>([]);
  const [shelfOwner, setShelfOwner] = useState<ShelfOwner | null>(null);
  const [shelfStats, setShelfStats] = useState({ readers: 0, tracked: 0, likes: 0 });
  const [shelfLoading, setShelfLoading] = useState(true);
  const [shelfError, setShelfError] = useState(false);
  // my library + likes
  const [my, setMy] = useState<LibItem[]>([]);
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [syncState, setSyncState] = useState<SyncState>("idle");
  // dialogs
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [detail, setDetail] = useState<{ id: string; snap?: LibItem | null } | null>(null);
  // owner announcement banner (fetched once per page load; guests included)
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [annOpen, setAnnOpen] = useState(false);

  // refs so the persistence engine always sees fresh values
  const userRef = useRef<User>(null);
  const myRef = useRef<LibItem[]>([]);
  const likedRef = useRef<Set<string>>(new Set());
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { myRef.current = my; }, [my]);
  useEffect(() => { likedRef.current = liked; }, [liked]);

  const setView = useCallback((v: View) => {
    setViewRaw(v);
    window.scrollTo({ top: 0 });
  }, []);

  // ------------------------------------------------------------ announcement
  useEffect(() => {
    api("/api/announcement")
      .then(r => r.json())
      .then((d: { announcement: Announcement | null }) => {
        if (d?.announcement) setAnnouncement(d.announcement);
      })
      .catch(() => { /* no banner on failure — the site works without it */ });
  }, []);

  const openProfile = useCallback((username: string) => {
    setViewRaw(v => ({
      name: "profile",
      username,
      from: v.name === "profile" ? v.from : (v.name === "home" || v.name === "discover" || v.name === "rankings" || v.name === "mylib" ? v.name : "discover"),
    }));
    window.scrollTo({ top: 0 });
  }, []);

  const openDetail = useCallback((sel: { id: string; snap?: LibItem | null } | null) => setDetail(sel), []);

  // ------------------------------------------------------------------ shelf
  const loadShelf = useCallback(() => {
    api("/api/library")
      .then(r => r.json())
      .then((d: ShelfResponse | { error: string }) => {
        if (d && Array.isArray((d as ShelfResponse).items)) {
          const res = d as ShelfResponse;
          setShelf(res.items.map(fromDTO));
          setShelfOwner(res.owner);
          setShelfStats(res.stats);
          setShelfError(false);
        } else setShelfError(true);
      })
      .catch(() => setShelfError(true))
      .finally(() => setShelfLoading(false));
  }, []);
  useEffect(() => { loadShelf(); }, [loadShelf]);

  // ------------------------------------------------------- library + sync
  const pushSync = useCallback(() => {
    const u = userRef.current;
    if (!u) return;
    setSyncState("syncing");
    api("/api/me", { method: "PUT", body: JSON.stringify({ items: myRef.current }) })
      .then(r => {
        if (!r.ok) throw new Error();
        setSyncState("synced");
      })
      .catch(() => {
        setSyncState("offline");
        toast("Saved on your device — couldn't reach the server, will retry on your next change");
      });
  }, []);

  const scheduleSync = useCallback(() => {
    if (syncTimer.current) clearTimeout(syncTimer.current);
    syncTimer.current = setTimeout(() => pushSync(), 700);
  }, [pushSync]);

  /** Update the device copy + queue the public-mirror sync. */
  const commit = useCallback((next: LibItem[]) => {
    myRef.current = next; // sync immediately — batches of commits must chain
    setMy(next);
    const u = userRef.current;
    if (u) {
      localStorage.setItem(LIB_KEY(u.username), JSON.stringify(next));
      scheduleSync();
      if (u.isAdmin) loadShelf(); // the owner's shelf IS the home page
    }
  }, [scheduleSync, loadShelf]);

  const addToMy = useCallback((card: CardSnap, status: ListKey = "reading", rating: number | null = null, silent = false): boolean => {
    const u = userRef.current;
    if (!u) {
      if (!silent) {
        setAuthOpen(true);
        toast("Create a free account to build your shelf — no email needed.");
      }
      return false;
    }
    const prev = myRef.current;
    const existing = prev.find(i => i.id === card.id);
    let next: LibItem[];
    if (existing) {
      next = prev.map(i => i.id === card.id ? { ...i, status, rating: rating ?? i.rating } : i);
    } else {
      next = [{
        id: card.id, title: card.title, cover: card.cover, year: card.year ?? null,
        mstatus: card.status ?? null, status, rating, addedAt: Date.now(),
      }, ...prev];
    }
    commit(next);
    if (!silent) toast.success(`Added to ${listMeta(status).label}`);
    return true;
  }, [commit]);

  const setStatus = useCallback((id: string, key: ListKey | null, snap: CardSnap) => {
    const u = userRef.current;
    if (!u) {
      setAuthOpen(true);
      toast("Create a free account to build your list — no email needed.");
      return;
    }
    const prev = myRef.current;
    const existing = prev.find(i => i.id === id);
    if (!existing) {
      if (!key) return;
      commit([{ id, title: snap.title, cover: snap.cover, year: snap.year ?? null, mstatus: snap.status ?? null, status: key, rating: null, addedAt: Date.now() }, ...prev]);
      toast.success(`Added to ${listMeta(key).label}`);
      return;
    }
    if (!key) {
      commit(prev.filter(i => i.id !== id));
      toast("Removed from your shelf");
      return;
    }
    commit(prev.map(i => i.id === id ? { ...i, status: key } : i));
    toast.success(`Moved to ${listMeta(key).label}`);
  }, [commit]);

  const setRating = useCallback((id: string, rating: number | null, snap: CardSnap) => {
    const u = userRef.current;
    if (!u) {
      setAuthOpen(true);
      toast("Sign in to rate what you read");
      return;
    }
    const prev = myRef.current;
    const existing = prev.find(i => i.id === id);
    if (!existing) {
      if (rating == null) return;
      commit([{ id, title: snap.title, cover: snap.cover, year: snap.year ?? null, mstatus: snap.status ?? null, status: "reading", rating, addedAt: Date.now() }, ...prev]);
      return;
    }
    commit(prev.map(i => i.id === id ? { ...i, rating } : i));
  }, [commit]);

  const removeFromMy = useCallback((id: string) => {
    commit(myRef.current.filter(i => i.id !== id));
    toast("Removed from your shelf");
  }, [commit]);

  // ------------------------------------------------------- login restore
  const initLibrary = useCallback(async (u: NonNullable<User>) => {
    // server mirror (also confirms the session is still alive)
    let serverItems: LibItem[] = [];
    let serverLiked: string[] = [];
    try {
      const r = await api("/api/me");
      if (r.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setUser(null);
        toast("Your session expired — sign in again");
        return;
      }
      if (r.ok) {
        const d = await r.json();
        serverItems = (d.items ?? []).map(fromDTO);
        serverLiked = d.liked ?? [];
      }
    } catch { /* server unreachable — device copy still works */ }
    setLiked(new Set(serverLiked));
    localStorage.setItem(LIKED_KEY(u.username), JSON.stringify(serverLiked));

    // device copy (new format)
    let local: LibItem[] = [];
    try { local = JSON.parse(localStorage.getItem(LIB_KEY(u.username)) || "[]"); } catch { /* corrupt JSON — ignore */ }

    // pre-community format: {reading: [ids], planned: [...], completed: [...]}
    let legacy: Partial<Record<ListKey, string[]>> | null = null;
    try {
      const raw = localStorage.getItem(LEGACY_KEY(u.username));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.reading) || Array.isArray(parsed?.planned) || Array.isArray(parsed?.completed)) {
          legacy = parsed;
        }
      }
    } catch { /* ignore */ }

    if (!local.length && legacy) {
      // convert old id-lists into full items using shelf/server snapshots,
      // fetching details for anything unknown
      const snapMap = new Map<string, LibItem>();
      try {
        const r = await api("/api/library");
        const d = await r.json();
        if (Array.isArray(d?.items)) for (const it of d.items) snapMap.set(it.id, fromDTO(it));
      } catch { /* shelf unreachable — fetch per-id below */ }
      for (const it of serverItems) snapMap.set(it.id, it);
      const converted: LibItem[] = [];
      const missing: { id: string; status: ListKey }[] = [];
      for (const l of ["reading", "planned", "completed"] as ListKey[]) {
        for (const id of legacy[l] ?? []) {
          const snap = snapMap.get(id);
          if (snap) converted.push({ ...snap, status: l });
          else missing.push({ id, status: l });
        }
      }
      const fetched = await Promise.all(missing.slice(0, 60).map(async m => {
        try {
          const r = await api(`/api/manga/${m.id}`);
          if (!r.ok) return null;
          const d = await r.json();
          return { id: m.id, title: d.title as string, cover: d.cover as string | null, year: d.year as number | null, mstatus: (d.status as string) ?? null, status: m.status, rating: null, addedAt: Date.now() } as LibItem;
        } catch { return null; }
      }));
      local = [...fetched.filter((x): x is LibItem => !!x), ...converted];
      if (local.length) toast(`Carried over ${local.length} titles from your old lists`);
      localStorage.removeItem(LEGACY_KEY(u.username));
    }

    // device copy wins (it's the master); otherwise restore from the server
    if (local.length) {
      myRef.current = local;
      setMy(local);
      localStorage.setItem(LIB_KEY(u.username), JSON.stringify(local));
      if (JSON.stringify(local) !== JSON.stringify(serverItems)) {
        scheduleSync();
        if (serverItems.length) toast(`Restored ${local.length} titles from this device`);
      } else {
        setSyncState("synced");
      }
    } else if (serverItems.length) {
      myRef.current = serverItems;
      setMy(serverItems);
      localStorage.setItem(LIB_KEY(u.username), JSON.stringify(serverItems));
      setSyncState("synced");
      toast(`Signed in — restored your ${serverItems.length}-title shelf`);
    } else {
      myRef.current = [];
      setMy([]);
    }
  }, [scheduleSync]);

  useEffect(() => {
    api("/api/auth")
      .then(r => r.json())
      .then(async (d: { user: NonNullable<User> | null }) => {
        if (d.user) {
          setUser(d.user);
          await initLibrary(d.user);
        } else {
          localStorage.removeItem(TOKEN_KEY);
        }
      })
      .catch(() => {})
      .finally(() => setBooted(true));
  }, [initLibrary]);

  const logout = useCallback(async () => {
    await api("/api/auth", { method: "POST", body: JSON.stringify({ action: "logout" }) });
    localStorage.removeItem(TOKEN_KEY);
    userRef.current = null;
    setUser(null);
    myRef.current = [];
    setMy([]);
    likedRef.current = new Set();
    setLiked(new Set());
    setSyncState("idle");
    setView({ name: "home" });
    toast("Signed out — your shelf stays saved on this device");
  }, [setView]);

  const afterAccountDeleted = useCallback((username: string) => {
    void api("/api/me", { method: "DELETE" }).then(r => {
      if (!r.ok) {
        toast.error("Couldn't delete right now — try again");
        return;
      }
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(LIB_KEY(username));
      localStorage.removeItem(LIKED_KEY(username));
      localStorage.removeItem(LEGACY_KEY(username));
      userRef.current = null;
      setUser(null);
      myRef.current = [];
      setMy([]);
      likedRef.current = new Set();
      setLiked(new Set());
      setSyncState("idle");
      setView({ name: "home" });
      toast("Account deleted — profile, shelf and likes are gone. Nothing else was ever stored.");
    });
  }, [setView]);

  // ------------------------------------------------------------- likes
  const likeToggle = useCallback(async (username: string): Promise<{ liked: boolean; likes: number } | null> => {
    const u = userRef.current;
    if (!u) return null;
    if (u.username === username) return null;
    const was = likedRef.current.has(username);
    const optimistic = new Set(likedRef.current);
    if (was) optimistic.delete(username); else optimistic.add(username);
    likedRef.current = optimistic; // sync immediately for consecutive toggles
    setLiked(optimistic);
    try {
      const r = await api(`/api/profiles/${encodeURIComponent(username)}/like`, { method: "POST" });
      if (!r.ok) throw new Error();
      const d: { liked: boolean; likes: number } = await r.json();
      const fixed = new Set(likedRef.current);
      if (d.liked) fixed.add(username); else fixed.delete(username);
      likedRef.current = fixed;
      setLiked(fixed);
      return d;
    } catch {
      const revert = new Set(likedRef.current);
      if (was) revert.add(username); else revert.delete(username);
      likedRef.current = revert;
      setLiked(revert);
      toast.error("Couldn't reach the server — try again");
      return null;
    }
  }, []);

  // wrapped so userRef stays in sync even for back-to-back calls
  const setUserSync = useCallback((u: User) => {
    userRef.current = u;
    setUser(u);
  }, []);

  // ------------------------------------------------------------- shell
  const ctxValue: AppState = useMemo(() => ({
    user, setUser: setUserSync, booted, authOpen, setAuthOpen, initLibrary, logout, afterAccountDeleted,
    shelf, shelfOwner, shelfStats, shelfLoading, shelfError, loadShelf,
    my, syncState, addToMy, setStatus, setRating, removeFromMy,
    liked, likeToggle,
    view, setView, openProfile,
    addOpen, setAddOpen, importOpen, setImportOpen,
    detail, openDetail,
    announcement, setAnnouncement, annOpen, setAnnOpen,
  }), [
    user, setUserSync, booted, authOpen, initLibrary, logout, afterAccountDeleted,
    shelf, shelfOwner, shelfStats, shelfLoading, shelfError, loadShelf,
    my, syncState, addToMy, setStatus, setRating, removeFromMy,
    liked, likeToggle,
    view, setView, openProfile,
    addOpen, importOpen, detail, openDetail,
    announcement, annOpen,
  ]);

  return (
    <AppProvider value={ctxValue}>
      {/* min-h-dvh: 100vh on phones includes the area behind the browser's
          URL bar, which pushes the footer (and bottom tab bar) off-screen.
          dvh tracks the *visible* height instead. The bottom padding leaves
          room for the fixed tab bar on anything narrower than md. */}
      <div className="flex min-h-dvh flex-col bg-zinc-950 pb-[calc(3.5rem+env(safe-area-inset-bottom))] text-zinc-100 md:pb-0">
        <AnnouncementBanner />
        <Navbar />
        <DownloadsBar />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
          {!booted ? (
            <div className="flex items-center justify-center gap-2 py-24 text-zinc-500">
              <Loader2 className="size-5 animate-spin" /> Warming up the shelves…
            </div>
          ) : (
            <>
              {view.name === "home" && <HomeView />}
              {view.name === "discover" && <DiscoverView />}
              {view.name === "rankings" && <RankingsView />}
              {view.name === "mylib" && <MyLibraryView />}
              {view.name === "profile" && <ProfileView key={view.username} username={view.username} from={view.from} />}
            </>
          )}
        </main>

        <footer className="mt-auto border-t border-zinc-800/60 bg-zinc-950">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-1.5 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 text-center text-xs text-zinc-500 sm:flex-row sm:text-left">
            <p>BatoReads · curated by Oscar</p>
            <p className="flex items-center justify-center gap-1.5">
              <ShieldCheck className="size-3.5 text-emerald-400" />
              No email, no trackers, no personal data — accounts &amp; lists live on your device; only your public shelf syncs so others can discover you. Delete your account and it&apos;s all gone.
            </p>
            <p>Manga data &amp; covers via the MangaDex, AniList &amp; Kitsu APIs (not affiliated)</p>
          </div>
        </footer>

        <AuthDialog />
        <AnnounceDialog key={annOpen ? `ann-open-${announcement?.updatedAt ?? "new"}` : "ann-closed"} />
        <AddDialog />
        <ImportDialog />
        <DetailDialog key={detail?.id ?? "closed"} />
        <MobileTabBar />
      </div>
    </AppProvider>
  );
}
