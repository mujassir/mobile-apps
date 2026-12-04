# catalogue-sync

Keeps the [apps catalogue](https://mujassir.com/apps-catalogue/) up to date by itself. It runs in Docker on your machine, reads the app repos on GitHub every hour, rebuilds the page's data files and pushes them to the site repo **only when something changed**. GitHub Pages then republishes the site within a minute or two.

No Claude session is involved once it is running.

## What it does

The page lives in [`mujassir/mujassir`](https://github.com/mujassir/mujassir) under `docs/apps-catalogue/` and reads two files from `data/`:

| File | Updated by the sync |
|---|---|
| `apps.json` | Only the GitHub-derived fields of each app: `devVersion`, `mainVersion`, `minOS` and a `github` block (default branch, last push, stars, open issues, latest release). `bundleId`, `description` and `website` are filled in only when empty. App Store, TestFlight and release-plan fields are never touched: keep editing those by hand. `updated` gets a new timestamp whenever something changes, which tells browsers with local edits that the file is newer |
| `issues-snapshot.json` | Rebuilt from each repo's issues and milestones (pull requests left out), in the same shape the page already uses |

Each run:

1. Fetches the latest commit of the site repo into a small sparse clone (only the `data/` folder).
2. Works out which repos to read: every `repo` in `apps.json`, plus any of your repos tagged with the GitHub topic `mobile-app` (new ones are added to `apps.json` with blank App Store fields for you to fill in).
3. Reads each repo: details, issues, milestones, latest release, and `project.yml` on `develop` (falls back to `main`) for `MARKETING_VERSION (CURRENT_PROJECT_VERSION)`, deployment targets and bundle ID.
4. Compares the result with the files in the repo, ignoring timestamps. No difference, no commit.
5. Commits as `catalogue-sync` with a message like `apps-catalogue: sync from GitHub (ios-music-player, cassette)` and pushes. If someone pushed in the meantime, it starts again from the new commit.

A repo that fails to load keeps its previous data; the rest still update. Issues from **private** repos are not published (the site is public) unless the repo is listed in `includePrivateIssues`.

GitHub requests use ETags, so unchanged data costs no rate limit. A normal hourly run makes about 40 requests, against a limit of 5,000 an hour.

## Set up

### 1. Create the GitHub token

GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.

- **Resource owner:** mujassir
- **Expiration:** up to a year (note the date: see [Token expiry](#token-expiry))
- **Repository access:** Only select repositories: every app repo (ios-storage-manager, game-stay-low, ios-music-player, ios-fitness-app, video-editor, receipt-vault, and any new ones) **and** `mujassir/mujassir`. Or choose *All repositories* so new apps work without editing the token.
- **Repository permissions:**
  - Contents: **Read and write** (write is only used on `mujassir/mujassir`)
  - Issues: Read-only
  - Metadata: Read-only (selected automatically)

### 2. Configure

```bash
cd catalogue-sync
```

```bash
cp .env.example .env
```

Put the token in `.env` as `GITHUB_TOKEN=github_pat_…`. `.env` is git-ignored.

`config.json` holds the rest:

| Key | Meaning |
|---|---|
| `site.repo`, `site.branch`, `site.dataPath` | Where the page's data files live |
| `intervalMinutes` | How often to sync (the `SYNC_INTERVAL_MINUTES` env var overrides it) |
| `discover.owner`, `discover.topic` | Repos of this owner with this topic are added automatically. Remove `discover` to turn this off |
| `versionBranches` | Branches tried in order for the newest version |
| `branchOverrides` | Per repo, e.g. `{"mujassir/ios-fitness-app": ["cursor/improve-widgets-c5c3", "develop", "main"]}` |
| `excludeRepos` | Repos never to read, even if tagged |
| `includePrivateIssues` | Private repos whose issues may be published |

To have a new app picked up automatically, add the topic `mobile-app` to its repo on GitHub (repo page → ⚙ next to About → Topics).

### 3. Try it without pushing

```bash
docker compose build
```

```bash
docker compose run --rm -e DRY_RUN=true catalogue-sync node src/index.js --once
```

The log lists each repo with its issue count and version, then the files that would change.

To try a real push without touching the live page, push to a test branch (created from `main` on first use):

```bash
docker compose run --rm -e SITE_BRANCH=catalogue-sync-test catalogue-sync node src/index.js --once
```

### 4. Run it

```bash
docker compose up -d
```

It syncs at start and then every hour, and restarts with Docker (`restart: unless-stopped`). Make sure Docker itself starts at login (Docker Desktop → Settings → General → Start Docker Desktop when you sign in).

## Day to day

Open **http://localhost:8787/** for the dashboard. It refreshes every 5 seconds and shows:

- health, last successful sync, next sync, and the last commit pushed to the site;
- every repo from the last run, with its newest version, version on the default branch, open and total issues, milestones, last push and latest release (a repo that failed shows its error);
- the last 100 runs, with their trigger (schedule or manual), result, what changed and how many GitHub calls they made;
- the live log;
- a **Sync now** button, and links to the catalogue and the site repo.

The same information is available from a terminal:

| To | Run |
|---|---|
| Watch the log | `docker compose logs -f` |
| See everything on the dashboard as JSON | `curl localhost:8787/status` |
| Recent log lines | `curl localhost:8787/logs` |
| Sync now | `curl -X POST localhost:8787/sync` |
| Check health | `docker inspect --format '{{.State.Health.Status}}' catalogue-sync` |
| Apply a `config.json` change | `docker compose restart` |
| Update after pulling new code | `docker compose up -d --build` |
| Stop | `docker compose down` (add `-v` to also delete the cached clone) |

`/health` turns unhealthy (and Docker marks the container unhealthy) when there has been no successful run for two intervals.

### Editing App Store status by hand

Keep doing it as before: edit `apps.json` in `mujassir/mujassir` (or use the page's editor and Export). The sync always starts from the latest commit and only changes its own fields, so your edits are kept.

### Token expiry

Fine-grained tokens expire. When it does, the log shows `GitHub rejected the token (401)` and the container goes unhealthy. Create a new token, put it in `.env`, then `docker compose up -d`.

## Develop

Node.js 22, no dependencies.

```bash
npm test
```

The tests cover the merge rules and run the whole sync against a fake GitHub API and a local git repo. `GITHUB_API_URL` and `SITE_GIT_URL` point the service elsewhere for testing; `DATA_DIR` sets where the clone, ETag cache and `status.json` go (`./data` outside Docker).

| File | Role |
|---|---|
| `src/index.js` | Scheduler, one sync run, status server |
| `src/ui.js` | The dashboard page |
| `src/github.js` | GitHub REST client: pagination, ETag cache, rate-limit waits |
| `src/collect.js` | Reads one repo |
| `src/build.js` | Merge rules and file formats (no I/O) |
| `src/publish.js` | Sparse clone of the site repo, commit and push |
