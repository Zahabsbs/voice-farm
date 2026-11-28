// ИИ-враги каменоломни. Нейросеть (или встроенный генератор) придумывает вид: тело для Кузницы + цифры + способности.
// Движок считает «угрозу» и урезает вид под бюджет сложности, награда растёт вместе с угрозой.
import { callModel, aiConfig } from './ai';
import { validateModel, type ModelJ } from './recipe25';

export const FOE_AB: Record<string, { cost: number; t: string }> = {
  shoot: { cost: 5, t: 'стреляет издалека' }, dash: { cost: 3, t: 'делает рывки' }, regen: { cost: 3, t: 'лечится' }, armor: { cost: 4, t: 'в броне' },
  explode: { cost: 3, t: 'взрывается после смерти' }, split: { cost: 4, t: 'делится надвое' }, summon: { cost: 5, t: 'зовёт слизней' }, burn: { cost: 2, t: 'поджигает' }, chill: { cost: 2, t: 'замедляет' }, drain: { cost: 2, t: 'пьёт здоровье' },
};
export const DIFF: Record<string, { b: number; n: string }> = { easy: { b: 10, n: 'Лёгкие' }, normal: { b: 16, n: 'Обычные' }, hard: { b: 24, n: 'Сложные' }, nightmare: { b: 34, n: 'Кошмар' } };
const LS = { get: (k: string, d: string) => localStorage.getItem('vf2_' + k) ?? d, set: (k: string, v: string) => localStorage.setItem('vf2_' + k, v) };
export const foeCfg = {
  get on() { return LS.get('foes', '1') === '1'; }, set on(v: boolean) { LS.set('foes', v ? '1' : '0'); },
  get diff() { return LS.get('diff', 'normal'); }, set diff(v: string) { LS.set('diff', v); },
  get daily() { return +LS.get('foes_daily', '1'); }, set daily(v: number) { LS.set('foes_daily', String(v)); },
};
export const budget = (day: number) => (DIFF[foeCfg.diff] || DIFF.normal).b + Math.min(8, Math.floor((day - 1) / 3));
export interface Foe { id: string; name: string; description: string; model: ModelJ; hp: number; dmg: number; speed: number; ab: string[]; shot: { color: string; dmg: number; cd: number; range: number }; armor: number; threat: number; coins: number; kills: number; off: boolean; ai: boolean }

const num = (v: any, a: number, b: number, d: number) => { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const hex = (v: any, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : d);
export function threat(f: Foe) { let t = f.hp / 10 + f.dmg * 0.6 + f.speed / 20; for (const a of f.ab) t += FOE_AB[a].cost; if (f.ab.includes('shoot')) t += f.shot.dmg / f.shot.cd * 0.8; if (f.ab.includes('armor')) t += f.armor * 6; return t; }
export function validateFoe(r: any, bud: number, ai = false): Foe {
  r = r && typeof r === 'object' ? r : {};
  let model = validateModel(r.model); if (model.kind === 'parts' && !(model.parts || []).length) model = validateModel({ kind: 'humanoid', skin: 'zombie' });
  const f: Foe = { id: 'f' + Date.now().toString(36) + Math.floor(Math.random() * 99), name: String(r.name || 'Тварь').slice(0, 28), description: String(r.description || '').slice(0, 100), model,
    hp: Math.round(num(r.hp, 12, 320, 40)), dmg: Math.round(num(r.dmg, 3, 26, 6)), speed: Math.round(num(r.speed, 14, 70, 30)),
    ab: [...new Set((Array.isArray(r.abilities) ? r.abilities : []).filter((a: any) => FOE_AB[a]))].slice(0, 3) as string[],
    shot: { color: hex(r.shot?.color, '#ff6a8a'), dmg: Math.round(num(r.shot?.dmg, 2, 18, 6)), cd: num(r.shot?.cd, 1.4, 5, 2.4), range: num(r.shot?.range, 50, 140, 100) },
    armor: num(r.armor, 0.15, 0.5, 0.3), threat: 0, coins: 0, kills: 0, off: false, ai };
  if (f.ab.includes('split') && f.ab.includes('summon')) f.ab = f.ab.filter((a) => a !== 'summon');
  const hpMin = 16 + Math.round(bud * 0.9);
  for (let i = 0; i < 70 && threat(f) > bud; i++) {
    if (i > 30 && f.ab.length > 1) { f.ab.pop(); continue; }
    if (f.ab.includes('shoot') && f.shot.dmg / f.shot.cd > 1.5) { f.shot.dmg = Math.max(2, f.shot.dmg - 1); f.shot.cd = Math.min(5, f.shot.cd * 1.05); }
    if (f.hp > hpMin) { f.hp = Math.max(hpMin, Math.round(f.hp * 0.9)); continue; }
    if (f.dmg > 3) { f.dmg--; continue; }
    f.armor = Math.max(0.15, f.armor * 0.95); if (f.speed > 20) f.speed = Math.round(f.speed * 0.96);
  }
  for (let i = 0; i < 30 && threat(f) < bud * 0.7; i++) f.hp = Math.round(f.hp * 1.08);
  f.threat = Math.round(threat(f)); f.coins = Math.max(3, Math.round(f.threat * 0.6));
  if (!f.description) f.description = f.ab.length ? f.ab.map((a) => FOE_AB[a].t).join(', ') : 'просто бьёт';
  return f;
}

// ---------- встроенный генератор: тела на каркасе Кузницы + цвета + способности
const BODIES: { n: string; g: 'm' | 'f'; m: any }[] = [
  { n: 'Скелет', g: 'm', m: { kind: 'humanoid', skin: 'bones', hand_r: 'sword' } }, { n: 'Зомби', g: 'm', m: { kind: 'humanoid', skin: 'zombie' } },
  { n: 'Гоблин', g: 'm', m: { kind: 'humanoid', height: 17, headScale: 1.3, build: 'slim', flesh: '#7ab04a', shirt: '#6a4a2a', pants: '#4a3a2a', hairStyle: 'bald', hand_r: 'dagger', add: [{ kind: 'ears', style: 'pointy', color: '#7ab04a' }] } },
  { n: 'Бес', g: 'm', m: { kind: 'humanoid', skin: 'demon', height: 20, hand_r: 'trident', add: [{ kind: 'horns' }, { kind: 'tail' }] } },
  { n: 'Призрак', g: 'm', m: { kind: 'humanoid', skin: 'zombie', shirt: '#5a6a7a', hand_r: 'pickaxe', add: [{ kind: 'helmet' }] } },
  { n: 'Робот', g: 'm', m: { kind: 'humanoid', skin: 'robot', build: 'stocky' } }, { n: 'Рыцарь-тень', g: 'm', m: { kind: 'humanoid', skin: 'armor', hand_r: 'axe', add: [{ kind: 'helmet', style: 'horned' }] } },
  { n: 'Волк', g: 'm', m: { kind: 'quadruped', animal: 'wolf' } }, { n: 'Крыса', g: 'f', m: { kind: 'quadruped', animal: 'rat', size: 2.4 } }, { n: 'Рысь', g: 'f', m: { kind: 'quadruped', animal: 'cat', size: 1.7 } },
];
const ADJ: Record<string, [string, string]> = { shoot: ['Чародейский', 'Чародейская'], dash: ['Бешеный', 'Бешеная'], regen: ['Живучий', 'Живучая'], armor: ['Бронированный', 'Бронированная'], explode: ['Взрывной', 'Взрывная'],
  split: ['Делящийся', 'Делящаяся'], summon: ['Королевский', 'Королевская'], burn: ['Огненный', 'Огненная'], chill: ['Ледяной', 'Ледяная'], drain: ['Вампирский', 'Вампирская'] };
const TINT: Record<string, string> = { burn: '#e05a2a', chill: '#7ac8f0', drain: '#9a2040', armor: '#8a92a0', explode: '#e0a040', shoot: '#8a5ae0', regen: '#5ab04a' };
export function offlineFoe(bud: number, hint = ''): Foe {
  const h = hint.toLowerCase(); const B = BODIES.find((b) => h.includes(b.n.toLowerCase().slice(0, 4))) || BODIES[Math.floor(Math.random() * BODIES.length)];
  const pool = Object.keys(FOE_AB), ab: string[] = []; const n = bud < 14 ? 1 : bud < 22 ? 2 : 3;
  for (const [k, words] of Object.entries({ burn: ['огн', 'пламен'], chill: ['лед', 'мороз'], drain: ['вампир'], armor: ['брон', 'камен'], shoot: ['маг', 'стрел', 'чарод'], explode: ['взрыв'], split: ['дел'], regen: ['живуч'] })) if (words.some((w) => h.includes(w))) ab.push(k);
  while (ab.length < n) { const a = pool[Math.floor(Math.random() * pool.length)]; if (!ab.includes(a)) ab.push(a); }
  const main = ab[0]; const m = JSON.parse(JSON.stringify(B.m)); const col = TINT[main];
  if (col) { if (m.kind === 'quadruped') m.color = col; else { m.shirt = col; if (m.skin === 'clothed' || !m.skin) m.pants = '#2a2430'; } }
  return validateFoe({ name: `${ADJ[main][B.g === 'f' ? 1 : 0]} ${B.n.toLowerCase()}`, model: m, hp: 30 + bud * 3, dmg: 4 + bud / 3, speed: m.kind === 'quadruped' ? 44 : 30, abilities: ab, shot: { color: col || '#ff6a8a', dmg: 4 + bud / 5, cd: 2.4, range: 110 }, armor: 0.3 }, bud);
}
const FOE_SYSTEM = `Ты придумываешь монстра для пиксельной игры (каменоломня под фермой, вид сверху ¾). Ответь ТОЛЬКО JSON:
{ "name": "по-русски, до 22 символов", "description": "одна фраза", "model": МОДЕЛЬ, "hp": 12..320, "dmg": 3..26, "speed": 14..70,
 "abilities": до 3 из [${Object.entries(FOE_AB).map(([k, v]) => `${k} (${v.t})`).join(', ')}], "shot": { "color": "#rrggbb", "dmg": 2..18, "cd": 1.4..5, "range": 50..140 } (если shoot), "armor": 0.15..0.5 (если armor) }
МОДЕЛЬ — тело для движка. Гуманоид: { "kind": "humanoid", "height": 14..34, "build": "slim|normal|stocky|heavy|brute", "headScale": 0.8..1.8, "skin": "clothed|bones|armor|zombie|robot|demon",
 "flesh","shirt","pants","hair": "#rrggbb", "hairStyle": "short|long|bald", "hand_r": "sword|dagger|axe|spear|trident|staff|pickaxe|hammer|bow", "add": [{ "kind": "horns|wings|tail|spikes|crown|helmet|cape|ears|hood|wizard_hat|robe", "color": "#rrggbb" }] }
 Зверь: { "kind": "quadruped", "animal": "wolf|dog|cat|rat|horse|pig", "color", "belly": "#rrggbb", "size": 0.6..2.5 }.
Цвета и способности должны сочетаться по смыслу (огненный — burn и красное, ледяной — chill и голубое). Движок сам подгонит силу под сложность.`;
export async function makeFoe(day: number, hint = '', known: string[] = []): Promise<Foe> {
  const bud = budget(day);
  if (aiConfig.ready) { try { return validateFoe(await callModel((hint ? `Игрок просит врага: ${hint}. ` : 'Придумай нового врага. ') + (known.length ? `Уже есть: ${known.slice(-8).join(', ')}.` : ''), FOE_SYSTEM), bud, true); } catch { /* встроенный генератор */ } }
  return offlineFoe(bud, hint);
}
