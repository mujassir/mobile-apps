# Mobile Apps dashboard

A small web app with no build step. It does two things:

- **Apps & versions**: every mobile app with its details (repo, bundle ID, App Store ID, platforms, minimum OS, category), its App Store version and status, its TestFlight builds, and a release plan. These are **entered by hand**; there is no App Store Connect integration yet.
- **Issues dashboard**: GitHub issue counts for each app, by category, with a release plan built from GitHub milestones and an issue list you can filter.

## Run it

Serve this folder over HTTP (opening `index.html` from disk won't load the JSON):

```bash
python3 -m http.server 8000 --directory dashboard
```

Then open http://localhost:8000.

## Live site

Published at https://mujassir.com/apps-catalogue/ from `docs/apps-catalogue/` in [mujassir/mujassir](https://github.com/mujassir/mujassir) (GitHub Pages). The public page is read-only; add `?edit` to the URL to show the editing controls (edits still stay in your own browser). To update the site, copy this folder's `index.html`, `app.js`, `styles.css` and `data/` there.

## Data

| File | What it holds |
|---|---|
| `data/apps.json` | Seed app catalog: details, App Store version, TestFlight builds, planned releases |
| `data/issues-snapshot.json` | Issue and milestone snapshot, used when GitHub can't be reached |

Edits made in the app are saved in the browser (`localStorage`). To keep them, use **Export JSON** and replace `data/apps.json` with the file. **Reset to seed** discards browser edits.

Issues are read live from the GitHub API (all five repos are public, so no token is needed) and cached for 15 minutes. Unauthenticated requests are limited to 60 an hour. To raise that limit, add a token under **Apps & versions → Settings**; it is kept only in your browser. If GitHub can't be reached, the dashboard falls back to the snapshot. To refresh the snapshot:

```bash
node dashboard/scripts/sync-issues.mjs
```

## Issue categories

Each issue falls into exactly one category, checked in this order:

| Category | Rule |
|---|---|
| Closed | Issue is closed |
| Dev complete | Open, labelled `dev complete` |
| Planned | Open, in a milestone |
| Roadmap | Open, labelled `roadmap`, no milestone |
| Backlog | Any other open issue |

**Release plan**: each GitHub milestone becomes a release row, merged with any releases entered by hand that share its name. Progress is the share of the milestone's issues that are closed or dev complete.
