// Server-side API helpers: consistent JSON errors + infrastructure-failure
// mapping.
//
// Why this exists: the most common breakage on a freshly deployed host is
// environmental — missing DATABASE_URL, unreachable Postgres, tables never
// created. Unhandled, Prisma throws and Next returns an HTML 500 page, so the
// client can only say "Something went wrong". These helpers turn every such
// failure into a specific, actionable JSON message the UI can show — and
// /api/health uses the same detection for self-diagnosis.
import { NextResponse } from "next/server";

export function jsonError(error: string, status = 500, hint?: string) {
  return NextResponse.json({ error, ...(hint ? { hint } : {}) }, { status });
}

const VERCEL_DB_HINT =
  "This is a Vercel deployment: create a free Postgres at neon.tech, add DATABASE_URL in Project → Settings → Environment Variables, then redeploy. (SQLite can't persist on Vercel's ephemeral filesystem.)";

/** Map an infrastructure error (env/database) to a friendly message, or null. */
export function infraProblem(err: unknown): { error: string; hint?: string } | null {
  const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);

  if (/Environment variable not found: DATABASE_URL/i.test(msg))
    return {
      error: "This server has no DATABASE_URL configured.",
      hint: process.env.VERCEL ? VERCEL_DB_HINT
        : "Set DATABASE_URL in your host's environment variables (a postgres:// URL on serverless hosts, or file:../db/custom.db where you have a disk), then restart.",
    };

  if (/must use .* protocol|InvalidDatasourceError/i.test(msg))
    return {
      error: "The database URL doesn't match this server's database driver.",
      hint: process.env.VERCEL ? VERCEL_DB_HINT
        : "DATABASE_URL points at a different database type than the server was built for — check it and redeploy.",
    };

  if (/Can't reach (the )?database|Connection (terminated|refused|closed)|Timed out( fetching)?|P1001|P1002|P1008|P1010|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|ECONNRESET/i.test(msg))
    return {
      error: "The database is unreachable right now.",
      hint: "Make sure the database is running and DATABASE_URL points at it. (Databases behind a firewall must allow connections from your host's network.)",
    };

  if (/does not exist in the current database|no such table|P2021|P2022/i.test(msg))
    return {
      error: "The database is connected but its tables haven't been created yet.",
      hint: "Run `npx prisma db push` with your DATABASE_URL set. Vercel deploys do this automatically during the build — check the build log for errors.",
    };

  if (/Unique constraint failed.*username|P2002.*username/i.test(msg))
    return { error: "That username is already taken" };

  return null;
}

/** Map an infrastructure error (env/database) to a friendly response, or null. */
export function infraError(err: unknown): NextResponse | null {
  const p = infraProblem(err);
  return p ? jsonError(p.error, p.error.includes("already taken") ? 409 : 503, p.hint) : null;
}

/**
 * Wrap a route handler body: infrastructure failures become friendly JSON,
 * anything unexpected is logged and returns a clean 500 (still JSON, never an
 * HTML error page the client can't parse).
 *
 * Pass the route name as the second argument ("profiles", "me", "auth"…):
 * production runtime logs (Vercel) then show `[api:profiles] …` so the true
 * cause of every 503/500 is attributable to its endpoint. Both branches log
 * the underlying error — the response stays friendly, the log stays truthful,
 * so a misleading status can never hide what actually happened.
 *
 * The same label is also stamped onto every response as the `x-batr-route`
 * header — the route's FINGERPRINT. /api/health records it for each endpoint
 * it probes, so "which route.ts is actually deployed at this path" is
 * answered by one glance at the health output instead of only by the host's
 * function logs — the file-mixup incidents (a route module answering from the
 * wrong path, even with a 200) were invisible to status-only probes before
 * this existed.
 */
export async function handle(fn: () => Promise<NextResponse>, label = "api"): Promise<NextResponse> {
  let res: NextResponse;
  try {
    res = await fn();
  } catch (err) {
    const infra = infraError(err);
    if (infra) {
      // Environment/DB problem (503 family, incl. 409 username collision) —
      // log the raw error so the platform log names the real cause.
      console.error(`[api:${label}] infrastructure error (→ ${infra.status}):`, err);
      res = infra;
    } else {
      console.error(`[api:${label}] unhandled error (→ 500):`, err);
      // routeId rides along so a pasted error message names its module
      res = NextResponse.json(
        { error: "Server error — please try again in a moment", routeId: label },
        { status: 500 },
      );
    }
  }
  // Fingerprint: whichever module answered, the response says who it is.
  res.headers.set("x-batr-route", label);
  return res;
}
