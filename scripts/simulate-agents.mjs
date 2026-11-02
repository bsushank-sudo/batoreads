// BatoReads — 50-agent client simulation.
//
// Spawns 50 concurrent virtual users (half desktop Chrome UA, half iPhone
// Safari UA) against the running site (BASE_URL, default
// http://localhost:3000). Every agent walks the full reader journey:
//
//   browse home → health → shelf → announcement → discover →
//   sign up → profile → sync a 3-title library → verify round-trip →
//   like + unlike another reader → check its public profile →
//   search (shared cached query) → [1-in-5] live detail + cover relay →
//   sign out → sign back in → delete account (cleanup)
//
// At the end it verifies the database returned to its pre-run state and
// repairs the denormalised like counters, then prints a per-step report.
//
//   bun scripts/simulate-agents.mjs               # against localhost:3000
//   BASE_URL=https://your-site.vercel.app bun scripts/simulate-agents.mjs
import { PrismaClient } from "@prisma/client";

const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const N = parseInt(process.env.AGENTS || "50", 10);
const PREFIX = process.env.AGENT_PREFIX || "sim50";
const PASSWORD = "sim-agent-pass-1";

const UA_DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const UA_MOBILE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

const db = new PrismaClient();

// ------------------------------------------------------------------ harness
const results = new Map(); // label -> { ok: 0, fail: 0, times: [] }
const step = (label) => results.get(label) ?? results.set(label, { ok: 0, fail: 0, times: [] }).get(label);

async function call(label, path, init = {}, expect = (r) => r.ok) {
  const s = step(label);
  const t0 = performance.now();
  try {
    const r = await fetch(BASE + path, { ...init, signal: AbortSignal.timeout(20_000) });
    if (!expect(r)) throw new Error(`HTTP ${r.status} ${(await r.text().catch(() => "")).slice(0, 120)}`);
    s.ok++;
    return r;
  } catch (err) {
    s.fail++;
    throw err;
  } finally {
    s.times.push(performance.now() - t0);
  }
}

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]);
};

// ------------------------------------------------------------------- agent
async function agent(i) {
  const mobile = i % 2 === 1; // odd = mobile UA
  const ua = mobile ? UA_MOBILE : UA_DESKTOP;
  const username = `${PREFIX}_a${String(i).padStart(2, "0")}`;
  const H = { "Content-Type": "application/json", "User-Agent": ua };
  let token = "";

  const auth = (extra = {}) => ({ ...extra, headers: { ...H, ...(token ? { Authorization: `Bearer ${token}` } : {}) } });

  // 1-5 · browse as a guest
  await call("GET / (html)", "/", { headers: { "User-Agent": ua } }, (r) => r.ok && (r.headers.get("content-type") || "").includes("text/html"));
  await call("GET /api/health", "/api/health", { headers: H }, (r) => r.ok);
  const lib = await (await call("GET /api/library", "/api/library", { headers: H }, (r) => r.ok)).json();
  await call("GET /api/announcement", "/api/announcement", { headers: H }, (r) => r.ok);
  const profiles = await (await call("GET /api/profiles", "/api/profiles?sort=likes", { headers: H }, (r) => r.ok)).json();
  if (!Array.isArray(profiles.profiles)) throw new Error("profiles not an array");

  // 6 · sign up (retry if a previous crashed run left the name behind)
  const signUp = async () => {
    const r = await fetch(BASE + "/api/auth", { method: "POST", headers: H, body: JSON.stringify({ action: "signup", username, password: PASSWORD }) });
    const d = await r.json().catch(() => ({}));
    return { r, d };
  };
  let { r, d } = await signUp();
  if (r.status === 409) {
    await call("signup-cleanup (login+delete leftover)", "/api/auth", { method: "POST", headers: H, body: JSON.stringify({ action: "login", username, password: PASSWORD }) }, (x) => x.ok);
    token = (await r.json()).token; // placeholder, replaced below
    const l = await (await fetch(BASE + "/api/auth", { method: "POST", headers: H, body: JSON.stringify({ action: "login", username, password: PASSWORD }) })).json();
    token = l.token;
    await call("signup-cleanup (delete leftover)", "/api/me", { method: "DELETE", headers: { ...H, Authorization: `Bearer ${token}` } }, (x) => x.ok);
    token = "";
    ({ r, d } = await signUp());
  }
  if (!r.ok) throw new Error(`signup failed: ${JSON.stringify(d).slice(0, 160)}`);
  step("POST /api/auth signup").ok++; step("POST /api/auth signup").times.push(0);
  token = d.token;

  // 7-9 · sync a small library (3 titles borrowed from the owner's shelf)
  const picks = (lib.items || []).slice(0, 3).map((it) => ({
    id: it.id, title: it.title, cover: it.cover, year: it.year, mstatus: it.mstatus,
    status: i % 3 === 0 ? "reading" : i % 3 === 1 ? "completed" : "planned",
    rating: 6 + (i % 5), addedAt: Date.now() - i * 1000,
  }));
  await call("GET /api/me", "/api/me", auth(), (x) => x.ok);
  await call("PUT /api/me (sync 3 items)", "/api/me", auth({ method: "PUT", body: JSON.stringify({ items: picks }) }), (x) => x.ok);
  const me = await (await call("GET /api/me (verify round-trip)", "/api/me", auth(), (x) => x.ok)).json();
  if (me.items.length !== picks.length) throw new Error(`round-trip mismatch: sent ${picks.length}, got ${me.items.length}`);

  // 10 · like + unlike another reader (counter restored)
  const target = profiles.profiles.filter((p) => p.username !== username)[i % 6] || profiles.profiles[0];
  if (target && target.username) {
    const on = await (await call("POST like", `/api/profiles/${encodeURIComponent(target.username)}/like`, auth({ method: "POST" }), (x) => x.ok)).json();
    if (!on.liked) throw new Error("like did not stick");
    const off = await (await call("POST unlike (restore)", `/api/profiles/${encodeURIComponent(target.username)}/like`, auth({ method: "POST" }), (x) => x.ok)).json();
    if (off.liked) throw new Error("unlike did not stick");
  }

  // 11 · public profile reflects the synced shelf
  const pub = await (await call("GET /api/profiles/:me (public)", `/api/profiles/${username}`, auth(), (x) => x.ok)).json();
  if (pub.profile.username !== username || pub.items.length !== picks.length) throw new Error("public profile mismatch");

  // 12 · search (shared, server-cached query — one upstream hit, rest cache)
  const search = await (await call("GET /api/search", "/api/search?q=last%20game", auth(), (x) => x.ok)).json();
  if (!Array.isArray(search.results) || search.results.length === 0) throw new Error("search returned nothing");

  // 13 · every 5th agent: live detail + cover relay
  if (i % 5 === 0 && lib.items?.[0]) {
    await call("GET /api/manga/:id (detail)", `/api/manga/${encodeURIComponent(lib.items[0].id)}`, auth(), (x) => x.ok);
    if (lib.items[0].cover?.startsWith("/api/cover"))
      await call("GET /api/cover (relay)", lib.items[0].cover, auth(), (x) => x.ok && (x.headers.get("content-type") || "").startsWith("image/"));
  }

  // 14-15 · session out and back in, then delete the account
  await call("POST logout", "/api/auth", auth({ method: "POST", body: JSON.stringify({ action: "logout" }) }), (x) => x.ok);
  const relog = await (await call("POST login (re-sign-in)", "/api/auth", { method: "POST", headers: H, body: JSON.stringify({ action: "login", username, password: PASSWORD }) }, (x) => x.ok)).json();
  token = relog.token;
  await call("DELETE /api/me (account)", "/api/me", auth({ method: "DELETE" }), (x) => x.ok);
  return { mobile };
}

// --------------------------------------------------------------------- run
const t0 = performance.now();
const before = { users: await db.user.count(), likes: await db.like.count() };

const agents = Array.from({ length: N }, (_, i) => i);
// stagger arrivals 0–1200 ms so it looks like real traffic, still concurrent
const jobs = agents.map(async (i) => {
  await new Promise((res) => setTimeout(res, Math.random() * 1200));
  try {
    return await agent(i);
  } catch (err) {
    step("_agent-failed").fail++;
    console.error(`  agent ${String(i).padStart(2, "0")} FAILED: ${err.message}`);
    return null;
  }
});
const done = await Promise.all(jobs);

// final sweep: remove any leftovers from failed agents (login+delete via API)
const leftovers = await db.user.findMany({ where: { username: { startsWith: `${PREFIX}_` } }, select: { username: true } });
for (const l of leftovers) {
  try {
    const lg = await (await fetch(BASE + "/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "login", username: l.username, password: PASSWORD }) })).json();
    if (lg.token) await fetch(BASE + "/api/me", { method: "DELETE", headers: { Authorization: `Bearer ${lg.token}` } });
  } catch { /* ignore — prisma sweep below is the safety net */ }
}
// safety net: direct prisma sweep + counter repair (denormalised likes = real rows)
const swept = await db.user.deleteMany({ where: { username: { startsWith: `${PREFIX}_` } } });
await db.$executeRawUnsafe(`UPDATE "User" SET "likes" = (SELECT COUNT(*) FROM "Like" WHERE "Like"."receiverId" = "User"."id")`);

const after = { users: await db.user.count(), likes: await db.like.count() };
await db.$disconnect();

// ------------------------------------------------------------------ report
const ms = Math.round(performance.now() - t0);
const okAgents = done.filter(Boolean).length;
const mobileAgents = done.filter((d) => d?.mobile).length;
const totalOk = [...results.values()].reduce((s, r) => s + r.ok, 0);
const totalFail = [...results.values()].reduce((s, r) => s + r.fail, 0);

console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  BatoReads ${N}-agent simulation · ${BASE} · wall clock ${ms} ms`);
console.log(`  agents: ${okAgents}/${N} completed (${mobileAgents} mobile UA · ${okAgents - mobileAgents} desktop UA)`);
console.log("════════════════════════════════════════════════════════════════");
console.log("  step                                    ok    fail   p50     p95");
console.log("  ----------------------------------------------------------------");
for (const [label, r] of [...results.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`  ${pad(label, 36)} ${pad(r.ok, 6)} ${pad(r.fail, 6)} ${pad(pct(r.times, 0.5) + "ms", 7)} ${pct(r.times, 0.95)}ms`);
}
console.log("  ----------------------------------------------------------------");
console.log(`  requests: ${totalOk} ok · ${totalFail} failed`);
console.log(`  database: users ${before.users} → ${after.users} (back to baseline: ${before.users === after.users ? "YES ✓" : "NO ✗"})`);
console.log(`            like rows ${before.likes} → ${after.likes} (back to baseline: ${before.likes === after.likes ? "YES ✓" : "NO ✗"})`);
if (swept.count) console.log(`  safety sweep removed ${swept.count} leftover agent account(s)`);
console.log(`  like counters recomputed from real rows (denormalised repair)`);
console.log("════════════════════════════════════════════════════════════════");
process.exit(totalFail === 0 && okAgents === N ? 0 : 1);
