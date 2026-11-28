// «Кузница 2.5D» — fixed palettes. Map every ramp of a style onto one palette (ENDESGA-32 …) so all assets share colours.
// Zero per-pixel cost: the ramps themselves are remapped, ramp steps stay distinct and ordered dark → light.
//   const SP = paletteStyle(S, PAL.endesga32)   → bake with SP instead of S (same API); spec.dither = true adds a narrow Bayer band
import { Style, hexRGB, lum, RGB } from './core';

export const PAL = {
  /** ENDESGA 32 — https://lospec.com/palette-list/endesga-32 */
  endesga32: ['#be4a2f', '#d77643', '#ead4aa', '#e4a672', '#b86f50', '#733e39', '#3e2731', '#a22633', '#e43b44', '#f77622', '#feae34', '#fee761', '#63c74d', '#3e8948', '#265c42', '#193c3e',
    '#124e89', '#0099db', '#2ce8f5', '#ffffff', '#c0cbdc', '#8b9bb4', '#5a6988', '#3a4466', '#262b44', '#181425', '#ff0044', '#68386c', '#b55088', '#f6757a', '#e8b796', '#c28569'],
};
// perceptual distance: CIE Lab with the hue difference weighted ×2.5 (a red light step must stay red, not turn peach)
const lab = (c: RGB) => { const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const [r, g, b] = c.map(f);
  const X = (r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.9505, Y = r * 0.2126 + g * 0.7152 + b * 0.0722, Z = (r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.089;
  const h = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116); return [116 * h(Y) - 16, 500 * (h(X) - h(Y)), 200 * (h(Y) - h(Z))]; };
const LAB = new Map<string, number[]>(); const labOf = (c: RGB) => { const k = c.join(','); let v = LAB.get(k); if (!v) { v = lab(c); LAB.set(k, v); } return v; };
const dist = (a: RGB, b: RGB) => { const A = labOf(a), B = labOf(b); const dL = A[0] - B[0], da = A[1] - B[1], db = A[2] - B[2]; const C1 = Math.hypot(A[1], A[2]), C2 = Math.hypot(B[1], B[2]), dC = C1 - C2;
  const dH2 = Math.max(0, da * da + db * db - dC * dC); return dL * dL + dC * dC + 6.25 * dH2 * Math.min(1, Math.min(C1, C2) / 12); };
/** nearest palette colour */
export function snapColor(pal: string[], c: string): string { const q = hexRGB(c); let best = pal[0], bd = Infinity; for (const p of pal) { const d = dist(q, hexRGB(p)); if (d < bd) { bd = d; best = p; } } return best; }
/** one ramp onto a palette: each step takes the nearest colour that is lighter than the previous step (steps never merge) */
export function snapRamp(pal: string[], R: string[]): string[] {
  const out: string[] = []; let prevL = -1;
  for (const c of R) { const q = hexRGB(c); const cand = pal.map(p => ({ p, d: dist(q, hexRGB(p)), l: lum(hexRGB(p)) })).sort((a, b) => a.d - b.d);
    // stay close in colour (no hue jumps: a green ramp must not borrow a pink); if no lighter close colour exists, steps may merge
    const pick = cand.find(x => x.l > prevL + 1e-4 && !out.includes(x.p) && x.d < cand[0].d * 2.2 + 120) ?? (out.length ? { p: cand[0].l >= prevL ? cand[0].p : out[out.length - 1] } : cand[0]);
    out.push(pick.p); prevL = lum(hexRGB(pick.p)); }
  (out as any).at = (R as any).at; return out;
}
/** a copy of the style whose ramps, outline and extras live on the palette. Ramps added later by presets (tint) snap too. */
export function paletteStyle(S: Style, pal: string[]): Style {
  const ramps: Record<string, string[]> = {}; for (const [k, R] of Object.entries(S.ramps)) ramps[k] = snapRamp(pal, R);
  const outline = snapColor(pal, S.outline); const extra = S.extra.map(c => snapColor(pal, c));
  const P: Style = { ...S, ramps, outline, extra, palette: [], rgb: new Map() } as Style;
  P.palette = [...new Set([outline, ...Object.values(ramps).flat(), ...extra])]; for (const c of P.palette) P.rgb.set(c, hexRGB(c));
  (P as any).fixed = pal; return P;
}
