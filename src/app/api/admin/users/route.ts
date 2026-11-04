import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { parseGenres } from "@/lib/genres";
import { handle } from "@/lib/api";

// /api/admin/users — owner-only user management: search, role changes,
// account deletion. Every action re-verifies the session + DB role here, on
// the server; moderators and normal users get 403.

// ModAction rows join the same $transaction as the change they describe.
const logTx = (actorId: number, action: string, targetUsername: string, detail?: string): Prisma.PrismaPromise<unknown> =>
  db.modAction.create({ data: { actorId, action, targetUsername, detail: detail?.slice(0, 200) } });

export async function GET(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const q = (new URL(req.url).searchParams.get("q") ?? "").trim().toLowerCase();
    const users = await db.user.findMany({
      where: q ? { username: { contains: q } } : undefined, // usernames are lowercase-only, so contains is exact-case
      include: { _count: { select: { items: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json({
      users: users.map(u => ({
        username: u.username,
        role: getRole(u),
        isAdmin: u.isAdmin,
        likes: u.likes,
        itemCount: u._count.items,
        joinedAt: u.createdAt.toISOString(),
        genres: parseGenres(u.genres),
      })),
    });
  }, "admin-users");
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const username = String(body.username ?? "").trim().toLowerCase();
    const role = body.role;
    if (role !== "user" && role !== "moderator")
      return NextResponse.json({ error: "role must be \"user\" or \"moderator\"" }, { status: 400 });
    const target = await db.user.findUnique({ where: { username } });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.isAdmin || target.id === me.id)
      return NextResponse.json({ error: "The owner's own role can't be changed" }, { status: 400 });
    await db.$transaction([
      db.user.update({ where: { id: target.id }, data: { role } }),
      logTx(me.id, "set_role", target.username, `role → ${role}`),
    ]);
    return NextResponse.json({ ok: true });
  }, "admin-users");
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const username = String(body.username ?? "").trim().toLowerCase();
    const target = await db.user.findUnique({
      where: { username },
      include: { gives: { select: { receiverId: true } } },
    });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.isAdmin || target.id === me.id)
      return NextResponse.json({ error: "The owner account can't be deleted here" }, { status: 400 });
    // cascade removes items, likes given/received, flags about/by them,
    // removed-item records and notices; like counters of receivers are fixed
    // transactionally; the username is free again the moment the row is gone.
    // Their session token dies with the account (it resolves to no user).
    await db.$transaction([
      ...target.gives.map(g => db.user.update({ where: { id: g.receiverId }, data: { likes: { decrement: 1 } } })),
      db.user.delete({ where: { id: target.id } }),
      logTx(me.id, "delete_account", target.username),
    ]);
    return NextResponse.json({ ok: true });
  }, "admin-users");
}
