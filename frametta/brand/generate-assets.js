// Generate all Android + iOS app icon and splash assets from
//   brand/icon-src.png (1024x1024, frame on black)
//   brand/splash-src.webp (2000x2000, frame + FRAMETTA wordmark on black)
//
// Run with: node brand/generate-assets.js
//
// Output overwrites the platform default assets that Capacitor scaffolded.

import sharp from "sharp";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const ICON_SRC = join(__dirname, "icon-src.png");
const SPLASH_SRC = join(__dirname, "splash-src.webp");

// -----------------------------------------------------------------------
// Android
// -----------------------------------------------------------------------

const androidRes = join(root, "android/app/src/main/res");

// Legacy launcher sizes (square + round)
const androidLegacy = [
  { dir: "mipmap-mdpi", size: 48 },
  { dir: "mipmap-hdpi", size: 72 },
  { dir: "mipmap-xhdpi", size: 96 },
  { dir: "mipmap-xxhdpi", size: 144 },
  { dir: "mipmap-xxxhdpi", size: 192 },
];

// Adaptive foreground sizes (108dp @ density). The visible safe-zone
// inside is only the middle 66px of the 108px canvas — so we scale the
// framed icon to ~72% and center it on a transparent background so the
// adaptive-icon background color shows behind it.
const androidAdaptive = [
  { dir: "mipmap-mdpi", size: 108 },
  { dir: "mipmap-hdpi", size: 162 },
  { dir: "mipmap-xhdpi", size: 216 },
  { dir: "mipmap-xxhdpi", size: 324 },
  { dir: "mipmap-xxxhdpi", size: 432 },
];

// Splash sizes — matches the drawable-{port|land}-* buckets Capacitor
// scaffolded. Portrait height : width and landscape swapped.
const androidSplashes = [
  { dir: "drawable-port-mdpi", w: 320, h: 480 },
  { dir: "drawable-port-hdpi", w: 480, h: 800 },
  { dir: "drawable-port-xhdpi", w: 720, h: 1280 },
  { dir: "drawable-port-xxhdpi", w: 960, h: 1600 },
  { dir: "drawable-port-xxxhdpi", w: 1280, h: 1920 },
  { dir: "drawable-land-mdpi", w: 480, h: 320 },
  { dir: "drawable-land-hdpi", w: 800, h: 480 },
  { dir: "drawable-land-xhdpi", w: 1280, h: 720 },
  { dir: "drawable-land-xxhdpi", w: 1600, h: 960 },
  { dir: "drawable-land-xxxhdpi", w: 1920, h: 1280 },
];

async function ensureDir(p) {
  if (!existsSync(p)) await mkdir(p, { recursive: true });
}

async function generateAndroid() {
  console.log("\n== Android icons ==");
  for (const { dir, size } of androidLegacy) {
    const target = join(androidRes, dir);
    await ensureDir(target);
    // Square launcher — full source, resized.
    await sharp(ICON_SRC)
      .resize(size, size, { fit: "cover" })
      .png()
      .toFile(join(target, "ic_launcher.png"));
    // Round launcher — Android auto-clips to circle, so we just supply
    // the same full square icon. The frame will end up circle-cropped.
    await sharp(ICON_SRC)
      .resize(size, size, { fit: "cover" })
      .png()
      .toFile(join(target, "ic_launcher_round.png"));
    console.log(`  ${dir}/ic_launcher(_round).png (${size}x${size})`);
  }

  console.log("\n== Android adaptive-icon foreground ==");
  for (const { dir, size } of androidAdaptive) {
    const target = join(androidRes, dir);
    await ensureDir(target);
    // Scale the icon down to ~72% and center it on a transparent 108dp
    // canvas so the adaptive-icon background color (set to #000000
    // below) shows through the rounded/circle/squircle mask edges.
    const inner = Math.round(size * 0.72);
    const iconBuf = await sharp(ICON_SRC).resize(inner, inner, { fit: "cover" }).png().toBuffer();
    await sharp({
      create: {
        width: size,
        height: size,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([{ input: iconBuf, gravity: "center" }])
      .png()
      .toFile(join(target, "ic_launcher_foreground.png"));
    console.log(`  ${dir}/ic_launcher_foreground.png (${size}x${size})`);
  }

  // Adaptive background: solid black.
  await writeFile(
    join(androidRes, "values/ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n`,
  );
  console.log("  values/ic_launcher_background.xml → #000000");

  // Overwrite the placeholder foreground vector (drawable-v24) with one
  // that references the raster foreground — cleaner and won't get
  // out-of-sync with the raster.
  await writeFile(
    join(androidRes, "drawable-v24/ic_launcher_foreground.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<bitmap xmlns:android="http://schemas.android.com/apk/res/android"\n    android:src="@mipmap/ic_launcher_foreground" />\n`,
  );
  console.log("  drawable-v24/ic_launcher_foreground.xml → bitmap ref");

  // Play Store listing icon (512x512, sits at the project root for easy upload).
  await ensureDir(join(root, "store-assets"));
  await sharp(ICON_SRC).resize(512, 512, { fit: "cover" }).png().toFile(join(root, "store-assets/play-store-icon-512.png"));
  console.log("  store-assets/play-store-icon-512.png");

  console.log("\n== Android splash screens ==");
  for (const { dir, w, h } of androidSplashes) {
    const target = join(androidRes, dir);
    await ensureDir(target);
    // Splash source is a wordmark centered on a big black canvas. We
    // center-crop it to the target aspect and fill any remainder with
    // black so nothing gets stretched.
    await sharp(SPLASH_SRC)
      .resize(w, h, {
        fit: "cover",
        position: "centre",
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      })
      .png()
      .toFile(join(target, "splash.png"));
    console.log(`  ${dir}/splash.png (${w}x${h})`);
  }
  // Default drawable/splash.png (no density qualifier — fallback).
  await sharp(SPLASH_SRC)
    .resize(2732, 2732, { fit: "cover", position: "centre" })
    .png()
    .toFile(join(androidRes, "drawable/splash.png"));
  console.log("  drawable/splash.png (2732x2732 fallback)");
}

// -----------------------------------------------------------------------
// iOS
// -----------------------------------------------------------------------

async function generateiOS() {
  console.log("\n== iOS icons ==");
  const iosIcon = join(root, "ios/App/App/Assets.xcassets/AppIcon.appiconset");
  await ensureDir(iosIcon);
  await sharp(ICON_SRC)
    .resize(1024, 1024, { fit: "cover" })
    .png()
    .toFile(join(iosIcon, "AppIcon-512@2x.png"));
  console.log("  AppIcon-512@2x.png (1024x1024)");

  console.log("\n== iOS splash ==");
  const iosSplash = join(root, "ios/App/App/Assets.xcassets/Splash.imageset");
  await ensureDir(iosSplash);
  const splashBuf = await sharp(SPLASH_SRC)
    .resize(2732, 2732, { fit: "cover", position: "centre" })
    .png()
    .toBuffer();
  await writeFile(join(iosSplash, "splash-2732x2732.png"), splashBuf);
  await writeFile(join(iosSplash, "splash-2732x2732-1.png"), splashBuf);
  await writeFile(join(iosSplash, "splash-2732x2732-2.png"), splashBuf);
  console.log("  splash-2732x2732*.png (2732x2732, 3 copies for 1x/2x/3x)");
}

await generateAndroid();
await generateiOS();

console.log("\nDone. Run `npx cap sync` afterwards to propagate any config side-effects.");
