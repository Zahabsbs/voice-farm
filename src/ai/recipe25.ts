// Нейросеть описывает новую вещь как маленькую 3D-скульптуру из деталей (JSON), Кузница 2.5D запекает её в пиксель-спрайт
// со светом, тенью, обводкой и направлениями. Существа — на готовом каркасе (гуманоид / четвероногое) с настоящей анимацией.
// Код от модели не исполняется: каждое поле проверяется и зажимается в рамки (validateModel).
import { V, O, VIEW, directions, type Spec3, type Part3, type Vol, type V3, type Baked } from '@shared/forge/vol';
import { rig, bakeRig } from '@shared/forge/rig25';
import { tint } from '@shared/forge/presets25';
import { TEX, type Style, type Mat } from '@shared/forge/core';

export const SHAPES = ['box', 'ball', 'egg', 'cyl', 'cone', 'rod', 'disc', 'roof'] as const;
export const MATS = ['matte', 'wood', 'metal', 'shiny', 'cloth', 'stone', 'leaves', 'glow', 'glass', 'straw', 'fur'] as const;
export const ITEMS = ['sword', 'dagger', 'axe', 'greataxe', 'spear', 'trident', 'staff', 'torch', 'lantern', 'pickaxe', 'hammer', 'bow', 'shield'] as const;
export const ADDONS = ['horns', 'wings', 'tail', 'spikes', 'crown', 'helmet', 'cape', 'ears', 'hood', 'wizard_hat', 'quiver', 'robe'] as const;
export const BONES = ['head', 'spine', 'hand_r', 'hand_l'] as const;

export interface PartJ { shape: string; at?: number[]; size?: number[]; r?: number; h?: number; r2?: number; to?: number[]; axis?: string; color?: string; mat?: string; mirror?: boolean; eye?: boolean }
export interface ModelJ {
  kind: 'parts' | 'humanoid' | 'quadruped'; scale?: number; parts?: PartJ[];
  // humanoid
  height?: number; build?: string; headScale?: number; skin?: string; flesh?: string; shirt?: string; pants?: string; shoes?: string; hair?: string; hairStyle?: string; beard?: boolean;
  hand_r?: string; hand_l?: string; add?: { kind: string; color?: string; style?: string }[]; attach?: { bone: string; parts: PartJ[] }[];
  // quadruped
  animal?: string; color?: string; belly?: string; legLength?: number; size?: number;
}

const num = (v: any, a: number, b: number, d: number) => { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const hex = (v: any, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : d);
const pick = <T extends string>(v: any, list: readonly T[], d: T): T => (list.includes(v) ? v : d);
const v3 = (v: any, lim: number, d: V3 = [0, 0, 0]): V3 => (Array.isArray(v) ? [0, 1, 2].map((i) => num(v[i], i === 2 ? -4 : -lim, lim, d[i])) as V3 : d);

/** проверка JSON модели: всё лишнее выбрасывается, числа зажимаются, деталей не больше 28 */
// модель часто даёт детали-«пылинки» (шипы r 0.2, глаза 0.2) — на спрайте их не видно; поднимаем до минимума
const minPart = (l: PartJ[]) => l.map((p) => ({ ...p, r: p.r != null ? Math.max(p.r, p.eye ? 0.7 : 0.8) : p.r, h: p.h != null ? Math.max(p.h, 1.6) : p.h, size: p.size?.map((v) => Math.max(v, 0.8)) }));
// size=1 у разных пресетов даёт разный рост: крыса крошечная, волк больше героя; выравниваем
const AF: Record<string, number> = { rat: 2.1, cat: 1.4, dog: 1, wolf: 0.8, horse: 0.85, cow: 0.9, pig: 1.05, sheep: 1 };
export function validateModel(m: any): ModelJ {
  m = m && typeof m === 'object' ? m : {};
  const kind = pick(m.kind, ['parts', 'humanoid', 'quadruped'] as const, 'parts');
  const parts = (list: any, max: number): PartJ[] => (Array.isArray(list) ? list : []).slice(0, max).filter((p: any) => p && SHAPES.includes(p.shape)).map((p: any) => ({
    shape: p.shape, at: v3(p.at, 40), size: Array.isArray(p.size) ? p.size.slice(0, 3).map((x: any) => num(x, 0.4, 48, 4)) : undefined,
    r: p.r != null ? num(p.r, 0.3, 24, 3) : undefined, h: p.h != null ? num(p.h, 0.3, 60, 4) : undefined, r2: p.r2 != null ? num(p.r2, 0, 24, 0) : undefined,
    to: p.to ? v3(p.to, 40) : undefined, axis: p.axis === 'x' ? 'x' : p.axis === 'z' ? 'z' : 'y', color: hex(p.color, '#a08060'), mat: pick(p.mat, MATS, 'matte'), mirror: !!p.mirror, eye: !!p.eye,
  }));
  const out: ModelJ = { kind, scale: num(m.scale, 0.5, 2.5, 1) };
  if (kind === 'parts') out.parts = normalize(parts(m.parts, 28));
  if (kind === 'humanoid') Object.assign(out, {
    height: num(m.height, 14, 34, 24), build: pick(m.build, ['slim', 'normal', 'stocky', 'heavy', 'brute'] as const, 'normal'), headScale: num(m.headScale, 0.8, 1.8, 1),
    skin: pick(m.skin, ['clothed', 'bones', 'armor', 'zombie', 'robot', 'demon'] as const, 'clothed'),
    flesh: hex(m.flesh, '#e8b896'), shirt: hex(m.shirt, '#4a7ab8'), pants: hex(m.pants, '#3a3a52'), shoes: hex(m.shoes, '#3a2a22'), hair: hex(m.hair, '#5a3a22'),
    hairStyle: typeof m.hairStyle === 'string' ? m.hairStyle.slice(0, 12) : undefined, beard: !!m.beard,
    hand_r: ITEMS.includes(m.hand_r) ? m.hand_r : undefined, hand_l: ITEMS.includes(m.hand_l) ? m.hand_l : undefined,
    add: (Array.isArray(m.add) ? m.add : []).slice(0, 4).filter((a: any) => a && ADDONS.includes(a.kind)).map((a: any) => ({ kind: a.kind, color: a.color ? hex(a.color, '#888888') : undefined, style: typeof a.style === 'string' ? a.style.slice(0, 10) : undefined })),
    attach: (Array.isArray(m.attach) ? m.attach : []).slice(0, 3).filter((a: any) => a && BONES.includes(a.bone)).map((a: any) => ({ bone: a.bone, parts: minPart(parts(a.parts, 10)) })),
  });
  if (kind === 'quadruped') Object.assign(out, {
    animal: pick(m.animal, ['dog', 'wolf', 'horse', 'cat', 'rat', 'cow', 'pig', 'sheep'] as const, 'dog'), color: hex(m.color, '#a07040'), belly: hex(m.belly, '#e0c8a0'),
    legLength: num(m.legLength, 0.6, 1.4, 1), size: num(num(m.size, 0.3, 3, 1) * (AF[m.animal] ?? 1), 0.5, ({ horse: 0.95, cow: 1.15, wolf: 1.3 } as Record<string, number>)[m.animal] ?? 1.6, 1),
    attach: (Array.isArray(m.attach) ? m.attach : []).slice(0, 2).filter((a: any) => a && ['head', 'back'].includes(a.bone)).map((a: any) => ({ bone: a.bone, parts: minPart(parts(a.parts, 10)) })),
  });
  return out;
}

/** модель от ИИ ставится на землю и по центру, размер приводится к разумному (8–44 по большей стороне) */
function bbox(p: PartJ): [number, number, number, number, number, number] {
  const [x, y, z] = p.at || [0, 0, 0], s = p.size || [], r = p.r ?? 3, h = p.h ?? 4;
  switch (p.shape) {
    case 'box': return [x - (s[0] ?? 4) / 2, y - (s[1] ?? 4) / 2, z, x + (s[0] ?? 4) / 2, y + (s[1] ?? 4) / 2, z + (s[2] ?? 4)];
    case 'egg': return [x - (s[0] ?? r), y - (s[1] ?? r), z - (s[2] ?? r), x + (s[0] ?? r), y + (s[1] ?? r), z + (s[2] ?? r)];
    case 'cyl': case 'cone': return [x - r, y - r, Math.min(z, z + h), x + r, y + r, Math.max(z, z + h)];
    case 'rod': { const t = p.to || [x, y, z + 6]; return [Math.min(x, t[0]) - r, Math.min(y, t[1]) - r, Math.min(z, t[2]) - r, Math.max(x, t[0]) + r, Math.max(y, t[1]) + r, Math.max(z, t[2]) + r]; }
    case 'roof': return [x - (s[0] ?? 10) / 2, y - (s[1] ?? 8) / 2, z, x + (s[0] ?? 10) / 2, y + (s[1] ?? 8) / 2, z + (s[2] ?? 5)];
    default: return [x - r, y - r, z - r, x + r, y + r, z + r];
  }
}
function normalize(list: PartJ[]): PartJ[] {
  if (!list.length) return list; const B = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const p of list) { const b = bbox(p); for (let i = 0; i < 3; i++) { B[i] = Math.min(B[i], b[i]); B[i + 3] = Math.max(B[i + 3], b[i + 3]); } }
  const cx = (B[0] + B[3]) / 2, cy = (B[1] + B[4]) / 2, z0 = B[2]; const big = Math.max(B[3] - B[0], B[4] - B[1], B[5] - B[2]);
  const k = big > 44 ? 44 / big : big < 8 ? 8 / Math.max(1, big) : 1;
  const P = (v: number[] | undefined) => v ? [(v[0] - cx) * k, (v[1] - cy) * k, (v[2] - z0) * k] : v;
  const lo = Math.max(0.6, big * k * 0.05);
  return list.map((p) => ({ ...p, at: P(p.at), to: P(p.to), size: p.size?.map((v) => Math.max(v * k, p.shape === 'disc' ? 0.5 : lo)), r: p.r != null ? Math.max(p.r * k, p.eye ? 0.7 : lo) : p.r, h: p.h != null ? Math.max(p.h * k, lo) : p.h, r2: p.r2 != null ? p.r2 * k : p.r2 }));
}
const matOf = (S: Style, p: PartJ): Mat => {
  const c = p.color || '#a08060', m = p.mat;
  const base = { ramp: tint(S, c, { n: 5, at: 3 }) } as Mat;
  if (m === 'wood') return { ...base, tex: TEX.planks(3) };
  if (m === 'metal') return { ...base, gloss: 1.2 };
  if (m === 'shiny' || m === 'glass') return { ...base, gloss: 1.7 };
  if (m === 'cloth') return { ...base, tex: TEX.folds?.() ?? undefined } as Mat;
  if (m === 'stone') return { ...base, tex: TEX.stone?.() ?? undefined } as Mat;
  if (m === 'leaves') return { ...base, tex: TEX.leaves?.() ?? undefined } as Mat;
  if (m === 'straw') return { ...base, tex: TEX.grain?.() ?? undefined } as Mat;
  if (m === 'fur') return { ...base, tex: TEX.spots?.() ?? undefined } as Mat;
  if (m === 'glow') return { ...base, emissive: true };
  return base;
};
function volOf(p: PartJ, k: number): Vol {
  const [x, y, z] = (p.at || [0, 0, 0]).map((v) => v * k) as V3; const s = (p.size || []).map((v) => v * k); const r = (p.r ?? 3) * k, h = (p.h ?? 4) * k;
  let v: Vol;
  switch (p.shape) {
    case 'box': v = V.box(x, y, z, s[0] ?? 4, s[1] ?? 4, s[2] ?? 4, Math.min(1.2 * k, (Math.min(s[0] ?? 4, s[1] ?? 4, s[2] ?? 4)) / 3)); break;
    case 'ball': v = V.ball(x, y, z, r); break;
    case 'egg': v = V.ellipsoid(x, y, z, s[0] ?? r, s[1] ?? r, s[2] ?? r); break;
    case 'cyl': v = V.cyl(x, y, z, r, h, Math.min(0.6 * k, r / 3)); break;
    case 'cone': v = V.cone(x, y, z, r, (p.r2 ?? 0) * k, h); break;
    case 'rod': v = V.rod([x, y, z], (p.to || [x, y, z + 6]).map((q) => q * k) as V3, r, p.r2 != null ? p.r2 * k : r); break;
    case 'disc': v = p.axis === 'z' ? V.cyl(x, y, z - (s[0] ?? 1) / 2, r, (s[0] ?? 1), Math.min(0.4 * k, (s[0] ?? 1) / 2)) : V.wheel(x, y, z, r, (s[0] ?? 2), (p.axis as 'x' | 'y') || 'y'); break;
    case 'roof': v = V.roof(x, y, z, s[0] ?? 10, s[1] ?? 8, s[2] ?? 5, (p.axis as 'x' | 'y') === 'y' ? 'y' : 'x'); break;
    default: v = V.ball(x, y, z, r);
  }
  return p.mirror ? O.mirrorX(v) : v;
}
export function partsToPart3(S: Style, list: PartJ[], k = 1): Part3[] {
  return list.map((p, i) => ({ name: (p.eye ? 'eye' : 'p') + i, vol: volOf(p, k), mat: matOf(S, p), ...(p.eye ? { role: 'eye' as const, color: p.color } : {}) }));
}

export interface Made { kind: 'facings' | 'rig'; dirs: Baked; walk?: Baked; idle?: Baked; attack?: Baked; ms: number }
/** запечь модель: предмет — 4 стороны, существо — каркас с ходьбой и атакой на 4 направления */
export function bakeModel(S: Style, m: ModelJ, o: { dirs?: number; attack?: boolean } = {}): Made {
  const dirs = o.dirs ?? 4, t0 = performance.now();
  if (m.kind === 'parts') {
    const spec: Spec3 = { scale: 1.5 * Math.min(1.15, Math.max(0.75, m.scale ?? 1)), edges: true, parts: partsToPart3(S, m.parts?.length ? m.parts : [{ shape: 'box', size: [8, 8, 8], color: '#a08060', mat: 'wood' }]) };
    const b = directions(S, spec, { n: dirs, view: VIEW.three4 });
    return { kind: 'facings', dirs: b, ms: performance.now() - t0 };
  }
  // у зверя детали «прикреплений» даются от точки сокета (верх головы / верх спины), чтобы ИИ не гадал координаты тела
  let sock: Record<string, number[]> = {};
  if (m.kind === 'quadruped' && m.attach?.length) { const bare = rig.quadruped(S, { kind: m.animal as any, legLength: m.legLength, size: m.size } as any) as any; sock = { head: bare.sockets.head.at, back: bare.sockets.back.at }; }
  const shift = (list: PartJ[], o3?: number[]) => (o3 ? list.map((p) => ({ ...p, at: p.at && p.at.map((v, i) => v + o3[i]), to: p.to && p.to.map((v, i) => v + o3[i]) })) : list);
  const attach = (m.attach || []).map((a) => ({ bone: a.bone, parts: partsToPart3(S, shift(a.parts, sock[a.bone])) }));
  const c = m.kind === 'humanoid'
    ? rig.humanoid(S, { height: m.height, build: m.build as any, headScale: m.headScale, skin: m.skin as any, flesh: m.flesh, shirt: m.shirt, pants: m.pants, shoes: m.shoes, hair: m.hair,
      hairStyle: m.hairStyle as any, beard: m.beard as any, items: { hand_r: m.hand_r as any, hand_l: m.hand_l as any }, add: m.add as any, attach: attach.length ? attach : undefined } as any)
    : rig.quadruped(S, { kind: m.animal as any, color: m.color, belly: m.belly, legLength: m.legLength, size: m.size, attach: attach.length ? attach : undefined } as any);
  const quad = m.kind === 'quadruped', armed = !!(m.hand_r || m.hand_l);
  const acts = ['idle', 'walk', ...(o.attack ? [quad ? 'bite' : 'slash'] : [])]; void armed;
  const set = bakeRig(S, c, { dirs: dirs as 4 | 8 | 16, actions: acts });
  return { kind: 'rig', dirs: set.dirs, idle: set.idle, walk: set.walk, attack: set.bite || set.slash || set.hit, ms: performance.now() - t0 };
}
