// Pixel UI kit for Phaser 3 games: 9-slice frames (drawn procedurally), panels, key-cap hints «[E] поговорить»,
// buttons and tooltips. Works in WebGL and Canvas renderers (9-slice = 9 plain images, no NineSlice object).
// Text is always a BitmapText at the font's NATIVE size (never scaled). Every panel registers itself for the UI review.
import type Phaser from 'phaser';

export interface KitTheme {
  font: string;            // bitmap font key (native size only)
  size: number;            // its native size
  lh: number;              // line height in px
  ink: number; inkDim: number; inkKey: number; accent: number; danger: number;
}
export type Style = 'hud' | 'window' | 'title' | 'toast' | 'label' | 'key' | 'button' | 'buttonHot' | 'tooltip' | 'paper' | 'alert';
const SL = 4, TW = 12;  // slice size / texture cell
export type Spec = { fill: string; out?: string; hi?: string; lo?: string; side?: string; stud?: string; round?: boolean; shadow?: boolean };
const SPECS: Record<Style, Spec> = {
  hud: { fill: 'rgba(16,14,22,0.86)', out: '#06050a', hi: 'rgba(120,116,130,0.55)', lo: 'rgba(0,0,0,0.5)', round: true },
  window: { fill: 'rgba(20,26,46,0.98)', out: '#06050a', hi: '#77767d', lo: '#2a2733', stud: '#c8962a', shadow: true },
  title: { fill: '#9a2a30', out: '#4a1016', hi: '#c84a44', lo: '#6a1a20' },
  toast: { fill: 'rgba(20,16,24,0.92)', out: '#06050a', hi: '#d9934a', lo: '#7a4a24', round: true },
  alert: { fill: 'rgba(60,12,18,0.94)', out: '#06050a', hi: '#e0565a', lo: '#7a1c26', round: true },
  label: { fill: 'rgba(12,10,16,0.78)', round: true },
  key: { fill: '#e8e2cc', out: '#1a1420', hi: '#fffbea', side: '#a49c86', round: true },
  button: { fill: '#211d27', out: '#06050a', hi: '#55545c', lo: '#16131b' },
  buttonHot: { fill: '#2e3a5e', out: '#06050a', hi: '#f2cd5c', lo: '#1f2844' },
  tooltip: { fill: 'rgba(244,240,226,0.97)', out: '#2a2430', lo: '#a8a090', round: true },
  paper: { fill: '#f4f0e2', out: '#7a5a3a', lo: '#d8d0b8' },
};
function draw9(g: CanvasRenderingContext2D, ox: number, s: Spec) {
  const W = TW;
  g.fillStyle = s.fill; g.fillRect(ox + 1, 1, W - 2, W - 2);
  if (s.hi) { g.fillStyle = s.hi; g.fillRect(ox + 1, 1, W - 2, 1); if (!s.side) g.fillRect(ox + 1, 1, 1, W - 2); }
  if (s.lo) { g.fillStyle = s.lo; g.fillRect(ox + 1, W - 2, W - 2, 1); g.fillRect(ox + W - 2, 1, 1, W - 2); }
  if (s.side) { g.fillStyle = s.side; g.fillRect(ox + 1, W - 3, W - 2, 2); }
  if (s.out) { g.fillStyle = s.out; g.fillRect(ox + 1, 0, W - 2, 1); g.fillRect(ox + 1, W - 1, W - 2, 1); g.fillRect(ox, 1, 1, W - 2); g.fillRect(ox + W - 1, 1, 1, W - 2); if (!s.round) { g.fillRect(ox, 0, 1, 1); g.fillRect(ox + W - 1, 0, 1, 1); g.fillRect(ox, W - 1, 1, 1); g.fillRect(ox + W - 1, W - 1, 1, 1); } }
  else if (s.round) { g.clearRect(ox, 0, 1, 1); g.clearRect(ox + W - 1, 0, 1, 1); g.clearRect(ox, W - 1, 1, 1); g.clearRect(ox + W - 1, W - 1, 1, 1); }
  if (s.round && s.out) { g.clearRect(ox, 0, 1, 1); g.clearRect(ox + W - 1, 0, 1, 1); g.clearRect(ox, W - 1, 1, 1); g.clearRect(ox + W - 1, W - 1, 1, 1); g.fillStyle = s.out; g.fillRect(ox + 1, 1, 1, 1); g.fillRect(ox + W - 2, 1, 1, 1); g.fillRect(ox + 1, W - 2, 1, 1); g.fillRect(ox + W - 2, W - 2, 1, 1); }
  if (s.stud) { g.fillStyle = s.stud; for (const [x, y] of [[1, 1], [W - 2, 1], [1, W - 2], [W - 2, W - 2]]) g.fillRect(ox + x, y, 1, 1); }
}

export let THEME: KitTheme = { font: 'px', size: 12, lh: 16, ink: 0xdcdad2, inkDim: 0x9d9ca0, inkKey: 0x2a2430, accent: 0xf2cd5c, danger: 0xe0565a };
/** generate the kit textures once per game (call from the boot/install step).
 *  `look` (optional, backward compatible): per-style overrides of the 9-slice colours, e.g. { window: { fill: '#2a2018' }, title: { fill: '#b8742c' } } */
export function installKit(scene: Phaser.Scene, theme: Partial<KitTheme> = {}, look: Partial<Record<Style, Partial<Spec>>> = {}) {
  THEME = { ...THEME, ...theme };
  for (const k of Object.keys(look) as Style[]) SPECS[k] = { ...SPECS[k], ...look[k] } as Spec;
  if (scene.textures.exists('kit9')) return;
  const names = Object.keys(SPECS) as Style[];
  const c = document.createElement('canvas'); c.width = TW * names.length; c.height = TW; const g = c.getContext('2d')!;
  names.forEach((n, i) => draw9(g, i * TW, SPECS[n]));
  const tx = scene.textures.addCanvas('kit9', c)!;
  names.forEach((n, i) => { const o = i * TW; const cut = [0, SL, TW - SL];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) tx.add(n + r + q, 0, o + cut[q], cut[r], q === 1 ? TW - 2 * SL : SL, r === 1 ? TW - 2 * SL : SL); });
  const sh = document.createElement('canvas'); sh.width = sh.height = 2; const sg = sh.getContext('2d')!; sg.fillStyle = 'rgba(6,5,10,0.35)'; sg.fillRect(0, 0, 2, 2);
  scene.textures.addCanvas('kit_shadow', sh);
}

// ------------------------------------------------------------------------------------------------ registry for review
export interface UIRect { x: number; y: number; w: number; h: number }
export interface PanelMeta { owner?: string; kind?: string; modal?: boolean }
/** every live kit panel + every rect marked with markRect(); read by the UI review hook */
export const REG = new Set<{ scene: Phaser.Scene; get: () => (UIRect & { visible: boolean; depth: number }) | null; meta: PanelMeta }>();
/** register an arbitrary drawn rect (e.g. a Graphics box) so the review sees it. Returns an unregister fn. */
export function markRect(scene: Phaser.Scene, obj: Phaser.GameObjects.GameObject, rect: UIRect | (() => UIRect | null), meta: PanelMeta = {}) {
  const e = { scene, meta, get: () => { const o: any = obj; if (!o.active && !o.scene) return null; const r = typeof rect === 'function' ? rect() : rect; if (!r) return null; return { ...r, visible: visibleDeep(o), depth: o.depth ?? 0 }; } };
  REG.add(e); const off = () => REG.delete(e); obj.once('destroy', off); return off;
}
export function visibleDeep(o: any): boolean { while (o) { if (o.visible === false || o.alpha === 0) return false; o = o.parentContainer; } return true; }

// ------------------------------------------------------------------------------------------------ panel (9 images)
export class Panel {
  parts: Phaser.GameObjects.Image[] = []; shadow?: Phaser.GameObjects.Image;
  x = 0; y = 0; w = 0; h = 0; visible = true; depth = 0;
  constructor(public scene: Phaser.Scene, public style: Style, x = 0, y = 0, w = 16, h = 16, depth = 0, public meta: PanelMeta = {}) {
    if (SPECS[style].shadow) this.shadow = scene.add.image(0, 0, 'kit_shadow').setOrigin(0, 0);
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) this.parts.push(scene.add.image(0, 0, 'kit9', style + r + q).setOrigin(0, 0));
    this.setDepth(depth); this.set(x, y, w, h);
    const e = { scene, meta, get: () => this.parts[0].scene ? { x: this.x, y: this.y, w: this.w, h: this.h, visible: this.visible && visibleDeep(this.parts[4]), depth: this.parts[4].depth } : null };
    REG.add(e); this.parts[4].once('destroy', () => REG.delete(e));
  }
  set(x: number, y: number, w: number, h: number) {
    x = Math.round(x); y = Math.round(y); w = Math.max(2 * SL, Math.round(w)); h = Math.max(2 * SL, Math.round(h));
    if (x === this.x && y === this.y && w === this.w && h === this.h) return this;
    this.x = x; this.y = y; this.w = w; this.h = h;
    const xs = [x, x + SL, x + w - SL], ys = [y, y + SL, y + h - SL], ws = [SL, w - 2 * SL, SL], hs = [SL, h - 2 * SL, SL];
    let i = 0; for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) this.parts[i++].setPosition(xs[q], ys[r]).setDisplaySize(ws[q], hs[r]);
    if (this.shadow) this.shadow.setPosition(x + 2, y + 3).setDisplaySize(w, h);
    return this;
  }
  setStyle(s: Style) { if (s === this.style) return this; this.style = s; let i = 0; for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) this.parts[i++].setFrame(s + r + q); return this; }
  setVisible(v: boolean) { this.visible = v; for (const p of this.parts) p.setVisible(v); this.shadow?.setVisible(v); return this; }
  setDepth(d: number) { this.depth = d; for (const p of this.parts) p.setDepth(d); this.shadow?.setDepth(d - 0.01); return this; }
  setAlpha(a: number) { for (const p of this.parts) p.setAlpha(a); this.shadow?.setAlpha(a); return this; }
  setScrollFactor(f: number) { for (const p of this.parts) p.setScrollFactor(f); this.shadow?.setScrollFactor(f); return this; }
  get objs(): Phaser.GameObjects.GameObject[] { return this.shadow ? [this.shadow, ...this.parts] : [...this.parts]; }
  contains(px: number, py: number) { return px >= this.x && py >= this.y && px < this.x + this.w && py < this.y + this.h; }
  destroy() { for (const o of this.objs) o.destroy(); this.parts = []; }
}

/** native-size bitmap text helper */
export function label(scene: Phaser.Scene, x: number, y: number, s: string, color = THEME.ink, depth = 0) {
  return scene.add.bitmapText(Math.round(x), Math.round(y), THEME.font, s, THEME.size).setTint(color).setDepth(depth);
}

// ------------------------------------------------------------------------------------------------ key caps + hint rows
/** a key cap: [E]. Height 15, the label is native-size text centred on the cap face */
export class KeyCap {
  panel: Panel; t: Phaser.GameObjects.BitmapText; w = 0; static H = 15;
  constructor(public scene: Phaser.Scene, public key: string, depth = 0) {
    this.panel = new Panel(scene, 'key', 0, 0, 16, KeyCap.H, depth, { kind: 'key' });
    this.t = label(scene, 0, 0, key, THEME.inkKey, depth + 0.1); this.t.setData('owner', 'key');
    this.setKey(key);
  }
  setKey(k: string) { this.key = k; this.t.setText(k); this.w = Math.max(15, this.t.width + 7); this.panel.set(this.panel.x, this.panel.y, this.w, KeyCap.H); return this; }
  at(x: number, y: number) { this.panel.set(x, y, this.w, KeyCap.H); this.t.setPosition(Math.round(x + (this.w - this.t.width) / 2), y - 2); return this; }
  setVisible(v: boolean) { this.panel.setVisible(v); this.t.setVisible(v); return this; }
  setDepth(d: number) { this.panel.setDepth(d); this.t.setDepth(d + 0.1); return this; }
  destroy() { this.panel.destroy(); this.t.destroy(); }
  get objs() { return [...this.panel.objs, this.t]; }
}
export type HintPart = string | { key: string };
/** «[E] поговорить: Лена · [B] доска»: a row of key caps and text on an optional panel. Pools its objects. */
export class HintRow {
  bg: Panel | null; caps: KeyCap[] = []; texts: Phaser.GameObjects.BitmapText[] = []; w = 0; h = 19;
  x = 0; y = 0; private sig = '';
  constructor(public scene: Phaser.Scene, public depth = 0, style: Style | null = 'hud', public color = THEME.ink, public pad = 5) {
    this.bg = style ? new Panel(scene, style, 0, 0, 16, this.h, depth, { kind: 'hint' }) : null;
  }
  /** set parts; returns the row width */
  set(parts: HintPart[]) {
    const sig = JSON.stringify(parts); if (sig === this.sig) return this.w; this.sig = sig;
    let ci = 0, ti = 0, x = this.pad;
    for (const p of parts) {
      if (typeof p === 'string') { if (!p) continue; const t = this.texts[ti] || (this.texts[ti] = label(this.scene, 0, 0, '', this.color, this.depth + 0.2)); t.setText(p).setVisible(true); (t as any).__dx = x; x += t.width + 4; ti++; }
      else { const k = this.caps[ci] || (this.caps[ci] = new KeyCap(this.scene, p.key, this.depth + 0.2)); k.setKey(p.key).setVisible(true); (k as any).__dx = x; x += k.w + 4; ci++; }
    }
    for (let i = ci; i < this.caps.length; i++) this.caps[i].setVisible(false);
    for (let i = ti; i < this.texts.length; i++) this.texts[i].setVisible(false).setText('');
    this.w = Math.max(0, x - 4 + this.pad); this.used = [ci, ti];
    this.at(this.x, this.y, true);
    return this.w;
  }
  private used: [number, number] = [0, 0];
  at(x: number, y: number, force = false) {
    x = Math.round(x); y = Math.round(y); if (!force && x === this.x && y === this.y) return this;
    this.x = x; this.y = y;
    if (this.bg) this.bg.set(x, y, this.w, this.h);
    for (let i = 0; i < this.used[0]; i++) this.caps[i].at(x + (this.caps[i] as any).__dx, y + 2);
    for (let i = 0; i < this.used[1]; i++) this.texts[i].setPosition(x + (this.texts[i] as any).__dx, y + 1);
    return this;
  }
  setVisible(v: boolean) { this.bg?.setVisible(v); for (let i = 0; i < this.caps.length; i++) this.caps[i].setVisible(v && i < this.used[0]); for (let i = 0; i < this.texts.length; i++) this.texts[i].setVisible(v && i < this.used[1]); if (!v) this.sig = ''; return this; }
  setTint(c: number) { for (const t of this.texts) t.setTint(c); return this; }
  get rect(): UIRect { return { x: this.x, y: this.y, w: this.w, h: this.h }; }
  destroy() { this.bg?.destroy(); for (const k of this.caps) k.destroy(); for (const t of this.texts) t.destroy(); }
  get objs(): Phaser.GameObjects.GameObject[] { return [...(this.bg ? this.bg.objs : []), ...this.caps.flatMap(k => k.objs), ...this.texts]; }
}

// ------------------------------------------------------------------------------------------------ button + tooltip
export function kitButton(scene: Phaser.Scene, x: number, y: number, w: number, text: string, cb: () => void, o: { depth?: number; color?: number; onHover?: () => void; onClick?: () => void } = {}) {
  const d = o.depth ?? 0, h = 18;
  const p = new Panel(scene, 'button', x, y, w, h, d, { kind: 'button' });
  const t = label(scene, 0, y + 1, text, o.color ?? THEME.ink, d + 0.2); t.setX(Math.round(x + (w - t.width) / 2));
  const draw = (hot: boolean) => { p.setStyle(hot ? 'buttonHot' : 'button'); t.setTint(hot ? 0xfff1a8 : (o.color ?? THEME.ink)); };
  const z = scene.add.zone(x + w / 2, y + h / 2, w, h).setInteractive({ useHandCursor: true }).setDepth(d + 0.3);
  z.on('pointerover', () => { draw(true); o.onHover?.(); }); z.on('pointerout', () => draw(false));
  z.on('pointerdown', (ptr: Phaser.Input.Pointer, _x: any, _y: any, ev: any) => { if (ptr.rightButtonDown()) return; ev?.stopPropagation?.(); o.onClick?.(); cb(); });
  return { objs: [...p.objs, t, z] as Phaser.GameObjects.GameObject[], draw, t, z, panel: p };
}
/** tooltip that follows a world/UI point; call show(text,x,y) each frame or hide() */
export class Tooltip {
  p: Panel; t: Phaser.GameObjects.BitmapText;
  constructor(public scene: Phaser.Scene, depth = 0) { this.p = new Panel(scene, 'tooltip', 0, 0, 16, 16, depth, { kind: 'tooltip' }); this.t = label(scene, 0, 0, '', THEME.inkKey, depth + 0.1); this.hide(); }
  show(s: string, x: number, y: number, maxW = 200) { this.t.setMaxWidth(maxW).setText(s); const w = this.t.width + 10, h = this.t.height + 4; this.p.set(x - w / 2, y - h, w, h).setVisible(true); this.t.setPosition(Math.round(x - w / 2 + 5), Math.round(y - h + 1)).setVisible(true); return { x: x - w / 2, y: y - h, w, h }; }
  hide() { this.p.setVisible(false); this.t.setVisible(false); }
  destroy() { this.p.destroy(); this.t.destroy(); }
}
