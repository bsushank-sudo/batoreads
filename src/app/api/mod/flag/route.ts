import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { handle } from "@/lib/api";

// /api/mod/flag — moderator-only. Submitting a flag stores only: target id,
// reporter id, a short reason, a timestamp. Rate limits keep it spam-proof:
// one OPEN flag per moderator per profile, and a daily cap per moderator.
// Moderators can list their own flags; they cannot resolve, delete or see
// anyone else's.

const DAILY_CAP = 10;

export async function GET(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "moderator") return NextResponse.json({ error: "Moderators only" }, { status: 403 });
    const flags = await db.flag.findMany({
      where: { reporterId: me.id },
      include: { target: { select: { username: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return NextResponse.json({
      flags: flags.map(f => ({
        id: f.id,
        target: f.target.username,
        reason: f.reason,
        status: f.status,
        createdAt: f.createdAt.toISOString(),
      })),
    });
  }, "mod-flag");
}

export async function POST(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "moderator") return NextResponse.json({ error: "Moderators only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const username = String(body.username ?? "").trim().toLowerCase();
    const reason = String(body.reason ?? "").trim().slice(0, 300);
    if (!reason) return NextResponse.json({ error: "A short reason is required" }, { status: 400 });
    if (reason.length < 3) return NextResponse.json({ error: "The reason is too short" }, { status: 400 });

    const target = await db.user.findUnique({ where: { username } });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.id === me.id) return NextResponse.json({ error: "You can't flag your own profile" }, { status: 400 });
    // the owner and other moderators are outside the moderation system
    if (target.isAdmin) return NextResponse.json({ error: "The owner's profile can't be flagged" }, { status: 400 });
    if (target.role === "moderator")
      return NextResponse.json({ error: "Moderators can't flag other moderators" }, { status: 400 });

    const [open, todayCount] = await Promise.all([
      db.flag.findFirst({ where: { reporterId: me.id, targetId: target.id, status: "open" } }),
      db.flag.count({
        where: { reporterId: me.id, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      }),
    ]);
    if (open) return NextResponse.json({ error: `You already have an open flag for @${target.username} — wait for the owner to review it` }, { status: 409 });
    if (todayCount >= DAILY_CAP) return NextResponse.json({ error: "Daily flag limit reached — try again tomorrow" }, { status: 429 });

    await db.$transaction([
      db.flag.create({ data: { targetId: target.id, reporterId: me.id, reason } }),
      db.modAction.create({ data: { actorId: me.id, action: "flag", targetUsername: target.username, detail: reason.slice(0, 200) } }),
    ]);
    return NextResponse.json({ ok: true });
  }, "mod-flag");
}
