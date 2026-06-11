/**
 * frameColorMath — tiny hex color helpers used by the realism pass.
 *
 * Pure functions, no allocations beyond return value. Used to derive
 * the lit / shaded inner-wall colours of the rebate from a single
 * source-of-truth frame.color string. Keeps the rebate walls in
 * material identity with the moulding face — a cream frame's walls
 * stay cream-toned, a walnut frame's walls stay walnut-toned, etc.
 */

export type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb {
  let h = hex.replace("#", "").trim();
  if (h.length === 3) {
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (h.length < 6) return [128, 128, 128];
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 128,
    Number.isFinite(g) ? g : 128,
    Number.isFinite(b) ? b : 128,
  ];
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function toHex(rgb: Rgb): string {
  return (
    "#" +
    rgb
      .map((c) => clamp(c).toString(16).padStart(2, "0"))
      .join("")
  );
}

/**
 * Mix `hex` with WHITE by `amount` (0..1). Used for the lit walls of
 * the rebate (top + left) where the key light grazes the surface.
 */
export function lighten(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex([
    r + (255 - r) * amount,
    g + (255 - g) * amount,
    b + (255 - b) * amount,
  ]);
}

/**
 * Mix `hex` with BLACK by `amount` (0..1). Used for the shaded walls
 * of the rebate (right + bottom) where the surface faces away from
 * the key light.
 */
export function darken(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex([r * (1 - amount), g * (1 - amount), b * (1 - amount)]);
}

export function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
