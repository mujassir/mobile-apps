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
import { page } from "./ui.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const config = JSON.parse(fs.readFileSync(process.env.CONFIG_FILE || path.join(root, "config.json"), "utf8"));
const env = process.env;
const DATA_DIR = env.DATA_DIR || path.join(root, "data");
const DRY_RUN = /^(1|true|yes)$/i.test(env.DRY_RUN || "");
const ONCE = process.argv.includes("--once");
const INTERVAL_MIN = Number(env.SYNC_INTERVAL_MINUTES || config.intervalMinutes || 60);
const PORT = Number(env.PORT || 8787);

const ts = () => new Date().toISOString();
const redact = s => (env.GITHUB_TOKEN?.length >= 8 ? String(s).replaceAll(env.GITHUB_TOKEN, "***") : String(s));
const logLines = []; // last 300 lines, shown on the dashboard
const emit = (level, out, a) => {
  const line = redact(a.map(x => (typeof x === "string" ? x : x instanceof Error ? x.message : JSON.stringify(x))).join(" "));
  logLines.push({ at: ts(), level, line });
  if (logLines.length > 300) logLines.shift();
  out(ts(), ...(level === "info" ? [] : [level.toUpperCase()]), line);
};
const log = {
  info: (...a) => emit("info", console.log, a),
  warn: (...a) => emit("warn", console.warn, a),
  error: (...a) => emit("error", console.error, a),
};

const statusFile = path.join(DATA_DIR, "status.json");
let saved = {};
try { saved = JSON.parse(fs.readFileSync(statusFile, "utf8")); } catch { /* first start */ }
// History, last success and last commit survive restarts; the rest is per process.
const status = {
  startedAt: ts(), running: false, nextRun: null, runs: 0,
  lastRun: saved.lastRun ?? null, lastSuccess: saved.lastSuccess ?? null, lastCommit: saved.lastCommit ?? null, lastError: null,
  repos: saved.repos ?? [], history: saved.history ?? [],
};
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
  const summary = {
    calls: gh.calls, notModified: gh.notModified, failed,
    changes: [...apps.changes.map(c => `apps.json: ${c}`), ...snap.changes.map(c => `issues: ${c}`)],
    repos: repos.map(repo => {
      const r = results.get(repo);
      if (r.error) return { repo, error: redact(r.error.message) };
      return { repo, private: r.private, published: repo in snap.doc.repos, issues: r.issues.length,
        open: r.issues.filter(i => i.state === "open").length, milestones: r.milestones.length,
        devVersion: r.devVersion, mainVersion: r.mainVersion, versionBranch: r.github.versionBranch,
        pushedAt: r.github.pushedAt, latestRelease: r.github.latestRelease?.name ?? null, new: newRepos.includes(repo) };
    }),
  };

  if (!apps.changes.length && !snap.changes.length) {
    log.info("no changes");
    return { ...summary, commit: null };
  }
  log.info(`changed: apps.json [${apps.changes.join(", ")}] issues-snapshot.json [${snap.changes.join(", ")}]`);
  if (apps.changes.length) site.write("apps.json", serialize.apps(apps.doc));
  if (snap.changes.length) site.write("issues-snapshot.json", serialize.snapshot(snap.doc));
  if (DRY_RUN) {
    log.info("DRY_RUN: not committing. Diff:\n" + await site.git(["diff", "--stat"]));
    return { ...summary, commit: null, dryRun: true };
  }
  const touched = [...new Set([...apps.changes, ...snap.changes].map(s => s.replace(/ \(.*\)$/, "").replace(/^mujassir\//, "")))];
  const msg = `apps-catalogue: sync from GitHub (${touched.slice(0, 6).join(", ")}${touched.length > 6 ? ", …" : ""})`;
  const sha = await site.commitAndPush(msg);
  log.info(sha ? `pushed ${sha} to ${site.repo}@${site.branch}` : "nothing to commit");
  return { ...summary, commit: sha };
}

async function runCycle() {
  if (status.running) return;
  status.running = true;
  status.lastRun = ts();
  status.runs++;
  const entry = { at: status.lastRun, trigger: runCycle.trigger || "schedule" };
  runCycle.trigger = null;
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
    if (result.commit) status.lastCommit = { sha: result.commit, at: ts(), url: `https://github.com/${site.repo}/commit/${result.commit}` };
    status.repos = result.repos;
    Object.assign(entry, {
      result: result.commit ? "pushed" : result.dryRun ? "dry run" : result.changes.length ? "nothing to commit" : "no changes",
      commit: result.commit, changes: result.changes, failed: result.failed, calls: result.calls, notModified: result.notModified,
    });
  } catch (e) {
    status.lastError = redact(`${e.message}${e.stderr ? `: ${e.stderr.trim()}` : ""}`);
    log.error(status.lastError);
    Object.assign(entry, { result: "error", error: status.lastError });
  } finally {
    entry.durationMs = Date.now() - Date.parse(entry.at);
    status.history.unshift(entry);
    status.history.length = Math.min(status.history.length, 100);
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
    const json = (code, body) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(body, null, 2)); };
    const url = req.url.split("?")[0];
    if (url === "/" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(page());
    }
    if (url === "/health") return json(healthy() ? 200 : 503, { ok: healthy(), lastSuccess: status.lastSuccess, lastError: status.lastError });
    if (url === "/status") return json(200, {
      ...status, healthy: healthy(), intervalMinutes: INTERVAL_MIN, dryRun: DRY_RUN, now: ts(),
      site: { repo: site.repo, branch: site.branch, dataPath: config.site.dataPath, url: config.site.url || null },
      config: { discover: config.discover ?? null, versionBranches: config.versionBranches, branchOverrides: config.branchOverrides, excludeRepos: config.excludeRepos, includePrivateIssues: config.includePrivateIssues },
    });
    if (url === "/logs") return json(200, logLines);
    if (url === "/sync" && req.method === "POST") {
      // Only this page (or curl, which sends no Origin) may start a sync, not other websites.
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return json(403, { error: "cross-origin request refused" });
      const busy = status.running;
      if (!busy) { runCycle.trigger = "manual"; runCycle(); }
      return json(busy ? 409 : 202, { started: !busy });
    }
    json(404, { error: "not found" });
  }).listen(PORT, () => log.info(`dashboard on http://localhost:${PORT}/ (also /health, /status, /logs, POST /sync)`));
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
    status.nextRun = new Date(Date.now() + INTERVAL_MIN * 60 * 1000).toISOString();
    await sleep(INTERVAL_MIN * 60 * 1000);
  }
}
