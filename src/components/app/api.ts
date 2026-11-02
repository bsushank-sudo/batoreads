// Client fetch helper + tiny utilities shared by every view.
import type { LibItem, ListKey } from "./types";

export const TOKEN_KEY = "batoreads:token";
export const LIB_KEY = (u: string) => `batoreads:lib:${u}`;
export const LIKED_KEY = (u: string) => `batoreads:liked:${u}`;
export const LEGACY_KEY = (u: string) => `batoreads:${u}`; // pre-community format
// Per-device dismissal of the current announcement banner (stores the
// announcement's updatedAt — a new/replaced announcement shows again).
export const ANNOUNCE_DISMISS_KEY = "batoreads:dismissed-announcement";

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
export function fromDTO(d: { id: string; title: string; cover: string | null; year: number | null; mstatus: string | null; status: string; rating: number | null; addedAt: string }): LibItem {
  return {
    id: d.id, title: d.title, cover: d.cover, year: d.year, mstatus: d.mstatus,
    status: d.status as ListKey, rating: d.rating, addedAt: new Date(d.addedAt).getTime(),
  };
}

export const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
