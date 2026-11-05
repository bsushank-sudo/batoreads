# BatoReads 📚

A community manga shelf: the owner's hand-picked front page, plus free accounts
(username + password only) where every reader builds their own **public**
library, rates manga 0–10, imports their MyAnimeList export, discovers other
readers, and climbs a like-based global ranking.

The site is a **lightweight shell** — it stores only tiny text rows (IDs +
titles + cover URLs). All covers, descriptions and metadata stream live from
the free public **MangaDex**, **AniList** and **Kitsu** APIs. No email, no
trackers, no personal data. Delete an account and everything is gone.

👉 **Full documentation: [`BatoReads-Documentation.md`](./BatoReads-Documentation.md)**
(every module, the database schema, the API reference, and the privacy model).
👉 **Hosting guide: [`DEPLOY.md`](./DEPLOY.md)** — Vercel (free, with Neon
Postgres) or any disk-based host (Docker / Railway / Render / Fly / VPS),
with an auto-switching build script.
👉 **Update & maintenance manual: [`UPDATE.md`](./UPDATE.md)** — how to ship
new code and add features later without losing user data (backups, safe
schema changes, restore).
👉 **Privacy explainer: [`PROFILE-PRIVACY.md`](./PROFILE-PRIVACY.md)** — how
public profiles work without collecting any private data.

## Quick start

Requirements: **Node.js 20+** or **Bun 1.1+**

```bash
bun install               # or: npm install
cp .env.example .env      # then set AUTH_SECRET to a long random string
bun run db:push           # or: npx prisma db push  (creates db/custom.db)

# optional seed (owner "oscar" + his shelf + demo readers + likes):
SEED_PASSWORD="your-password" bun run seed   # or: node scripts/seed.mjs

bun run dev               # or: npm run dev  →  http://localhost:3000
```

Production: `npm run build && npm start` (or the bun equivalents).

## Making yourself the owner

The owner is the user with `isAdmin = 1` — their library is the home page and
they get the "Add manga" button plus profile moderation. Either use
`scripts/seed.mjs` or, after signing up normally:

```bash
sqlite3 db/custom.db "UPDATE User SET isAdmin=1 WHERE username='yourname';"
```

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 · shadcn/ui ·
Prisma + SQLite · MangaDex / AniList / Kitsu public APIs.

## License / credits

Curated by Oscar ([@batoreads](https://instagram.com/batoreads)). Manga data
and covers belong to their respective sources — BatoReads is not affiliated
with them and hosts no manga content.
