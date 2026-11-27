# Publish Frametta to Google Play (Internal testing)

This checklist prepares a **free v1** release suitable for Play Internal testing.
Mock paid unlocks are turned off (`FREE_V1_LAUNCH = true` in `src/data/constants.js`).

**App ID:** `com.drvaibhavpatilpune.frametta`  
**Version:** `1.0.0` (versionCode `1`)

---

## A. What Cursor already prepared

- [x] Capacitor Android project under `android/`
- [x] Icons + splash from `resources/`
- [x] Camera permission in `AndroidManifest.xml`
- [x] Free v1 mode (no fake IAP / no watermark locks)
- [x] Privacy policy page at `public/privacy.html` (also copied into `dist/` on build)

## B. What only you can do on the laptop

### 1. Pull latest and open Android Studio

```bash
git clone https://github.com/drvaibhavpatilpune-cloud/Frametta-.git
cd Frametta-
git checkout cursor/improve-frametta-c485
cd frametta-project
npm install
npm run cap:android
```

Wait for Gradle sync → **Run ▶** on your phone. Smoke-test crop, frames, export, camera.

### 2. Host the privacy policy (required by Play)

Play Console needs a **public HTTPS URL**. Options:

1. Open `frametta-project/public/privacy.html` and upload it to Google Sites / Notion (public) / Netlify drop
2. Or after any web deploy, use: `https://YOUR-SITE/privacy.html`

Copy that URL into Play Console → App content → Privacy policy.

### 3. Create a signed App Bundle (.aab)

In Android Studio:

1. **Build → Generate Signed App Bundle / APK**
2. Choose **Android App Bundle**
3. Create a new keystore (back it up!)
4. Build **release**
5. Find `app-release.aab`

### 4. Play Console

1. https://play.google.com/console → pay one-time **$25** if needed
2. **Create app** → name **Frametta** → Free
3. Fill store listing (copy below)
4. **Testing → Internal testing → Create release** → upload `.aab`
5. Add yourself as a tester → install from the opt-in link
6. Complete Data safety, Content rating, Target audience

---

## C. Store listing copy (paste into Play Console)

**Short description**

> Preview your artwork in real frames and rooms before you print.

**Full description**

> Frametta helps you visualize framed art.
>
> • Upload a photo or try sample artwork  
> • Crop to the shape you want  
> • Browse wooden, metal, acrylic, vintage and more frames  
> • Choose mat color, texture and width  
> • Hang the frame in room interiors or use Live Camera  
> • Export and share your mockup  
>
> Perfect for artists, photographers and anyone ordering a physical frame.

**Category:** Art & Design (or Photography)  
**Contact email:** drvaibhavpatilpune@gmail.com  
**Privacy policy:** (your hosted URL for privacy.html)

---

## D. Data safety answers (typical for this app)

- Photos/videos: collected **only on device**, not shared with the developer server for framing
- Camera: optional, user-initiated (Live Camera)
- No account required for v1
- App does not sell data

Adjust if you later add analytics or cloud backup.

---

## E. After Internal testing works

1. Fix any bugs found on the phone
2. Optionally promote to Production
3. Later: set `FREE_V1_LAUNCH = false` and wire **real Google Play Billing** before showing paid unlocks again

---

## F. What this agent cannot do for you

- Sign the release keystore
- Pay the Play developer fee
- Upload the `.aab` to your Console
- Create the public privacy URL on your hosting account

Those require your Google account on the laptop.
