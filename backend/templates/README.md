# Premium Mockup Studio — Template Manifests

Drop **one JSON file per template** into `manifests/`. The backend
auto-loads every `.json` in this directory on startup, validates the
schema, and seeds the `mockup_templates` Mongo collection. **No
Python edits required** to add a new template.

## Workflow for ingesting a new template

1. Host the source image somewhere publicly reachable (Emergent
   customer-assets CDN is fine — see `imageUrl` in the Damask
   manifest for the URL shape).
2. Open the in-app dev annotator (`/dev/annotator`), click the
   4 frame-opening corners in **clockwise order** starting at the
   top-left, and export the JSON.
3. Save the JSON to `/app/backend/templates/manifests/<id>.json`
   using the exact `id` value as the filename.
4. Restart (or hot-reload) the backend — the new template will
   appear in `GET /api/templates` and on the `/templates` browser
   route on next reload.

## Schema (see `templates_routes.MockupTemplate`)

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | ✅ | Stable URL-safe slug. **Must match the filename.** |
| `name` | string | ✅ | Human-readable card title. |
| `style` | string | ✅ | `modern` \| `traditional` \| `gallery` \| `cafe` \| … |
| `imageUrl` | string | ✅ | Direct HTTPS URL to the room photo. Must be reachable from Expo Go. |
| `imageWidth` | integer | ✅ | Width of the **served** image in px. |
| `imageHeight` | integer | ✅ | Height of the **served** image in px. |
| `frameOpening.topLeft` | `[x, y]` | ✅ | Pixel coordinate in the served image. |
| `frameOpening.topRight` | `[x, y]` | ✅ | Clockwise from `topLeft`. |
| `frameOpening.bottomRight` | `[x, y]` | ✅ | |
| `frameOpening.bottomLeft` | `[x, y]` | ✅ | |
| `matColorRecommended` | string | ⛔ | Hex like `#F4EFE6`. Falls back to `#F9F9F9` if missing. |
| `matColorRecommendedName` | string | ⛔ | Display label e.g. `Warm Cream`. |
| `aspectHint` | string | ⛔ | `portrait` \| `landscape` \| `square` — drives picker layout hints. |
| `thumbnailUrl` | string | ⛔ | If absent the renderer uses `imageUrl` as the thumb. |
| `isFreemium` | boolean | ⛔ | Default `true`. Set `false` to gate behind paywall. |
| `sortWeight` | integer | ⛔ | Lower sorts earlier in catalog. Default `100`. |
| `_curator` | object | ⛔ | Free-form notes. Ignored by the renderer; not persisted to Mongo. |

## Important rules

* **Pixel coordinates MUST be in the served image's coordinate space.**
  If you annotated against a 6000×5000 master but the hosted file is
  1179×960, rescale corners by the matching factor before committing.
  The Damask manifest is the reference example.
* **Clockwise ordering is mandatory** (TL → TR → BR → BL). The Skia
  4-point homography assumes this winding; reverse winding will warp
  the artwork upside-down.
* Invalid JSON files are logged on boot and **skipped silently** — a
  bad manifest can never crash the API.
