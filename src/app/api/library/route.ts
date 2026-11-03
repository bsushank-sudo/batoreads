import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { getDetail, ID_RE } from "@/lib/sources";
import { toItemDTO } from "@/lib/profiles";
import { handle } from "@/lib/api";

// The home shelf = the owner's (admin user's) library. GET is public; adding
// and removing are owner-only. Snapshots stream in from the public APIs at
// add time; the shelf itself renders from the local DB instantly.

async function owner() {
  return db.user.findFirst({ where: { isAdmin: true } });
}

export async function GET() {
  return handle(async () => {
    const admin = await owner();
    if (!admin) return NextResponse.json({ owner: null, items: [], stats: { readers: 0, tracked: 0, likes: 0 } });
    const [items, readers, tracked, likes] = await Promise.all([
      db.item.findMany({ where: { userId: admin.id }, orderBy: { addedAt: "desc" } }),
      db.user.count(),
      db.item.count(),
      db.like.count(),
    ]);
    return NextResponse.json({
      owner: { username: admin.username, tagline: admin.tagline, accent: admin.accent, likes: admin.likes, joinedAt: admin.createdAt.toISOString() },
      items: items.map(toItemDTO),
      stats: { readers, tracked, likes },
    });
  }, "library");
}

export async function POST(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user?.isAdmin) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const id = body.id;
    if (typeof id !== "string" || !ID_RE.test(id))
      return NextResponse.json({ error: "Invalid manga ID" }, { status: 400 });
    const detail = await getDetail(id).catch(() => null);
    if (!detail) return NextResponse.json({ error: "Couldn't find that title on MangaDex, AniList or Kitsu" }, { status: 404 });
    const admin = await owner();
    if (!admin) return NextResponse.json({ error: "No owner account" }, { status: 500 });
    const row = await db.item.upsert({
      where: { userId_mangaId: { userId: admin.id, mangaId: id } },
      // re-adding an existing pick just refreshes its snapshot
      update: { title: detail.title, cover: detail.cover, year: detail.year, mstatus: detail.status },
      create: { userId: admin.id, mangaId: id, title: detail.title, cover: detail.cover, year: detail.year, mstatus: detail.status, status: "reading" },
    });
    return NextResponse.json(toItemDTO(row));
  }, "library");
}

export async function DELETE(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    if (!user?.isAdmin) return NextResponse.json({ error: "Owner only" }, { status: 403 });
    const id = new URL(req.url).searchParams.get("id") || "";
    const admin = await owner();
    if (admin) await db.item.deleteMany({ where: { userId: admin.id, mangaId: id } }).catch(() => {});
    return NextResponse.json({ ok: true });
  }, "library");
}
