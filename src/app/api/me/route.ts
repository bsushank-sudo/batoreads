import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clearSession, getSessionUser } from "@/lib/auth";
import { getRole } from "@/lib/roles";
import { encodeVocab } from "@/lib/genres";
import { ACCENT_KEYS, cleanItem, encodeGenres, normTitle, parseGenres, toItemDTO } from "@/lib/profiles";
import { handle } from "@/lib/api";

// /api/me — the signed-in reader's own profile + library.
// The device (localStorage) is the primary copy; this sync endpoint keeps a
// public mirror so others can discover the shelf. DELETE wipes everything.

export async function GET(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const [full, items, likes, notices, removed] = await Promise.all([
      db.user.findUnique({ where: { id: user.id } }),
      db.item.findMany({ where: { userId: user.id }, orderBy: { addedAt: "desc" } }),
      db.like.findMany({ where: { giverId: user.id }, include: { receiver: { select: { username: true } } } }),
      db.notice.findMany({ where: { userId: user.id, seenAt: null }, orderBy: { createdAt: "desc" } }),
      db.removedItem.findMany({ where: { userId: user.id }, select: { mangaId: true, title: true } }),
    ]);
    if (!full) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    return NextResponse.json({
      profile: {
        username: full.username, tagline: full.tagline, accent: full.accent,
        isAdmin: full.isAdmin, role: getRole(full), likes: full.likes, joinedAt: full.createdAt.toISOString(),
        genres: parseGenres(full.genres),
      },
      items: items.map(toItemDTO),
      liked: likes.map(l => l.receiver.username),
      // one-shot neutral notices (e.g. owner removed a manga) — shown once
      notices: notices.map(n => ({ id: n.id, message: n.message })),
      // titles the owner removed: the client drops them from its device copy,
      // and PUT below refuses to re-add them no matter what the device sends
      removed: removed.map(r => ({ id: r.mangaId, title: r.title })),
    });
  }, "me");
}

export async function PATCH(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    if (body.noticeSeen === true) {
      // the client showed the pending notices — mark them read
      await db.notice.updateMany({ where: { userId: user.id, seenAt: null }, data: { seenAt: new Date() } });
      return NextResponse.json({ ok: true });
    }
    const data: { tagline?: string; accent?: string; genres?: string } = {};
    if (typeof body.tagline === "string") data.tagline = body.tagline.trim().slice(0, 90);
    if (typeof body.accent === "string" && (ACCENT_KEYS as readonly string[]).includes(body.accent)) data.accent = body.accent;
    // Favourite genres: always the FULL array (validated against the shared
    // vocabulary, capped at 5 — see src/lib/genres.ts); sending [] clears all.
    if (Array.isArray(body.genres)) data.genres = encodeGenres(body.genres);
    await db.user.update({ where: { id: user.id }, data });
    return NextResponse.json({ ok: true });
  }, "me");
}

export async function PUT(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const raw = Array.isArray(body.items) ? body.items : null;
    if (!raw) return NextResponse.json({ error: "items[] required" }, { status: 400 });
    // clean + dedupe (last wins), cap at 500 — a full library is still just a
    // few KB of text on the device and the same tiny mirror here.
    const map = new Map<string, ReturnType<typeof cleanItem>>();
    for (const r of raw.slice(0, 600)) {
      const c = cleanItem(r);
      if (c) map.set(c.id, c);
    }
    // owner-removed titles never come back: match by id AND normalised title
    // (the same manga can sit on a shelf under a different source's id)
    const removedRows = await db.removedItem.findMany({ where: { userId: user.id } });
    const removedIds = new Set(removedRows.map(r => r.mangaId));
    const removedTitles = new Set(removedRows.map(r => normTitle(r.title)).filter(Boolean));
    const items = [...map.values()].filter(i => !removedIds.has(i.id) && !removedTitles.has(normTitle(i.title))).slice(0, 500);
    await db.$transaction([
      db.item.deleteMany({ where: { userId: user.id } }),
      db.item.createMany({
        data: items.map(i => ({
          userId: user.id, mangaId: i.id, title: i.title, cover: i.cover, year: i.year,
          mstatus: i.mstatus, status: i.status, rating: i.rating,
          // the title's genres, already vocabulary-validated by cleanItem
          tags: encodeVocab(i.genres),
          addedAt: new Date(i.addedAt),
        })),
      }),
    ]);
    return NextResponse.json({ ok: true, count: items.length });
  }, "me");
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
    // cascade removes items + likes given/received rows; fix the denormalised
    // counters of anyone this user had liked, then wipe the account.
    const given = await db.like.findMany({ where: { giverId: user.id }, select: { receiverId: true } });
    await db.$transaction([
      ...given.map(g => db.user.update({ where: { id: g.receiverId }, data: { likes: { decrement: 1 } } })),
      db.user.delete({ where: { id: user.id } }),
    ]);
    await clearSession();
    return NextResponse.json({ ok: true });
  }, "me");
}
