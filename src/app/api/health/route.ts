import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { infraProblem } from "@/lib/api";
import { APP_VERSION } from "@/lib/version";

// /api/health — deployment self-diagnosis.
//
// Open this on your deployed site whenever something misbehaves: it reports
// the environment, does a real database round-trip and probes the community
// directory + profile-page endpoints — turning "Something went wrong" into
// an exact, actionable answer (missing env vars, unreachable database,
// missing tables, a broken deployed route…).

// The health check must reflect the moment it is opened, never a cached or
// prerendered answer (the /api/profiles 405 incident taught us not to
// leave route caching behaviour to chance).
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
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

  // ---- community directory probe -----------------------------------------
  // Born from the production 405 incident: the deployed build served
  // GET /api/profiles as "405 Method Not Allowed" while every other route —
  // including /api/profiles/<username>! — worked, and the same code built
  // clean everywhere. Something was wrong with exactly that deployed route
  // module, and nothing on the surface could say what. So health now asks
  // the route itself, from inside the deployment, and reports the exact
  // truth: `get` = what a browser gets, and when it isn't 200, `allow` = the
  // HTTP methods the deployed module actually exports (Next auto-answers
  // 405 for any method it doesn't — an `allow` without GET is the exact
  // fingerprint of the incident).
  let directory: Record<string, unknown> = { skipped: "probe failed before it could run" };
  try {
    const origin = new URL(req.url).origin;
    const gr = await fetch(`${origin}/api/profiles`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    directory = { get: gr.status };
    if (gr.status !== 200) {
      // Also ask which methods the deployed module exports — this is what
      // tells a broken module (no GET in `allow`) apart from a routing/infra
      // problem (404 for OPTIONS too, or an error before any route matched).
      const or = await fetch(`${origin}/api/profiles`, {
        method: "OPTIONS",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      directory = { get: gr.status, options: or.status, allow: or.headers.get("allow") };
    }
    if (gr.status === 405 || gr.status === 404) {
      advice.push(
        "The community directory endpoint /api/profiles is broken in this deployment " +
        (gr.status === 405
          ? "(its deployed module has no GET export). "
          : "(its deployed route is missing). ") +
        "The app heals itself by falling back to /api/directory, so Discover and Rankings keep working. " +
        "To repair the original: in your GitHub project folder delete the src/app/api/profiles folder, " +
        "re-copy it from the latest release zip, commit and push.",
      );
    }
  } catch (err) {
    directory = {
      error: err instanceof Error ? err.message.split("\n")[0].slice(0, 200) : "probe failed",
      note: "the function could not call itself — this only matters if Discover also fails",
    };
  }
  checks.directory = directory;

  // ---- profile page probe --------------------------------------------------
  // The probe above caught the first incident (GET /api/profiles → 405). The
  // second one broke the deployed modules under /api/profiles/<username>
  // instead: Discover kept working (its mirror answered) while every
  // "open a profile" landed on the Try again screen. So health also opens a
  // real reader's profile the way a browser does: `get` = the status of that
  // request, and when it isn't 200, `allow` = the HTTP methods the deployed
  // module actually exports (a 405 with `allow` missing GET is the exact
  // fingerprint; a bare 404 means the route folder isn't deployed at all).
  let profilePage: Record<string, unknown> = { skipped: "no accounts yet — the probe needs one real reader" };
  if (dbOk && users > 0) {
    try {
      const first = await db.user.findFirst({ orderBy: { id: "asc" }, select: { username: true } });
      if (first) {
        const origin = new URL(req.url).origin;
        const path = `/api/profiles/${encodeURIComponent(first.username)}`;
        const gr = await fetch(`${origin}${path}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
        profilePage = { get: gr.status, username: first.username };
        if (gr.status !== 200) {
          const or = await fetch(`${origin}${path}`, {
            method: "OPTIONS",
            cache: "no-store",
            signal: AbortSignal.timeout(10000),
          });
          profilePage = { get: gr.status, options: or.status, allow: or.headers.get("allow"), username: first.username };
        }
        if (gr.status === 405 || gr.status === 404) {
          advice.push(
            "The profile endpoint /api/profiles/<username> is broken in this deployment " +
            (gr.status === 405
              ? "(its deployed module has no GET export). "
              : "(its deployed route is missing). ") +
            "The app heals itself by falling back to /api/directory/<username>, so profile pages keep opening. " +
            "To repair the original: in your GitHub project folder delete the src/app/api/profiles folder, " +
            "re-copy it from the latest release zip, commit and push.",
          );
        }
      }
    } catch (err) {
      profilePage = {
        error: err instanceof Error ? err.message.split("\n")[0].slice(0, 200) : "probe failed",
        note: "the function could not call itself — this only matters if profile pages also fail",
      };
    }
  }
  checks.profilePage = profilePage;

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
