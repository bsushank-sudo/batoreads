# AI Update Guide — BatoReads

*Operating instructions for an AI coding assistant (Z.ai, Claude Code, Cursor,
…) asked to change, extend or repair this website. Follow this document and
updates stay safe: no user data lost, no live site broken.*

**Read this first, then `WEBSITE-GUIDE.md` for the full architecture picture.**

---

## 0. The contract, in one paragraph

BatoReads is a Next.js 16 App Router site (single route `/`), Tailwind 4 +
shadcn/ui, Prisma over SQLite (dev) / Postgres (Vercel). User data = the
database (`User`/`Item`/`Like`/`Announcement` tables) + each reader's
localStorage copy. **Updates must be additive and non-destructive: never
delete or reseed the live database, never run destructive Prisma commands, and
never ship code you haven't verified in the browser on mobile AND desktop
widths.**

---

## 1. Golden rules (breaking any of these = failed update)

1. **Never touch `db/custom.db` content to "fix" things.** That file (or the
   Postgres behind `DATABASE_URL`) *is* everyone's accounts. `prisma db push`
   recreates missing *tables*, never missing *rows*.
2. **Never run `db:push:force`** (`prisma db push --accept-data-loss`) unless
   the human explicitly confirmed they accept the data loss it names. It is
   the only command in the repo that can destroy existing data.
3. **Schema changes must be additive** — new models, new optional columns, new
   indexes are safe and just work with `npm run db:push`. Renames are
   drop+add in disguise (data loss) and get refused for a reason.
4. **Keep `provider = "sqlite"` in `prisma/schema.prisma`.** The Vercel build
   (`scripts/build.mjs`) swaps it to Postgres automatically; committing the
   swapped version breaks local dev.
5. **One route only.** Everything is view-switching inside `src/app/page.tsx`
   + global dialogs. Don't add pages/routes without an explicit user request.
6. **No blue/indigo.** The palette is zinc + orange (brand) + amber/rose/
   emerald accents. Match existing styling patterns.
7. **Verify before you claim done:** lint passes, `npm run dev` serves cleanly
   (no console errors), and you actually exercised the change in a browser at
   ~390px **and** ~1280px. Use a headless browser if you have one.
8. **Privacy claims are load-bearing.** Don't add analytics, trackers,
   third-party scripts, email fields, or anything that stores personal data.
   The copy promises: no email, no trackers, device-local library, delete =
   gone. Keep every word true.
9. **Don't ship sandbox tooling.** `z-ai-web-dev-sdk`, dev logs, test scripts
   etc. are dev-environment only — the release zip builder excludes them; keep
   it that way (see §6).
10. **Read `UPDATE-POSTMORTEM.md` before shipping any update.** Five Nov 2026
    incidents (all in the profiles/community routes) came from updates being
    transferred file-by-file into GitHub — crossed `route.ts` twins, stale
    leftovers, partial pastes. Non-negotiables from it: transfer **whole
    folders** (delete-then-copy for `src/app/api/**`), keep the mirror routes
    under `src/app/api/directory/**` fully self-contained, read route params
    only via `routeParam()` (never destructure `params`, never add
    `force-dynamic` to `[username]` routes), and after the human pushes,
    verify the build stamp + route fingerprints in `/api/health` before
    calling the update done.

---

## 2. Standard update workflow

```
1. READ       WEBSITE-GUIDE.md → this file → the specific files you'll touch.
2. PLAN       Say what you'll change and why before editing.
3. BACKUP     If touching anything DB-related:  npm run db:backup
4. CODE       Frontend first (user sees the result), then API/lib changes.
              Keep components in src/components/app/, primitives in ui/.
5. SCHEMA     Only if needed, additively: edit prisma/schema.prisma, then
              npm run db:push   (auto-regenerates the client).
6. VERIFY     npm run lint  →  browser test mobile (≈390px) + desktop
              (≈1280px): the changed flow end-to-end, console clean,
              no horizontal overflow (check document.scrollWidth ===
              innerWidth), footer still pinned to bottom, bottom tab bar
              still reachable on phones.
7. COMMIT     Small, described commits. The release zip is built from the
              committed state — uncommitted work does not ship.
8. HAND OFF   Tell the user exactly: what changed, which files, how to deploy
              (see DEPLOY-UPDATES.md), and whether a `db:push` is needed on
              the host.
```

### Dev environment specifics (Z.ai sandbox)

- Dev server: `npm run dev` (or `bun run dev`) on **port 3000**, logs tee'd to
  `dev.log` — read the tail of `dev.log` after changes.
- Never `npm run build` inside the sandbox preview environment; lint + dev
  server + browser verification is the loop.
- If you add a mini-service or anything on another port, it never ships —
  production is a single Next.js app.

---

## 3. Where to make which change (hotspot map)

| Task | Touch |
|---|---|
| Any UI the user sees | `src/components/app/*.tsx` (view components + dialogs) |
| Shared UI pieces (cover, avatar, stars, card) | `src/components/app/bits.tsx` |
| Global state / cross-view behaviour | `src/components/app/ctx.tsx` + the provider wiring in `src/app/page.tsx` |
| An API endpoint | `src/app/api/<name>/route.ts` (new folder = new endpoint) |
| Data model | `prisma/schema.prisma` (additive!) → `npm run db:push` |
| Auth/session | `src/lib/auth.ts` + `src/app/api/auth/route.ts` |
| Manga sources (search/detail data) | `src/lib/sources.ts` (+ `mangadex.ts`, `api.ts`) |
| Styling tokens / global CSS | `src/app/globals.css` |
| Page metadata, fonts, viewport | `src/app/layout.tsx` |
| Seed / demo data | `scripts/seed.mjs` (idempotent — safe to re-run) |
| Release packaging | `scripts/build-zip.mjs` |

---

## 4. Mobile rules (this site is used on phones — a lot)

- Bottom **tab bar** (`MobileTabBar` in `page.tsx`) is fixed; page bottom
  padding (`pb-[calc(3.5rem+env(safe-area-inset-bottom))]`) and the sonner
  toast offset rule in `globals.css` exist to clear it — don't remove either.
- `viewport-fit=cover` in `layout.tsx` is what makes `env(safe-area-inset-*)`
  real on iPhones. Keep it.
- Inputs must render ≥ 16px on touch devices (the `@media (pointer: coarse)`
  rule in `globals.css`) or iOS zoom-jolts on focus. New inputs inherit this —
  don't bypass it with inline font sizes.
- Grid cards in flex/grid rows: keep `min-w-0` on the flexible middle child so
  truncation works (missing it caused a real 320px overflow once).
- Test new layouts at **320px** (iPhone SE), not just 390px. Check
  `document.documentElement.scrollWidth <= innerWidth` after every view.

---

## 5. Database safety cheat-sheet

```bash
npm run db:backup        # BEFORE any schema work — timestamped snapshot
npm run db:push          # apply additive schema changes (refuses destructive)
npm run db:push:force    # ☠ only with explicit human confirmation
npm run db:generate      # regenerate client (push usually does it)
npm run db:studio        # browse data; edits are real edits — careful
npm run seed             # idempotent demo content; never wipes
```

- Adding a model/column/index/optional field → `db:push`, done.
- "Renaming" a field → add new column, copy data (small script / studio),
  remove old column in a **later** push. Two steps, zero loss.
- Production (Vercel/Postgres): the build runs `db push` automatically on
  deploy; for other hosts run `DATABASE_URL="postgresql://…" npm run db:push`
  once against the live DB.
- Postgres backup: `npm run db:backup` prints the exact `pg_dump` line.

---

## 6. Building the release zip

```bash
node scripts/build-zip.mjs     # → download/BatoReads-website.zip
```

It stages **the committed git state** (`git archive HEAD`), swaps the start
script to plain node, drops the sandbox SDK dependency, writes a production
`.gitignore`, bundles the demo-seeded `db/custom.db`, strips the tracked
`download/` deliverables folder back out, and zips. Consequences:
**commit first**, and never add files to `download/` by hand — the script
rebuilds the zip from scratch.

> **Why `download/` is git-tracked at all:** so the deliverables (release
> zip, guides zip, promo reel, guide copies) stay visible in sandbox file
> views that hide ignored paths. The builder removes the folder from the
> staged tree before zipping, so the release zip never contains itself.
> After rebuilding the zip, `git add download/ && git commit` the new
> deliverables so the visible copies stay current.

---

## 7. Things that have bitten before (learn from these)

- `zip -r` into an existing zip **merges** old files — the builder deletes the
  old zip first; keep that behaviour.
- Relative SQLite `DATABASE_URL` resolves against `prisma/schema.prisma`, not
  the repo root → use `file:../db/custom.db`.
- Missing `AUTH_SECRET` on a deployed host → old tokens invalid / fallback
  secret in use; `/api/health` reports it. Set the env var and sessions are
  stable.
- Sonner toasts overlapping the mobile tab bar → the `--offset-bottom` media
  query in `globals.css` fixes it; don't "clean it up".
- Announcement banner is a **singleton row** — publish = upsert. Don't insert
  a second row; the UI assumes exactly one.
- Optimistic like-toggle state chains through refs (`likedRef`) — consecutive
  taps must reuse the ref, not stale state.
- `Avatar`/`Cover` and other shared pieces live in `bits.tsx`; extending them
  with a `className` prop is fine, duplicating them is not.
- **Bulk lookups must be batched.** A 471-title MAL import once fired 471
  single-title `/api/search` calls — MangaDex's burst limit plus AniList's
  ~90 req/min cap throttled it silent at ~260 matched. The fix: exact
  `POST /api/import` batches of 25 (AniList `Page.media(idMal_in:)` — note
  `idMal_in`, NOT aliased root `Media(idMal:)` queries, which 404 and null
  the whole batch when one id is unknown), title-search only as fallback,
  plus retry passes. Any feature that resolves many titles at once must
  respect this pattern.
- **Hash-history engine (page.tsx):** every view/dialog state maps to a hash
  (`#home #discover #rankings #mylib #profile/<u> #m/<id> #add`) so browser
  Back/Forward and deep links work without adding routes. Rules: UI navigation
  `pushState`s; `popstate` applies (raw setters, never re-push); closing a
  dialog we pushed calls `history.back()`, but a **deep-linked** dialog hash
  `replaceState`s to a view hash instead (so Back doesn't strand the user);
  `suppressDialogClose` guards the one place that opens a hash-less dialog
  right after a programmatic back() (guest Sign-in inside the Add dialog).
  New dialogs routed the same way must follow this pattern or Back breaks.
- **Cross-source identity:** the same manga can arrive as a MangaDex uuid,
  `anilist:N` or `kitsu:N`. Duplicate checks (`findByCard` in page.tsx,
  `hasIt` in add.tsx, the profile "hide mine" filter) match by id OR by
  `norm(title)` (+year when both sides have it — see `sameTitle` in
  `src/components/app/api.ts`). Never add by raw id only.

---

## 8. Definition of done for any update

- [ ] `npm run lint` clean
- [ ] Dev server serves `/` with zero console errors
- [ ] Changed flow exercised in-browser on mobile (390px) **and** desktop
- [ ] No horizontal overflow at 320px on every touched view
- [ ] Footer pinned to bottom; tab bar clear of content and toasts on mobile
- [ ] If schema changed: `db:backup` was taken, change is additive, `db:push`
      ran locally, and the hand-off tells the user what happens on deploy
- [ ] Work is committed (the zip ships only committed state)
- [ ] Hand-off message lists: what changed, files touched, deploy steps
      (DEPLOY-UPDATES.md), any new env vars or host-side `db:push` needed
