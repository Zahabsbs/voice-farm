// Создание с ИИ: нейросеть по ключу игрока присылает JSON (модель для Кузницы + поведение), движок проверяет и запекает.
// Ключ живёт только в localStorage этого браузера и уходит напрямую провайдеру. Без ключа — встроенные рецепты.
import { validateModel, type ModelJ, SHAPES, MATS, ITEMS, ADDONS } from './recipe25';
import { RECIPES } from './recipes';

export const PROVIDERS: Record<string, { name: string; kind: 'openai' | 'gemini'; url: string; models: string[]; keyUrl: string }> = {
  groq: { name: 'Groq (бесплатно)', kind: 'openai', url: 'https://api.groq.com/openai/v1/chat/completions', models: ['openai/gpt-oss-120b', 'llama-3.3-70b-versatile'], keyUrl: 'https://console.groq.com/keys' },
  gemini: { name: 'Google Gemini', kind: 'gemini', url: 'https://generativelanguage.googleapis.com/v1beta/models/', models: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'], keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { name: 'OpenRouter', kind: 'openai', url: 'https://openrouter.ai/api/v1/chat/completions', models: ['openai/gpt-oss-120b:free', 'deepseek/deepseek-chat-v3-0324:free'], keyUrl: 'https://openrouter.ai/keys' },
  custom: { name: 'Свой (OpenAI-совместимый)', kind: 'openai', url: '', models: [], keyUrl: '' },
};
const LS = { get: (k: string, d = '') => localStorage.getItem('vf2_' + k) ?? d, set: (k: string, v: string) => localStorage.setItem('vf2_' + k, v), del: (k: string) => localStorage.removeItem('vf2_' + k) };
// ключи прежней версии (vg_ai_key_*) подхватываются, чтобы не вводить заново
export const aiConfig: any = {
  get provider() { return LS.get('prov', localStorage.getItem('vg_ai_provider') || 'groq'); }, set provider(v: string) { LS.set('prov', v); },
  key(p: string = aiConfig.provider): string { return LS.get('key_' + p, localStorage.getItem('vg_ai_key_' + p) || ''); }, setKey(p: string, v: string) { v ? LS.set('key_' + p, v.trim()) : LS.del('key_' + p); },
  model(p: string = aiConfig.provider): string { return LS.get('model_' + p, PROVIDERS[p]?.models[0] || ''); }, setModel(p: string, v: string) { LS.set('model_' + p, v.trim()); },
  url() { return LS.get('url', localStorage.getItem('vg_ai_custom_url') || ''); }, setUrl(v: string) { LS.set('url', v.trim()); },
  get ready(): boolean { return !!aiConfig.key(); },
};

export type Kind = 'creature' | 'object' | 'weapon' | 'ability' | 'trap';
export const EFFECTS: Record<string, string> = { rain: 'дождь: поливает все грядки', grow: 'рост: грядки рядом подрастают на день', harvest: 'сбор: собирает спелое рядом', heal: 'лечение', speed: 'быстрые ноги', light: 'свет вокруг',
  coins: 'немного монет', explode: 'взрыв вокруг', shield: 'барьер, поглощает урон', reflect: 'зеркальная аура: отражает снаряды', smite: 'молния по врагам рядом', feed_all: 'кормит всех зверей', quake: 'землетрясение: ломает камни рядом' };
export const HIT_FX: Record<string, string> = { burn: 'поджог', freeze: 'заморозка', push: 'отбрасывание', explode: 'взрыв при попадании', chain: 'цепная молния', pierce: 'насквозь', heal_self: 'вампиризм' };
export interface Weapon { attack: 'swing' | 'shoot' | 'throw' | 'orbit'; damage: number; cooldown: number; range: number; color: string; fx: string[]; block: number }
export interface Ability { effect: string; power: number; cooldown: number; duration: number }
export interface Creation { name: string; description: string; kind: Kind; model: ModelJ; move: 'still' | 'wander' | 'follow' | 'fly'; speed: number; glow: string | null; hostile: boolean; via: 'ai' | 'recipe';
  weapon?: Weapon; ability?: Ability; attack?: { damage: number; cooldown: number; range: number; color: string }; trap?: { effect: 'explode' | 'freeze' | 'spikes'; damage: number } }

export const SYSTEM = `Ты — генератор вещей для уютной пиксельной игры-фермы с открытым миром (вид сверху ¾). Игрок просит что-то создать — ответь ТОЛЬКО одним JSON.
Схема: { "name": "по-русски, до 22 символов", "description": "одна фраза по-русски", "kind": "creature"|"object"|"weapon"|"ability"|"trap",
 "move": "still"|"wander"|"follow"|"fly", "speed": 0.5..3, "glow": "#rrggbb" или null, "hostile": false, "model": МОДЕЛЬ,
 "weapon": { "attack": "swing"|"shoot"|"throw"|"orbit", "damage": 4..60, "cooldown": 0.2..3, "range": 1..8, "color": "#rrggbb", "fx": [${Object.keys(HIT_FX).join('|')}], "block": 0..0.5 } — только для weapon (меч — swing, пистолет/посох — shoot, бумеранг/щит капитана — throw, кружащие кристаллы/птицы/духи вокруг героя — orbit, посох, «призывающий» птиц или духов, — orbit или shoot с цветом этих существ),
 "ability": { "effect": ${Object.entries(EFFECTS).map(([k, v]) => `${k} (${v})`).join(' | ')}, "power": 1..5, "cooldown": 3..60, "duration": 2..15 } — только для ability (модель = значок/предмет способности),
 "attack": { "damage": 2..20, "cooldown": 0.8..6, "range": 2..8, "color": "#rrggbb" } — только для creature-помощника, который сам стреляет по врагам (фамильяр),
 "trap": { "effect": "explode"|"freeze"|"spikes", "damage": 5..60 } — только для trap (ставится на землю, срабатывает от врага; модель плоская и широкая 10–16 в поперечнике: основание disc axis z + челюсти/шипы/заряд, высота не больше 5) }
МОДЕЛЬ — это маленькая 3D-скульптура, движок запечёт её в пиксель-спрайт со светом и обводкой. Три варианта:
1) Предмет из деталей: { "kind": "parts", "parts": [ДЕТАЛЬ, ...до 24] } (размер движок подгонит сам, scale не нужен)
   ДЕТАЛЬ: { "shape": ${SHAPES.map((s) => `"${s}"`).join('|')}, "at": [x,y,z], "color": "#rrggbb", "mat": ${MATS.map((s) => `"${s}"`).join('|')}, "mirror": bool, "eye": bool, ... }
   Единицы: человек ростом 24, z — вверх от земли (z=0 земля), x — вправо, y — от зрителя (y<0 — перед объекта, туда смотрят глаза).
   box: at=[центр x, центр y, низ z], size=[ширина, глубина, высота]; ball: at=центр, r; egg (эллипсоид): at=центр, size=[rx,ry,rz];
   cyl: at=[x,y,низ], r, h; cone: at=[x,y,низ], r (низ), r2 (верх), h; rod (палка между точками): at=[a], to=[b], r, r2;
   disc: at=центр, r, size=[толщина], axis "z" — плоский горизонтальный (поля шляпы, тарелка, пицца), "x"|"y" — стоячий (колесо, мишень, подсолнух); roof (двускатная крыша): at=[x,y,низ], size=[длина, ширина, высота], axis.
   mirror: true — копия детали зеркально по x (руки, уши, ноги). eye: true — глаз (маленький ball, тёмный, на передней стороне y<0). У существ ДВА глаза: x=-a и x=+a, оба на передней стороне (y<0), голова смотрит на зрителя (вперёд = −y).
   Детали должны соприкасаться без щелей (низ следующей детали = верх предыдущей), объект стоит на земле.
   Оружие: рукоять 3–4, гарда поперёк, клинок длинный и узкий (высота 12–16) — меч должен быть длиннее рукояти в 3 раза; магия/огонь — mat "glow" на клинке.
   Постройки: стены (box) + крыша (roof/cone) + дверь и окна — тёмные box, ВЫСТУПАЮТ из передней стены (их y = −(полуглубина стены) − 0.3), иначе их не видно; грибной домик = толстая ножка-стена с дверью и окнами + большая шляпка с пятнами.
   Корабль/машина: корпус вдоль x (box/egg), мачта (cyl), парус стоячий (box тонкий по y), флаг; колёса — disc axis x. Используй 6–20 деталей, продумай силуэт и цвета: пугало = жердь + перекладина + рубаха + голова-мешок + шляпа (disc axis z + cone);
   бургер = булки (cyl/egg) + котлета + сыр + салат + кунжут; кит = большое тело egg + брюхо светлее + хвост + плавники + глаз + фонтан.
2) Человечек на готовом скелете с анимацией: { "kind": "humanoid", "height": 14..34, "build": "slim|normal|stocky|heavy|brute", "headScale": 0.8..1.8,
   "skin": "clothed|bones|armor|zombie|robot|demon", "flesh","shirt","pants","shoes","hair": "#rrggbb", "hairStyle": "short|long|bun|bald", "beard": bool,
   "hand_r","hand_l": ${ITEMS.map((s) => `"${s}"`).join('|')} или нет, "add": [{ "kind": ${ADDONS.map((s) => `"${s}"`).join('|')}, "color": "#rrggbb" }],
   "attach": [{ "bone": "head|spine|hand_r|hand_l", "parts": [ДЕТАЛИ в тех же единицах, относительно всей фигуры] }] }
3) Четвероногое животное с анимацией: { "kind": "quadruped", "animal": "dog|wolf|horse|cat|rat|cow|pig|sheep", "color", "belly": "#rrggbb", "size": 0.6..1.3, "legLength": 0.7..1.3,
   "attach": [{ "bone": "head"|"back", "parts": [ДЕТАЛИ] }] } — то, чего у обычного зверя нет: рог, шлем, корона, доспех, седло, крылья. Координаты деталей attach — от точки крепления (деталь должна касаться тела, z около 0 или чуть ниже, иначе её отбросит): head — макушка (морда смотрит в −y), back — верх спины (длина тела вдоль y).
   Единорог = horse + attach head: cone at [0,-1.5,0] r 0.8 r2 0 h 5 золотой/перламутровый + грива. Кот-рыцарь = cat + attach head: шлем (egg + перо) и back: доспех-попона (box) металлом.
   Ёж = rat (size 1) + attach back: 6–8 шипов cone r 0.9 h 3, тёмные. Лиса = dog (не wolf) рыжая + пушистый хвост.
   Птица (утка, курица, ворона, сова) = "kind": "creature" (живая, ходит: move wander/follow/fly) с моделью parts, крупно: тело egg size [5,7,4.5] at [0,1,4], голова ball r 3 at [0,-5,9] (голова не меньше половины ширины тела!), клюв cone/box длиной 2–3 вперёд (−y), лапки cyl, глаза eye r 0.8, крылья egg по бокам тела. Мелочь меньше 1 единицы не видна.
   Дракон/грифон = wolf (или horse) + attach back: два крыла — тонкие широкие box, mirror: true, at [±5,0,-0.6], size [9,6,0.8] (плоские, раскинуты в стороны), цвет заметно светлее или ярче тела + гребень; head: рожки (cone).
Пример предмета (меч): {"name":"Меч","kind":"weapon","model":{"kind":"parts","parts":[{"shape":"cyl","at":[0,0,0],"r":0.9,"h":4.6,"color":"#6a4426","mat":"wood"},{"shape":"box","at":[0,0,4.4],"size":[6,1.4,1.2],"color":"#d8b040","mat":"metal"},{"shape":"box","at":[0,0,5.6],"size":[1.8,0.8,13],"color":"#d8dee8","mat":"shiny"}]},"weapon":{"attack":"swing","damage":16,"cooldown":0.5,"range":2.5,"color":"#e8eef6","fx":[]}}
Пример объекта (пугало): {"name":"Пугало","kind":"object","model":{"kind":"parts","parts":[{"shape":"rod","at":[0,0,0],"to":[0,0,30],"r":0.9,"color":"#7a5230","mat":"wood"},{"shape":"rod","at":[-11,0,19],"to":[11,0,19],"r":0.8,"color":"#7a5230","mat":"wood"},{"shape":"egg","at":[0,0,16],"size":[5,3.6,7],"color":"#5a7ab0","mat":"cloth"},{"shape":"ball","at":[0,0,26],"r":4,"color":"#e2c27a","mat":"straw"},{"shape":"disc","at":[0,0,29.6],"r":6.5,"size":[0.8],"axis":"z","color":"#8a5a2a","mat":"straw"},{"shape":"cone","at":[0,0,29.6],"r":3.6,"r2":2.4,"h":4,"color":"#8a5a2a","mat":"straw"},{"shape":"ball","at":[-1.5,-3.6,26.8],"r":0.7,"color":"#1a1420","eye":true},{"shape":"ball","at":[1.5,-3.6,26.8],"r":0.7,"color":"#1a1420","eye":true}]}}
Перед ответом мысленно разложи вещь на узнаваемые части (силуэт, 2–3 главных цвета, характерная деталь) и только потом пиши детали. Предмет должен узнаваться с первого взгляда в 40 пикселях.
Живое существо с ногами — humanoid или quadruped (не собирай его из деталей); дракон, грифон, единорог, кот-рыцарь — тоже quadruped с attach. Предметы, еда, постройки, растения, машины, летающие штуки — parts.
kind: creature — живое (ходит), object — стоит на месте, weapon — оружие (сразу в руках, модель = само оружие, рукоять внизу), ability — способность (заклинание), trap — ловушка. hostile всегда false.`;

function extractJson(t: string) { const a = t.indexOf('{'), b = t.lastIndexOf('}'); if (a < 0 || b < a) throw new Error('Модель ответила не JSON'); return JSON.parse(t.slice(a, b + 1)); }
export async function callModel(user: string, system = SYSTEM): Promise<any> {
  const p = aiConfig.provider, P = PROVIDERS[p], key = aiConfig.key(p), model = aiConfig.model(p);
  if (!key) throw new Error('Нет ключа ИИ');
  const ctrl = new AbortController(); const to = setTimeout(() => ctrl.abort(), 75000);
  try {
    if (P.kind === 'gemini') {
      const r = await fetch(`${P.url}${encodeURIComponent(model)}:generateContent`, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.7 } }) });
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error?.message || 'Gemini: ошибка ' + r.status);
      return extractJson(j.candidates?.[0]?.content?.parts?.map((x: any) => x.text).join('') || '');
    }
    const url = p === 'custom' ? aiConfig.url() : P.url; if (!url) throw new Error('Укажи адрес API');
    const body: any = { model, temperature: 0.7, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], response_format: { type: 'json_object' } };
    const send = () => fetch(url, { method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(body) });
    let r = await send(); if (r.status === 400) { delete body.response_format; r = await send(); }
    let j = await r.json().catch(() => ({}));
    // бесплатный Groq режет токены в минуту: если просят подождать до ~30 с — ждём и повторяем сами
    if (r.status === 429) { const m = /in ([\d.]+)s/.exec(j.error?.message || ''); const w = Number(r.headers.get('retry-after')) || (m ? Number(m[1]) : 0);
      if (w > 0 && w <= 32) { await new Promise((z) => setTimeout(z, w * 1000 + 300)); r = await send(); j = await r.json().catch(() => ({})); } }
    if (r.status === 401) throw new Error('Ключ не подошёл (401)'); if (r.status === 429) throw new Error('Лимит запросов, подожди минуту'); if (!r.ok) throw new Error(j.error?.message || 'Ошибка API ' + r.status);
    return extractJson(j.choices?.[0]?.message?.content || '');
  } catch (e: any) {
    if (e.name === 'AbortError') throw new Error('Модель не ответила вовремя, попробуй ещё раз'); if (e instanceof TypeError) throw new Error('Нет связи с провайдером'); throw e;
  } finally { clearTimeout(to); }
}

const num = (v: any, a: number, b: number, d: number) => { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const hex = (v: any) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim() : null);
const pick = <T,>(v: any, list: readonly T[], d: T): T => (list.includes(v) ? v : d);
export function validateCreation(r: any, via: 'ai' | 'recipe'): Creation {
  r = r && typeof r === 'object' ? r : {};
  const model = validateModel(r.model);
  let kind: Kind = pick(r.kind, ['creature', 'object', 'weapon', 'ability', 'trap'] as const, model.kind === 'parts' ? 'object' : 'creature');
  if (r.kind === 'tool') kind = 'weapon';
  if (model.kind !== 'parts' && kind !== 'creature') kind = 'creature';
  let move = pick(r.move, ['still', 'wander', 'follow', 'fly'] as const, kind === 'creature' ? 'wander' : 'still');
  if (kind !== 'creature' && kind !== 'object') move = 'still'; if (kind === 'object' && move !== 'fly') move = 'still';
  const c: Creation = { name: String(r.name || 'Новая вещь').slice(0, 26), description: String(r.description || '').slice(0, 120), kind, model, move, speed: num(r.speed, 0.5, 3, 1), glow: hex(r.glow), hostile: false, via };
  const fxl = (v: any) => (Array.isArray(v) ? [...new Set(v.filter((e: any) => HIT_FX[e]))].slice(0, 3) as string[] : []);
  if (kind === 'weapon') { const w = r.weapon || {}; const W: Weapon = { attack: pick(w.attack, ['swing', 'shoot', 'throw', 'orbit'] as const, 'swing'), damage: num(w.damage, 4, 60, 14), cooldown: num(w.cooldown, 0.2, 3, 0.6), range: num(w.range, 1, 8, 3), color: hex(w.color) || c.glow || '#fff0a0', fx: fxl(w.fx), block: num(w.block, 0, 0.5, 0) };
    // баланс как в 1.3: урон в секунду ≤ 110 (взрыв ×2, цепь ×1.6), щит в руке режет урон оружия
    const mult = (W.fx.includes('explode') ? 2 : 1) * (W.fx.includes('chain') ? 1.6 : 1) * (W.attack === 'orbit' ? 3 : 1); const cap = 110 * (1 - W.block * 1.2);
    if (W.damage * mult / W.cooldown > cap) W.cooldown = Math.min(3, W.damage * mult / cap); if (W.attack === 'orbit') W.cooldown = Math.max(6, W.cooldown); c.weapon = W; }
  if (kind === 'ability') { const a = r.ability || {}; const A: Ability = { effect: pick(a.effect, Object.keys(EFFECTS), 'heal'), power: num(a.power, 1, 5, 2), cooldown: num(a.cooldown, 3, 60, 12), duration: num(a.duration, 2, 15, 6) };
    const minCd: Record<string, number> = { rain: 20, grow: 40, harvest: 15, smite: 6, explode: 10, heal: 25, quake: 15, shield: 22, reflect: 28, coins: 30, feed_all: 30 }; A.cooldown = Math.max(A.cooldown, minCd[A.effect] ?? 5); c.ability = A; }
  if (kind === 'creature' && r.attack) { const t = r.attack; const at = { damage: num(t.damage, 2, 20, 6), cooldown: num(t.cooldown, 0.8, 6, 1.6), range: num(t.range, 2, 8, 5), color: hex(t.color) || c.glow || '#ffa040' }; if (at.damage / at.cooldown > 12) at.cooldown = at.damage / 12; c.attack = at; }
  if (kind === 'trap') { const t = r.trap || {}; c.trap = { effect: pick(t.effect, ['explode', 'freeze', 'spikes'] as const, 'spikes'), damage: num(t.damage, 5, 60, 20) }; }
  return c;
}
export function recipeFor(text: string): Creation | null {
  const words = text.toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/);
  for (const [stems, rec] of RECIPES) if (stems.some((s) => words.some((w) => w.startsWith(s.replace(/ё/g, 'е'))))) return validateCreation(rec, 'recipe');
  return null;
}
export async function create(text: string): Promise<Creation> {
  if (!aiConfig.ready) { const r = recipeFor(text); if (r) return r; throw new Error('Для этого нужен ключ ИИ. Без ключа: ' + RECIPES.slice(0, 8).map((x) => x[0][0]).join(', ') + '…'); }
  try { return validateCreation(await callModel('Создай: ' + text), 'ai'); }
  catch (e) { const r = recipeFor(text); if (r) return r; throw e; }
}
