import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { handle } from "@/lib/api";
import { routeParam, missingParamResponse } from "@/lib/route-params";

// Like / unlike a reader's shelf — the currency of the Rankings board.
//
// The username is read through routeParam() — the never-throwing helper from
// the Nov 2026 params incident (see src/lib/route-params.ts): a broken
// handler context on any host becomes a labeled 400 (batrBroken) the client
// failover understands, never a destructure crash.
export async function POST(req: Request, ctx: unknown) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to like shelves" }, { status: 401 });
    const username = await routeParam(ctx, "username");
    if (!username) return missingParamResponse("profile-like", "username");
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
  }, "profile-like");
}
