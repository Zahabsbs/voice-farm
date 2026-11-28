// «Кузница спрайтов» — core. A sprite is described as a small sculpture: parts made of shapes (signed distance fields) and
// materials. The forge lights them (each part has a height → real light from the top-left, no pillow shading), shades
// with the game's ramps (hue-shifted: shadows cooler, lights warmer), adds texture, ambient occlusion in the seams,
// rim light, a selective coloured outline and a soft ground shadow — then snaps everything to the palette.
// Pure TypeScript on RGBA buffers: works in node (CLI showcase, linter) and in the game (toCanvas → Phaser texture).
//
//   const S = style({ ramps: { wood: ramp('#9a6a3e'), cloth: ramp('#c84a3a') }, outline: '#2a1e26' });
//   const spr = forge(S, { w: 24, h: 28, parts: [
//     { name: 'body', shape: rrect(6, 10, 12, 14, 3), mat: 'cloth' },
//     { name: 'head', shape: circle(12, 7, 5), mat: 'skin', z: 1 },
//   ], shadow: true });
//   frames(S, spec, 4, (t, p) => breathe(t, p))  → animation strip
import { hash2, fbm } from '../gfx/noise';

// ------------------------------------------------------------------------------------------------ colour
export type RGB = [number, number, number];
export const hexRGB = (h: string): RGB => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const rgbHex = (c: RGB) => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
function rgb2hsl([r, g, b]: RGB): RGB { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); let h = 0, s = 0; const l = (mx + mn) / 2;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; }
function hsl2rgb([h, s, l]: RGB): RGB { h = ((h % 360) + 360) % 360; const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; }
/** a ramp of n colours around a base (the base sits at index `at`, default the middle-light): darker steps turn cooler
 *  (hue → blue-violet) and more saturated, lighter steps warmer (hue → yellow) and a bit less saturated. */
export function ramp(base: string, o: { n?: number; at?: number; shift?: number; dark?: number; light?: number; sat?: number; shadow?: string; glow?: string } = {}): string[] {
  // darker steps mix toward a cool deep shadow colour (blue-violet), lighter steps toward a warm light — the classic hue-shifted
  // pixel-art ramp, without the oversaturation of plain HSL darkening
  const n = o.n ?? 5, at = o.at ?? Math.floor(n * 0.6); const B = hexRGB(base);
  const SH = hexRGB(o.shadow ?? '#1e1636'), GL = hexRGB(o.glow ?? '#fff6d8'); const out: string[] = [];
  const mixC = (x: RGB, y: RGB, t: number): RGB => [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t];
  for (let i = 0; i < n; i++) {
    const k = i - at; if (k === 0) { out.push(rgbHex(B)); continue; }
    const t = k < 0 ? -k / at : k / Math.max(1, n - 1 - at);
    out.push(rgbHex(k < 0 ? mixC(B, SH, t * (o.dark ?? 0.62)) : mixC(B, GL, t * (o.light ?? 0.62))));
  }
  (out as any).at = at;   // the base colour's index: a surface facing the viewer gets exactly this colour
  return out;
}
export const lum = (c: RGB) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
export const contrast = (a: RGB, b: RGB) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// ------------------------------------------------------------------------------------------------ style guide
export interface Style {
  ramps: Record<string, string[]>; outline: string; light: [number, number, number]; ambient: number; /** light contrast (2.2 default; 1.5 for tiny sprites) */ contrast?: number;
  /** extra colours allowed (eyes, glow …) */ extra: string[]; palette: string[]; rgb: Map<string, RGB>;
}
export function style(o: { ramps: Record<string, string[]>; outline?: string; light?: [number, number, number]; ambient?: number; extra?: string[]; contrast?: number }): Style {
  const L = o.light ?? [-0.55, -0.7, 0.75]; const m = Math.hypot(...L);
  const S: Style = { contrast: o.contrast, ramps: o.ramps, outline: o.outline ?? '#2a1e26', light: [L[0] / m, L[1] / m, L[2] / m], ambient: o.ambient ?? 0.32, extra: o.extra ?? [], palette: [], rgb: new Map() };
  S.palette = [...new Set([S.outline, ...Object.values(o.ramps).flat(), ...S.extra])];
  for (const c of S.palette) S.rgb.set(c, hexRGB(c));
  return S;
}

// ------------------------------------------------------------------------------------------------ shapes (SDF, px units, <0 inside)
export type SDF = (x: number, y: number) => number;
export const circle = (cx: number, cy: number, r: number): SDF => (x, y) => Math.hypot(x - cx, y - cy) - r;
export const ellipse = (cx: number, cy: number, rx: number, ry: number): SDF => (x, y) => { const k = Math.hypot((x - cx) / rx, (y - cy) / ry); return (k - 1) * Math.min(rx, ry); };
export const rrect = (x0: number, y0: number, w: number, h: number, r = 0): SDF => { const cx = x0 + w / 2, cy = y0 + h / 2, hx = w / 2 - r, hy = h / 2 - r;
  return (x, y) => { const dx = Math.abs(x - cx) - hx, dy = Math.abs(y - cy) - hy; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r; }; };
export const rect = (x0: number, y0: number, w: number, h: number) => rrect(x0, y0, w, h, 0);
export const capsule = (ax: number, ay: number, bx: number, by: number, r: number, r2 = r): SDF => (x, y) => {
  const px = x - ax, py = y - ay, vx = bx - ax, vy = by - ay; const t = Math.max(0, Math.min(1, (px * vx + py * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - vx * t, py - vy * t) - (r + (r2 - r) * t); };
export const poly = (pts: [number, number][]): SDF => (x, y) => {
  let d = Infinity, s = 1;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, ay] = pts[j], [bx, by] = pts[i]; const ex = bx - ax, ey = by - ay, wx = x - ax, wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey))); d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
    const c1 = y >= ay, c2 = y < by, c3 = ex * wy > ey * wx; if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
  }
  return s * d; };
export const union = (...f: SDF[]): SDF => (x, y) => Math.min(...f.map(g => g(x, y)));
export const smooth = (k: number, ...f: SDF[]): SDF => (x, y) => f.map(g => g(x, y)).reduce((a, b) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k / 4; });
export const cut = (a: SDF, b: SDF): SDF => (x, y) => Math.max(a(x, y), -b(x, y));
export const inter = (a: SDF, b: SDF): SDF => (x, y) => Math.max(a(x, y), b(x, y));
export const move = (f: SDF, dx: number, dy: number): SDF => (x, y) => f(x - dx, y - dy);
/** transform around a pivot: scale sx/sy, rotate deg (used by the animation helpers) */
export const xform = (f: SDF, o: { dx?: number; dy?: number; sx?: number; sy?: number; rot?: number; px?: number; py?: number }): SDF => {
  const { dx = 0, dy = 0, sx = 1, sy = 1, rot = 0, px = 0, py = 0 } = o; const c = Math.cos(-rot * Math.PI / 180), s = Math.sin(-rot * Math.PI / 180);
  return (x, y) => { let X = x - dx - px, Y = y - dy - py; const rx = X * c - Y * s, ry = X * s + Y * c; return f(rx / sx + px, ry / sy + py) * Math.min(sx, sy); }; };

// ------------------------------------------------------------------------------------------------ materials & textures
/** a texture returns a level offset (−2..+2) for the pixel, or a palette colour to force, or 0 */
export type Tex = (x: number, y: number, d: number, seed: number) => number | string;
export interface Mat { ramp: string; round?: number; tex?: Tex; dither?: boolean; gloss?: number; rim?: boolean; emissive?: boolean; flat?: boolean }
export const TEX = {
  /** horizontal planks with seams, grain and knots */
  planks: (h = 4, vertical = false): Tex => (x, y, _d, s) => { const [u, v] = vertical ? [y, x] : [x, y]; const row = Math.floor(v / h), vv = ((v % h) + h) % h; if (vv === h - 1) return -1;
    if (vv === 0) return 1; const off = Math.floor(hash2(row, 3, s) * 13); if ((((u + off) % 17) + 17) % 17 === 0) return -1; return 0; },
  grain: (): Tex => (x, y, _d, s) => (hash2(x, Math.floor(y / 2), s) > 0.86 ? -1 : 0),
  logs: (h = 4): Tex => (x, y, d, s) => { const v = ((y % h) + h) % h; return v === 0 ? 1 : v === h - 1 ? -1 : 0; },
  stone: (cell = 5): Tex => (x, y, _d, s) => { const cx = Math.floor((x + (Math.floor(y / cell) % 2) * 2) / cell), cy = Math.floor(y / cell); const lx = (x + (Math.floor(y / cell) % 2) * 2) % cell, ly = y % cell;
    if (lx === 0 || ly === 0) return -2; if (lx === 1 && ly === 1) return 1; return hash2(cx, cy, s) > 0.6 ? -1 : 0; },
  leaves: (sz = 3): Tex => (x, y, _d, s) => { const c = hash2(Math.floor(x / sz), Math.floor(y / sz), s); const ly = ((y % sz) + sz) % sz; return ly === sz - 1 && c > 0.45 ? -1 : 0; },
  rivets: (step = 5, edge = 2): Tex => (x, y, d) => (-d > edge - 0.5 && -d < edge + 0.6 && (x + y) % step === 0 ? 1 : 0),
  folds: (): Tex => (x, y, _d, s) => (Math.sin(x * 0.9 + fbm(x, y, 6, s) * 4) > 0.85 ? -1 : 0),
  spots: (dens = 0.08, c?: string): Tex => (x, y, _d, s) => (hash2(Math.floor(x / 2), Math.floor(y / 2), s) < dens ? (c ?? -1) : 0),
  bark: (): Tex => (x, y, _d, s) => (hash2(x, Math.floor(y / 3), s) > 0.75 ? -1 : 0),
  stripes: (w: number, a: string, b: string, diag = 0): Tex => (x, y) => (Math.floor((x + y * diag) / w) % 2 ? a : b),
  none: (): Tex => () => 0,
  /** combine textures (the first non-zero wins) */
  mix: (...t: Tex[]): Tex => (x, y, d, s) => { for (const f of t) { const r = f(x, y, d, s); if (r) return r; } return 0; },
};

// ------------------------------------------------------------------------------------------------ parts & sprite
export interface Part {
  name?: string; shape: SDF; mat: string | Mat;
  /** height bias (stacking order and light): later parts with higher z sit on top */ z?: number;
  /** bevel radius in px (how round the volume looks): 0 = flat plate, 2–3 = soft, ≥ 6 = ball */ round?: number;
  /** force a ramp level offset (−1 darker part, +1 lighter) */ tone?: number;
  /** draw a 1-px seam line in the darker colour where this part sits on another one (default: true when materials differ) */ seam?: boolean;
  /** fixed colour (eyes, highlights): skips light */ color?: string; hidden?: boolean;
}
export interface Spec { w: number; h: number; parts: Part[]; seed?: number; shadow?: boolean | { rx?: number; ry?: number; y?: number; alpha?: number }; outline?: boolean | 'outer' | 'none'; rim?: boolean; ao?: number; flash?: number; dissolve?: number; glow?: string }
export interface Sprite { w: number; h: number; data: Uint8ClampedArray }
export const blank = (w: number, h: number): Sprite => ({ w, h, data: new Uint8ClampedArray(w * h * 4) });

const MATS: Record<string, Partial<Mat>> = {};
/** register reusable materials once per game (name → ramp + texture) */
export function material(name: string, m: Mat) { MATS[name] = m; }
export function resolveMat(S: Style, m: string | Mat): Mat { if (typeof m !== 'string') return m; const r = MATS[m]; if (r) return { ramp: m, ...r } as Mat; if (S.ramps[m]) return { ramp: m }; throw new Error('forge: unknown material/ramp ' + m); }

/** render a spec into a sprite */
export function forge(S: Style, spec: Spec): Sprite {
  const { w, h } = spec; const seed = spec.seed ?? 1; const N = w * h;
  const parts = spec.parts.filter(p => !p.hidden).map((p, i) => ({ ...p, i, m: resolveMat(S, p.mat), z: p.z ?? i * 0.01 }));
  parts.sort((a, b) => a.z - b.z || a.i - b.i);
  const owner = new Int16Array(N).fill(-1), dist = new Float32Array(N);
  // per pixel: topmost part covering the pixel centre
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = parts.length - 1; k >= 0; k--) {
    const d = parts[k].shape(x + 0.5, y + 0.5); if (d <= 0) { owner[y * w + x] = k; dist[y * w + x] = d; break; }
  }
  const out = blank(w, h); const col = new Array<string | null>(N).fill(null);
  const [lx, ly, lz] = S.light;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = owner[i]; if (k < 0) continue; const p = parts[k]; const m = p.m;
    if (p.color) { col[i] = p.color; continue; }
    const R = S.ramps[m.ramp]; const n = R.length;
    // height field from the SDF: a rounded bevel of radius r → normal → lambert
    const r = Math.max(0.5, p.round ?? m.round ?? 3); const f = p.shape;
    const hgt = (X: number, Y: number) => { const d = -f(X, Y); return d <= 0 ? 0 : d >= r ? r : Math.sqrt(r * r - (r - d) * (r - d)); };
    const cx = x + 0.5, cy = y + 0.5; const gx = hgt(cx + 0.7, cy) - hgt(cx - 0.7, cy), gy = hgt(cx, cy + 0.7) - hgt(cx, cy - 0.7);
    let nx = -gx, ny = -gy, nz = 1.4; const nm = Math.hypot(nx, ny, nz); nx /= nm; ny /= nm; nz /= nm;
    // light relative to a flat (viewer-facing) surface: flat = the base colour the artist chose, lit slopes go up, the far side down
    const at = (R as any).at ?? Math.floor(n * 0.6);
    const dot = m.flat ? lz : nx * lx + ny * ly + nz * lz;
    const dd = dot - lz; let li = dd * (S.contrast ?? 2.2) * (dd < 0 ? 0.55 : 1);
    // ambient occlusion: pixel of a lower part close below/around an upper part's edge, and the bottom of the object
    const ao = spec.ao ?? 1;
    if (ao) {
      let occ = 0;
      for (const [ox, oy, wgt] of [[0, -1, 0.5], [0, -2, 0.25], [-1, 0, 0.25], [1, 0, 0.25], [0, 1, 0.12]] as const) {
        const xx = x + ox, yy = y + oy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const o = owner[yy * w + xx]; if (o > k && !parts[o].color && parts[o].z > p.z + 0.001) occ += wgt;
      }
      li -= Math.min(0.7, occ * 0.8) * ao;
    }
    let lv = at + li * (n - 1) / 2 + (p.tone ?? 0);
    // gloss: a hard specular dot where the normal faces the light
    if (m.gloss && nx * lx + ny * ly + nz * lz > 1 - m.gloss * 0.12) lv = n - 1 + 0.4;
    // texture
    const to = (p as any).texOff as number[] | undefined; const t = m.tex ? m.tex(x - Math.round(to?.[0] ?? 0), y - Math.round(to?.[1] ?? 0), dist[i], seed + k * 17) : 0;   // texture travels with a moved part
    if (typeof t === 'string') { col[i] = t; continue; }
    lv += t;
    // ordered dither between two levels on soft materials (only a narrow band → no noise)
    if (m.dither) { const fr = lv - Math.floor(lv); const b = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]][y & 3][x & 3] / 16; lv = fr > 0.35 && fr < 0.65 ? Math.floor(lv) + (fr > b ? 1 : 0) : Math.round(lv); }
    else lv = Math.round(lv);
    if (m.emissive) lv = Math.max(lv, n - 2);
    col[i] = R[Math.max(0, Math.min(n - 1, lv))];
  }
  // seams: 1-px darker line on the upper part where it borders a lower part of another material
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = owner[i]; if (k < 0) continue; const p = parts[k]; if (p.color) continue;
    const seam = p.seam ?? true; if (!seam) continue;
    for (const [ox, oy] of [[0, 1], [1, 0], [-1, 0]] as const) {
      const xx = x + ox, yy = y + oy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue; const o = owner[yy * w + xx];
      if (o >= 0 && o < k && parts[o].m.ramp !== p.m.ramp && !parts[o].color) { const R = S.ramps[p.m.ramp]; const idx = R.indexOf(col[i]!); col[i] = R[Math.max(0, idx - 1)]; break; }
    }
  }
  // rim light: object edge facing away from the light gets one step up (reads as a backlit edge)
  if (spec.rim !== false) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = owner[i]; if (k < 0 || parts[k].color || parts[k].m.rim === false) continue;
    const ex = x - Math.sign(lx), ey = y - Math.sign(ly);
    if (ex >= 0 && ey >= 0 && ex < w && ey < h && owner[ey * w + ex] < 0) { const xx = x + Math.sign(lx), yy = y + Math.sign(ly); if (xx >= 0 && yy >= 0 && xx < w && yy < h && owner[yy * w + xx] >= 0) { const R = S.ramps[parts[k].m.ramp]; const idx = R.indexOf(col[i]!); if (idx >= 0 && idx < 2) col[i] = R[idx + 1]; } }
  }
  // orphan cleanup inside the sprite: a lone pixel whose 4 neighbours share one other colour takes that colour
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; const c = col[i]; if (!c || parts[owner[i]].color) continue; const nb = [col[i - 1], col[i + 1], col[i - w], col[i + w]];
    if (nb.every(q => q && q === nb[0]) && nb[0] !== c && !parts[owner[i - 1]].color) col[i] = nb[0];
  }
  // outline: selective — outer pixels get the darkest colour of the neighbour, pulled toward the outline colour
  const ol = spec.outline ?? true;
  const opaque = (i: number) => col[i] !== null;
  const final = col.slice();
  if (ol && ol !== 'none') {
    const OL = hexRGB(S.outline);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (opaque(i)) continue; let src = -1;
      for (const [ox, oy] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) { const xx = x + ox, yy = y + oy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && opaque(yy * w + xx)) { src = yy * w + xx; break; } }
      if (src < 0) continue; const k = owner[src]; const R = parts[k].color ? null : S.ramps[parts[k].m.ramp];
      final[i] = R ? nearest(S, mixRGB(hexRGB(R[0]), OL, 0.55)) : S.outline;
    }
  }
  // write + flash / dissolve
  for (let i = 0; i < N; i++) {
    const c = final[i]; if (!c) continue;
    if (spec.dissolve && hash2(i % w, (i / w) | 0, seed + 77) < spec.dissolve) continue;
    let rgb = S.rgb.get(c) || hexRGB(c);
    if (spec.flash) { const R = parts[owner[i] >= 0 ? owner[i] : 0]; void R; rgb = mixRGB(rgb, [255, 255, 255], spec.flash); rgb = S.rgb.get(nearest(S, rgb))!; }
    out.data.set([rgb[0], rgb[1], rgb[2], 255], i * 4);
  }
  if (spec.shadow) shadowUnder(out, spec, owner);
  return out;
}
const mixRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** nearest palette colour (perceptual-ish distance) */
export function nearest(S: Style, c: RGB): string { let best = S.palette[0], bd = Infinity; for (const p of S.palette) { const q = S.rgb.get(p)!; const dr = c[0] - q[0], dg = c[1] - q[1], db = c[2] - q[2]; const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db; if (d < bd) { bd = d; best = p; } } return best; }

/** dithered soft shadow ellipse under the object (alpha pixels, drawn only where the sprite is empty) */
function shadowUnder(s: Sprite, spec: Spec, owner: Int16Array) {
  const o = typeof spec.shadow === 'object' ? spec.shadow : {}; const { w, h } = s;
  let minX = w, maxX = 0, maxY = 0; for (let i = 0; i < w * h; i++) if (owner[i] >= 0) { const x = i % w, y = (i / w) | 0; minX = Math.min(minX, x); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const cx = (minX + maxX + 1) / 2, cy = o.y ?? maxY + 0.5, rx = o.rx ?? (maxX - minX + 1) * 0.45, ry = o.ry ?? Math.max(1.5, rx * 0.3), a = Math.round((o.alpha ?? 0.35) * 255);
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    if (x < 0 || y < 0 || x >= w || y >= h) continue; const i = (y * w + x) * 4; if (s.data[i + 3]) continue;
    const k = Math.hypot((x + 0.5 - cx) / rx, (y + 0.5 - cy) / ry); if (k > 1) continue;
    if (k > 0.7 && ((x + y) & 1)) continue; s.data.set([20, 14, 24, k > 0.7 ? a * 0.6 : a], i);
  }
}

// ------------------------------------------------------------------------------------------------ animation
export type Pose = (t: number, p: Part, i: number) => Partial<Part> | { dx?: number; dy?: number; sx?: number; sy?: number; rot?: number; px?: number; py?: number } | null;
/** n frames of a spec; pose(t ∈ [0,1), part) returns a transform for that part (pivot px/py in sprite px) */
export function frames(S: Style, spec: Spec, n: number, pose: (t: number, p: Part, i: number) => any, extra?: (t: number) => Partial<Spec>): Sprite[] {
  const out: Sprite[] = [];
  for (let f = 0; f < n; f++) {
    const t = f / n;
    const parts = spec.parts.map((p, i) => { const tr = pose(t, p, i); if (!tr) return p; const { dx, dy, sx, sy, rot, px, py, ...rest } = tr; return { ...p, ...rest, texOff: [dx || 0, dy || 0], shape: dx || dy || sx || sy || rot ? xform(p.shape, { dx, dy, sx, sy, rot, px, py }) : p.shape }; });
    out.push(forge(S, { ...spec, parts, ...(extra ? extra(t) : {}) }));
  }
  return out;
}
/** ready poses. Parts are matched by name. foot = pivot y (ground line). */
export const POSE = {
  /** idle breathing: body scales up 1 px, head bobs */
  breathe: (foot: number, body = /body|torso/, head = /head|hat|face|eye/) => (t: number, p: Part) => { const s = Math.sin(t * Math.PI * 2); if (p.name && body.test(p.name)) return { sy: 1 + 0.06 * Math.max(0, s), py: foot }; if (p.name && head.test(p.name)) return { dy: s > 0.3 ? -1 : 0 }; return null; },
  /** squash & stretch hop: squash on landing, stretch going up */
  hop: (foot: number, height = 4) => (t: number) => { const u = Math.sin(t * Math.PI); const land = t < 0.15 || t > 0.85; return { dy: -Math.round(u * height), sx: land ? 1.15 : 0.92, sy: land ? 0.85 : 1.1, py: foot, px: 0 }; },
  /** 2-legged walk: legs swing, body bobs */
  walk: (leg = /leg|boot|foot/, body = /body|torso|head|hat|arm|face|eye/) => (t: number, p: Part, i: number) => { const s = Math.sin(t * Math.PI * 2); if (p.name && leg.test(p.name)) return { dx: Math.round(s * 1.5) * (i % 2 ? 1 : -1) }; if (p.name && body.test(p.name)) return { dy: Math.abs(s) > 0.7 ? -1 : 0 }; return null; },
  /** sway (trees, flags, grass): rotate around the base */
  sway: (baseY: number, deg = 4, match = /crown|top|leaf|flag|cloth/) => (t: number, p: Part) => (p.name && match.test(p.name) ? { rot: Math.sin(t * Math.PI * 2) * deg, py: baseY, px: 0 } : null),
  /** attack: wind-up back, strike forward (frame 2 is the smear frame: call smearFrame on it) */
  strike: (match = /weapon|arm|rake|tool/) => (t: number, p: Part) => (p.name && match.test(p.name) ? { rot: t < 0.34 ? -35 : t < 0.67 ? 50 : 10 } : null),
};
/** hit flash frame (white-ish), death dissolve frames */
export const hitFlash = (S: Style, spec: Spec) => forge(S, { ...spec, flash: 0.75 });
export const dissolve = (S: Style, spec: Spec, n = 4) => Array.from({ length: n }, (_, i) => forge(S, { ...spec, dissolve: (i + 1) / (n + 1), shadow: false }));
/** smear: motion trail of the brightest colour behind a fast part */
export function smearFrame(S: Style, spec: Spec, partName: RegExp, from: { rot?: number; px?: number; py?: number }, to: { rot?: number; px?: number; py?: number }, steps = 4): Sprite {
  const trail: Part[] = []; for (const p of spec.parts) if (p.name && partName.test(p.name)) for (let k = 0; k < steps; k++) { const t = k / steps; trail.push({ ...p, name: 'smear', z: (p.z ?? 0) - 0.001, tone: 2, round: 0.5, seam: false, shape: xform(p.shape, { rot: (from.rot ?? 0) + ((to.rot ?? 0) - (from.rot ?? 0)) * t, px: from.px, py: from.py }) }); }
  return forge(S, { ...spec, parts: [...trail, ...spec.parts.map(p => (p.name && partName.test(p.name) ? { ...p, shape: xform(p.shape, to) } : p))] });
}

// ------------------------------------------------------------------------------------------------ variants & sheets
/** n variants of a spec builder by seed (the builder may pick sizes/colours from rnd) */
export function variants(build: (rnd: () => number, seed: number) => Spec, S: Style, n = 6, seed0 = 1): Sprite[] {
  return Array.from({ length: n }, (_, k) => { let a = (seed0 + k) * 2654435761 >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return forge(S, { seed: seed0 + k, ...build(rnd, seed0 + k) }); });
}
/** frames side by side (an animation strip) */
export function strip(fr: Sprite[]): Sprite { const w = fr[0].w, h = fr[0].h; const o = blank(w * fr.length, h); fr.forEach((f, k) => blit(o, f, k * w, 0)); return o; }
export function blit(dst: Sprite, src: Sprite, ox: number, oy: number, scale = 1) {
  for (let y = 0; y < src.h * scale; y++) for (let x = 0; x < src.w * scale; x++) {
    const X = ox + x, Y = oy + y; if (X < 0 || Y < 0 || X >= dst.w || Y >= dst.h) continue; const si = (((y / scale) | 0) * src.w + ((x / scale) | 0)) * 4; const a = src.data[si + 3]; if (!a) continue;
    const di = (Y * dst.w + X) * 4; const t = a / 255; for (let c = 0; c < 3; c++) dst.data[di + c] = dst.data[di + c] * (1 - t) + src.data[si + c] * t; dst.data[di + 3] = Math.max(dst.data[di + 3], a);
  }
}
/** browser: sprite → canvas (for Phaser: scene.textures.addCanvas(key, toCanvas(spr)) or addSpriteSheet) */
export function toCanvas(s: Sprite): HTMLCanvasElement { const c = document.createElement('canvas'); c.width = s.w; c.height = s.h; const g = c.getContext('2d')!; const im = g.createImageData(s.w, s.h); im.data.set(s.data); g.putImageData(im, 0, 0); return c; }
