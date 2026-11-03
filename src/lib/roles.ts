// Role model — ONE place that decides what a user is allowed to do.
//
// There is exactly one owner (isAdmin = true, @oscar). Moderators are
// users with role = "moderator": they can flag profiles for the owner and
// nothing else. Everyone else is a normal user. The role is ALWAYS read from
// the database via getSessionUser() — never trusted from the client.
import { db } from "@/lib/db";

export type Role = "owner" | "moderator" | "user";

/** The single source of truth for what a session may do. */
export function getRole(user: { isAdmin: boolean; role?: string | null } | null | undefined): Role {
  if (!user) return "user";
  if (user.isAdmin) return "owner"; // isAdmin = the one owner account, unchanged
  return user.role === "moderator" ? "moderator" : "user";
}

/** Usernames nobody may register (impersonation risk). The real owner already
 *  exists, so these are plain blocked at signup. */
export const RESERVED_USERNAMES = new Set([
  "admin", "owner", "moderator", "mod", "support", "batoreads", "oscar",
]);

/** Short audit-trail entry: who did what to whom. Kept minimal on purpose —
 *  ids (resolved to usernames via the actor relation), an action key, one
 *  detail line, a timestamp. */
export async function logModAction(
  actorId: number,
  action: string,
  targetUsername: string,
  detail?: string,
) {
  await db.modAction.create({
    data: { actorId, action, targetUsername, detail: detail?.slice(0, 200) },
  });
}
