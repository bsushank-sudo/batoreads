// Shared client types + constants for the whole app.
import { BookOpen, Bookmark, CheckCircle2, type LucideIcon } from "lucide-react";

export type Role = "owner" | "moderator" | "user";
export type User = { username: string; isAdmin: boolean; role: Role } | null;
export const isOwner = (u: User) => !!u?.isAdmin;
export const isMod = (u: User) => !!u && !u.isAdmin && u.role === "moderator";

export const LISTS = [
  { key: "reading", label: "Reading", icon: BookOpen, cls: "border-orange-500/50 bg-orange-500/15 text-orange-300" },
  { key: "planned", label: "Plan to Read", icon: Bookmark, cls: "border-amber-400/40 bg-amber-400/10 text-amber-200" },
  { key: "completed", label: "Completed", icon: CheckCircle2, cls: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300" },
] as const;
export type ListKey = (typeof LISTS)[number]["key"];
export const listMeta = (key: ListKey) => LISTS.find(l => l.key === key)!;

// One manga in somebody's library (owner shelf, my shelf, any profile).
export type LibItem = {
  id: string; // MangaDex uuid | anilist:N | kitsu:N
  title: string;
  cover: string | null;
  year: number | null;
  mstatus: string | null; // publish status snapshot
  status: ListKey;
  rating: number | null; // 0-10
  // The title's genres on the shared community vocabulary (src/lib/genres).
  // undefined = genres not resolved yet (the shelf backfill will get them);
  // [] = resolved, but the title has no vocabulary genres (unfilterable).
  genres?: string[];
  addedAt: number; // epoch ms
};

// Search result card (straight from /api/search).
export type SearchCard = {
  id: string; source: string; title: string;
  cover: string | null; year?: number | null; status?: string | null;
};

export type Detail = {
  id: string; source: string; title: string; alts: string[]; description: string; status: string | null;
  year: number | null; tags: string[]; author: string | null; cover: string | null;
  rating: number | null; follows: number | null; readUrl: string;
};

export type ProfileSummary = {
  username: string; tagline: string; accent: string; isAdmin: boolean; role: Role; likes: number;
  itemCount: number; joinedAt: string;
  genres?: string[]; // self-declared favourites — optional so a not-yet-redeployed server can't break the UI
  top: { id: string; title: string; cover: string | null; rating: number | null }[];
  liked: boolean;
};

export type ShelfOwner = { username: string; tagline: string; accent: string; likes: number; joinedAt: string };

// The owner's site-wide banner announcement (singleton — one active at a time).
export type Announcement = { message: string; updatedAt: string };

export type View =
  | { name: "home" }
  | { name: "discover" }
  | { name: "rankings" }
  | { name: "mylib" }
  | { name: "profile"; username: string; from: "home" | "discover" | "rankings" | "mylib" }
  // owner-only / moderator-only views — the hash exists for everyone, but
  // the views check the session role AND the APIs behind them 403 anyway
  | { name: "dashboard" }
  | { name: "moderation" };

export const STATUS_LABEL: Record<string, string> = {
  ongoing: "Ongoing", completed: "Completed", cancelled: "Cancelled",
  hiatus: "Hiatus", upcoming: "Upcoming", abandoned: "Dropped",
};
export const STATUS_STYLE: Record<string, string> = {
  ongoing: "text-emerald-400", completed: "text-zinc-300", cancelled: "text-red-400",
  hiatus: "text-amber-400", upcoming: "text-orange-300", abandoned: "text-red-300",
};

// Avatar accent palette (static Tailwind strings so the JIT picks them up).
export const ACCENTS: Record<string, { grad: string; text: string; soft: string; ring: string }> = {
  orange: { grad: "from-orange-500 to-amber-600", text: "text-orange-400", soft: "bg-orange-500/15", ring: "ring-orange-500/60" },
  amber: { grad: "from-amber-500 to-yellow-600", text: "text-amber-400", soft: "bg-amber-500/15", ring: "ring-amber-500/60" },
  rose: { grad: "from-rose-500 to-pink-600", text: "text-rose-400", soft: "bg-rose-500/15", ring: "ring-rose-500/60" },
  red: { grad: "from-red-500 to-orange-700", text: "text-red-400", soft: "bg-red-500/15", ring: "ring-red-500/60" },
  emerald: { grad: "from-emerald-500 to-teal-600", text: "text-emerald-400", soft: "bg-emerald-500/15", ring: "ring-emerald-500/60" },
  lime: { grad: "from-lime-500 to-green-600", text: "text-lime-400", soft: "bg-lime-500/15", ring: "ring-lime-500/60" },
  fuchsia: { grad: "from-fuchsia-500 to-purple-600", text: "text-fuchsia-400", soft: "bg-fuchsia-500/15", ring: "ring-fuchsia-500/60" },
  zinc: { grad: "from-zinc-400 to-zinc-600", text: "text-zinc-300", soft: "bg-zinc-500/15", ring: "ring-zinc-400/60" },
};
export const accentOf = (key: string) => ACCENTS[key] ?? ACCENTS.orange;

export const fmtCount = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `${n}`);
export const monthYear = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", year: "numeric" });
