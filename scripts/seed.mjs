// BatoReads seed — cross-platform (plain Node 20+ or Bun: `node scripts/seed.mjs`)
//
//  1. Creates/updates the owner account (admin) — username "oscar",
//     password from the SEED_PASSWORD env var (default below — CHANGE IT).
//  2. Imports scripts/shelf-backup.json as the owner's shelf (the same
//     picks the public home page shows).
//  3. Creates a handful of demo readers with real popular-manga shelves and
//     cross-likes so Discover / Rankings feel alive.
//
// Idempotent — safe to re-run. Works against the default SQLite file (via
// .env) or a hosted Postgres by setting DATABASE_URL first, e.g.:
//   DATABASE_URL="postgresql://…" node scripts/seed.mjs
import { PrismaClient } from "@prisma/client";
import { randomBytes, scryptSync } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";

// Bun loads .env automatically; plain Node does not. This tiny loader makes
// `node scripts/seed.mjs` work identically from the project root.
if (!process.env.DATABASE_URL && existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?(.*?)"?\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const db = new PrismaClient();
const OWNER_PW = process.env.SEED_PASSWORD || "batoreads123";

const hash = (pw) => {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
};

// ------------------------------------------------------------------ 1. owner
const owner = await db.user.upsert({
  where: { username: "oscar" },
  update: {},
  create: { username: "oscar", password: hash(OWNER_PW), isAdmin: true },
});
console.log(`owner ready: @${owner.username} (seed password: ${OWNER_PW}${OWNER_PW === "batoreads123" ? "  ⚠ default — change it via SEED_PASSWORD, then log in and update" : ""})`);

// ------------------------------------------------------- 2. owner's shelf
if (existsSync("scripts/shelf-backup.json")) {
  const rows = JSON.parse(readFileSync("scripts/shelf-backup.json", "utf8"));
  for (const r of rows) {
    await db.item.upsert({
      where: { userId_mangaId: { userId: owner.id, mangaId: r.id } },
      update: {},
      create: {
        userId: owner.id, mangaId: r.id, title: r.title, cover: r.cover,
        year: r.year, mstatus: r.status, status: "completed", rating: null,
        addedAt: new Date(r.addedAt),
      },
    });
  }
  console.log(`owner shelf: ${rows.length} items imported`);
} else {
  console.log("no scripts/shelf-backup.json found — skipping owner shelf import");
}

// ------------------------------------------------- 3. popular manga pool
// Deterministic rng so repeated runs look identical.
let s = 42;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

// Real popular manga from AniList (covers stay proxied URLs — no files stored).
const AL = "https://graphql.anilist.co";
const q = `query ($p: Int) { Page(page: $p, perPage: 50) { media(type: MANGA, sort: POPULARITY_DESC) {
  id title { romaji english } coverImage { extraLarge } startDate { year } } } }`;
const pool = [];
try {
  for (const p of [1, 2]) {
    const res = await fetch(AL, {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query: q, variables: { p } }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json();
    for (const m of json.data.Page.media) {
      pool.push({
        id: `anilist:${m.id}`,
        title: m.title.english || m.title.romaji,
        cover: m.coverImage?.extraLarge ? `/api/cover?url=${encodeURIComponent(m.coverImage.extraLarge)}` : null,
        year: m.startDate?.year ?? null,
      });
    }
  }
  console.log(`pool: ${pool.length} popular manga fetched`);
} catch {
  console.log("AniList unreachable — falling back to the owner's shelf as the pool");
}
if (pool.length < 20) {
  const own = await db.item.findMany({ where: { userId: owner.id } });
  for (const o of own) pool.push({ id: o.mangaId, title: o.title, cover: o.cover, year: o.year });
}

// ------------------------------------------------------- 4. demo readers
// genres: self-declared favourites from the shared vocabulary (src/lib/genres.ts)
const DEMOS = [
  { username: "yumi", tagline: "slice-of-life enjoyer, coffee in hand", accent: "rose", n: 16,
    genres: ["Slice of Life", "Romance", "Comedy", "Shojo"] },
  { username: "tankobon_tom", tagline: "Seinen over everything. Fight me.", accent: "amber", n: 14,
    genres: ["Seinen", "Action", "Thriller", "Mystery"] },
  { username: "mochi", tagline: "Shojo connoisseur, soft spot for villains", accent: "fuchsia", n: 12,
    genres: ["Shojo", "Romance", "Drama", "Fantasy"] },
  { username: "kenji", tagline: "just here for the good art", accent: "emerald", n: 10,
    genres: ["Action", "Fantasy", "Adventure", "Shounen"] },
  { username: "noirpages", tagline: "Psychological thrillers only", accent: "red", n: 13,
    genres: ["Psychological", "Thriller", "Mystery", "Horror"] },
  { username: "hana", tagline: "Weekend binge reader", accent: "lime", n: 11,
    genres: ["Comedy", "Fantasy", "School Life", "Slice of Life"] },
];
const STATUSES = ["reading", "planned", "completed"];
const DAYS = [64, 51, 44, 33, 26, 14, 9, 3];

for (let i = 0; i < DEMOS.length; i++) {
  const d = DEMOS[i];
  if (await db.user.findUnique({ where: { username: d.username } })) continue;
  const user = await db.user.create({
    data: {
      username: d.username,
      password: "demo-account-no-login",
      tagline: d.tagline,
      accent: d.accent,
      genres: JSON.stringify(d.genres ?? []),
      createdAt: new Date(Date.now() - DAYS[i] * 86400000),
    },
  });
  const seen = new Set();
  for (let k = 0; k < d.n; k++) {
    const m = pick(pool);
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    const status = rnd() < 0.15 ? "reading" : rnd() < 0.55 ? "completed" : rnd() < 0.75 ? "planned" : "reading";
    const rating = rnd() < 0.15 ? null : 6 + Math.floor(rnd() * 5); // 6-10, sometimes unrated
    await db.item.create({
      data: {
        userId: user.id, mangaId: m.id, title: m.title, cover: m.cover, year: m.year,
        status: STATUSES.includes(status) ? status : "reading",
        rating,
        addedAt: new Date(Date.now() - Math.floor(rnd() * DAYS[i] * 86400000)),
      },
    });
  }
}

// Demo favourites backfill (idempotent): fills only demo accounts whose
// genres column is still the untouched default "[]" — it never overwrites a
// set someone edited later, and the owner account is never touched here.
let genreBackfill = 0;
for (const d of DEMOS) {
  const u = await db.user.findUnique({ where: { username: d.username } });
  if (u && (u.genres ?? "[]") === "[]" && (d.genres?.length ?? 0) > 0) {
    await db.user.update({ where: { id: u.id }, data: { genres: JSON.stringify(d.genres) } });
    genreBackfill++;
  }
}
if (genreBackfill) console.log(`genres: backfilled ${genreBackfill} demo reader${genreBackfill === 1 ? "" : "s"}`);

// ------------------------------------------------------------- 5. likes
// (giver -> receiver) — the owner's shelf naturally sits on top.
const LIKE_PAIRS = [
  ["yumi", "oscar"], ["tankobon_tom", "oscar"], ["mochi", "oscar"], ["kenji", "oscar"], ["noirpages", "oscar"], ["hana", "oscar"],
  ["tankobon_tom", "yumi"], ["kenji", "yumi"], ["noirpages", "yumi"], ["hana", "yumi"],
  ["yumi", "tankobon_tom"], ["noirpages", "tankobon_tom"],
  ["yumi", "mochi"], ["hana", "mochi"],
  ["tankobon_tom", "kenji"],
  ["yumi", "noirpages"], ["tankobon_tom", "noirpages"], ["mochi", "noirpages"],
  ["mochi", "hana"],
];
const users = await db.user.findMany({ select: { id: true, username: true } });
const byName = new Map(users.map(u => [u.username, u.id]));
for (const [g, r] of LIKE_PAIRS) {
  const giver = byName.get(g), receiver = byName.get(r);
  if (!giver || !receiver) continue;
  const dup = await db.like.findUnique({ where: { giverId_receiverId: { giverId: giver, receiverId: receiver } } });
  if (dup) continue;
  await db.like.create({ data: { giverId: giver, receiverId: receiver } });
  await db.user.update({ where: { id: receiver }, data: { likes: { increment: 1 } } });
}

const itemCounts = await db.item.groupBy({ by: ["userId"], _count: { _all: true } });
console.log("seeded:", users.map(u => {
  const c = itemCounts.find(x => x.userId === u.id)?._count._all ?? 0;
  return `${u.username}=${c} items`;
}).join(", "));
console.log("done — log in as oscar, then change the password from the profile menu");
await db.$disconnect();
