// Sprite post-processing for procedural pixel art: 1-px outlines, soft ground shadows, directional cast shadows,
// palette grading, frame strips. Canvas 2D only (no Phaser), so the same code runs in the game, the lab and tests.
import { bayer4, hash2 } from './noise';

export function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingEnabled = false; return { c, g }; }

export interface OutlineOpts {
  /** outline colour (0xRRGGBB); with `selective` this is the darkest it may get */
  color?: number;
  /** selective outline: darken the neighbouring sprite colour instead of one flat colour (softer, more painterly) */
  selective?: number;
  /** also outline diagonals (thicker look) */
  diag?: boolean;
}
/** 1-px outline around every opaque shape inside rect (x0,y0,w,h) of the canvas — in place */
export function outline(g: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, o: OutlineOpts = {}) {
  const d = g.getImageData(x0, y0, w, h); const a = d.data; const src = new Uint8ClampedArray(a);
  const col = o.color ?? 0x241c2c; const cr = (col >> 16) & 255, cg = (col >> 8) & 255, cb = col & 255;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 0;
  const nb = o.diag ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (on(x, y)) continue;
    let hit = -1; for (const [dx, dy] of nb) if (on(x + dx, y + dy)) { hit = ((y + dy) * w + x + dx) * 4; break; }
    if (hit < 0) continue;
    const i = (y * w + x) * 4;
    if (o.selective !== undefined) { const k = o.selective; a[i] = Math.max(cr, src[hit] * k) | 0; a[i + 1] = Math.max(cg, src[hit + 1] * k) | 0; a[i + 2] = Math.max(cb, src[hit + 2] * k) | 0; if (a[i] + a[i + 1] + a[i + 2] > 3 * 90) { a[i] = cr; a[i + 1] = cg; a[i + 2] = cb; } }
    else { a[i] = cr; a[i + 1] = cg; a[i + 2] = cb; }
    a[i + 3] = 255;
  }
  g.putImageData(d, x0, y0);
}

/** soft ground shadow: dithered ellipse with a darker core and a lighter rim (no blur, stays pixel-crisp) */
export function softShadow(w: number, h: number, o: { color?: string; core?: number; rim?: number } = {}): HTMLCanvasElement {
  const { c, g } = canvas(w, h); const col = o.color ?? '20,18,40';
  const cx = (w - 1) / 2, cy = (h - 1) / 2, rx = w / 2, ry = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry); if (d > 1) continue;
    const a = d < 0.62 ? (o.core ?? 0.30) : d < 0.86 ? (o.rim ?? 0.18) : ((x + y) & 1 ? 0 : (o.rim ?? 0.18));
    if (!a) continue; g.fillStyle = 'rgba(' + col + ',' + a + ')'; g.fillRect(x, y, 1, 1);
  }
  return c;
}

export interface CastOpts { kx?: number; ky?: number; alpha?: number; color?: string; soft?: number }
/** directional cast shadow of a sprite standing on its bottom edge: every opaque pixel at height z above the base is
 *  projected to (x + z*kx, base + z*ky). Sun in the upper left => kx>0, ky>0 (shadow falls right and slightly down).
 *  Returns the shadow canvas and the offset of its origin relative to the sprite's bottom-left corner.
 *  `soft`: dithered fringe width in px. */
export function castShadow(src: HTMLCanvasElement, o: CastOpts = {}): { c: HTMLCanvasElement; ox: number; oy: number } {
  const kx = o.kx ?? 0.55, ky = o.ky ?? 0.22, W = src.width, H = src.height;
  const sd = src.getContext('2d')!.getImageData(0, 0, W, H).data;
  const ow = Math.ceil(W + H * kx) + 4, oh = Math.ceil(H * ky) + 6;
  const m = new Uint8Array(ow * oh);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (sd[(y * W + x) * 4 + 3] < 10) continue; const z = H - 1 - y;
    const sx = Math.round(x + z * kx) + 1, sy = Math.round(z * ky) + 2;
    if (sx >= 0 && sy >= 0 && sx < ow && sy < oh) { m[sy * ow + sx] = 1; if (sx + 1 < ow) m[sy * ow + sx + 1] = 1; }
  }
  // close 1-px holes left by the projection
  for (let pass = 0; pass < 2; pass++) for (let y = 1; y < oh - 1; y++) for (let x = 1; x < ow - 1; x++) { const i = y * ow + x; if (!m[i] && ((m[i - 1] && m[i + 1]) || (m[i - ow] && m[i + ow]))) m[i] = 2; }
  const { c, g } = canvas(ow, oh); const col = o.color ?? '24,22,48', a = o.alpha ?? 0.22, soft = o.soft ?? 1;
  for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
    if (!m[y * ow + x]) continue;
    let edge = 0; for (let r = 1; r <= soft && !edge; r++) if (!m[y * ow + x - r] || !m[y * ow + x + r] || !m[(y - r) * ow + x] || !m[(y + r) * ow + x]) edge = r;
    if (edge && bayer4(x, y) < 0.5) continue;
    g.fillStyle = 'rgba(' + col + ',' + (edge ? a * 0.75 : a) + ')'; g.fillRect(x, y, 1, 1);
  }
  return { c, ox: -1, oy: -2 };
}

export interface Grade { hue?: number; sat?: number; light?: number; contrast?: number; tint?: number; tintK?: number }
/** colour grading of a canvas (hue shift in degrees, saturation/lightness multipliers, optional tint) — returns a copy */
export function grade(src: HTMLCanvasElement, gr: Grade): HTMLCanvasElement {
  const { c, g } = canvas(src.width, src.height); g.drawImage(src, 0, 0);
  if (!gr.hue && (gr.sat ?? 1) === 1 && (gr.light ?? 1) === 1 && (gr.contrast ?? 1) === 1 && !gr.tintK) return c;
  const d = g.getImageData(0, 0, c.width, c.height); const a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    if (!a[i + 3]) continue;
    let [h, s, l] = rgb2hsl(a[i], a[i + 1], a[i + 2]);
    h = (h + (gr.hue ?? 0) / 360 + 1) % 1; s = Math.min(1, s * (gr.sat ?? 1)); l = Math.min(1, Math.max(0, (l - 0.5) * (gr.contrast ?? 1) + 0.5) * (gr.light ?? 1));
    let [r, gg, b] = hsl2rgb(h, s, l);
    if (gr.tintK && gr.tint !== undefined) { const k = gr.tintK; r = r * (1 - k) + ((gr.tint >> 16) & 255) * k; gg = gg * (1 - k) + ((gr.tint >> 8) & 255) * k; b = b * (1 - k) + (gr.tint & 255) * k; }
    a[i] = r; a[i + 1] = gg; a[i + 2] = b;
  }
  g.putImageData(d, 0, 0); return c;
}
function rgb2hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hsl2rgb(h: number, s: number, l: number): [number, number, number] {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** cut frame i (fw x fh) out of a horizontal strip */
export function frameOf(strip: HTMLCanvasElement, i: number, fw: number, fh: number): HTMLCanvasElement {
  const { c, g } = canvas(fw, fh); g.drawImage(strip, i * fw, 0, fw, fh, 0, 0, fw, fh); return c;
}
/** a small grass tuft in 3 sway frames (lean left, straight, lean right) as a 3-frame strip */
export function tuftStrip(cols: string[], seed = 0, fw = 7, fh = 7): HTMLCanvasElement {
  const { c, g } = canvas(fw * 3, fh);
  for (let f = 0; f < 3; f++) {
    const lean = f - 1;
    for (let b = 0; b < 4; b++) {
      const bx = 1 + Math.floor(hash2(b, seed) * (fw - 2)), hgt = 3 + Math.floor(hash2(b, seed + 9) * (fh - 3));
      for (let z = 0; z < hgt; z++) { const x = bx + (z >= hgt - 2 ? lean : 0) + f * fw; g.fillStyle = cols[(b + (z > hgt / 2 ? 1 : 0)) % cols.length]; g.fillRect(x, fh - 1 - z, 1, 1); }
    }
  }
  return c;
}
