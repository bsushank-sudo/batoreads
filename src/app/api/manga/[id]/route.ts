import { NextResponse } from "next/server";
import { getDetail } from "@/lib/sources";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    return NextResponse.json(await getDetail(id));
  } catch {
    return NextResponse.json({ error: "Manga not found — the source may be temporarily down" }, { status: 404 });
  }
}
