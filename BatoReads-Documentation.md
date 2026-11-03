# BatoReads — Complete Website Documentation

**BatoReads** is a community manga library website: the owner's hand-picked manga
shelf on the front page, plus a reader community where anyone can create a free
account, build their own public shelf, rate what they read, import their
MyAnimeList export, discover other readers, and climb a like-based global
ranking. It is intentionally built as a *lightweight shell* — it stores almost
nothing itself; all covers, descriptions and metadata stream live on-demand from
three free public manga databases (MangaDex, AniList, Kitsu).

> Owner / webmaster: **Oscar** (site account `@oscar`, Instagram [@batoreads](https://instagram.com/batoreads))
> Current data: 7 readers · 80 tracked manga · 19 shelf likes (6 of the readers
> are seeded demo accounts you can moderate or delete from the owner tools)

---

## Table of contents

1. [Languages & technology used](#1-languages--technology-used)
2. [How the site works (architecture)](#2-how-the-site-works-architecture)
3. [Feature tour — what the site does](#3-feature-tour--what-the-site-does)
4. [Module-by-module guide (every file)](#4-module-by-module-guide-every-file)
5. [Database schema](#5-database-schema)
6. [API reference](#6-api-reference)
7. [Privacy & security model](#7-privacy--security-model)
8. [Running the site yourself](#8-running-the-site-yourself)
9. [Credits & external services](#9-credits--external-services)

---

## 1. Languages & technology used

The site is **one project** that contains both the frontend (what visitors see)
and the backend (the server logic) — here is every language, framework and tool
used, and what each one does:

| Technology | What it is | What it's used for here |
|---|---|---|
| **TypeScript** | JavaScript with strict types | The language of 100% of the code. Every file ends in `.ts` / `.tsx`. Types catch bugs before the site even runs. |
| **React 19** | UI library | Every visible part of the site is a React *component* (small reusable pieces like a manga card, a dialog, a star rating picker). |
| **Next.js 16 (App Router)** | React framework + web server | Serves the site, powers the `src/app/api/*` backend endpoints, bundles and optimises everything. One `package.json`, one deploy. |
| **Tailwind CSS 4** | Utility CSS framework | All styling. Colours/spacing/hover effects are class names directly in the JSX (e.g. `bg-zinc-950`, `hover:text-orange-300`). The dark "bookshelf at night" look is a zinc + orange theme. |
| **shadcn/ui** | Pre-built React component kit | The professional building blocks: buttons, dialogs, tabs, dropdowns, skeletons, toasts, progress bars, etc. (in `src/components/ui/`). Built on top of Radix UI for accessibility. |
| **lucide-react** | Icon library | All the small icons (book, heart, trophy, search, shield…). |
| **Prisma ORM** | Database toolkit | Lets TypeScript code talk to the database with type-safe calls (`db.user.findUnique(…)`) instead of hand-written SQL. |
| **SQLite** | Single-file database | The whole database is one file (`db/custom.db`) — no database server needed. It only stores tiny text rows (usernames, hashed passwords, manga IDs, titles, likes). |
| **Bun** | JavaScript/TypeScript runtime | Runs the dev server and scripts. (Node.js ≥ 20 works identically for production — instructions in section 8.) |
| **sonner** | Toast notifications | The little pop-up confirmations ("Added to Reading", "Title copied…"). |
| **Web APIs of the browser** | — | `localStorage` (device-side storage of your library), `FileReader` + `DOMParser` (parsing MAL import files in-browser), `navigator.clipboard` (copy title). |

**External data sources (all free, no API keys, no affiliation):**

| API | What it provides |
|---|---|
| **MangaDex** (`api.mangadex.org`) | The largest scanlation database — search, details, tags, community ratings, cover images, "Read on MangaDex" links. |
| **AniList** (`graphql.anilist.co`) | A GraphQL database of manga metadata — search, descriptions, genres, author, average score. |
| **Kitsu** (`kitsu.io/api/edge`) | A third fallback catalogue — search, synopsis, ratings. |

One search hits **all three at once in parallel**; if one is down, the other two
still answer. That is why search is reliable — a single broken source can never
return "no results" on its own.

---

## 2. How the site works (architecture)

### The lightweight-shell principle

The site never downloads or hosts manga content, covers or descriptions:

- **What is stored locally:** per manga, only its *ID* (e.g. a MangaDex UUID or
  `anilist:123`) plus a ~200-byte text snapshot (title, cover **URL**, year,
  status) so shelves render instantly even if the APIs are down. A full
  500-manga library is only **a few kilobytes** of text.
- **What streams:** covers, descriptions, tags, author info and community
  ratings are fetched live from the APIs and **cached in the server's memory**
  (search results for 5 minutes, details for 1 hour), so repeat visits are
  instant without hammering the sources.

### Local-first library storage

Your library's **master copy lives on your own device** (`localStorage`), and a
tiny public mirror syncs to the server so other readers can discover your
shelf:

```
you add/rate/move a manga
        │
        ▼
saved to localStorage immediately (works offline)
        │
        ▼ after 0.7s of no changes
PUT /api/me  →  server mirror replaced (username + tiny text rows)
        │
        ▼
visible on your public profile / Discover / Rankings
```

- If the server can't be reached, the change is still safe on your device, a
  chip shows **"Offline — saved on this device"**, and it syncs on your next change.
- On sign-in, the device copy wins; if empty (e.g. new browser), the server
  copy is restored onto the device.
- Old pre-community list formats are detected and migrated automatically.

### One-page app with client-side views

Everything runs in a single Next.js page. "Pages" (The Shelf, Discover,
Rankings, My Shelf, any profile) are views swapped inside one shared state tree
(`src/components/app/ctx.tsx`), so moving between them is instant and state
(who you're signed in as, your library, your likes) never reloads.

### Identity model

- Anyone can browse and search without an account.
- An account is just **username + password** — no email, no personal data.
- The **owner** (`isAdmin` flag) is you, Oscar: your library *is* the home page,
  you get the "Add manga" button, and you can moderate (remove) profiles.

---

## 3. Feature tour — what the site does

### 🏠 The Shelf (home page)
Your curated picks in a responsive cover grid (2 → 6 columns), a hero with live
community stats (readers, manga tracked, likes given), search box, A–Z / newest
sorting, and tabs that filter by *your own* list statuses (Reading / Plan to
Read / Completed) so returning visitors instantly see which of your picks
they're already reading.

### 🔍 Search & add (everyone)
One search box queries MangaDex + AniList + Kitsu simultaneously, merges and
de-duplicates results, shows the source badge on each, and — for signed-in
readers — adds any result to their shelf with one click. Guests are invited to
create an account.

### 📖 Detail dialog (everyone)
Click any cover: live details from the source (description, tags, author,
community rating & follower count, alternative titles), a **Read on
&lt;source&gt;** button, a **Copy title** button (so people can paste the title
into any reader app), status buttons (Reading / Plan to Read / Completed — click
again to remove), a **0–10 star rating picker** (click the same star to clear),
and "Remove from my shelf". If the APIs are temporarily down, the saved
snapshot still renders and list actions still work.

### 📚 My Shelf (signed-in)
Your personal library: total / completed / average rating stats, search, sort
(recently added, best rated, A–Z), the three list tabs, import & add buttons,
and a **sync status chip** (Saved on this device / Syncing… / Synced — visible
to others / Offline). A one-click link to view your own public profile.

### 🧳 MAL import (signed-in)
Upload your **MyAnimeList export** (official `.xml`, or `.csv` from
MAL-related tools) — or just paste titles, one per line. The file is parsed
**entirely inside your browser** (it never leaves your device), statuses and
scores are mapped (Reading/Completed/On-Hold → Reading; Plan to Watch/Dropped →
Plan to Read; MAL 0–10 scores → same 0–10 here), and titles are matched against
all three catalogues by three parallel workers with a live progress bar, exact
title matching first (no random false matches), and a log of any titles that
couldn't be matched automatically.

### 👥 Discover (everyone)
Every reader's shelf, as cards: avatar, tagline, a 4-cover mosaic of their
top-rated manga, item & like counts, a like button, and a one-click jump into
the full profile. Sort by *Most liked*, *Newest readers* or *Most manga*.

### 🏆 Rankings (everyone)
The global leaderboard ordered by shelf likes — exactly the "100 people like
X's collection, X is #1" system. Top 3 get a golden/silver/bronze podium with
their top covers; everyone else runs in ranked rows. Every heart you give is a
vote that lifts that reader. You can't like your own shelf.

### 👤 Public profiles (everyone's visible)
Any reader's page: avatar (initial letter on your chosen accent colour), your
tagline, joined date, manga count, completed count and average rating, plus
their whole shelf with search, sort and list tabs. On **your own** profile you
also get *Edit profile* (tagline + avatar colour — that's the entire profile,
no personal info), *Import* and *Delete account*. On someone else's you get the
like button. On your owner account you additionally get a moderation button to
remove spam/demo profiles.

### 📣 Owner announcements (everyone sees them)
The owner publishes a short message (≤ 500 chars) from the account menu →
**Announcement** (owner-only). It shows in a banner at the very top of every
page — above the navbar — for all visitors, **guests included**. The composer
has a live preview, a character counter, one-click replace and a
confirmation-guarded remove. Visitors can dismiss the banner for themselves
(remembered on their device only — it never deletes the announcement); a
newly published/replaced announcement shows again for everyone. The message
renders as plain text, never HTML.

### 👑 Owner tools
- Your adds from the search dialog land on **the home shelf** (as well as your own).
- "Add manga" button in the navbar.
- Your profile wears the crown; you can delete any non-owner profile.

### ✨ Little things that make it feel alive
Optimistic like toggles, instant toasts, skeleton loading states, offline
tolerance, auto-migration of old data, keyboard/screen-reader accessible
controls, sticky footer with a plain-language privacy line, mobile-first
responsive layout with safe-area support.

---

## 4. Module-by-module guide (every file)

```
├── package.json               dependencies & scripts (dev / build / lint / db:push…)
├── next.config.ts             Next.js config (standalone build output)
├── tsconfig.json              TypeScript rules ("@/…" = src/)
├── tailwind.config.ts         Tailwind theme wiring
├── postcss.config.mjs         CSS pipeline used by Tailwind 4
├── components.json            shadcn/ui configuration
├── eslint.config.mjs          code-quality rules (bun run lint)
├── .env                       DATABASE_URL + AUTH_SECRET (not in the zip)
├── .env.example               template for the above
├── README.md                  quick-start instructions
│
├── prisma/
│   └── schema.prisma          database models (User / Item / Like)
│
├── db/
│   └── custom.db              the SQLite database file (created by db:push)
│
├── public/                    static assets (logo.svg, robots.txt)
│
├── scripts/
│   ├── seed.mts               bootstrap: creates the OWNER account (oscar) + first shelf picks
│   ├── seed.ts                demo community: 6 sample readers with real popular manga + cross-likes
│   ├── export-shelf.ts        (legacy) one-time export of the old shelf table
│   └── shelf-backup.json      backup of the owner's old shelf rows
│
└── src/
    ├── app/
    │   ├── layout.tsx         root HTML shell: font, dark theme, toasts, page metadata
    │   ├── page.tsx           THE APP: navbar, view router, session, sync engine, dialogs
    │   ├── globals.css        Tailwind theme + the slim "scroll-thin" scrollbar style
    │   └── api/               backend endpoints (see section 6)
    │
    ├── lib/
    │   ├── db.ts              shared Prisma client (one instance, dev-safe)
    │   ├── auth.ts            password hashing + signed session tokens
    │   ├── sources.ts         the multi-source manga metadata layer
    │   ├── profiles.ts        shared profile/item helpers (validation, summaries)
    │   └── utils.ts           cn() class-merge helper (shadcn standard)
    │
    ├── hooks/                 use-toast, use-mobile (shadcn utilities)
    │
    └── components/
        ├── ui/                the shadcn/ui kit (button, dialog, tabs, … 45 files)
        └── app/               ← the actual website, one module per feature:
            ├── types.ts       shared types & constants (lists, statuses, avatar palette)
            ├── api.ts         client fetch helper (adds the Bearer token), clipboard, DTO mapping
            ├── ctx.tsx        the app-wide state context every module reads via useApp()
            ├── bits.tsx       shared visuals: Cover, Avatar, Stars, RatingPicker, MangaCard
            ├── announce.tsx  owner announcement banner + publish/replace/remove dialog
            ├── auth.tsx       the sign-in / create-account dialog
            ├── add.tsx        the search-&-add dialog (hits all 3 catalogues)
            ├── detail.tsx     the manga detail dialog (live data + snapshot fallback)
            ├── import.tsx     the MAL XML/CSV/paste importer
            ├── home.tsx       The Shelf (owner's picks = front page)
            ├── discover.tsx   Discover (browse all readers, sort, like)
            ├── leaderboard.tsx Rankings (podium + ranked rows by likes)
            ├── profile.tsx    any reader's public profile (+ edit/delete/moderation)
            └── mylib.tsx      My Shelf (own library, stats, sync chip)
```

### Frontend modules in detail

**`src/app/page.tsx` — the app shell (the heart of the site)**
Holds the single state tree: session (who's signed in), navigation, the owner
shelf, your library (`my`), your likes, and all dialogs. It wires up:
- **`commit()` / `addToMy` / `setStatus` / `setRating` / `removeFromMy`** — every
  library change writes localStorage (device master) and queues the debounced
  server sync (0.7s), so bursts of changes send one request.
- **`initLibrary()`** — on sign-in: fetch the server mirror, restore/merge the
  device copy (device wins), and auto-migrate the old pre-community list format
  (including fetching details for titles it only knew by ID).
- **`likeToggle()`** — optimistic like/unlike with rollback on failure.
- **`afterAccountDeleted()`** — wipes both the server account and every local key.
- Renders the announcement banner (above the navbar), the navbar (logo, 4 nav
  tabs, owner "Add manga", account menu with crown for the owner), the current
  view, the sticky footer (privacy line + credits) and the 5 global dialogs
  (auth, announcement, add, import, detail).

**`ctx.tsx`** — one typed context; every module calls `useApp()` instead of
props being drilled through ten layers.

**`types.ts`** — the three lists (Reading / Plan to Read / Completed with their
colours), publish-status labels, the 8 avatar accent colours, number/date
formatters, and all shared types (`LibItem`, `SearchCard`, `ProfileSummary`…).

**`api.ts`** — wraps `fetch` to automatically attach your session token (from
localStorage — this is why sign-in keeps working even in embedded previews
where cookies get dropped), plus the clipboard helper with an old-browser
fallback and the server→client data converter.

**`bits.tsx`** — `Cover` (image with graceful fallback tile), `Avatar` (letter
monogram on your accent gradient), `Stars` / `RatingChip` (5-star display of a
0–10 score, half-star precision), `RatingPicker` (10-star picker, click-again-
to-clear, keyboard accessible), and `MangaCard` — the universal cover card used
by every grid, with hover lift, status badge and rating chip.

**`auth.tsx`** — the sign-in/sign-up dialog. Username (lowercase/numbers/`_`,
3–20 chars) + password (≥ 6 chars), tabbed between existing and new accounts,
inline errors, and the green privacy panel spelling out exactly what is and
isn't collected.

**`add.tsx`** — the search dialog: debounced-free simple submit, results with
cover, year, status, source badge; "Add" for signed-in users (instant, shows
"On shelf" if already there), "Sign in" for guests; explicit error states when
all sources are unreachable, with a retry button.

**`detail.tsx`** — opens on any cover click. Fetches live details, renders the
saved snapshot instantly first; "Read on MangaDex/AniList/Kitsu" external link,
Copy title, remove, status buttons and the 10-star picker. Full fallback state
if the source is unreachable.

**`import.tsx`** — the MAL importer. Client-side parsing of three formats
(official MAL XML via DOMParser; any CSV with auto-delimiter detection
(`;`/`,`/tab) and header matching for title/status/score columns; plain
one-title-per-line text). Matching runs on 3 parallel workers with live
progress, matched/missed counters and a scrolling miss-log; only exact or
clear-substring title matches are accepted; results merge into your library
with statuses and scores, and cancelling still keeps the progress made.

**`home.tsx`** — the front page: hero (curator credit, live stats, entry
buttons), search/sort, "My Reading/Plan/Completed" tabs over the owner's shelf
with per-tab counts, skeleton grid while loading, friendly empty states.

**`discover.tsx` / `leaderboard.tsx`** — the community views over
`GET /api/profiles`: cards / podium + rows, sort chips, like buttons with
optimistic updates, self-like prevented, crown for the owner, "You" badge on
your own card.

**`profile.tsx`** — one reader's public page (their stats, tagline, whole
shelf, search/sort/tabs), plus three role-specific extras: your own profile
gets **Edit profile** (tagline ≤ 90 chars + avatar colour), **Import** and
**Delete account** (double-confirm dialog); other profiles get the **Like
shelf** button; the owner additionally gets a moderation **remove profile**
action.

**`mylib.tsx`** — your library management page with the sync chip explaining
exactly where your data lives right now, stats (total / completed / ★ average),
and empty-state onboarding for guests and new users.

### Backend libraries in detail

**`src/lib/sources.ts` — the multi-source metadata layer**
- One `Card`/`Detail` shape for all three catalogues; IDs are tagged per source
  (plain UUID = MangaDex, `anilist:123`, `kitsu:456`) so a shelf can mix
  sources.
- `searchAll()` fires all three searches in parallel (`Promise.allSettled`),
  skips any source that fails/times out (9s timeout), de-duplicates by
  normalised title, caps at 18 results.
- `getDetail()` routes the ID to its source and returns normalised data:
  alternative titles, cleaned plain-text description (HTML stripped safely),
  tags, author, 0–10 rating, follower counts, and the "read here" URL.
- Every upstream call is memory-cached (search 5 min, details 1 h) with an
  in-flight safe global cache; cover URLs are always rewritten through the
  site's own cover relay.

**`src/lib/auth.ts`** — passwords are hashed with **scrypt** (per-user random
salt, timing-safe comparison). Sessions are **HMAC-SHA256 signed tokens**
(`userId.expiry.signature`, 30 days), stored both as an httpOnly cookie *and*
returned to the client for the Bearer-header path.

**`src/lib/profiles.ts`** — validation of every incoming library item
(`cleanItem`: ID format check, title ≤ 200 chars, cover must be a proxied URL,
rating clamped 0–10, statuses whitelisted) and the profile summary builder
(top-4 covers, counts, viewer-like state, three sort modes).

**`src/lib/db.ts`** — a single shared Prisma client instance (avoids
connection leaks in dev).

---

## 5. Database schema

Three tiny tables (`prisma/schema.prisma`, SQLite):

```prisma
model User {                       // a reader account
  id        Int      @id @default(autoincrement())
  username  String   @unique        // 3–20 chars, lowercase/numbers/_
  password  String                  // "salt:scrypt-hash" — never plain text
  isAdmin   Boolean  @default(false)// the owner flag (oscar)
  tagline   String   @default("")   // ≤ 90 chars, the whole "profile"
  accent    String   @default("orange") // avatar colour
  likes     Int      @default(0)    // denormalised like counter (fast rankings)
  createdAt DateTime @default(now())
  items     Item[]                  // their shelf
  gives     Like[]   @relation("LikeGiver")     // likes they gave
  receives  Like[]   @relation("LikeReceiver")  // likes they got
}

model Item {                       // one manga on one reader's shelf
  id      Int      @id @default(autoincrement())
  userId  Int
  mangaId String                  // MangaDex uuid | anilist:N | kitsu:N
  title   String                  // tiny text snapshot…
  cover   String?                 // …so shelves render instantly & survive
  year    Int?                    //   upstream outages — the covers/details
  mstatus String?                 //   themselves always stream from the APIs
  status  String                  // reading | planned | completed
  rating  Int?                    // 0–10, null = unrated
  addedAt DateTime @default(now())
  @@unique([userId, mangaId])     // one copy per manga per reader
}

model Like {                       // one reader liking another's shelf
  giverId    Int
  receiverId Int
  @@unique([giverId, receiverId])  // one like per pair (toggleable)
}

model Announcement {               // the owner's site-wide banner — a singleton
  id        Int      @id @default(1) // always row 1: publishing replaces it
  message   String
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt     // changed on every publish, so dismissed
}                                    // banners reappear on replacement
```

Current live data: **7 users · 80 items · 19 likes** (`oscar` is the owner;
`yumi`, `tankobon_tom`, `mochi`, `kenji`, `noirpages`, `hana` are the seeded
demo readers from `scripts/seed.ts`).

---

## 6. API reference

All endpoints are relative paths on the same server (JSON in/out).

| Endpoint | Method | Who | What |
|---|---|---|---|
| `/api/auth` | `GET` | anyone | "who am I" — returns the session user or `null`. |
| | `POST` | anyone | `{action:"login" \| "signup" \| "logout", username, password}` — returns `{user, token}`. Validates formats, checks username uniqueness, scrypt-verifies passwords. |
| `/api/search?q=…` | `GET` | anyone | Parallel MangaDex + AniList + Kitsu search, deduped, ≤ 18 results. `502` with a human message only if **all three** are unreachable. |
| `/api/manga/{id}` | `GET` | anyone | Full detail for one manga from its source (memory-cached 1 h). |
| `/api/cover?url=…` | `GET` | anyone | Cover **relay**: streams the image through the server. Allow-listed to the three CDNs only — it is not an open proxy, and nothing is saved. Browsers cache it for a day. |
| `/api/library` | `GET` | anyone | The home shelf = the owner's library + community stats. |
| | `POST` | owner | Add/refresh a pick by manga ID (snapshot taken from the source at add time). |
| | `DELETE` | owner | Remove a pick by ID. |
| `/api/me` | `GET` | signed-in | Your profile + library mirror + list of usernames you've liked. |
| | `PATCH` | signed-in | Update tagline / avatar colour. |
| | `PUT` | signed-in | Replace your library mirror (validated, deduped, capped at 500 items). |
| | `DELETE` | signed-in | **Delete account** — wipes profile, items, likes given & received, then clears the session. |
| `/api/profiles?sort=likes\|new\|items` | `GET` | anyone | All profile summaries (top covers, counts, viewer-like state) — powers Discover & Rankings. |
| `/api/profiles/{username}` | `GET` | anyone | One public profile + their full shelf. |
| | `DELETE` | owner | Moderation: remove any non-owner profile. |
| `/api/profiles/{username}/like` | `POST` | signed-in | Toggle a like on that shelf (transactional, keeps the counter in sync, self-likes rejected). |
| `/api/announcement` | `GET` | anyone | The active owner announcement (message + updatedAt), or `null`. |
| | `PUT` | owner | Publish/replace the announcement — `{message}`, trimmed non-empty, ≤ 500 chars. |
| | `DELETE` | owner | Clear the announcement for everyone. |

---

## 7. Privacy & security model

This is stated in the UI itself (sign-up dialog, My Shelf, footer) because it's
part of the product. Here is the complete, honest breakdown:

### What is stored on YOUR device (localStorage — a few KB)
| Key | Contents |
|---|---|
| `batoreads:token` | your session token (so you stay signed in) |
| `batoreads:lib:{username}` | your library (the master copy) |
| `batoreads:liked:{username}` | the usernames you've liked |
| `batoreads:dismissed-announcement` | whether you dismissed the current banner (per-device only) |

Nothing else. No settings, no tracking pixels, no analytics, no cookies beyond
the one session cookie.

### What is stored on the server (tiny text rows in the SQLite file)
- username
- scrypt-hashed password (with per-user salt — the plain password is never
  stored or logged)
- your public library mirror: manga IDs + title/cover-URL/year/status/rating
- likes between accounts
- tagline + avatar colour choice

**Explicitly never collected:** email, IP profiles, personal data, reading
behaviour analytics, third-party trackers. The cover relay does not log or
store images. There are no ads, no analytics scripts, no external embeds
except cover images and outbound links.

### Why the public mirror exists at all
A pure device-local library cannot be seen by other visitors — and profiles,
Discover, rankings and likes are the point of a community site. So the site
syncs the minimum that a public shelf requires (username + tiny text rows) and
says so plainly in the UI. If you never sign in, nothing about you is stored
anywhere.

### MAL import files never leave your device
The XML/CSV/paste parsing happens 100% in your browser with `FileReader` and
`DOMParser`. The file is not uploaded. Only the final *matched titles* (with
their tiny cover links) join your shelf — and even that stays local-first.

### Deletion is real
- **Delete account** (your own profile): one request wipes profile, shelf, and
  every like given and received (counters fixed up in a transaction), then the
  client removes every local key. The username becomes free again.
- **Owner moderation**: you can remove any non-owner profile the same way.
- Clearing site data in the browser removes the device copies instantly.

### Security measures
- Passwords: **scrypt** (16-byte random salt, 32-byte key, `timingSafeEqual`).
- Sessions: HMAC-SHA256-signed tokens with a 30-day expiry — a token can't be
  forged or altered without the server secret (`AUTH_SECRET` env var).
- Cookie: `httpOnly`, `sameSite=lax` (+ Bearer-header fallback for embedded
  browsers).
- All library/profile input is validated and clamped server-side (IDs
  format-checked, strings length-capped, ratings clamped, statuses whitelisted,
  500-item cap) — no matter what a modified client sends.
- The cover relay is **allow-listed** to the three manga CDNs, so it can never
  be abused as an open proxy.
- Owner-only actions are enforced server-side (not just hidden in the UI).
- Upstream requests all have 9–15s timeouts, so a slow source can't hang the site.

---

## 8. Running the site yourself

The zip (`BatoReads-website.zip`) contains the complete source. Requirements:
**Node.js 20+** or **Bun 1.1+**.

```bash
# 1. install dependencies
bun install            # or: npm install

# 2. configure environment
cp .env.example .env
#    → set AUTH_SECRET to any long random string (e.g. output of `openssl rand -hex 32`)
#    → DATABASE_URL already points at db/custom.db (created next step)

# 3. create the database tables
bun run db:push        # or: npx prisma db push

# 4. (optional) seed the owner account + demo community
bun scripts/seed.mts   # creates owner "oscar" — password set inside the script
bun scripts/seed.ts    # demo readers + likes so Discover/Rankings feel alive

# 5. run
bun run dev            # or: npm run dev   → http://localhost:3000
```

Production: `bun run build && bun run start` (or `npm run build && npm run start`).
Deploy like any Next.js app (Vercel, a VPS with Node, Docker…); SQLite needs a
persistent disk, or swap `provider = "sqlite"` in `prisma/schema.prisma` to
Postgres/MySQL and change `DATABASE_URL`.

**Making yourself the owner:** the owner is simply the user with `isAdmin = 1`.
Either use the provided seed script (which creates `oscar` as admin — change
the password inside it first), or sign up normally and then run:
`sqlite3 db/custom.db "UPDATE User SET isAdmin=1 WHERE username='yourname';"`

> ⚠️ If you deploy publicly: change the owner password from the seeded default,
> and set a strong `AUTH_SECRET`.

---

## 9. Credits & external services

- **Manga data, covers & descriptions** stream live from
  [MangaDex](https://mangadex.org), [AniList](https://anilist.co) and
  [Kitsu](https://kitsu.io) via their free public APIs. BatoReads is not
  affiliated with any of them, and hosts no manga content.
- **UI kit:** shadcn/ui (Radix UI) · **Icons:** Lucide · **Toasts:** Sonner ·
  **Framework:** Next.js 16 / React 19 · **Database:** Prisma + SQLite.
- Curated by Oscar ([@batoreads](https://instagram.com/batoreads)).

*Documentation generated November 2026 — covers the app version in
`BatoReads-website.zip`.*
