import { NextResponse } from "next/server";
import { batchGenres, ID_RE } from "@/lib/sources";
import { handle } from "@/lib/api";

// Batched genre resolver for the My-shelf genre filter. The client sends the
// ids of library items whose genres it doesn't know yet (batches of ≤40, a
// handful of batches per visit); each id resolves to its genre list mapped
// onto the shared community vocabulary (empty array = looked up, no
// vocabulary genres). Ids the upstream sources couldn't answer for are
// simply omitted so the client retries them on a later visit.
//
// Public by design: the same genre data already reaches any signed-out
// visitor through /api/manga/[id] — no session needed, nothing personal
// flows either way, and the batch shape (one upstream request per source
// per batch, see src/lib/sources.ts batchGenres) keeps the public APIs'
// burst limits happy.

// POST-only routes are never prerendered, but pin it explicitly anyway —
// the /api/profiles 405 incident taught us not to leave route
// prerendering/caching behaviour to chance.
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await req.json().catch(() => null) as { ids?: unknown } | null;
    const ids = [...new Set(
      (Array.isArray(body?.ids) ? body!.ids : [])
        .map(v => (typeof v === "string" ? v.trim() : ""))
        .filter(v => ID_RE.test(v)),
    )].slice(0, 100); // hard cap per request
    if (!ids.length) return NextResponse.json({ genres: {} });
    const genres = await batchGenres(ids);
    return NextResponse.json({ genres });
  }, "genres");
}
