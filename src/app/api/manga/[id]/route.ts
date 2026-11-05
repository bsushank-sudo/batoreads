import { NextResponse } from "next/server";
import { getDetail } from "@/lib/sources";
import { routeParam, missingParamResponse } from "@/lib/route-params";

// Manga detail by id. The id is read through routeParam() — the
// never-throwing helper from the Nov 2026 params incident (see
// src/lib/route-params.ts) — and the response carries the route's
// fingerprint header, like every handled route does.
export async function GET(_req: Request, ctx: unknown) {
  const id = await routeParam(ctx, "id");
  if (!id) return missingParamResponse("manga-detail", "id");
  try {
    const res = NextResponse.json(await getDetail(id));
    res.headers.set("x-batr-route", "manga-detail");
    return res;
  } catch {
    return NextResponse.json(
      { error: "Manga not found — the source may be temporarily down" },
      { status: 404, headers: { "x-batr-route": "manga-detail" } },
    );
  }
}
