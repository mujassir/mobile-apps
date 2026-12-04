// End to end: a fake GitHub API and a local bare git repo stand in for the real ones.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "catalogue-sync-"));
const bare = path.join(tmp, "site.git");
const dataPath = "docs/apps-catalogue/data";
const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const issue = (n, state = "open", labels = []) => ({
  number: n, title: `Issue ${n}`, state, html_url: `https://github.com/o/app/issues/${n}`, labels: labels.map(name => ({ name })),
  milestone: null, created_at: "2026-12-01T00:00:00Z", closed_at: null, updated_at: "2026-12-01T00:00:00Z", assignees: [], comments: 0,
});
const api = {
  "/repos/o/app": { private: false, default_branch: "main", pushed_at: "2026-12-04T00:00:00Z", stargazers_count: 0, archived: false, description: "d", homepage: "" },
  "/repos/o/app/issues": [issue(1), issue(2, "closed"), { ...issue(3), pull_request: {} }],
  "/repos/o/app/milestones": [],
  "/repos/o/secret": { private: true, default_branch: "main", pushed_at: "2026-12-04T00:00:00Z", stargazers_count: 0, archived: false, description: "", homepage: "" },
  "/repos/o/secret/issues": [issue(7)],
  "/repos/o/secret/milestones": [],
  "/search/repositories": { items: [{ full_name: "o/app" }, { full_name: "o/secret" }] },
};
const files = {
  "o/app@develop": 'options:\n  deploymentTarget:\n    iOS: "18.0"\nsettings:\n  MARKETING_VERSION: "2.0.0"\n  CURRENT_PROJECT_VERSION: "7"\n',
  "o/app@main": 'settings:\n  MARKETING_VERSION: "1.0.0"\n  CURRENT_PROJECT_VERSION: "3"\n',
};
let server, apiUrl, requests = 0;

before(async () => {
  server = http.createServer((req, res) => {
    requests++;
    const u = new URL(req.url, "http://x");
    const m = u.pathname.match(/^\/repos\/(\w+\/\w+)\/contents\/project\.yml$/);
    let body = m ? files[`${m[1]}@${u.searchParams.get("ref")}`] : api[u.pathname];
    if (body === undefined) { res.writeHead(404); return res.end('{"message":"Not Found"}'); }
    const text = typeof body === "string" ? body : JSON.stringify(body);
    const etag = `"${Buffer.from(text).toString("base64").slice(0, 20)}${text.length}"`;
    if (req.headers["if-none-match"] === etag) { res.writeHead(304); return res.end(); }
    res.writeHead(200, { etag, "content-type": "application/json" });
    res.end(text);
  });
  await new Promise(r => server.listen(0, r));
  apiUrl = `http://127.0.0.1:${server.address().port}`;

  git(tmp, "init", "-q", "--bare", "-b", "main", bare);
  git(bare, "config", "uploadpack.allowFilter", "true");
  const work = path.join(tmp, "seed");
  git(tmp, "clone", "-q", bare, work);
  fs.mkdirSync(path.join(work, dataPath), { recursive: true });
  fs.writeFileSync(path.join(work, dataPath, "apps.json"), JSON.stringify({
    _note: "keep", updated: "seed",
    apps: [{ id: "app", name: "App", repo: "o/app", devVersion: "1.0.0 (1)", appStore: { status: "Ready for Distribution" }, testflight: [], releases: [] }],
  }, null, 2));
  fs.writeFileSync(path.join(work, "index.html"), "<html></html>");
  git(work, "add", "-A");
  git(work, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "seed");
  git(work, "push", "-q", "origin", "main");
});
after(() => { server?.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const runOnce = (extra = {}) => promisify(execFile)("node", ["src/index.js", "--once"], {
  cwd: root,
  env: { ...process.env, GITHUB_TOKEN: "test-token", GITHUB_API_URL: apiUrl, SITE_GIT_URL: bare, DATA_DIR: path.join(tmp, "data"), DRY_RUN: "", SITE_BRANCH: "", ...extra },
});
const commits = () => Number(git(bare, "rev-list", "--count", "main"));
const show = f => JSON.parse(git(bare, "show", `main:${dataPath}/${f}`));

test("first run pushes merged data; a second run pushes nothing; an issue change pushes again", async () => {
  // Point config discovery at our fake owner.
  const cfg = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
  cfg.discover.owner = "o";
  const cfgFile = path.join(tmp, "config.json");
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));

  await runOnce({ CONFIG_FILE: cfgFile, DRY_RUN: "true" });
  assert.equal(commits(), 1, "dry run does not commit");

  await runOnce({ CONFIG_FILE: cfgFile });
  assert.equal(commits(), 2);
  const apps = show("apps.json");
  assert.equal(apps._note, "keep");
  assert.notEqual(apps.updated, "seed");
  assert.equal(apps.apps[0].devVersion, "2.0.0 (7)");
  assert.equal(apps.apps[0].mainVersion, "1.0.0 (3)");
  assert.equal(apps.apps[0].minOS, "iOS 18.0");
  assert.equal(apps.apps[0].appStore.status, "Ready for Distribution");
  assert.equal(apps.apps[1].repo, "o/secret", "discovered by topic");
  const snap = show("issues-snapshot.json");
  assert.deepEqual(Object.keys(snap.repos), ["o/app"], "private repo issues are not published");
  assert.deepEqual(snap.repos["o/app"].issues.map(i => i.number), [2, 1], "pull requests filtered out");

  const before = requests;
  await runOnce({ CONFIG_FILE: cfgFile });
  assert.equal(commits(), 2, "no changes, no commit");
  assert.ok(requests > before);

  api["/repos/o/app/issues"][0] = issue(1, "open", ["dev complete"]);
  await runOnce({ CONFIG_FILE: cfgFile });
  assert.equal(commits(), 3);
  assert.deepEqual(show("issues-snapshot.json").repos["o/app"].issues[1].labels, ["dev complete"]);
  assert.match(git(bare, "log", "-1", "--format=%s %an", "main"), /^apps-catalogue: sync from GitHub \(.*app.*\) catalogue-sync$/);
});

test("a site branch that does not exist yet is started from the base branch", async () => {
  const cfgFile = path.join(tmp, "config.json");
  const mainCount = commits();
  api["/repos/o/app/issues"][1] = issue(2, "open");
  await runOnce({ CONFIG_FILE: cfgFile, SITE_BRANCH: "sync-test", DATA_DIR: path.join(tmp, "data2") });
  assert.equal(commits(), mainCount, "main untouched");
  assert.equal(Number(git(bare, "rev-list", "--count", "sync-test")), mainCount + 1);
});

test("dashboard: page, status with history, manual sync, cross-origin sync refused", async () => {
  const port = 18000 + Math.floor(Math.random() * 1000);
  const base = `http://127.0.0.1:${port}`;
  const svc = spawn("node", ["src/index.js"], { cwd: root, stdio: "ignore", env: { ...process.env, GITHUB_TOKEN: "test-token-123", GITHUB_API_URL: apiUrl,
    SITE_GIT_URL: bare, DATA_DIR: path.join(tmp, "data3"), CONFIG_FILE: path.join(tmp, "config.json"), PORT: String(port), DRY_RUN: "", SITE_BRANCH: "" } });
  try {
    const status = async () => (await fetch(`${base}/status`)).json();
    let st;
    for (let i = 0; i < 100; i++) {
      try { st = await status(); if (st.history.length && !st.running) break; } catch { /* not up yet */ }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.equal(st.history[0].trigger, "schedule");
    assert.ok(st.healthy);
    assert.deepEqual(st.repos.map(r => r.repo), ["o/app", "o/secret"]);
    assert.equal(st.repos.find(r => r.repo === "o/secret").published, false);

    const html = await (await fetch(`${base}/`)).text();
    assert.match(html, /<title>Catalogue Sync<\/title>/);
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.ok(Array.isArray(await (await fetch(`${base}/logs`)).json()));

    const refused = await fetch(`${base}/sync`, { method: "POST", headers: { Origin: "https://elsewhere.example" } });
    assert.equal(refused.status, 403);
    assert.equal((await fetch(`${base}/sync`, { method: "POST" })).status, 202);
    for (let i = 0; i < 100 && (st = await status()).history.length < 2; i++) await new Promise(r => setTimeout(r, 100));
    assert.equal(st.history[0].trigger, "manual");
  } finally {
    svc.kill();
  }
});
