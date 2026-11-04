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
  BookOpen, Compass, Crown, Flag, LayoutDashboard, LibraryBig, Loader2, LogOut, Megaphone, Plus, ShieldCheck, Trophy, UserRound,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { api, fromDTO, norm, postLike, sameTitle, LEGACY_KEY, LIB_KEY, LIKED_KEY, TOKEN_KEY } from "@/components/app/api";
import { AppProvider, useApp, type AppState, type ImportEntry, type SyncState } from "@/components/app/ctx";
import { AuthDialog } from "@/components/app/auth";
import { AnnounceDialog, AnnouncementBanner } from "@/components/app/announce";
import { AddDialog } from "@/components/app/add";
import { ImportDialog } from "@/components/app/import";
import { DetailDialog } from "@/components/app/detail";
import { HomeView } from "@/components/app/home";
import { DiscoverView } from "@/components/app/discover";
import { DashboardView } from "@/components/app/dashboard";
import { ModerationView } from "@/components/app/moderation";
import { RankingsView } from "@/components/app/leaderboard";
import { ProfileView } from "@/components/app/profile";
import { MyLibraryView } from "@/components/app/mylib";
import { DownloadsBar } from "@/components/app/downloads";
import { BackToTop } from "@/components/app/bits";
import { APP_VERSION } from "@/lib/version";
import { listMeta, isMod, type Announcement, type LibItem, type ListKey, type SearchCard, type ShelfOwner, type User, type View } from "@/components/app/types";

type CardSnap = Pick<SearchCard, "id" | "title" | "cover" | "year" | "status">;
type ItemDTO = Parameters<typeof fromDTO>[0];
type ShelfResponse = {
  owner: ShelfOwner | null;
  items: ItemDTO[];
  stats: { readers: number; tracked: number; likes: number };
};

// ------------------------------------------------- hash ↔ state (no routes)
// The whole app lives on "/", so view changes used to leave no history — the
// browser Back button exited the site. Instead, every view/dialog state gets
// a hash: #home | #discover | #rankings | #mylib | #profile/<user> | #m/<id>
// (manga detail) | #add. UI navigation pushes; popstate applies. Dialogs
// pushed by us close via history.back() (their entry sits above a view entry,
// and pushState already truncated any forward junk); deep-linked dialog hashes
// replaceState to a view hash on close so Back never strands the user.
const viewHash = (v: View): string =>
  v.name === "profile" ? `#profile/${encodeURIComponent(v.username)}` : `#${v.name}`;

const hashToView = (h: string): View => {
  const s = h.replace(/^#/, "");
  if (s.startsWith("profile/")) {
    const username = decodeURIComponent(s.slice("profile/".length));
    return username ? { name: "profile", username, from: "discover" } : { name: "discover" };
  }
  if (s === "discover" || s === "rankings" || s === "mylib") return { name: s } as View;
  // owner/moderator views: the render layer checks the session role, and the
  // APIs behind them 403 anyway — a shared #dashboard link is safe for anyone
  if (s === "dashboard" || s === "moderation") return { name: s } as View;
  return { name: "home" }; // "", "#home" or anything unknown
};

const DETAIL_RE = /^#m\/(.+)$/;
type HistState = { br?: number; dlg?: number } | null;

const NAV = [
  { name: "home", label: "The Shelf", short: "Shelf", icon: BookOpen },
  { name: "discover", label: "Discover", short: "Discover", icon: Compass },
  { name: "rankings", label: "Rankings", short: "Rankings", icon: Trophy },
  { name: "mylib", label: "My Shelf", short: "Mine", icon: LibraryBig },
] as const;
// The owner's Dashboard joins the main nav + mobile tab bar (5th tab); the
// moderator's Moderation view lives in the user menu — it's a small utility
// view, not a everyday destination.
const OWNER_NAV = { name: "dashboard", label: "Dashboard", short: "Admin", icon: LayoutDashboard } as const;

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
          {[...NAV, ...(user?.isAdmin ? [OWNER_NAV] : [])].map(n => {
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
                  <DropdownMenuItem onClick={() => setView({ name: "dashboard" })} className="text-zinc-200">
                    <LayoutDashboard className="size-4" /> Dashboard
                  </DropdownMenuItem>
                )}
                {isMod(user) && (
                  <DropdownMenuItem onClick={() => setView({ name: "moderation" })} className="text-zinc-200">
                    <Flag className="size-4" /> Moderation
                  </DropdownMenuItem>
                )}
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
 *  the thumb zone (the owner's Dashboard joins as a fifth tab). Hidden from
 *  `md:` up, where the inline header nav appears. */
function MobileTabBar() {
  const { user, view, setView } = useApp();
  const tabs = [...NAV, ...(user?.isAdmin ? [OWNER_NAV] : [])];
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-zinc-800/70 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <div className={cn("mx-auto grid max-w-md", user?.isAdmin ? "grid-cols-5" : "grid-cols-4")}>
        {tabs.map(n => {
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
  const [addPrefill, setAddPrefill] = useState("");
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
  const viewRef = useRef<View>(view);
  const addOpenRef = useRef(false);
  const suppressDialogClose = useRef(false);
  useEffect(() => { userRef.current = user; }, [user]);
  useEffect(() => { myRef.current = my; }, [my]);
  useEffect(() => { likedRef.current = liked; }, [liked]);
  useEffect(() => { addOpenRef.current = addOpen; }, [addOpen]);

  /** history.pushState wrapped: marks entries we created so Back-from-dialog
   *  knows when it can safely go back, and survives sandboxed previews where
   *  pushState can throw (the app works, just without history entries). */
  const pushHash = useCallback((hash: string, dialog = false) => {
    try { history.pushState({ br: 1, ...(dialog ? { dlg: 1 } : {}) }, "", hash); } catch { /* ignore */ }
  }, []);

  const setView = useCallback((v: View) => {
    const cur = viewRef.current;
    const same = cur.name === v.name && (v.name !== "profile" || cur.name !== "profile" || cur.username === v.username);
    if (!same) {
      viewRef.current = v;
      setViewRaw(v);
      pushHash(viewHash(v));
    }
    window.scrollTo({ top: 0 });
  }, [pushHash]);

  const openProfile = useCallback((username: string) => {
    const cur = viewRef.current;
    if (cur.name === "profile" && cur.username === username) return; // already there
    const v: View = {
      name: "profile",
      username,
      from: cur.name === "profile" ? cur.from : (cur.name === "home" || cur.name === "discover" || cur.name === "rankings" || cur.name === "mylib" ? cur.name : "discover"),
    };
    viewRef.current = v;
    setViewRaw(v);
    pushHash(viewHash(v));
    window.scrollTo({ top: 0 });
  }, [pushHash]);

  /** In-app "back" for the profile view's return button: if the current
   *  history entry is ours (in-app navigation pushed it), Back should return
   *  the way the user came; a deep-linked entry has no in-app history, so fall
   *  back to the view the link was opened from. */
  const goBackOr = useCallback((fallback: View) => {
    if ((history.state as HistState)?.br) history.back();
    else setView(fallback);
  }, [setView]);

  /** Detail dialog close, history-aware: our pushed entry → history.back()
   *  (popstate applies the close); deep-linked entry → strip it in place so
   *  Back afterwards still leaves the app the way the user arrived. */
  const closeDialogEntry = useCallback((rawClose: () => void) => {
    if ((history.state as HistState)?.dlg) {
      // This programmatic back() is a dialog closing, not the user navigating
      // away — the popstate it triggers must not clobber a hash-less dialog
      // the caller opens right after (guest “Sign in” closes Add → opens Auth).
      suppressDialogClose.current = true;
      history.back();
    } else {
      rawClose();
      try { history.replaceState(history.state, "", viewHash(viewRef.current)); } catch { /* ignore */ }
    }
  }, []);

  const openDetail = useCallback((sel: { id: string; snap?: LibItem | null } | null) => {
    if (sel) {
      setDetail(sel);
      pushHash(`#m/${encodeURIComponent(sel.id)}`, true);
    } else {
      closeDialogEntry(() => setDetail(null));
    }
  }, [pushHash, closeDialogEntry]);

  /** Add-dialog open/close with the same history treatment. */
  const setAddOpenNav = useCallback((o: boolean) => {
    if (o === addOpenRef.current) return;
    if (o) {
      setAddOpen(true);
      pushHash("#add", true);
    } else {
      closeDialogEntry(() => setAddOpen(false));
    }
  }, [pushHash, closeDialogEntry]);

  /** openAdd(q) — opens the dialog, optionally with the shelf-search hand-off
   *  query pre-filled and searched immediately. */
  const openAdd = useCallback((q?: string) => {
    setAddPrefill(q ?? "");
    setAddOpenNav(true);
  }, [setAddOpenNav]);

  // Deep-link on load + Back/Forward. Runs before `booted` flips, so a
  // shared #profile/x link renders the right view immediately; popstate
  // applies the hash (hash-less dialogs never survive a history move).
  useEffect(() => {
    const applyHash = () => {
      const hash = window.location.hash;
      const dm = hash.match(DETAIL_RE);
      // A dialog-close back() is not a navigation: keep hash-less dialogs
      // (auth/import) that were opened right after the close, e.g. the guest
      // sign-in hand-off from the Add dialog. A real user Back still resets them.
      if (suppressDialogClose.current) suppressDialogClose.current = false;
      else {
        setAuthOpen(false);
        setImportOpen(false);
        setAnnOpen(false);
      }
      if (dm) {
        setDetail({ id: decodeURIComponent(dm[1]) });
        return;
      }
      setDetail(null);
      if (hash === "#add") {
        setAddOpen(true);
        return;
      }
      setAddOpen(false);
      const v = hashToView(hash);
      viewRef.current = v;
      setViewRaw(v);
    };
    applyHash(); // deep-link, applied without pushing anything
    window.addEventListener("popstate", applyHash);
    return () => window.removeEventListener("popstate", applyHash);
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

  /** Find an existing entry for a card by id first, then by normalised title
   *  (+ year when both sides know it) — the same manga can already sit on the
   *  shelf under a different source's id (MangaDex vs AniList vs Kitsu).
   *  Existing entries are updated in place, never duplicated; pre-existing
   *  duplicates in someone's library are never auto-deleted. */
  const findByCard = (prev: LibItem[], card: Pick<SearchCard, "id" | "title"> & { year?: number | null }) =>
    prev.find(i => i.id === card.id) ?? prev.find(i => sameTitle(i, card));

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
    const existing = findByCard(prev, card);
    let next: LibItem[];
    if (existing) {
      next = prev.map(i => i === existing ? { ...i, status, rating: rating ?? i.rating } : i);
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
      toast("Create a free account to build your shelf — no email needed.");
      return;
    }
    const prev = myRef.current;
    const existing = findByCard(prev, { id, title: snap.title, year: snap.year ?? null });
    if (!existing) {
      if (!key) return;
      commit([{ id, title: snap.title, cover: snap.cover, year: snap.year ?? null, mstatus: snap.status ?? null, status: key, rating: null, addedAt: Date.now() }, ...prev]);
      toast.success(`Added to ${listMeta(key).label}`);
      return;
    }
    if (!key) {
      commit(prev.filter(i => i !== existing));
      toast("Removed from your shelf");
      return;
    }
    commit(prev.map(i => i === existing ? { ...i, status: key } : i));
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
    const existing = findByCard(prev, { id, title: snap.title, year: snap.year ?? null });
    if (!existing) {
      if (rating == null) return;
      commit([{ id, title: snap.title, cover: snap.cover, year: snap.year ?? null, mstatus: snap.status ?? null, status: "reading", rating, addedAt: Date.now() }, ...prev]);
      return;
    }
    commit(prev.map(i => i === existing ? { ...i, rating } : i));
  }, [commit]);

  const removeFromMy = useCallback((id: string) => {
    commit(myRef.current.filter(i => i.id !== id));
    toast("Removed from your shelf");
  }, [commit]);

  // ------------------------------------------------------------- bulk import
  /** Silent bulk merge used by the MAL import. Dedupes by id AND normalized
   *  title — the same title can arrive under a different source's id (e.g.
   *  a MangaDex match already on the shelf vs. a precise AniList match now),
   *  and a re-import of the same file must not duplicate anything. Existing
   *  entries keep their identity; only status/rating follow the import.
   *  New entries preserve the export's order via staggered addedAt. */
  const importMerge = useCallback((entries: ImportEntry[]) => {
    const prev = myRef.current;
    const next = [...prev];
    const byId = new Map(next.map(i => [i.id, i] as const));
    const byTitle = new Map(next.map(i => [norm(i.title), i] as const));
    const stamp = Date.now();
    let added = 0;
    let updated = 0;
    let fresh = 0; // new-entry counter for the addedAt stagger
    for (const e of entries) {
      const nt = norm(e.title);
      if (!nt) continue;
      const ex = byId.get(e.id) ?? byTitle.get(nt);
      if (ex) {
        const statusChanged = ex.status !== e.status;
        const ratingChanged = e.rating != null && ex.rating !== e.rating;
        if (statusChanged || ratingChanged) {
          const idx = next.indexOf(ex);
          next[idx] = { ...ex, status: e.status, rating: e.rating ?? ex.rating };
          updated++;
        }
      } else {
        const item: LibItem = { ...e, addedAt: stamp + (entries.length - fresh) };
        fresh++;
        next.push(item);
        byId.set(item.id, item);
        byTitle.set(nt, item);
        added++;
      }
    }
    if (added || updated) commit(next);
    return { added, updated };
  }, [commit]);

  // ------------------------------------------------------ genre backfill
  /** Attach resolved genre lists to shelf items (exact-id match; items that
   *  already carry a resolved list are never touched) and commit — device
   *  copy + server mirror in one go. Empty arrays are stored too: they mean
   *  "looked up, no vocabulary genres" and must not be re-asked forever. */
  const tagItems = useCallback((genres: Record<string, string[]>) => {
    const prev = myRef.current;
    let changed = false;
    const next = prev.map(i => {
      if (Array.isArray(i.genres)) return i;
      const g = genres[i.id];
      if (!Array.isArray(g)) return i;
      changed = true;
      return { ...i, genres: g };
    });
    if (changed) commit(next);
  }, [commit]);

  const genreRunRef = useRef(false);
  /** Quiet backfill powering the My-shelf genre filter: resolve genres for
   *  shelf items that don't have them yet, in 40-id batches (≤5 rounds per
   *  visit — one upstream request per source per batch, see /api/genres).
   *  Already-resolved items are skipped, failed rounds simply stop and the
   *  next visit retries. Idempotent; safe to call on every shelf visit. */
  const ensureGenres = useCallback(async () => {
    if (genreRunRef.current) return;
    genreRunRef.current = true;
    try {
      let tagged = 0;
      for (let round = 0; round < 5; round++) {
        const pending = myRef.current.filter(i => !Array.isArray(i.genres));
        if (!pending.length) break;
        try {
          const r = await api("/api/genres", { method: "POST", body: JSON.stringify({ ids: pending.slice(0, 40).map(i => i.id) }) });
          if (!r.ok) break; // server hiccup — keep undefined, retry next visit
          const d: { genres?: Record<string, string[]> } = await r.json();
          const hits = Object.entries(d.genres ?? {}).filter(([, g]) => Array.isArray(g));
          if (!hits.length) break; // sources couldn't answer — don't hammer
          tagItems(Object.fromEntries(hits));
          tagged += hits.filter(([, g]) => g.length).length;
        } catch { break; }
      }
      if (tagged > 0) toast(`Genre filter ready — resolved ${tagged} ${tagged === 1 ? "title" : "titles"}`);
    } finally {
      genreRunRef.current = false;
    }
  }, [tagItems]);

  // ------------------------------------------------------- login restore
  const initLibrary = useCallback(async (u: NonNullable<User>) => {
    // server mirror (also confirms the session is still alive)
    let serverItems: LibItem[] = [];
    let serverLiked: string[] = [];
    let notices: { id: number; message: string }[] = [];
    let removed: { id: string; title: string }[] = [];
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
        notices = d.notices ?? [];
        removed = d.removed ?? [];
      }
    } catch { /* server unreachable — device copy still works */ }
    setLiked(new Set(serverLiked));
    localStorage.setItem(LIKED_KEY(u.username), JSON.stringify(serverLiked));

    // Owner-removed titles never come back: drop them from both copies (id
    // AND normalised title — the same manga can live under a different
    // source's id), and show the one-shot neutral notices once.
    const removedIds = new Set(removed.map(r => r.id));
    const removedTitles = new Set(removed.map(r => norm(r.title)).filter(Boolean));
    const isRemoved = (i: LibItem) => removedIds.has(i.id) || removedTitles.has(norm(i.title));
    if (removed.length) {
      serverItems = serverItems.filter(i => !isRemoved(i));
      // the device copy is the master, so its copy must drop them too
      try {
        const rawLocal: LibItem[] = JSON.parse(localStorage.getItem(LIB_KEY(u.username)) || "[]");
        const kept = rawLocal.filter(i => !isRemoved(i));
        if (kept.length !== rawLocal.length) localStorage.setItem(LIB_KEY(u.username), JSON.stringify(kept));
      } catch { /* corrupt local copy — the parse below re-reads it */ }
    }
    if (notices.length) {
      for (const n of notices) toast(n.message, { duration: 9000 });
      void api("/api/me", { method: "PATCH", body: JSON.stringify({ noticeSeen: true }) });
    }

    // device copy (new format) — read AFTER the removed-item purge above so
    // a fresh parse never resurrects an owner-removed title
    let local: LibItem[] = [];
    try { local = JSON.parse(localStorage.getItem(LIB_KEY(u.username)) || "[]"); } catch { /* corrupt JSON — ignore */ }
    local = local.filter(i => !isRemoved(i));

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
      // postLike tries /api/profiles/<u>/like and quietly retries the mirror
      // at /api/directory/<u>/like if this deployment's primary is broken.
      const d = await postLike(username);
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
    my, syncState, addToMy, setStatus, setRating, removeFromMy, importMerge, tagItems, ensureGenres,
    liked, likeToggle,
    view, setView, openProfile, goBackOr,
    addOpen, setAddOpen: setAddOpenNav, openAdd, addPrefill, setAddPrefill,
    importOpen, setImportOpen,
    detail, openDetail,
    announcement, setAnnouncement, annOpen, setAnnOpen,
  }), [
    user, setUserSync, booted, authOpen, initLibrary, logout, afterAccountDeleted,
    shelf, shelfOwner, shelfStats, shelfLoading, shelfError, loadShelf,
    my, syncState, addToMy, setStatus, setRating, removeFromMy, importMerge, tagItems, ensureGenres,
    liked, likeToggle,
    view, setView, openProfile, goBackOr,
    addOpen, setAddOpenNav, openAdd, addPrefill,
    importOpen, detail, openDetail,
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
            <div key={view.name === "profile" ? `profile-${view.username}` : view.name} className="animate-in fade-in duration-300">
              {view.name === "home" && <HomeView />}
              {view.name === "discover" && <DiscoverView />}
              {view.name === "rankings" && <RankingsView />}
              {view.name === "mylib" && <MyLibraryView />}
              {view.name === "profile" && <ProfileView key={view.username} username={view.username} from={view.from} />}
              {/* role-gated views: a shared #dashboard / #moderation hash for
                  anyone else just falls through to The Shelf — and the APIs
                  behind these views 403 regardless */}
              {view.name === "dashboard" && (user?.isAdmin ? <DashboardView /> : <HomeView />)}
              {view.name === "moderation" && (isMod(user) ? <ModerationView /> : <HomeView />)}
            </div>
          )}
        </main>

        {/* Footer — grouped so the (load-bearing) privacy line gets its own
            quiet block instead of a wall of text; still pinned via mt-auto. */}
        <footer className="mt-auto border-t border-zinc-800/60 bg-zinc-950">
          <div className="mx-auto max-w-7xl px-4 pt-8 pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+1rem))]">
            <div className="grid gap-7 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <button type="button" onClick={() => setView({ name: "home" })} className="flex items-center gap-2.5" aria-label="BatoReads home">
                  <span className="grid size-7 place-items-center rounded-lg bg-orange-500/15 text-orange-400">
                    <BookOpen className="size-3.5" />
                  </span>
                  <span className="text-base font-extrabold tracking-tight text-zinc-100">
                    Bato<span className="text-orange-400">Reads</span>
                  </span>
                </button>
                <p className="mt-2.5 max-w-xs text-xs leading-relaxed text-zinc-500">
                  Hand-picked manga, worth your time — curated by Oscar, companion of{" "}
                  <a href="https://instagram.com/batoreads" target="_blank" rel="noreferrer" className="font-medium text-orange-400 hover:underline">@batoreads</a>{" "}
                  on Instagram.
                </p>
              </div>
              <div>
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">The fine print</h2>
                <p className="mt-2.5 flex max-w-sm items-start gap-2 text-xs leading-relaxed text-zinc-500">
                  <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-emerald-400" aria-hidden />
                  <span>
                    No email, no trackers, no personal data — accounts &amp; shelves live on your device; only your public shelf syncs so others can discover you. Moderators can flag profiles, and the owner can remove content or accounts that break the community rules. Delete your account and it&apos;s all gone.
                  </span>
                </p>
              </div>
              <div className="flex flex-col gap-4 sm:col-span-2 lg:col-span-1 lg:flex-row lg:justify-end lg:gap-10">
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Explore</h2>
                  <ul className="mt-2.5 space-y-1.5 text-xs">
                    <li><button type="button" onClick={() => setView({ name: "discover" })} className="text-zinc-400 transition-colors hover:text-orange-300">Discover readers</button></li>
                    <li><button type="button" onClick={() => setView({ name: "rankings" })} className="text-zinc-400 transition-colors hover:text-orange-300">Rankings</button></li>
                    <li><button type="button" onClick={() => setView({ name: "mylib" })} className="text-zinc-400 transition-colors hover:text-orange-300">My shelf</button></li>
                  </ul>
                </div>
                <div>
                  <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-400">Manga data</h2>
                  <p className="mt-2.5 max-w-[16rem] text-xs leading-relaxed text-zinc-500">
                    Covers &amp; details stream live from the MangaDex, AniList &amp; Kitsu APIs (not affiliated). Nothing is downloaded or stored here.
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-7 flex flex-col items-center justify-between gap-1.5 border-t border-zinc-800/60 pt-4 text-center text-[11px] text-zinc-600 sm:flex-row sm:text-left">
              <p>BatoReads · curated by Oscar</p>
              <div className="flex flex-col items-center gap-1.5 sm:flex-row sm:gap-3">
                <p className="flex items-center gap-1.5">
                  <span aria-hidden className="inline-block size-1 rounded-full bg-emerald-500/70" />
                  No email · no trackers · your data stays yours
                </p>
                {/* Build fingerprint: compare with the footer on your live site
                    (or /api/health → version) to confirm which release is
                    running after a deploy. See DEPLOY-UPDATES.md Step 6. */}
                <p title="Build fingerprint — see DEPLOY-UPDATES.md Step 6">build {APP_VERSION}</p>
              </div>
            </div>
          </div>
        </footer>

        <AuthDialog />
        <AnnounceDialog key={annOpen ? `ann-open-${announcement?.updatedAt ?? "new"}` : "ann-closed"} />
        <AddDialog />
        <ImportDialog />
        <DetailDialog key={detail?.id ?? "closed"} />
        <MobileTabBar />
        <BackToTop />
      </div>
    </AppProvider>
  );
}
