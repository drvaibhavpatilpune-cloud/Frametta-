# Frametta — Native iOS & Android build

This project is a **Capacitor 7** wrap of the Frametta Vite/React web app. The web UI is identical to the original — the wrapper adds native photo picking, save-to-photos, share-sheet, and store-ready permission descriptions on top.

- **App ID:** `com.frametta.app`
- **App name:** `Frametta`
- **Platforms:** iOS 13+ and Android 6.0+ (API 23+)
- **Web build output:** `dist/`
- **Capacitor version:** 7 (core, iOS, Android)

---

## What was added on top of the original web app

| Layer | File | What it does |
| --- | --- | --- |
| Native bridge | `src/native.js` | Wraps Capacitor Camera / Filesystem / Share / StatusBar / SplashScreen with graceful web fallbacks |
| App bootstrap | `src/main.jsx` | Calls `initNativeShell()` (splash hide + status bar) and imports `index.css` |
| Global styles | `src/index.css` | Installs Tailwind base + safe-area + iOS text-selection tweaks |
| Tailwind config | `tailwind.config.js`, `postcss.config.js` | Compiles all Tailwind classes used by `App.jsx` (original app relied on the Claude Artifacts CDN) |
| Native picker | `src/App.jsx` — `handleNativePick()` | On iOS/Android the "Upload" button opens the Capacitor Camera prompt (Photo library / Camera). Web still uses `<input type="file">`. |
| Native save/share | `src/App.jsx` — export modal | Adds "Save to Photos" and "Share" buttons when running on device. On Android, writes to `Pictures/Frametta/` (Gallery picks it up). On iOS, opens the share sheet so the user can tap "Save Image". |
| Android manifest | `android/app/src/main/AndroidManifest.xml` | Camera + `READ_MEDIA_IMAGES` + legacy `READ/WRITE_EXTERNAL_STORAGE` (SDK-gated). |
| iOS Info.plist | `ios/App/App/Info.plist` | `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription`. |
| Capacitor config | `capacitor.config.json` | Sets `appId`, `appName`, splash screen, dark status bar, iOS content inset. |

## Development workflow

```bash
# 1. Install everything
npm install

# 2. Rebuild the web app whenever you change src/
npm run build

# 3. Copy the fresh dist/ into the native shells
npx cap sync
```

You only need to run `npx cap sync` when web assets or Capacitor plugins change. Native code edits (e.g. tweaking `Info.plist`) don't need a resync.

## Testing in a browser

```bash
npm run dev
# open http://localhost:5173
```

On web, the app runs unchanged — native code paths (`isNative()` check in `src/native.js`) short-circuit to the pre-existing `<input type=file>` upload and long-press save UX.

---

## Over-the-air (OTA) updates via OtaKit

Frametta ships with **OtaKit** wired in so you can push web-code changes (React / JS / CSS / new frames / bug fixes / text tweaks) directly to users' phones **without a new App Store or Play Store review** each time.

### One-time OtaKit account setup

1. Sign up at **[otakit.app](https://www.otakit.app)** (free tier: 10,000 updates / month, no credit card, no MAU tracking).
2. Create an app in the dashboard using bundle ID `com.frametta.app`.
3. Copy the OtaKit App ID (looks like `app_xxxxxxxx` — NOT the same as the Capacitor bundle ID).
4. Open `capacitor.config.json` and replace `app_REPLACE_WITH_YOUR_OTAKIT_APP_ID` with your real value.
5. Generate a CLI API token from the dashboard → **Settings → API Tokens**.
6. Export it before running any release command (never commit this to git):
   ```bash
   export OTAKIT_TOKEN='otakit_sk_YOUR_TOKEN_HERE'
   ```
   Add it to your shell rc file so you don't have to re-export on every terminal session.

### Channel setup — you have two: `staging` and `production`

The same source tree builds either a staging binary (for TestFlight / Android internal testing) or a production binary (for the general public). Which channel a binary listens to is decided **at native-build time** by which sync command you ran last:

```bash
# Build a STAGING binary — subscribes to staging OTA releases only
npm run sync:staging
# ... now open Xcode / Android Studio and Archive/Build as usual

# Build a PRODUCTION binary — subscribes to production OTA releases only
npm run sync:production
# ... now open Xcode / Android Studio and Archive/Build as usual
```

`sync:staging` and `sync:production` are thin wrappers around `scripts/sync-channel.mjs` — they patch `capacitor.config.json`'s `OtaKit.channel` field to the chosen value, then run `npx cap sync`. The channel value on disk always reflects the last binary you built.

**Keep prod users safe:** they can never accidentally subscribe to staging. Only devices installing a staging binary see staging releases.

### Publishing an OTA update — the day-to-day workflow

After you make a web-code change (edit `App.jsx`, tweak `index.css`, add a new frame, etc.):

```bash
# Push to staging first — YOUR TestFlight / internal-testing installs pick this up
npm run release:staging

# Verify on your own device, then promote the exact tested bundle to production
npm run release:promote
```

Or publish straight to production (skip staging — only for tiny/safe fixes):

```bash
npm run release:production
```

Under the hood these all resolve to:

```bash
npm run build                          # produces fresh dist/
otakit upload dist --release <channel> # uploads bundle + activates on channel
```

### How the update rollout behaves on the user's device

- App opens → OtaKit checks the channel endpoint → if there's a new bundle, downloads it silently in the background.
- The download **does not** apply mid-session. The current session keeps running the bundle the user opened with.
- Next cold launch → OtaKit swaps in the newly downloaded bundle → app boots on the new code.
- **Safety net:** if the new bundle throws or fails to boot before `notifyOtaReady()` fires (which happens ~800 ms after paint in `src/main.jsx`), OtaKit automatically rolls back to the previous known-good bundle on the *next* launch. No manual intervention needed.

### What OTA can update — safe to ship without store review

- ✅ Anything in `src/` (React, JS, CSS)
- ✅ Frame image data / new frames / new interiors / new mat colors
- ✅ Text copy, translations, color palettes, animations, layouts
- ✅ Bug fixes in export logic, crop logic, share sheet copy
- ✅ New Vite dependencies — as long as they're pure JS (no native modules)
- ✅ Anything Vite bundles into `dist/`

### What OTA CANNOT update — still requires a new store submission

- ❌ Adding a new Capacitor plugin (e.g. `@capacitor/haptics`, `@capacitor/geolocation`)
- ❌ New Android permission (any `<uses-permission>` in `AndroidManifest.xml`)
- ❌ New iOS usage-description string (any `NS*UsageDescription` in `Info.plist`)
- ❌ Changing the app icon, splash screen, or bundle ID
- ❌ Bumping the min iOS or min Android SDK
- ❌ Any Java / Kotlin / Swift / Obj-C changes in `android/` or `ios/`
- ❌ Capacitor major-version upgrades (e.g. 7 → 8)

When you do one of these, you must **bump `runtimeVersion` in `capacitor.config.json`** (e.g. `"1"` → `"2"`) so old binaries on the store don't try to download the new bundle (which now depends on new native functionality they don't have). Any OTA release you publish after the bump only reaches phones running the new store build.

### Store-review compliance notes

- **Apple guideline 4.7** explicitly permits JavaScript / CSS OTA updates for WebView apps, as long as the update doesn't change the app's advertised purpose. Frametta is a photo-framing app, so all normal UI / frame / export tweaks are inside the guideline.
- **Google Play** is more permissive — web-asset OTA is fine; only Dalvik / native code can't be OTA'd.
- Don't ship OTA updates that add tracking / analytics not disclosed at store submission time. `privacy-policy.html` in this repo already declares "no analytics SDKs, no third-party tracking" — keep it that way.

### Testing the rollback safety net (recommended, one-time)

Before shipping to production for the first time, verify rollback works on a staging install:

1. `npm run release:staging` a bundle that intentionally throws before `notifyOtaReady()` — e.g. add `throw new Error("test rollback");` to the top of `src/App.jsx`, publish, then remove it.
2. Launch the staging app. It downloads the broken bundle.
3. Cold-launch the app twice. First launch: broken bundle attempts to boot, fails. Second launch: OtaKit auto-restores the previous bundle.
4. Publish a fixed release. Confirm the app updates cleanly.

---

## Building for Android (Play Store)

You need **Android Studio** (Ladybug or newer) with Android SDK 34 and JDK 17.

```bash
# Before archiving a production build, make sure the binary points at production:
npm run sync:production

npx cap open android
```

That command opens the generated Gradle project in Android Studio. From there:

1. Let Gradle finish syncing (5–10 min on first open).
2. **Build → Generate Signed App Bundle** → *Android App Bundle (.aab)*.
3. Create a new keystore (save it — you'll need the same one for every update) or use an existing one.
4. Select `release` build variant.
5. The `.aab` lands in `android/app/build/outputs/bundle/release/app-release.aab`. Upload it to Google Play Console.

**One-time before your first Play Store upload:**
Open `android/app/build.gradle` and confirm:
- `applicationId "com.frametta.app"`
- `versionCode 1`
- `versionName "1.0.0"`
Bump both for every submission.

---

## Building for iOS (App Store)

You need a **Mac with Xcode 15+** and an active Apple Developer account.

```bash
# On your Mac, after copying this folder over:
cd ios/App
pod install
cd ../..
npx cap open ios
```

That opens the workspace in Xcode. From there:

1. Select the `App` target → **Signing & Capabilities**. Set your team.
2. Set **Bundle Identifier** to `com.frametta.app` (or your reversed domain if you already own one).
3. Product → Archive.
4. Distribute App → App Store Connect → Upload.
5. In App Store Connect, add the build to a new version, fill in metadata (screenshots, description, camera + photo library usage strings — mirrors of the ones in `Info.plist`), and submit for review.

**iOS-specific gotchas:**
- The three privacy strings in `Info.plist` (`NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription`) are already set. If you edit them, keep them **user-benefit-focused** — Apple rejects vague strings like "we need camera access."
- Enable **Photo Library** entitlement is not needed — the usage-description keys are sufficient.
- CocoaPods must have run at least once (`pod install`) before opening Xcode, otherwise the workspace won't build.

---

## Store-review readiness checklist

The two most common rejection reasons for Capacitor wraps are:

1. **"Minimum functionality"** — Apple/Google reject apps that are literally just a bookmarked website.
   - Fixed by: native camera picker (`Camera.getPhoto`), native save-to-photos (`Filesystem.writeFile` on Android, `Share` on iOS), respect for safe-area insets, dark status bar, splash screen — all wired in this project.
2. **Missing privacy strings** — Apple hard-rejects any app that touches camera / photo library without a purpose string in `Info.plist`.
   - Fixed by: pre-populated `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription`. Edit the copy if you want a different tone, but keep them ≤10 words and user-benefit focused.

**Also worth doing before your first submission:**
- ~~Replace the default Capacitor launcher icons~~ — **already done.** Icons ship built from `brand/icon-src.png` (1024×1024, the framed-landscape logo on black) into every Android mipmap density + iOS `AppIcon-512@2x.png`. A Play-Store-ready 512×512 sits at `store-assets/play-store-icon-512.png`.
- ~~Replace the default splash image~~ — **already done.** Splash screens ship built from `brand/splash-src.webp` (the wordmark + frame on black) into every Android portrait/landscape density + iOS `Splash.imageset/*`. If you want to regenerate at any time (e.g. after swapping the source art), run `node brand/generate-assets.js` from the project root — it rebuilds every icon and splash from `brand/icon-src.png` + `brand/splash-src.webp` in one shot.
- Add a privacy policy URL (required by both stores). A single-page site is fine.
  - **A ready-to-host page is already included:** `privacy-policy.html` sits in the project root and is also copied to `public/privacy-policy.html`, so `npm run build` outputs it to `dist/privacy-policy.html` alongside the app. Drop it on GitHub Pages / Netlify / Vercel / any static host and paste the resulting URL into the App Store Connect "Privacy Policy URL" field and the Play Console "Privacy Policy" field. Edit the "Last updated" date and the contact email inside the file before you publish it.

---

## Directory layout

```
frametta-build/
├── android/                    # Full Android Studio project — open this
├── ios/                        # Full Xcode project — open this on a Mac
├── src/
│   ├── App.jsx                 # Main React component (Frametta UI)
│   ├── native.js               # Capacitor bridge helpers
│   ├── main.jsx                # React entry
│   └── index.css               # Tailwind + safe-area globals
├── brand/                      # Source brand assets + regenerator
│   ├── icon-src.png            # 1024×1024 launcher icon source
│   ├── splash-src.webp         # 2000×2000 splash source
│   └── generate-assets.js      # Rebuilds every Android + iOS icon/splash from the above
├── store-assets/
│   └── play-store-icon-512.png # 512×512 for Google Play Console listing
├── privacy-policy.html         # Ready-to-host privacy page (also copied to public/)
├── public/                     # Vite public assets (copied verbatim into dist/)
├── dist/                       # Vite build output (auto-synced to android/ios)
├── capacitor.config.json       # App id, plugin config, splash/status bar
├── tailwind.config.js
├── postcss.config.js
├── vite.config.js
├── index.html
├── package.json
└── README-BUILD.md             # ← this file
```

## Troubleshooting

- **`vite build` fails with "SquareDashed is not exported"** — outdated `lucide-react`. Run `npm install lucide-react@latest`.
- **Android build fails with "SDK location not found"** — set `ANDROID_HOME` env var or create `android/local.properties` with `sdk.dir=/path/to/Android/sdk`.
- **iOS build fails with "sandbox: rsync-static permission denied"** — Xcode 15 quirk. Product → Clean Build Folder, then rebuild.
- **App launches with a white screen on device** — the `dist/` folder wasn't synced. Run `npm run build && npx cap sync`.
- **Camera permission dialog never appears on Android 13+** — the app declares `READ_MEDIA_IMAGES`, but you must call `Camera.requestPermissions()` if you want to pre-warm the prompt. The current code calls `Camera.getPhoto()` which requests permission on-demand — this is the recommended flow.

---

Made for Frametta · Capacitor wrap, June 2026.
