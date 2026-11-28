// Лавка: продать, купить (семена, кирки, зелья, бомбы, звери), заказы с доски — платят почти вдвое.
import { CROPS, CROP_ORDER, SELL, ITEM_NAME, type State } from '../sim/sim';
import { iconCanvas } from '../gfx/art';
import { win } from './style';
export const PICKS = [{ n: 'Деревянная кирка', p: 0 }, { n: 'Каменная кирка', p: 60 }, { n: 'Железная кирка', p: 160 }, { n: 'Золотая кирка', p: 400 }];
export const ANIMALS: Record<string, { n: string; p: number }> = { chicken: { n: 'Курица', p: 40 }, sheep: { n: 'Овца', p: 120 }, pig: { n: 'Свинья', p: 150 }, cow: { n: 'Корова', p: 200 } };
const ICON: Record<string, string> = { goldmilk: 'itmilk', milk: 'itmilk', egg: 'itegg', wool: 'itwool', stone: 'itstone', copper: 'itcopper', iron: 'itiron', gold: 'itgold', crystal: 'itcrystal' };
export const priceOf = (k: string) => CROPS[k]?.sell ?? SELL[k] ?? 3;
export const nameOf = (k: string) => CROPS[k]?.name ?? ITEM_NAME[k] ?? k;
export const iconOf = (k: string) => CROPS[k] ? k + '2' : ICON[k] || 'itcoin';
export function genOrders(s: State) {
  const pool: [string, number][] = [['carrot', 4], ['wheat', 4], ['cabbage', 3], ['tomato', 3], ['pumpkin', 2], ['sunflower', 3], ['egg', 3], ['milk', 2], ['stone', 6], ['wool', 2], ['copper', 4], ['iron', 3], ['gold', 2]];
  const used = new Set<string>(); s.orders = [];
  while (s.orders.length < 3) { const [k, b] = pool[Math.floor(Math.random() * pool.length)]; if (used.has(k)) continue; used.add(k); const n = b + Math.floor(Math.random() * 3); s.orders.push({ item: k, n, pay: Math.round(priceOf(k) * n * 1.8) }); }
  s.orderDay = s.day;
}
export function openShop(s: State, cb: { buyAnimal: (k: string) => boolean; changed: () => void; onClose: () => void }) {
  if (s.orderDay !== s.day || !s.orders.length) genOrders(s);
  const w = win('vf-shop', '🏪 Лавка', `<div class="tabs"><button data-t="sell">Продать</button><button data-t="buy">Купить</button><button data-t="orders">Заказы</button></div><div class="pane"></div><div class="st"></div>`, cb.onClose);
  const pane = w.$<HTMLDivElement>('.pane'); let tab = 'sell';
  const st = (t: string, err = false) => { const e = w.$('.st'); e.textContent = t; e.className = 'st' + (err ? ' err' : ''); };
  const show = (t: string) => { tab = t; w.$$('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); (({ sell, buy, orders } as any)[t])(); };
  w.$$('.tabs button').forEach((b) => (b.onclick = () => show(b.dataset.t!)));
  const row = (icon: string, title: string, sub: string, btn: string, on: (() => void) | null) => { const el = document.createElement('div'); el.className = 'it'; el.appendChild(iconCanvas(icon)); const d = document.createElement('div'); d.innerHTML = '<b></b><small></small>'; d.querySelector('b')!.textContent = title; d.querySelector('small')!.textContent = sub; el.appendChild(d); const b = document.createElement('button'); b.className = 'btn'; b.textContent = btn; b.disabled = !on; if (on) b.onclick = () => { on(); cb.changed(); show(tab); }; el.appendChild(b); return el; };
  const head = () => { const h = document.createElement('p'); h.className = 'note'; h.textContent = `Монет: ${s.coins}`; return h; };
  function sell() {
    pane.innerHTML = ''; pane.appendChild(head()); const L = document.createElement('div'); L.className = 'list'; const items = Object.entries(s.inv).filter(([k, n]) => n > 0 && k !== 'potion' && k !== 'bomb');
    if (!items.length) L.innerHTML = '<p class="note">Продавать нечего. Собери урожай, подои корову или добудь руду.</p>';
    let total = 0; for (const [k, n] of items) { total += priceOf(k) * n; L.appendChild(row(iconOf(k), `${nameOf(k)} × ${n}`, `${priceOf(k)} за штуку`, `Продать за ${priceOf(k) * n}`, () => { s.coins += priceOf(k) * n; delete s.inv[k]; st(`Продано: ${nameOf(k)}`); })); }
    if (items.length) { const b = document.createElement('button'); b.className = 'go'; b.textContent = `Продать всё за ${total}`; b.style.marginTop = '8px'; b.onclick = () => { s.coins += total; for (const [k] of items) delete s.inv[k]; st(`Продано на ${total} монет`); cb.changed(); show('sell'); }; pane.appendChild(L); pane.appendChild(b); } else pane.appendChild(L);
  }
  function buy() {
    pane.innerHTML = ''; pane.appendChild(head()); const L = document.createElement('div'); L.className = 'list';
    for (const c of CROP_ORDER) { const p = CROPS[c].seed; L.appendChild(row(c + '2', `Семена: ${CROPS[c].name}`, `${p} за штуку · растёт ${CROPS[c].days} дн. · продаётся по ${CROPS[c].sell}`, `5 шт. за ${p * 5}`, s.coins >= p * 5 ? () => { s.coins -= p * 5; s.seeds[c] = (s.seeds[c] || 0) + 5; st(`+5 семян: ${CROPS[c].name}`); } : null)); }
    const nx = PICKS[s.pick]; if (nx) L.appendChild(row('itpickaxe', nx.n, `Сильнее бьёт камни и монстров (уровень ${s.pick + 1})`, `За ${nx.p}`, s.coins >= nx.p ? () => { s.coins -= nx.p; s.pick++; st(`Куплена: ${nx.n}`); } : null));
    L.appendChild(row('itpotion', 'Зелье здоровья', '+50 здоровья, пьётся клавишей H', 'За 15', s.coins >= 15 ? () => { s.coins -= 15; s.inv.potion = (s.inv.potion || 0) + 1; st('+1 зелье'); } : null));
    L.appendChild(row('itgem', 'Бомба', 'Ломает камни и монстров рядом, клавиша B в каменоломне', 'За 10', s.coins >= 10 ? () => { s.coins -= 10; s.inv.bomb = (s.inv.bomb || 0) + 1; st('+1 бомба'); } : null));
    for (const [k, a] of Object.entries(ANIMALS)) L.appendChild(row(k === 'chicken' ? 'chicken' : k + 'idle', a.n, 'Появится в загоне', `За ${a.p}`, s.coins >= a.p ? () => { if (cb.buyAnimal(k)) { s.coins -= a.p; st(`${a.n} уже в загоне`); } } : null));
    pane.appendChild(L);
  }
  function orders() {
    pane.innerHTML = '<p class="note">Заказы обновляются каждый день и платят почти вдвое.</p>'; const L = document.createElement('div'); L.className = 'list';
    s.orders.forEach((o, i) => { const have = s.inv[o.item] || 0; L.appendChild(row(iconOf(o.item), `${nameOf(o.item)} × ${o.n}`, `есть ${have} · награда ${o.pay}`, 'Сдать', have >= o.n ? () => { s.inv[o.item] -= o.n; if (!s.inv[o.item]) delete s.inv[o.item]; s.coins += o.pay; s.orders.splice(i, 1); st(`Заказ выполнен: +${o.pay}`); } : null)); });
    if (!s.orders.length) L.innerHTML = '<p class="note">На сегодня заказов нет. Завтра будут новые.</p>'; pane.appendChild(L);
  }
  show(Object.keys(s.inv).length ? 'sell' : 'buy');
}
