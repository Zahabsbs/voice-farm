// Настройки игры: нейросеть (ключ хранится только в этом браузере), ИИ-враги, об игре и Telegram.
import { aiConfig, PROVIDERS, callModel, HIT_FX } from '../ai/ai';
import { foeCfg, DIFF, type Foe } from '../ai/foes';
import { mp, mpName, newCode } from '../net/mp';
import { win, TG } from './style';
import type { Made } from '../sim/sim';
import { iconCanvas } from '../gfx/art';
import { nameOf, iconOf } from './shop';
export interface InvCtx { made: () => Made[]; equipped: () => string | null; equip: (m: Made | null) => void; remove: (m: Made) => void; items: () => Record<string, number>; key: (a: string) => string; madeIcon: (m: Made) => HTMLCanvasElement | null; gameSettings: () => void; keys: () => void }
export interface SettingsCtx { foes: () => Foe[]; newFoe?: () => Promise<void>; eggs: () => number; save?: () => void; onClose?: () => void; inv?: InvCtx }
export function openSettings(ctx: SettingsCtx, tab: 'inv' | 'ai' | 'foes' | 'keys' | 'about' | 'mp' = 'ai') {
  if (!ctx.inv && (tab === 'inv' || tab === 'keys')) tab = 'ai';
  const w = win('vf-set', ctx.inv ? '☰ Меню' : '⚙ Настройки', `<div class="tabs">${ctx.inv ? '<button data-t="inv">Инвентарь</button>' : ''}<button data-t="ai">Нейросеть</button><button data-t="foes">ИИ-враги</button>${ctx.inv ? '<button data-t="keys">Управление</button>' : ''}<button data-t="mp">Вместе</button><button data-t="about">Об игре</button></div><div class="pane"></div>`, () => ctx.onClose?.());
  const pane = w.$<HTMLDivElement>('.pane');
  const show = (t: string) => { w.$$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); (({ inv, ai, foes, keys, about, mp: together } as any)[t])(); };
  w.$$('.tabs button').forEach((b) => (b.onclick = () => show(b.dataset.t!)));
  function ai() {
    pane.innerHTML = `<p class="note">С ключом ИИ создаёт что угодно: Кузница собирает модель из деталей и запекает спрайт. Ключ хранится только в этом браузере и уходит напрямую провайдеру. Бесплатно — Groq.</p>
      <div class="row"><select class="prov"></select></div><div class="row"><input class="key" type="password" autocomplete="off"></div><div class="row"><input class="model" placeholder="модель"></div>
      <div class="row url"><input class="urlin" placeholder="https://…/v1/chat/completions"></div>
      <div class="row"><button class="go save">Сохранить</button><button class="btn alt test">Проверить ключ</button><button class="btn alt del">Удалить ключ</button><a class="get" target="_blank" rel="noopener">Где взять ключ</a></div><div class="st"></div>`;
    const prov = w.$<HTMLSelectElement>('.prov'); for (const [k, p] of Object.entries(PROVIDERS)) { const o = document.createElement('option'); o.value = k; o.textContent = p.name; prov.appendChild(o); }
    const st = (t: string, err = false) => { const s = w.$('.st'); s.textContent = t; s.className = 'st' + (err ? ' err' : ''); };
    const fill = () => { prov.value = aiConfig.provider; const k = aiConfig.key(); w.$('.key').value = ''; w.$('.key').placeholder = k ? 'ключ сохранён ••••' + k.slice(-4) : 'вставь ключ'; w.$('.model').value = aiConfig.model(); w.$<HTMLDivElement>('.url').style.display = prov.value === 'custom' ? 'flex' : 'none'; w.$('.urlin').value = aiConfig.url(); w.$<HTMLAnchorElement>('.get').href = PROVIDERS[prov.value].keyUrl || '#'; };
    fill(); prov.onchange = () => { aiConfig.provider = prov.value; fill(); };
    w.$('.save').onclick = () => { if (w.$('.key').value.trim()) aiConfig.setKey(prov.value, w.$('.key').value); aiConfig.setModel(prov.value, w.$('.model').value || PROVIDERS[prov.value].models[0] || ''); if (prov.value === 'custom') aiConfig.setUrl(w.$('.urlin').value); fill(); st(aiConfig.ready ? 'Сохранено. ИИ подключён.' : 'Сохранено, но ключа нет.'); };
    w.$('.del').onclick = () => { aiConfig.setKey(prov.value, ''); localStorage.removeItem('vg_ai_key_' + prov.value); fill(); st('Ключ удалён.'); };
    w.$<HTMLButtonElement>('.test').onclick = async () => { if (w.$('.key').value.trim()) w.$('.save').click(); st('Проверяю…'); try { const r = await callModel('Создай: ромашка'); st('Ключ работает. Модель ответила: ' + (r.name || 'ок')); } catch (e: any) { st(e.message || String(e), true); } };
  }
  function foes() {
    const list = ctx.foes();
    pane.innerHTML = `<p class="note">В каменоломне появляются новые виды монстров: тело, цвет и способности придумывает нейросеть (без ключа — встроенный генератор). Силу вида движок подгоняет под сложность, награда растёт вместе с угрозой. Если выключить — останутся только обычные монстры (слизни, скелеты, гоблины, волки, зомби).</p>
      <div class="row"><b style="flex:1">Придуманные враги (ИИ или встроенный генератор)</b><input type="checkbox" class="sw on"></div>
      <div class="row"><span style="flex:1">Сложность</span><select class="diff">${Object.entries(DIFF).map(([k, v]) => `<option value="${k}">${v.n}</option>`).join('')}</select></div>
      <div class="row"><span style="flex:1">Новых видов в день</span><select class="daily"><option>1</option><option>2</option><option>3</option></select></div>
      <div class="row"><button class="go mk">Придумать вид сейчас</button><span class="st"></span></div><div class="list"></div>`;
    const on = w.$('.on'); on.checked = foeCfg.on; on.onchange = () => { foeCfg.on = on.checked; };
    const df = w.$<HTMLSelectElement>('.diff'); df.value = foeCfg.diff; df.onchange = () => { foeCfg.diff = df.value; };
    const dl = w.$<HTMLSelectElement>('.daily'); dl.value = String(foeCfg.daily); dl.onchange = () => { foeCfg.daily = +dl.value; };
    const box = w.$<HTMLDivElement>('.list');
    if (!list.length) box.innerHTML = '<p class="note">Бестиарий пуст. Зайди в каменоломню.</p>';
    for (const f of [...list].reverse()) { const el = document.createElement('div'); el.className = 'it'; el.innerHTML = `<div style="font-size:26px;text-align:center">${f.model.kind === 'quadruped' ? '🐺' : f.model.kind === 'humanoid' ? '💀' : '👾'}</div><div><b></b><small class="d"></small><small>${'★'.repeat(Math.max(1, Math.min(5, Math.round(f.threat / 7))))} · здоровье ${f.hp} · урон ${f.dmg} · награда ~${f.coins} · побед ${f.kills}${f.ai ? ' · ИИ' : ''}</small></div><input type="checkbox" class="sw" title="Появляется в игре">`;
      el.querySelector('b')!.textContent = f.name; el.querySelector('.d')!.textContent = f.description; const sw = el.querySelector('input') as HTMLInputElement; sw.checked = !f.off; sw.onchange = () => { f.off = !sw.checked; el.style.opacity = f.off ? '.45' : '1'; ctx.save?.(); }; el.style.opacity = f.off ? '.45' : '1'; box.appendChild(el); }
    const mk = w.$<HTMLButtonElement>('.mk'); if (!ctx.newFoe) mk.disabled = true; mk.onclick = async () => { mk.disabled = true; w.$('.st').textContent = 'Придумываю…'; try { await ctx.newFoe!(); } finally { foes(); } };
  }
  function inv() {
    const I = ctx.inv!; const made = I.made(); const eq = I.equipped();
    const sec = (t: string) => { const h = document.createElement('p'); h.innerHTML = `<b>${t}</b>`; h.style.margin = '10px 0 4px'; pane.appendChild(h); const L = document.createElement('div'); L.className = 'list'; pane.appendChild(L); return L; };
    const row = (L: HTMLElement, icon: HTMLCanvasElement | null, title: string, sub: string, btns: [string, (() => void) | null, boolean?][]) => { const el = document.createElement('div'); el.className = 'it'; el.appendChild(icon || document.createElement('div')); const d = document.createElement('div'); d.innerHTML = '<b></b><small></small>'; d.querySelector('b')!.textContent = title; d.querySelector('small')!.textContent = sub; el.appendChild(d);
      const bx = document.createElement('div'); bx.style.display = 'flex'; bx.style.gap = '4px'; for (const [t, on, alt] of btns) { const b = document.createElement('button'); b.className = alt ? 'btn alt' : 'btn'; b.textContent = t; b.disabled = !on; if (on) b.onclick = () => { on(); inv(); }; bx.appendChild(b); } el.appendChild(bx); L.appendChild(el); };
    pane.innerHTML = '';
    const ws = made.filter((m) => m.c.kind === 'weapon'); const W = sec(`Оружие · ${I.key('attack')} или клик — удар, ${I.key('swap')} — сменить`);
    if (!ws.length) W.innerHTML = '<p class="note">Пока нет. Создай оружие с ИИ: «световой меч», «лук», «посох молний».</p>';
    for (const m of ws) { const on = eq === m.id; const wp = m.c.weapon!; row(W, I.madeIcon(m), m.c.name + (on ? ' · в руках' : ''), `${{ swing: 'ближний удар', shoot: 'стреляет', throw: 'бросок и возврат', orbit: 'кружит вокруг' }[wp.attack]} · урон ${Math.round(wp.damage)} · перезарядка ${wp.cooldown.toFixed(1)} с${wp.fx.length ? ' · ' + wp.fx.map((f) => HIT_FX[f] || f).join(', ') : ''}${wp.block ? ' · блок ' + Math.round(wp.block * 100) + '%' : ''}`, [[on ? 'Убрать' : 'Взять', () => I.equip(on ? null : m)], ['Удалить', () => I.remove(m), true]]); }
    const abl = made.filter((m) => m.c.kind === 'ability').slice(-4); const A = sec('Способности');
    if (!abl.length) A.innerHTML = '<p class="note">Пока нет. Создай: «барьер», «дождь», «молния», «исцеление».</p>';
    abl.forEach((m, i) => row(A, I.madeIcon(m), `${m.c.name} · клавиша ${I.key('ab' + (i + 1))}`, `${m.c.description} · перезарядка ${Math.round(m.c.ability!.cooldown)} с`, [['✕', () => I.remove(m), true]]));
    const items = Object.entries(I.items()).filter(([, n]) => n > 0); const S = sec(`Вещи · ${I.key('potion')} — зелье, ${I.key('bomb')} — бомба`);
    if (!items.length) S.innerHTML = '<p class="note">Пусто. Урожай, яйца, молоко и руду продают в лавке в деревне.</p>';
    for (const [k, n] of items) row(S, iconCanvas(iconOf(k).replace(/[^a-z0-9]/gi, '')), `${nameOf(k)} × ${n}`, '', []);
    const other = made.filter((m) => m.c.kind !== 'weapon' && m.c.kind !== 'ability'); const O = sec('Созданное в мире');
    if (!other.length) O.innerHTML = '<p class="note">Пока ничего.</p>';
    for (const m of other) row(O, I.madeIcon(m), m.c.name, m.c.kind === 'trap' ? 'ловушка' : m.c.kind === 'creature' ? (m.c.attack ? 'фамильяр, стреляет по врагам' : 'существо') : 'предмет', [['Убрать', () => I.remove(m), true]]);
  }
  function keys() {
    const I = ctx.inv!; const L: [string, string][] = [['up', 'вверх'], ['left', 'влево'], ['down', 'вниз'], ['right', 'вправо'], ['act', 'действие у грядки, зверя, двери'], ['attack', 'удар / атака'], ['make', 'создать с ИИ'], ['inv', 'инвентарь'], ['swap', 'сменить оружие'], ['ab1', 'способность 1'], ['ab2', 'способность 2'], ['ab3', 'способность 3'], ['ab4', 'способность 4'], ['potion', 'зелье'], ['bomb', 'бомба'], ['cmd', 'команда текстом'], ['forge', 'пиксель-кузница'], ['opts', 'нейросеть и враги']];
    pane.innerHTML = `<div class="list">${L.map(([a, t]) => `<div class="row" style="margin:0"><span style="flex:1">${t}</span><b style="background:#241a1c;border:1px solid #6a4e3e;border-radius:4px;padding:2px 8px">${I.key(a)}</b></div>`).join('')}</div>
      <p class="note">1–6 — выбор семян · клик мышью — удар или действие рядом · Esc — пауза.</p><div class="row"><button class="go k">Переназначить клавиши</button><button class="btn alt gs">Звук, экран, язык</button></div>`;
    w.$('.k').onclick = () => { w.close(); I.keys(); }; w.$('.gs').onclick = () => { w.close(); I.gameSettings(); };
  }
  function together() {
    const draw = () => {
      const on = mp.on;
      pane.innerHTML = `<p class="note">Играй с друзьями: создай комнату и скинь код, или введи код друга. Соединение напрямую между браузерами, без сервера. Вы видите друг друга и переписываетесь (Enter → «скажи привет»), а ферма у каждого своя.</p>
        <div class="row"><span style="flex:1">Твоё имя</span><input class="nm" maxlength="16"></div>
        ${on ? `<div class="row"><b style="flex:1">Комната ${mp.code}</b><span class="cnt">игроков рядом: ${mp.count()}</span></div><div class="row"><button class="btn alt cp">Скопировать код</button><button class="btn alt lv">Выйти из комнаты</button></div>`
          : `<div class="row"><button class="go mk">Создать комнату</button></div><div class="row"><input class="cd" placeholder="код друга" maxlength="12"><button class="btn alt jn">Войти</button></div>`}
        <div class="st"></div>`;
      const nm = w.$<HTMLInputElement>('.nm'); nm.value = mpName.get(); nm.onchange = () => mpName.set(nm.value.trim() || mpName.get());
      const st = (t: string, err = false) => { const e = w.$('.st'); e.textContent = t; e.className = 'st' + (err ? ' err' : ''); };
      const go = async (code: string) => { st('Подключаюсь…'); try { const c = await mp.join(code, nm.value.trim()); draw(); w.$('.st').textContent = `Ты в комнате ${c}. Друзья появятся, как только войдут по этому коду.`; } catch (e: any) { st(e.message || String(e), true); } };
      if (on) { w.$('.cp').onclick = () => { navigator.clipboard?.writeText(mp.code).then(() => st('Код скопирован'), () => st(mp.code)); }; w.$('.lv').onclick = async () => { await mp.leave(); draw(); }; }
      else { w.$('.mk').onclick = () => go(newCode()); w.$('.jn').onclick = () => go(w.$<HTMLInputElement>('.cd').value); }
    };
    draw();
  }
  function about() {
    pane.innerHTML = `<p><b>Voice Farm 2.0</b> — ферма с открытым миром, где нейросеть создаёт что угодно. Мир, звери и всё созданное запекает Кузница 2.5D.</p>
      <p class="note">Управление: WASD — ходить · E — действие · Пробел или клик — удар · T — создать с ИИ · I — инвентарь · Enter — команда · Z X C V — способности · F — сменить оружие · K — кузница · Esc — пауза.</p>
      <p class="note">Пасхалок найдено: ${ctx.eggs()} из 5.</p>
      <a class="tg" href="${TG}" target="_blank" rel="noopener">➤ Наш Telegram: @SkyForgeOfficial <span>новости, обновления, идеи</span></a>
      <p class="note" style="margin-top:10px">Графика: Кузница 2.5D (свой кит), частицы и интерфейс — Kenney (CC0), шрифты Ark Pixel и Press Start 2P (OFL).</p>`;
  }
  show(tab);
  return w;
}
