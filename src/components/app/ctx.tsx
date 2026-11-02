// App-wide state context: one provider in page.tsx, every view/dialog reads
// it with useApp() — no prop drilling through ten components.
"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Announcement, Detail, LibItem, ListKey, SearchCard, ShelfOwner, User, View } from "./types";

export type SyncState = "idle" | "syncing" | "synced" | "offline";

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
  // dialogs
  addOpen: boolean;
  setAddOpen: (o: boolean) => void;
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
