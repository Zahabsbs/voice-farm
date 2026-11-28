// Autotiler: soft terrain transitions for top-down tile maps, painted per pixel (no tileset PNGs needed).
//
// Every terrain is a layer with a priority. For a pixel, the coverage of terrain T is the bilinear blend of the
// membership of the 4 surrounding tile CENTRES ("dual grid"): exactly the shape the 16-tile marching-squares / 47-tile
// blob sets encode (straight edges stay on tile borders, outer corners get rounded, inner corners filled), but drawn
// directly with per-pixel dithered noise so edges are ragged for grass/sand and crisp for asphalt with curbs.
// `round` blends between square tiles (0) and full blob rounding (1). Higher-priority terrains count as members of the
// lower ones, so a path under a plaza never leaves a grass seam between them.
//
//   const res = paintTerrain(ctx, { w, h, ts: 16, at: (tx, ty) => myTerrainId, terrains: [...], base: GRASS });
//   res.idAt(px, py)    // which terrain ended up at a pixel (draw decor only where it belongs)
import { hash2, vnoise } from './noise';

export interface TerrainDef {
  id: number;
  /** draw order: higher covers lower */
  pri: number;
  /** base texture colour at world pixel (0xRRGGBB); use ditherPick/fbm for variation */
  fill: (x: number, y: number) => number;
  /** rim colour on the inner side of the boundary (curb stone, worn path edge, baseboard) */
  edge?: number | ((x: number, y: number) => number);
  /** rim width in px (default 1) */
  edgeW?: number;
  /** 1-px colour on the OUTER side (on whatever lies below), e.g. a curb shadow or trampled grass */
  lip?: number;
  /** only put the lip on these sides of the terrain: 's' below, 'e' right, 'n', 'w' (default all) */
  lipSides?: string;
  /** boundary noise amplitude 0..0.45 — 0 = clean edge, 0.3 = ragged dithered grass/sand edge */
  rough?: number;
  /** 0 square .. 1 fully rounded blob corners (default 1) */
  round?: number;
  /** feature size of the edge wobble in px (default 5) */
  wobble?: number;
}
export interface AutotileOpts {
  /** canvas size in px */ w: number; h: number;
  /** cell size in px */ ts: number;
  /** terrain id of a cell; cells outside the map are clamped to the nearest edge cell */
  at: (tx: number, ty: number) => number;
  terrains: TerrainDef[];
  /** terrain painted where no other one covers (default: the lowest priority) */
  base?: number;
  seed?: number;
}
export interface AutotileResult { ids: Uint8Array; w: number; h: number; idAt: (x: number, y: number) => number; order: number[] }

export function paintTerrain(g: CanvasRenderingContext2D, o: AutotileOpts): AutotileResult {
  const { w, h, ts } = o, seed = o.seed ?? 1;
  const defs = [...o.terrains].sort((a, b) => a.pri - b.pri);
  const byId = new Map(defs.map(d => [d.id, d]));
  const base = byId.get(o.base ?? defs[0].id)!;
  const cw = Math.ceil(w / ts), chh = Math.ceil(h / ts);
  // cell priority grid (with clamped borders)
  const pri = new Float32Array(cw * chh); const cid = new Int16Array(cw * chh);
  for (let ty = 0; ty < chh; ty++) for (let tx = 0; tx < cw; tx++) { const id = o.at(tx, ty); const d = byId.get(id) || base; pri[ty * cw + tx] = d.pri; cid[ty * cw + tx] = d.id; }
  const P = (tx: number, ty: number) => pri[Math.max(0, Math.min(chh - 1, ty)) * cw + Math.max(0, Math.min(cw - 1, tx))];
  // per-pixel winner (index into defs)
  const win = new Uint8Array(w * h); const baseI = defs.indexOf(base);
  win.fill(baseI);
  for (let ty = 0; ty < chh; ty++) for (let tx = 0; tx < cw; tx++) {
    const x0 = tx * ts, y0 = ty * ts, x1 = Math.min(w, x0 + ts), y1 = Math.min(h, y0 + ts);
    // a cell whose 8 neighbours share its priority is solid: no per-pixel work
    const p = P(tx, ty); let uniform = true;
    for (let dy = -1; dy <= 1 && uniform; dy++) for (let dx = -1; dx <= 1; dx++) if (P(tx + dx, ty + dy) !== p) { uniform = false; break; }
    if (uniform) { const k = defs.findIndex(d => d.id === cid[ty * cw + tx]); for (let y = y0; y < y1; y++) win.fill(Math.max(baseI, k), y * w + x0, y * w + x1); continue; }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      // dual-grid sample: the 4 cell centres around this pixel
      const fx = (x + 0.5) / ts - 0.5, fy = (y + 0.5) / ts - 0.5; const ax = Math.floor(fx), ay = Math.floor(fy); const u = fx - ax, v = fy - ay;
      const p00 = P(ax, ay), p10 = P(ax + 1, ay), p01 = P(ax, ay + 1), p11 = P(ax + 1, ay + 1), own = P(tx, ty);
      let k = baseI;
      for (let i = defs.length - 1; i >= 0; i--) {
        const d = defs[i]; if (d.pri <= base.pri) break;
        const m = (q: number) => (q >= d.pri ? 1 : 0);
        const bil = (m(p00) * (1 - u) + m(p10) * u) * (1 - v) + (m(p01) * (1 - u) + m(p11) * u) * v;
        const r = d.round ?? 1; const c = m(own) * (1 - r) + bil * r;
        if (c <= 0) continue;
        const rough = d.rough ?? 0;
        const n = rough ? (vnoise(x, y, d.wobble ?? 5, seed + i * 31) * 0.7 + hash2(x, y, seed + i) * 0.3 - 0.5) * 2 * rough : 0;
        if (c >= 1 || c > 0.5 + n) { k = i; break; }
      }
      win[y * w + x] = k;
    }
  }
  // paint fills, rims and lips into an ImageData
  const img = g.getImageData(0, 0, w, h); const px = new Uint32Array(img.data.buffer);
  const put = (i: number, c: number) => { px[i] = 0xff000000 | ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = win[i], d = defs[k];
    let c = d.fill(x, y);
    if (d.edge !== undefined) { const ew = d.edgeW ?? 1; let rim = false;
      for (let r = 1; r <= ew && !rim; r++) { if ((x >= r && win[i - r] < k) || (x + r < w && win[i + r] < k) || (y >= r && win[i - r * w] < k) || (y + r < h && win[i + r * w] < k)) rim = true; }
      if (rim) c = typeof d.edge === 'function' ? d.edge(x, y) : d.edge; }
    // lip: a lower pixel touching a higher terrain that has a lip colour
    if (k < defs.length - 1) {
      const nb = (j: number, side: string) => { const q = defs[win[j]]; return win[j] > k && q.lip !== undefined && (!q.lipSides || q.lipSides.includes(side)) ? q : null; };
      const q = (y > 0 && nb(i - w, 's')) || (x > 0 && nb(i - 1, 'e')) || (y + 1 < h && nb(i + w, 'n')) || (x + 1 < w && nb(i + 1, 'w'));
      if (q) c = q.lip!;
    }
    put(i, c);
  }
  g.putImageData(img, 0, 0);
  const ids = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) ids[i] = defs[win[i]].id;
  return { ids, w, h, idAt: (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h) ? -1 : ids[(y | 0) * w + (x | 0)], order: defs.map(d => d.id) };
}

/** 47-tile blob index (8-neighbour mask with corners only counted next to both edges) for tile-based engines */
export function blobMask(same: (dx: number, dy: number) => boolean): number {
  const n = same(0, -1), e = same(1, 0), s = same(0, 1), w = same(-1, 0);
  let m = (n ? 1 : 0) | (e ? 4 : 0) | (s ? 16 : 0) | (w ? 64 : 0);
  if (n && e && same(1, -1)) m |= 2; if (s && e && same(1, 1)) m |= 8; if (s && w && same(-1, 1)) m |= 32; if (n && w && same(-1, -1)) m |= 128;
  return m;
}

/** a reference sheet: every 2x2 dual-grid combination of terrains a (low) and b (high), 4 x 4 cells of 2x2 tiles */
export function dualGridSheet(a: TerrainDef, b: TerrainDef, ts = 16): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 4 * 3 * ts; c.height = 4 * 3 * ts; const g = c.getContext('2d')!;
  const grid: number[] = []; const W = 12;
  for (let m = 0; m < 16; m++) { const cx = (m % 4) * 3, cy = Math.floor(m / 4) * 3; for (let k = 0; k < 4; k++) grid[(cy + (k >> 1)) * W + cx + (k & 1)] = (m >> k) & 1 ? b.id : a.id; }
  paintTerrain(g, { w: c.width, h: c.height, ts, at: (x, y) => grid[y * W + x] ?? a.id, terrains: [a, b], base: a.id });
  return c;
}
