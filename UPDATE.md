# Updating BatoReads Without Losing Anything

This is the operating manual for changing the site over time: deploying new
code, adding features, editing the database schema — **without wiping user
data and without breaking the live site**. Read the two rules below and you
already know 90% of it.

---

## The one mental model

**Code and data live in different places, and updates only ever touch code.**

| Where you run it | Code lives in | User data lives in | An update… |
|---|---|---|---|
| **Vercel** | redeployed from git | your Neon/Supabase **Postgres** (external service) | …never touches the database |
| **Docker** | new image build | the **`/data` volume** (`custom.db`) | …replaces `/app`, volume untouched |
| **VPS / bare metal** | the project folder | the **`db/custom.db` file** | …must not overwrite that file |

Because of this separation, shipping a new version of the site is already
non-destructive by design: Vercel redeploys code only, Docker images never
write into a mounted volume unless your `CMD` says so, and a zip extract only
hurts if it clobbers `db/custom.db` (how to avoid that: §3).

---

## The two golden rules

1. **Back up before you change the schema.** One command: `npm run db:backup`
   (or `node scripts/backup.mjs`). It snapshots the database into
   `backups/batoreads-<timestamp>.db` and keeps the newest 10. Postgres users
   get the exact `pg_dump` command printed instead. Takes two seconds; makes
   every mistake reversible.

2. **Additive schema changes are safe; destructive ones require intent.**
   - ✅ **Safe** (no data lost, `prisma db push` just does it): adding a new
     model, adding a new column, adding an index or a unique constraint,
     making a column *optional*.
   - ⚠️ **Refused by default** (`prisma db push` stops and explains): dropping
     a column/table, making a column required without a default, renaming a
     field. Prisma treats a rename as drop + add — **the data in that column
     would be deleted.** If you truly want that, the command is
     `npm run db:push:force` — the name is ugly on purpose. To *keep* data
     through a rename: add the new column, copy the data across
     (`npx prisma studio` or a small script), then remove the old one in a
     later push.

Everything else — deploying new code, UI changes, new pages, new API routes,
dependency updates — doesn't need any of this. Just ship it.

---

## 1. Deploying a new version of the site (no schema change)

**Vercel:** push/commit to the connected git branch (or redeploy from the
dashboard). The build applies the schema with `prisma db push`, which is a
no-op when in sync. Nothing else to do — accounts, shelves and likes are in
your Postgres and were never in the build's reach.

**Docker:** rebuild the image and restart the container. The first-boot copy
of the bundled database only happens when `/data/custom.db` doesn't exist, so
your volume — with all real user data — is never overwritten:

```bash
docker build -t batoreads .
docker stop batoreads && docker rm batoreads
docker run -d --name batoreads -v batoreads-data:/data \
  -e AUTH_SECRET="…" -p 3000:3000 batoreads
```

**VPS / bare metal / `npm start`:**

```bash
npm run db:backup                  # cheap insurance, every single time
# put the new code in place (git pull, or unzip the new zip NEXT TO it)
npm install                        # if dependencies changed
npx prisma generate                # if the Prisma client changed
npm run build && npm start         # or your process manager's restart
```

When the new code arrives as a **zip**, never extract it directly over a
running install — it contains a fresh demo `db/custom.db` that would land on
top of yours. Extract into a new folder, then bring your database over:

```bash
unzip BatoReads-website-v2.zip -d batoreads-v2
cp batoreads/backups/<latest>.db batoreads-v2/db/custom.db   # or your live db file
```

---

## 2. Adding a feature that needs a new database field

The exact sequence — this is the "add a feature" recipe:

```bash
# 0. snapshot (rule 1)
npm run db:backup

# 1. describe the change additively in ONE schema file
#    (edit prisma/schema.prisma — keep provider = "sqlite"; hosts that need
#     Postgres get it swapped automatically at build time)
$EDITOR prisma/schema.prisma      # e.g. add:  tagline2 String @default("")

# 2. apply it — additive changes just work, destructive ones are refused
npm run db:push

# 3. regenerate the client (db:push usually does; harmless to repeat)
npx prisma generate

# 4. build the feature itself (UI, API route, …), test locally
npm run dev

# 5. ship it — §1. On Vercel nothing extra: the build re-pushes the schema.
#    On other hosts: npm run db:push once against the live DATABASE_URL:
#    DATABASE_URL="postgresql://…" npm run db:push
```

Both `db:push` commands are the same operation as the one your Vercel build
already runs — that's the point: **the update path and the deploy path are
identical, so it can never drift.**

Re-running the seed is never needed for an update — `scripts/seed.mjs` is
idempotent (it upserts the owner and skips anything that already exists), but
also never required: your users' data is already there and stays there.

---

## 3. Backups & restores

```bash
npm run db:backup            # SQLite: timestamped copy into backups/, keeps newest 10
node scripts/backup.mjs      # same thing
KEEP=30 node scripts/backup.mjs   # keep more
```

**Restore (SQLite / Docker / VPS):** stop the site, copy the backup over the
live file, start again:

```bash
cp backups/batoreads-2026-11-02-14-37-46.db db/custom.db
# Docker: docker cp backups/<file>.db batoreads:/data/custom.db  (container stopped)
```

**Postgres (Vercel/Neon):** `npm run db:backup` prints the exact `pg_dump`
line for your URL; restore with `psql "$DATABASE_URL" -f <dump>.sql`. Neon
also snapshots branches from its dashboard with one click.

**Offsite:** the `backups/` folder is plain files — sync it anywhere
(`scp`, `rclone`, a cron job: `0 3 * * * cd /srv/batoreads && npm run db:backup`).

---

## 4. What *not* to do

- ✗ Don't run `db:push:force` to "get past the error" without reading what it
  wants to drop — that flag is the only command in the project that can
  destroy existing data.
- ✗ Don't delete `db/custom.db` (or the `/data` volume) to "fix" anything —
  that file *is* everyone's accounts. `db:push` recreates missing tables, not
  missing rows.
- ✗ Don't extract a new release zip over a live install (§1 — it carries a
  fresh demo database).
- ✗ Don't switch `prisma/schema.prisma` to `provider = "postgresql"` in the
  repo — the build script manages that swap; committing it breaks local dev.
- ✗ Don't run two processes against one SQLite file on different machines
  (a network drive is not a database server). One host, one file — or move
  to Postgres and set `DATABASE_URL` (§5).

## 5. Growing past SQLite (optional, later)

If the site ever outgrows a single disk (multiple instances, zero-downtime
deploys on a VPS, …), the app already speaks Postgres — it's the same code
Vercel runs. Create a Postgres (Neon/Supabase/self-hosted), then:

```bash
DATABASE_URL="postgresql://…" npm run db:push     # creates the schema there
DATABASE_URL="postgresql://…" node scripts/seed.mjs   # optional demo content
# then set DATABASE_URL in the environment and restart — that's the whole migration
```

SQLite → Postgres is a re-seed, not a data migration — fine while you're the
only user; if you already have community data you care about, export/import
the three tables (`User`, `Item`, `Like`) first (e.g. via `prisma studio` or
a small script — the schema is tiny on purpose).

---

## Quick reference — the scripts

| Command | What it does | Can it lose data? |
|---|---|---|
| `npm run db:push` | applies schema changes | No — refuses destructive ones |
| `npm run db:push:force` | applies *any* schema change | **Yes — only you decide to run it** |
| `npm run db:backup` | timestamped snapshot | No (writes to `backups/` only) |
| `npm run db:generate` | regenerates the Prisma client | No |
| `npm run db:studio` | visual data browser | Edits data if you edit data |
| `npm run seed` | (re)adds demo content | No — idempotent, skips existing |
| `npm run sim` | 50-agent load/smoke test | No — self-cleaning |

*Environment variables: `DATABASE_URL` (where the data is), `AUTH_SECRET`
(signs sessions — see DEPLOY.md), `SEED_PASSWORD` (owner password on first
seed).*
