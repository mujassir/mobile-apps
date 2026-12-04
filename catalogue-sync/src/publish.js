// Keeps a small sparse clone of the site repo and pushes changed data files.
// The token is passed per command as an HTTP header and never written to .git/config.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";

const run = promisify(execFile);

export class SiteRepo {
  constructor({ dir, repo, branch, baseBranch, dataPath, token, author, log = console }) {
    Object.assign(this, { dir, repo, branch, baseBranch, dataPath, token, author, log });
    this.url = process.env.SITE_GIT_URL || `https://github.com/${repo}.git`;
    const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
    this.authArgs = ["-c", `http.extraHeader=Authorization: Basic ${basic}`];
  }

  async git(args, { auth = false } = {}) {
    const { stdout } = await run("git", [...(auth ? this.authArgs : []), ...args], {
      cwd: this.dir, maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return stdout.trim();
  }

  // Fresh copy of the branch tip: clone once, then fetch + hard reset each run.
  async sync() {
    if (!fs.existsSync(path.join(this.dir, ".git"))) {
      fs.mkdirSync(this.dir, { recursive: true });
      await this.git(["init", "-q", "-b", this.branch]);
      await this.git(["remote", "add", "origin", this.url]);
      await this.git(["sparse-checkout", "set", "--no-cone", `/${this.dataPath}/`]);
    }
    const fetch = ref => this.git(["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", ref], { auth: true });
    try {
      await fetch(this.branch);
    } catch (e) {
      // A branch that doesn't exist yet (e.g. a test branch) starts from baseBranch.
      if (!/couldn't find remote ref/i.test(e.stderr || e.message) || !this.baseBranch || this.baseBranch === this.branch) throw e;
      this.log.info(`branch ${this.branch} not found on ${this.repo}; starting it from ${this.baseBranch}`);
      await fetch(this.baseBranch);
    }
    // auth here too: with a partial clone, checkout downloads the data files on demand.
    await this.git(["checkout", "-q", "-f", "-B", this.branch, "FETCH_HEAD"], { auth: true });
    await this.git(["reset", "-q", "--hard", "FETCH_HEAD"], { auth: true });
    await this.git(["clean", "-q", "-fd"]);
  }

  read(name) {
    const f = path.join(this.dir, this.dataPath, name);
    return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
  }

  write(name, text) {
    const f = path.join(this.dir, this.dataPath, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, text);
  }

  // Commits and pushes if the working tree differs. Returns the new commit sha or null.
  async commitAndPush(message) {
    await this.git(["add", "-A", "--sparse", this.dataPath]);
    const staged = await this.git(["diff", "--cached", "--name-only"]);
    if (!staged) return null;
    await this.git(["-c", `user.name=${this.author.name}`, "-c", `user.email=${this.author.email}`, "commit", "-q", "-m", message]);
    await this.git(["push", "-q", "origin", `HEAD:refs/heads/${this.branch}`], { auth: true });
    return this.git(["rev-parse", "--short", "HEAD"]);
  }
}
