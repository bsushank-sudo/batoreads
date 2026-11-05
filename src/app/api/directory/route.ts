import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { profileSummaries } from "@/lib/profiles";
import { isGenre } from "@/lib/genres";
import { handle } from "@/lib/api";

// /api/directory — a self-contained mirror of GET /api/profiles.
//
// Why a duplicate endpoint? The production 405 incident (Nov 2026): the
// deployed build served GET /api/profiles as "405 Method Not Allowed" —
// Next.js auto-answers 405 for a route whose deployed module exports no GET —
// while the very same code built and served 200 everywhere else, profile
// pages under /api/profiles/<username> kept working, and every redeploy of
// the same files failed identically. Conclusion: the module the host
// actually deploys at that one path was broken on the host side, in a way
// invisible from the source repo. This endpoint is the insurance policy: a
// fresh path that no stale or hand-edited src/app/api/profiles/route.ts in
// the host's repo can ever shadow — the release zip always overwrites this
// exact file — serving the identical payload from the identical library
// call.
//
// Deliberately does NOT import anything from ../profiles/route.ts: if the
// deployed module there is broken, the mirror must not inherit it. The
// client (fetchDirectory in src/components/app/api.ts) tries /api/profiles
// first and falls back here automatically, remembering which one answered;
// /api/health probes /api/profiles and reports the truth (checks.directory),
// so the original endpoint can be repaired later without urgency.

// Same contract as /api/profiles: per-viewer like state means this must run
// on every request — never a build-time prerender (the 405 incident taught
// us not to leave route caching behaviour to chance).
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    const params = new URL(req.url).searchParams;
    const sortParam = params.get("sort");
    const sort = sortParam === "new" || sortParam === "items" ? sortParam : "likes";
    // Taste filter: a genre from the shared vocabulary, or the special
    // "mine" (readers sharing at least one of the viewer's own favourites).
    // Unknown values are ignored rather than 400'd — a stale chip from an
    // old device should never break the directory for anyone.
    const genreParam = params.get("genre");
    const genre = genreParam === "mine" || (genreParam && isGenre(genreParam)) ? genreParam : null;
    const { profiles, genreCounts, mineCount } = await profileSummaries(sort, viewer?.id ?? null, genre);
    return NextResponse.json({ profiles, genreCounts, mineCount });
  }, "directory");
}
