#!/usr/bin/env node
/**
 * Pre-push gate: the chat E2E (scripts/test-chat-e2e.mjs) against an isolated
 * local PostgreSQL database, before anything reaches main.
 *
 * Kept cheap enough to leave on:
 * - Skipped when the pushed commits touch nothing the app is built from
 *   (docs-only pushes, for instance).
 * - The production build is reused when .next still holds a build
 *   of exactly this source (BUILD_ID + source fingerprint stamped after the
 *   last green run); otherwise it builds.
 *
 * Needs: local Postgres on 127.0.0.1:5432 and no `next dev` running (both share
 * .next). The database `hora_chat_test` is created when missing. Override with
 * E2E_DATABASE_URL. Skip once with SKIP_E2E=1 git push (or --no-verify).
 *
 * Reads git's pre-push lines ("<local ref> <local sha> <remote ref> <remote sha>")
 * from PRE_PUSH_REFS.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { sourceFingerprint } from "./source-fingerprint.mjs";

const ZERO = /^0+$/;
const APP_PATHS = [
  /^src\//, /^prisma\//, /^public\//, /^e2e\//, /^package(-lock)?\.json$/,
  /^next\.config\.ts$/, /^playwright\.config\.ts$/, /^scripts\/test-chat-e2e\.mjs$/,
];
const STAMP = ".next/e2e-source";

function sh(cmd, args, opts = {}) {
  return spawnSync(cmd, args, { encoding: "utf8", ...opts });
}

function changedFiles() {
  const lines = (process.env.PRE_PUSH_REFS ?? "").trim().split("\n").filter(Boolean);
  if (!lines.length) return null; // run by hand: no refs, always test
  const files = new Set();
  for (const line of lines) {
    const [, localSha, , remoteSha] = line.split(/\s+/);
    if (!localSha || ZERO.test(localSha)) continue; // deleting a branch
    if (!remoteSha || ZERO.test(remoteSha)) return null; // new branch: always test
    const out = sh("git", ["diff", "--name-only", `${remoteSha}..${localSha}`]);
    if (out.status !== 0) return null; // remote sha unknown locally: be safe
    for (const f of out.stdout.split("\n").filter(Boolean)) files.add(f);
  }
  return [...files];
}

if (process.env.SKIP_E2E === "1") {
  console.log("==> e2e skipped (SKIP_E2E=1)");
  process.exit(0);
}

const files = changedFiles();
if (files && !files.some((f) => APP_PATHS.some((re) => re.test(f)))) {
  console.log("==> e2e skipped: nothing the app is built from changed");
  process.exit(0);
}

if (existsSync(".next/dev/lock")) {
  // A live `next dev` holds this; a dead one leaves it behind.
  const live = sh("pgrep", ["-f", "next dev"]).status === 0;
  if (live) {
    console.error("==> e2e needs .next to itself: stop `next dev` first (or SKIP_E2E=1 git push)");
    process.exit(1);
  }
  sh("rm", ["-f", ".next/dev/lock"]);
}

if (sh("pg_isready", ["-h", "127.0.0.1", "-p", "5432"]).status !== 0) {
  console.error("==> e2e needs local PostgreSQL on 127.0.0.1:5432 (brew services start postgresql)");
  process.exit(1);
}

const dbUrl = process.env.E2E_DATABASE_URL
  ?? `postgresql://${userInfo().username}@127.0.0.1:5432/hora_chat_test`;
const dbName = new URL(dbUrl).pathname.slice(1);
const exists = sh("psql", ["-h", "127.0.0.1", "-d", "postgres", "-Atc", `select 1 from pg_database where datname='${dbName.replace(/'/g, "")}'`]);
if (exists.stdout.trim() !== "1") {
  console.log(`==> creating ${dbName}`);
  if (sh("createdb", ["-h", "127.0.0.1", dbName], { stdio: "inherit" }).status !== 0) process.exit(1);
}

// Browsers move with @playwright/test; install the ones this version expects.
const wanted = [...sh("npx", ["playwright", "install", "--dry-run", "chromium"]).stdout
  .matchAll(/Install location:\s+(.+)/g)].map((m) => m[1].trim());
if (wanted.some((dir) => !existsSync(dir))) {
  console.log("==> installing Playwright Chromium for this version");
  sh("npx", ["playwright", "install", "chromium", "chromium-headless-shell"], { stdio: "inherit" });
}

const source = sourceFingerprint();
const buildId = existsSync(".next/BUILD_ID") ? readFileSync(".next/BUILD_ID", "utf8").trim() : "";
const reuse = Boolean(buildId) && existsSync(STAMP) && readFileSync(STAMP, "utf8").trim() === `${buildId} ${source}`;
console.log(`==> chat e2e (${reuse ? "reusing the build of this source" : "fresh production build"})`);

const run = sh(process.execPath, ["scripts/test-chat-e2e.mjs"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: dbUrl, ...(reuse ? { CHAT_E2E_REUSE_BUILD: "1" } : {}) },
});
if (run.status !== 0) {
  console.error("==> chat e2e FAILED — push blocked. Log: output/chat-ui-tests/");
  process.exit(run.status ?? 1);
}
writeFileSync(STAMP, `${readFileSync(".next/BUILD_ID", "utf8").trim()} ${source}\n`);
console.log("==> chat e2e OK");
