// Пиксель-кузница 2: опиши вещь — ИИ соберёт 3D-модель, Кузница 2.5D запечёт спрайт со всех сторон (существа — с анимацией).
// Можно скачать атлас PNG или отправить вещь в игру.
import { atlas, type Baked } from '@shared/forge/vol';
import { toCanvas } from '@shared/forge/core';
import { rig } from '@shared/forge/rig25';
import { bakeModel } from '../ai/recipe25';
import { create, aiConfig, type Creation } from '../ai/ai';
import { win } from './style';
const EX = ['пугало', 'бургер', 'кит', 'световой меч', 'щит капитана Америки', 'дракончик', 'маяк', 'ракета', 'рыцарь', 'волшебник', 'лиса', 'снеговик'];
export function openForge(o: { toGame?: (c: Creation) => void; onSettings?: () => void; onClose?: () => void } = {}) {
  const w = win('vf-forge', '🔨 Пиксель-кузница', `<p class="note ai"></p><div class="row"><input class="in" placeholder="Опиши вещь: огненный меч, грибной домик, кот-рыцарь…" maxlength="120"><button class="go mk">Сковать</button></div>
    <div class="chips ex"></div><div class="row" style="justify-content:center;background:#24301f;border-radius:6px;min-height:220px"><canvas class="pv" width="560" height="240" style="image-rendering:pixelated;max-width:100%"></canvas></div>
    <div class="st"></div><div class="row"><button class="btn alt dl" disabled>Скачать PNG</button><button class="btn alt again" disabled>Ещё вариант</button>${o.toGame ? '<button class="go tg" disabled>В игру</button>' : ''}<button class="btn alt set">⚙ Ключ ИИ</button></div>`, () => { cancelAnimationFrame(raf); o.onClose?.(); });
  w.$('.ai').textContent = aiConfig.ready ? 'ИИ подключён: опиши что угодно, модель соберётся из деталей или на скелете с анимацией.' : 'Без ключа куются встроенные рецепты (кнопки ниже). Для чего угодно добавь ключ ИИ.';
  for (const t of EX) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { w.$('.in').value = t; run(); }; w.$('.ex').appendChild(b); }
  const cv = w.$<HTMLCanvasElement>('.pv'), g = cv.getContext('2d')!; g.imageSmoothingEnabled = false;
  let raf = 0, cur: Creation | null = null, sheet: HTMLCanvasElement | null = null, frames: { c: HTMLCanvasElement; ox: number; oy: number }[][] = [];
  const st = (t: string, err = false) => { const e = w.$('.st'); e.textContent = t; e.className = 'st' + (err ? ' err' : ''); };
  const split = (b: Baked) => { const at = atlas(b, 8), img = toCanvas(at.image), per = b.per || 1, n = at.meta.count / per; const out: { c: HTMLCanvasElement; ox: number; oy: number }[][] = [];
    for (let d = 0; d < n; d++) { const row: { c: HTMLCanvasElement; ox: number; oy: number }[] = []; for (let f = 0; f < per; f++) { const i = d * per + f, c = document.createElement('canvas'); c.width = at.meta.frameWidth; c.height = at.meta.frameHeight; c.getContext('2d')!.drawImage(img, (i % at.meta.cols) * c.width, Math.floor(i / at.meta.cols) * c.height, c.width, c.height, 0, 0, c.width, c.height); row.push({ c, ox: at.meta.originX, oy: at.meta.originY }); } out.push(row); }
    return { out, img }; };
  const draw = (t: number) => { g.fillStyle = '#24301f'; g.fillRect(0, 0, cv.width, cv.height);
    frames.forEach((row, d) => { const f = row[Math.floor(t / 110) % row.length]; const k = Math.max(1, Math.min(4, 200 / f.c.height, 130 / f.c.width)); const x = 70 + d * 140, y = 225; g.drawImage(f.c, Math.round(x - f.c.width * f.ox * k), Math.round(y - f.c.height * f.oy * k), f.c.width * k, f.c.height * k); });
    raf = requestAnimationFrame(draw); };
  const btn = (q: string) => w.$<HTMLButtonElement>(q);
  async function run() {
    const text = w.$('.in').value.trim(); if (!text) return; btn('.mk').disabled = true; st('Придумываю…');
    try { cur = await create(text); st(`Кую «${cur.name}»…`); await new Promise((r) => setTimeout(r, 30));
      const made = bakeModel(rig.style(), cur.model, { dirs: 4 }); const { out, img } = split(made.walk || made.dirs); frames = out; sheet = img;
      st(`${cur.name}: ${cur.description}${cur.via === 'recipe' ? ' (встроенный рецепт)' : ''} · запечено за ${Math.round(made.ms)} мс`);
      cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); btn('.dl').disabled = false; btn('.again').disabled = false; if (o.toGame) btn('.tg').disabled = false;
    } catch (e: any) { st(e.message || String(e), true); } finally { btn('.mk').disabled = false; }
  }
  btn('.mk').onclick = run; w.$('.in').addEventListener('keydown', (e) => { if (e.code === 'Enter') { e.preventDefault(); run(); } });
  btn('.again').onclick = run;
  btn('.dl').onclick = () => { if (!sheet || !cur) return; const a = document.createElement('a'); a.href = sheet.toDataURL('image/png'); a.download = (cur.name || 'forge').replace(/\s+/g, '_') + '.png'; a.click(); };
  if (o.toGame) btn('.tg').onclick = () => { if (cur) { o.toGame!(cur); w.close(); } };
  btn('.set').onclick = () => { o.onSettings?.(); };
  setTimeout(() => w.$('.in').focus(), 30);
}
