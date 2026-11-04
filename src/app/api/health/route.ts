import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { infraProblem } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";

// /api/health — deployment self-diagnosis.
//
// Open this on your deployed site whenever something misbehaves: it reports
// the environment and does a real database round-trip, turning "Something
// went wrong" into an exact, actionable answer (missing env vars, unreachable
// database, missing tables, empty seed…).
export async function GET() {
  const checks: Record<string, unknown> = {};
  const advice: string[] = [];
  const onVercel = !!process.env.VERCEL;

  // ---- environment -------------------------------------------------------
  const hasSecret = !!process.env.AUTH_SECRET;
  checks.env = {
    node: process.version,
    host: onVercel ? "vercel" : (process.env.NODE_ENV ?? "unknown"),
    authSecret: hasSecret
      ? "set"
      : process.env.NODE_ENV === "production"
        ? "missing — sessions fall back to a derived key; set AUTH_SECRET"
        : "missing (dev default)",
  };
  if (!hasSecret)
    advice.push("Set AUTH_SECRET to a long random string (e.g. `openssl rand -hex 32`) in your host's environment variables, then redeploy/restart.");

  const dbUrl = process.env.DATABASE_URL || "";
  const dbKind = dbUrl.startsWith("postgres") ? "postgres"
    : dbUrl.startsWith("file:") ? "sqlite file"
    : dbUrl ? "other" : "missing";
  checks.env.databaseUrl = dbKind;
  if (!dbUrl)
    advice.push(onVercel
      ? "DATABASE_URL is not set — Vercel needs a hosted Postgres (free at neon.tech). Add DATABASE_URL in Settings → Environment Variables, then redeploy."
      : "DATABASE_URL is not set — add it to your environment (postgres://… or file:../db/custom.db), then restart.");
  else if (onVercel && dbKind === "sqlite file")
    advice.push("DATABASE_URL points at a SQLite file, but Vercel's filesystem is ephemeral — switch to a hosted Postgres (neon.tech) and redeploy.");

  // ---- database round-trip ----------------------------------------------
  let dbOk = false;
  let dbLatency = -1;
  let dbError = "";
  let users = -1;
  let caught: unknown = null;
  try {
    const t0 = Date.now();
    users = await db.user.count();
    dbLatency = Date.now() - t0;
    dbOk = true;
  } catch (err) {
    caught = err;
    dbError = err instanceof Error ? err.message.split("\n")[0].slice(0, 300) : String(err);
  }
  checks.database = dbOk
    ? { ok: true, latencyMs: dbLatency, users }
    : { ok: false, error: dbError };

  if (!dbOk && caught !== null) {
    const p = infraProblem(caught);
    if (p) advice.push(`Database problem: ${p.error} ${p.hint ?? ""}`.trim());
    else advice.push("The database query failed: " + dbError);
  } else if (dbOk && users === 0) {
    advice.push("The database works but has no accounts — sign up, or run the seed once: `DATABASE_URL=\"…\" node scripts/seed.mjs`.");
  }

  // Critical health = database reachable + DATABASE_URL set. A missing
  // AUTH_SECRET is degraded-but-working (sessions fall back to a derived key),
  // so it stays in `advice` instead of failing the status.
  const ok = dbOk && !!dbUrl;
  return NextResponse.json(
    {
      ok,
      advice,
      checks,
      // Build fingerprint: compare `app` against the footer label of the
      // release you meant to deploy — if they differ, the new build never
      // went live (see DEPLOY-UPDATES.md). `commit` is the exact git sha
      // Vercel built from, when available.
      version: {
        app: APP_VERSION,
        commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      },
      time: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 },
  );
}
