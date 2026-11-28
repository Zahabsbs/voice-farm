// Voice Farm 2.0 — состояние игры (чистый TS, без Phaser): сохранение = этот JSON.
import type { Creation } from '../ai/ai';
import type { Foe } from '../ai/foes';
export const CROPS: Record<string, { name: string; days: number; seed: number; sell: number }> = {
  carrot: { name: 'Морковь', days: 2, seed: 2, sell: 6 }, wheat: { name: 'Пшеница', days: 2, seed: 2, sell: 5 }, cabbage: { name: 'Капуста', days: 3, seed: 3, sell: 9 },
  tomato: { name: 'Помидоры', days: 3, seed: 4, sell: 11 }, pumpkin: { name: 'Тыква', days: 4, seed: 6, sell: 18 }, sunflower: { name: 'Подсолнух', days: 3, seed: 3, sell: 8 },
};
export const CROP_ORDER = ['carrot', 'wheat', 'cabbage', 'tomato', 'pumpkin', 'sunflower'];
export interface Plot { crop: string; grow: number; wet: boolean }
export interface Made { id: string; c: Creation; x: number; y: number }
export interface State { v: 2; t: number; day: number; hour: number; x: number; y: number; coins: number; loc: 'farm' | 'quarry'; hp: number; equip: string | null; eggs: string[]; petCow: number; goldCow: boolean; orders: { item: string; n: number; pay: number }[]; orderDay: number; pick: number; foes: Foe[]; foeGen: { day: number; n: number }; stats: { kills: number; ore: number }; seeds: Record<string, number>; sel: string; plots: Record<string, Plot>; made: Made[]; inv: Record<string, number>; quest: number; rng: number }
export const DAY_START = 6, DAY_END = 24, SEC_PER_HOUR = 20;
export function newSave(seed = 1): State {
  const s: State = { v: 2, t: 0, day: 1, hour: 8, x: 52 * 16, y: 37 * 16 + 4, coins: 40, loc: 'farm', hp: 100, equip: null, eggs: [], petCow: 0, goldCow: false, orders: [], orderDay: 0, pick: 1, foes: [], foeGen: { day: 0, n: 0 }, stats: { kills: 0, ore: 0 }, seeds: { carrot: 6, wheat: 4 }, sel: 'carrot', plots: {}, made: [], inv: {}, quest: 0, rng: seed >>> 0 || 1 };
  // поле уже немного засеяно: видно, как растёт
  const pre: [number, number, string, number][] = [[41, 39, 'carrot', 2], [42, 39, 'carrot', 2], [43, 39, 'carrot', 1], [44, 39, 'wheat', 2], [45, 39, 'wheat', 2], [46, 39, 'wheat', 1],
    [41, 40, 'cabbage', 3], [42, 40, 'cabbage', 2], [43, 40, 'tomato', 3], [44, 40, 'tomato', 1], [47, 40, 'pumpkin', 4], [48, 40, 'pumpkin', 3], [47, 39, 'sunflower', 3], [48, 39, 'sunflower', 2]];
  for (const [x, y, c, g] of pre) s.plots[`${x},${y}`] = { crop: c, grow: g, wet: false };
  return s;
}
export const stage = (p: Plot) => { const d = CROPS[p.crop].days; return p.grow >= d ? 2 : p.grow >= Math.ceil(d / 2) ? 1 : 0; };
export const ripe = (p: Plot) => p.grow >= CROPS[p.crop].days;
/** новый день: политые грядки подрастают */
export function nextDay(s: State) { s.day++; s.hour = DAY_START; for (const p of Object.values(s.plots)) { if (p.wet) p.grow++; p.wet = false; } }
export const SELL: Record<string, number> = { goldmilk: 60, milk: 12, egg: 6, wool: 14, stone: 1, copper: 5, iron: 9, gold: 18, crystal: 30 };
export const ITEM_NAME: Record<string, string> = { goldmilk: 'Золотое молоко', potion: 'Зелье', bomb: 'Бомба', milk: 'Молоко', egg: 'Яйцо', wool: 'Шерсть', stone: 'Камень', copper: 'Медь', iron: 'Железо', gold: 'Золото', crystal: 'Кристалл' };
export function load(raw: any): State | null {
  if (!(raw && raw.v === 2 && Number.isFinite(raw.x))) return null;
  const d = newSave(1); for (const k of ['loc', 'hp', 'pick', 'foes', 'foeGen', 'stats', 'equip', 'eggs', 'petCow', 'goldCow', 'orders', 'orderDay'] as const) if ((raw as any)[k] == null) (raw as any)[k] = (d as any)[k];
  return raw as State;
}
