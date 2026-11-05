import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { handle } from "@/lib/api";
import { routeParam, missingParamResponse } from "@/lib/route-params";

// POST /api/directory/<username>/like — a self-contained mirror of POST
// /api/profiles/<username>/like, for the same reason as every other file in
// this tree: no broken or stale deployed module under src/app/api/profiles/**
// can shadow or poison a path the release zip always overwrites (see the long
// comment in ../route.ts). The client (postLike in src/components/app/api.ts)
// tries the primary first and falls back here automatically.
//
// The username is read through routeParam() — the never-throwing helper from
// the Nov 2026 params incident — so a host runtime that fails to supply the
// context params gets a labeled 400 (batrBroken) the client understands,
// never a destructure crash. (No `force-dynamic` export here either: the
// same export on the sibling [username] route is what made the host's
// router hand its handlers an empty context in that incident.)

// Like / unlike a reader's shelf — the currency of the Rankings board.
export async function POST(req: Request, ctx: unknown) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to like shelves" }, { status: 401 });
    const username = await routeParam(ctx, "username");
    if (!username) return missingParamResponse("profile-like-mirror", "username");
    const target = await db.user.findUnique({ where: { username } });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.id === viewer.id) return NextResponse.json({ error: "You can't like your own shelf" }, { status: 400 });

    const existing = await db.like.findUnique({
      where: { giverId_receiverId: { giverId: viewer.id, receiverId: target.id } },
    });
    if (existing) {
      await db.$transaction([
        db.like.delete({ where: { id: existing.id } }),
        db.user.update({ where: { id: target.id }, data: { likes: { decrement: 1 } } }),
      ]);
      return NextResponse.json({ liked: false, likes: Math.max(0, target.likes - 1) });
    }
    await db.$transaction([
      db.like.create({ data: { giverId: viewer.id, receiverId: target.id } }),
      db.user.update({ where: { id: target.id }, data: { likes: { increment: 1 } } }),
    ]);
    return NextResponse.json({ liked: true, likes: target.likes + 1 });
  }, "profile-like-mirror");
}
