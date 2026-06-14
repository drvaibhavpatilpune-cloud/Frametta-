# FrameCraft — Premium Luxury Photo Framing

## Vision
A premium, luxury-grade React Native Expo mobile app that transforms photographs into gallery-quality framed artwork. The experience must feel like a luxury framing studio, gallery-quality artwork creator, and interior decor visualizer — Apple-level polish, NOT a generic photo editor.

## v1 (MVP) Scope
- Photo upload (gallery or camera)
- Premium frame catalogue (29 curated frames across 7 categories: Wood, Metal, Luxury/Ornate, Modern, Traditional, Glass, Canvas)
- Realistic frame rendering engine (depth, bevel, mat, glass reflection, ambient shadow, metallic gradients, texture mapping)
- Studio-quality live preview with size + frame + mat customization
- Wall preview across 8 premium interior scenes (scandinavian living, dark office, hotel lobby, artisan cafe, bedroom, modern loft, gallery wall, warm study)
- 16 size presets (standard inches, metric, square, panoramic) — extensible
- Favorites + Recent Works gallery
- Export framed image to device photos (PNG/JPG)

## Tech
- **Frontend**: React Native + Expo (SDK 54) + expo-router
  - expo-image-picker, expo-media-library, expo-haptics, expo-blur, expo-linear-gradient
  - @react-native-community/slider, react-native-view-shot
  - @expo-google-fonts (Playfair Display + Outfit)
- **Backend**: FastAPI + MongoDB (Motor async)
- **Storage**: AsyncStorage for device-id; backend MongoDB for projects/favorites; offline-friendly frame & scene catalogue.
- **Design system**: Dark "Jewel & Luxury" archetype — deep charcoal #0A0A0A, gold accent #C4A265, Playfair Display + Outfit, sharp rectangular cards, glassmorphism bottom nav.

## Architecture
- File-based routing with bottom tabs: Studio (home), Frames (catalogue), Saved (favorites), Settings.
- Editor and Wall Preview as modal stacks (slide-from-bottom).
- `FramedPhoto` component renders procedural, texture, metallic, glass, or canvas frames with shadows, bevels, and optional glass reflection — proportionally scaled.
- Backend serves frame catalogue, scenes, and sizes for offline-friendly lazy expansion and future commerce/marketplace.

## Out-of-scope (deferred)
- AI smart frame recommendations
- AR live wall preview
- Mat/mount triple-layer customization (single mat only in v1)
- Commerce / print order / marketplace (architecture-ready)
- Pro subscription gating (data model has `isPremium` flag ready)

## Future Roadmap
- AI vision-based frame recommendations (Claude/GPT)
- Triple-mat customization, additional decorative finishes
- AR wall preview via camera + plane detection
- Print/checkout commerce flow
- Marketplace of curator-made frame packs
- Pro subscription tier (premium frames + HD export + AR + unlimited saves)

---

## 📍 Mockup Studio Roadmap — AUTHORITATIVE
The dedicated, locked-in product roadmap for the Mockup Studio pivot
(curated templates + 43-frame catalog + Mat board picker + paywall)
lives at: **`/app/memory/mockup_studio_roadmap.md`** — see that file
for: frame/template category structure, free-tier asset allowances,
paywall trigger rules, frozen items (Custom Studio), and the
forbidden-features list. ALL future Mockup Studio work must benchmark
against that document before implementation.
