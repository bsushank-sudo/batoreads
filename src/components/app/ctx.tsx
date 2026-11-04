// App-wide state context: one provider in page.tsx, every view/dialog reads
// it with useApp() — no prop drilling through ten components.
"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Announcement, Detail, LibItem, ListKey, SearchCard, ShelfOwner, User, View } from "./types";

export type SyncState = "idle" | "syncing" | "synced" | "offline";

/** One import row ready to merge into the library (LibItem minus addedAt). */
export type ImportEntry = Omit<LibItem, "addedAt">;

export type AppState = {
  // session
  user: User;
  setUser: (u: User) => void;
  booted: boolean;
  authOpen: boolean;
  setAuthOpen: (o: boolean) => void;
  initLibrary: (u: NonNullable<User>) => Promise<void>;
  logout: () => Promise<void>;
  afterAccountDeleted: (username: string) => void;
  // home shelf (the owner's library)
  shelf: LibItem[];
  shelfOwner: ShelfOwner | null;
  shelfStats: { readers: number; tracked: number; likes: number };
  shelfLoading: boolean;
  shelfError: boolean;
  loadShelf: () => void;
  // my library (device copy + server sync)
  my: LibItem[];
  syncState: SyncState;
  addToMy: (card: Pick<SearchCard, "id" | "title" | "cover" | "year" | "status">, status?: ListKey, rating?: number | null, silent?: boolean) => boolean;
  setStatus: (id: string, key: ListKey | null, snap: Pick<SearchCard, "id" | "title" | "cover" | "year" | "status">) => void;
  setRating: (id: string, rating: number | null, snap: Pick<SearchCard, "id" | "title" | "cover" | "year" | "status">) => void;
  removeFromMy: (id: string) => void;
  /** Silent bulk merge for imports: dedupes by id AND normalized title
   *  (the same title may arrive under a different source's id), updates
   *  status/rating for titles already on the shelf, appends the rest — one
   *  commit, no per-item toasts. Returns what actually happened. */
  importMerge: (entries: ImportEntry[]) => { added: number; updated: number };
  /** Attach resolved genre lists to shelf items (exact-id match; items that
   *  already have a resolved list are left alone) and commit — device copy
   *  + server mirror in one go. */
  tagItems: (genres: Record<string, string[]>) => void;
  /** Quiet backfill: resolve genres for shelf items that don't have them yet,
   *  in small batched requests (≤40 ids per call, a few rounds per visit —
   *  see POST /api/genres). Idempotent; safe to call on every My-shelf visit. */
  ensureGenres: () => Promise<void>;
  // shelf likes
  liked: Set<string>;
  likeToggle: (username: string) => Promise<{ liked: boolean; likes: number } | null>;
  // owner announcement banner
  announcement: Announcement | null;
  setAnnouncement: (a: Announcement | null) => void;
  annOpen: boolean;
  setAnnOpen: (o: boolean) => void;
  // navigation
  view: View;
  setView: (v: View) => void;
  openProfile: (username: string) => void;
  /** History-aware in-app back for the profile view's return button. */
  goBackOr: (fallback: View) => void;
  // dialogs
  addOpen: boolean;
  setAddOpen: (o: boolean) => void;
  /** Open the Add-manga dialog, optionally with a query pre-filled and
   *  searched (the "Not on your shelf?" empty-state hand-off). */
  openAdd: (q?: string) => void;
  /** One-shot prefill consumed by AddDialog on open (cleared after use). */
  addPrefill: string;
  setAddPrefill: (q: string) => void;
  importOpen: boolean;
  setImportOpen: (o: boolean) => void;
  detail: { id: string; snap?: LibItem | null } | null;
  openDetail: (sel: { id: string; snap?: LibItem | null } | null) => void;
};

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ value, children }: { value: AppState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside <AppProvider>");
  return v;
}

// Convenience type re-exports used across views.
export type { Announcement, Detail, LibItem, ListKey, SearchCard, ShelfOwner, User, View };
