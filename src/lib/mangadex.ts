// Thin MangaDex cloud layer: the site stores only UUIDs; everything else
// (covers, titles, synopsis, tags, stats) is fetched live and memory-cached.

const API = "https://api.mangadex.org";
const CDN = "https://uploads.mangadex.org/covers";

export type MdTitle = Record<string, string | undefined>;

export type MdEntry = {
  id: string;
  attributes: {
    title: MdTitle;
    altTitles: MdTitle[];
    description: Record<string, string>;
    year: number | null;
    status: string | null;
    tags: { attributes: { name: MdTitle } }[];
  };
  relationships: { type: string; attributes?: { fileName?: string; name?: string } }[];
};

const g = globalThis as unknown as { __mdCache?: Map<string, { expires: number; value: unknown }> };
const cache = (g.__mdCache ??= new Map());

export async function md<T>(path: string, ttl = 3600): Promise<T> {
  const hit = cache.get(path);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const res = await fetch(API + path, {
    headers: { "User-Agent": "BatoReads/1.0" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`MangaDex responded ${res.status}`);
  const value: unknown = await res.json();
  cache.set(path, { expires: Date.now() + ttl * 1000, value });
  return value as T;
}

export const pickTitle = (t: MdTitle): string =>
  t.en || t["ja-ro"] || Object.values(t).find(Boolean) || "Untitled";

export const coverUrl = (mangaId: string, fileName?: string): string | null => {
  if (!fileName) return null;
  // Routed through /api/cover so browsers that can't hit the MangaDex CDN
  // directly (and picky preview proxies) still see covers. Not stored anywhere.
  const raw = `${CDN}/${mangaId}/${fileName}.512.jpg`;
  return `/api/cover?url=${encodeURIComponent(raw)}`;
};

export const rel = (m: MdEntry, type: string) => m.relationships.find(r => r.type === type);

export const cleanDesc = (html?: string): string =>
  (html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim();

export const CONTENT_RATINGS = ["safe", "suggestive", "erotica"].map(r => `contentRating[]=${r}`).join("&");

export function toCard(m: MdEntry) {
  return {
    id: m.id,
    title: pickTitle(m.attributes.title),
    cover: coverUrl(m.id, rel(m, "cover_art")?.attributes?.fileName),
    year: m.attributes.year ?? null,
    status: m.attributes.status ?? null,
  };
}
