// Окно «Создать с ИИ»: описываешь вещь → ИИ собирает модель → Кузница запекает → ты СНАЧАЛА видишь результат со всех сторон
// и решаешь: поставить, переделать или отменить. Ничего не появляется в мире «вслепую».
import { aiConfig, PROVIDERS, type Creation } from '../ai/ai';
import { win } from './style';
const EX = ['световой меч', 'щит капитана Америки', 'посох молний', 'барьер', 'дождь', 'молния', 'дракончик-фамильяр', 'взрыв-капкан', 'пугало', 'бургер', 'кит', 'рыцарь-охранник'];
const KIND: Record<string, string> = { weapon: 'оружие — сразу в руках', ability: 'способность — на клавишу', trap: 'ловушка — встанет рядом', creature: 'существо', object: 'предмет — встанет рядом' };
export interface Preview { c: Creation; canvas: HTMLCanvasElement }
export function openMake(o: { made: string[]; onClose: () => void; onSettings?: () => void; build: (text: string, status: (t: string) => void) => Promise<Preview>; accept: (c: Creation) => string }) {
  const w = win('vf-make', '✨ Создать с ИИ', `<small class="ai"></small>
    <div class="row" style="margin-top:8px"><input class="in" placeholder="Что создать? Например: огненный меч, грибной домик, кот-рыцарь" maxlength="120"><button class="go mk">Создать</button></div>
    <div class="chips ex"></div><div class="pv" style="display:none;background:#24301f;border-radius:6px;padding:8px;text-align:center"></div><div class="st"></div>
    <div class="row acts" style="display:none"><button class="go ok">Поставить</button><button class="btn alt again">Переделать</button><button class="btn alt no">Отмена</button></div>
    <div class="row"><small class="note mine" style="flex:1"></small><button class="btn alt set">⚙ Ключ ИИ</button></div>`, o.onClose);
  const $ = w.$; let cur: Preview | null = null;
  $('.ai').textContent = aiConfig.ready ? `ИИ подключён (${PROVIDERS[aiConfig.provider]?.name}). Опиши что угодно — оружие, способность, ловушку, существо или предмет.` : 'Без ключа работают встроенные рецепты (кнопки ниже). Чтобы создавать что угодно, добавь ключ ИИ — у Groq это бесплатно.';
  for (const t of EX) { const b = document.createElement('button'); b.textContent = t; b.onclick = () => { $('.in').value = t; go(); }; $('.ex').appendChild(b); }
  $('.mine').textContent = o.made.length ? 'Уже создано: ' + o.made.slice(-6).join(', ') : '';
  const st = (t: string, err = false) => { const s = $('.st'); s.textContent = t; s.className = 'st' + (err ? ' err' : ''); };
  const acts = (on: boolean) => { $<HTMLDivElement>('.acts').style.display = on ? 'flex' : 'none'; };
  async function go() {
    const t = $('.in').value.trim().replace(/^(создай|сделай|наколдуй)\s+/i, ''); if (!t) return; const b = $<HTMLButtonElement>('.mk'); b.disabled = true; acts(false);
    try { cur = await o.build(t, (x) => st(x)); const pv = $<HTMLDivElement>('.pv'); pv.innerHTML = ''; pv.appendChild(cur.canvas); pv.style.display = 'block';
      st(`${cur.c.name} (${KIND[cur.c.kind] || cur.c.kind}): ${cur.c.description}${cur.c.via === 'recipe' ? ' · встроенный рецепт' : ''}`); acts(true);
      $<HTMLButtonElement>('.ok').textContent = cur.c.kind === 'weapon' ? 'Взять в руки' : cur.c.kind === 'ability' ? 'Выучить' : 'Поставить';
    } catch (e: any) { st(e.message || String(e), true); } finally { b.disabled = false; }
  }
  $<HTMLButtonElement>('.mk').onclick = go; $('.in').addEventListener('keydown', (e) => { if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); go(); } });
  $<HTMLButtonElement>('.again').onclick = go;
  $<HTMLButtonElement>('.no').onclick = () => { cur = null; acts(false); $<HTMLDivElement>('.pv').style.display = 'none'; st('Отменено.'); };
  $<HTMLButtonElement>('.ok').onclick = () => { if (!cur) return; const msg = o.accept(cur.c); w.close(); void msg; };
  $<HTMLButtonElement>('.set').onclick = () => { o.onSettings?.(); };
  setTimeout(() => $('.in').focus(), 30);
}
