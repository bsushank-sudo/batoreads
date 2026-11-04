import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { handle } from "@/lib/api";

// POST /api/directory/<username>/like — a self-contained mirror of POST
// /api/profiles/<username>/like, for the same reason as every other file in
// this tree: no broken or stale deployed module under src/app/api/profiles/**
// can shadow or poison a path the release zip always overwrites (see the long
// comment in ../route.ts). The client (postLike in src/components/app/api.ts)
// tries the primary first and falls back here automatically.

// Like / unlike a reader's shelf — the currency of the Rankings board.
export async function POST(req: Request, { params }: { params: Promise<{ username: string }> }) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to like shelves" }, { status: 401 });
    const { username } = await params;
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
