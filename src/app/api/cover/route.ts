// Cover relay: browsers can't always reach manga CDNs directly (ISP blocks,
// ad-blockers), so this endpoint streams cover images through the server.
// Only the three metadata sources' CDNs are allowed — it is not an open
// proxy, and nothing is stored.
const ALLOWED = [
  "https://uploads.mangadex.org/covers/", // MangaDex
  "https://s4.anilist.co/file/anilistcdn/", // AniList
  "https://media.kitsu.app/", // Kitsu
  "https://media.kitsu.io/", // Kitsu (legacy CDN)
];

export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url") || "";
  if (!ALLOWED.some(prefix => url.startsWith(prefix))) {
    return new Response("Bad url", { status: 400 });
  }
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "BatoReads/1.0" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return new Response("Not found", { status: 404 });
    return new Response(res.body, {
      headers: {
        "Content-Type": res.headers.get("content-type") || "image/jpeg",
        "Cache-Control": "public, max-age=86400, immutable",
      },
    });
  } catch {
    return new Response("Cover unavailable", { status: 502 });
  }
}
