// BatoReads universal build script — used by Vercel ("vercel-build") and any
// other host that runs `npm run build`.
//
// What it does:
//   1. Looks at DATABASE_URL.
//        - starts with postgres:// or postgresql://  → serverless target
//          (Vercel + Neon/Supabase/RDS…): the Prisma provider is switched
//          from "sqlite" to "postgresql" in-memory, the client is
//          regenerated, and the schema is pushed (no-op once in sync).
//        - anything else (file:… SQLite)              → disk target
//          (VPS, Docker, Railway/Render volumes): schema stays SQLite.
//   2. Runs `next build` (Vercel automatically skips the `output: standalone`
//      tweak in next.config.ts via the VERCEL env var).
//
// The provider swap is done by editing prisma/schema.prisma and restoring it
// afterwards, so the two providers can never drift apart — there is only
// ever ONE schema to maintain.
import { readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";

const run = (cmd) => execSync(cmd, { stdio: "inherit" });
const SCHEMA = "prisma/schema.prisma";
const BACKUP = "prisma/.schema.sqlite.bak";

const url = process.env.DATABASE_URL || "";
const pg = /^postgres(ql)?:\/\//.test(url);

if (pg) {
  const original = readFileSync(SCHEMA, "utf8");
  writeFileSync(BACKUP, original);
  writeFileSync(SCHEMA, original.replace('provider = "sqlite"', 'provider = "postgresql"'));
  console.log("→ Postgres DATABASE_URL detected — Prisma provider switched to postgresql");
}

try {
  run("npx prisma generate");
  if (pg) {
    // Creates the tables on first deploy; a plain no-op ("already in sync")
    // on every subsequent deploy. Fails loudly (never silently drops data).
    run("npx prisma db push --skip-generate");
  }
  run("npx next build");
} finally {
  if (pg) {
    writeFileSync(SCHEMA, readFileSync(BACKUP, "utf8"));
    console.log("→ schema.prisma restored to sqlite (working copy)");
  }
}
