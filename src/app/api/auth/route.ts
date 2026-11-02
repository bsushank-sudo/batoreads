import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { clearSession, getSessionUser, hashPassword, setSession, verifyPassword } from "@/lib/auth";
import { handle } from "@/lib/api";

export async function GET(req: Request) {
  return handle(async () => {
    const user = await getSessionUser(req);
    return NextResponse.json({ user: user ? { username: user.username, isAdmin: user.isAdmin } : null });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const action = body.action;
    if (action === "logout") {
      await clearSession();
      return NextResponse.json({ user: null });
    }

    const username = String(body.username ?? "").trim();
    const password = body.password;
    if (!/^[a-z0-9_]{3,20}$/.test(username))
      return NextResponse.json({ error: "Username must be 3-20 characters: lowercase letters, numbers, _" }, { status: 400 });
    if (typeof password !== "string" || password.length < 6)
      return NextResponse.json({ error: "Password must be at least 6 characters" }, { status: 400 });

    if (action === "signup") {
      const taken = await db.user.findUnique({ where: { username } });
      if (taken) return NextResponse.json({ error: "That username is already taken" }, { status: 409 });
      try {
        const user = await db.user.create({ data: { username, password: hashPassword(password) } });
        const token = await setSession(user.id);
        return NextResponse.json({ user: { username: user.username, isAdmin: user.isAdmin }, token });
      } catch {
        return NextResponse.json({ error: "That username is already taken" }, { status: 409 });
      }
    }

    if (action === "login") {
      const user = await db.user.findUnique({ where: { username } });
      if (!user || !verifyPassword(password, user.password))
        return NextResponse.json({ error: "Wrong username or password" }, { status: 401 });
      const token = await setSession(user.id);
      return NextResponse.json({ user: { username: user.username, isAdmin: user.isAdmin }, token });
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  });
}
