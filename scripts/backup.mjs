// BatoReads backup — one command, zero excuses.
//
//   node scripts/backup.mjs        (or: bun scripts/backup.mjs / npm run db:backup)
//
// What it does depends on where your database lives:
//
//   • SQLite (default, `file:` URL): copies the database file into
//     backups/batoreads-<timestamp>.db and prunes everything but the newest
//     KEEP (default 10). SQLite single-file copies are complete, consistent
//     snapshots — restoring is literally copying the file back.
//
//   • Postgres (postgres:// URL, e.g. Neon on Vercel): a file copy is
//     impossible, so this prints the exact pg_dump command for your URL
//     instead (run it from any machine with psql installed — no downtime).
//
// Prisma resolves relative `file:` paths against prisma/schema.prisma, so this
// script does the same — `file:../db/custom.db` points at <root>/db/custom.db.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Bun loads .env automatically; plain Node does not — same loader as seed.mjs.
if (!process.env.DATABASE_URL && existsSync(join(ROOT, ".env"))) {
  for (const line of readFileSync(join(ROOT, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?(.*?)"?\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}

const KEEP = parseInt(process.env.KEEP || "10", 10);
const url = process.env.DATABASE_URL || "";

// ----------------------------------------------------------- Postgres mode
if (/^postgres(ql)?:\/\//.test(url)) {
  console.log("DATABASE_URL points at Postgres — a file copy isn't possible.\n");
  console.log("Dump your database from any machine with psql installed (no downtime):\n");
  console.log(`  pg_dump "${url.replace(/:[^:@/]+@/, ":****@")}" --no-owner --no-privileges -f batoreads-$(date +%Y%m%d-%H%M%S).sql\n`);
  console.log("Restore into a fresh database with:");
  console.log("  psql \"$NEW_DATABASE_URL\" -f batoreads-<timestamp>.sql\n");
  console.log("(Neon also takes branch snapshots from its dashboard — zero commands.)");
  process.exit(0);
}

// ------------------------------------------------------------ SQLite mode
// Mirror Prisma's rule: relative file: paths resolve against prisma/schema.prisma.
const m = url.match(/^file:(.*)$/) || [null, "../db/custom.db"];
const dbPath = resolve(ROOT, "prisma", decodeURIComponent(m[1]));

if (!existsSync(dbPath)) {
  console.error(`No database found at ${dbPath} (from DATABASE_URL=${url || "unset"}).`);
  console.error("Run `npm run seed` first, or check the path.");
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19); // YYYY-MM-DD-HH-MM-SS
const backupDir = join(ROOT, "backups");
mkdirSync(backupDir, { recursive: true });
const dest = join(backupDir, `batoreads-${stamp}.db`);
copyFileSync(dbPath, dest);

const size = statSync(dest).size;
console.log(`✓ backed up ${dbPath.replace(ROOT + "/", "")} (${(size / 1024).toFixed(0)} KB)`);
console.log(`  → ${dest.replace(ROOT + "/", "")}`);

// Prune: keep the newest KEEP backups (alphabetical == chronological thanks to the timestamp).
const all = readdirSync(backupDir).filter(f => /^batoreads-.*\.db$/.test(f)).sort();
for (const old of all.slice(0, Math.max(0, all.length - KEEP))) {
  rmSync(join(backupDir, old));
  console.log(`  − pruned ${old} (keeping newest ${KEEP})`);
}

console.log(`
Restore anytime by copying a backup over the live database:
  cp backups/${`batoreads-${stamp}.db`} db/custom.db      # site stopped
  # (or with the server running: sqlite3 db/custom.db ".backup" first)
Backups are plain files — copy them off the machine for offsite safekeeping.
`);
