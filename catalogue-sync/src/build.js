// Pure functions: turn collected GitHub data into the two files the site reads.
// No I/O here, so it is all covered by test/build.test.js.

const PLATFORMS = ["iOS", "macOS", "tvOS", "watchOS", "visionOS"];

// Values from an XcodeGen project.yml. Line-based on purpose: settings can sit
// at the top level, under settings.base or under a target, and we want the first.
export function parseProjectYml(text) {
  const literal = key => {
    const m = text.match(new RegExp(`^\\s*${key}:\\s*["']?([^"'\\s#]+)`, "m"));
    return m && !m[1].includes("$(") ? m[1] : null;
  };
  const lines = text.split("\n");
  const targets = {};
  const at = lines.findIndex(l => /^\s*deploymentTarget:\s*$/.test(l));
  if (at >= 0) {
    const indent = lines[at].search(/\S/);
    for (const l of lines.slice(at + 1)) {
      if (!l.trim() || l.trim().startsWith("#")) continue;
      if (l.search(/\S/) <= indent) break;
      const m = l.match(/^\s*(\w+):\s*["']?([\d.]+)/);
      if (m && PLATFORMS.includes(m[1])) targets[m[1]] = m[2];
    }
  }
  const bundleIds = [...text.matchAll(/^\s*PRODUCT_BUNDLE_IDENTIFIER:\s*["']?([^"'\s#]+)/gm)]
    .map(m => m[1]).filter(id => !id.includes("$("));
  // The app's own id is the shortest one; extensions append a suffix.
  bundleIds.sort((a, b) => a.length - b.length);
  return {
    version: literal("MARKETING_VERSION"),
    build: literal("CURRENT_PROJECT_VERSION"),
    minOS: Object.keys(targets).length
      ? PLATFORMS.filter(p => targets[p]).map(p => `${p} ${targets[p]}`).join(" / ")
      : null,
    bundleId: bundleIds[0] || null,
  };
}

export const formatVersion = (v, b) => (v ? `${v}${b ? ` (${b})` : ""}` : null);

// Keys the sync owns. Everything else in apps.json is hand-entered and left alone.
const SYNCED_KEYS = ["devVersion", "mainVersion", "minOS", "github"];
const FILL_IF_EMPTY = ["bundleId", "description", "website"];

function blankApp(r) {
  const name = r.repo.split("/")[1];
  return {
    id: name.replace(/[^a-z0-9]/gi, "").toLowerCase(),
    name: name.replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
    appStoreName: "",
    repo: r.repo,
    bundleId: r.bundleId || "",
    appStoreId: "",
    website: r.homepage || "",
    platforms: "",
    minOS: r.minOS || "",
    category: "",
    description: r.description || "",
    devVersion: r.devVersion || "",
    appStore: { version: "", build: "", status: "Unknown", date: "", live: "", notes: "Added by catalogue-sync; fill in from App Store Connect" },
    testflight: [],
    releases: [],
    icon: "",
  };
}

// current: parsed apps.json. results: Map repo -> collectRepo() result (or {error}).
// newRepos: discovered repos not yet in apps.json. Returns { doc, changes }.
export function mergeApps(current, results, { newRepos = [], now = new Date() } = {}) {
  const doc = structuredClone(current);
  doc.apps ||= [];
  const changes = [];
  for (const app of doc.apps) {
    const r = app.repo && results.get(app.repo);
    if (!r || r.error) continue;
    const before = JSON.stringify(app);
    for (const k of SYNCED_KEYS) if (r[k] != null) app[k] = r[k];
    for (const k of FILL_IF_EMPTY) {
      const v = k === "website" ? r.homepage : r[k];
      if (!app[k] && v) app[k] = v;
    }
    if (JSON.stringify(app) !== before) changes.push(app.id || app.repo);
  }
  for (const repo of newRepos) {
    const r = results.get(repo);
    if (!r || r.error || doc.apps.some(a => a.repo === repo)) continue;
    const app = blankApp(r);
    for (const k of SYNCED_KEYS) if (r[k] != null) app[k] = r[k];
    doc.apps.push(app);
    changes.push(`${app.id} (new)`);
  }
  if (changes.length) doc.updated = now.toISOString();
  return { doc, changes };
}

// Issues snapshot in the shape app.js expects. Private repos are left out unless
// listed in includePrivate, because the site is public. A repo that failed this
// run keeps its previous entry.
export function buildSnapshot(prev, results, repos, { includePrivate = [], now = new Date() } = {}) {
  const out = { generated_at: now.toISOString().replace(/\.\d{3}Z$/, "Z"), repos: {} };
  const changes = [];
  for (const repo of repos) {
    const r = results.get(repo);
    let entry;
    if (!r || r.error) entry = prev?.repos?.[repo];
    else if (r.private && !includePrivate.includes(repo)) entry = undefined;
    else entry = {
      issues: [...r.issues].sort((a, b) => b.number - a.number),
      milestones: [...r.milestones].sort((a, b) => a.title.localeCompare(b.title)),
    };
    if (!entry) continue;
    out.repos[repo] = entry;
    if (JSON.stringify(entry) !== JSON.stringify(prev?.repos?.[repo])) changes.push(repo);
  }
  for (const repo of Object.keys(prev?.repos || {})) if (!out.repos[repo]) changes.push(`${repo} (removed)`);
  return { doc: out, changes };
}

export const serialize = {
  apps: doc => JSON.stringify(doc, null, 2) + "\n",
  snapshot: doc => JSON.stringify(doc, null, 1) + "\n",
};
