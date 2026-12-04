#!/usr/bin/env node
// Refreshes data/issues-snapshot.json, the fallback the dashboard uses when
// the GitHub API can't be reached from the browser (rate limit, offline).
// Usage: node dashboard/scripts/sync-issues.mjs   (GITHUB_TOKEN optional)
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
const { apps } = JSON.parse(await readFile(join(dataDir, "apps.json"), "utf8"));
const headers = { Accept: "application/vnd.github+json", "User-Agent": "mobile-apps-dashboard" };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function gh(path) {
  const res = await fetch(`https://api.github.com/${path}`, { headers });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${path}`);
  return res.json();
}

const out = { generated_at: new Date().toISOString(), repos: {} };
for (const repo of [...new Set(apps.map(a => a.repo).filter(Boolean))]) {
  const issues = [];
  for (let page = 1; ; page++) {
    const batch = await gh(`repos/${repo}/issues?state=all&per_page=100&page=${page}`);
    issues.push(...batch.filter(i => !i.pull_request).map(i => ({
      number: i.number, title: i.title, state: i.state, html_url: i.html_url,
      labels: i.labels.map(l => l.name), milestone: i.milestone?.title ?? null,
      created_at: i.created_at, closed_at: i.closed_at, updated_at: i.updated_at,
      assignees: i.assignees.map(a => a.login), comments: i.comments,
    })));
    if (batch.length < 100) break;
  }
  const milestones = (await gh(`repos/${repo}/milestones?state=all&per_page=100`)).map(m => ({
    title: m.title, state: m.state, due_on: m.due_on, open_issues: m.open_issues,
    closed_issues: m.closed_issues, html_url: m.html_url, description: m.description,
  }));
  out.repos[repo] = { issues, milestones };
  console.log(`${repo}: ${issues.length} issues, ${milestones.length} milestones`);
}
await writeFile(join(dataDir, "issues-snapshot.json"), JSON.stringify(out, null, 1) + "\n");
