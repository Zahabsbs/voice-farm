// Optimizer kit (tools/shared/perf): profiler + auto-optimizations that must not change a single visible pixel.
//   bakeChunks()  static, always-below-characters images (baked shadows, ground decals) → RenderTexture chunks (256 px)
//   packAtlas()   single-frame procedural textures → shared atlas canvases; later setTexture(key) calls are redirected
//   Culler        static world objects outside the camera (+margin) are skipped by the renderer (cameraFilter, not
//                 `visible`, so the game's own visibility logic — layers, states — stays untouched)
//   Pool          object pool for short-lived effects (bursts, sparks)
//   Every / near  throttling helpers (update far / off-camera things every N-th frame or not at all)
//   cachedText()  BitmapText setText/setMaxWidth only when the value changed (setMaxWidth re-lays the text out every call)
//   Profiler      per-frame timings of Phaser's step/render phases, object counts → window.__perf.report()
// Switchable at boot: localStorage 'perf.off' = '1' (or ?perf=0) turns the optimizer off — the benchmark and the pixel-diff
// compare the same build with and without it (tools/shared/perf/bench.mjs, pixeldiff.mjs).
import Phaser from 'phaser';

export const perfOn = (() => { try { return !(localStorage.getItem('perf.off') === '1' || /[?&]perf=0\b/.test(location.search)); } catch (e) { return true; } })();

// ------------------------------------------------------------------------------------------------ bake into chunks
/** draw static images into RenderTexture chunks of `size` px; the originals are destroyed. The images must share one depth
 *  band under everything that moves (their mutual order is kept: by depth, then by creation). Returns the chunk RTs. */
export function bakeChunks(scene: Phaser.Scene, objs: Phaser.GameObjects.Image[], o: { size?: number; depth: number; name?: string }): Phaser.GameObjects.RenderTexture[] {
  const S = o.size ?? 256; const out: Phaser.GameObjects.RenderTexture[] = [];
  const list = objs.filter(x => x && x.active).map((x, i) => ({ x, i })).sort((a, b) => (a.x.depth - b.x.depth) || (a.i - b.i)).map(e => e.x);
  if (!list.length) return out;
  const byChunk = new Map<string, { cx: number; cy: number; objs: Phaser.GameObjects.Image[] }>();
  for (const im of list) {
    const b = im.getBounds(); const x0 = Math.floor(b.x / S), x1 = Math.floor((b.right - 0.01) / S), y0 = Math.floor(b.y / S), y1 = Math.floor((b.bottom - 0.01) / S);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) { const k = cx + ',' + cy; let c = byChunk.get(k); if (!c) byChunk.set(k, c = { cx, cy, objs: [] }); c.objs.push(im); }
  }
  for (const c of byChunk.values()) {
    const rt = scene.add.renderTexture(c.cx * S, c.cy * S, S, S).setOrigin(0, 0).setDepth(o.depth);
    rt.beginDraw();
    for (const im of c.objs) { const v = im.visible; im.setVisible(true); rt.batchDraw(im, im.x - c.cx * S, im.y - c.cy * S); im.setVisible(v); }
    rt.endDraw();
    if (o.name) rt.setName(o.name);
    out.push(rt);
  }
  for (const im of list) im.destroy();
  return out;
}

// ------------------------------------------------------------------------------------------------ atlas
const REDIRECT = new Map<string, string>();   // original key -> atlas key (frame name = original key)
let patched = false;
function patchSetTexture() {
  if (patched) return; patched = true;
  for (const C of [Phaser.GameObjects.Image, Phaser.GameObjects.Sprite] as any[]) {
    const orig = C.prototype.setTexture;
    C.prototype.setTexture = function (key: any, frame?: any, ...rest: any[]) { if (typeof key === 'string' && frame === undefined && REDIRECT.has(key)) return orig.call(this, REDIRECT.get(key), key, ...rest); return orig.call(this, key, frame, ...rest); };
  }
}
/** pack single-frame canvas/image textures (keys matching `filter`, ≤ 512 px) into atlases (≤ maxSize²), re-point every object
 *  of `scenes` that uses them, redirect later setTexture(key) / add.image(x, y, key) calls; the original textures are removed. */
export function packAtlas(game: Phaser.Game, o: { filter: (key: string) => boolean; scenes: Phaser.Scene[]; atlasKey?: string; maxSize?: number; pad?: number }) {
  const T = game.textures; const pad = o.pad ?? 2; const max = o.maxSize ?? 2048; const base = o.atlasKey ?? 'atlas';
  const items: { key: string; src: any; w: number; h: number }[] = [];
  for (const key of T.getTextureKeys()) {
    if (!o.filter(key)) continue; const t = T.get(key); if (t.frameTotal !== 1) continue;   // only the __BASE frame: single images
    const src = t.getSourceImage() as any; const w = src.width, h = src.height; if (!w || !h || w > 512 || h > 512) continue;
    items.push({ key, src, w, h });
  }
  items.sort((a, b) => b.h - a.h || b.w - a.w);
  const sheets: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; frames: { key: string; x: number; y: number; w: number; h: number }[]; x: number; y: number; row: number }[] = [];
  const newSheet = () => { const c = document.createElement('canvas'); c.width = max; c.height = max; const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; const s = { c, g, frames: [] as any[], x: pad, y: pad, row: 0 }; sheets.push(s); return s; };
  let s = newSheet();
  for (const it of items) {
    if (s.x + it.w + pad > max) { s.x = pad; s.y += s.row + pad; s.row = 0; }
    if (s.y + it.h + pad > max) { s = newSheet(); }
    s.g.drawImage(it.src, s.x, s.y); s.frames.push({ key: it.key, x: s.x, y: s.y, w: it.w, h: it.h }); s.x += it.w + pad; s.row = Math.max(s.row, it.h);
  }
  sheets.forEach((sh, i) => {
    const usedH = Math.min(max, sh.y + sh.row + pad); let cv = sh.c;
    if (usedH < max) { const c2 = document.createElement('canvas'); c2.width = max; c2.height = usedH; c2.getContext('2d')!.drawImage(sh.c, 0, 0); cv = c2; }
    const ak = base + i; if (T.exists(ak)) T.remove(ak);
    const tex = T.addCanvas(ak, cv)!; for (const f of sh.frames) { tex.add(f.key, 0, f.x, f.y, f.w, f.h); REDIRECT.set(f.key, ak); }
  });
  patchSetTexture();
  let moved = 0;
  const visit = (list: any[]) => { for (const ob of list) { if (ob.list) visit(ob.list); const k = ob.texture && ob.texture.key; if (k && REDIRECT.has(k) && ob.frame && ob.frame.name === '__BASE') { const ox = ob.originX, oy = ob.originY, dw = ob.displayWidth, dh = ob.displayHeight; ob.setTexture(REDIRECT.get(k), k); ob.setOrigin(ox, oy); if (ob.displayWidth !== dw || ob.displayHeight !== dh) ob.setDisplaySize(dw, dh); moved++; } } };
  for (const sc of o.scenes) visit(sc.children.list as any[]);
  for (const it of items) T.remove(it.key);
  return { textures: items.length, sheets: sheets.length, moved };
}

// ------------------------------------------------------------------------------------------------ culling
interface CullItem { o: any; x: number; y: number; w: number; h: number; out: boolean }
export class Culler {
  items: CullItem[] = []; culled = 0; private lx = NaN; private ly = NaN; private lw = 0; private lh = 0;
  constructor(public cam: Phaser.Cameras.Scene2D.Camera, public margin = 48) {}
  /** register a static world object (its bounds are taken now; small sways must stay inside `margin`) */
  add(o: any) { if (!o || !o.getBounds) return o; const b = o.getBounds(); this.items.push({ o, x: b.x, y: b.y, w: b.width, h: b.height, out: false }); return o; }
  update(force = false) {
    const v = this.cam.worldView; if (!force && v.x === this.lx && v.y === this.ly && v.width === this.lw && v.height === this.lh) return;
    this.lx = v.x; this.ly = v.y; this.lw = v.width; this.lh = v.height;
    const m = this.margin, x0 = v.x - m, y0 = v.y - m, x1 = v.right + m, y1 = v.bottom + m; const id = this.cam.id; let n = 0;
    for (const it of this.items) {
      if (!it.o.active) continue;
      const out = it.x > x1 || it.x + it.w < x0 || it.y > y1 || it.y + it.h < y0;
      if (out !== it.out) { it.out = out; it.o.cameraFilter = out ? (it.o.cameraFilter | id) : (it.o.cameraFilter & ~id); }
      if (out) n++;
    }
    this.culled = n;
  }
  disable() { for (const it of this.items) if (it.out) { it.out = false; it.o.cameraFilter &= ~this.cam.id; } this.items = []; }
}

// ------------------------------------------------------------------------------------------------ pools, throttles, text
export class Pool<T> {
  free: T[] = []; made = 0; reused = 0;
  constructor(private make: () => T, private reset: (t: T) => void = () => {}) {}
  get(): T { const t = this.free.pop(); if (t) { this.reused++; return t; } this.made++; return this.make(); }
  put(t: T) { this.reset(t); this.free.push(t); }
}
/** true every n-th tick for a given id (the id offsets the phase, so the work is spread over frames) */
export class Every { private f = 0; constructor(public n: number) {} tick() { this.f++; } is(id = 0) { return this.n <= 1 || (this.f + id) % this.n === 0; } }
/** is a world point within the camera view (+margin)? */
export const near = (cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number, m = 64) => { const v = cam.worldView; return x > v.x - m && x < v.right + m && y > v.y - m && y < v.bottom + m + 32; };
/** set BitmapText text / max width only when changed */
export function cachedText(t: Phaser.GameObjects.BitmapText, s: string, maxW?: number) {
  const a: any = t; if (maxW !== undefined && a.__mw !== maxW) { a.__mw = maxW; t.setMaxWidth(maxW); a.__s = undefined; }
  if (a.__s !== s) { a.__s = s; t.setText(s); } return t;
}

// ------------------------------------------------------------------------------------------------ profiler
export class Profiler {
  acc: Record<string, number[]> = {}; frames = 0;
  constructor(public game: Phaser.Game) {
    const E = game.events; let last = 0;
    for (const p of ['prestep', 'step', 'poststep', 'prerender', 'postrender']) E.on(p, () => { const n = performance.now(); if (p === 'prestep') { last = n; return; } (this.acc[p] = this.acc[p] || []).push(n - last); if (this.acc[p].length > 300) this.acc[p].shift(); last = n; });
    E.on('postrender', () => { this.frames++; });
    (window as any).__perf = this;
  }
  /** avg ms per phase over the last ~300 frames + object / texture counts */
  report(extra: Record<string, any> = {}) {
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
    const out: Record<string, any> = { on: perfOn };
    for (const k of Object.keys(this.acc)) out[k] = +avg(this.acc[k]).toFixed(3);
    out.objects = this.game.scene.getScenes(true).reduce((s, sc) => s + sc.children.list.length, 0);
    out.textures = this.game.textures.getTextureKeys().length;
    return { ...out, ...extra };
  }
}
