// Shared profile payload helpers used by /api/profiles* and /api/me.
import { db } from "@/lib/db";
import { getRole } from "@/lib/roles";
import { ID_RE } from "@/lib/sources";

export const ACCENT_KEYS = ["orange", "amber", "rose", "red", "emerald", "lime", "fuchsia", "zinc"] as const;
export type Accent = (typeof ACCENT_KEYS)[number];
export const STATUS_KEYS = new Set(["reading", "planned", "completed"]);

/** Server-side twin of the client `norm()` (src/components/app/api.ts):
 *  lowercase + strip everything but a-z0-9. Identity across manga sources is
 *  normalised title (+ year), never the raw id — keep both in sync. */
export const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

export type ItemDTO = {
  id: string; // manga id (MangaDex uuid / anilist:N / kitsu:N)
  title: string;
  cover: string | null;
  year: number | null;
  mstatus: string | null;
  status: string; // reading | planned | completed
  rating: number | null; // 0-10
  addedAt: string;
};

export type ProfileDTO = {
  username: string;
  tagline: string;
  accent: string;
  isAdmin: boolean;
  role: "owner" | "moderator" | "user";
  likes: number;
  itemCount: number;
  joinedAt: string;
  top: { id: string; title: string; cover: string | null; rating: number | null }[];
  liked: boolean; // has the viewer liked this shelf
};

const itemDTO = (it: {
  mangaId: string; title: string; cover: string | null; year: number | null;
  mstatus: string | null; status: string; rating: number | null; addedAt: Date;
}): ItemDTO => ({
  id: it.mangaId, title: it.title, cover: it.cover, year: it.year, mstatus: it.mstatus,
  status: it.status, rating: it.rating, addedAt: it.addedAt.toISOString(),
});

export const toItemDTO = itemDTO;

/** Validate + normalise one incoming library item; null = drop it. */
export function cleanItem(raw: unknown): ItemDTO | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  if (!ID_RE.test(id)) return null;
  const title = typeof r.title === "string" ? r.title.trim().slice(0, 200) : "";
  if (!title) return null;
  const cover = typeof r.cover === "string" && r.cover.startsWith("/api/cover") ? r.cover.slice(0, 600) : null;
  const year = Number.isInteger(r.year) && (r.year as number) > 1900 && (r.year as number) < 2200 ? (r.year as number) : null;
  const mstatus = typeof r.mstatus === "string" ? r.mstatus.slice(0, 20) : null;
  const status = typeof r.status === "string" && STATUS_KEYS.has(r.status) ? r.status : "reading";
  const rating = Number.isInteger(r.rating) ? Math.min(10, Math.max(0, r.rating as number)) : null;
  const ts = typeof r.addedAt === "number" && r.addedAt > 0 ? r.addedAt : Date.now();
  return { id, title, cover, year, mstatus, status, rating, addedAt: new Date(Math.min(ts, Date.now() + 60000)).toISOString() };
}

/** All profile summaries (with top covers + viewer like state), sorted. */
export async function profileSummaries(sort: "likes" | "new" | "items", viewerId?: number | null): Promise<ProfileDTO[]> {
  const liked = new Set<number>();
  if (viewerId) {
    const rows = await db.like.findMany({ where: { giverId: viewerId }, select: { receiverId: true } });
    for (const r of rows) liked.add(r.receiverId);
  }
  const users = await db.user.findMany({
    include: {
      _count: { select: { items: true } },
      items: {
        orderBy: [{ rating: { sort: "desc", nulls: "last" } }, { addedAt: "desc" }],
        take: 4,
        select: { mangaId: true, title: true, cover: true, rating: true },
      },
    },
  });
  const profiles: ProfileDTO[] = users.map(u => ({
    username: u.username,
    tagline: u.tagline,
    accent: u.accent,
    isAdmin: u.isAdmin,
    role: getRole(u),
    likes: u.likes,
    itemCount: u._count.items,
    joinedAt: u.createdAt.toISOString(),
    top: u.items.map(i => ({ id: i.mangaId, title: i.title, cover: i.cover, rating: i.rating })),
    liked: liked.has(u.id),
  }));
  profiles.sort((a, b) =>
    sort === "new" ? b.joinedAt.localeCompare(a.joinedAt)
    : sort === "items" ? b.itemCount - a.itemCount || b.likes - a.likes
    : b.likes - a.likes || b.itemCount - a.itemCount || a.username.localeCompare(b.username)
  );
  return profiles;
}
