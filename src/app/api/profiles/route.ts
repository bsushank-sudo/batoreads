import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { profileSummaries } from "@/lib/profiles";
import { handle } from "@/lib/api";

// Public directory of every reader's shelf — powers Discover and Rankings.
// Serves per-viewer like state, so it must execute on every request: mark it
// dynamic explicitly rather than relying on the cookies() call to opt it out
// of any build-time prerendering/caching behaviour.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    const sortParam = new URL(req.url).searchParams.get("sort");
    const sort = sortParam === "new" || sortParam === "items" ? sortParam : "likes";
    const profiles = await profileSummaries(sort, viewer?.id ?? null);
    return NextResponse.json({ profiles });
  }, "profiles");
}
