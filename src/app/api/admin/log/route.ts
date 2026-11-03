import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { handle } from "@/lib/api";

// /api/admin/log — owner-only, paginated moderation audit trail. Short by
// design: who did what to whom, when. `actor` resolves to a username at read
// time (the row itself stores only the id).
export async function GET(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const page = Math.max(0, Math.floor(Number(new URL(req.url).searchParams.get("page") ?? "0") || 0));
    const PAGE = 30;
    const [rows, total] = await Promise.all([
      db.modAction.findMany({
        include: { actor: { select: { username: true } } },
        orderBy: { createdAt: "desc" },
        skip: page * PAGE,
        take: PAGE + 1, // +1 tells the client whether another page exists
      }),
      db.modAction.count(),
    ]);
    const hasMore = rows.length > PAGE;
    return NextResponse.json({
      total,
      hasMore,
      actions: rows.slice(0, PAGE).map(a => ({
        id: a.id,
        actor: a.actor.username,
        action: a.action,
        target: a.targetUsername,
        detail: a.detail,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  }, "admin-log");
}
