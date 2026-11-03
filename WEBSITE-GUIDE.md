# BatoReads — The Complete Website Guide

*Everything you (or any developer, or any AI assistant) need to know about what
this website is, how it's built, and how every piece connects. Read this top to
bottom once and you have the entire context.*

---

## 1. What BatoReads is

**BatoReads is a community manga shelf site.** One curator (`@oscar`, the
"owner" account) hand-picks manga he recommends — that curated shelf is the
front page. Around it, any visitor can create a free account (username +
password only, **no email**) and build their *own* shelf: track what they're
reading / planning / completed, rate titles 0–10, import an existing
MyAnimeList export, and like other readers' shelves. Likes drive a public
Rankings leaderboard.

The site is a companion to the Instagram page
[`@batoreads`](https://instagram.com/batoreads) — "hand-picked manga, worth
your time."

### The five screens (all on one page, view-switched — no routing)

| View | What it shows |
|---|---|
| **The Shelf** (home) | The owner's curated picks: search, sort, status filters, a hero with community stats |
| **Discover** | Every reader's public shelf as a card: avatar, cover mosaic, stats, like button. Sort by Most liked / Newest / Most manga |
| **Rankings** | Top-3 podium (medal styling) + ranked rows of everyone, ordered by shelf likes |
| **My Shelf** | The signed-in reader's own library: statuses, ratings, search, sort, MAL import, live sync indicator |
| **Profile** | Any reader's public shelf (their statuses/ratings), like button; on your own profile: edit tagline/avatar colour, import, delete account |

Dialogs (all global, mounted once): **Sign in / Create account**, **Add manga**
(multi-source search), **MAL import**, **Manga detail**, **Owner announcement
editor**.

On phones (< 768px) the four main views live in a fixed bottom tab bar; on
desktop they're inline in the header.

### The privacy model — it *is* the product

- Accounts are **username + password only**. No email, no personal data, no
  analytics, no trackers, no third-party scripts.
- Passwords are **scrypt-hashed** server-side (16-byte random salt), never
  stored or logged in plain text.
- Each reader's **library master copy lives on their own device**
  (localStorage, a few KB). A tiny **public mirror** (username, item
  snapshots, ratings, likes) syncs to the server — that's the point of a
  *community* shelf.
- **Delete account = everything gone**: profile row, items, likes, plus the
  device copy. Stated plainly in the UI, and true.
- Manga covers/descriptions **stream live** from public APIs (MangaDex,
  AniList, Kitsu) — the site stores only IDs + a tiny text snapshot per item.
  The MAL import file is parsed **in the browser** and never uploaded.
  Titles carry a MAL id in the export, so imports resolve in exact batches
  of 25 via `POST /api/import` (AniList's 1:1 MAL-id mapping) — one upstream
  request per batch keeps a 470-title import under the public APIs' rate
  limits; only id-less leftovers fall back to per-title `/api/search`.

---

## 2. Tech stack

| Layer | Choice |
|---|---|
| Framework | **Next.js 16** (App Router) + **React 19** + **TypeScript 5** (strict) |
| Styling | **Tailwind CSS 4** — zinc-950 dark theme (forced dark), orange-500 brand accent |
| UI kit | **shadcn/ui** (New York style) in `src/components/ui/`, **lucide-react** icons, **sonner** toasts, **framer-motion** animations |
| Database | **Prisma 6** ORM. SQLite locally (`db/custom.db`); on Vercel the build script swaps the provider to **Postgres** (Neon/Supabase) |
| Auth | Hand-rolled (no NextAuth): scrypt hashing + HMAC-signed session tokens (see §5) |
| State | One client-side context tree (`AppProvider`) — no Redux/Zustand needed; server state via plain fetch + optimistic updates |
| Runtime | Node/bun; `next dev -p 3000` in development, standalone output for production |

Design constraints kept throughout: **no blue/indigo** (zinc + orange + amber +
rose + emerald palette), mobile-first responsive (tested at 320/390/768/1280px),
footer sticks to the bottom (`min-h-dvh flex flex-col` + `mt-auto`), all
interactive elements keyboard-accessible with visible focus rings and ARIA
labels.

---

## 3. File map — where everything lives

```
src/
├─ app/
│  ├─ layout.tsx            # root layout: fonts, metadata, viewport-fit=cover,
│  │                        #   theme (forced dark), sonner <Toaster>
│  ├─ page.tsx              # THE ENTIRE APP SHELL (single route "/"):
│  │                        #   Navbar, MobileTabBar, footer, all global state,
│  │                        #   view switching, library/likes/sync engine
│  ├─ globals.css           # Tailwind + design tokens + mobile polish
│  │                        #   (iOS 16px input fix, toast-over-tabbar fix)
│  └─ api/                  # route handlers (backend, all server-side)
│     ├─ auth/route.ts      # GET=session, POST=login/signup/logout
│     ├─ me/route.ts        # GET=my mirror, PUT=sync items, PATCH=profile,
│     │                     #   DELETE=delete account
│     ├─ library/route.ts   # GET=owner shelf + community stats
│     ├─ search/route.ts    # GET ?q= → merged MangaDex/AniList/Kitsu results
│     ├─ manga/[id]/route.ts# GET → live detail for one title
│     ├─ cover/route.ts     # GET ?u= → cover-image proxy (hides upstream,
│     │                     #   normalizes, adds caching; never stores files)
│     ├─ profiles/route.ts  # GET → all profiles w/ top covers (sort options)
│     ├─ profiles/[username]/route.ts        # GET one profile + items
│     │                                       DELETE = owner moderation
│     ├─ profiles/[username]/like/route.ts   # POST → toggle like
│     ├─ announcement/route.ts # GET public; PUT/DELETE owner-only
│     └─ health/route.ts    # GET → DB/auth/env diagnostics
├─ components/
│  ├─ app/                  # THE SITE (feature components)
│  │  ├─ ctx.tsx            # AppState context — every shared value/handler
│  │  ├─ types.ts           # LibItem, ListKey, View, ProfileSummary, ACCENTS…
│  │  ├─ api.ts             # client fetch helper (Bearer token) + localStorage
│  │  │                     #   key constants (LIB_KEY, LIKED_KEY, TOKEN_KEY…)
│  │  ├─ bits.tsx           # Cover, Avatar, Stars, RatingPicker, MangaCard
│  │  ├─ home.tsx           # The Shelf view
│  │  ├─ discover.tsx       # Discover view
│  │  ├─ leaderboard.tsx    # Rankings view (podium + rows)
│  │  ├─ mylib.tsx          # My Shelf view (+ sync chip, guest pitch)
│  │  ├─ profile.tsx        # Profile view (+ edit-profile dialog)
│  │  ├─ detail.tsx         # manga detail dialog
│  │  ├─ add.tsx            # add-manga search dialog
│  │  ├─ import.tsx         # MAL XML/CSV/text import dialog
│  │  ├─ auth.tsx           # sign-in / create-account dialog
│  │  └─ announce.tsx       # owner banner + announcement editor dialog
│  └─ ui/                   # shadcn/ui primitives (button, dialog, tabs, …)
├─ lib/
│  ├─ db.ts                 # Prisma client singleton
│  ├─ auth.ts               # scrypt hash/verify, token sign/verify, session
│  ├─ sources.ts            # multi-source metadata layer (MangaDex/AniList/
│  │                        #   Kitsu) with in-memory cache
│  ├─ mangadex.ts / api.ts / profiles.ts / utils.ts
│  └─ (helpers)
prisma/schema.prisma        # data model (see §4)
db/custom.db                # SQLite database (dev + zip demo state)
scripts/
├─ seed.mjs                 # idempotent demo seeder (owner + shelf + readers)
├─ backup.mjs               # timestamped DB snapshot → backups/ (keeps 10)
├─ build.mjs                # Vercel build: sqlite→postgres provider swap
├─ build-zip.mjs            # builds download/BatoReads-website.zip from git
└─ simulate-agents.mjs      # 50-agent load/smoke test (self-cleaning)
Dockerfile                  # production container (db auto-copied to /data vol)
DEPLOY.md                   # first-time deployment guide
UPDATE.md                   # the "change things safely" operating manual
AI-UPDATE-GUIDE.md          # how an AI assistant should update this site
WEBSITE-GUIDE.md            # ← you are here
PROFILE-PRIVACY.md          # the privacy model, stated precisely
```

---

## 4. Data model (prisma/schema.prisma)

Three tables + one singleton — deliberately tiny:

```
User    id, username (unique), password (scrypt "salt:hash"), isAdmin,
        tagline, accent (avatar colour), likes (denormalized count), createdAt
Item    id, userId →User (cascade), mangaId (public-API id: MangaDex uuid |
        "anilist:123" | "kitsu:456"), title, cover?, year?, mstatus?,
        status ("reading"|"planned"|"completed"), rating? (0–10), addedAt
        @@unique([userId, mangaId])  ← one entry per manga per user
Like    id, giverId →User, receiverId →User (both cascade), createdAt
        @@unique([giverId, receiverId])  ← one like per pair
Announcement  id (always 1), message, createdAt, updatedAt  ← banner singleton
```

Key invariants: `User.likes` is a denormalized count maintained by the like
toggle endpoint (kept consistent transactionally); deleting a user cascades
their items, their given likes and their received likes. The announcement is a
singleton row — publishing **upserts** it, so two active banners are
structurally impossible.

---

## 5. Authentication — how it works

1. **Sign up / login** (`POST /api/auth`): username + password → scrypt
   verify/hash → on success the server creates a token
   `<userId>.<expiry>.<HMAC-SHA256 signature>` signed with `AUTH_SECRET`.
2. The token is stored **twice**: as an `httpOnly` cookie (`br_session`,
   30 days) *and* returned in the response body, which the client keeps in
   `localStorage` (`batoreads:token`) and sends as a `Bearer` header on every
   request. (Cookie for normal browsers; header because embedded previews
   sometimes drop cookies.)
3. Every protected route verifies the signature + expiry of either the cookie
   or the Bearer token. `isAdmin` gates owner abilities (add to home shelf,
   announcement editor, profile moderation).
4. `AUTH_SECRET` env var signs tokens. In production, if unset, a **derived
   fallback** (HMAC of `DATABASE_URL`) keeps sessions working and stable —
   but set `AUTH_SECRET` properly; `/api/health` tells you when it's missing.

---

## 6. The library sync engine (the clever bit)

Each signed-in reader's library has **two copies**:

- **Device copy (master):** `localStorage["batoreads:lib:<username>"]` — the
  reader's own device, a few KB, works offline.
- **Server mirror (public):** the `Item` rows — what other readers see on your
  profile, Discover and Rankings.

On every change the app writes the device copy, then debounces (700 ms) a
`PUT /api/me` sync. On login, the device copy wins if it differs from the
server (the reader's own device is the source of truth); a fresh device
restores from the server. If the server is unreachable, everything still works
locally and a toast says so — the sync retries on the next change. A pre-
community legacy localStorage format is auto-migrated on first login.

## 7. Covers & metadata

Nothing is downloaded or stored: covers render via `/api/cover?u=<upstream
url>` — a proxy that hides the upstream host, normalizes formats and sets
cache headers. Search/details query **MangaDex, AniList and Kitsu in
parallel** (server-side, in-memory cached per instance) and results are merged
with stable IDs (`anilist:123` / `kitsu:456` prefixes prevent cross-source
collisions). If one source dies, the others answer.

---

## 8. Running it locally

```bash
npm install            # also runs `prisma generate` (postinstall)
npm run dev            # → http://localhost:3000 (SQLite: db/custom.db)
```

Environment (`.env`, see `.env.example`):
- `DATABASE_URL` — SQLite path (`file:../db/custom.db`) or a Postgres URL
- `AUTH_SECRET` — session-signing secret (any long random string)
- `SEED_PASSWORD` — only used by `npm run seed` for the owner account

Useful commands: `npm run lint` · `npm run db:studio` (visual data browser) ·
`npm run db:backup` · `npm run seed` (idempotent) · `npm run sim` (50-agent
smoke test).

## 9. Deploying

- **Vercel (recommended):** connect the repo, set `DATABASE_URL` (Neon/
  Supabase Postgres) + `AUTH_SECRET`. The `vercel-build` script swaps the
  Prisma provider to Postgres and pushes the schema. Full guide: `DEPLOY.md`.
- **Docker:** `docker build` + run with a `/data` volume — the bundled demo
  DB is only copied on first boot; user data on the volume is never touched.
- **Zip:** `download/BatoReads-website.zip` is the complete deployable site
  (built by `node scripts/build-zip.mjs` from the committed state).

**Updating an existing deployment is non-destructive by design** — code and
data live in different places. That whole story: `UPDATE.md`,
`AI-UPDATE-GUIDE.md` and `DEPLOY-UPDATES.md`.

## 10. Conventions worth keeping

- Comments in this codebase **explain why, not what** — keep it that way.
- One route (`/`), one context (`AppProvider`), one fetch helper (`api()`).
  New features should slot into the existing views/dialogs, not add routes.
- All user-facing strings stay plain, warm and honest; privacy claims in copy
  must be literally true (they get checked).
- Server code never imports client components and vice versa; `z-ai-web-dev-sdk`
  is a sandbox-only dev dependency and must never ship or be imported by the
  site's own code.
- The schema stays tiny on purpose. Every new column is a new promise to every
  user — add fields sparingly and additively.
