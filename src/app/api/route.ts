import { NextResponse } from "next/server";
import { searchAll } from "@/lib/sources";
import { handle } from "@/lib/api";

// Search is open to everyone (owner adding shelf picks, readers building their
// own libraries, guests exploring) — results are memory-cached server-side so
// hammering this endpoint doesn't hammer the upstream sources.
export async function GET(req: Request) {
  return handle(async () => {
    const q = (new URL(req.url).searchParams.get("q") || "").trim();
    if (q.length < 2) return NextResponse.json({ results: [] });
    const { results, online } = await searchAll(q);
    // All three sources unreachable at once (very rare) — tell the client
    // instead of pretending the title doesn't exist.
    if (!online.length)
      return NextResponse.json({ error: "MangaDex, AniList and Kitsu are all unreachable right now — try again in a moment" }, { status: 502 });
    return NextResponse.json({ results });
  }, "search");
}
