// BatoReads release-zip builder — makes the deployable download from the
// committed state of this repo.
//
//   node scripts/build-zip.mjs                # → download/BatoReads-website.zip
//
// Why a script (instead of zipping the folder by hand): the working copy
// contains sandbox-only things (dev logs, test tooling, the sandbox SDK
// dependency, your live backups) that must never ship, plus a couple of
// production-only tweaks. Doing it from `git archive` makes the result
// reproducible: what's committed is what ships.
//
// Staging steps:
//   1. git archive HEAD        → exactly the tracked files, nothing else
//   2. package.json transform  → `node` instead of `bun` in start script,
//                                no sandbox SDK dependency
//   3. production .gitignore   → minimal, no sandbox entries
//   4. db/custom.db            → the demo database ships pre-seeded
//   5. zip (old zip deleted first — zip -r would MERGE into an existing one)
import { execSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STAGE = join(ROOT, ".zip-stage");
const OUT = join(ROOT, "download", "BatoReads-website.zip");

// ---------------------------------------------------------------- 1. stage
rmSync(STAGE, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });
execSync(`git archive HEAD | tar -x -C "${STAGE}"`, { cwd: ROOT, stdio: "pipe" });
console.log("✓ staged committed files (git archive)");

// download/ (the deliverables themselves) is git-tracked on purpose — so the
// zips/reel stay visible in file views that hide ignored paths. It must
// never ship inside the release zip, though: strip it from the staged tree.
rmSync(join(STAGE, "download"), { recursive: true, force: true });

// ------------------------------------------------- 2. production package.json
const pkg = JSON.parse(execSync("git show HEAD:package.json", { cwd: ROOT, encoding: "utf8" }));
pkg.scripts.dev = "next dev -p 3000";
pkg.scripts.start = "NODE_ENV=production node .next/standalone/server.js";
delete pkg.dependencies["z-ai-web-dev-sdk"]; // sandbox-only, never used by the site
pkg.dependencies = Object.fromEntries(Object.entries(pkg.dependencies).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(join(STAGE, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
console.log("✓ package.json: node runtime, no sandbox SDK");

// ------------------------------------------- 2b. stamped build fingerprint
// Rewrite src/lib/version.ts in the staged tree so every zip carries a
// unique, comparable marker (date + commit sha). After deploying, compare
// the live site's footer (or /api/health → version) with this: if they
// differ, the deployment never went live — see DEPLOY-UPDATES.md Step 6.
// This is the answer to "same error as before": know WHICH build is up.
const SHA = execSync("git rev-parse --short=7 HEAD", { cwd: ROOT, encoding: "utf8" }).trim();
const STAMP = `${new Date().toISOString().slice(0, 10)}+${SHA}`;
writeFileSync(
  join(STAGE, "src/lib/version.ts"),
  `// App build marker — STAMPED by scripts/build-zip.mjs at packaging time.
// This zip: ${STAMP}. Compare with the footer of your live site (or
// /api/health → version) to confirm which release is running.
export const APP_VERSION = "${STAMP}";
`,
);
console.log(`✓ version.ts stamped: ${STAMP}`);

// ---------------------------------------------------- 3. production gitignore
writeFileSync(join(STAGE, ".gitignore"), `# dependencies
node_modules

# next.js
.next/
out/
build/

# misc
.DS_Store
*.pem

# backups
backups/

# logs
*.log

# env files — keep the example
.env*
!.env.example

# vercel
.vercel

# typescript
*.tsbuildinfo
next-env.d.ts
`);
console.log("✓ .gitignore: production version");

// bun.lock is for the dev sandbox — the zip targets npm/node users
rmSync(join(STAGE, "bun.lock"), { force: true });

// ------------------------------------------------------------ 4. demo database
// The zip ships the canonical demo state (owner + shelf + demo readers +
// likes + announcement) so a fresh deploy looks alive immediately. Deployers
// with real user data must NOT let it overwrite theirs — UPDATE.md §1/§4.
if (!existsSync(join(ROOT, "db/custom.db"))) {
  console.error("✗ db/custom.db missing — run `npm run seed` first");
  process.exit(1);
}
mkdirSync(join(STAGE, "db"), { recursive: true });
cpSync(join(ROOT, "db/custom.db"), join(STAGE, "db/custom.db"));
console.log("✓ db/custom.db: bundled (demo state)");

// ------------------------------------------------------------------ 5. zip
rmSync(OUT, { recursive: true, force: true }); // zip -r would merge into an old one
mkdirSync(dirname(OUT), { recursive: true });
execSync(`zip -r -q "${resolve(OUT)}" .`, { cwd: STAGE });

const count = readdirSync(STAGE, { recursive: true }).filter(f => statSync(join(STAGE, String(f))).isFile()).length;
const size = (statSync(OUT).size / 1024 / 1024).toFixed(1);
console.log(`✓ ${OUT.replace(ROOT + "/", "")} — ${count} files, ${size} MB`);
console.log("  (deploy guides inside: DEPLOY.md · UPDATE.md — update/manual, PROFILE-PRIVACY.md)");

rmSync(STAGE, { recursive: true, force: true });
