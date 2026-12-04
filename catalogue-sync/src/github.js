// Minimal GitHub REST client: token auth, Link pagination, ETag cache
// (a 304 reply does not count against the rate limit), rate-limit waits.
import fs from "node:fs";
import path from "node:path";

const API = (process.env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");

export class GitHubError extends Error {
  constructor(status, message, url) {
    super(`${status} ${message} (${url})`);
    this.status = status;
    this.url = url;
  }
}

export class GitHub {
  constructor({ token, cacheFile, log = console }) {
    if (!token) throw new Error("GITHUB_TOKEN is not set");
    this.token = token;
    this.cacheFile = cacheFile;
    this.log = log;
    this.cache = new Map();
    this.calls = 0;
    this.notModified = 0;
    if (cacheFile && fs.existsSync(cacheFile)) {
      try { this.cache = new Map(Object.entries(JSON.parse(fs.readFileSync(cacheFile, "utf8")))); }
      catch { /* corrupt cache: start empty */ }
    }
  }

  saveCache() {
    if (!this.cacheFile) return;
    fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
    fs.writeFileSync(this.cacheFile, JSON.stringify(Object.fromEntries(this.cache)));
  }

  // Returns { body, headers, status }. 404 returns { status: 404, body: null } when allow404.
  async request(urlOrPath, { allow404 = false, accept = "application/vnd.github+json" } = {}) {
    const url = urlOrPath.startsWith("http") ? urlOrPath : `${API}/${urlOrPath.replace(/^\//, "")}`;
    const cached = this.cache.get(url);
    for (let attempt = 0; attempt < 4; attempt++) {
      const headers = {
        Accept: accept,
        Authorization: `Bearer ${this.token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "catalogue-sync",
      };
      if (cached?.etag) headers["If-None-Match"] = cached.etag;
      let res;
      try {
        res = await fetch(url, { headers });
      } catch (e) {
        await sleep(2000 * 2 ** attempt);
        if (attempt === 3) throw e;
        continue;
      }
      this.calls++;
      if (res.status === 304 && cached) {
        this.notModified++;
        return { status: 200, body: cached.body, link: cached.link };
      }
      if (res.ok) {
        const body = accept.includes("raw") ? await res.text() : await res.json();
        const etag = res.headers.get("etag");
        const link = res.headers.get("link");
        if (etag) this.cache.set(url, { etag, body, link });
        return { status: res.status, body, link };
      }
      if (res.status === 404 && allow404) return { status: 404, body: null };
      const remaining = res.headers.get("x-ratelimit-remaining");
      const retryAfter = res.headers.get("retry-after");
      if ((res.status === 403 || res.status === 429) && (remaining === "0" || retryAfter)) {
        const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
        const waitMs = retryAfter ? Number(retryAfter) * 1000 : Math.max(1000, reset - Date.now() + 1000);
        if (waitMs > 15 * 60 * 1000) throw new GitHubError(res.status, "rate limited; reset too far away", url);
        this.log.warn(`rate limited, waiting ${Math.round(waitMs / 1000)}s`);
        await sleep(waitMs);
        continue;
      }
      if (res.status >= 500 && attempt < 3) { await sleep(2000 * 2 ** attempt); continue; }
      let msg = res.statusText;
      try { msg = (await res.json()).message || msg; } catch { /* not json */ }
      throw new GitHubError(res.status, msg, url);
    }
    throw new Error(`gave up on ${url}`);
  }

  async get(p, opts) { return (await this.request(p, opts)).body; }

  // Follows Link rel="next" until done.
  async paginate(p) {
    const out = [];
    let next = p.includes("per_page") ? p : `${p}${p.includes("?") ? "&" : "?"}per_page=100`;
    for (let i = 0; next && i < 50; i++) {
      const { body, link } = await this.request(next);
      out.push(...(Array.isArray(body) ? body : body.items || []));
      next = parseNext(link);
    }
    return out;
  }

  // Raw file contents at a ref, or null if the file or branch doesn't exist.
  async file(repo, filePath, ref) {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const r = await this.request(`repos/${repo}/contents/${filePath}${q}`, { allow404: true, accept: "application/vnd.github.raw+json" });
    return r.status === 404 ? null : r.body;
  }
}

export function parseNext(link) {
  if (!link) return null;
  const m = link.split(",").map(s => s.trim()).find(s => /rel="next"/.test(s));
  return m ? m.slice(m.indexOf("<") + 1, m.indexOf(">")) : null;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
