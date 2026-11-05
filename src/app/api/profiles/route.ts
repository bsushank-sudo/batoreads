import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { profileSummaries } from "@/lib/profiles";
import { isGenre } from "@/lib/genres";
import { handle } from "@/lib/api";

// Public directory of every reader's shelf — powers Discover and Rankings.
// Serves per-viewer like state, so it must execute on every request: mark it
// dynamic explicitly rather than relying on the cookies() call to opt it out
// of any build-time prerendering/caching behaviour.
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
  }, "profiles");
}
