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

  // ---- community directory probe (primary + mirror) ------------------------
  // Born from the production incidents. Nov 2026 #1: the deployed build
  // served GET /api/profiles as 405 while everything else worked. Nov 2026
  // #2 (the file mixup): the two route.ts files under src/app/api/profiles
  // got their contents crossed during a repair re-copy — the list path ended
  // up exporting the [username] module's methods (DELETE!) and its GET threw
  // 500, while the mirror served 200 and the deployed client didn't retry on
  // 500 yet. So health now reports the whole picture:
  //   - get:     what a browser gets from /api/profiles
  //   - mirror:  the same request to /api/directory (what the app falls
  //              back to — 200 = the community works even while broken)
  //   - allow:   when get ≠ 200, the methods the deployed module exports
  //   - foreignMethods: methods in `allow` the release NEVER exports at that
  //              path — proof the deployed file isn't the release copy
  //              (the release list route is GET-only; DELETE/POST/PUT/PATCH
  //              there = stale, hand-edited, or two route.ts files crossed)
  let directory: Record<string, unknown> = { skipped: "probe failed before it could run" };
  try {
    const origin = new URL(req.url).origin;
    const gr = await fetch(`${origin}/api/profiles`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    directory = { get: gr.status };
    if (gr.status !== 200) {
      // Which methods does the deployed module export? A 405 without GET or
      // a missing-GET `allow` is incident #1's fingerprint; methods the
      // release never exports there is incident #2's.
      const or = await fetch(`${origin}/api/profiles`, {
        method: "OPTIONS",
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      });
      const allow = or.headers.get("allow") ?? "";
      directory = { get: gr.status, options: or.status, allow };
      const foreign = allow.split(",").map(s => s.trim())
        .filter(m => m && !["GET", "HEAD", "OPTIONS"].includes(m));
      if (foreign.length) directory.foreignMethods = foreign;
    }
    // The mirror: what the app falls back to when the primary is broken.
    const mr = await fetch(`${origin}/api/directory`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    directory.mirror = mr.status;

    if (gr.status !== 200) {
      const how = gr.status === 405
        ? "(its deployed module has no GET export)"
        : gr.status === 404
          ? "(its deployed route is missing)"
          : gr.status === 500
            ? "(its deployed module throws an error)"
            : `(HTTP ${gr.status})`;
      const foreign = (directory.foreignMethods as string[] | undefined) ?? [];
      const mirrorWorks = mr.status === 200;
      advice.push(
        `The community directory endpoint /api/profiles is broken in this deployment ${how}. ` +
        (foreign.length
          ? `Its deployed module answers with methods the release never exports there (${foreign.join(", ")}) — ` +
            "the file at src/app/api/profiles/route.ts in your GitHub repo is NOT the release copy: it's stale, hand-edited, or the two route.ts files under src/app/api/profiles got their contents crossed " +
            "(the release list route exports GET only — DELETE belongs to src/app/api/profiles/[username]/route.ts, and both files are named route.ts, so a manual re-copy can swap them). "
          : "") +
        (mirrorWorks
          ? "The app heals itself by falling back to /api/directory, so the community keeps working. "
          : `Its mirror /api/directory also answers ${mr.status} — the failure is in code both endpoints share, not a stale file. `) +
        "To repair the primary: in your GitHub project folder delete the src/app/api/profiles folder, " +
        "re-copy it from the latest release zip (each route.ts at its own path — don't paste one file's contents into the other), commit and push.",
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
