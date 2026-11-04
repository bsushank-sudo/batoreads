import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { parseGenres, toItemDTO } from "@/lib/profiles";
import { handle } from "@/lib/api";

// One reader's public profile + full library.
export async function GET(req: Request, { params }: { params: Promise<{ username: string }> }) {
  return handle(async () => {
    const { username } = await params;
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
  }, "profile");
}

// Owner moderation: remove a profile (e.g. demo/abuse accounts).
export async function DELETE(req: Request, { params }: { params: Promise<{ username: string }> }) {
  return handle(async () => {
    const viewer = await getSessionUser(req);
    if (!viewer?.isAdmin) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const { username } = await params;
    const target = await db.user.findUnique({ where: { username }, include: { gives: { select: { receiverId: true } } } });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.isAdmin) return NextResponse.json({ error: "The owner account can't be removed here — use Delete account instead" }, { status: 400 });
    await db.$transaction([
      ...target.gives.map(g => db.user.update({ where: { id: g.receiverId }, data: { likes: { decrement: 1 } } })),
      db.user.delete({ where: { id: target.id } }),
    ]);
    return NextResponse.json({ ok: true });
  }, "profile");
}
