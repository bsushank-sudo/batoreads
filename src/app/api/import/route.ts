// MAL-import fast path. MyAnimeList exports carry the MAL id of every title,
// and AniList maps MAL ids 1:1 (`Page.media(idMal_in: …)`), so a whole batch
// resolves with EXACT matches — no title-guessing — in one upstream request
// per 25 titles. This is what makes a 470-title import survive the public
// APIs' rate limits: 471 single-title searches blow past MangaDex's burst
// limit and AniList's ~90 req/min cap after the first hundred or so (that's
// why big imports used to stall at ~260 matched); ~19 batched lookups don't.
//
// `idMal_in` (not aliased root `Media(idMal:)` queries) matters: an unknown
// id inside a root-level alias query makes AniList 404 and null the WHOLE
// batch, while idMal_in simply omits the misses — they fall back to
// by-title search on the client.
import { NextResponse } from "next/server";
import { handle } from "@/lib/api";
import { normStatus, proxied } from "@/lib/sources";

const AL = "https://graphql.anilist.co";
// idMal comes along so results map back to their export rows
const QUERY = `query ($ids: [Int]) { Page(perPage: 25) { media(idMal_in: $ids, type: MANGA) {
  id idMal title { romaji english } coverImage { extraLarge } startDate { year } status } } }`;

type AlMedia = {
  id: number;
  idMal: number | null;
  title: { romaji: string | null; english: string | null };
  coverImage: { extraLarge: string | null } | null;
  startDate: { year: number | null } | null;
  status: string | null;
};

export async function POST(req: Request) {
  return handle(async () => {
    const body = await req.json().catch(() => null) as { ids?: unknown } | null;
    const ids = [...new Set(
      (Array.isArray(body?.ids) ? body!.ids : [])
        .map(v => Number(v))
        .filter(n => Number.isInteger(n) && n > 0 && n < 1_000_000_000),
    )].slice(0, 25); // hard cap per request — one GraphQL query, one rate-limit unit
    if (!ids.length) return NextResponse.json({ cards: [] });

    let media: AlMedia[] = [];
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(AL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ query: QUERY, variables: { ids } }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.errors?.length) throw new Error("anilist graphql error");
        media = (json.data?.Page?.media ?? []) as AlMedia[];
        break;
      }
      if (attempt < 2 && (res.status === 429 || res.status >= 500)) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 6) * 1000 : 700 * 2 ** attempt;
        await new Promise(r => setTimeout(r, wait));
        continue;
      }
      throw new Error(`anilist ${res.status}`);
    }

    const cards = media.flatMap(m => m.idMal == null ? [] : [{
      malId: m.idMal,
      id: `anilist:${m.id}`,
      source: "AniList",
      title: m.title?.english || m.title?.romaji || `AniList #${m.id}`,
      cover: proxied(m.coverImage?.extraLarge),
      year: m.startDate?.year ?? null,
      status: normStatus(m.status),
    }]);
    return NextResponse.json({ cards });
  }, "import");
}
