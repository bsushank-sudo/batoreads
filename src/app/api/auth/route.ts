import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clearSession, getSessionUser, hashPassword, setSession, verifyPassword } from "@/lib/auth";
import { getRole, RESERVED_USERNAMES } from "@/lib/roles";
import { handle } from "@/lib/api";

const publicUser = (u: { username: string; isAdmin: boolean; role: string }) => ({
  username: u.username,
  isAdmin: u.isAdmin,
  role: getRole(u),
});

export async function GET(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    return NextResponse.json({ user: user ? publicUser(user) : null });
  }, "auth");
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const action = body.action;
    if (action === "logout") {
      await clearSession();
      return NextResponse.json({ user: null });
    }

    // Normalise before anything else: usernames are case-insensitive in
    // spirit ("Oscar" and "oscar" must never coexist), so every lookup uses
    // the lowercased form. The regex also rejects uppercase outright; both
    // layers together make a case collision structurally impossible.
    const username = String(body.username ?? "").trim().toLowerCase();
    const password = body.password;
    if (!/^[a-z0-9_]{3,20}$/.test(username))
      return NextResponse.json({ error: "Username must be 3-20 characters: lowercase letters, numbers, _" }, { status: 400 });
    if (typeof password !== "string" || password.length < 6)
      return NextResponse.json({ error: "Password must be at least 6 characters" }, { status: 400 });

    if (action === "signup") {
      if (RESERVED_USERNAMES.has(username))
        return NextResponse.json({ error: "That username is reserved — pick another one" }, { status: 403 });
      // findUnique is already case-exact, and username is lowercased above;
      // existing accounts are all lowercase, so this single check is complete.
      const taken = await db.user.findUnique({ where: { username } });
      if (taken) return NextResponse.json({ error: "That username is already taken" }, { status: 409 });
      try {
        const user = await db.user.create({ data: { username, password: hashPassword(password) } });
        const token = await setSession(user.id);
        return NextResponse.json({ user: publicUser(user), token });
      } catch {
        return NextResponse.json({ error: "That username is already taken" }, { status: 409 });
      }
    }

    if (action === "login") {
      const user = await db.user.findUnique({ where: { username } });
      if (!user || !verifyPassword(password, user.password))
        return NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
      const token = await setSession(user.id);
      return NextResponse.json({ user: publicUser(user), token });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }, "auth");
}
