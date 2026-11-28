// Земля мира одним холстом через автотайлер кита (мягкие переходы трава / тропа / песок / вода, попиксельный дизеринг).
import { paintTerrain, type TerrainDef } from '@shared/gfx/autotile';
import { fbm, hash2, ditherPick } from '@shared/gfx/noise';
import { tuftStrip } from '@shared/gfx/sprite';
import { TS, MW, MH, T, type WorldMap } from './map';

const pick = (cols: number[], x: number, y: number, sc: number, s: number) => ditherPick(cols, Math.min(0.999, Math.max(0, fbm(x, y, sc, s))), x, y);
export function paintWorld(W: WorldMap): { canvas: HTMLCanvasElement; idAt: (x: number, y: number) => number } {
  const w = MW * TS, h = MH * TS, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!;
  const defs: TerrainDef[] = [
    { id: T.FOREST, pri: 0, fill: (x, y) => pick([0x2f5e34, 0x376a38, 0x3f7640, 0x467e42], x, y, 22, 1) },
    { id: T.GRASS, pri: 1, rough: 0.35, fill: (x, y) => { const v = hash2(x, y, 9); return v > 0.985 ? 0x8ccc5a : pick([0x4f9a42, 0x58a646, 0x60ae4a, 0x6ab64e], x, y, 26, 2); } },
    { id: T.MEADOW, pri: 2, rough: 0.4, fill: (x, y) => { const v = hash2(x, y, 4); return v > 0.975 ? (v > 0.99 ? 0xf6e870 : 0xf2f0ea) : pick([0x68b24e, 0x74bc52, 0x7ec458], x, y, 18, 3); } },
    { id: T.ROCK, pri: 3, rough: 0.3, fill: (x, y) => pick([0x7c766e, 0x878076, 0x938b80, 0x9e968a], x, y, 14, 5), lip: 0x5a5650 },
    { id: T.SAND, pri: 4, rough: 0.25, fill: (x, y) => pick([0xd6be86, 0xdec890, 0xe6d29c], x, y, 10, 6) },
    { id: T.PATH, pri: 5, rough: 0.2, round: 0.8, fill: (x, y) => { const v = hash2(x, y, 7); return v > 0.97 ? 0xa8845a : pick([0xbe9866, 0xc6a26e, 0xceac78], x, y, 12, 7); }, edge: 0xa88458, lip: 0x467e3a, lipSides: 's' },
    { id: T.SOIL, pri: 6, round: 0.2, fill: (x, y) => { const row = (y % 16) < 3 ? -1 : 0; const v = pick([0x6e4628, 0x784e2e, 0x825634], x, y, 8, 8); return row ? 0x5a3820 : v; }, edge: 0x5a3820, lip: 0x8a6a3e },
    { id: T.WATER, pri: 7, round: 1, fill: (x, y) => { const f = fbm(x, y, 20, 11); const sp = hash2(x, y, 12) > 0.992; return sp ? 0xbfe4f6 : ditherPick([0x2e64a6, 0x3570b2, 0x3d7cbe, 0x4a8ac8], Math.min(0.999, f), x, y); }, edge: 0x8ac2e2, edgeW: 1, lip: 0xb89a62 },
  ];
  const res = paintTerrain(g, { w, h, ts: TS, at: (tx, ty) => W.g[Math.max(0, Math.min(MH - 1, ty)) * MW + Math.max(0, Math.min(MW - 1, tx))], terrains: defs, base: T.FOREST, seed: 3 });
  // трава: пучки по траве и лугу (запечены в землю)
  const tufts = [0, 1, 2].map((s) => tuftStrip(['#3e7a36', '#58a246', '#78c05a'], s));
  for (let i = 0; i < 9000; i++) {
    const x = Math.floor(hash2(i, 1, 5) * w), y = Math.floor(hash2(i, 2, 5) * h); const id = res.idAt(x, y);
    if (id !== T.GRASS && id !== T.MEADOW && id !== T.FOREST) continue;
    g.drawImage(tufts[i % 3], (i % 3) * 7, 0, 7, 7, x - 3, y - 6, 7, 7);
  }
  return { canvas: c, idAt: res.idAt };
}

// Каменоломня: пол, глубокий пол, стены. У стены над проходом — каменная «лицевая» грань (вид ¾), сверху тёмная толща.
import { QW, QH, Q, type QMap } from './quarry';
export function paintQuarry(M: QMap): HTMLCanvasElement {
  const w = QW * TS, h = QH * TS, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!;
  const defs: TerrainDef[] = [
    { id: Q.WALL, pri: 0, fill: (x, y) => pick([0x1c1820, 0x221d26, 0x28222c], x, y, 10, 21) },
    { id: Q.FLOOR, pri: 1, rough: 0.3, fill: (x, y) => { const v = hash2(x, y, 22); return v > 0.985 ? 0x9a8e7e : pick([0x5e544c, 0x685d54, 0x72665c], x, y, 12, 23); }, lip: 0x14101a },
    { id: Q.DEEP, pri: 2, rough: 0.35, fill: (x, y) => { const v = hash2(x, y, 24); return v > 0.988 ? 0x8ac0e0 : pick([0x4a5060, 0x535a6a, 0x5c6474], x, y, 12, 25); }, lip: 0x14101a },
  ];
  paintTerrain(g, { w, h, ts: TS, at: (tx, ty) => M.g[Math.max(0, Math.min(QH - 1, ty)) * QW + Math.max(0, Math.min(QW - 1, tx))], terrains: defs, base: Q.WALL, seed: 9 });
  const id = g.getImageData(0, 0, w, h), p = id.data;
  const put = (x: number, y: number, col: number) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 4; p[i] = col >> 16; p[i + 1] = (col >> 8) & 255; p[i + 2] = col & 255; p[i + 3] = 255; };
  for (let ty = 0; ty < QH - 1; ty++) for (let tx = 0; tx < QW; tx++) {
    if (M.g[ty * QW + tx] !== Q.WALL || M.g[(ty + 1) * QW + tx] === Q.WALL) continue;
    // грань стены: нижние 11 px тайла, светлее к низу, трещины и сколы
    for (let yy = 5; yy < 16; yy++) for (let xx = 0; xx < 16; xx++) { const X = tx * TS + xx, Y = ty * TS + yy; const k = (yy - 5) / 11; const crack = hash2(X >> 1, Y, 31) > 0.93 || ((X + Math.floor(Y / 4) * 5) % 11 === 0 && hash2(X, Y >> 2, 32) > 0.4);
      const base = ditherPick([0x3a3440, 0x48404e, 0x564c5a, 0x62586a], Math.min(0.999, k * 0.85 + fbm(X, Y, 6, 33) * 0.3), X, Y); put(X, Y, crack ? 0x2a2430 : base); }
    for (let xx = 0; xx < 16; xx++) put(tx * TS + xx, ty * TS + 5, 0x7a6e80);   // светлая кромка
    for (let xx = 0; xx < 16; xx++) if (hash2(tx * TS + xx, ty, 34) > 0.5) put(tx * TS + xx, ty * TS + 16, 0x2a2228);   // тень у подножия
  }
  g.putImageData(id, 0, 0);
  return c;
}
