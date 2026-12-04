# mobile-apps
A parent repo (common ideas and improvements) for mobile apps repos

## Guides

- [Mobile Apps dashboard](dashboard/README.md): a small web app listing every app with its App Store and TestFlight versions, and a GitHub issues dashboard (planned, backlog, release plan).
- [App Store readiness guide for AI agents](APP_STORE_READINESS.md): how to get an app through App Review on the first pass, with the conventions these apps share and lessons from past reviews.

## App catalog

Every mobile app, with where its code lives and where it stands. Facts come from each repo's `project.yml`, entitlements, `UpdateChecker.swift` and `docs/appstore` notes, as of **1 December 2026**. Anything not confirmed there is marked *unknown*.

Versions are written `marketing (build)`. The repos keep work on `develop` and feature branches ahead of `main`, so the version on `main` is listed separately from the newest build.

### Summary

| App | Website | Repo | Bundle ID | Newest build | On `main` | App Store status |
|---|---|---|---|---|---|---|
| [RunCheck](#runcheck) | [mujassir.com/runcheck](https://mujassir.com/runcheck/) | [ios-fitness-app](https://github.com/mujassir/ios-fitness-app) | `com.mujassir.runcheck` | 1.3.0 (2), TestFlight | 1.2.0 (21) | 1.2.0 (21) waiting for review |
| [Cassette](#cassette) | [mujassir.com/cassette](https://mujassir.com/cassette/) | [ios-music-player](https://github.com/mujassir/ios-music-player) | `com.mujassir.Cassette` | 1.3.0 (3) | 1.2.0 (2) | *unknown* |
| [Offload](#offload) | [mujassir.com/offload](https://mujassir.com/offload/) | [ios-storage-manager](https://github.com/mujassir/ios-storage-manager) | `com.mujassir.offload` | 1.0.2 (1) | *unknown* | 1.0 (4) live; 1.0.1 (2) waiting for review |
| [Cut & Weld](#cut--weld) | [mujassir.com/cutnweld](https://mujassir.com/cutnweld/) | [video-editor](https://github.com/mujassir/video-editor) | `com.mujassir.cutnweld` | 1.1.0 (7), TestFlight | 1.1.0 (5) | *unknown* |
| [Receipt Vault](#receipt-vault) | *none yet* | [receipt-vault](https://github.com/mujassir/receipt-vault) | `com.mujassir.receiptvault` | *unknown* | README only | *unknown* |

### Common features

Features every app should have, and where each one stands. Checked against each repo's `develop` branch on 1 December 2026. Receipt Vault has no app code yet, so it has none of them.

| Feature | RunCheck | Cassette | Offload | Cut & Weld |
|---|---|---|---|---|
| [Appearance setting](#appearance-setting) | ✅ | ❌ | ✅ | ❌ (always dark) |
| [Ask for review](#ask-for-review) | ✅ | ❌ | ✅ | ✅ |
| [What's New screen](#whats-new-screen) | ✅ since 1.3.0 | ✅ since 1.3.0 | ✅ since 1.0.2 | ✅ since 1.1.0 (7) |

#### Appearance setting

A System / Light / Dark choice in Settings, applied to the whole app.

| App | Status |
|---|---|
| RunCheck | Implemented. You → Appearance (`AppAppearance` in `Stride/Models/AppSettings.swift`). Applied on the window rather than with `preferredColorScheme`, so sheets and alerts follow it too |
| Cassette | Not implemented. Follows the system setting |
| Offload | Implemented. Settings → Appearance (`AppAppearance` in `Services/Support/AppSettings.swift`), applied with `preferredColorScheme` in `RootView` |
| Cut & Weld | Not implemented. The editor is always dark (`preferredColorScheme(.dark)` on each screen) |

#### Ask for review

Apple's own rating sheet (`AppStore.requestReview` / `\.requestReview`), shown after a moment of success. Shared rules: no custom "Enjoying the app?" alert before it (Guideline 5.6.1), at most once per app version, and never again once the person has sent feedback. iOS itself also limits the sheet to three times a year.

| App | Status and conditions |
|---|---|
| RunCheck | Implemented (`Stride/Services/AppReviewPrompt.swift`). Opened on **more than 5 different days**, then either: a daily goal met on **2 days in a row** or on **4 of the past 7 days**, or stats **shared more than 5 times** |
| Cassette | Not implemented |
| Offload | Implemented (`ReviewPromptTracker`, asked from `App/RootView.swift`). Opened on **more than 5 different days** and **more than 5 successful cloud uploads**; asked right after an upload finishes (or on next launch if one was pending). Send Feedback in Settings stops future asks |
| Cut & Weld | Implemented (`App/AppReviewPrompt.swift`, `ASK-1`…`ASK-5`). Opened on **more than 5 different days** and **more than 3 successful exports**; asked right after an export finishes, or once the share sheet closes after "Export & Share". The custom "Enjoying Cut & Weld?" alert in TestFlight 1.1.0 (6) was removed in 1.1.0 (7) |

#### What's New screen

A one-time sheet the first time an updated version opens. New installs skip it.

| App | Status |
|---|---|
| RunCheck | Implemented in 1.3.0 (`Stride/Views/WhatsNew.swift`). Shows features for versions listed in `releases`; remembers `whatsNew.lastSeenVersion` |
| Cassette | Implemented in 1.3.0 (`MusicPlayer/WhatsNew.swift`). Same approach as RunCheck; shown before the update alert |
| Offload | Implemented in 1.0.2 (`Features/WhatsNew/WhatsNewView.swift`). Bump `edition` to announce a release; can be reopened from Settings → What's New |
| Cut & Weld | Implemented in 1.1.0 (7) (`EditorKit/WhatsNew.swift`, sheet in `App/WhatsNewView.swift`, `WHN-1`…`WHN-5`). Same approach as RunCheck; shown before the update alert. Earlier versions are detected by an existing project or an earlier update check |

### RunCheck

| | |
|---|---|
| App Store name | RunCheck: Walk & Run Stats |
| Repo | [mujassir/ios-fitness-app](https://github.com/mujassir/ios-fitness-app) (Xcode project and targets are still named Stride) |
| Website | https://mujassir.com/runcheck/ |
| Bundle ID | `com.mujassir.runcheck` |
| App Store ID | 6838771772 |
| Versions | 1.2.0 (21) on `main`, submitted for review 29 Nov 2026 (waiting for review, automatic release). 1.3.0 (2) uploaded to TestFlight 1 Dec 2026 (branch `cursor/improve-widgets-c5c3`) |
| Platform | iOS, iPhone only |
| Deployment target | iOS 18.0 |
| Category | Health & Fitness (primary), Sports (secondary) |
| Extensions | `RunCheckWidgets` WidgetKit extension (`com.mujassir.runcheck.widgets`) |
| App Group | `group.com.mujassir.runcheck` |
| Privacy | https://mujassir.com/runcheck/privacy |
| Support | https://mujassir.com/runcheck/support |
| Availability | Free; 147 countries or regions (not the EU or China mainland) |

### Cassette

| | |
|---|---|
| App Store name | Cassette: Offline Music Player |
| Repo | [mujassir/ios-music-player](https://github.com/mujassir/ios-music-player) |
| Website | https://mujassir.com/cassette/ |
| Bundle ID | `com.mujassir.Cassette` (the iOS and macOS apps share it) |
| App Store ID | 6838230184 |
| Versions | 1.2.0 (2) on `main`; 1.3.0 (3) on `develop` |
| App Store status | *unknown* (release notes exist for 1.1, 1.2 and 1.3) |
| Platform | iOS (iPhone and iPad) and macOS |
| Deployment target | iOS 17.0, macOS 15.0 |
| Extensions | `CassetteWidgets` (Now Playing widget, `com.mujassir.Cassette.widgets`); CarPlay; Siri and App Intents |
| App Group | `group.com.mujassir.Cassette` |
| Privacy | https://mujassir.com/cassette/privacy |
| Support | https://mujassir.com/cassette/support |

### Offload

| | |
|---|---|
| App Store name | *unknown* (display name is Offload) |
| Repo | [mujassir/ios-storage-manager](https://github.com/mujassir/ios-storage-manager) (project is named StorageManager) |
| Website | https://mujassir.com/offload/ |
| Bundle ID | `com.mujassir.offload` (set in the git-ignored `Secrets.xcconfig`; the committed default is a placeholder) |
| App Store ID | 6838749858 · https://apps.apple.com/app/id6838749858 |
| Versions | 1.0 (4) live since 1 Dec 2026. 1.0.1 (2) submitted for review 1 Dec 2026 (waiting for review). 1.0.2 (1) on `develop` |
| Platform | iOS (iPhone and iPad) |
| Deployment target | iOS 26.0 |
| Extensions | File Provider (`.files`, shows moved videos in the Files app); Home Screen widget (`.widgets`) |
| App Group | `group.com.mujassir.offload`; iCloud container `iCloud.com.mujassir.offload` |
| Privacy | https://mujassir.com/offload/privacy/ |
| Support | https://mujassir.com/offload/ (terms: https://mujassir.com/offload/terms/) |
| Availability | 147 countries or regions |

### Cut & Weld

| | |
|---|---|
| App Store name | Cut & Weld: Video Editor |
| Repo | [mujassir/video-editor](https://github.com/mujassir/video-editor) (project is named Cutline) |
| Website | https://mujassir.com/cutnweld/ |
| Bundle ID | `com.mujassir.cutnweld` |
| App Store ID | 6838707697 |
| Versions | 1.1.0 (5) on `main`. 1.1.0 (7) uploaded to TestFlight 1 Dec 2026 from `develop`, to submit once the current version is approved (replaces 1.1.0 (6)) |
| App Store status | *unknown* (docs mention an App Review follow-up on the current version) |
| Platform | iOS (iPhone and iPad); an Android port is in progress in `android/` |
| Deployment target | iOS 26.0 |
| Category | Photo & Video (primary), Entertainment (secondary) |
| Extensions | None. The `EditorKit` framework holds the editing engine |
| Privacy | https://mujassir.com/cutnweld/privacy |
| Support | https://mujassir.com/cutnweld/support (terms: https://mujassir.com/cutnweld/terms) |
| Availability | Free; 147 countries or regions (not the EU or China mainland) |

### Receipt Vault

| | |
|---|---|
| App Store name | Receipt Vault: Keep it Safe |
| Repo | [mujassir/receipt-vault](https://github.com/mujassir/receipt-vault) (README only on GitHub so far) |
| Website | *none yet* (mujassir.com/receiptvault returns 404) |
| Bundle ID | `com.mujassir.receiptvault` |
| What it does | Privacy-first iOS app to store and organize receipts, purchases and warranties |
| App Store ID | *unknown* |
| Version | *unknown* |
| App Store status | *unknown* |
| Platform | iOS |
| Deployment target | *unknown* |
| Extensions | *unknown* |
| Privacy / Support | *unknown* |

### Planned (no app code yet)

| Repo | Notes |
|---|---|
| [demo-recorder](https://github.com/mujassir/demo-recorder) | Screen recorder. Feature spec and plan in `docs/` |
| [four-in-row](https://github.com/mujassir/four-in-row) | Four-in-a-row game. README only |
| [pang-bubble-game](https://github.com/mujassir/pang-bubble-game) | Bubble-splitting arcade game in Godot 4.3+. Target platforms and bundle ID *unknown* |
