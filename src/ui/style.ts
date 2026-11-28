// Общий стиль DOM-окон (ввод текста, ключи, лавка, кузница): тёмное дерево с рамкой, как 9-slice кита.
let done = false;
export const TG = 'https://t.me/SkyForgeOfficial';
export function css() {
  if (done) return; done = true; const s = document.createElement('style');
  s.textContent = `.vfw{position:fixed;inset:0;display:grid;place-items:center;background:rgba(10,8,16,.55);z-index:50;font:600 15px/1.35 system-ui,sans-serif;color:#f4f0e2}
  .vfw .box{width:min(600px,94vw);max-height:90vh;overflow:auto;background:#3a2c2a;border:3px solid #1a1420;box-shadow:inset 0 0 0 2px #6a4e3e,0 12px 40px rgba(0,0,0,.5);border-radius:6px;padding:16px 18px}
  .vfw h2{margin:0 0 10px;font-size:18px;display:flex;justify-content:space-between;align-items:center}.vfw h2 .x{background:none;border:0;color:#f4f0e2;font-size:24px;cursor:pointer;line-height:1}
  .vfw .row{display:flex;gap:8px;align-items:center;margin:6px 0}.vfw input,.vfw select{flex:1;min-width:0;background:#241a1c;border:2px solid #6a4e3e;color:#f4f0e2;border-radius:4px;padding:8px 10px;font:inherit}
  .vfw .go,.vfw .btn{background:#f2cd5c;color:#2a1a10;border:2px solid #1a1420;border-radius:4px;padding:7px 14px;font:800 14px system-ui;cursor:pointer;white-space:nowrap}.vfw .btn.alt{background:#2a2024;color:#f4f0e2;border-color:#6a4e3e}.vfw .go:disabled,.vfw .btn:disabled{opacity:.5;cursor:default}
  .vfw .chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}.vfw .chips button{background:#2a2024;color:#f4f0e2;border:1px solid #6a4e3e;border-radius:12px;padding:4px 10px;font:600 13px system-ui;cursor:pointer}
  .vfw .st{min-height:20px;font-size:13px;color:#f2cd5c;margin-top:6px}.vfw .st.err{color:#ff8a7a}.vfw small,.vfw .note{opacity:.78;font-size:12.5px}.vfw a{color:#f2cd5c}
  .vfw .tabs{display:flex;gap:4px;margin-bottom:10px}.vfw .tabs button{flex:1;background:#2a2024;color:#cfc6b6;border:2px solid #1a1420;border-radius:4px;padding:6px;font:700 13px system-ui;cursor:pointer}.vfw .tabs button.on{background:#f2cd5c;color:#2a1a10}
  .vfw .list{display:grid;gap:6px}.vfw .it{display:grid;grid-template-columns:44px 1fr auto;gap:10px;align-items:center;background:#2a2024;border-radius:6px;padding:6px 8px}.vfw .it img,.vfw .it canvas{width:44px;height:44px;image-rendering:pixelated;object-fit:contain}
  .vfw .it b{display:block;font-size:14px}.vfw .it small{display:block}.vfw .sw{width:38px;height:22px;flex:none;accent-color:#f2cd5c}
  .vfw .tg{display:flex;gap:10px;align-items:center;background:#2a6aa8;border-radius:6px;padding:10px 12px;color:#fff;text-decoration:none;font-weight:800;margin-top:10px}.vfw .tg span{font-weight:600;opacity:.9;font-size:13px}
  #vf-cmd{position:fixed;left:50%;bottom:76px;transform:translateX(-50%);z-index:40;display:flex;gap:6px;width:min(520px,92vw);font:600 15px system-ui}
  #vf-cmd input{flex:1;background:rgba(26,18,20,.92);border:2px solid #6a4e3e;color:#f4f0e2;border-radius:6px;padding:9px 12px;font:inherit}
  #vf-tg{position:fixed;right:12px;bottom:10px;z-index:30;background:rgba(26,18,20,.82);border:2px solid #1a1420;box-shadow:inset 0 0 0 1px #6a4e3e;color:#f4f0e2;text-decoration:none;border-radius:6px;padding:7px 11px;font:700 13px system-ui;display:flex;gap:8px;align-items:center}
  #vf-tg:hover{background:#2a6aa8}#vf-tg i{font-style:normal;background:#2a9ae8;color:#fff;border-radius:50%;width:20px;height:20px;display:grid;place-items:center;font-size:12px}`;
  document.head.appendChild(s);
}
/** окно: заголовок + тело; Esc и клик мимо закрывают */
export function win(id: string, title: string, html: string, onClose: () => void) {
  css(); document.getElementById(id)?.remove();
  const el = document.createElement('div'); el.id = id; el.className = 'vfw'; el.innerHTML = `<div class="box"><h2>${title}<button class="x" title="Закрыть">×</button></h2>${html}</div>`;
  document.body.appendChild(el);
  const close = () => { el.remove(); removeEventListener('keydown', esc, true); onClose(); };
  const esc = (e: KeyboardEvent) => { if (e.code === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  addEventListener('keydown', esc, true); (el.querySelector('.x') as HTMLElement).onclick = close; el.addEventListener('mousedown', (e) => { if (e.target === el) close(); });
  return { el, close, $: <T extends HTMLElement = HTMLInputElement>(q: string) => el.querySelector(q) as T, $$: (q: string) => [...el.querySelectorAll(q)] as HTMLElement[] };
}
/** ссылка на Telegram-канал в углу (меню и пауза) */
export function tgCorner(show: boolean) { css(); let a = document.getElementById('vf-tg') as HTMLAnchorElement | null; if (!show) { a?.remove(); return; }
  if (!a) { a = document.createElement('a'); a.id = 'vf-tg'; a.href = TG; a.target = '_blank'; a.rel = 'noopener'; a.innerHTML = '<i>➤</i>Наш Telegram: @SkyForgeOfficial'; document.body.appendChild(a); } }
