import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { db } from "@/lib/db";

const SECRET =
  process.env.AUTH_SECRET ||
  // Production fallback: derive from DATABASE_URL so tokens can never be
  // forged with a publicly-known default (stable across serverless
  // instances). /api/health tells the owner to set AUTH_SECRET properly.
  (process.env.NODE_ENV === "production" && process.env.DATABASE_URL
    ? createHmac("sha256", "batoreads-derived-key").update(process.env.DATABASE_URL).digest("hex")
    : "batoreads-local-secret");
const COOKIE = "br_session";
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

export function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
}

export function verifyPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  const actual = scryptSync(pw, salt, 32);
  // timingSafeEqual throws on length mismatch — guard instead of 500ing
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const sign = (payload: string) => createHmac("sha256", SECRET).update(payload).digest("hex");

export async function setSession(userId: number): Promise<string> {
  const payload = `${userId}.${Date.now() + MONTH_MS}`;
  const token = `${payload}.${sign(payload)}`;
  // Cookie for normal browsers; the same token is also returned to the client,
  // which keeps it in localStorage and sends it as a Bearer header — that way
  // sessions survive embedded previews where cookies can get dropped.
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: MONTH_MS / 1000,
  });
  return token;
}

export async function clearSession() {
  (await cookies()).delete(COOKIE);
}

const readToken = (req?: Request): string => {
  const auth = req?.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7);
  return "";
};

export async function getSessionUser(req?: Request) {
  const token = readToken(req) || (await cookies()).get(COOKIE)?.value || "";
  if (!token) return null;
  const [uid, exp, sig] = token.split(".");
  if (!uid || !exp || !sig || sign(`${uid}.${exp}`) !== sig || +exp < Date.now()) return null;
  return db.user.findUnique({
    where: { id: +uid },
    // role rides along so getRole() (src/lib/roles.ts) works everywhere a
    // session is checked — never trust a client-sent role instead of this.
    select: { id: true, username: true, isAdmin: true, role: true },
  });
}
