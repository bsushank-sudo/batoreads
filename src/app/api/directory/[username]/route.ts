import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { parseGenres, toItemDTO } from "@/lib/profiles";
import { handle } from "@/lib/api";
import { routeParam, missingParamResponse } from "@/lib/route-params";

// /api/directory/<username> — a self-contained mirror of GET/DELETE
// /api/profiles/<username>.
//
// Why a duplicate? The same insurance policy as ../route.ts (see the long
// comment there), extended to the profile pages: a later deployment incident
// left the deployed route modules under /api/profiles broken, so every
// "open a profile" ended on the Try again screen even though the source code
// was correct and Discover (already failover-protected) kept working. This
// path is fresh namespace the release zip always overwrites, and — like the
// directory mirror — deliberately imports NOTHING from src/app/api/profiles/**,
// so no broken or stale deployed module there can shadow or poison it.
// The client (fetchProfile / deleteProfile in src/components/app/api.ts) tries
// /api/profiles/<username> first and falls back here automatically, remembering
// which side answered; /api/health probes BOTH sides and reports the truth.
//
// Nov 2026 incident note — why there is NO `export const dynamic =
// "force-dynamic"` here (even though an earlier incident taught the opposite
// lesson): with that export present, the host's production router invoked
// these handlers with a context that carried NO `params`, so `await params`
// threw "Cannot destructure property 'username' of '(intermediate value)'
// as it is undefined" — and the FALLBACK route itself, the one endpoint
// that must never fail, 500'd on every profile open. The identical primary
// (same signature, never had the export) worked on the same deployment, and
// local dev passed params either way — which is why the preview looked
// perfect while production broke. This route reads cookies (getSessionUser
// → cookies()), so it executes on every request regardless of that export;
// per-viewer like state is safe without it. The username is also read
// through routeParam(), which cannot throw: a runtime that hands us a
// broken context now gets a labeled 400 (batrBroken) that the client
// understands, never a crash.

// One reader's public profile + full library.
export async function GET(req: Request, ctx: unknown) {
  return handle(async () => {
    const username = await routeParam(ctx, "username");
    if (!username) return missingParamResponse("profile-mirror", "username");
    const user = await db.user.findUnique({
      where: { username },
      include: { items: { orderBy: { addedAt: "desc" } } },
    });
    if (!user) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });

    let liked = false;
    const viewer = await getSessionUser(req);
    if (viewer && viewer.id !== user.id) {
      const row = await db.like.findUnique({
        where: { giverId_receiverId: { giverId: viewer.id, receiverId: user.id } },
      });
      liked = !!row;
    }
    return NextResponse.json({
      profile: {
        username: user.username, tagline: user.tagline, accent: user.accent, isAdmin: user.isAdmin,
        role: getRole(user),
        likes: user.likes, itemCount: user.items.length, joinedAt: user.createdAt.toISOString(),
        genres: parseGenres(user.genres),
        top: [], liked,
      },
      items: user.items.map(toItemDTO),
    });
  }, "profile-mirror");
}

// Owner moderation: remove a profile (e.g. demo/abuse accounts).
export async function DELETE(req: Request, ctx: unknown) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    if (!viewer?.isAdmin) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const username = await routeParam(ctx, "username");
    if (!username) return missingParamResponse("profile-mirror", "username");
    const target = await db.user.findUnique({ where: { username }, include: { gives: { select: { receiverId: true } } } });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.isAdmin) return NextResponse.json({ error: "The owner account can't be removed here — use Delete account instead" }, { status: 400 });
    await db.$transaction([
      ...target.gives.map(g => db.user.update({ where: { id: g.receiverId }, data: { likes: { decrement: 1 } } })),
      db.user.delete({ where: { id: target.id } }),
    ]);
    return NextResponse.json({ ok: true });
  }, "profile-mirror");
}
