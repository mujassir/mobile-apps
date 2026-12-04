// Reads everything the catalogue needs from GitHub, one repo at a time.
import { parseProjectYml, formatVersion } from "./build.js";

// Same shape as normalizeIssue() in docs/apps-catalogue/app.js, so the page reads it unchanged.
export function normalizeIssue(i) {
  return {
    number: i.number, title: i.title, state: i.state, html_url: i.html_url,
    labels: (i.labels || []).map(l => (typeof l === "string" ? l : l.name)),
    milestone: i.milestone?.title ?? null,
    created_at: i.created_at, closed_at: i.closed_at, updated_at: i.updated_at,
    assignees: (i.assignees || []).map(a => a.login), comments: i.comments,
  };
}

export function normalizeMilestone(m) {
  return {
    title: m.title, state: m.state, due_on: m.due_on,
    open_issues: m.open_issues, closed_issues: m.closed_issues,
    html_url: m.html_url, description: m.description,
  };
}

// Repos tagged with the discovery topic (e.g. "mobile-app").
export async function discoverRepos(gh, discover) {
  if (!discover?.owner || !discover?.topic) return [];
  const q = encodeURIComponent(`user:${discover.owner} topic:${discover.topic} archived:false`);
  const items = await gh.paginate(`search/repositories?q=${q}`);
  return items.map(r => r.full_name);
}

export async function collectRepo(gh, repo, { branches }) {
  const meta = await gh.get(`repos/${repo}`);
  const issues = (await gh.paginate(`repos/${repo}/issues?state=all`))
    .filter(i => !i.pull_request)
    .map(normalizeIssue);
  const milestones = (await gh.paginate(`repos/${repo}/milestones?state=all`)).map(normalizeMilestone);
  const release = await gh.get(`repos/${repo}/releases/latest`, { allow404: true });

  // Newest build: the first listed branch that has a project.yml. Also the default branch's version.
  let dev = null;
  for (const b of branches) {
    const yml = await gh.file(repo, "project.yml", b);
    if (yml) { dev = { branch: b, ...parseProjectYml(yml) }; break; }
  }
  let main = null;
  const mainYml = dev?.branch === meta.default_branch ? null : await gh.file(repo, "project.yml", meta.default_branch);
  if (dev?.branch === meta.default_branch) main = dev;
  else if (mainYml) main = { branch: meta.default_branch, ...parseProjectYml(mainYml) };

  return {
    repo,
    private: meta.private,
    description: meta.description || "",
    homepage: meta.homepage || "",
    github: {
      defaultBranch: meta.default_branch,
      pushedAt: meta.pushed_at,
      stars: meta.stargazers_count,
      openIssues: issues.filter(i => i.state === "open").length,
      archived: meta.archived,
      latestRelease: release ? { tag: release.tag_name, name: release.name || release.tag_name, date: release.published_at, url: release.html_url } : null,
      versionBranch: dev?.branch ?? null,
    },
    devVersion: dev ? formatVersion(dev.version, dev.build) : null,
    mainVersion: main ? formatVersion(main.version, main.build) : null,
    minOS: dev?.minOS || main?.minOS || null,
    bundleId: dev?.bundleId || main?.bundleId || null,
    issues,
    milestones,
  };
}
