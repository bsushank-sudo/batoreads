# BatoReads — How Public Profiles Work Without Collecting Private Data

> The one-page answer to: *"You display user profiles — doesn't that mean
> you're taking people's private data?"*
>
> **No.** A BatoReads profile is not an identity dossier. It is a bookshelf
> with a nickname on it. Here is exactly how that works, piece by piece.

---

## 1. The design decision

Most "profile" features on the web work like this: the site asks you for
personal information (email, name, birthday, phone), stores it, and then
shows *some of it* back to you and other people. Your private data sits in a
database, and the site promises to be careful with it.

BatoReads was designed the opposite way, around one rule:

> **Never collect anything private in the first place — then there is
> nothing private that could leak, be sold, or be breached.**

Everything a profile needs is either (a) a pseudonym the user chose, or
(b) the public book list the user *wants* the world to see. That is the
whole profile.

---

## 2. What sign-up asks for (the complete list)

| Field | Required? | Why |
|---|---|---|
| **Username** | Yes — 3–20 chars, lowercase letters/numbers/`_` | The pseudonym. It is the profile's public name by definition. |
| **Password** | Yes — 6+ chars | To log in. Stored only as a **scrypt hash with a per-user random salt** (see §6). |

That's it. **There is no email field, no name field, no age, no location, no
avatar upload, no social login, no "complete your profile" flow** — not
because those fields are hidden, but because they don't exist in the database
schema at all (`prisma/schema.prisma`, `User` model: `username`, `password`,
`isAdmin`, `tagline`, `accent`, `likes`, `createdAt`).

A site cannot leak, subpoena, or monetise data it never has.

---

## 3. What a profile page actually displays — and where each piece comes from

When you open `/reader/@yumi`, every visible element comes from one of three
places:

| Displayed on the profile | Source | Private? |
|---|---|---|
| Username | The pseudonym chosen at sign-up | No — chosen to be public |
| Tagline (e.g. *"slice-of-life enjoyer"*) | Optional one-liner the user typed themselves, 0–200 chars, default empty | No — user-authored, shown deliberately |
| Accent colour (profile theme) | One of 8 fixed preset colours the user picked | No |
| Book covers | **Never stored by BatoReads.** The database keeps only a *URL string*; the image itself streams live through `/api/cover`, a relay restricted to the three public manga CDNs (MangaDex / AniList / Kitsu). The relay keeps no logs and saves nothing. | No — public catalogue artwork |
| Book titles, years, status (Reading / Planned / Completed), 0–10 rating | The user's own shelf — **the entire point** of a public shelf site. Tiny text rows (a few hundred bytes each), capped at 500 titles. | No — shared intentionally |
| Like count, join month, item count | Derived counters on the above rows | No |

What you will **never** see on a profile — because it does not exist
anywhere in the system: real name, email, contact info, age, gender,
location, IP address, device fingerprint, browsing history, "last online",
follower graphs, ad profile, or any imported personal document. (MyAnimeList
import files, if a user uses that feature, are parsed **100% in the browser**
with `FileReader` + `DOMParser` — the file never leaves the user's device;
only matched titles join the shelf.)

---

## 4. "Public by default" is the product — and it's honest about it

A shelf you can't show anyone is just a private list. BatoReads' community
features (Discover, Rankings, liking shelves) only make sense if shelves are
shareable. So instead of a fake "privacy" toggle that quietly stores your
data anyway, the deal is stated up front in the sign-up dialog and in the
site footer:

- The shelf is public the moment you add books to it.
- If you never sign in, **nothing about you is stored anywhere** (guests can
  browse, search, and read everything without an account).
- Pseudonymity is built in: there is no mechanism linking a username to a
  human. The site cannot answer "who is behind @yumi?" — it has no idea.

If a user wants a shelf that reflects their real tastes under their real
name, that's their choice to make **on their own profile content** (e.g.
using a recognizable username) — the site never asks for or confirms any
real-world identity.

---

## 5. Where data physically lives (the full map)

**On the server — one SQLite file (`db/custom.db`), all of it "tiny text rows":**
- username
- scrypt password hash (salted; the plain password is never stored or logged)
- shelf rows: manga ID string + title + cover **URL** + year + status + rating + added-date
- tagline + accent colour choice
- likes between accounts (just two user IDs per row)
- the owner's announcement banner (one row)
- **moderation records** (added Nov 2026): when a moderator flags a profile,
  the server stores the flagged username/ID, the flagging moderator's
  username/ID, a short reason (≤300 chars) and timestamps — nothing else.
  A short owner-action log (who did what to whom, when) and one-shot neutral
  notices ("a manga was removed…", no reason, no names) use the same
  username/ID + timestamp shape. No emails, IPs or device data exist in any
  of these rows because none are ever collected.

**On the visitor's own device (localStorage, a few KB, deletable any time):**
- the user's session token (so they stay signed in)
- their library mirror + liked list (so the shelf loads instantly for them)
- whether they dismissed the current announcement banner

**Nowhere, in either place:** emails, IPs, trackers, analytics, ads, cookies
beyond the single session cookie, or any third-party script. There is no
Google Analytics, no Meta pixel, no session-recording, no email service to
get breached. Search queries are sent to the public manga APIs (MangaDex /
AniList / Kitsu) server-side **with no user identifier attached** — the
upstream sees "someone searched 'Last Game'", not who.

## 6. Security of the little data that does exist

- **Passwords:** scrypt (memory-hard KDF), 16-byte random salt per user,
  constant-time comparison (`timingSafeEqual`).
- **Sessions:** HMAC-SHA256-signed tokens (30-day expiry) — forgeable only
  with the server's `AUTH_SECRET` env var; cookie is `httpOnly` +
  `sameSite=lax`.
- **All input validated server-side:** manga ID format-checked, strings
  length-capped, ratings clamped 0–10, statuses whitelisted, 500-item cap —
  even a modified client can't smuggle anything else in.
- **The cover relay is allow-listed** to exactly three manga CDN prefixes —
  it can never be abused as an open proxy, and it never writes to disk.

## 7. Leaving is as clean as arriving

**Delete account** (in the user's own menu) runs a single database
transaction that wipes the profile, every shelf row, and every like given
and received — then the client erases the device-side keys. The username is
immediately free again. The owner can remove any non-owner profile the same
way (moderation). Because nothing was ever collected beyond §5, "delete
account" really means *gone* — there is no shadow copy, no "anonymised"
residue, no backup of your email (there is no email).

**Moderation, stated honestly:** moderators can flag a profile for the owner
to review (a flagged reader is never told who flagged them or why); the
owner can remove a manga or a whole account that breaks the community
rules. A removed-manga reader sees one short neutral notice on their next
visit — no reason, no names. Every moderation record holds only what §5
lists: usernames/IDs, a short reason, timestamps.

---

## TL;DR

BatoReads displays **bookshelves, not people**. The only "personal data" a
profile contains is the pseudonym its owner typed and the books its owner
added. Everything else on the page is public manga-catalogue metadata
streamed live from public APIs. The site collects no email, no identity, no
behavioural data — so a public profile here exposes exactly what the user
chose to publish, and nothing else.

*For the developer-level details (schema, API surface, exact validation
rules), see `BatoReads-Documentation.md` §7 “Privacy & security model”.*
