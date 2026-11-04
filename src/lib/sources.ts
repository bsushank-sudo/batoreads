// Multi-source manga metadata layer. The site stores only IDs plus a tiny
// title/cover snapshot; everything else streams live — memory-cached — from
// MangaDex, AniList and Kitsu. If one source goes down, the others answer.

import { toVocab } from "@/lib/genres";

export type Source = "MangaDex" | "AniList" | "Kitsu";

export type Card = {
  id: string; // plain UUID = MangaDex; "anilist:123" / "kitsu:456" otherwise
  source: Source;
  title: string;
  cover: string | null; // always routed through /api/cover
  year: number | null;
  status: string | null; // ongoing | completed | cancelled | hiatus | upcoming | abandoned
};

export type Detail = Card & {
  alts: string[];
  description: string;
  tags: string[];
  author: string | null;
  rating: number | null; // 0–10
  follows: number | null;
  readUrl: string;
};

// ---------------------------------------------------------------- shared

type CacheEntry = { expires: number; value: unknown };
const g = globalThis as unknown as { __srcCache?: Map<string, CacheEntry> };
const cache = (g.__srcCache ??= new Map());

async function cached<T>(key: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const value = await fn();
  cache.set(key, { expires: Date.now() + ttl * 1000, value });
  return value;
}

async function getJson<T>(url: string, ttl: number, ms = 9000): Promise<T> {
  return cached<T>(`get:${url}`, ttl, async () => {
    // Upstream throttling (429) and hiccups (5xx) get up to two retries with
    // growing delays, honoring Retry-After when sent. Imports fire hundreds
    // of lookups in a row and the public APIs throttle bursts — the old
    // single 600ms retry couldn't ride out a sustained 429. Only success is
    // ever cached.
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, {
        // Accept list covers JSON:API servers like Kitsu, which reject plain
        // application/json with 406.
        headers: { Accept: "application/json, application/vnd.api+json;q=0.9, */*;q=0.8", "User-Agent": "BatoReads/1.0" },
        signal: AbortSignal.timeout(ms),
      });
      if (res.ok) return (await res.json()) as T;
      if (attempt < 2 && (res.status === 429 || res.status >= 500)) {
        await new Promise(r => setTimeout(r, backoffMs(res, attempt)));
        continue;
      }
      throw new Error(`upstream ${res.status}`);
    }
  });
}

/** Retry delay for a throttled/failed upstream response: the API's own
 *  Retry-After hint when present (capped), else exponential 700ms → 1.4s. */
function backoffMs(res: Response, attempt: number): number {
  const ra = Number(res.headers.get("retry-after"));
  if (Number.isFinite(ra) && ra > 0) return Math.min(ra, 6) * 1000;
  return 700 * 2 ** attempt;
}

export const proxied = (url: string | null | undefined): string | null =>
  url ? `/api/cover?url=${encodeURIComponent(url)}` : null;

export const cleanDesc = (html?: string | null): string =>
  (html || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ")
    .trim();

const STATUS: Record<string, string> = {
  ongoing: "ongoing", completed: "completed", cancelled: "cancelled", hiatus: "hiatus",
  abandoned: "abandoned", current: "ongoing", releasing: "ongoing", finished: "completed",
  not_yet_released: "upcoming", upcoming: "upcoming", unreleased: "upcoming", tba: "upcoming",
};
const normStatusRaw = (s?: string | null) => (s ? STATUS[s.toLowerCase()] ?? null : null);
export const normStatus = normStatusRaw;

const yearOf = (d?: { year: number | null } | null): number | null => d?.year ?? null;

// ---------------------------------------------------------------- MangaDex

const MD = "https://api.mangadex.org";
const MD_CDN = "https://uploads.mangadex.org/covers";
const MD_RATINGS = ["safe", "suggestive", "erotica"].map(r => `contentRating[]=${r}`).join("&");

type MdTitle = Record<string, string | undefined>;
type MdEntry = {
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

const pick = (t: MdTitle): string => t.en || t["ja-ro"] || Object.values(t).find(Boolean) || "Untitled";
const mdRel = (m: MdEntry, type: string) => m.relationships.find(r => r.type === type);

function mdCard(m: MdEntry): Card {
  return {
    id: m.id,
    source: "MangaDex",
    title: pick(m.attributes.title),
    cover: proxied(`${MD_CDN}/${m.id}/${mdRel(m, "cover_art")?.attributes?.fileName}.512.jpg`),
    year: m.attributes.year ?? null,
    status: normStatus(m.attributes.status),
  };
}

async function mdSearch(q: string): Promise<Card[]> {
  const path = `/manga?limit=10&title=${encodeURIComponent(q)}&includes[]=cover_art&order[followedCount]=desc&${MD_RATINGS}`;
  const res = await getJson<{ data: MdEntry[] }>(MD + path, 300);
  return res.data.map(mdCard);
}

async function mdDetail(id: string): Promise<Detail> {
  const [detail, stats] = await Promise.all([
    getJson<{ data: MdEntry }>(`${MD}/manga/${id}?includes[]=cover_art&includes[]=author&includes[]=artist`, 3600),
    getJson<{ statistics: Record<string, { rating: { bayesian: number }; follows: number }> }>(`${MD}/statistics/manga/${id}`, 3600).catch(() => null),
  ]);
  const m = detail.data;
  const s = stats?.statistics[id];
  return {
    ...mdCard(m),
    alts: [...new Set(m.attributes.altTitles.flatMap(t => [t.en, t["ja-ro"]]).filter((x): x is string => !!x))].slice(0, 6),
    description: cleanDesc(m.attributes.description.en),
    tags: m.attributes.tags.map(t => pick(t.attributes.name)),
    author: mdRel(m, "author")?.attributes?.name || mdRel(m, "artist")?.attributes?.name || null,
    rating: s?.rating?.bayesian ? Math.round(s.rating.bayesian * 10) / 10 : null,
    follows: s?.follows ?? null,
    readUrl: `https://mangadex.org/title/${id}`,
  };
}

// ---------------------------------------------------------------- AniList

const AL = "https://graphql.anilist.co";

async function alGql<T>(query: string, variables: Record<string, unknown>, ttl: number): Promise<T> {
  const body = JSON.stringify({ query, variables });
  return cached<T>(`al:${body}`, ttl, async () => {
    // Same throttle-aware retry as getJson: AniList caps at ~90 requests/min
    // and 429s hard once over — a single attempt turned every throttled
    // search into a guaranteed miss during large imports.
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(AL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body,
        signal: AbortSignal.timeout(9000),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.errors?.length) throw new Error("anilist graphql error");
        return json.data as T;
      }
      if (attempt < 2 && (res.status === 429 || res.status >= 500)) {
        await new Promise(r => setTimeout(r, backoffMs(res, attempt)));
        continue;
      }
      throw new Error(`anilist ${res.status}`);
    }
  });
}

type AlMedia = {
  id: number;
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms: string[];
  description: string | null;
  status: string | null;
  startDate: { year: number | null } | null;
  genres: string[];
  averageScore: number | null;
  favourites: number | null;
  coverImage: { extraLarge: string | null } | null;
  siteUrl: string;
  staff?: { edges: { role: string; node: { name: { full: string } } }[] } | null;
};

const alTitle = (m: AlMedia) => m.title.english || m.title.romaji || `AniList #${m.id}`;
const alYear = (m: AlMedia) => yearOf(m.startDate);

const AL_SEARCH = `query ($q: String) { Page(perPage: 10) { media(search: $q, type: MANGA, sort: SEARCH_MATCH) {
  id title { romaji english } coverImage { extraLarge } startDate { year } status siteUrl } } }`;
const AL_DETAIL = `query ($id: Int) { Media(id: $id, type: MANGA) {
  id title { romaji english native } synonyms description status startDate { year } genres
  averageScore favourites coverImage { extraLarge } siteUrl
  staff(perPage: 3) { edges { role node { name { full } } } } } }`;

async function alSearch(q: string): Promise<Card[]> {
  const data = await alGql<{ Page: { media: AlMedia[] } }>(AL_SEARCH, { q }, 300);
  return data.Page.media.map(m => ({
    id: `anilist:${m.id}`,
    source: "AniList" as const,
    title: alTitle(m),
    cover: proxied(m.coverImage?.extraLarge),
    year: alYear(m),
    status: normStatus(m.status),
  }));
}

async function alDetail(id: string): Promise<Detail> {
  const m = (await alGql<{ Media: AlMedia }>(AL_DETAIL, { id: +id }, 3600)).Media;
  const main = alTitle(m);
  return {
    id: `anilist:${m.id}`,
    source: "AniList",
    title: main,
    cover: proxied(m.coverImage?.extraLarge),
    year: alYear(m),
    status: normStatus(m.status),
    alts: [m.title.romaji, m.title.native, ...m.synonyms].filter((t): t is string => !!t && t !== main).slice(0, 6),
    description: cleanDesc(m.description),
    tags: m.genres,
    author: m.staff?.edges?.[0]?.node?.name?.full || null,
    rating: m.averageScore != null ? Math.round(m.averageScore) / 10 : null,
    follows: m.favourites ?? null,
    readUrl: m.siteUrl || `https://anilist.co/manga/${m.id}`,
  };
}

// ---------------------------------------------------------------- Kitsu

const KT = "https://kitsu.io/api/edge";

type KtManga = {
  id: string;
  attributes: {
    canonicalTitle: string;
    titles: Record<string, string | null>;
    synopsis: string | null;
    startDate: string | null;
    status: string | null;
    averageRating: string | null;
    userCount: number | null;
    slug: string | null;
    posterImage: { large: string | null } | null;
  };
};

const ktTitle = (m: KtManga) => m.attributes.titles.en || m.attributes.canonicalTitle || m.attributes.titles.en_jp || `Kitsu #${m.id}`;
const ktYear = (m: KtManga) => (m.attributes.startDate ? +(m.attributes.startDate.slice(0, 4)) || null : null);

async function ktSearch(q: string): Promise<Card[]> {
  const url = `${KT}/manga?filter[text]=${encodeURIComponent(q)}&page[limit]=5`;
  const res = await getJson<{ data: KtManga[] }>(url, 300);
  return res.data.map(m => ({
    id: `kitsu:${m.id}`,
    source: "Kitsu" as const,
    title: ktTitle(m),
    cover: proxied(m.attributes.posterImage?.large),
    year: ktYear(m),
    status: normStatus(m.attributes.status),
  }));
}

async function ktDetail(id: string): Promise<Detail> {
  const m = (await getJson<{ data: KtManga }>(`${KT}/manga/${id}`, 3600)).data;
  const main = ktTitle(m);
  return {
    id: `kitsu:${m.id}`,
    source: "Kitsu",
    title: main,
    cover: proxied(m.attributes.posterImage?.large),
    year: ktYear(m),
    status: normStatus(m.attributes.status),
    alts: [...new Set([m.attributes.titles.en_jp, m.attributes.titles.ja_jp, m.attributes.canonicalTitle])].filter((t): t is string => !!t && t !== main).slice(0, 6),
    description: cleanDesc(m.attributes.synopsis),
    tags: [],
    author: null,
    rating: m.attributes.averageRating ? Math.round(+m.attributes.averageRating) / 10 : null,
    follows: m.attributes.userCount ?? null,
    readUrl: `https://kitsu.io/manga/${m.attributes.slug || m.id}`,
  };
}

// ---------------------------------------------------------------- public API

export const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const ID_RE = /^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|anilist:\d+|kitsu:\d+)$/i;

/** Query all three sources in parallel; a failing source is simply skipped. */
export async function searchAll(q: string): Promise<{ results: Card[]; online: Source[] }> {
  const settled = await Promise.allSettled([mdSearch(q), alSearch(q), ktSearch(q)]);
  const sources: Source[] = ["MangaDex", "AniList", "Kitsu"];
  const results: Card[] = [];
  const seen = new Set<string>();
  sources.forEach((src, i) => {
    const r = settled[i];
    if (r.status !== "fulfilled") return; // source down / timed out
    for (const c of r.value) {
      const key = c.title.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!key || seen.has(key)) continue;
      seen.add(key);
      results.push(c);
    }
  });
  return { results: results.slice(0, 18), online: sources.filter((_, i) => settled[i].status === "fulfilled") };
}

/** Fetch a detail from whichever source the id belongs to. */
export async function getDetail(id: string): Promise<Detail> {
  if (UUID_RE.test(id)) return mdDetail(id);
  const [prefix, srcId] = id.split(":");
  if (srcId) {
    if (prefix === "anilist") return alDetail(srcId);
    if (prefix === "kitsu") return ktDetail(srcId);
  }
  throw new Error("bad id");
}

// ---------------------------------------------------------------- genres

// Batched genre lookup for the My-shelf filter: given a list of shelf ids,
// resolve each title's genres onto the community vocabulary (src/lib/genres)
// with ONE upstream request per source per batch — MangaDex's /manga?ids[]
// takes up to 100 uuids in a single call, AniList's Page.media(id_in:) takes
// 25–50 per query (chunked here at 50). This follows the import fast-path
// lesson: bulk features must batch, or the public APIs' burst limits throttle
// them silent (see AI-UPDATE-GUIDE §7). Kitsu carries no genre data in this
// app's mapping, so its ids resolve to [] locally — no request at all.
//
// Returns only the ids it could resolve (an id missing from upstream is
// resolved-empty []; a whole failed source leaves its ids OUT so the client
// retries on a later visit). Mapped through toVocab: anything outside the
// shared vocabulary (format tags, content warnings, demographics we don't
// list) is dropped.
export async function batchGenres(ids: readonly string[]): Promise<Record<string, string[]>> {
  const mdIds: string[] = [];
  const alIds: number[] = [];
  const out: Record<string, string[]> = {};
  for (const id of ids) {
    if (UUID_RE.test(id)) mdIds.push(id);
    else if (/^anilist:\d+$/.test(id)) alIds.push(+id.slice(8));
    else if (/^kitsu:\d+$/.test(id)) out[id] = []; // no Kitsu genre data — resolved, none
  }
  const mdBatch = mdIds.length
    ? getJson<{ data: MdEntry[] }>(
        `${MD}/manga?limit=${Math.min(mdIds.length, 100)}&${mdIds.slice(0, 100).map(i => `ids[]=${i}`).join("&")}`,
        3600,
      ).then(res => {
        for (const m of res.data) out[m.id] = toVocab(m.attributes.tags.map(t => pick(t.attributes.name)));
      })
    : Promise.resolve();
  const alBatch = (async () => {
    for (let i = 0; i < alIds.length; i += 50) {
      const chunk = alIds.slice(i, i + 50);
      const data = await alGql<{ Page: { media: { id: number; genres: string[] }[] } }>(
        `query ($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: MANGA) { id genres } } }`,
        { ids: chunk },
        3600,
      );
      for (const m of data.Page.media) out[`anilist:${m.id}`] = toVocab(m.genres);
    }
  })();
  await Promise.allSettled([mdBatch, alBatch]);
  return out;
}
