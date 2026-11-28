// Deterministic noise + ordered dithering helpers for procedural pixel art (no deps, no Phaser).
/** hash of an integer pair -> [0,1) */
export function hash2(x: number, y: number, s = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);
/** smooth value noise in [0,1); `scale` = feature size in pixels */
export function vnoise(x: number, y: number, scale: number, s = 0): number {
  const fx = x / scale, fy = y / scale, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fade(fx - x0), ty = fade(fy - y0);
  const a = hash2(x0, y0, s), b = hash2(x0 + 1, y0, s), c = hash2(x0, y0 + 1, s), d = hash2(x0 + 1, y0 + 1, s);
  return (a + (b - a) * tx) + ((c + (d - c) * tx) - (a + (b - a) * tx)) * ty;
}
/** two octaves of value noise, [0,1) */
export function fbm(x: number, y: number, scale: number, s = 0): number { return vnoise(x, y, scale, s) * 0.65 + vnoise(x, y, scale / 2.7, s + 17) * 0.35; }
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** 4x4 Bayer threshold in (0,1) */
export function bayer4(x: number, y: number): number { return (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16; }
/** pick one of `cols` for a continuous t in [0,1] with ordered dithering between neighbours (pixel-art gradients) */
export function ditherPick<T>(cols: T[], t: number, x: number, y: number): T {
  const n = cols.length - 1; const v = Math.max(0, Math.min(0.9999, t)) * n; const i = Math.floor(v);
  return cols[Math.min(n, i + (v - i > bayer4(x, y) ? 1 : 0))];
}
/** '#rrggbb' -> 0xrrggbb */
export const hex = (s: string) => parseInt(s.slice(1), 16);
export const toHex = (n: number) => '#' + (n & 0xffffff).toString(16).padStart(6, '0');
/** mix two 0xrrggbb colours */
export function mixN(a: number, b: number, t: number): number {
  const ch = (s: number) => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
/** lighten (k>0) / darken (k<0) a 0xrrggbb colour */
export function shadeN(c: number, k: number): number { return k >= 0 ? mixN(c, 0xffffff, k) : mixN(c, 0x000000, -k); }
/** WCAG relative luminance + contrast ratio (used by the UI review too) */
export function luminance(c: number): number {
  const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  return 0.2126 * f((c >> 16) & 255) + 0.7152 * f((c >> 8) & 255) + 0.0722 * f(c & 255);
}
export function contrast(a: number, b: number): number { const la = luminance(a), lb = luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); }
