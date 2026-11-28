// Windows + keyboard/mouse option lists on top of the shared UI kit (ui/kit.ts: 9-slice panels, native-size text, review registry).
//   const w = openWin(scene, { name: 'settings', title: 'Настройки', w: 300, rows: 7, build: (w) => w.list([...items]) })
//   items: { label, value?, act?, step?(±1), slots?: [a, b] + slot(i), enabled? } — every function is re-read on each redraw.
// Keyboard: ↑↓ (and bound up/down) select · ←→ change value / pick slot · Enter/Space act · close action / Esc / Backspace / RMB close.
// Windows rebuild themselves on resize and language change (build() runs again), so text is never stale and never off-screen.
import Phaser from 'phaser';
import { Panel, label, THEME, markRect } from '../../ui/kit';
import { input } from './input';
import { audio } from './audio';
import { t, getLang } from './i18n';

export interface Item { label: () => string; value?: () => string; act?: () => void; step?: (d: -1 | 1) => void; slots?: [() => string, () => string]; slot?: (i: 0 | 1) => void; enabled?: () => boolean; dim?: boolean }
const DEPTH = 1000;
const UP = ['ArrowUp'], DOWN = ['ArrowDown'], LEFT = ['ArrowLeft'], RIGHT = ['ArrowRight'], OK = ['Enter', 'Space', 'NumpadEnter'], BACK = ['Escape', 'Backspace', 'Mouse2'];
const any = (code: string, list: string[], action?: string) => list.includes(code) || (!!action && !!input.actions[action] && input.is(action, code));

export class OptionList {
  objs: Phaser.GameObjects.GameObject[] = []; rows: { p: Panel; l: Phaser.GameObjects.BitmapText; v: Phaser.GameObjects.BitmapText | null; s: [Panel, Phaser.GameObjects.BitmapText][] }[] = [];
  private off: (() => void) | null = null; private wheel: any;
  /** 01.11 (otboy, Тимур 18:57): видимая прокрутка — полоса с ползунком, стрелки ▲▼, затухание низа, подпись «ещё ниже ▼»; колесо, тач-перетаскивание, PageUp/PageDown/Home/End */
  sb = false; sbG: Phaser.GameObjects.Graphics | null = null; moreT: Phaser.GameObjects.BitmapText | null = null; private drag: { y: number; top: number } | null = null; private pm: any; private pu: any; private pd: any;
  constructor(public scene: Phaser.Scene, public x: number, public y: number, public w: number, public items: Item[], public st: { sel: number; top: number; slot: 0 | 1 },
    public maxRows: number, public rowH = 20, public depth = DEPTH, public onBack: (() => void) | null = null) {
    this.sb = items.length > maxRows; if (this.sb) { this.w -= 14; this.sbG = scene.add.graphics().setDepth(depth + 0.5); this.objs.push(this.sbG);
      this.moreT = label(scene, 0, 0, getLang() === 'en' ? 'more below' : 'ещё ниже', THEME.accent, depth + 0.6); this.objs.push(this.moreT);
      const bx = this.x + this.w + 3; const mk = (yy: number, d: number) => { const z = scene.add.zone(bx + 5, yy, 14, 14).setInteractive({ useHandCursor: true }).setDepth(depth + 0.7); z.on('pointerdown', () => this.scroll(d)); this.objs.push(z); };
      mk(this.y + 6, -1); mk(this.y + Math.min(items.length, maxRows) * rowH - 6, 1);
      this.pm = (ptr: Phaser.Input.Pointer) => { if (!this.drag || !ptr.isDown) return; const dr = Math.round((this.drag.y - ptr.y) / this.rowH); const nt = Phaser.Math.Clamp(this.drag.top + dr, 0, this.items.length - this.maxRows); if (nt !== this.st.top) { this.st.top = nt; this.keepSel(); this.draw(); } };
      this.pu = () => { this.drag = null; }; this.pd = (ptr: Phaser.Input.Pointer) => { if (ptr.x >= this.x && ptr.x <= this.x + this.w + 16 && ptr.y >= this.y && ptr.y <= this.y + this.h) this.drag = { y: ptr.y, top: this.st.top }; };
      scene.input.on('pointermove', this.pm); scene.input.on('pointerup', this.pu); scene.input.on('pointerdown', this.pd); }
    this.st.sel = Math.min(Math.max(0, this.st.sel), items.length - 1); this.fixSel(1); this.draw();
    this.off = input.pushKeys((code) => this.key(code));
    this.wheel = (_p: any, _o: any, _dx: number, dy: number) => { if (this.items.length > this.maxRows) this.scroll(Math.sign(dy)); };
    scene.input.on('wheel', this.wheel);
  }
  /** прокрутка на d строк; выбор остаётся в видимой части (иначе draw() вернул бы окно к выбранной строке) */
  scroll(d: number) { if (!this.sb) return; this.st.top = Phaser.Math.Clamp(this.st.top + d, 0, this.items.length - this.maxRows); this.keepSel(); this.draw(); }
  private keepSel() { const n = this.maxRows; if (this.st.sel < this.st.top) this.st.sel = this.st.top; if (this.st.sel > this.st.top + n - 1) this.st.sel = this.st.top + n - 1; }
  get h() { return Math.min(this.items.length, this.maxRows) * this.rowH; }
  private ok(i: number) { const it = this.items[i]; return !!it && (!it.enabled || it.enabled()); }
  private fixSel(dir: 1 | -1) { for (let k = 0; k < this.items.length && !this.ok(this.st.sel); k++) this.st.sel = (this.st.sel + dir + this.items.length) % this.items.length; }
  move(d: 1 | -1) { if (!this.items.length) return; this.st.sel = (this.st.sel + d + this.items.length) % this.items.length; this.fixSel(d); audio.sfx('click'); this.draw(); }
  activate(i = this.st.sel, side: -1 | 0 | 1 = 0) {
    const it = this.items[i]; if (!it || !this.ok(i)) return;
    if (it.slots && it.slot) { it.slot(this.st.slot); return; }
    if (it.step && side) { it.step(side as -1 | 1); audio.sfx('click'); this.draw(); return; }
    if (it.act) { audio.sfx('ok'); it.act(); return; }
    if (it.step) { it.step(1); audio.sfx('click'); this.draw(); }
  }
  key(code: string) {
    if (input.capturing) return false;
    if (this.sb && (code === 'PageUp' || code === 'PageDown')) { this.scroll((code === 'PageUp' ? -1 : 1) * this.maxRows); return true; }
    if (this.sb && (code === 'Home' || code === 'End')) { this.scroll(code === 'Home' ? -999 : 999); return true; }
    if (any(code, UP, 'up')) { this.move(-1); return true; }
    if (any(code, DOWN, 'down')) { this.move(1); return true; }
    const it = this.items[this.st.sel];
    if (any(code, LEFT, 'left') || any(code, RIGHT, 'right')) { const d = any(code, LEFT, 'left') ? -1 : 1; if (it?.slots) { this.st.slot = d < 0 ? 0 : 1; this.draw(); } else if (it?.step) this.activate(this.st.sel, d as -1 | 1); return true; }
    if (any(code, OK, 'act')) { this.activate(); return true; }
    if (this.onBack && (any(code, BACK, 'close') || (input.actions.menu && input.is('menu', code)))) { audio.sfx('back'); this.onBack(); return true; }
    return false;
  }
  draw() {
    if (this.dead) return;   // 02.11: шаг строки (язык) пересобирает окно — старый список уже уничтожен, не рисовать его заново (иначе строки оставались на экране после закрытия)
    const n = Math.min(this.items.length, this.maxRows); this.st.top = Phaser.Math.Clamp(this.st.top, Math.max(0, this.st.sel - n + 1), Math.min(this.st.sel, Math.max(0, this.items.length - n)));
    while (this.rows.length < n) this.addRow(this.rows.length);
    for (let r = 0; r < this.rows.length; r++) {
      const row = this.rows[r], i = this.st.top + r, it = this.items[i], vis = r < n && !!it; row.p.setVisible(vis); row.l.setVisible(vis); row.v?.setVisible(vis); for (const [p, tx] of row.s) { p.setVisible(vis && !!it?.slots); tx.setVisible(vis && !!it?.slots); }
      if (!vis) continue; const hot = i === this.st.sel, en = this.ok(i);
      row.p.setStyle(hot && !it.slots ? 'buttonHot' : 'button'); row.l.setText(it.label()).setTint(!en ? THEME.inkDim : hot ? 0xfff1a8 : THEME.ink); row.l.setData('uiDisabled', !en);
      const val = it.value ? it.value() : ''; const sv = it.step && val ? '< ' + val + ' >' : val;
      if (row.v) { row.v.setText(sv).setTint(hot ? 0xfff1a8 : THEME.accent); row.v.setX(Math.round(this.x + this.w - 6 - row.v.width)); }
      if (it.slots) row.s.forEach(([p, tx], k) => { const sw = 74, sx = this.x + this.w - (2 - k) * (sw + 4); p.set(sx, row.p.y + 1, sw, this.rowH - 4).setStyle(hot && this.st.slot === k ? 'buttonHot' : 'button'); tx.setText(it.slots![k]()).setTint(hot && this.st.slot === k ? 0xfff1a8 : THEME.ink); tx.setPosition(Math.round(sx + (sw - tx.width) / 2), row.p.y + 1); });
    }
    this.drawBar();
  }
  /** полоса прокрутки в стиле окна: жёлоб, ползунок (доля видимого), ▲▼, затухание последней строки и подпись «ещё ниже ▼» */
  drawBar() { const g = this.sbG; if (!g || !this.sb) return; g.clear(); const n = this.maxRows, N = this.items.length, x = this.x + this.w + 3, y = this.y, h = this.h;
    const tri = (cx: number, cy: number, up: boolean, col: number) => { g.fillStyle(col); for (let k = 0; k < 4; k++) g.fillRect(cx - k, up ? cy - 2 + k : cy + 2 - k, k * 2 + 1, 1); };
    const can = (d: number) => d < 0 ? this.st.top > 0 : this.st.top < N - n;
    g.fillStyle(0x000000, 0.45).fillRect(x, y, 10, h); g.lineStyle(1, THEME.inkDim, 0.6).strokeRect(x + 0.5, y + 0.5, 9, h - 1);
    tri(x + 5, y + 6, true, can(-1) ? THEME.accent : THEME.inkDim); tri(x + 5, y + h - 6, false, can(1) ? THEME.accent : THEME.inkDim);
    const ty = y + 12, th = h - 24, kh = Math.max(10, Math.round(th * n / N)), ky = ty + Math.round((th - kh) * (this.st.top / Math.max(1, N - n)));
    g.fillStyle(THEME.accent, 0.95).fillRect(x + 2, ky, 6, kh); g.fillStyle(0xffffff, 0.35).fillRect(x + 2, ky, 2, kh); g.fillStyle(0x000000, 0.35).fillRect(x + 2, ky + kh - 1, 6, 1);
    const more = can(1); const m = this.moreT!; m.setVisible(more);
    if (more) { const fy = y + h - this.rowH; for (let k = 0; k < this.rowH; k += 2) g.fillStyle(0x06050a, 0.08 + 0.5 * k / this.rowH).fillRect(this.x, fy + k, this.w, 2);
      m.setPosition(Math.round(this.x + (this.w - m.width) / 2 - 6), y + h - 15); g.fillStyle(0x06050a, 0.85).fillRect(m.x - 4, m.y, m.width + 18, 14); tri(m.x + m.width + 7, m.y + 7, false, THEME.accent); }
    if (can(-1)) for (let k = 0; k < 8; k += 2) g.fillStyle(0x06050a, 0.4 - 0.05 * k).fillRect(this.x, y + k, this.w, 2); }
  private addRow(r: number) {
    const y = this.y + r * this.rowH, d = this.depth;
    const p = new Panel(this.scene, 'button', this.x, y, this.w, this.rowH - 2, d, { kind: 'button' });
    const l = label(this.scene, this.x + 6, y + 1, '', THEME.ink, d + 0.2); const v = label(this.scene, this.x + this.w - 6, y + 1, '', THEME.accent, d + 0.2);
    const s: [Panel, Phaser.GameObjects.BitmapText][] = [0, 1].map(() => [new Panel(this.scene, 'button', 0, 0, 16, 16, d + 0.1, { kind: 'button' }), label(this.scene, 0, 0, '', THEME.ink, d + 0.3)] as [Panel, Phaser.GameObjects.BitmapText]);
    const z = this.scene.add.zone(this.x + this.w / 2, y + this.rowH / 2, this.w, this.rowH).setInteractive({ useHandCursor: true }).setDepth(d + 0.4);
    z.on('pointerover', () => { const i = this.st.top + r; if (i !== this.st.sel && this.ok(i)) { this.st.sel = i; this.draw(); } });
    z.on('pointerdown', (ptr: Phaser.Input.Pointer) => {
      if (ptr.rightButtonDown()) return; const i = this.st.top + r; if (!this.ok(i)) return; this.st.sel = i; const it = this.items[i]; const lx = ptr.x - this.x;
      if (it.slots) { this.st.slot = lx < this.w - 78 ? 0 : 1; this.draw(); this.activate(i); return; }
      this.activate(i, it.step ? (lx > this.w * 0.55 ? (lx > this.w * 0.8 ? 1 : -1) : 0) : 0);
    });
    this.rows.push({ p, l, v, s }); this.objs.push(...p.objs, l, v, ...s.flatMap(([q, tx]) => [...q.objs, tx]), z);
  }
  dead = false;
  destroy() { this.dead = true; this.off?.(); this.off = null; this.scene.input.off('wheel', this.wheel); if (this.pm) { this.scene.input.off('pointermove', this.pm); this.scene.input.off('pointerup', this.pu); this.scene.input.off('pointerdown', this.pd); } for (const o of this.objs) o.destroy(); this.objs = []; this.rows = []; }
}

// ------------------------------------------------------------------------------------------------ windows
export interface WinOpts { name: string; title: string | (() => string); w: number; h?: number; rows?: number; /** shrink the height to the content after build (lists/text measured; opt-in) */ fit?: boolean; build: (w: Win) => void; closable?: boolean; onClose?: () => void; modal?: boolean }
export class Win {
  static stack: Win[] = [];
  objs: Phaser.GameObjects.GameObject[] = []; lists: OptionList[] = []; x = 0; y = 0; w = 0; h = 0; cy = 0; state: Record<string, any> = {}; private closed = false; private fitH?: number; private fitting = false; private offKeys: (() => void) | null = null;
  constructor(public scene: Phaser.Scene, public o: WinOpts) { Win.stack.push(this); this.build(); }
  get name() { return this.o.name; }
  get depth() { return DEPTH + Win.stack.indexOf(this) * 10; }
  build() {
    this.clear(); const sc = this.scene, W = sc.scale.gameSize.width, H = sc.scale.gameSize.height, d = this.depth;
    this.w = Math.min(this.o.w, W - 16); if (!this.fitting) this.fitH = undefined; this.h = Math.min(this.fitH ?? this.o.h ?? (34 + (this.o.rows ?? 6) * 20 + 10), H - 16);
    this.x = Math.round((W - this.w) / 2); this.y = Math.round((H - this.h) / 2); this.cy = this.y + 30;
    if (this.o.modal !== false) { const dim = sc.add.rectangle(0, 0, W, H, 0x06050a, 0.55).setOrigin(0, 0).setDepth(d - 1).setInteractive(); dim.on('pointerdown', (p: Phaser.Input.Pointer) => { if (p.rightButtonDown() && this.o.closable !== false) this.close(); }); this.objs.push(dim); }
    const p = new Panel(sc, 'window', this.x, this.y, this.w, this.h, d, { kind: 'window', owner: this.o.name, modal: this.o.modal !== false }); this.objs.push(...p.objs);
    const title = typeof this.o.title === 'function' ? this.o.title() : this.o.title;
    this.objs.push(label(sc, this.x + 10, this.y + 6, title, THEME.accent, d + 0.2));
    if (this.o.closable !== false) {
      const cx = this.x + this.w - 22, cyy = this.y + 5; const cp = new Panel(sc, 'button', cx, cyy, 17, 17, d + 0.1, { kind: 'button' }); const ct = label(sc, cx + 5, cyy, 'x', THEME.ink, d + 0.3);
      const z = sc.add.zone(cx + 8, cyy + 8, 17, 17).setInteractive({ useHandCursor: true }).setDepth(d + 0.4); z.on('pointerdown', () => { audio.sfx('back'); this.close(); });
      z.on('pointerover', () => cp.setStyle('buttonHot')); z.on('pointerout', () => cp.setStyle('button')); this.objs.push(...cp.objs, ct, z);
    }
    // below its own lists: closes on Esc/close action, and a modal window swallows every other key (nothing leaks to the menu/game below)
    this.offKeys = input.pushKeys((code) => { if (input.capturing) return false; if (this.o.closable !== false && any(code, BACK, 'close')) { audio.sfx('back'); this.close(); return true; } return this.o.modal !== false; });
    this.o.build(this);
    if (this.o.fit && !this.fitting) { const need = Math.round(this.cy - this.y + 6); if (need < this.h - 2) { this.fitH = need; this.fitting = true; try { this.build(); } finally { this.fitting = false; } } }
  }
  /** an option list filling the window (scrolls when longer than the window) */
  list(items: Item[], o: { key?: string; rowH?: number; y?: number; bottom?: number } = {}) {
    const key = o.key || 'list'; const st = (this.state[key] = this.state[key] || { sel: 0, top: 0, slot: 0 }); const rowH = o.rowH ?? 20; const y = o.y ?? this.cy;
    const maxRows = Math.max(1, Math.floor((this.y + this.h - 8 - (o.bottom ?? 0) - y) / rowH));
    const l = new OptionList(this.scene, this.x + 10, y, this.w - 20, items, st, maxRows, rowH, this.depth + 1, this.o.closable !== false ? () => this.close() : null);
    this.lists.push(l); this.cy = y + l.h + 4; return l;
  }
  /** wrapped text block at the current cursor */
  text(s: string, color = THEME.ink) { const tx = label(this.scene, this.x + 12, this.cy, s, color, this.depth + 0.2).setMaxWidth(this.w - 24); this.objs.push(tx); this.cy += tx.height + 6; return tx; }
  redraw() { for (const l of this.lists) l.draw(); }
  private clear() { this.offKeys?.(); this.offKeys = null; for (const l of this.lists) l.destroy(); this.lists = []; for (const o of this.objs) o.destroy(); this.objs = []; }
  close() { if (this.closed) return; this.closed = true; this.clear(); const i = Win.stack.indexOf(this); if (i >= 0) Win.stack.splice(i, 1); this.o.onClose?.(); input.focus(); }
  static top() { return Win.stack[Win.stack.length - 1] || null; }
  static has(name: string) { return Win.stack.some(w => w.name === name); }
  static closeAll() { for (const w of [...Win.stack].reverse()) w.close(); }
  static rebuildAll() { for (const w of [...Win.stack]) w.build(); }
}
export function openWin(scene: Phaser.Scene, o: WinOpts) { const old = Win.stack.find(w => w.name === o.name); if (old) old.close(); return new Win(scene, o); }
export function confirmWin(scene: Phaser.Scene, text: string, yes: () => void, o: { title?: string; yesLabel?: string } = {}) {
  return openWin(scene, { name: 'confirm', title: o.title || '', w: 300, h: 130, build: (w) => { w.text(text); w.list([{ label: () => o.yesLabel || t('yes'), act: () => { w.close(); yes(); } }, { label: () => t('no'), act: () => w.close() }], { y: w.y + w.h - 50 }); } });
}

// ------------------------------------------------------------------------------------------------ toasts (top-centre, ≤ 2 on screen, same text merges «×N»)
const TOASTS: { p: Panel; t: Phaser.GameObjects.BitmapText; s: string; n: number; until: number }[] = [];
export function toast(scene: Phaser.Scene, s: string, ms = 2600) {
  const same = TOASTS.find(q => q.s === s); if (same) { same.n++; same.t.setText(s + ' ×' + same.n); same.until = scene.time.now + ms; layoutToasts(scene); return; }
  if (TOASTS.length >= 2) { const o = TOASTS.shift()!; o.p.destroy(); o.t.destroy(); }
  const p = new Panel(scene, 'toast', 0, 0, 16, 20, DEPTH + 500, { kind: 'toast' }); const tx = label(scene, 0, 0, s, THEME.ink, DEPTH + 500.2);
  TOASTS.push({ p, t: tx, s, n: 1, until: scene.time.now + ms }); layoutToasts(scene);
}
export function layoutToasts(scene: Phaser.Scene) { const W = scene.scale.gameSize.width; let y = 6; for (const q of TOASTS) { const w = Math.min(W - 16, q.t.width + 14); q.t.setMaxWidth(W - 30); q.p.set(Math.round((W - w) / 2), y, w, q.t.height + 4); q.t.setPosition(Math.round((W - w) / 2) + 7, y + 1); y += q.t.height + 8; } }
export function tickToasts(scene: Phaser.Scene) { let ch = false; for (let i = TOASTS.length - 1; i >= 0; i--) if (scene.time.now > TOASTS[i].until) { TOASTS[i].p.destroy(); TOASTS[i].t.destroy(); TOASTS.splice(i, 1); ch = true; } if (ch) layoutToasts(scene); }
export function clearToasts() { for (const q of TOASTS) { q.p.destroy(); q.t.destroy(); } TOASTS.length = 0; }
export { markRect };
