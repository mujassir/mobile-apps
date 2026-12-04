// The dashboard served at http://localhost:8787/. One self-contained page that
// polls /status and /logs; no build step, no external assets.
export const page = () => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Catalogue Sync</title>
<style>
  :root { color-scheme: light dark;
    --bg:#f6f7f9; --card:#fff; --fg:#1b1f24; --muted:#67707c; --line:#e3e6ea; --accent:#2563eb;
    --good:#15803d; --good-bg:#dcfce7; --warn:#a16207; --warn-bg:#fef3c7; --crit:#b91c1c; --crit-bg:#fee2e2; --code:#f0f2f5; }
  @media (prefers-color-scheme: dark) { :root {
    --bg:#0f1216; --card:#171b21; --fg:#e6e8eb; --muted:#9aa3ad; --line:#2a3038; --accent:#60a5fa;
    --good:#4ade80; --good-bg:#14321f; --warn:#facc15; --warn-bg:#3a2f0b; --crit:#f87171; --crit-bg:#3b1515; --code:#0b0e12; } }
  * { box-sizing: border-box; }
  body { margin:0; font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif; background:var(--bg); color:var(--fg); }
  a { color:var(--accent); text-decoration:none; } a:hover { text-decoration:underline; }
  header { display:flex; flex-wrap:wrap; gap:12px; align-items:center; padding:16px 24px; background:var(--card); border-bottom:1px solid var(--line); position:sticky; top:0; z-index:1; }
  header h1 { font-size:18px; margin:0 8px 0 0; }
  header .spacer { flex:1; }
  main { max-width:1200px; margin:0 auto; padding:20px 24px 48px; display:grid; gap:20px; }
  .btn { font:inherit; padding:7px 14px; border-radius:8px; border:1px solid var(--line); background:var(--card); color:var(--fg); cursor:pointer; }
  .btn.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  .btn:disabled { opacity:.6; cursor:default; }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:12px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:14px 16px; }
  .card .k { color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
  .card .v { font-size:20px; font-weight:600; margin-top:4px; }
  .card .s { color:var(--muted); font-size:12px; margin-top:2px; }
  section.panel { background:var(--card); border:1px solid var(--line); border-radius:12px; overflow:hidden; }
  section.panel h2 { font-size:15px; margin:0; padding:12px 16px; border-bottom:1px solid var(--line); display:flex; gap:8px; align-items:center; }
  section.panel h2 .muted { font-weight:400; }
  .scroll { overflow-x:auto; }
  table { width:100%; border-collapse:collapse; }
  th, td { text-align:left; padding:8px 16px; border-bottom:1px solid var(--line); vertical-align:top; white-space:nowrap; }
  th { color:var(--muted); font-weight:500; font-size:12px; }
  tr:last-child td { border-bottom:0; }
  td.wrap { white-space:normal; }
  .num { text-align:right; font-variant-numeric:tabular-nums; }
  .muted { color:var(--muted); }
  .pill { display:inline-block; padding:1px 9px; border-radius:999px; font-size:12px; font-weight:600; background:var(--code); color:var(--muted); }
  .pill.good { background:var(--good-bg); color:var(--good); }
  .pill.warn { background:var(--warn-bg); color:var(--warn); }
  .pill.crit { background:var(--crit-bg); color:var(--crit); }
  .banner { padding:12px 16px; border-radius:12px; background:var(--crit-bg); color:var(--crit); border:1px solid var(--crit); white-space:pre-wrap; }
  .banner.warn { background:var(--warn-bg); color:var(--warn); border-color:var(--warn); }
  pre.log { margin:0; padding:12px 16px; max-height:360px; overflow:auto; background:var(--code); font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace; white-space:pre-wrap; }
  pre.log .warn { color:var(--warn); } pre.log .error { color:var(--crit); } pre.log .t { color:var(--muted); }
  code { font:12px ui-monospace,SFMono-Regular,Menlo,monospace; background:var(--code); padding:1px 5px; border-radius:4px; }
  details summary { cursor:pointer; color:var(--accent); }
  .help td:first-child { white-space:normal; }
  footer { color:var(--muted); font-size:12px; text-align:center; }
</style>
</head>
<body>
<header>
  <h1>Apps Catalogue Sync</h1>
  <span id="health" class="pill">…</span>
  <span id="mode"></span>
  <span class="spacer"></span>
  <span id="updated" class="muted"></span>
  <a id="site-link" class="btn" target="_blank" rel="noopener">Open catalogue ↗</a>
  <a id="repo-link" class="btn" target="_blank" rel="noopener">Site repo ↗</a>
  <button id="sync" class="btn primary">Sync now</button>
</header>
<main>
  <div id="banner"></div>
  <div class="cards" id="cards"></div>

  <section class="panel">
    <h2>Repositories <span class="muted" id="repos-note"></span></h2>
    <div class="scroll"><table id="repos"></table></div>
  </section>

  <section class="panel">
    <h2>Sync history <span class="muted">(last 100 runs)</span></h2>
    <div class="scroll"><table id="history"></table></div>
  </section>

  <section class="panel">
    <h2>Log <span class="spacer" style="flex:1"></span><label class="muted" style="font-size:12px"><input type="checkbox" id="follow" checked> follow</label></h2>
    <pre class="log" id="log"></pre>
  </section>

  <section class="panel">
    <h2>Checking health from a terminal</h2>
    <div class="scroll"><table class="help">
      <tr><th>What</th><th>Command</th></tr>
      <tr><td>Health (HTTP 200 healthy, 503 not)</td><td><code>curl localhost:8787/health</code></td></tr>
      <tr><td>Everything on this page as JSON</td><td><code>curl localhost:8787/status</code></td></tr>
      <tr><td>Sync now</td><td><code>curl -X POST localhost:8787/sync</code></td></tr>
      <tr><td>Container state and Docker health</td><td><code>docker compose ps</code></td></tr>
      <tr><td>Follow the full log</td><td><code>docker compose logs -f</code></td></tr>
      <tr><td>Apply a config.json change</td><td><code>docker compose restart</code></td></tr>
      <tr><td>After a new token in .env</td><td><code>docker compose up -d</code></td></tr>
    </table></div>
  </section>
  <footer>Refreshes every 5 seconds · <a href="/status">/status</a> · <a href="/health">/health</a> · <a href="/logs">/logs</a></footer>
</main>
<script>
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
  const ago = iso => {
    if (!iso) return "never";
    const s = Math.round((Date.now() - Date.parse(iso)) / 1000), a = Math.abs(s);
    const t = a < 60 ? a + "s" : a < 3600 ? Math.round(a / 60) + " min" : a < 86400 ? Math.round(a / 3600) + " h" : Math.round(a / 86400) + " d";
    return s >= 0 ? t + " ago" : "in " + t;
  };
  const when = iso => iso ? '<span title="' + esc(new Date(iso).toLocaleString()) + '">' + ago(iso) + "</span>" : '<span class="muted">—</span>';
  const pill = (text, cls) => '<span class="pill ' + (cls || "") + '">' + esc(text) + "</span>";
  const gh = r => "https://github.com/" + r;
  const RESULT = { pushed: "good", "no changes": "", "dry run": "warn", "nothing to commit": "", error: "crit" };

  function render(st) {
    $("#health").outerHTML = '<span id="health" class="pill ' + (st.running ? "warn" : st.healthy ? "good" : "crit") + '">' +
      (st.running ? "● Syncing…" : st.healthy ? "● Healthy" : "✕ Unhealthy") + "</span>";
    $("#mode").innerHTML = st.dryRun ? pill("DRY RUN: nothing is pushed", "warn") : "";
    $("#sync").disabled = st.running;
    $("#sync").textContent = st.running ? "Syncing…" : "Sync now";
    $("#site-link").href = st.site.url || gh(st.site.repo);
    $("#repo-link").href = gh(st.site.repo) + "/tree/" + st.site.branch + "/" + st.site.dataPath;
    $("#updated").textContent = "Updated " + new Date().toLocaleTimeString();

    const last = st.history[0];
    $("#banner").innerHTML = st.lastError
      ? '<div class="banner' + (st.healthy ? " warn" : "") + '"><b>' + (st.healthy ? "Warning" : "Error") + ":</b> " + esc(st.lastError) + "</div>"
      : (!st.healthy ? '<div class="banner">No successful sync for more than two intervals.</div>' : "");

    const repoCount = st.repos.length, failed = st.repos.filter(r => r.error).length;
    const cards = [
      ["Last successful sync", when(st.lastSuccess), st.lastSuccess ? new Date(st.lastSuccess).toLocaleString() : "No sync has succeeded yet"],
      ["Next sync", st.running ? "Running now" : st.nextRun ? when(st.nextRun) : "—", "Every " + st.intervalMinutes + " min"],
      ["Last push to site", st.lastCommit ? '<a href="' + esc(st.lastCommit.url || gh(st.site.repo) + "/commit/" + st.lastCommit.sha) + '" target="_blank" rel="noopener">' + esc(st.lastCommit.sha) + "</a>" : "none yet",
        st.lastCommit ? ago(st.lastCommit.at) : st.site.repo + "@" + st.site.branch],
      ["Repositories", repoCount + (failed ? ' <span class="pill crit">' + failed + " failed</span>" : ""), st.config.discover ? "Topic: " + st.config.discover.topic : "No topic discovery"],
      ["Last run", last ? pill(last.result, RESULT[last.result]) : "—", last ? (last.calls ?? 0) + " GitHub calls, " + (last.notModified ?? 0) + " cached · " + ((last.durationMs || 0) / 1000).toFixed(1) + "s" : ""],
      ["Running since", when(st.startedAt), st.runs + " run" + (st.runs === 1 ? "" : "s") + " since start"],
    ];
    $("#cards").innerHTML = cards.map(([k, v, s]) => '<div class="card"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("");

    $("#repos-note").textContent = repoCount ? "(from the last run)" : "";
    $("#repos").innerHTML = '<tr><th>Repository</th><th>Status</th><th>Newest version</th><th>On default branch</th><th class="num">Open issues</th><th class="num">All issues</th><th class="num">Milestones</th><th>Last push</th><th>Latest release</th></tr>' +
      (st.repos.map(r => r.error
        ? '<tr><td><a href="' + gh(r.repo) + '" target="_blank" rel="noopener">' + esc(r.repo) + '</a></td><td colspan="8" class="wrap">' + pill("error", "crit") + " " + esc(r.error) + "</td></tr>"
        : '<tr><td><a href="' + gh(r.repo) + '" target="_blank" rel="noopener">' + esc(r.repo) + "</a>" + (r.new ? " " + pill("new", "warn") : "") + "</td>" +
          "<td>" + (r.private ? (r.published ? pill("private, published", "warn") : pill("private, issues hidden")) : pill("ok", "good")) + "</td>" +
          "<td>" + esc(r.devVersion || "—") + (r.versionBranch ? ' <span class="muted">' + esc(r.versionBranch) + "</span>" : "") + "</td>" +
          "<td>" + esc(r.mainVersion || "—") + "</td>" +
          '<td class="num"><a href="' + gh(r.repo) + '/issues" target="_blank" rel="noopener">' + r.open + "</a></td>" +
          '<td class="num">' + r.issues + '</td><td class="num">' + r.milestones + "</td>" +
          "<td>" + when(r.pushedAt) + "</td><td>" + esc(r.latestRelease || "—") + "</td></tr>").join("")
        || '<tr><td colspan="9" class="muted">No sync has finished yet.</td></tr>');

    $("#history").innerHTML = '<tr><th>When</th><th>Trigger</th><th>Result</th><th>Changes</th><th class="num">GitHub calls</th><th class="num">Duration</th></tr>' +
      (st.history.map(h => "<tr><td>" + when(h.at) + '</td><td class="muted">' + esc(h.trigger) + "</td>" +
        "<td>" + pill(h.result || "running", RESULT[h.result]) + (h.commit ? ' <a href="' + gh(st.site.repo) + "/commit/" + esc(h.commit) + '" target="_blank" rel="noopener">' + esc(h.commit) + "</a>" : "") + "</td>" +
        '<td class="wrap">' + (h.error ? '<span class="muted">' + esc(h.error) + "</span>"
          : h.changes?.length ? "<details><summary>" + h.changes.length + " change" + (h.changes.length === 1 ? "" : "s") + "</summary>" + h.changes.map(esc).join("<br>") + "</details>"
          : '<span class="muted">—</span>') +
          (h.failed?.length ? "<br>" + pill(h.failed.length + " repo(s) failed", "crit") : "") + "</td>" +
        '<td class="num">' + (h.calls ?? "—") + (h.notModified ? ' <span class="muted">(' + h.notModified + " cached)</span>" : "") + "</td>" +
        '<td class="num">' + (h.durationMs != null ? (h.durationMs / 1000).toFixed(1) + "s" : "—") + "</td></tr>").join("")
        || '<tr><td colspan="6" class="muted">No runs yet.</td></tr>');
  }

  function renderLog(lines) {
    const el = $("#log");
    el.innerHTML = lines.map(l => '<span class="t">' + esc(new Date(l.at).toLocaleTimeString()) + '</span> <span class="' + l.level + '">' + esc(l.line) + "</span>").join("\\n") || '<span class="t">No log lines yet.</span>';
    if ($("#follow").checked) el.scrollTop = el.scrollHeight;
  }

  async function refresh() {
    try {
      const [st, logs] = await Promise.all([fetch("/status").then(r => r.json()), fetch("/logs").then(r => r.json())]);
      render(st); renderLog(logs);
    } catch (e) {
      $("#health").outerHTML = '<span id="health" class="pill crit">✕ Service not reachable</span>';
    }
  }

  $("#sync").addEventListener("click", async () => {
    $("#sync").disabled = true;
    await fetch("/sync", { method: "POST" }).catch(() => {});
    setTimeout(refresh, 300);
  });
  refresh();
  setInterval(refresh, 5000);
})();
</script>
</body>
</html>`;
