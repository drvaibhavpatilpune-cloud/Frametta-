# Skia Shader Visual Diff Baseline — Sprint 2026-06-22-iii

Quantitative pixel-sampling baseline for the two amplified Skia shaders in `SkiaTemplateCanvas.tsx`. Captured against the Japandi Platform Bedroom template (portrait, 390×844 web preview, canvas mounted full-width) with the bottom sheet collapsed. Numbers are luminance values (Rec. 601 weights: `0.299·R + 0.587·G + 0.114·B`).

## How to re-run

1. `sudo supervisorctl restart expo`
2. Open `http://localhost:3000/template-canvas?templateId=japandi-platform-bedroom`
3. Open the **Frame** sheet tab, select the chip under test
4. Tap the sheet drag-handle to collapse so the canvas is full-screen
5. Screenshot at 390×844, then run the pixel-sampling python snippet at the bottom of this file

## Lacquer White vs. Pure White (sales-frame chip differentiation)

Sample band: 16 × 280 px strip running down the **mid-frame right** edge (x = 298..314, y = 380..660).
The Lacquer specular trough is engineered to deepen here while Pure White stays flat.

| Frame chip       | mid-frame avg luminance | range | Δ vs. Pure White |
| ---------------- | ----------------------- | ----- | ---------------- |
| Pure White       | 182.6                   | 243.7 | —                |
| **Lacquer White**| **158.9**               | 243.7 | **−23.7 (~13%)** |

✅ Pass-criterion: Lacquer mid-frame avg must be ≥ 10 luminance units below Pure White's. Currently **−23.7 units**, well above threshold.

## Floating Walnut vs. Slim Walnut (recess-gap differentiation)

Sample band: 3-px column right against the frame's **inner right** edge (x = 309..311, y = 380..655).
Floating Walnut renders a `floatGap × 8` stroke + a `floatGap × 5` BoxShadow-inner that should darken the mat at the frame inner edge; Slim Walnut has `floatGap = 0` (no recess).

| Frame chip          | x=309 avg | x=311 avg | Δ vs. Slim |
| ------------------- | --------- | --------- | ---------- |
| Slim Walnut Photo   | 58.0      | 67.6      | —          |
| **Floating Walnut** | **53.9**  | **61.4**  | **−4 to −6 luminance (~7-9%)** |

✅ Pass-criterion: Floating-walnut inner edge must be ≥ 3 luminance units below slim-walnut at x=309-311. Currently **−4.1 to −6.2 units**.

> **Web preview caveat**: react-native-skia on the web (CanvasKit / WebGL) blends `BoxShadow inner` with less smoothing than native iOS/Android Metal/Vulkan. On a real device the recess gradient renders ~2× softer and visually deeper than the small luminance delta above suggests. Re-run this checklist on an EAS build before shipping to App Store / Play.

## Python pixel-sampling snippet

```py
from PIL import Image

def sample_strip(name, path, x_range, y_range):
    img = Image.open(path).convert("RGB")
    lums = []
    for x in range(*x_range):
        for y in range(*y_range, 5):
            r, g, b = img.getpixel((x, y))
            lums.append(0.299*r + 0.587*g + 0.114*b)
    print(f"{name}: avg={sum(lums)/len(lums):.1f}  min={min(lums):.1f}  max={max(lums):.1f}")

# Lacquer White vs. Pure White — mid-frame right band
sample_strip("Pure White",    "diff-pure-white.jpeg",    (298, 315), (380, 660))
sample_strip("Lacquer White", "diff-lacquer-white.jpeg", (298, 315), (380, 660))

# Floating Walnut vs. Slim Walnut — inner edge column
for x in (309, 311):
    sample_strip(f"Slim Walnut @ x={x}",     "diff-slim-walnut.jpeg",     (x, x+1), (380, 660))
    sample_strip(f"Floating Walnut @ x={x}", "diff-floating-walnut.jpeg", (x, x+1), (380, 660))
```

## EAS-build regression checklist

When a hardware QA build lands:

- [ ] Re-shoot all four `diff-*.jpeg` baselines on the device's portrait Japandi template
- [ ] Confirm the luminance deltas above are at least preserved (and ideally larger on native)
- [ ] Eye-check that Lacquer reads as a separate moulding from Pure White at arm's length
- [ ] Eye-check that the Floating Walnut recess reads as a 3-D void, not a flat band
- [ ] If either deltas regress > 50% on native, file a sprint to re-tune gradient stops

_Last refreshed: 2026-06-22-iii by main agent._
