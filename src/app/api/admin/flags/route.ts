import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { handle } from "@/lib/api";

// /api/admin/flags — owner-only flag inbox: everything moderators have
// reported, newest first, with resolve/dismiss. Wrong role = 403.

const logTx = (actorId: number, action: string, targetUsername: string, detail?: string): Prisma.PrismaPromise<unknown> =>
  db.modAction.create({ data: { actorId, action, targetUsername, detail: detail?.slice(0, 200) } });

export async function GET(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const status = new URL(req.url).searchParams.get("status");
    const flags = await db.flag.findMany({
      where: status === "open" || status === "resolved" || status === "dismissed" ? { status } : undefined,
      include: {
        target: { select: { username: true } },
        reporter: { select: { username: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json({
      flags: flags.map(f => ({
        id: f.id,
        target: f.target.username,
        reporter: f.reporter.username,
        reason: f.reason,
        status: f.status,
        createdAt: f.createdAt.toISOString(),
        resolvedAt: f.resolvedAt?.toISOString() ?? null,
      })),
    });
  }, "admin-flags");
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const id = Number(body.id);
    const status = body.status;
    if (!Number.isInteger(id) || (status !== "resolved" && status !== "dismissed"))
      return NextResponse.json({ error: "id + status (resolved|dismissed) required" }, { status: 400 });
    const flag = await db.flag.findUnique({ where: { id }, include: { target: { select: { username: true } } } });
    if (!flag) return NextResponse.json({ error: "No flag with that id" }, { status: 404 });
    if (flag.status !== "open")
      return NextResponse.json({ error: "That flag is already handled" }, { status: 400 });
    await db.$transaction([
      db.flag.update({ where: { id }, data: { status, resolvedAt: new Date() } }),
      logTx(me.id, status === "resolved" ? "resolve_flag" : "dismiss_flag", flag.target.username, `flag #${id}`),
    ]);
    return NextResponse.json({ ok: true });
  }, "admin-flags");
}
