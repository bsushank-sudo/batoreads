// Safe extraction of dynamic-segment values from a Next.js route-handler
// context — the second argument every dynamic route receives.
//
// Why this exists: the Nov 2026 Vercel incident. The mirror route
// src/app/api/directory/[username]/route.ts carried `export const dynamic =
// "force-dynamic"`, and on the host's production runtime the router invoked
// its handlers with a context that carried NO `params` — so
// `const { username } = await params` threw
//   TypeError: Cannot destructure property 'username' of '(intermediate
//   value)' as it is undefined
// and the fallback route itself — the one endpoint that must never fail —
// 500'd on every profile open. (Next's own runtime makes this possible: it
// builds the handler context as
//   { params: context.params ? createServerParamsForRoute(...) : undefined }
// so any router layer that fails to supply context.params silently hands
// handlers an undefined one.) The identical primary route — same signature,
// never had the force-dynamic export — worked on the same deployment, and
// local dev passed params either way, which is exactly why preview looked
// perfect while production broke.
//
// Rather than trusting any single runtime's plumbing, every dynamic route
// now reads its segments through this helper, which cannot throw and accepts
// every shape Next has ever shipped: the Promise form (Next 15+), the
// legacy plain-object form, and a missing or malformed context. A missing
// segment becomes a labeled 400 that the client-side failover
// (probe() in src/components/app/api.ts) recognizes via `batrBroken` and
// answers by retrying the mirror path — instead of an unlabeled 500 that
// tells nobody anything.
import { NextResponse } from "next/server";

// Deliberately the widest type: runtimes have surprised us before, and a
// handler that accepts `unknown` can never be crashed by a strange context.
export type RouteCtx = unknown;

/** Extract one dynamic segment by name; null when absent or malformed.
 *  Never throws — param plumbing must never be the thing that 500s a route. */
export async function routeParam(ctx: RouteCtx, name: string): Promise<string | null> {
  try {
    // Optional chaining: ctx itself may be missing entirely (some hosts
    // invoke handlers of static-shaped routes with no second argument).
    const raw = await (ctx as { params?: unknown } | undefined | null)?.params;
    // `await` passes plain objects through untouched, so the legacy
    // non-Promise form works too — and a broken context resolves to
    // undefined here instead of exploding at the call site.
    if (raw && typeof raw === "object") {
      const value = (raw as Record<string, unknown>)[name];
      if (typeof value === "string" && value.length > 0) return value;
    }
  } catch {
    // swallow: a malformed context degrades to "missing param", which the
    // caller turns into a labeled, client-understood 400
  }
  return null;
}

/** The labeled 400 for a route whose dynamic segment never arrived. The
 *  `batrBroken` flag is what the client failover keys on — this response
 *  means "the module deployed at this path is defective", the same class of
 *  truth as a 405/500 from a broken route, so the client retries the
 *  mirror path instead of surfacing a dead end. */
export function missingParamResponse(routeId: string, name: string): NextResponse {
  return NextResponse.json(
    {
      error: `This deployment's route module is broken: the "${name}" segment never reached the handler (see /api/health)`,
      routeId,
      batrBroken: true,
    },
    { status: 400, headers: { "x-batr-route": routeId } },
  );
}
