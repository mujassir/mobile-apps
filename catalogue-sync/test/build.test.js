import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProjectYml, mergeApps, buildSnapshot } from "../src/build.js";
import { parseNext } from "../src/github.js";
import { normalizeIssue } from "../src/collect.js";

const YML_TOP = `name: Cassette
options:
  deploymentTarget:
    iOS: "17.0"
    macOS: "15.0"
settings:
  MARKETING_VERSION: "1.3.1"
  CURRENT_PROJECT_VERSION: "1"
targets:
  App:
    settings:
      PRODUCT_BUNDLE_IDENTIFIER: com.mujassir.Cassette.widgets
  Main:
    settings:
      PRODUCT_BUNDLE_IDENTIFIER: com.mujassir.Cassette
`;
const YML_BASE = `options:
  deploymentTarget:
    iOS: "26.0"
settings:
  base:
    CURRENT_PROJECT_VERSION: 4
    MARKETING_VERSION: "1.1.0"
targets:
  App:
    settings:
      PRODUCT_BUNDLE_IDENTIFIER: $(APP_BUNDLE_ID)
`;

test("parseProjectYml reads versions, platforms and the app's bundle id", () => {
  assert.deepEqual(parseProjectYml(YML_TOP), { version: "1.3.1", build: "1", minOS: "iOS 17.0 / macOS 15.0", bundleId: "com.mujassir.Cassette" });
  assert.deepEqual(parseProjectYml(YML_BASE), { version: "1.1.0", build: "4", minOS: "iOS 26.0", bundleId: null });
  assert.deepEqual(parseProjectYml("name: x\n"), { version: null, build: null, minOS: null, bundleId: null });
});

const result = (over = {}) => ({
  repo: "o/app", private: false, description: "From GitHub", homepage: "",
  github: { defaultBranch: "main", pushedAt: "2026-12-04T00:00:00Z", stars: 1, openIssues: 1, archived: false, latestRelease: null, versionBranch: "develop" },
  devVersion: "2.0.0 (5)", mainVersion: "1.9.0 (3)", minOS: "iOS 18.0", bundleId: "com.o.app",
  issues: [{ number: 1, title: "a", state: "open" }, { number: 2, title: "b", state: "closed" }],
  milestones: [], ...over,
});

const manualApp = {
  id: "app", name: "App", repo: "o/app", bundleId: "com.o.app", description: "Hand written",
  devVersion: "1.0.0 (1)", minOS: "iOS 17.0",
  appStore: { version: "1.0", status: "Ready for Distribution" }, testflight: [{ version: "1.1" }], releases: [{ version: "1.1" }],
};

test("mergeApps updates GitHub fields and never touches manual ones", () => {
  const current = { _note: "n", updated: "old", apps: [manualApp] };
  const { doc, changes } = mergeApps(current, new Map([["o/app", result()]]), { now: new Date("2026-12-05T00:00:00Z") });
  const app = doc.apps[0];
  assert.equal(app.devVersion, "2.0.0 (5)");
  assert.equal(app.mainVersion, "1.9.0 (3)");
  assert.equal(app.minOS, "iOS 18.0");
  assert.equal(app.description, "Hand written");
  assert.deepEqual(app.appStore, manualApp.appStore);
  assert.deepEqual(app.testflight, manualApp.testflight);
  assert.deepEqual(app.releases, manualApp.releases);
  assert.equal(doc._note, "n");
  assert.equal(doc.updated, "2026-12-05T00:00:00.000Z");
  assert.deepEqual(changes, ["app"]);
  assert.equal(current.apps[0].devVersion, "1.0.0 (1)", "input is not mutated");
});

test("mergeApps: no change keeps the updated stamp", () => {
  const first = mergeApps({ updated: "x", apps: [manualApp] }, new Map([["o/app", result()]])).doc;
  first.updated = "keep";
  const second = mergeApps(first, new Map([["o/app", result()]]));
  assert.deepEqual(second.changes, []);
  assert.equal(second.doc.updated, "keep");
});

test("mergeApps skips failed repos and adds discovered ones", () => {
  const results = new Map([["o/app", { error: new Error("boom") }], ["o/new-game", result({ repo: "o/new-game" })]]);
  const { doc, changes } = mergeApps({ apps: [manualApp] }, results, { newRepos: ["o/new-game"] });
  assert.equal(doc.apps[0].devVersion, "1.0.0 (1)");
  assert.equal(doc.apps[1].id, "newgame");
  assert.equal(doc.apps[1].name, "New Game");
  assert.equal(doc.apps[1].appStore.status, "Unknown");
  assert.equal(doc.apps[1].devVersion, "2.0.0 (5)");
  assert.deepEqual(changes, ["newgame (new)"]);
});

test("buildSnapshot: private repos left out, failed repos keep the old entry", () => {
  const prev = { generated_at: "x", repos: { "o/failing": { issues: [{ number: 9 }], milestones: [] } } };
  const results = new Map([
    ["o/app", result()],
    ["o/secret", result({ repo: "o/secret", private: true })],
    ["o/shared", result({ repo: "o/shared", private: true })],
    ["o/failing", { error: new Error("boom") }],
  ]);
  const { doc, changes } = buildSnapshot(prev, results, ["o/app", "o/secret", "o/shared", "o/failing"], { includePrivate: ["o/shared"] });
  assert.deepEqual(Object.keys(doc.repos), ["o/app", "o/shared", "o/failing"]);
  assert.deepEqual(doc.repos["o/app"].issues.map(i => i.number), [2, 1]);
  assert.deepEqual(doc.repos["o/failing"], prev.repos["o/failing"]);
  assert.deepEqual(changes, ["o/app", "o/shared"]);
  assert.match(doc.generated_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
});

test("buildSnapshot: identical data reports no changes", () => {
  const results = new Map([["o/app", result()]]);
  const first = buildSnapshot(null, results, ["o/app"]).doc;
  assert.deepEqual(buildSnapshot(first, results, ["o/app"]).changes, []);
});

test("parseNext and normalizeIssue", () => {
  assert.equal(parseNext('<https://api.github.com/x?page=2>; rel="next", <https://api.github.com/x?page=5>; rel="last"'), "https://api.github.com/x?page=2");
  assert.equal(parseNext('<https://api.github.com/x?page=1>; rel="prev"'), null);
  const i = normalizeIssue({ number: 3, title: "t", state: "open", html_url: "u", labels: [{ name: "roadmap" }], milestone: { title: "1.2" },
    created_at: "c", closed_at: null, updated_at: "u2", assignees: [{ login: "me" }], comments: 2, body: "dropped" });
  assert.deepEqual(i, { number: 3, title: "t", state: "open", html_url: "u", labels: ["roadmap"], milestone: "1.2",
    created_at: "c", closed_at: null, updated_at: "u2", assignees: ["me"], comments: 2 });
});
