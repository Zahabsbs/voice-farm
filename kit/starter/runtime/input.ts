// Input + rebindable actions (KeyboardEvent.code, layout-independent; mouse buttons as 'Mouse0..4').
//  * the canvas owns keyboard focus; bound keys and page-navigation keys are preventDefault()-ed (the Yandex iframe never scrolls)
//  * keys pressed while focus drifted to <body> are re-delivered to the canvas
//  * focus / tab / fullscreen loss → held keys cleared + onLost() (the app opens the pause window)
//  * game code: input.down('left') (held) · input.hit('jump') (pressed this frame) · input.label('jump') → «Пробел»
//  * UI code: input.pushKeys(handler) — the top handler gets every keydown first (windows, rebinding capture)
import type { Store, Bind } from './store';
import { getLang, L, type Tr } from './i18n';

export interface ActionDef { keys: Bind; label: Tr }
const NAV = new Set(['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', 'Backspace', 'Enter', 'Escape', 'Slash', 'Quote', 'F1', 'F3', 'AltLeft', 'AltRight']);
export const RISKY = new Set(['Tab', 'Escape', 'F5', 'F11', 'F12']);
type KeyHandler = (code: string, e: KeyboardEvent | null) => boolean;

export class Input {
  actions: Record<string, ActionDef> = {}; order: string[] = [];
  held = new Set<string>(); private edge = new Set<string>(); private handlers: KeyHandler[] = [];
  canvas: HTMLCanvasElement | null = null; store: Store | null = null; capturing = false;
  /** virtual presses (touch buttons, tests): action → held */
  vdown = new Set<string>(); private vedge = new Set<string>();
  private onLost: (() => void) | null = null; private wasFs = false;

  define(actions: Record<string, ActionDef>) { this.actions = actions; this.order = Object.keys(actions); }
  defaults(): Record<string, Bind> { const o: Record<string, Bind> = {}; for (const a of this.order) o[a] = [...this.actions[a].keys] as Bind; return o; }
  norm(b: any): Record<string, Bind> {
    const out = this.defaults(); if (!b || typeof b !== 'object') return out;
    for (const a of this.order) { const v = b[a]; if (Array.isArray(v)) out[a] = [typeof v[0] === 'string' ? v[0] : null, typeof v[1] === 'string' ? v[1] : null]; }
    return out;
  }
  get binds(): Record<string, Bind> { return this.store!.settings.binds; }
  codes(a: string): string[] { return (this.binds[a] || [null, null]).filter((c): c is string => !!c); }
  is(a: string, code: string) { const b = this.binds[a]; return !!b && (b[0] === code || b[1] === code); }
  /** held now */
  down(a: string) { if (this.vdown.has(a)) return true; for (const c of this.codes(a)) if (this.held.has(c)) return true; return false; }
  /** pressed since the previous frame (edge) */
  hit(a: string) { if (this.vedge.has(a)) return true; for (const c of this.codes(a)) if (this.edge.has(c)) return true; return false; }
  /** -1..1 on two actions (e.g. axis('left','right')) */
  axis(neg: string, pos: string) { return (this.down(pos) ? 1 : 0) - (this.down(neg) ? 1 : 0); }
  /** tests / touch: press an action for `ms` */
  tap(a: string, ms = 120) { this.vdown.add(a); this.vedge.add(a); setTimeout(() => this.vdown.delete(a), ms); }
  endFrame() { this.edge.clear(); this.vedge.clear(); }
  allCodes() { const s = new Set<string>(); for (const a of this.order) for (const c of this.codes(a)) s.add(c); return s; }
  label(a: string) { const c = this.codes(a); return c.length ? keyName(c[0]) : '—'; }
  labels(a: string) { const c = this.codes(a); return c.length ? c.map(keyName).join(' / ') : '—'; }
  name(a: string) { const d = this.actions[a]; return d ? L(d.label) : a; }

  /** assign a code to (action, slot); a code used elsewhere is swapped there. Returns what happened (for the toast). */
  assign(a: string, slot: 0 | 1, code: string | null): { swapped?: string; risky?: boolean } {
    const b = this.binds; const old = b[a][slot]; const res: { swapped?: string; risky?: boolean } = {};
    if (code) {
      for (const o of this.order) for (const s of [0, 1] as const) if ((o !== a || s !== slot) && b[o][s] === code) { b[o][s] = old; if (o !== a) res.swapped = o; }
      res.risky = RISKY.has(code);
    }
    b[a][slot] = code; this.store!.saveSettings(); return res;
  }
  reset() { this.store!.settings.binds = this.defaults(); this.store!.saveSettings(); }
  /** rebinding capture: same stack, it is simply the newest (top) handler */
  pushKeysCapture(h: KeyHandler) { return this.pushKeys(h); }
  pushKeys(h: KeyHandler) { this.handlers.push(h); return () => { const i = this.handlers.lastIndexOf(h); if (i >= 0) this.handlers.splice(i, 1); }; }
  /** deliver a key to the UI handlers (also used by tests) */
  key(code: string, e: KeyboardEvent | null = null) { for (let i = this.handlers.length - 1; i >= 0; i--) if (this.handlers[i](code, e)) return true; return false; }

  install(canvas: HTMLCanvasElement, store: Store, onLost: () => void) {
    this.canvas = canvas; this.store = store; this.onLost = onLost;
    canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'game'); canvas.style.outline = 'none';
    const down = (e: KeyboardEvent) => {
      const first = !this.held.has(e.code); this.held.add(e.code); if (first && !e.repeat) this.edge.add(e.code);
      if (this.shouldBlock(e)) { e.preventDefault(); e.stopPropagation(); }
      if (first && !e.repeat) this.key(e.code, e);
    };
    const up = (e: KeyboardEvent) => { this.held.delete(e.code); if (this.shouldBlock(e)) { e.preventDefault(); e.stopPropagation(); } };
    canvas.addEventListener('keydown', down); canvas.addEventListener('keyup', up);
    const redirect = (e: KeyboardEvent) => {
      if (document.activeElement === canvas || e.target === canvas) return;
      const t = e.target as HTMLElement | null; if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      e.preventDefault(); e.stopPropagation(); this.focus();
      canvas.dispatchEvent(new KeyboardEvent(e.type, { code: e.code, key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true }));
    };
    window.addEventListener('keydown', redirect, true); window.addEventListener('keyup', redirect, true);
    canvas.addEventListener('mousedown', (e) => {
      this.focus(); const c = 'Mouse' + e.button; if (!this.held.has(c)) this.edge.add(c); this.held.add(c);
      if (e.button === 1 || e.button > 2) e.preventDefault(); if (e.button !== 0) this.key(c, null);
    });
    const mup = (e: MouseEvent) => this.held.delete('Mouse' + e.button); window.addEventListener('mouseup', mup);
    canvas.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const lost = () => { this.held.clear(); this.vdown.clear(); this.onLost?.(); };
    window.addEventListener('blur', lost);
    document.addEventListener('visibilitychange', () => { if (document.hidden) lost(); });
    document.addEventListener('fullscreenchange', () => { const fs = !!document.fullscreenElement; if (fs) this.lockKeys(); else { this.unlockKeys(); if (this.wasFs) lost(); } this.wasFs = fs; this.focus(); });
    this.focus();
  }
  shouldBlock(e: KeyboardEvent) { if (this.capturing) return true; if ((e.ctrlKey || e.metaKey) && !/^(Shift|Control|Alt|Meta)/.test(e.code)) return false; return NAV.has(e.code) || this.allCodes().has(e.code); }
  focus() { const c = this.canvas; if (c && document.activeElement !== c) { try { c.focus({ preventScroll: true }); } catch (e) { c.focus(); } } }
  get fullscreen() { return !!document.fullscreenElement; }
  async toggleFullscreen() { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as any); } catch (e) { /* iframe without allow=fullscreen */ } }
  private lockKeys() { const kb: any = (navigator as any).keyboard; if (kb && kb.lock) kb.lock().catch(() => { /* unsupported */ }); }
  private unlockKeys() { const kb: any = (navigator as any).keyboard; if (kb && kb.unlock) try { kb.unlock(); } catch (e) { /* noop */ } }
}
export const input = new Input();

const NAMES: Record<string, [string, string]> = {
  Space: ['Пробел', 'Space'], Enter: ['Enter', 'Enter'], Escape: ['Esc', 'Esc'], Tab: ['Tab', 'Tab'], Backspace: ['Backspace', 'Backspace'],
  ShiftLeft: ['Shift', 'Shift'], ShiftRight: ['П.Shift', 'R.Shift'], ControlLeft: ['Ctrl', 'Ctrl'], ControlRight: ['П.Ctrl', 'R.Ctrl'], AltLeft: ['Alt', 'Alt'], AltRight: ['П.Alt', 'R.Alt'],
  ArrowUp: ['↑', '↑'], ArrowDown: ['↓', '↓'], ArrowLeft: ['←', '←'], ArrowRight: ['→', '→'], CapsLock: ['Caps', 'Caps'], Delete: ['Del', 'Del'], Insert: ['Ins', 'Ins'],
  Mouse0: ['ЛКМ', 'LMB'], Mouse1: ['СКМ', 'MMB'], Mouse2: ['ПКМ', 'RMB'], Mouse3: ['Мышь 4', 'Mouse 4'], Mouse4: ['Мышь 5', 'Mouse 5'],
  BracketLeft: ['[', '['], BracketRight: [']', ']'], Semicolon: [';', ';'], Quote: ["'", "'"], Comma: [',', ','], Period: ['.', '.'], Slash: ['/', '/'], Backslash: ['\\', '\\'],
  Backquote: ['`', '`'], Minus: ['-', '-'], Equal: ['=', '='], Home: ['Home', 'Home'], End: ['End', 'End'], PageUp: ['PgUp', 'PgUp'], PageDown: ['PgDn', 'PgDn'],
};
export function keyName(code: string | null): string {
  if (!code) return '—'; const n = NAMES[code]; if (n) return getLang() === 'ru' ? n[0] : n[1];
  if (code.startsWith('Key')) return code.slice(3); if (code.startsWith('Digit')) return code.slice(5); if (code.startsWith('Numpad')) return 'Num' + code.slice(6);
  return code;
}
