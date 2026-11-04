// Client fetch helper + tiny utilities shared by every view.
import type { LibItem, ListKey } from "./types";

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
