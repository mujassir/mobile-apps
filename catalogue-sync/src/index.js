// catalogue-sync: every SYNC_INTERVAL_MINUTES, read the app repos on GitHub,
// rebuild the apps-catalogue data files and push them if anything changed.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { GitHub, sleep } from "./github.js";
import { collectRepo, discoverRepos } from "./collect.js";
import { mergeApps, buildSnapshot, serialize } from "./build.js";
import { SiteRepo } from "./publish.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const config = JSON.parse(fs.readFileSync(process.env.CONFIG_FILE || path.join(root, "config.json"), "utf8"));
const env = process.env;
const DATA_DIR = env.DATA_DIR || path.join(root, "data");
const DRY_RUN = /^(1|true|yes)$/i.test(env.DRY_RUN || "");
const ONCE = process.argv.includes("--once");
const INTERVAL_MIN = Number(env.SYNC_INTERVAL_MINUTES || config.intervalMinutes || 60);
const PORT = Number(env.PORT || 8787);

const ts = () => new Date().toISOString();
const log = {
  info: (...a) => console.log(ts(), ...a),
  warn: (...a) => console.warn(ts(), "WARN", ...a),
  error: (...a) => console.error(ts(), "ERROR", ...a),
};

const status = { startedAt: ts(), running: false, lastRun: null, lastSuccess: null, lastCommit: null, lastError: null, runs: 0 };
const statusFile = path.join(DATA_DIR, "status.json");
const saveStatus = () => { try { fs.writeFileSync(statusFile, JSON.stringify(status, null, 2)); } catch { /* ignore */ } };

const site = new SiteRepo({
  dir: path.join(DATA_DIR, "site"),
  repo: config.site.repo,
  branch: env.SITE_BRANCH || config.site.branch,
  baseBranch: config.site.branch,
  dataPath: config.site.dataPath,
  token: env.GITHUB_TOKEN,
  author: { name: env.GIT_AUTHOR_NAME || "catalogue-sync", email: env.GIT_AUTHOR_EMAIL || "catalogue-sync@users.noreply.github.com" },
  log,
});

async function syncOnce() {
  const gh = new GitHub({ token: env.GITHUB_TOKEN, cacheFile: path.join(DATA_DIR, "etag-cache.json"), log });
  await site.sync();
  const appsDoc = JSON.parse(site.read("apps.json") || '{"apps":[]}');
  const prevSnap = JSON.parse(site.read("issues-snapshot.json") || "null");

  const known = appsDoc.apps.map(a => a.repo).filter(Boolean);
  let discovered = [];
  try { discovered = await discoverRepos(gh, config.discover); }
  catch (e) { log.warn(`topic discovery failed: ${e.message}`); }
  const exclude = new Set(config.excludeRepos || []);
  const repos = [...new Set([...known, ...discovered])].filter(r => !exclude.has(r));
  const newRepos = discovered.filter(r => !known.includes(r) && !exclude.has(r));

  const results = new Map();
  for (const repo of repos) {
    const branches = config.branchOverrides?.[repo] || config.versionBranches || ["develop", "main"];
    try {
      const r = await collectRepo(gh, repo, { branches });
      results.set(repo, r);
      log.info(`${repo}: ${r.issues.length} issues, ${r.milestones.length} milestones, dev ${r.devVersion ?? "—"}${r.private ? " (private)" : ""}`);
    } catch (e) {
      results.set(repo, { error: e });
      log.error(`${repo}: ${e.message}`);
      if (e.status === 401) throw new Error("GitHub rejected the token (401). It may have expired: create a new one and update .env");
    }
  }
  gh.saveCache();

  const apps = mergeApps(appsDoc, results, { newRepos });
  const snap = buildSnapshot(prevSnap, results, repos, { includePrivate: config.includePrivateIssues || [] });
  const failed = [...results].filter(([, r]) => r.error).map(([k]) => k);
  log.info(`GitHub calls: ${gh.calls} (${gh.notModified} not modified)`);

  if (!apps.changes.length && !snap.changes.length) {
    log.info("no changes");
    return { commit: null, failed };
  }
  log.info(`changed: apps.json [${apps.changes.join(", ")}] issues-snapshot.json [${snap.changes.join(", ")}]`);
  if (apps.changes.length) site.write("apps.json", serialize.apps(apps.doc));
  if (snap.changes.length) site.write("issues-snapshot.json", serialize.snapshot(snap.doc));
  if (DRY_RUN) {
    log.info("DRY_RUN: not committing. Diff:\n" + await site.git(["diff", "--stat"]));
    return { commit: null, failed };
  }
  const touched = [...new Set([...apps.changes, ...snap.changes].map(s => s.replace(/ \(.*\)$/, "").replace(/^mujassir\//, "")))];
  const msg = `apps-catalogue: sync from GitHub (${touched.slice(0, 6).join(", ")}${touched.length > 6 ? ", …" : ""})`;
  const sha = await site.commitAndPush(msg);
  log.info(sha ? `pushed ${sha} to ${site.repo}@${site.branch}` : "nothing to commit");
  return { commit: sha, failed };
}

async function runCycle() {
  if (status.running) return;
  status.running = true;
  status.lastRun = ts();
  status.runs++;
  try {
    let result;
    for (let attempt = 1; ; attempt++) {
      try { result = await syncOnce(); break; }
      catch (e) {
        // Someone else pushed to the site meanwhile: start over on the new tip.
        if (attempt < 3 && /rejected|non-fast-forward|fetch first/i.test(`${e.stderr || ""} ${e.message}`)) {
          log.warn("push rejected; retrying on the latest site commit");
          continue;
        }
        throw e;
      }
    }
    status.lastSuccess = ts();
    status.lastError = result.failed.length ? `failed repos: ${result.failed.join(", ")}` : null;
    if (result.commit) status.lastCommit = { sha: result.commit, at: ts() };
  } catch (e) {
    status.lastError = `${e.message}${e.stderr ? `: ${e.stderr.trim()}` : ""}`.replaceAll(env.GITHUB_TOKEN || "\0", "***");
    log.error(status.lastError);
  } finally {
    status.running = false;
    saveStatus();
  }
}

function healthy() {
  const ref = Date.parse(status.lastSuccess || status.startedAt);
  return Date.now() - ref < 2 * INTERVAL_MIN * 60 * 1000 + 5 * 60 * 1000;
}

function startServer() {
  http.createServer((req, res) => {
    const json = (code, body) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(body, null, 2)); };
    if (req.url === "/health") return json(healthy() ? 200 : 503, { ok: healthy(), lastSuccess: status.lastSuccess, lastError: status.lastError });
    if (req.url === "/status") return json(200, { ...status, intervalMinutes: INTERVAL_MIN, dryRun: DRY_RUN, site: `${site.repo}@${site.branch}` });
    if (req.url === "/sync" && req.method === "POST") {
      const busy = status.running;
      if (!busy) runCycle();
      return json(busy ? 409 : 202, { started: !busy });
    }
    json(404, { error: "not found" });
  }).listen(PORT, () => log.info(`status server on :${PORT} (/health, /status, POST /sync)`));
}

fs.mkdirSync(DATA_DIR, { recursive: true });
if (!env.GITHUB_TOKEN) { log.error("GITHUB_TOKEN is not set (see .env.example)"); process.exit(1); }
log.info(`catalogue-sync: ${site.repo}@${site.branch}/${config.site.dataPath}, every ${INTERVAL_MIN} min${DRY_RUN ? ", DRY RUN" : ""}`);

if (ONCE) {
  await runCycle();
  process.exit(status.lastError && !status.lastSuccess ? 1 : 0);
} else {
  startServer();
  let stopping = false;
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { stopping = true; log.info(`${sig}: exiting`); process.exit(0); });
  while (!stopping) {
    await runCycle();
    await sleep(INTERVAL_MIN * 60 * 1000);
  }
}
