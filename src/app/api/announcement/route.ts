import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { handle } from "@/lib/api";

// The owner's site-wide banner announcement — a singleton row (id 1).
// GET is public (guests included); PUT and DELETE are owner-only and enforced
// here on the server, not just hidden in the UI.

const MAX = 500;

export async function GET() {
  return handle(async () => {
    const row = await db.announcement.findUnique({ where: { id: 1 } });
    return NextResponse.json({
      announcement: row ? { message: row.message, updatedAt: row.updatedAt.toISOString() } : null,
    });
  }, "announcement");
}

export async function PUT(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user?.isAdmin) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) return NextResponse.json({ error: "Write a message first — it can't be empty" }, { status: 400 });
    if (message.length > MAX) return NextResponse.json({ error: `Keep it under ${MAX} characters` }, { status: 400 });
    // upsert = publishing replaces the previous announcement in one step
    const row = await db.announcement.upsert({
      where: { id: 1 },
      update: { message },
      create: { id: 1, message },
    });
    return NextResponse.json({ announcement: { message: row.message, updatedAt: row.updatedAt.toISOString() } });
  }, "announcement");
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user?.isAdmin) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    await db.announcement.deleteMany({ where: { id: 1 } });
    return NextResponse.json({ ok: true });
  }, "announcement");
}
