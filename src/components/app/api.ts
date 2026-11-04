// Client fetch helper + tiny utilities shared by every view.
import type { LibItem, ListKey, ProfileSummary } from "./types";

export const TOKEN_KEY = "batoreads:token";
export const LIB_KEY = (u: string) => `batoreads:lib:${u}`;
export const LIKED_KEY = (u: string) => `batoreads:liked:${u}`;
export const LEGACY_KEY = (u: string) => `batoreads:${u}`; // pre-community format
// Per-device dismissal of the current announcement banner (stores the
// announcement's updatedAt — a new/replaced announcement shows again).
export const ANNOUNCE_DISMISS_KEY = "batoreads:dismissed-announcement";
// "Hide manga I already have" filter preference on other readers' profiles
// (global — it's a viewing preference, not per-profile data).
export const HIDE_MINE_KEY = "batoreads:hide-mine";

// Attaches the device-local session token (kept in localStorage beside the
// user's lists) so signing in keeps working even in embedded previews where
// cookies sometimes get dropped.
export async function api(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init?.body) headers.set("Content-Type", "application/json");
  return fetch(path, { ...init, headers });
}

/** Fetch the community directory with built-in failover.
 *
 * Primary: /api/profiles. Mirror: /api/directory — an identical, independent
 * endpoint added after the production 405 incident (see
 * src/app/api/directory/route.ts). A 404/405 from one endpoint means its
 * deployed route module is missing or broken — a defect the other endpoint,
 * by construction, cannot share — so we quietly retry there. The memory of
 * a broken primary lasts only the current page session: every fresh visit
 * re-checks the primary first, so a repaired endpoint is picked up
 * immediately and a broken one costs at most one wasted request per visit.
 * Any other status (503 database outage, 500…) is a real server-side answer
 * for the whole deployment and is returned as-is. Returns null only for
 * network-level failures.
 */
let directoryPrimaryBroken = false; // in-session only, see above

export async function fetchDirectory(query: string): Promise<Response | null> {
  const primary = `/api/profiles${query}`;
  const mirror = `/api/directory${query}`;
  const order = directoryPrimaryBroken ? [mirror, primary] : [primary, mirror];
  let last: Response | null = null;
  for (const path of order) {
    let r: Response;
    try {
      r = await api(path);
    } catch {
      return null; // network-level failure — caller reports "network error"
    }
    last = r;
    if (r.ok) {
      if (path === primary) directoryPrimaryBroken = false; // healed
      return r;
    }
    if (r.status !== 404 && r.status !== 405) return r;
    // this endpoint is broken in this deployment — remember it (if primary)
    // and quietly try the other one
    if (path === primary) directoryPrimaryBroken = true;
  }
  return last; // both endpoints broken — surface the host's answer
}

/** One reader's full profile payload (GET /api/profiles/<u> shape).
 *  `error` is present exactly when the server answered with a problem — the
 *  profile view checks it first, same contract the raw fetch had. */
export type ProfilePayload = { profile: ProfileSummary; items: LibItem[]; error?: string };

/** Read a response and decide what kind of answer it is.
 *
 *  - ok:            the module answered 200 — `body` is its parsed JSON.
 *  - answered:      the module genuinely replied — 401 "Sign in to like
 *                   shelves", 404 {error:"No reader with that username"}, a
 *                   503 database outage… `error` is its message.
 *  - broken:        the deployed route module itself is missing or wrong —
 *                   a 405 (module exports no handler for the method) or a
 *                   bare 404 (route folder absent; the built-in 404 carries
 *                   no JSON error). That is the fingerprint of the production
 *                   incidents, and the caller quietly retries at the mirror.
 *
 *  Consumes the body — callers work from the returned fields only. */
type Answer =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; answered: true; error: string }
  | { ok: false; answered: false };

async function probe(path: string, init?: RequestInit): Promise<Answer | null> {
  let r: Response;
  try {
    r = await api(path, init);
  } catch {
    return null; // network-level failure — caller reports "network error"
  }
  const body = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  const error = body && typeof body.error === "string" ? body.error : null;
  if (r.ok) return { ok: true, body: (body as Record<string, unknown>) ?? {} };
  // 405 = the deployed module has no handler for this method; 404 with no
  // JSON error = the route folder itself is missing. Both mean the path's
  // deployed code is broken *in this deployment* — anything else (401, 400,
  // a JSON 404, 500, 503…) is a real answer for the whole deployment.
  const broken = r.status === 405 || (r.status === 404 && !error);
  return broken
    ? { ok: false, answered: false }
    : { ok: false, answered: true, error: error ?? `The server couldn't answer right now (${r.status})` };
}

/** GET one reader's full profile with the same failover as the directory.
 *
 * Primary: /api/profiles/<username>; mirror: /api/directory/<username> — the
 * identical, self-contained endpoint added when a deployment broke the
 * modules under /api/profiles and every "open a profile" landed on the Try
  * again screen (see src/app/api/directory/[username]/route.ts). Resolves
 * with the payload — or the server's error message — and rejects only on
 * network-level failures. As with fetchDirectory, a broken primary is
 * remembered only for this page session, so a repair is picked up on the
 * next visit and a broken primary costs at most one wasted request. */
let profileGetBroken = false; // in-session only, see above

export async function fetchProfile(username: string): Promise<ProfilePayload> {
  const primary = `/api/profiles/${encodeURIComponent(username)}`;
  const mirror = `/api/directory/${encodeURIComponent(username)}`;
  const order = profileGetBroken ? [mirror, primary] : [primary, mirror];
  for (const path of order) {
    const a = await probe(path);
    if (a === null) throw new Error("network");
    if (a.ok) {
      if (path === primary) profileGetBroken = false; // healed
      return a.body as unknown as ProfilePayload;
    }
    if (a.answered) return { error: a.error };
    if (path === primary) profileGetBroken = true; // broken — quietly try the mirror
  }
  return { error: "Profiles can't be opened in this deployment right now — open /api/health in a new tab for details" };
}

/** POST a like / unlike with the same failover. Resolves { liked, likes } on
 *  success and rejects with the server's error message otherwise — the
 *  caller's optimistic state rolls back either way. */
let likePostBroken = false; // in-session only, see fetchProfile

export async function postLike(username: string): Promise<{ liked: boolean; likes: number }> {
  const primary = `/api/profiles/${encodeURIComponent(username)}/like`;
  const mirror = `/api/directory/${encodeURIComponent(username)}/like`;
  const order = likePostBroken ? [mirror, primary] : [primary, mirror];
  for (const path of order) {
    const a = await probe(path, { method: "POST" });
    if (a === null) throw new Error("Couldn't reach the server — try again");
    if (a.ok) {
      if (path === primary) likePostBroken = false; // healed
      return a.body as unknown as { liked: boolean; likes: number };
    }
    if (a.answered) throw new Error(a.error);
    if (path === primary) likePostBroken = true; // broken — quietly try the mirror
  }
  throw new Error("Couldn't reach the server — try again");
}

/** Owner moderation: DELETE a profile with the same failover. Resolves on
 *  success, rejects with the server's error message otherwise. */
let profileDeleteBroken = false; // in-session only, see fetchProfile

export async function deleteProfile(username: string): Promise<void> {
  const primary = `/api/profiles/${encodeURIComponent(username)}`;
  const mirror = `/api/directory/${encodeURIComponent(username)}`;
  const order = profileDeleteBroken ? [mirror, primary] : [primary, mirror];
  for (const path of order) {
    const a = await probe(path, { method: "DELETE" });
    if (a === null) throw new Error("Couldn't remove that profile — try again");
    if (a.ok) {
      if (path === primary) profileDeleteBroken = false; // healed
      return;
    }
    if (a.answered) throw new Error(a.error);
    if (path === primary) profileDeleteBroken = true; // broken — quietly try the mirror
  }
  throw new Error("Couldn't remove that profile — try again");
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

/** Server DTO (ISO addedAt) -> client LibItem (epoch ms). */
export function fromDTO(d: { id: string; title: string; cover: string | null; year: number | null; mstatus: string | null; status: string; rating: number | null; genres?: string[]; addedAt: string }): LibItem {
  return {
    id: d.id, title: d.title, cover: d.cover, year: d.year, mstatus: d.mstatus,
    status: d.status as ListKey, rating: d.rating, addedAt: new Date(d.addedAt).getTime(),
    // An empty server list is treated as "not resolved yet": the device copy
    // is the master, and a [] that came from a never-backfilled mirror (or a
    // brand-new device restore) should be looked up again, not trusted as a
    // final "no genres". Genuinely-empty results land in the device copy as
    // [] and are never re-asked.
    genres: d.genres && d.genres.length ? d.genres : undefined,
  };
}

export const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Same-title check for cross-source dedupe: the same manga can sit on a shelf
 * under different source ids (MangaDex uuid vs "anilist:123" vs "kitsu:456"),
 * so identity = normalised title, tightened by year when both sides know it.
 * Used by the add-dialog duplicate guard and the profile "hide mine" filter.
 */
export const sameTitle = (
  a: { title: string; year?: number | null },
  b: { title: string; year?: number | null },
) => norm(a.title) === norm(b.title) && (a.year == null || b.year == null || a.year === b.year);

/** Everything a viewer owns, as O(1) lookup keys: exact ids + normalised titles. */
export const mineKeys = (my: { id: string; title: string }[]) => {
  const ids = new Set<string>();
  for (const i of my) {
    ids.add(i.id);
    const t = norm(i.title);
    if (t) ids.add(t);
  }
  return ids;
};
