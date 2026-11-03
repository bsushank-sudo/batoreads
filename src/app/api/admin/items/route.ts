import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { normTitle } from "@/lib/profiles";
import { handle } from "@/lib/api";

// /api/admin/items — owner-only: remove a single manga from any user's
// shelf. Records the removal so a later device sync can't re-add it, and
// leaves the user one neutral notice (no reason, no moderator name).

const logTx = (actorId: number, action: string, targetUsername: string, detail?: string): Prisma.PrismaPromise<unknown> =>
  db.modAction.create({ data: { actorId, action, targetUsername, detail: detail?.slice(0, 200) } });

export async function DELETE(req: Request) {
  return handle(async () => {
    const me = await getSessionUser(req);
    if (getRole(me) !== "owner") return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const username = String(body.username ?? "").trim().toLowerCase();
    const mangaId = typeof body.mangaId === "string" ? body.mangaId.trim() : "";
    if (!mangaId) return NextResponse.json({ error: "mangaId required" }, { status: 400 });
    const target = await db.user.findUnique({ where: { username } });
    if (!target) return NextResponse.json({ error: "No reader with that username" }, { status: 404 });
    if (target.isAdmin) return NextResponse.json({ error: "The owner's own shelf is managed from The Shelf view" }, { status: 400 });

    // Remove every copy on their shelf: the row with this id plus any other
    // row with the same normalised title — the same manga can sit twice under
    // different source ids (MangaDex vs AniList vs Kitsu), and a leftover
    // copy would just re-sync.
    const shelf = await db.item.findMany({ where: { userId: target.id } });
    const anchor = shelf.find(i => i.mangaId === mangaId);
    const t = anchor ? normTitle(anchor.title) : "";
    const matches = anchor
      ? shelf.filter(i => i.mangaId === mangaId || (t && normTitle(i.title) === t))
      : shelf.filter(i => normTitle(i.title) === normTitle(mangaId));
    if (!matches.length) return NextResponse.json({ error: "That title isn't on their shelf (or was already removed)" }, { status: 404 });
    const primary = anchor ?? matches[0];

    await db.$transaction([
      db.item.deleteMany({ where: { id: { in: matches.map(m => m.id) } } }),
      db.removedItem.upsert({
        where: { userId_mangaId: { userId: target.id, mangaId: primary.mangaId } },
        create: { userId: target.id, mangaId: primary.mangaId, title: primary.title },
        update: {},
      }),
      db.notice.create({
        data: { userId: target.id, message: "A manga was removed from your shelf by the site owner for breaking the community rules." },
      }),
      logTx(me.id, "remove_item", target.username, primary.title.slice(0, 80)),
    ]);
    return NextResponse.json({ ok: true });
  }, "admin-items");
}
