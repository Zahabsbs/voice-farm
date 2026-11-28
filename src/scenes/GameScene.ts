// Voice Farm 2.0 — открытый мир на весь экран. Всё, что видно, запечено Кузницей 2.5D (tools/art/world25.ts),
// земля — автотайлер кита. Меню, настройки, клавиши, пауза, сохранения — из стартера.
import Phaser from 'phaser';
import { GameBase, input, audio } from '@shared/starter/runtime';
import { Ambient, installDaylight } from '@shared/fx/daylight';
import { atlas } from '@shared/forge/vol';
import { toCanvas } from '@shared/forge/core';
import { rig } from '@shared/forge/rig25';
import { State, load, newSave, CROPS, CROP_ORDER, stage, ripe, nextDay, DAY_END, SEC_PER_HOUR, SELL, ITEM_NAME, type Made } from '../sim/sim';
import { QuarryWorld } from './quarry';
import { Powers } from './powers';
import { QW, QH } from '../world/quarry';
import { makeWorld, terrainAt, TS, MW, MH, T, type WorldMap } from '../world/map';
import { paintWorld } from '../world/terrain';
import { MAN, key as K, dirFrame } from '../gfx/art';
import { bakeModel } from '../ai/recipe25';
import { create, type Creation } from '../ai/ai';
import { openMake } from '../ui/make';
import { openSettings } from '../ui/settings';
import { openShop, priceOf, nameOf, iconOf } from '../ui/shop';
import { openCmd } from '../ui/cmd';
import { tgCorner } from '../ui/style';
import { openForge } from '../ui/forge';
import { mp, mpName, type MPState } from '../net/mp';

export type Mode = 'idle' | 'walk' | 'slash' | 'pickup' | 'bite';
export interface Actor { peer?: boolean; base: string; spr: Phaser.GameObjects.Sprite; x: number; y: number; dir: number; mode: Mode; lock: number; sp: number; spd?: number;
  ai?: 'pen' | 'coop' | 'follow' | 'wander' | 'sit' | 'fly'; tx?: number; ty?: number; wait: number; home?: { x0: number; y0: number; x1: number; y1: number }; hop?: boolean; z?: number; tag?: string; name?: string; made?: Made; daily?: number }
const DIRV = [[0, 1], [-1, 0], [0, -1], [1, 0]];
const dirOf = (dx: number, dy: number) => (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : dy < 0 ? 2 : 0);

/** форма препятствия по виду объекта: у дерева — только ствол, у дома — фундамент, у забора — тонкая планка */
export function solidFor(k: string, x: number, y: number, foot: number) {
  const S = (rx: number, ry: number, oy = 0) => ({ x, y: y - 1 + oy, rx, ry });
  if (/^(tree|pine|birch)/.test(k)) return S(3.5, 2.2);
  if (/^bush/.test(k)) return S(4.5, 2.5);
  if (/farmhouse|barn|shop|cottage/.test(k)) return S(foot * 1.25, foot * 0.55, -foot * 0.15);
  if (k === 'silo') return S(11, 6); if (k === 'well') return S(9, 5); if (k === 'cave') return S(30, 9, -4);
  if (k === 'fence_h') return S(9, 2); if (k === 'fence_v') return S(2, 9);
  if (k === 'rock_l') return S(11, 5); if (k === 'rock_m') return S(7, 3.5); if (k === 'log') return S(10, 3); if (k === 'stump') return S(3.5, 2.5);
  if (/haybale|trough|bench/.test(k)) return S(8, 3.5); if (/barrel|crate/.test(k)) return S(4.5, 3);
  return S(Math.max(2, foot * 0.4), Math.max(1.5, foot * 0.25));
}
/** первый кадр текстуры Phaser как маленький холст (иконки созданного в инвентаре) */
function iconCanvasTex(scene: Phaser.Scene, k: string) { const m = MAN[k]; const src = scene.textures.get(k).getSourceImage() as HTMLCanvasElement; const c = document.createElement('canvas'); c.width = c.height = 44; const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; const sc = Math.min(44 / m.fw, 44 / m.fh) * 1.3; g.drawImage(src, 0, 0, m.fw, m.fh, (44 - m.fw * sc) / 2, 44 - m.fh * sc, m.fw * sc, m.fh * sc); return c; }
/** превью созданного: 4 стороны в ряд, на траве */
export function previewCanvas(c: Creation) {
  const made = bakeModel(rig.style(), c.model, { dirs: 4 }); const b = made.walk || made.dirs; const at = atlas(b, 8), img = toCanvas(at.image) as HTMLCanvasElement; const per = b.per || 1, n = at.meta.count / per;
  const k = Math.max(1, Math.min(4, Math.floor(110 / at.meta.frameHeight * 1.0) || 1)); const W = n * (at.meta.frameWidth * k + 8), H = at.meta.frameHeight * k;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.style.maxWidth = '100%'; cv.style.imageRendering = 'pixelated'; const g = cv.getContext('2d')!; g.imageSmoothingEnabled = false;
  for (let d = 0; d < n; d++) { const i = d * per; g.drawImage(img, (i % at.meta.cols) * at.meta.frameWidth, Math.floor(i / at.meta.cols) * at.meta.frameHeight, at.meta.frameWidth, at.meta.frameHeight, d * (at.meta.frameWidth * k + 8), 0, at.meta.frameWidth * k, at.meta.frameHeight * k); }
  return cv;
}
export class GameScene extends GameBase {
  s!: State; W!: WorldMap; hero!: Actor; actors: Actor[] = []; solids: { x: number; y: number; rx: number; ry: number }[] = []; crops = new Map<string, Phaser.GameObjects.Sprite>(); wet = new Map<string, Phaser.GameObjects.Rectangle>();
    amb!: Ambient; shade!: Phaser.GameObjects.Rectangle; lamps: Phaser.GameObjects.Image[] = []; private acc = 0; busy = false; 
  q = new QuarryWorld(this); pw = new Powers(this); burnT = 0; slowT = 0; inv = 0; private regT = 0;
  constructor() { super('Game'); }

  create() {
    this.s = load(this.save) || newSave(); this.q = new QuarryWorld(this); this.pw = new Powers(this);
    installDaylight(this); tgCorner(false);
    this.shade = this.add.rectangle(0, 0, 10, 10, 0x1a2050, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(95000).setBlendMode(Phaser.BlendModes.MULTIPLY);
    this.amb = new Ambient(this, 40);
    mp.attach({ spawnPeer: (id, st) => this.peerSpawn(id, st), movePeer: (id, st) => this.peerMove(id, st), removePeer: (id) => this.peerRemove(id), say: (t) => this.say(t),
      self: () => ({ x: Math.round(this.hero.x), y: Math.round(this.hero.y), d: this.hero.dir, w: this.hero.mode === 'walk' ? 1 : 0, l: this.s.loc, n: mpName.get(), a: this.atkN }),
      gotHit: (from, dmg, x, y, fx) => this.pvpHurt(from, dmg, x, y, fx) });
    this.build(this.s.loc);
    this.buildHud(); this.onResize(); this.sync(0);
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => this.onKey(e));
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { if (p.leftButtonDown() && !this.busy && !this.app.paused && !(this.scene.get('Hud') as any)?.hit?.(p)) { const d = Math.atan2(p.worldY - this.hero.y + 8, p.worldX - this.hero.x); this.hero.dir = Math.abs(Math.cos(d)) > Math.abs(Math.sin(d)) ? (Math.cos(d) < 0 ? 1 : 3) : Math.sin(d) < 0 ? 2 : 0; const t = this.target(); if (t && t.kind !== 'hit' && Math.hypot(p.worldX - this.hero.x, p.worldY - this.hero.y) < 40) t.run(); else this.strike(); } });
    if (this.s.t === 0) this.time.delayedCall(600, () => this.say('Добро пожаловать! T — создать что угодно с ИИ.'));
  }
  /** собрать локацию заново: ферма или каменоломня */
  build(loc: 'farm' | 'quarry') { this.buildLoc(loc); for (const [id, st] of mp.peers) this.peerSpawn(id, st); }
  private buildLoc(loc: 'farm' | 'quarry') {
    for (const o of [...this.children.list]) if (o !== this.shade) o.destroy(); this.peerA.clear();
    this.tweens.killAll(); this.amb.setMode('off'); this.actors = []; this.solids = []; this.crops.clear(); this.wet.clear(); this.lamps = []; this.q.destroy();
    this.s.loc = loc; const cam = this.cameras.main;
    if (loc === 'quarry') {
      this.q.build(); const [x, y] = this.q.entry(); if (!(this.s.x > 0 && this.s.x < QW * TS && this.s.y < QH * TS && !this.q.blocked(this.s.x, this.s.y))) { this.s.x = x; this.s.y = y; }
      this.hero = this.actor(this.pw.weapon() ? 'hero' : 'heropick', this.s.x, this.s.y, 3); this.hero.sp = 74;
      for (const m of this.s.made) if (m.c.kind === 'weapon' || m.c.kind === 'ability') this.spawnMade(m, false);
      this.pw.attach();
      cam.setBounds(0, 0, QW * TS, QH * TS); cam.startFollow(this.hero.spr, true, 0.14, 0.14); cam.setRoundPixels(true); this.amb.setMode('motes');
      for (const m of this.s.made) if (m.c.move === 'follow') this.spawnMade({ ...m, x: this.s.x + 20, y: this.s.y + 8 }, false);
      return;
    }
    this.buildFarm(); this.pw.attach(); cam.setBounds(0, 0, MW * TS, MH * TS); cam.startFollow(this.hero.spr, true, 0.12, 0.12); cam.setRoundPixels(true); this.amb.setMode('leaves');
  }
  // ---------- мультиплеер: другие игроки — «призраки» героя с именем; мир у каждого свой
  peerA = new Map<string, { a: Actor; tag: Phaser.GameObjects.BitmapText; tx: number; ty: number; w: number; an: number; lock: number }>();
  atkN = 0; private koT = 0;
  /** оружие, кулаки, взрывы и снаряды задевают других игроков; возвращает, попали ли */
  hitPeers(x: number, y: number, r: number, dmg: number, fx: string[] = [], max = 9): boolean {
    let n = 0; for (const [id, p] of this.peerA) { if (n >= max) break; if (Math.hypot(p.a.x - x, p.a.y - 6 - y) > r) continue; n++;
      mp.hit(id, dmg, this.hero.x, this.hero.y, fx); p.a.spr.setTintFill(0xff6a5a); this.time.delayedCall(90, () => p.a.spr.active && p.a.spr.setTint(0xd8e8ff)); this.float(p.a.x, p.a.y - 36, '-' + Math.round(dmg), 0xffd27a); }
    return n > 0;
  }
  private pvpHurt(from: string, dmg: number, x: number, y: number, fx: string[]) {
    if (this.koT > 0 || this.busy) return; this.regT = -4; // после удара от игрока здоровье 4 с не восстанавливается
    if (dmg >= this.s.hp) { // нокаут без потери добычи (обычный обморок в шахте отнимает половину руды — тут это нечестно)
      this.koT = 3; this.s.hp = 100; this.say(`${from} тебя вырубил! Очнулся у дома.`); mp.chat(`${mpName.get()} в нокауте`); this.cameras.main.flash(250, 255, 120, 100);
      if (this.s.loc === 'quarry') this.travel('farm'); else { this.hero.x = 49 * TS + 8; this.hero.y = 35 * TS + 10; } return; }
    this.inv = 0; this.hurt(dmg, x, y);
    if (fx.includes('freeze')) this.slowT = Math.max(this.slowT, 2); if (fx.includes('burn')) this.burnT = Math.max(this.burnT, 2);
  }

  private peerSpawn(id: string, st: MPState) {
    if (st.l !== this.s.loc || this.peerA.has(id) || !this.hero) return;
    const a = this.actor('hero', st.x, st.y, st.d); a.sp = 78; a.ai = undefined; a.spr.setTint(0xd8e8ff); a.peer = true;
    const tag = this.add.bitmapText(st.x, st.y - 34, 'px', st.n, 12).setOrigin(0.5, 1).setTint(0xbfe0ff).setDepth(96000);
    this.peerA.set(id, { a, tag, tx: st.x, ty: st.y, w: st.w, an: st.a, lock: 0 });
  }
  private peerMove(id: string, st: MPState) {
    const p = this.peerA.get(id); if (st.l !== this.s.loc) { if (p) this.peerRemove(id); return; }
    if (!p) { this.peerSpawn(id, st); return; } p.tx = st.x; p.ty = st.y; p.w = st.w; p.a.dir = st.d; p.tag.setText(st.n);
    if (st.a !== p.an) { p.an = st.a; const m = MAN[K('heroslash')]; if (m) { p.lock = m.per / (m.fps || 10); this.play(p.a, 'slash', true); } }
  }
  private peerRemove(id: string) { const p = this.peerA.get(id); if (!p) return; p.a.spr.destroy(); p.tag.destroy(); this.actors = this.actors.filter((a) => a !== p.a); this.peerA.delete(id); }
  private peerTick(dt: number) {
    mp.tick(dt); if (this.koT > 0) this.koT -= dt;
    for (const p of this.peerA.values()) { const dx = p.tx - p.a.x, dy = p.ty - p.a.y, d = Math.hypot(dx, dy);
      if (d > 200) { p.a.x = p.tx; p.a.y = p.ty; } else if (d > 0.5) { const k = Math.min(1, dt * 10); p.a.x += dx * k; p.a.y += dy * k; }
      if (p.lock > 0) p.lock -= dt; else this.play(p.a, p.w || d > 2 ? 'walk' : 'idle'); p.tag.setPosition(Math.round(p.a.x), Math.round(p.a.y) - 34); }
  }
  travel(loc: 'farm' | 'quarry') {
    if (this.busy) return; this.busy = true; const cam = this.cameras.main; cam.fadeOut(400, 8, 6, 14);
    cam.once('camerafadeoutcomplete', () => { if (loc === 'farm') { this.s.x = 56 * TS + 8; this.s.y = 74 * TS + 2; } else { this.s.x = -1; } this.build(loc); this.busy = false; cam.fadeIn(500, 8, 6, 14);
      this.say(loc === 'quarry' ? 'Каменоломня. Бей камни и монстров: E, Пробел или клик.' : 'Снова на ферме.'); this.app.saveNow(); });
  }
  private buildFarm() {
    this.W = makeWorld(7);
    if (!this.textures.exists('ground')) this.textures.addCanvas('ground', paintWorld(this.W).canvas);
    this.add.image(0, 0, 'ground').setOrigin(0, 0).setDepth(-100000);
    this.water();
    for (const o of this.W.objs) this.prop(o.k, o.x, o.y, o.solid || 0, o.flip, o.tag);
    for (const o of this.W.objs.filter((o) => o.k === 'lamp')) this.lamps.push(this.add.image(o.x, o.y - 26, 'glow').setBlendMode(Phaser.BlendModes.ADD).setTint(0xffc870).setScale(1.6).setDepth(90000).setAlpha(0));
    for (const k of Object.keys(this.s.plots)) this.drawPlot(k);
    this.hero = this.actor('hero', this.s.x, this.s.y, 0); this.hero.sp = 78;
    const P = this.W.pen, rp = () => ({ x: (P.x0 + 1.5 + Math.random() * (P.x1 - P.x0 - 3)) * TS, y: (P.y0 + 1.5 + Math.random() * (P.y1 - P.y0 - 3)) * TS });
    const pen = { x0: (P.x0 + 1) * TS, y0: (P.y0 + 1) * TS, x1: (P.x1 - 0.5) * TS, y1: (P.y1 - 0.5) * TS };
    for (const [b, n] of [['cow', 3], ['sheep', 3], ['pig', 2]] as const) for (let i = 0; i < n; i++) { const p = rp(); const a = this.actor(b, p.x, p.y, Math.floor(Math.random() * 4)); a.ai = 'pen'; a.home = pen; a.sp = 14; a.tag = b; }
    const coop = { x0: 55 * TS, y0: 39 * TS, x1: 60 * TS, y1: 44 * TS };
    for (let i = 0; i < 5; i++) { const a = this.actor('chicken', coop.x0 + Math.random() * 70, coop.y0 + Math.random() * 60, Math.floor(Math.random() * 4)); a.ai = 'coop'; a.home = coop; a.sp = 18; a.hop = true; a.tag = 'chicken'; }
    const dog = this.actor('dog', this.s.x + 20, this.s.y + 6, 0); dog.ai = 'follow'; dog.sp = 70; dog.tag = 'dog';
    const cat = this.actor('cat', 47 * TS, 35 * TS, 0); cat.ai = 'sit'; cat.tag = 'cat';
    const smith = this.actor('smith', 41 * TS, 23 * TS, 0); smith.ai = 'wander'; smith.home = { x0: 34 * TS, y0: 21 * TS, x1: 46 * TS, y1: 24 * TS }; smith.sp = 22; smith.name = 'Кузнец Ефим';
    const girl = this.actor('girl', 33 * TS, 23 * TS, 0); girl.ai = 'wander'; girl.home = { x0: 28 * TS, y0: 22 * TS, x1: 38 * TS, y1: 26 * TS }; girl.sp = 26; girl.name = 'Соня';
    for (const [k, n] of Object.entries((this.s as any).extra || {})) for (let i = 0; i < (n as number); i++) this.spawnAnimal(k);
    for (const m of this.s.made) this.spawnMade(m, false);
  }

  // ---------- мир
  private water() { // блики на воде: несколько мерцающих искр поверх пруда
    for (let i = 0; i < 18; i++) { const a = Math.random() * 6.28, r = Math.random(); const x = (30 + Math.cos(a) * 5.5 * r) * TS, y = (40 + Math.sin(a) * 3.8 * r) * TS;
      const s = this.add.image(x, y, 'glow').setScale(0.08, 0.03).setTint(0xdff4ff).setBlendMode(Phaser.BlendModes.ADD).setDepth(-99000).setAlpha(0);
      this.tweens.add({ targets: s, alpha: 0.9, duration: 700 + Math.random() * 900, yoyo: true, repeat: -1, delay: Math.random() * 2000 }); }
  }
  private prop(k: string, x: number, y: number, solid: number, flip?: boolean, tag?: string) {
    const kk = K(k), m = MAN[kk]; if (!m) return null;
    const fl = !!flip && !/fence|farmhouse|barn|shop|cottage|silo|well|cave|signpost|mailbox|lamp/.test(k);
    // отражённый спрайт с несимметричным якорем: якорь тоже отражаем, иначе дерево «уезжает» от своего ствола и коллизии
    const s = this.add.sprite(x, y, kk, dirFrame(kk, 0)).setOrigin(fl ? 1 - m.ox : m.ox, m.oy).setDepth(y).setFlipX(fl);
    if (solid) this.solids.push(solidFor(k, x, y, m.foot));
    if (k.startsWith('tree') || k.startsWith('pine') || k === 'birch') { this.tweens.add({ targets: s, angle: { from: -0.6, to: 0.6 }, duration: 2400 + Math.random() * 1600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: Math.random() * 2000 }); }
    if (tag) (s as any).tag = tag;
    return s;
  }
  newActor(base: string, x: number, y: number, dir: number) { return this.actor(base, x, y, dir); }
  playMode(a: Actor, m: Mode, force = false) { this.play(a, m, force); }
  moveActorPub(a: Actor, dx: number, dy: number, dt: number) { return this.moveActor(a, dx, dy, dt); }
  private actor(base: string, x: number, y: number, dir: number): Actor {
    const idle = MAN[K(base + 'idle')] ? K(base + 'idle') : K(base); const m = MAN[idle];
    const spr = this.add.sprite(x, y, idle, 0).setOrigin(m.ox, m.oy).setDepth(y);
    const a: Actor = { base, spr, x, y, dir, mode: 'idle', lock: 0, sp: 30, wait: 1 + Math.random() * 3 };
    this.actors.push(a); this.play(a, 'idle', true); return a;
  }
  private play(a: Actor, mode: Mode, force = false) {
    if (!force && a.mode === mode && a.spr.anims.isPlaying) { const cur = a.spr.anims.currentAnim?.key; if (cur?.endsWith('_' + a.dir)) return; }
    a.mode = mode; const k = K(a.base + mode);
    if (MAN[k] && MAN[k].per > 1) { const m = MAN[k]; a.spr.setTexture(k).setOrigin(m.ox, m.oy); a.spr.play(`${k}_${a.dir}`, true); return; }
    const st = MAN[K(a.base + 'idle')] ? K(a.base + 'idle') : K(a.base); const m = MAN[st];
    if (m.per > 1) { a.spr.setTexture(st).setOrigin(m.ox, m.oy); a.spr.play(`${st}_${a.dir}`, true); } else { a.spr.anims.stop(); a.spr.setTexture(st, dirFrame(st, a.dir)).setOrigin(m.ox, m.oy); }
  }
  blocked(x: number, y: number, r = 4) {
    if (this.s.loc === 'quarry') { if (this.q.blocked(x, y, r)) return true; for (const s of this.solids) { const dx = (x - s.x) / (s.rx + r), dy = (y - s.y) / (s.ry + r * 0.6); if (dx * dx + dy * dy < 1) return true; } return false; }
    if (x < 8 || y < 8 || x > MW * TS - 8 || y > MH * TS - 8) return true;
    if (terrainAt(this.W, x, y) === T.WATER) return true;
    for (const s of this.solids) { const dx = (x - s.x) / (s.rx + r), dy = (y - s.y) / (s.ry + r * 0.6); if (dx * dx + dy * dy < 1) return true; }
    return false;
  }
  private moveActor(a: Actor, dx: number, dy: number, dt: number) {
    const l = Math.hypot(dx, dy); if (!l) return false; const v = a.sp * dt * (a.spd ?? 1) * (a === this.hero && this.slowT > 0 ? 0.55 : 1); const nx = a.x + dx / l * v, ny = a.y + dy / l * v; let moved = false;
    if (!this.blocked(nx, a.y)) { a.x = nx; moved = true; } if (!this.blocked(a.x, ny)) { a.y = ny; moved = true; }
    a.dir = dirOf(dx, dy); return moved;
  }

  // ---------- кадр
  update(_t: number, dms: number) {
    const dt = Math.min(0.05, dms / 1000); const s = this.s; if (this.busy) return;
    s.t += dt; s.hour += dt / SEC_PER_HOUR; if (s.hour >= DAY_END) this.sleep(true);
    const h = this.hero; h.lock = Math.max(0, h.lock - dt);
    const dx = input.axis('left', 'right'), dy = input.axis('up', 'down');
    if (h.lock <= 0) { if (dx || dy) { this.moveActor(h, dx, dy, dt); this.play(h, 'walk'); } else this.play(h, 'idle'); }
    const typing = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName || ''); if (typing) input.held.clear();
    if (!typing) { if (input.hit('act')) this.act(); else this.keys(); }
    this.pw.update(dt);
    if (s.loc === 'quarry') { this.q.update(dt); if (dx < 0 && h.x < (this.q.M.entry[0] + 0.6) * TS) this.travel('farm'); } else this.farmNight(dt);
    this.separate();
    this.inv = Math.max(0, this.inv - dt); if (this.slowT > 0) this.slowT -= dt;
    if (this.burnT > 0) { this.burnT -= dt; this.regT += dt; if (this.regT > 0.6) { this.regT = 0; s.hp = Math.max(1, s.hp - 1); } }
    else if (s.hp < 100 && this.inv <= 0) { this.regT += dt; if (this.regT > (s.loc === 'quarry' ? 1.4 : 0.25)) { this.regT = 0; s.hp++; } }
    for (const a of this.actors) if (a !== h && a.ai) this.think(a, dt);
    for (const a of this.actors) { const bob = a.hop && a.mode === 'walk' ? -Math.abs(Math.sin(s.t * 14 + a.x)) * 2 : 0; const fly = a.ai === 'fly' ? -22 + Math.sin(s.t * 1.6 + a.x) * 3 : 0;
      a.spr.setPosition(Math.round(a.x), Math.round(a.y + bob + fly)).setDepth(a.y + (a.ai === 'fly' ? 400 : 0)); }
    s.x = h.x; s.y = h.y;
    this.peerTick(dt);
    this.amb.update(dms, this.time.now); this.sync(dt);
  }
  private think(a: Actor, dt: number) {
    a.wait -= dt;
    if (a.ai === 'follow') { const d = Math.hypot(this.hero.x - a.x, this.hero.y - a.y); if (d > 34) { if (this.moveActor(a, this.hero.x - a.x, this.hero.y - a.y, dt)) this.play(a, 'walk'); if (d > 260) { a.x = this.hero.x + 10; a.y = this.hero.y + 10; } } else this.play(a, 'idle'); return; }
    if (a.ai === 'sit' || !a.ai) { if (a.wait < 0) { a.wait = 3 + Math.random() * 5; a.dir = Math.floor(Math.random() * 4); this.play(a, 'idle', true); } return; }
    if (a.tx == null) { if (a.wait > 0) { this.play(a, 'idle'); return; }
      const H = a.home || { x0: a.x - 80, y0: a.y - 60, x1: a.x + 80, y1: a.y + 60 }; a.tx = H.x0 + Math.random() * (H.x1 - H.x0); a.ty = H.y0 + Math.random() * (H.y1 - H.y0); }
    const ddx = a.tx! - a.x, ddy = a.ty! - a.y, d = Math.hypot(ddx, ddy);
    if (d < 3 || a.wait < -8) { a.tx = undefined; a.wait = 1.5 + Math.random() * 4.5; this.play(a, 'idle'); return; }
    if (a.ai === 'fly') { a.x += ddx / d * a.sp * dt; a.y += ddy / d * a.sp * dt; a.dir = dirOf(ddx, ddy); this.play(a, 'walk'); return; }
    if (this.moveActor(a, ddx, ddy, dt)) this.play(a, 'walk'); else { a.tx = undefined; a.wait = 0.5; }
  }

  /** звери и созданные существа не залезают друг в друга: мягкое расталкивание */
  private separate() {
    const L = this.actors.filter((a) => a.ai !== 'fly' && a.spr.active); const rad = (a: Actor) => (a === this.hero ? 6 : Math.max(6, Math.min(15, (MAN[K(a.base + 'idle')] || MAN[K(a.base)])?.foot * 0.55 || 7)));
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const a = L[i], b = L[j]; const dx = b.x - a.x, dy = (b.y - a.y) * 1.6, d = Math.hypot(dx, dy), r = rad(a) + rad(b); if (d >= r || d === 0) continue;
      const push = (r - d) * 0.5, ux = dx / d, uy = dy / d / 1.6; const mv = (o: Actor, k: number) => { const nx = o.x + ux * push * k, ny = o.y + uy * push * k; if (!this.blocked(nx, ny, 3)) { o.x = nx; o.y = ny; } };
      if (a === this.hero) mv(b, 2); else if (b === this.hero) mv(a, -2); else { mv(a, -1); mv(b, 1); } }
  }
  // ---------- ночь на ферме: крысы лезут к грядкам (как в 1.x)
  private ratT = 0; private warned = false;
  private farmNight(dt: number) {
    const s = this.s, night = s.hour >= 21 || s.hour < 5, rats = this.q.mobs.filter((m) => !m.dead);
    if (night && rats.length < 3 + Math.floor(s.day / 4) && Object.keys(s.plots).length) { this.ratT += dt; if (this.ratT > 9) { this.ratT = 0; const sp = [[36, 32], [60, 52], [44, 52], [64, 30]][Math.floor(Math.random() * 4)]; const m = this.q.addMob('rat', sp[0] * TS, sp[1] * TS); m.a.ai = undefined; if (!this.warned) { this.warned = true; this.say('Ночь! Крысы лезут к грядкам. Бей их: Пробел или клик.'); } } }
    if (!night) this.warned = false;
    for (const m of rats) { const a = m.a; m.inv -= dt; m.cd -= dt;
      if (Math.abs(m.vx) + Math.abs(m.vy) > 2) { const nx = a.x + m.vx * dt, ny = a.y + m.vy * dt; if (!this.blocked(nx, a.y, 3)) a.x = nx; if (!this.blocked(a.x, ny, 3)) a.y = ny; m.vx *= 0.85; m.vy *= 0.85; }
      const flee = !night || m.hp < m.max;
      if (flee) { const dx = a.x - this.hero.x, dy = a.y - this.hero.y; if (this.moveActor(a, dx || 1, dy, dt)) this.play(a, 'walk'); if (!night && (a.x < 120 || a.y > MH * TS - 120 || Math.hypot(dx, dy) > 300)) { m.dead = true; a.spr.destroy(); this.actors = this.actors.filter((o) => o !== a); } continue; }
      const keys = Object.keys(s.plots); if (!keys.length) continue; let tk = (m as any).tk as string; if (!tk || !s.plots[tk]) { tk = keys[Math.floor(Math.random() * keys.length)]; (m as any).tk = tk; (m as any).eat = 0; }
      const [px, py] = tk.split(',').map(Number), tx = px * TS + 8, ty = py * TS + 10, d = Math.hypot(tx - a.x, ty - a.y);
      if (d > 5) { this.moveActor(a, tx - a.x, ty - a.y, dt); this.play(a, 'walk'); }
      else { this.play(a, 'idle'); (m as any).eat += dt; if ((m as any).eat > 3) { (m as any).eat = 0; const p = s.plots[tk]; if (p) { if (p.grow > 0) p.grow--; else delete s.plots[tk]; this.drawPlot(tk); this.float(tx, ty - 20, 'хрум!', 0xff9a7a); } (m as any).tk = null; } }
    }
    this.q.mobs = this.q.mobs.filter((m) => !m.dead);
  }
  // ---------- действие
  private front(): [number, number] { const d = DIRV[this.hero.dir]; return [Math.floor((this.hero.x + d[0] * 12) / TS), Math.floor((this.hero.y - 4 + d[1] * 12) / TS)]; }
  target(): { kind: string; text: string; run: () => void } | null {
    const h = this.hero, s = this.s;
    if (s.loc === 'quarry') { const [ex, ey] = this.q.exitPos(); return Math.hypot(h.x - ex, h.y - ey) < 30 ? { kind: 'exit', text: 'выйти на ферму', run: () => this.travel('farm') } : null; }
    for (const a of this.actors) if (a !== h && a.tag && Math.hypot(a.x - h.x, a.y - h.y) < 22) {
      const prod = a.tag === 'cow' ? 'milk' : a.tag === 'chicken' ? 'egg' : a.tag === 'sheep' ? 'wool' : null;
      const ready = prod && a.daily !== s.day;
      return { kind: 'animal', text: ready ? `${prod === 'milk' ? 'подоить' : prod === 'egg' ? 'забрать яйцо' : 'остричь'}` : prod ? `погладить · ${prod === 'milk' ? 'молоко' : prod === 'egg' ? 'яйцо' : 'шерсть'} завтра` : 'погладить', run: () => { this.heart(a); if (a.tag === 'cow' && !s.goldCow) { s.petCow++; if (s.petCow >= 10) { s.goldCow = true; this.egg('cow', 'Корова так довольна, что теперь даёт золотое молоко'); } } if (ready) { a.daily = s.day; this.give(prod === 'milk' && s.goldCow ? 'goldmilk' : prod!, 1); } } };
    }
    const [tx, ty] = this.front(), k = `${tx},${ty}`;
    if (this.W.plots.some(([x, y]) => x === tx && y === ty)) {
      const p = s.plots[k];
      if (!p) { const c = s.sel; return (s.seeds[c] || 0) > 0 ? { kind: 'plant', text: `посадить: ${CROPS[c].name} (${s.seeds[c]})`, run: () => { s.seeds[c]--; s.plots[k] = { crop: c, grow: 0, wet: false }; this.drawPlot(k); this.anim('pickup'); audio.sfx('coin'); this.renderBar(); } } : { kind: 'none', text: `нет семян: ${CROPS[c].name}`, run: () => this.say('Семена продаются в лавке у площади.') }; }
      if (ripe(p)) return { kind: 'harvest', text: `собрать: ${CROPS[p.crop].name}`, run: () => { delete s.plots[k]; this.drawPlot(k); this.give(p.crop, 1 + (Math.random() < 0.35 ? 1 : 0)); this.anim('pickup'); } };
      if (!p.wet) return { kind: 'water', text: 'полить', run: () => { p.wet = true; this.drawPlot(k); this.anim('slash'); this.splash(tx, ty); } };
      return { kind: 'none', text: `${CROPS[p.crop].name}: растёт, полито`, run: () => {} };
    }
    const near = (x: number, y: number, r: number) => Math.hypot(h.x - x, h.y - y) < r;
    if (near(39 * TS + 8, 20 * TS + 14, 40)) return { kind: 'shop', text: 'лавка: продать, купить, заказы', run: () => this.openShopWin() };
    if (near(49 * TS + 8, 34 * TS + 6, 36)) return { kind: 'bed', text: 'дом: лечь спать', run: () => this.sleep(false) };
    if (near(56 * TS + 8, 72 * TS + 2, 44)) return { kind: 'cave', text: 'войти в каменоломню', run: () => this.travel('quarry') };
    if (near(54 * TS + 8, 37 * TS + 12, 26)) return { kind: 'well', text: 'колодец: полить всё поле', run: () => { let n = 0; for (const [kk, p] of Object.entries(s.plots)) if (!p.wet && !ripe(p)) { p.wet = true; this.drawPlot(kk); n++; } this.anim('slash'); this.say(n ? `Полито грядок: ${n}` : 'Поливать нечего.'); } };
    for (const a of this.actors) if (a.name && near(a.x, a.y, 24)) return { kind: 'talk', text: `поговорить: ${a.name}`, run: () => this.say(a.name === 'Соня' ? 'Соня: «Говорят, если попросить у ИИ кита, он будет летать над фермой!»' : 'Ефим: «Нажми T и опиши, что хочешь. Кузница соберёт».') };
    return null;
  }
  private act() { const t = this.target(); if (t) t.run(); else this.strike(); }
  /** удар киркой: урон приходит на кадре удара анимации */
  strike() {
    const h = this.hero; if (h.lock > 0 || this.busy) return; if (this.pw.weapon()) { this.pw.attack(); return; } const meta = MAN[K(h.base + 'slash')]; this.anim('slash');
    const at = ((meta?.hit ?? 3) / (meta?.fps || 11)) * 1000; const d = DIRV[h.dir];
    this.time.delayedCall(at, () => { this.q.heroStrike(h.x + d[0] * 14, h.y - 4 + d[1] * 12); this.hitPeers(h.x + d[0] * 14, h.y - 4 + d[1] * 12, 16, 6 + this.s.pick * 2); });
  }
  hurt(dmg: number, fx: number, fy: number) {
    if (this.inv > 0 || this.busy) return; const s = this.s, h = this.hero; dmg = this.pw.shieldDamage(dmg); if (dmg < 0.5) { this.inv = 0.3; return; } s.hp -= dmg; this.inv = 0.7;
    const dx = h.x - fx, dy = h.y - fy, l = Math.hypot(dx, dy) || 1; for (let i = 0; i < 6; i++) { const nx = h.x + dx / l * 3, ny = h.y + dy / l * 3; if (!this.blocked(nx, ny)) { h.x = nx; h.y = ny; } }
    h.spr.setTintFill(0xff6a5a); this.time.delayedCall(90, () => h.spr.clearTint()); this.cameras.main.shake(120, 0.004); this.float(h.x, h.y - 36, '-' + Math.round(dmg), 0xff7a6a); audio.sfx('hurt');
    if (s.hp <= 0) this.faint();
  }
  private faint() {
    const s = this.s; s.hp = 50; let lost = 0; for (const k of ['stone', 'copper', 'iron', 'gold', 'crystal']) if (s.inv[k]) { const n = Math.ceil(s.inv[k] / 2); s.inv[k] -= n; lost += n; }
    this.say(`Ты потерял сознание и очнулся дома.${lost ? ` Половина добычи (${lost}) осталась в пещере.` : ''}`); s.x = 49 * TS + 8; s.y = 35 * TS + 10; if (s.loc !== 'quarry') { this.hero.x = s.x; this.hero.y = s.y; }
    if (s.loc === 'quarry') { this.busy = true; const cam = this.cameras.main; cam.fadeOut(500, 30, 0, 0); cam.once('camerafadeoutcomplete', () => { this.build('farm'); this.busy = false; cam.fadeIn(600); }); }
  }
  anim(m: Mode) { const h = this.hero, k = K(h.base + m); const meta = MAN[k]; if (m === 'slash') this.atkN = (this.atkN + 1) % 1000; if (!meta) return; h.lock = meta.per / (meta.fps || 10); this.play(h, m, true); }
  give(item: string, n: number) { const s = this.s; s.inv[item] = (s.inv[item] || 0) + n; const nm = CROPS[item]?.name || ITEM_NAME[item] || item; this.float(this.hero.x, this.hero.y - 34, `+${n}`, 0xfff2a0); (this.scene.get('Hud') as any)?.pickup?.(K(iconOf(item)), `+${n} ${nm} (всего ${s.inv[item]})`); audio.sfx('coin'); this.quest(); }
  private heart(a: Actor) { this.float(a.x, a.y - 30, '♥', 0xff7a9a); }
  private splash(tx: number, ty: number) { for (let i = 0; i < 6; i++) { const g = this.add.image(tx * TS + 8, ty * TS + 8, 'glow').setTint(0x8ad0ff).setScale(0.06).setDepth(ty * TS + 20).setBlendMode(Phaser.BlendModes.ADD);
    this.tweens.add({ targets: g, x: g.x + (Math.random() - 0.5) * 20, y: g.y - 6 - Math.random() * 8, alpha: 0, duration: 500, onComplete: () => g.destroy() }); } }
  private drawPlot(k: string) {
    const p = this.s.plots[k], [x, y] = k.split(',').map(Number);
    this.crops.get(k)?.destroy(); this.crops.delete(k); this.wet.get(k)?.destroy(); this.wet.delete(k);
    if (!p) return;
    if (p.wet) this.wet.set(k, this.add.rectangle(x * TS + 1, y * TS + 1, TS - 2, TS - 2, 0x2a1a10, 0.35).setOrigin(0, 0).setDepth(-90000));
    const kk = K(p.crop + stage(p)), m = MAN[kk]; if (!m) return;
    const spr = this.add.sprite(x * TS + 8, y * TS + 12, kk, 0).setOrigin(m.ox, m.oy).setDepth(y * TS + 12); this.crops.set(k, spr);
    if (ripe(p)) this.tweens.add({ targets: spr, scaleY: { from: 1, to: 1.06 }, duration: 600, yoyo: true, repeat: -1 });
  }
  private shop() {
    const s = this.s; let sum = 0, n = 0;
    for (const [k, v] of Object.entries(s.inv)) { const pr = CROPS[k]?.sell ?? SELL[k] ?? 3; sum += pr * v; n += v; }
    s.inv = {}; s.coins += sum;
    // докупаем по 3 семени выбранной культуры, если хватает
    const c = s.sel, cost = CROPS[c].seed * 3; let bought = 0; if (s.coins >= cost) { s.coins -= cost; s.seeds[c] = (s.seeds[c] || 0) + 3; bought = 3; }
    this.say(`${n ? `Продано ${n} шт. за ${sum} монет. ` : ''}${bought ? `Куплено 3 семени: ${CROPS[c].name}.` : 'На семена не хватает.'}`); audio.sfx('coin'); this.renderBar(); this.app.saveNow();
  }
  private sleep(late: boolean) { if (this.busy) return; this.busy = true; const cam = this.cameras.main; cam.fadeOut(500, 10, 8, 20);
    cam.once('camerafadeoutcomplete', () => { nextDay(this.s); for (const k of Object.keys(this.s.plots)) this.drawPlot(k); this.hero.x = 49 * TS + 8; this.hero.y = 35 * TS + 10; this.busy = false; cam.fadeIn(600, 10, 8, 20); this.say(late ? `Полночь. Ты уснул прямо на ходу. День ${this.s.day}.` : `Доброе утро! День ${this.s.day}. Политые грядки подросли.`); this.app.saveNow(); }); }
  private quest() { const s = this.s; const goals = [['Собери урожай', () => Object.keys(s.inv).length > 0], ['Продай урожай в лавке', () => s.coins > 60], ['Создай что-нибудь с ИИ (T)', () => s.made.length > 0], ['Каменоломня', () => s.stats.ore > 0], ['Свободная игра', () => false]] as const;
    while (s.quest < goals.length - 1 && goals[s.quest][1]()) { s.quest++; this.app.toast('Задание выполнено!'); } }

  // ---------- создание с ИИ
  heroBase() { if (!this.hero) return; const want = this.s.loc === 'quarry' && !this.pw.weapon() ? 'heropick' : 'hero'; if (this.hero.base !== want) { this.hero.base = want; this.play(this.hero, 'idle', true); } }
  redrawPlots() { for (const k of [...this.crops.keys(), ...Object.keys(this.s.plots)]) this.drawPlot(k); }
  rainFx() { const cam = this.cameras.main; for (let i = 0; i < 90; i++) { const x = cam.worldView.x + Math.random() * cam.worldView.width, y = cam.worldView.y + Math.random() * cam.worldView.height; const d = this.add.rectangle(x, y - 40, 1, 5, 0x9ad0ff, 0.8).setDepth(97000);
    this.tweens.add({ targets: d, y: y + 20, alpha: 0, duration: 500 + Math.random() * 400, delay: Math.random() * 900, onComplete: () => d.destroy() }); } }
  private onKey(e: KeyboardEvent) {
    if (this.busy || this.app.paused) return;
    this.konami(e.code);
    const d = /^Digit([1-6])$/.exec(e.code); if (d) { const c = CROP_ORDER[+d[1] - 1]; if (c) { this.s.sel = c; this.renderBar(); } }
  }
  /** клавиши действий (переназначаются в «Управлении» стартера) */
  private keys() {
    if (input.hit('make')) { this.openCreate(); return; }
    if (input.hit('cmd')) { this.ui('cmd'); openCmd((t) => this.command(t), () => this.unui('cmd')); return; }
    if (input.hit('inv')) { this.openSettingsWin('inv'); return; }
    if (input.hit('opts')) { this.openSettingsWin('ai'); return; }
    for (let i = 0; i < 4; i++) if (input.hit('ab' + (i + 1))) { this.pw.cast(i); return; }
    if (input.hit('attack')) { this.strike(); return; }
    if (input.hit('forge')) { this.ui('forge'); openForge({ toGame: (c) => { this.addMade(c); }, onSettings: () => { document.getElementById('vf-forge')?.remove(); this.unui('forge'); this.openSettingsWin('ai'); }, onClose: () => this.unui('forge') }); return; }
    if (input.hit('potion')) { if ((this.s.inv.potion || 0) > 0) { this.s.inv.potion--; this.s.hp = Math.min(100, this.s.hp + 50); this.float(this.hero.x, this.hero.y - 36, '+50', 0x7ae07a); } else this.say('Зелий нет. Купи в лавке.'); return; }
    if (input.hit('bomb')) { if (this.s.loc !== 'quarry') this.say('Бомбы — только в каменоломне.'); else if ((this.s.inv.bomb || 0) > 0) { this.s.inv.bomb--; const h = this.hero, x = h.x, y = h.y; const o = this.add.sprite(x, y, 'itgem', 0).setDepth(y); this.time.delayedCall(1200, () => { o.destroy(); this.q.boom(x, y, 44, 0, true, 60); }); this.say('Бомба! Отойди.'); } else this.say('Бомб нет. Купи в лавке.'); return; }
    if (input.hit('swap')) { const ws = this.s.made.filter((m) => m.c.kind === 'weapon'); const cur = this.pw.weapon(); const i = cur ? ws.indexOf(cur) : -1; const nx = ws[i + 1] || null; this.pw.equip(nx); this.say(nx ? `В руках: ${nx.c.name}` : this.s.loc === 'quarry' ? 'В руках: кирка' : 'Руки свободны'); return; }
  }
  /** открыть/закрыть DOM-окно: пауза и сброс зажатых клавиш (иначе герой «убегает» после ввода текста) */
  ui(tag: string) { this.app.pauseGame(tag); input.held.clear(); }
  unui(tag: string) { input.held.clear(); this.app.resumeGame(tag); }
  openCreate() {
    this.ui('make');
    openMake({ made: this.s.made.map((m) => m.c.name), onClose: () => this.unui('make'), onSettings: () => { document.getElementById('vf-make')?.remove(); this.unui('make'); this.openSettingsWin('ai'); },
      build: async (text, status) => {
        const fm = /^(врага|противника|монстра-врага)\s*(.*)$/i.exec(text); if (fm) throw new Error('Врагов создаёт каменоломня: включи их в «Меню → ИИ-враги» или напиши команду «создай врага …» (Enter).');
        status('Придумываю…'); const c = await create(text); status(`Кузница запекает «${c.name}»…`); await new Promise((r) => setTimeout(r, 30));
        return { c, canvas: previewCanvas(c) };
      },
      accept: (c) => this.addMade(c) });
  }
  /** созданное ИИ — в мир (предмет, существо, ловушка), в руки (оружие) или на клавишу (способность) */
  addMade(c: Creation) {
    const n = this.s.made.length, ang = n * 2.4, R = 30 + (n % 3) * 12; const d = DIRV[this.hero.dir];
    const m: Made = { id: 'm' + Date.now().toString(36), c, x: this.hero.x + d[0] * 28 + Math.cos(ang) * 6, y: this.hero.y + d[1] * 22 + Math.sin(ang) * 6 + 4 }; void R;
    this.s.made.push(m); if (this.s.made.length > 40) this.s.made.shift(); this.spawnMade(m, true); this.quest(); this.app.saveNow();
    const how = c.kind === 'weapon' ? `«${c.name}» в руках. ${input.label('attack')} или клик — удар, ${input.label('swap')} — сменить, ${input.label('inv')} — инвентарь.` : c.kind === 'ability' ? `Способность «${c.name}»: клавиша ${input.label('ab' + Math.min(4, this.pw.abilities().length))}.` : c.kind === 'trap' ? `«${c.name}» поставлен. Сработает, когда рядом окажется враг.` : c.attack ? `«${c.name}» будет стрелять по врагам.` : `«${c.name}» появился рядом.`;
    this.say(how); return how;
  }
  private spawnMade(m: Made, fresh: boolean) {
    const S = rig.style(); const c = m.c; const base = 'mk' + m.id;
    const reg = (k: string, b: any) => { const a = atlas(b, 8); const meta = { fw: a.meta.frameWidth, fh: a.meta.frameHeight, n: a.meta.count, cols: a.meta.cols, ox: a.meta.originX, oy: a.meta.originY, foot: a.meta.foot, per: b.per || 0, fps: b.meta?.fps || 8, loop: b.meta?.loop ?? true, speed: b.meta?.speed || 0, hit: null };
      if (!this.textures.exists(k)) { this.textures.addSpriteSheet(k, toCanvas(a.image) as any, { frameWidth: meta.fw, frameHeight: meta.fh }); if (meta.per > 1) for (let d = 0; d < meta.n / meta.per; d++) this.anims.create({ key: `${k}_${d}`, frames: this.anims.generateFrameNumbers(k, { start: d * meta.per, end: d * meta.per + meta.per - 1 }), frameRate: meta.fps, repeat: -1 }); }
      (MAN as any)[k] = meta; };
    // запекаем один раз за сессию: при переходе ферма ↔ каменоломня текстуры уже есть (раньше пекли заново всё созданное — отсюда лаг)
    const isRig = c.model.kind !== 'parts';
    if (!this.textures.exists(K(base + (isRig ? 'idle' : '')))) { const made = bakeModel(S, c.model, { dirs: 4 });
      if (made.kind === 'rig') { reg(K(base + 'idle'), made.idle); reg(K(base + 'walk'), made.walk); } else reg(K(base), made.dirs); }
    if (c.kind === 'weapon' || c.kind === 'ability') { if (fresh) { this.poof(this.hero.x, this.hero.y); this.float(this.hero.x, this.hero.y - 40, c.name, 0xffe07a); if (c.kind === 'weapon') this.pw.equip(m); } return; }
    let x = m.x, y = m.y; const near = (px: number, py: number) => this.actors.some((o) => o !== this.hero && Math.hypot(o.x - px, o.y - py) < 22) || Math.hypot(this.hero.x - px, this.hero.y - py) < 20; for (let i = 0; i < 40 && (this.blocked(x, y, 8) || near(x, y)); i++) { x += (Math.random() - 0.5) * 40; y += (Math.random() - 0.5) * 30; } m.x = x; m.y = y;
    const a = this.actor(base, x, y, 0); a.made = m; a.name = undefined;
    if (c.kind === 'creature' || c.move === 'fly') { a.ai = c.move === 'follow' ? 'follow' : c.move === 'fly' ? 'fly' : c.move === 'still' ? 'sit' : 'wander'; a.sp = (c.move === 'follow' ? 60 : 22) * c.speed; a.home = { x0: x - 90, y0: y - 60, x1: x + 90, y1: y + 60 }; if (!isRig && c.move !== 'fly') a.hop = true; }
    else { a.ai = undefined; const mm = MAN[K(base)]; if (c.kind !== 'trap') this.solids.push({ x, y: y - 1, rx: Math.max(3, Math.min(14, mm.foot * 0.45)), ry: Math.max(2, Math.min(8, mm.foot * 0.25)) }); else a.spr.setDepth(y - 30); }
    if (c.glow) { const g = this.add.image(x, y - 10, 'glow').setTint(Phaser.Display.Color.HexStringToColor(c.glow).color).setBlendMode(Phaser.BlendModes.ADD).setScale(0.9).setAlpha(0.55).setDepth(y + 1); this.tweens.add({ targets: g, alpha: 0.3, duration: 900, yoyo: true, repeat: -1 }); }
    if (fresh) { this.poof(x, y); this.float(x, y - 40, c.name, 0xffe07a); }
  }
  poof(x: number, y: number) { for (let i = 0; i < 14; i++) { const a = i / 14 * 6.28; const g = this.add.image(x, y - 6, 'glow').setScale(0.1).setTint(0xfff6d8).setBlendMode(Phaser.BlendModes.ADD).setDepth(y + 10);
    this.tweens.add({ targets: g, x: x + Math.cos(a) * 26, y: y - 6 + Math.sin(a) * 14, alpha: 0, scale: 0.02, duration: 600, onComplete: () => g.destroy() }); } audio.sfx('coin'); }

  // ---------- интерфейс (отдельная сцена Hud поверх мира: камера HUD не двигается)
  private buildHud() { if (!this.scene.isActive('Hud')) this.scene.launch('Hud'); else (this.scene.get('Hud') as any).bind(this); }
  renderBar() { (this.scene.get('Hud') as any)?.dirty?.(); }
  onResize() { const W = this.scale.gameSize.width, H = this.scale.gameSize.height; this.shade?.setSize(W, H); }
  private sync(_dt: number) {
    const s = this.s, hr = s.hour;
    if (s.loc === 'quarry') { this.shade.setFillStyle(0x6e6290, 1); return; } const night = hr < 7 ? (7 - hr) / 1.5 : hr > 19 ? Math.min(1, (hr - 19) / 3) : 0; const dusk = hr > 17 && hr < 21 ? 1 - Math.abs(hr - 19) / 2 : 0;
    // свет дня: утро тёплое, вечер оранжевый, ночь синяя (мультипликативно)
    const col = Phaser.Display.Color.Interpolate.ColorWithColor(Phaser.Display.Color.ValueToColor(0xffffff), Phaser.Display.Color.ValueToColor(night > dusk ? 0x3a4690 : 0xffb070), 100, Math.round(Math.max(night * 0.8, dusk * 0.45) * 100));
    this.shade.setFillStyle(Phaser.Display.Color.GetColor(col.r, col.g, col.b), 1);
    for (const l of this.lamps) l.setAlpha(night * 0.8);
  }
  hint() { return this.target(); }
  float(x: number, y: number, text: string, color: number) { const t = this.add.bitmapText(x, y, 'px', text, 12).setOrigin(0.5, 1).setTint(color).setDepth(97000); this.tweens.add({ targets: t, y: y - 22, duration: 1800, ease: 'Cubic.easeOut' }); this.tweens.add({ targets: t, alpha: 0, delay: 1200, duration: 600, onComplete: () => t.destroy() }); }
  say(text: string, _ms = 3600) { const h = this.scene.get('Hud') as any; if (h?.notice && this.scene.isActive('Hud')) h.notice(text); else this.app.toast(text); }

  openSettingsWin(tab: 'inv' | 'ai' | 'foes' | 'keys' | 'about' = 'inv') { if (document.getElementById('vf-set')) return; this.ui('set');
    openSettings({ foes: () => this.s.foes, eggs: () => this.s.eggs.length, save: () => this.app.saveNow(), newFoe: () => this.q.foeTick(true), onClose: () => this.unui('set'),
      inv: { made: () => this.s.made, equipped: () => this.s.equip, equip: (m) => { this.pw.equip(m); this.app.saveNow(); }, remove: (m) => this.removeMade(m), items: () => this.s.inv, key: (a) => input.label(a),
        madeIcon: (m) => { const k = K('mk' + m.id + (m.c.model.kind === 'parts' ? '' : 'idle')); return this.textures.exists(k) ? iconCanvasTex(this, k) : null; },
        gameSettings: () => { this.unui('set'); this.app.open('settings'); }, keys: () => { this.unui('set'); this.app.open('keys'); } } }, tab); }
  removeMade(m: Made) { this.s.made = this.s.made.filter((x) => x !== m); if (this.s.equip === m.id) this.pw.equip(null); const a = this.actors.find((x) => x.made?.id === m.id); if (a) { a.spr.destroy(); this.actors = this.actors.filter((x) => x !== a); this.solids = this.solids.filter((sd) => !(Math.abs(sd.x - a.x) < 1 && Math.abs(sd.y - a.y + 1) < 2)); } this.app.saveNow(); }
  openShopWin() { this.app.pauseGame('shop'); openShop(this.s, { buyAnimal: (k) => this.buyAnimal(k), changed: () => { this.renderBar(); this.quest(); this.app.saveNow(); }, onClose: () => this.app.resumeGame('shop') }); }
  private buyAnimal(k: string) { if (this.s.loc !== 'farm') return false; (this.s as any).extra = (this.s as any).extra || {}; (this.s as any).extra[k] = ((this.s as any).extra[k] || 0) + 1; this.spawnAnimal(k); return true; }
  private spawnAnimal(k: string) { const P = this.W.pen; if (k === 'chicken') { const coop = { x0: 55 * TS, y0: 39 * TS, x1: 60 * TS, y1: 44 * TS }; const a = this.actor('chicken', coop.x0 + 30, coop.y0 + 30, 0); a.ai = 'coop'; a.home = coop; a.sp = 18; a.hop = true; a.tag = 'chicken'; return; }
    const pen = { x0: (P.x0 + 1) * TS, y0: (P.y0 + 1) * TS, x1: (P.x1 - 0.5) * TS, y1: (P.y1 - 0.5) * TS }; const a = this.actor(k, (P.x0 + 3) * TS, (P.y0 + 3) * TS, 0); a.ai = 'pen'; a.home = pen; a.sp = 14; a.tag = k; this.poof(a.x, a.y); }
  // ---------- пасхалки (5): подсказок в игре нет — находят сами
  egg(id: string, msg: string) { if (this.s.eggs.includes(id)) return false; this.s.eggs.push(id); audio.sfx('quest'); this.say(`Пасхалка ${this.s.eggs.length}/5: ${msg}`); this.app.saveNow(); return true; }
  private kseq: string[] = [];
  private konami(code: string) { const K2 = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA']; this.kseq.push(code); if (this.kseq.length > 10) this.kseq.shift();
    if (this.kseq.join() === K2.join()) { this.kseq = []; this.egg('konami', 'Код Konami! Праздник на 20 секунд'); this.party(); } }
  private party() { for (let i = 0; i < 60; i++) { const cam = this.cameras.main; const x = cam.worldView.x + Math.random() * cam.worldView.width, y = cam.worldView.y + Math.random() * cam.worldView.height * 0.4; const c = [0xff6a8a, 0xffe07a, 0x7ae0ff, 0xa0ff7a][i % 4];
    const o = this.add.rectangle(x, y, 2, 3, c).setDepth(98000); this.tweens.add({ targets: o, y: y + 200, angle: 360, alpha: 0, duration: 2000 + Math.random() * 2000, delay: Math.random() * 3000, onComplete: () => o.destroy() }); }
    for (const a of this.actors) if (a !== this.hero) this.tweens.add({ targets: a.spr, scaleY: { from: 1, to: 1.15 }, duration: 220, yoyo: true, repeat: 40 }); }
  // ---------- команды текстом (как голос в 1.x)
  command(text: string) {
    const t = text.toLowerCase().replace(/ё/g, 'е').trim(), s = this.s;
    if (/sky\s*forge|скай\s*фор/.test(t)) { if (this.egg('skyforge', 'Кузнец SkyForge заглянул в гости и оставил 50 монет')) { s.coins += 50; const v = this.actor('smith', this.hero.x + 24, this.hero.y, 1); this.time.delayedCall(6000, () => { v.spr.destroy(); this.actors = this.actors.filter((a) => a !== v); }); } else this.say('SkyForge передаёт привет!'); return; }
    if (/^42$|главный вопрос/.test(t)) { if (this.egg('42', 'Ответ на главный вопрос жизни, вселенной и всего такого. +42 монеты')) s.coins += 42; else this.say('42. Всё ещё 42.'); return; }
    { const c = /^(скажи|чат|say)\s+(.+)$/.exec(text.trim()); if (c) { if (!mp.on) { this.say('Ты не в комнате: Меню → Вместе'); return; } mp.chat(c[2]); this.say(`Ты: ${c[2]}`); return; } }
    let m = /^(создай|сделай|наколдуй|призови)\s+(.+)$/.exec(t); if (m) { this.createFromText(m[2]); return; }
    if (/^(помощь|команды|help)/.test(t)) { this.say('посади 3 морковки · полей всё · собери всё · продай всё · лавка · иди в шахту / домой · спать · создай … · возьми … · используй …'); return; }
    if (/(шахт|каменолом|пещер)/.test(t) && /(иди|пойди|в |телепорт)/.test(t)) { if (s.loc !== 'quarry') this.travel('quarry'); return; }
    if (/(домой|на ферму)/.test(t)) { if (s.loc !== 'farm') this.travel('farm'); else { this.hero.x = 49 * TS + 8; this.hero.y = 35 * TS + 10; } return; }
    if (/(лавк|магазин)/.test(t)) { this.openShopWin(); return; }
    if (/^(спать|сон|лечь спать)/.test(t)) { if (s.loc === 'farm') this.sleep(false); else this.say('Спать можно только дома.'); return; }
    if (/^продай/.test(t)) { let sum = 0; for (const [k, v] of Object.entries(s.inv)) { if (k === 'potion' || k === 'bomb') continue; sum += priceOf(k) * v; delete s.inv[k]; } s.coins += sum; this.say(sum ? `Продано на ${sum} монет` : 'Продавать нечего'); this.app.saveNow(); return; }
    if (/^пол(ей|ить)/.test(t)) { if (s.loc !== 'farm') { this.say('Поливать можно на ферме.'); return; } let n = 0; for (const p of Object.values(s.plots)) if (!p.wet && !ripe(p)) { p.wet = true; n++; } this.redrawPlots(); this.anim('slash'); this.say(n ? `Полито: ${n}` : 'Поливать нечего'); return; }
    if (/^(собери|убери урожай)/.test(t)) { let n = 0; for (const [k, p] of Object.entries({ ...s.plots })) if (ripe(p)) { delete s.plots[k]; this.give(p.crop, 1); n++; } this.redrawPlots(); this.say(n ? `Собрано: ${n}` : 'Спелого нет'); return; }
    m = /^посади\s*(\d+)?\s*(.*)$/.exec(t); if (m) { const crop = CROP_ORDER.find((c) => (m![2] || '').includes(CROPS[c].name.toLowerCase().slice(0, 4))) || s.sel; let want = +(m[1] || 1), n = 0;
      for (const [x, y] of this.W?.plots || []) { if (n >= want || !(s.seeds[crop] > 0)) break; const k = `${x},${y}`; if (!s.plots[k]) { s.plots[k] = { crop, grow: 0, wet: false }; s.seeds[crop]--; n++; } }
      this.redrawPlots(); this.renderBar(); this.say(n ? `Посажено: ${CROPS[crop].name} × ${n}` : `Нет семян или свободных грядок (${CROPS[crop].name})`); return; }
    m = /^(возьми|экипируй)\s+(.+)$/.exec(t); if (m) { const w = this.s.made.filter((x) => x.c.kind === 'weapon').find((x) => x.c.name.toLowerCase().includes(m![2].slice(0, 5))); if (w) { this.pw.equip(w); this.say(`В руках: ${w.c.name}`); } else this.say('Такого оружия нет. Создай его: «создай …».'); return; }
    m = /^(используй|колдуй|примени)\s+(.+)$/.exec(t); if (m) { const list = this.pw.abilities(); const i = list.findIndex((x) => x.c.name.toLowerCase().includes(m![2].slice(0, 5))); if (i >= 0) this.pw.cast(i); else this.say('Такой способности нет.'); return; }
    this.say(`Не понял «${text}». Напиши «помощь».`);
  }
  private async createFromText(text: string) {
    const fm = /^(врага|противника)\s*(.*)$/.exec(text); if (fm) { await this.q.foeTick(true, fm[2] || ''); return; }
    this.say(`Создаю «${text}»…`);
    try { const c = await create(text); this.addMade(c); } catch (e: any) { this.say(e.message || String(e)); }
  }
  getSave() { return JSON.parse(JSON.stringify(this.s)); }
  focusRect() { const b = this.hero.spr.getBounds(); const cam = this.cameras.main; return { x: b.x - cam.worldView.x, y: b.y - cam.worldView.y, w: b.width, h: b.height }; }
}
