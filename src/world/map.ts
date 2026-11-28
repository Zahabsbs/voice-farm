// Открытый мир Voice Farm 2.0: ферма в центре, пруд, деревня, лес по краям, горы с пещерой на юге.
// Чистые данные (без Phaser): сетка земли + список объектов. Детерминированно от seed.
export const TS = 16, MW = 112, MH = 84;
export const T = { GRASS: 0, MEADOW: 1, PATH: 2, SOIL: 3, SAND: 4, WATER: 5, ROCK: 6, FOREST: 7 } as const;
export interface Obj { k: string; x: number; y: number; solid?: number; flip?: boolean; tag?: string }
export interface WorldMap { g: Uint8Array; objs: Obj[]; plots: [number, number][]; spawn: [number, number]; pen: { x0: number; y0: number; x1: number; y1: number }; coop: [number, number]; zones: Record<string, [number, number]> }

const rnd = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const hash = (x: number, y: number, s = 0) => { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); };

export function makeWorld(seed = 7): WorldMap {
  const R = rnd(seed), g = new Uint8Array(MW * MH).fill(T.GRASS), objs: Obj[] = [];
  const set = (x: number, y: number, t: number) => { if (x >= 0 && y >= 0 && x < MW && y < MH) g[y * MW + x] = t; };
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= MW || y >= MH ? T.FOREST : g[y * MW + x]);
  const rect = (x0: number, y0: number, x1: number, y1: number, t: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) set(x, y, t); };
  const blob = (cx: number, cy: number, rx: number, ry: number, t: number, wob = 0.25) => { for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y++) for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x++) { const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (d < 1 + (hash(x, y, seed) - 0.5) * wob) set(x, y, t); } };
  // лесная опушка: тёмная трава по краю карты, рваная граница
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) { const e = Math.min(x, y, MW - 1 - x, MH - 1 - y); if (e < 7 + hash(x >> 1, y >> 1, 3) * 5) set(x, y, T.FOREST); }
  // луг с цветами
  blob(84, 22, 12, 8, T.MEADOW, 0.6); blob(26, 60, 10, 7, T.MEADOW, 0.6);
  // горы на юге
  blob(56, 80, 26, 12, T.ROCK, 0.5);
  // пруд
  blob(30, 40, 8, 6, T.SAND, 0.3); blob(30, 40, 6.5, 4.6, T.WATER, 0.25);
  // тропинки: от дома к деревне, к пруду, к пещере, к лугу
  const path = (pts: [number, number][], w = 1) => { for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay)); for (let k = 0; k <= n; k++) { const x = Math.round(ax + (bx - ax) * k / n), y = Math.round(ay + (by - ay) * k / n); for (let dy = 0; dy < w; dy++) for (let dx = 0; dx < w; dx++) if (at(x + dx, y + dy) !== T.WATER) set(x + dx, y + dy, T.PATH); } } };
  path([[50, 36], [50, 46], [56, 46], [56, 70]], 2); path([[50, 36], [44, 36], [44, 22], [34, 22]], 2); path([[44, 36], [38, 38]], 2); path([[56, 46], [70, 46], [80, 30], [84, 24]], 2); path([[44, 22], [60, 18], [66, 30]], 2);
  // площадь у лавки
  rect(32, 20, 46, 24, T.PATH);
  // поле: вспаханные грядки
  const plots: [number, number][] = []; for (let y = 39; y <= 44; y++) for (let x = 38 + 4; x <= 48; x++) { if (y === 41 || y === 42 && x % 7 === 0) continue; }
  for (let y = 39; y <= 44; y++) for (let x = 41; x <= 48; x++) { set(x, y, T.SOIL); plots.push([x, y]); }
  // загон
  const pen = { x0: 60, y0: 36, x1: 75, y1: 44 };
  // ----- объекты
  const add = (k: string, x: number, y: number, solid = 0, o: Partial<Obj> = {}) => objs.push({ k, x: x * TS + 8, y: y * TS + 12, solid, ...o });
  add('farmhouse', 49, 33, 26); add('barn', 66, 32, 28); add('silo', 74, 31, 12); add('well', 54, 37, 9); add('mailbox', 52, 36, 2);
  add('shop', 39, 19, 22); add('cottage', 30, 19, 20); add('lamp', 36, 24, 2); add('lamp', 46, 21, 2); add('bench', 42, 24, 5); add('signpost', 47, 36, 2);
  add('barrel', 45, 33, 4); add('barrel', 46, 33, 4); add('crate', 44, 34, 5); add('haybale', 71, 33, 6); add('haybale', 72, 34, 6); add('trough', 68, 41, 6);
  add('cave', 56, 72, 24, { tag: 'cave' });
  // забор загона
  for (let x = pen.x0; x <= pen.x1; x++) { add('fenceh', x, pen.y0, 3); if (x < 66 || x > 68) add('fenceh', x, pen.y1, 3); }
  for (let y = pen.y0 + 1; y < pen.y1; y++) { add('fencev', pen.x0, y, 3); add('fencev', pen.x1, y, 3); }
  // забор поля
  for (let x = 40; x <= 49; x++) add('fenceh', x, 38, 3);
  // деревья: густой лес по краям, рощи внутри
  const trees = ['tree_a', 'tree_b', 'tree_c', 'pine_a', 'pine_b', 'birch'], used = new Set<string>();
  const freeAround = (x: number, y: number, r: number) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { if (used.has(`${x + dx},${y + dy}`)) return false; const t = at(x + dx, y + dy); if (t === T.PATH || t === T.SOIL || t === T.WATER) return false; } return true; };
  const nearObj = (x: number, y: number, r: number) => objs.some((o) => o.solid && Math.abs(o.x / TS - x) < r + o.solid / 8 && Math.abs(o.y / TS - y) < r + o.solid / 10);
  for (let y = 1; y < MH - 1; y += 2) for (let x = 1; x < MW - 1; x += 2) {
    const t = at(x, y), j = (R() - 0.5) * 1.6, xx = Math.round(x + j), yy = Math.round(y + (R() - 0.5) * 1.6);
    const inPen = xx >= pen.x0 - 1 && xx <= pen.x1 + 1 && yy >= pen.y0 - 1 && yy <= pen.y1 + 1;
    if (inPen || !freeAround(xx, yy, 1) || nearObj(xx, yy, 2)) continue;
    let p = t === T.FOREST ? 0.62 : t === T.ROCK ? 0.06 : 0.035; if (Math.hypot(xx - 56, yy - 38) < 14) p *= 0.35;
    if (R() < p) { const k = t === T.FOREST && R() < 0.45 ? (R() < 0.5 ? 'pine_a' : 'pine_b') : t === T.ROCK ? 'pine_b' : (R() < 0.08 ? 'tree_apple' : R() < 0.06 ? 'tree_autumn' : trees[Math.floor(R() * trees.length)]); add(k, xx, yy, 5, { flip: R() < 0.5 }); used.add(`${xx},${yy}`); continue; }
    if (t !== T.WATER && t !== T.PATH && t !== T.SOIL && R() < (t === T.ROCK ? 0.25 : t === T.MEADOW ? 0.5 : t === T.FOREST ? 0.3 : 0.2)) {
      const d = t === T.ROCK ? ['rock_s', 'rock_m', 'rock_l', 'rock_s'][Math.floor(R() * 4)] : t === T.MEADOW ? ['flowers_a', 'flowers_b', 'flowers_a', 'bush_b'][Math.floor(R() * 4)] : ['bush_a', 'bush_b', 'flowers_a', 'flowers_b', 'flowers_a', 'flowers_b', 'rock_s', 'mushroom', 'stump', 'log', 'bush_a', 'flowers_b'][Math.floor(R() * 12)];
      add(d, xx, yy, d.startsWith('rock_l') ? 8 : d.startsWith('rock_m') ? 5 : d === 'log' ? 5 : d === 'stump' ? 3 : 0, { flip: R() < 0.5 }); used.add(`${xx},${yy}`);
    }
  }
  // камыш у пруда
  for (let i = 0; i < 26; i++) { const a = R() * 6.28, x = Math.round(30 + Math.cos(a) * 7.4), y = Math.round(40 + Math.sin(a) * 5.2); if (at(x, y) === T.SAND) add('reeds', x, y, 0, { flip: R() < 0.5 }); }
  return { g, objs, plots, spawn: [52 * TS, 37 * TS], pen, coop: [57, 41], zones: { farm: [52, 37], village: [38, 22], pond: [30, 40], cave: [56, 72], meadow: [84, 22] } };
}
export const terrainAt = (W: WorldMap, x: number, y: number) => { const tx = Math.floor(x / TS), ty = Math.floor(y / TS); return tx < 0 || ty < 0 || tx >= MW || ty >= MH ? T.FOREST : W.g[ty * MW + tx]; };
