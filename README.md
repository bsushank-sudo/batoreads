# BatoReads

[![Live on Vercel](https://img.shields.io/badge/Live%20Demo-Vercel-000000?logo=vercel&logoColor=white)](https://batoreads.vercel.app)

**Live Site:** https://batoreads.vercel.app

A lightweight community manga library built with **Next.js 16**, **React 19**, **TypeScript**, and **Prisma + SQLite**. It stores almost nothing locally — covers, descriptions, and metadata stream on demand from **MangaDex**, **AniList**, and **Kitsu** in parallel.

## Features

- **Parallel multi-source search:** Queries MangaDex, AniList, and Kitsu simultaneously so a single outage won't break discovery.
- **Public manga shelves & community rankings:** Create an account, track titles (`reading`, `planned`, `completed`), rate them (`0–10`), pick favourite genres, like other readers' shelves, and climb the global ranking.
- **Client-side MyAnimeList import:** Parses MAL XML/CSV/pasted lists completely in the browser with `FileReader` and `DOMParser` before adding matched titles.
- **Privacy-first lightweight shell:** Local-first browser state paired with minimal server rows (username, salted `scrypt` password hash, manga IDs, small text snapshots, likes, and moderation records — no emails or analytics).
- **Moderation tools:** Supports `user` / `moderator` roles and an `isAdmin` owner account with profile flagging, site-wide announcements, item removals (persisted via `RemovedItem` so client syncs don't re-add them), one-shot notices, and a `ModAction` audit log.
- **Allow-listed cover relay:** Proxies manga covers strictly from approved CDN hosts so it can't be abused as an open proxy.

## Tech Stack

- **Framework:** Next.js 16 (App Router), React 19, TypeScript
- **UI:** Tailwind CSS 4, shadcn/ui (Radix UI), `lucide-react`, `sonner`, Framer Motion
- **Database:** Prisma ORM (`6.19.2`) + SQLite (`db/custom.db`)
- **Auth:** `scrypt` password hashing + HMAC-SHA256 signed `httpOnly` session cookies
- **Runtime:** Bun `1.1+` or Node.js `20+` (Docker support included)

## Getting Started

```bash
# 1. Install dependencies
bun install          # or: npm install

# 2. Configure environment variables
cp .env.example .env
# Set AUTH_SECRET to a long random string (e.g. `openssl rand -hex 32`)
# DATABASE_URL defaults to "file:../db/custom.db"

# 3. Push the Prisma schema
bun run db:push      # or: npm run db:push

# 4. (Optional) Seed sample data
bun run seed         # or: npm run seed

# 5. Start the dev server
bun run dev          # http://localhost:3000
```

## Available Scripts

| Script | Purpose |
| --- | --- |
| `dev` | Start Next.js dev server on port `3000` |
| `build` | Build Next.js standalone bundle and copy static/public assets |
| `start` | Run the standalone production server |
| `vercel-build` | Custom build script (`scripts/build.mjs`) |
| `db:push` / `db:studio` | Push Prisma schema or open Prisma Studio |
| `db:backup` | Back up the SQLite database (`scripts/backup.mjs`) |
| `seed` | Seed database (`scripts/seed.mjs`) |
| `sim` | Run agent simulation script (`scripts/simulate-agents.mjs`) |
| `lint` | Run ESLint |

## Documentation

- Full architecture, API reference, and security notes: [`BatoReads-Documentation.md`](./BatoReads-Documentation.md)
- Maintenance & update guide: [`AI-UPDATE-GUIDE.md`](./AI-UPDATE-GUIDE.md)

## Security Note

Before deploying publicly, replace any default/seeded owner credentials and set a strong, unique `AUTH_SECRET`.

## Credits

Manga metadata and cover art come from the public APIs of [MangaDex](https://mangadex.org), [AniList](https://anilist.co), and [Kitsu](https://kitsu.io). BatoReads is not affiliated with them and hosts no manga content.
