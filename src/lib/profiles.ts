// Shared profile payload helpers used by /api/profiles* and /api/me.
import { db } from "@/lib/db";
import { getRole } from "@/lib/roles";
import { cleanGenres, encodeGenres, isGenre, MAX_GENRES, parseGenres, toVocab, parseVocab } from "@/lib/genres";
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
  genres: string[]; // the title's genres, shared vocabulary ([] = not resolved)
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
  genres: string[]; // self-declared favourites (max 5, fixed vocabulary)
  top: { id: string; title: string; cover: string | null; rating: number | null }[];
  liked: boolean; // has the viewer liked this shelf
};

const itemDTO = (it: {
  mangaId: string; title: string; cover: string | null; year: number | null;
  mstatus: string | null; status: string; rating: number | null; tags: string; addedAt: Date;
}): ItemDTO => ({
  id: it.mangaId, title: it.title, cover: it.cover, year: it.year, mstatus: it.mstatus,
  status: it.status, rating: it.rating, genres: parseVocab(it.tags), addedAt: it.addedAt.toISOString(),
});

export const toItemDTO = itemDTO;

// re-exported for the API routes that own the genre vocabulary contract
export { cleanGenres, encodeGenres, isGenre, MAX_GENRES, parseGenres };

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
  const genres = toVocab(Array.isArray(r.genres) ? (r.genres as unknown[]) as string[] : []);
  const ts = typeof r.addedAt === "number" && r.addedAt > 0 ? r.addedAt : Date.now();
  return { id, title, cover, year, mstatus, status, rating, genres, addedAt: new Date(Math.min(ts, Date.now() + 60000)).toISOString() };
}

/** All directory rows for one page load, two ways.
 *
 * Fancy path: a single query — top-4 covers and per-user counts ordered and
 * counted in SQL (relation `take`, `nulls` ordering). These clauses are
 * implemented per-connector inside Prisma, and the Nov 2026 incident
 * proved they can work on SQLite (the preview) while throwing on a hosted
 * Postgres — leaving BOTH directory endpoints 500 with no mirror to catch
 * them. Plain path: the two most vanilla queries Prisma can run, with the
 * top-4 selection and counting done in JavaScript, where every connector
 * agrees on the semantics. The plain path is deliberately boring — it must
 * never fail for connector reasons. Fine at community scale (it walks every
 * shelf); the fancy path scales, the plain path saves the day. */
async function directoryRowsFancy() {
  return db.user.findMany({
    include: {
      _count: { select: { items: true } },
      items: {
        orderBy: [{ rating: { sort: "desc", nulls: "last" } }, { addedAt: "desc" }],
        take: 4,
        select: { mangaId: true, title: true, cover: true, rating: true },
      },
    },
  });
}

type DirRow = Awaited<ReturnType<typeof directoryRowsFancy>>;

async function directoryRowsPlain(): Promise<DirRow> {
  const [rows, items] = await Promise.all([db.user.findMany(), db.item.findMany()]);
  const byUser = new Map<number, typeof items>();
  for (const it of items) {
    const list = byUser.get(it.userId);
    if (list) list.push(it);
    else byUser.set(it.userId, [it]);
  }
  return rows.map(u => {
    const mine = byUser.get(u.id) ?? [];
    // top-4 by rating (unrated last), ties newest-first — exactly what the
    // SQL `nulls: "last"` clause orders, computed where it can't differ.
    const top = [...mine]
      .sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || b.addedAt.getTime() - a.addedAt.getTime())
      .slice(0, 4);
    return {
      ...u,
      _count: { items: mine.length },
      items: top.map(i => ({ mangaId: i.mangaId, title: i.title, cover: i.cover, rating: i.rating })),
    };
  });
}

/** All profile summaries (with top covers + viewer like state), sorted.
 *
 *  `genre` filters the community by taste: a genre from the shared vocabulary
 *  (readers who picked it), or the special value "mine" (readers sharing at
 *  least one of the viewer's own favourites — the viewer themselves excluded,
 *  you already know your own taste). The response always reports GLOBAL
 *  per-genre counts (independent of the filter) so the Discover chips show
 *  real numbers, plus `mineCount` when the viewer has favourites picked. */
export async function profileSummaries(
  sort: "likes" | "new" | "items",
  viewerId?: number | null,
  genre?: string | null,
): Promise<{ profiles: ProfileDTO[]; genreCounts: Record<string, number>; mineCount: number | null }> {
  const liked = new Set<number>();
  if (viewerId) {
    const rows = await db.like.findMany({ where: { giverId: viewerId }, select: { receiverId: true } });
    for (const r of rows) liked.add(r.receiverId);
  }

  let users: DirRow;
  try {
    users = await directoryRowsFancy();
  } catch (err) {
    // The real cause goes to the function logs — the community must not.
    console.error("[profiles] single-query directory fetch failed — plain-query fallback:", err);
    users = await directoryRowsPlain();
  }

  // parse each reader's favourites once; keep global counts + viewer's set
  const genresById = new Map<number, string[]>();
  const genreCounts: Record<string, number> = {};
  for (const u of users) {
    const gs = parseGenres(u.genres);
    genresById.set(u.id, gs);
    for (const g of gs) genreCounts[g] = (genreCounts[g] ?? 0) + 1;
  }
  let mineGenres: Set<string> | null = null;
  if (viewerId && (genresById.get(viewerId)?.length ?? 0) > 0) {
    mineGenres = new Set(genresById.get(viewerId)!);
  }
  // "mine" with no favourites picked (or signed out) degrades to no filter —
  // a stale chip must never blank the directory for anyone
  const filterBy = genre === "mine" && !mineGenres ? null : genre;

  const profiles: ProfileDTO[] = users
    .filter(u => {
      if (!filterBy) return true;
      const gs = genresById.get(u.id) ?? [];
      if (filterBy === "mine") {
        if (u.id === viewerId) return false; // you already know your own taste
        return gs.some(g => mineGenres!.has(g));
      }
      return gs.includes(filterBy);
    })
    .map(u => ({
      username: u.username,
      tagline: u.tagline,
      accent: u.accent,
      isAdmin: u.isAdmin,
      role: getRole(u),
      likes: u.likes,
      itemCount: u._count.items,
      joinedAt: u.createdAt.toISOString(),
      genres: genresById.get(u.id) ?? [],
      top: u.items.map(i => ({ id: i.mangaId, title: i.title, cover: i.cover, rating: i.rating })),
      liked: liked.has(u.id),
    }));

  // taste-mates of the viewer — counted across the whole community so the
  // "match my taste" chip keeps its number under every filter
  const mineCount = mineGenres
    ? users.reduce((n, u) => {
        if (u.id === viewerId) return n;
        const gs = genresById.get(u.id) ?? [];
        return gs.some(g => mineGenres!.has(g)) ? n + 1 : n;
      }, 0)
    : null;

  profiles.sort((a, b) =>
    sort === "new" ? b.joinedAt.localeCompare(a.joinedAt)
    : sort === "items" ? b.itemCount - a.itemCount || b.likes - a.likes
    : b.likes - a.likes || b.itemCount - a.itemCount || a.username.localeCompare(b.username)
  );
  return { profiles, genreCounts, mineCount };
}
