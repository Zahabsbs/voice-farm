// Каменоломня: пещера, вырезанная «пьяным шагом» + клеточный автомат. Каждый день новая (seed = день).
// Глубже (правее) — богаче руда и злее монстры; в дальнем зале — Каменный голем.
import { TS } from './map';
export const QW = 64, QH = 44;
export const Q = { WALL: 0, FLOOR: 1, DEEP: 2 } as const;
export interface Rock { x: number; y: number; k: string; hp: number; drop: [string, number][] }
export interface QMap { g: Uint8Array; rocks: Rock[]; deco: { k: string; x: number; y: number }[]; spawns: [number, number][]; entry: [number, number]; boss: [number, number] }
const rnd = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };

export function makeQuarry(day: number): QMap {
  const R = rnd(day * 977 + 13), g = new Uint8Array(QW * QH).fill(Q.WALL);
  const at = (x: number, y: number) => (x < 1 || y < 1 || x >= QW - 1 || y >= QH - 1 ? Q.WALL : g[y * QW + x]);
  const dig = (x: number, y: number, r = 1) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx > 1 && yy > 1 && xx < QW - 2 && yy < QH - 2) g[yy * QW + xx] = Q.FLOOR; } };
  // главный ход от входа (слева) к залу голема (справа), с ответвлениями
  let x = 3, y = Math.floor(QH / 2);
  const entry: [number, number] = [x, y];
  while (x < QW - 10) { dig(x, y, R() < 0.3 ? 2 : 1); x += R() < 0.7 ? 1 : 0; y += Math.round((R() - 0.5) * 2.2); y = Math.max(5, Math.min(QH - 6, y)); if (R() < 0.06) { let bx = x, by = y; const dy = R() < 0.5 ? -1 : 1; for (let i = 0; i < 10 + R() * 14; i++) { dig(bx, by, 1); by += dy; bx += Math.round((R() - 0.5) * 2); if (by < 4 || by > QH - 5) break; } } }
  const boss: [number, number] = [QW - 8, y];
  for (let yy = -5; yy <= 5; yy++) for (let xx = -6; xx <= 5; xx++) if ((xx / 6) ** 2 + (yy / 5) ** 2 < 1) dig(boss[0] + xx, boss[1] + yy, 0);
  // боковые залы
  for (let i = 0; i < 9; i++) { const cx = 8 + Math.floor(R() * (QW - 20)), cy = 5 + Math.floor(R() * (QH - 10)); if (at(cx, cy) !== Q.FLOOR && !nearFloor(cx, cy)) continue; const rx = 3 + R() * 4, ry = 2 + R() * 3; for (let yy = -6; yy <= 6; yy++) for (let xx = -8; xx <= 8; xx++) if ((xx / rx) ** 2 + (yy / ry) ** 2 < 1 + (R() - 0.5) * 0.4) dig(cx + xx, cy + yy, 0); }
  function nearFloor(cx: number, cy: number) { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (at(cx + dx, cy + dy) === Q.FLOOR) return true; return false; }
  // сглаживание стен
  for (let it = 0; it < 2; it++) { const c = g.slice(); for (let yy = 1; yy < QH - 1; yy++) for (let xx = 1; xx < QW - 1; xx++) { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (c[(yy + dy) * QW + xx + dx] !== Q.WALL) n++; if (c[yy * QW + xx] === Q.WALL && n >= 6) g[yy * QW + xx] = Q.FLOOR; if (c[yy * QW + xx] !== Q.WALL && n <= 2) g[yy * QW + xx] = Q.WALL; } }
  dig(entry[0], entry[1], 1);
  for (let i = 0; i < g.length; i++) if (g[i] === Q.FLOOR && (i % QW) > QW * 0.62) g[i] = Q.DEEP;
  // камни и руда на полу
  const rocks: Rock[] = [], deco: QMap['deco'] = [], spawns: [number, number][] = [], used = new Set<number>();
  for (let yy = 2; yy < QH - 2; yy++) for (let xx = 2; xx < QW - 2; xx++) {
    if (at(xx, yy) === Q.WALL || Math.abs(xx - entry[0]) + Math.abs(yy - entry[1]) < 5 || Math.hypot(xx - boss[0], yy - boss[1]) < 4) continue;
    const depth = xx / QW, r = R();
    if (r < 0.085) {
      const p = R(); let k = 'ore_stone', hp = 3, drop: [string, number][] = [['stone', 1]];
      if (p < 0.05 + depth * 0.1) { k = 'crystal'; hp = 6; drop = [['crystal', 1]]; }
      else if (p < 0.12 + depth * 0.18) { k = 'ore_gold'; hp = 7; drop = [['gold', 1], ['stone', 1]]; }
      else if (p < 0.25 + depth * 0.2) { k = 'ore_iron'; hp = 5; drop = [['iron', 1], ['stone', 1]]; }
      else if (p < 0.45) { k = 'ore_copper'; hp = 4; drop = [['copper', 1], ['stone', 1]]; }
      else if (p < 0.55) { k = 'ore_big'; hp = 6; drop = [['stone', 3]]; }
      rocks.push({ x: xx * TS + 8, y: yy * TS + 12, k, hp, drop }); used.add(yy * QW + xx);
    } else if (r < 0.11) deco.push({ k: ['stalagmite', 'glowshroom', 'bones', 'glowshroom'][Math.floor(R() * 4)], x: xx * TS + 8, y: yy * TS + 12 });
    else if (r < 0.15 && depth > 0.15) spawns.push([xx * TS + 8, yy * TS + 12]);
  }
  // факелы вдоль главного хода и вагонетка у входа
  for (let i = 0; i < 12; i++) { const xx = 4 + Math.floor(i * (QW - 14) / 12), col: number[] = []; for (let yy = 2; yy < QH - 2; yy++) if (at(xx, yy) !== Q.WALL && at(xx, yy - 1) === Q.WALL && !used.has(yy * QW + xx)) col.push(yy); if (col.length) deco.push({ k: 'torch', x: xx * TS + 8, y: col[Math.floor(R() * col.length)] * TS + 6 }); }
  deco.push({ k: 'minecart', x: (entry[0] + 2) * TS, y: (entry[1] - 1) * TS + 4 });
  return { g, rocks, deco, spawns, entry, boss };
}
export const qAt = (M: QMap, x: number, y: number) => { const tx = Math.floor(x / TS), ty = Math.floor(y / TS); return tx < 0 || ty < 0 || tx >= QW || ty >= QH ? Q.WALL : M.g[ty * QW + tx]; };
