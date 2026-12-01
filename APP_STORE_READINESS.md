# App Store readiness guide for AI agents

How to get one of these iOS apps ready for App Review so Apple can approve it on the first pass. It is written for an AI agent working in an app repo with the developer, and is based on what actually happened with RunCheck, Cassette, Offload and Cut & Weld (see the [app catalog](README.md#app-catalog)).

Most first-review delays here were not code bugs. They were missing information (Guideline 2.1), metadata problems (2.3), privacy setup (5.1), or an App Store Connect field that never saved. So check both sides: **the project** and **the App Store Connect record**.

## Ground rules for agents

- **The developer submits.** Never click *Submit for Review*, *Publish* on App Privacy, accept agreements, or answer export compliance without the developer's explicit yes in chat. These are attestations or release actions.
- **No credentials.** Don't type Apple ID, demo-account or OAuth passwords. Ask the developer to sign in or enter them.
- **Don't commit or push** unless asked. Repos often have release work uncommitted on `develop`; say so if you see it, because a shipped build must be rebuildable.
- **Don't guess.** If a value (app ID, URL status, review state) isn't confirmed by the code, App Store Connect or the developer, say it's unknown.
- **Every claim must be true of the code.** Reviewers test what the notes and privacy label say.
- **Leave a record.** Write the result to the repo (see [Outputs](#outputs)) so the next version starts from it.

## Conventions across these apps

Check each against the app; differences are fine but should be deliberate.

| Area | Convention |
|---|---|
| Project | Generated with XcodeGen. Edit `project.yml`, not the `.xcodeproj`, then regenerate. Versions are `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` there |
| Build numbers | Must go up with every upload. Raise `CURRENT_PROJECT_VERSION` before archiving |
| Network | None, except `UpdateChecker.swift`: at most once a day it asks `itunes.apple.com/lookup` for the latest version, sending only the app ID and country code. Don't add other requests or third-party SDKs without the developer's decision |
| App Privacy | **Data Not Collected.** Only true if nothing leaves the device for the developer; re-check whenever network code changes |
| Privacy manifest | `PrivacyInfo.xcprivacy` in the app **and every extension** (widgets, File Provider) that uses a required-reason API |
| Export compliance | `ITSAppUsesNonExemptEncryption = NO` in the Info.plist |
| URLs | `https://mujassir.com/<app>/` (marketing), `/<app>/privacy`, `/<app>/support`. Must return HTTP 200 before submitting |
| Availability | Free, 147 countries or regions: not the 27 EU countries (no DSA trader status) and not China mainland (no filings). Mac and Vision Pro off unless the app is tested there |
| Docs | `docs/appstore/` holds `metadata.md`, `review-notes.md`, `review-readiness.md` (Cassette uses `AppStore/`) |
| In-app review prompt | System `requestReview()` only, after a real success moment, at most once per version. No custom "Enjoying the app?" alert first (review-gating, 5.6.1) |

## Workflow

### 1. Identify the target

- App, version and build being submitted; App Store Connect app ID (in `UpdateChecker.swift` or `docs/appstore/metadata.md`).
- Platforms: iPhone only (`TARGETED_DEVICE_FAMILY 1`) or iPhone and iPad (`1,2`); macOS; Mac "Designed for iPad" (`SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD`).
- Special capabilities: HealthKit, CarPlay, Siri/App Intents, widgets, File Provider, CloudKit, App Groups, background modes.
- Read the previous `review-readiness.md` first: its lessons apply again.

### 2. Audit the project

Confirm each item by reading code; a grep hit is a lead, not a verdict.

| Check | How | Guideline |
|---|---|---|
| Runs on a real device, no crash in main flows | TestFlight on iPhone, and iPad if supported (developer does this) | 2.1 |
| No placeholder or debug content in Release | Grep `lorem`, `TODO`, `coming soon`; debug flags return false in Release | 2.1, 2.3 |
| Network code and SDKs match the privacy label | `URLSession`, `WKWebView`, `Package.resolved` | 5.1.1, 5.1.2 |
| Every `NS…UsageDescription` is used, specific, and every used API has one | Compare Info.plist keys with `HKHealthStore`, `PHPhotoLibrary`, `SFSpeechRecognizer`, `CLLocationManager`, … | 5.1.1 |
| Unreachable code still counts | Exclude unused features from the target in `project.yml` so the app doesn't ask for their permissions (RunCheck's GPS code) | 5.1.1 |
| Required-reason APIs declared | `UserDefaults`/`@AppStorage` CA92.1, App Group defaults 1C8F.1, disk space 85F4.1/E174.1, file timestamps C617.1/DDA9.1 | ITMS-91053 |
| Accounts → in-app deletion; third-party login → consider Sign in with Apple | Sign-up and login code | 5.1.1(v), 4.8 |
| Digital goods use In-App Purchase | Unlock or payment flows | 3.1.1 |
| User-generated content has report and block | Anything shared with other users | 1.2 |
| Release hygiene | `MTL_ENABLE_DEBUG_INFO: NO` for Release if the app has Metal (ITMS-91306); build number above the last upload | — |
| Background modes are each justified | `audio`, `processing`, `remote-notification`… explained in notes | 2.5.4 |
| "AI", "offline", "on-device" claims are true | On-device Apple frameworks (Vision, Speech on-device, Foundation Models) are fine | 2.3.1 |
| Health or medical wording | Say it isn't a medical device | 1.4.1 |

### 3. Audit App Store Connect

Use the browser with the developer signed in. Fields that most often block or delay a submission:

- **Screenshots for every required slot.** The iPhone slot asks for 6.1"/6.3" (1206 × 2622 or 1179 × 2556); 6.9" captures (1320 × 2868) need resizing. iPad 13" (2064 × 2752) is required whenever the app supports iPad. They must show the app in use (2.3.3).
- **Keywords, name, subtitle, description:** no other apps' names or trademarks (2.3.7). Drop `tiktok`, `reels`, `shorts`, `instagram`, `whatsapp`, provider names in keywords. Say "share to your favourite apps".
- **What's New is customer-facing.** No internal notes (an internal screenshot note slipped into RunCheck 1.2.0).
- **App Information → Content Rights** saved (Cut & Weld's was never saved). Age rating completed.
- **App Privacy** answered **and Published** (developer clicks Publish). Privacy policy URL live.
- **Support and Marketing URLs** return 200 (`curl -sI`).
- **Build** attached and processed; **release option** (manual or automatic) is what the developer wants.
- **Pricing and availability** match the conventions above; App Compliance only matters for regions where the app is offered.
- **Sign-in information**: a demo account only if login is required (Offload used a demo Dropbox account without two-step verification).
- Only one version can be in review or editable at a time.

To edit App Store Connect text fields (React-controlled): focus the field, select all, type the replacement, read the value back with JavaScript, press **Save**, and check Save went disabled.

### 4. Write the App Review notes

Apple paused Cassette 1.0.0 with **Guideline 2.1 – Information Needed** because the notes were a short "how to test" paragraph. Answer all six points on the **first** submission, in plain text under 4,000 characters:

```
1. WALKTHROUGH
Screen recording attached (or: none attached for this update; available on request). From launch, the main flow is: …
No accounts / user-generated content / paid content (or describe them).

2. PURPOSE AND TARGET AUDIENCE
Who it's for, the problem it solves, the value.

3. SETUP AND MAIN FEATURES
Login or sample files needed (or "No login is needed"). Numbered steps through the main features.
New in <version>: …

4. EXTERNAL SERVICES
"None, apart from …" the App Store update check. No SDKs, analytics, ads, auth, payment or AI services. Apple frameworks used on device.

5. REGIONAL DIFFERENCES
None. The app works the same in every region where it is available.

6. REGULATED INDUSTRY / THIRD-PARTY MATERIAL
Not applicable (or the documents).

Permissions: each one and why. Background modes and App Groups and why.
Privacy policy: https://mujassir.com/<app>/privacy
Support: https://mujassir.com/<app>/support
```

See `ios-fitness-app/docs/appstore/review-notes.md` for a complete example.

### 5. Screen recording

Required for new apps, strongly advised for big updates, and **not inherited** by a new version. Give the developer a shot list:

1. Start Screen Recording from Control Center on a physical device on the latest iOS, go to the Home Screen.
2. Open the app (fresh install, so onboarding and permission prompts show).
3. Walk the main flow, plus any login, account deletion, moderation or purchase.
4. Don't lock the device: iOS stops the recording.
5. AirDrop to the Mac, rename to a **lowercase `.mp4`** (App Store Connect rejects `.MP4`), drag onto App Review Information → Attachment.

### 6. Hand over

Fix what you can directly: `project.yml`, Info.plist strings, privacy manifests, metadata text, keywords, review notes. Then give the developer a short list of what only they can do, with paths:

- upload screenshots and the recording (prepare the files; the browser pane can't attach files)
- TestFlight pass on iPhone and iPad
- publish App Privacy, answer attestations
- *Add for Review → Submit for Review*, then confirm the status reads **Waiting for Review**

## Outputs

Write `docs/appstore/review-readiness.md` in the app repo (follow its docs layout) and keep the notes in `docs/appstore/review-notes.md` for reuse:

```markdown
# App Review readiness: <App> <version> (build <n>)

Checked on <date> against the App Review Guidelines, the App Store Connect setup and the code.

## Lessons from earlier reviews

## Checklist
| Area | Guideline | Status |
|---|---|---|
| … | 2.1 | OK. / **Fixed.** / **Done.** / **To do (you).** / Not applicable. |

## Screen recording: what to record

## Optional
```

In chat, lead with the verdict (ready, or what blocks it), then what you fixed, then the developer's to-do list. After submitting, update the app's row in the [app catalog](README.md#app-catalog).

## When a review comes back

- **2.1 Information Needed** is not a code rejection. Answer every numbered request in the notes or via Reply, attach what was asked, resubmit.
- **A real rejection:** quote the guideline, find the cause in the code or metadata, fix it, explain the fix in the reply.
- Add the lesson to [Lessons learned](#lessons-learned) below and to the app's readiness report.

## Lessons learned

| App | What happened | Do this instead |
|---|---|---|
| Cassette 1.0.0 | Paused under 2.1 Information Needed: short notes, no recording | Six-part notes and a recording on the first submission |
| Cut & Weld 1.0.0 | Content Rights never saved; `tiktok`, `reels`, `shorts` in keywords; app names in the description | Check Content Rights on App Information; no third-party names in metadata |
| Cut & Weld 1.0.0 | Upload warning ITMS-91306 for Metal shader source | `MTL_ENABLE_DEBUG_INFO: NO` for Release |
| Cut & Weld 1.0.0 | iPhone slot empty after it moved to 6.1"/6.3"; iPad slot empty | Fill every slot; iPad 13" whenever iPad is supported |
| Cut & Weld 1.0.0 | App Privacy answered but not published | Developer clicks Publish |
| RunCheck 1.2.0 | Privacy manifest missing App Group UserDefaults reason; widget had none | Manifest in every target: CA92.1 + 1C8F.1 |
| RunCheck 1.2.0 | Internal note slipped into What's New | Re-read customer-facing text before saving |
| RunCheck | GPS code in the target would need location and motion permissions | Exclude unused features from the target |
| Offload 1.0.1 | Custom "Enjoying Offload?" alert before the review prompt (review-gating) | System `requestReview()` only |
| Offload 1.0 | Shipped code left uncommitted on `develop` | Commit what ships so the build can be rebuilt |
| Screen recordings | Recording stopped when the device locked; an uppercase `.MP4` was rejected | Don't lock; rename to lowercase `.mp4` |
