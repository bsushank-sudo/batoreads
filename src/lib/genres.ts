// Favourite genres — the shared taste vocabulary of the community.
//
// Users self-declare up to MAX_GENRES favourites on their profile (same
// privacy model as tagline/accent: self-chosen, plain text, nothing inferred,
// nothing tracked). Discover turns those picks into a people filter: pick a
// genre (or "match my taste") and see the readers who wear the same badges.
//
// This module is PURE (no db import) so it can be imported from server routes
// AND client components alike. The list is fixed on purpose: a controlled
// vocabulary keeps the filter chips meaningful and the DB column tiny
// (a JSON-encoded string array — Prisma/sqlite has no list scalars).

/** The community genre vocabulary (display labels double as values). */
export const GENRES = [
  "Action", "Adventure", "Comedy", "Drama", "Fantasy", "Horror", "Isekai",
  "Josei", "Mecha", "Mystery", "Psychological", "Romance", "School Life",
  "Sci-Fi", "Seinen", "Shojo", "Shounen", "Slice of Life", "Sports",
  "Supernatural", "Thriller",
] as const;

export type Genre = (typeof GENRES)[number];

export const MAX_GENRES = 5;

const GENRE_SET: ReadonlySet<string> = new Set(GENRES);

/** Decode the User.genres column into a validated array. Never throws. */
export function parseGenres(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((g): g is string => typeof g === "string" && GENRE_SET.has(g)).slice(0, MAX_GENRES);
  } catch {
    return [];
  }
}

/** Validate one genre name against the vocabulary. */
export const isGenre = (g: string): g is Genre => GENRE_SET.has(g);

/** Normalise arbitrary input (e.g. a PATCH body field) into a clean, unique,
 *  vocabulary-checked genre array capped at MAX_GENRES — order preserved. */
export function cleanGenres(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const out: string[] = [];
  for (const g of input) {
    if (typeof g !== "string") continue;
    const genre = g.trim();
    if (GENRE_SET.has(genre) && !out.includes(genre)) {
      out.push(genre);
      if (out.length >= MAX_GENRES) break;
    }
  }
  return out;
}

/** Encode a genre array for storage in the User.genres column. */
export const encodeGenres = (list: string[]) => JSON.stringify(cleanGenres(list));

// ------------------------------------------------------------------ titles
// A manga title's genres (as opposed to a reader's favourites) also live on
// the shared vocabulary so every filter in the app speaks the same language:
// profile badges, the Discover people filter and the My-shelf genre filter
// all use these names. Sources return free-form tags (MangaDex alone has
// "Long Strip", "Web Comic", "Official Colored"…), so they're mapped onto
// the vocabulary — titles whose tags don't intersect it simply have no
// filterable genres, which the UI treats as "any genre".

/** Spelling variants the sources use for vocabulary names (checked before the
 *  exact match fails, mapped onto the canonical label). */
const TAG_ALIASES: Record<string, Genre> = {
  Shoujo: "Shojo", // MangaDex romanisation
};

/** Cap for a single title's genre list — keeps the Item.tags column tiny. */
export const MAX_ITEM_TAGS = 8;

/** Map free-form source tags (MangaDex tags / AniList genres) onto the
 *  community vocabulary: unique, order-preserving, capped. Pure — used on
 *  both sides of the wire. */
export function toVocab(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const t of tags) {
    if (typeof t !== "string") continue;
    const name = t.trim();
    const canonical: string | undefined = GENRE_SET.has(name) ? name : TAG_ALIASES[name];
    if (canonical && !out.includes(canonical)) {
      out.push(canonical);
      if (out.length >= MAX_ITEM_TAGS) break;
    }
  }
  return out;
}

/** Encode a title's genre array for the Item.tags column. */
export const encodeVocab = (list: readonly string[]) => JSON.stringify(toVocab(list));

/** Decode the Item.tags column into a validated array. Never throws. */
export function parseVocab(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return toVocab(parsed);
  } catch {
    return [];
  }
}
