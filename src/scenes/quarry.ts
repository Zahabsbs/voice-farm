// Каменоломня: добыча руды, бой, монстры (запечённые Кузницей), ИИ-враги и Каменный голем.
// Атака героя и мобов срабатывает на «кадре удара» из метаданных анимации (meta.hit), как в ките.
import Phaser from 'phaser';
import { audio } from '@shared/starter/runtime';
import { atlas } from '@shared/forge/vol';
import { toCanvas } from '@shared/forge/core';
import { rig } from '@shared/forge/rig25';
import { makeQuarry, qAt, Q, QW, QH, type QMap, type Rock } from '../world/quarry';
import { paintQuarry } from '../world/terrain';
import { TS } from '../world/map';
import { MAN, key as K, dirFrame } from '../gfx/art';
import { bakeModel } from '../ai/recipe25';
import { foeCfg, makeFoe, type Foe } from '../ai/foes';
import type { GameScene, Actor } from './GameScene';

interface MobDef { base: string; name: string; hp: number; dmg: number; sp: number; range: number; atk: string; hop?: boolean; boss?: boolean; coins: [number, number]; drop?: [string, number, number][] }
export const MOBS: Record<string, MobDef> = {
  rat: { base: 'rat', name: 'Крыса', hp: 14, dmg: 0, sp: 34, range: 0, atk: '', coins: [1, 2] },
  slime: { base: 'slime', name: 'Слизень', hp: 22, dmg: 4, sp: 22, range: 12, atk: '', hop: true, coins: [1, 2] },
  skeleton: { base: 'skeleton', name: 'Скелет', hp: 40, dmg: 7, sp: 30, range: 18, atk: 'slash', coins: [2, 4], drop: [['stone', 1, 0.5]] },
  goblin: { base: 'goblin', name: 'Гоблин', hp: 30, dmg: 6, sp: 42, range: 16, atk: 'slash', coins: [2, 5] },
  zombie: { base: 'zombie', name: 'Зомби', hp: 56, dmg: 9, sp: 18, range: 18, atk: 'slash', coins: [3, 5] },
  wolf: { base: 'wolf', name: 'Пещерный волк', hp: 36, dmg: 7, sp: 54, range: 18, atk: 'bite', coins: [2, 4] },
  golem: { base: 'golem', name: 'Каменный голем', hp: 620, dmg: 18, sp: 22, range: 28, atk: 'slash', boss: true, coins: [60, 90], drop: [['gold', 4, 1], ['crystal', 2, 1]] },
};
export interface Mob { a: Actor; d: MobDef; hp: number; max: number; cd: number; atkT: number; hitAt: number; hitDone: boolean; inv: number; foe?: Foe; child?: boolean; t1: number; t2: number; vx: number; vy: number; bar?: Phaser.GameObjects.Graphics; dead?: boolean; armor: number }
export interface Shot { o: Phaser.GameObjects.Image; x: number; y: number; vx: number; vy: number; life: number; dmg: number; fx: string; mine?: boolean }
interface RockS extends Rock { s: Phaser.GameObjects.Sprite; max: number }

export class QuarryWorld {
  M!: QMap; mobs: Mob[] = []; rocks: RockS[] = []; shots: Shot[] = []; glows: Phaser.GameObjects.Image[] = []; heroGlow!: Phaser.GameObjects.Image; spawnT = 0; baked = new Set<string>(); bossDone = false;
  constructor(public g: GameScene) {}
  get s() { return this.g.s; }

  build() {
    const g = this.g; this.M = makeQuarry(this.s.day); this.mobs = []; this.rocks = []; this.shots = []; this.glows = []; this.bossDone = (this.s as any).bossDay === this.s.day;
    if (g.textures.exists('qground')) g.textures.remove('qground'); g.textures.addCanvas('qground', paintQuarry(this.M));
    g.add.image(0, 0, 'qground').setOrigin(0, 0).setDepth(-100000);
    // валуны вдоль стен — силуэт пещеры
    for (let y = 1; y < QH - 1; y++) for (let x = 1; x < QW - 1; x++) if (this.M.g[y * QW + x] === Q.WALL && this.M.g[(y + 1) * QW + x] !== Q.WALL && (x * 7 + y * 3) % 5 === 0) {
      const m = MAN.wallrock; g.add.sprite(x * TS + 8, y * TS + 15, 'wallrock', 0).setOrigin(m.ox, m.oy).setDepth(y * TS + 15).setFlipX((x + y) % 2 === 0); }
    for (const r of this.M.rocks) { const k = K(r.k), m = MAN[k]; const s = g.add.sprite(r.x, r.y, k, 0).setOrigin(m.ox, m.oy).setDepth(r.y).setFlipX(r.x % 3 === 0); this.rocks.push({ ...r, s, max: r.hp }); if (r.k === 'crystal') this.glow(r.x, r.y - 8, 0xb070f0, 0.7); }
    for (const d of this.M.deco) { const k = K(d.k), m = MAN[k]; if (!m) continue; g.add.sprite(d.x, d.y, k, dirFrame(k, 0)).setOrigin(m.ox, m.oy).setDepth(d.y); if (d.k === 'torch') this.glow(d.x, d.y - 20, 0xffa040, 1.4, true); if (d.k === 'glowshroom') this.glow(d.x, d.y - 4, 0x5ac8f0, 0.32, false, 0.35); }
    // выход: лестница наверх, табличка, яркий свет и подпись — видно издалека
    { const [ex, ey] = this.exitPos(); const sm = MAN.signpost; g.add.sprite(ex + 10, ey - 6, 'signpost', 0).setOrigin(sm.ox, sm.oy).setDepth(ey - 6); this.glow(ex, ey - 8, 0xfff0c0, 2.2, true, 0.6);
      const t = g.add.bitmapText(ex + 4, ey - 44, 'px', '← Выход на ферму', 12).setOrigin(0.5, 1).setTint(0xffe7a0).setDepth(99000); g.tweens.add({ targets: t, y: ey - 48, duration: 900, yoyo: true, repeat: -1 }); }
    this.heroGlow = g.add.image(0, 0, 'glow').setBlendMode(Phaser.BlendModes.ADD).setTint(0xffe0b0).setScale(3.2).setAlpha(0.36).setDepth(96000);
    for (let i = 0; i < 14; i++) this.spawnAt(this.M.spawns[Math.floor(Math.random() * this.M.spawns.length)]);
    // сундук посреди пещеры… иногда
    if (Math.random() < 0.35) { const p = this.M.spawns[Math.floor(Math.random() * this.M.spawns.length)]; if (p) { const m = MAN.chest; const s = this.g.add.sprite(p[0], p[1], 'chest', 0).setOrigin(m.ox, m.oy).setDepth(p[1]); this.rocks.push({ x: p[0], y: p[1], k: 'chest', hp: 2, drop: [], s, max: 2 }); } }
    if (!this.bossDone) this.addMob('golem', (this.M.boss[0]) * TS, this.M.boss[1] * TS + 8);
    // новый вид придумываем не в момент перехода, а через пару секунд — переход в пещеру не подвисает
    this.g.time.delayedCall(4000, () => { if (this.s.loc === 'quarry' && !this.g.busy) this.foeTick(); });
  }
  private glow(x: number, y: number, tint: number, sc: number, flicker = false, al = 0.55) {
    const o = this.g.add.image(x, y, 'glow').setBlendMode(Phaser.BlendModes.ADD).setTint(tint).setScale(sc).setAlpha(al).setDepth(96000); this.glows.push(o);
    if (flicker) this.g.tweens.add({ targets: o, alpha: 0.38, scale: sc * 0.92, duration: 140 + Math.random() * 120, yoyo: true, repeat: -1 });
  }
  entry(): [number, number] { return [(this.M.entry[0] + 2) * TS + 8, this.M.entry[1] * TS + 12]; }
  exitPos(): [number, number] { return [(this.M.entry[0] + 0.5) * TS + 8, this.M.entry[1] * TS + 10]; }
  blocked(x: number, y: number, r = 4) {
    if (qAt(this.M, x - r, y) === Q.WALL || qAt(this.M, x + r, y) === Q.WALL || qAt(this.M, x, y - 2) === Q.WALL || qAt(this.M, x, y + 2) === Q.WALL) return true;
    for (const k of this.rocks) { const m = MAN[K(k.k)]; const rx = m.foot * 0.75 + r, ry = m.foot * 0.42 + r * 0.6; const dx = (x - k.x) / rx, dy = (y - k.y + 2) / ry; if (dx * dx + dy * dy < 1) return true; }
    return false;
  }

  // ---------- мобы
  private spawnAt(p?: [number, number]) {
    if (!p) return; const depth = p[0] / (QW * TS), r = Math.random();
    const foes = foeCfg.on ? this.s.foes.filter((f) => !f.off) : [];
    if (foes.length && r < 0.35 && this.mobs.filter((m) => m.foe).length < 5) { this.addFoe(foes[Math.floor(Math.random() * foes.length)], p[0], p[1]); return; }
    const k = depth < 0.3 ? (r < 0.6 ? 'slime' : 'goblin') : depth < 0.6 ? ['slime', 'skeleton', 'goblin', 'wolf'][Math.floor(r * 4)] : ['skeleton', 'zombie', 'wolf', 'goblin'][Math.floor(r * 4)];
    this.addMob(k, p[0], p[1]);
  }
  addMob(kind: string, x: number, y: number, d0?: MobDef, foe?: Foe, child = false) {
    const d = d0 || MOBS[kind]; const a = this.g.newActor(d.base, x, y, Math.floor(Math.random() * 4)); a.sp = d.sp; a.hop = d.hop; a.ai = undefined;
    if (d.boss) a.spr.setScale(1);
    if (child) a.spr.setScale(0.75);
    const k = child ? 0.55 : 1; const m: Mob = { a, d, hp: d.hp * k, max: d.hp * k, cd: 1 + Math.random(), atkT: 0, hitAt: 0, hitDone: true, inv: 0, foe, child, t1: 1 + Math.random() * 2, t2: 2 + Math.random() * 3, vx: 0, vy: 0, armor: foe?.ab.includes('armor') ? foe.armor : 0 };
    this.mobs.push(m); return m;
  }
  /** ИИ-вид: тело запекается один раз за сессию (2–3 с), дальше спавн мгновенный */
  addFoe(f: Foe, x: number, y: number, child = false) {
    const base = 'foe' + f.id;
    if (!this.baked.has(base) && !this.g.textures.exists(K(base + (f.model.kind === 'parts' ? '' : 'idle')))) {
      const made = bakeModel(rig.style(), f.model, { dirs: 4, attack: true });
      const reg = (kk: string, b: any) => { if (!b || this.g.textures.exists(kk)) return; const at = atlas(b, 8); const meta = { fw: at.meta.frameWidth, fh: at.meta.frameHeight, n: at.meta.count, cols: at.meta.cols, ox: at.meta.originX, oy: at.meta.originY, foot: at.meta.foot, per: b.per || 1, fps: b.meta?.fps || 8, loop: b.meta?.loop ?? true, speed: b.meta?.speed || 0, hit: b.meta?.hit ?? null };
        this.g.textures.addSpriteSheet(kk, toCanvas(at.image) as any, { frameWidth: meta.fw, frameHeight: meta.fh }); for (let d = 0; d < meta.n / meta.per; d++) this.g.anims.create({ key: `${kk}_${d}`, frames: this.g.anims.generateFrameNumbers(kk, { start: d * meta.per, end: d * meta.per + meta.per - 1 }), frameRate: meta.fps, repeat: meta.loop ? -1 : 0 }); (MAN as any)[kk] = meta; };
      if (made.kind === 'rig') { reg(K(base + 'idle'), made.idle); reg(K(base + 'walk'), made.walk); reg(K(base + (f.model.kind === 'quadruped' ? 'bite' : 'slash')), made.attack); }
      else reg(K(base), made.dirs);
      this.baked.add(base);
    }
    const atk = f.model.kind === 'quadruped' ? 'bite' : f.model.kind === 'humanoid' ? 'slash' : '';
    const d: MobDef = { base, name: f.name, hp: f.hp, dmg: f.dmg, sp: f.speed, range: 18, atk, hop: f.model.kind === 'parts', coins: [Math.round(f.coins * 0.7), f.coins] };
    return this.addMob('foe', x, y, d, f, child);
  }
  /** при входе и раз в несколько часов: придумать новый вид на сегодня */
  async foeTick(force = false, hint = '') {
    const s = this.s; if (!force && !foeCfg.on) return;
    if (s.foeGen.day !== s.day) s.foeGen = { day: s.day, n: 0 };
    if (!force && s.foeGen.n >= foeCfg.daily) return;
    s.foeGen.n++; this.g.say('В глубине что-то шевелится…');
    const f = await makeFoe(s.day, hint, s.foes.map((x) => x.name));
    s.foes.push(f); if (s.foes.length > 20) s.foes.shift();
    this.g.say(`Новый враг: «${f.name}» — ${f.description}${f.ai ? ' (придумал ИИ)' : ''}`);
    if (this.g.s.loc === 'quarry') { const h = this.g.hero; const p = this.M.spawns.filter(([x, y]) => Math.hypot(x - h.x, y - h.y) > 120 && Math.hypot(x - h.x, y - h.y) < 260); this.addFoe(f, ...(p[0] || this.M.spawns[0])); }
    this.g.app.saveNow();
  }
  hitMob(m: Mob, dmg: number, from: [number, number], push = 120) {
    if (m.dead || m.inv > 0) return; dmg *= 1 - m.armor; m.hp -= dmg; m.inv = 0.18;
    const dx = m.a.x - from[0], dy = m.a.y - from[1], l = Math.hypot(dx, dy) || 1; const kb = m.d.boss ? 0.15 : 1; m.vx += dx / l * push * kb; m.vy += dy / l * push * kb;
    m.a.spr.setTintFill(0xffffff); this.g.time.delayedCall(70, () => m.a.spr.clearTint());
    this.g.float(m.a.x, m.a.y - 30, String(Math.round(dmg)), 0xffe07a); audio.sfx('hit');
    if (m.hp <= 0) this.kill(m);
  }
  private kill(m: Mob) {
    m.dead = true; const g = this.g, x = m.a.x, y = m.a.y; g.poof(x, y); m.bar?.destroy();
    g.tweens.add({ targets: m.a.spr, alpha: 0, duration: 250, onComplete: () => m.a.spr.destroy() }); g.actors = g.actors.filter((a) => a !== m.a);
    const c = m.d.coins[0] + Math.floor(Math.random() * (m.d.coins[1] - m.d.coins[0] + 1)); this.s.coins += c; g.float(x, y - 44, `+${c} монет`, 0xf2cd5c);
    for (const [it, n, p] of m.d.drop || []) if (Math.random() < p) g.give(it, n);
    this.s.stats.kills++;
    const f = m.foe; if (f) { f.kills++; if (f.ab.includes('explode')) this.boom(x, y, 34, m.d.dmg * 1.6); if (f.ab.includes('split') && !m.child) { this.addFoe(f, x - 8, y, true); this.addFoe(f, x + 8, y, true); } }
    if (m.d.boss) { (this.s as any).bossDay = this.s.day; this.bossDone = true; g.say('Каменный голем повержен! Завтра он вернётся.'); g.cameras.main.shake(400, 0.01); }
  }
  boom(x: number, y: number, r: number, dmg: number, friendly = false, mobDmg = 0) {
    const g = this.g; g.cameras.main.shake(180, 0.006); for (let i = 0; i < 18; i++) { const a = i / 18 * 6.28; const o = g.add.image(x, y - 6, 'glow').setTint(0xffa040).setBlendMode(Phaser.BlendModes.ADD).setScale(0.3).setDepth(y + 50);
      g.tweens.add({ targets: o, x: x + Math.cos(a) * r, y: y - 6 + Math.sin(a) * r * 0.6, alpha: 0, scale: 0.05, duration: 380, onComplete: () => o.destroy() }); }
    audio.sfx('boom'); const h = g.hero; if (!friendly && Math.hypot(h.x - x, h.y - y) < r) g.hurt(dmg, x, y);
    if (mobDmg) for (const m of this.mobs) if (!m.dead && Math.hypot(m.a.x - x, m.a.y - y) < r + 6) this.hitMob(m, mobDmg, [x, y], 200);
    if (mobDmg && friendly) g.hitPeers(x, y, r + 6, mobDmg * 0.5);
    if (this.s.loc === 'quarry') for (const k of [...this.rocks]) if (Math.hypot(k.x - x, k.y - y) < r) this.hitRock(k, 3);
  }

  // ---------- камни
  hitRock(k: RockS, dmg: number) {
    const g = this.g;
    if (k.k === 'chest') { if (k.hp === 2) { k.hp = 1; g.hurt(6, k.x, k.y); g.say('Сундук укусил! Это мимик!'); g.tweens.add({ targets: k.s, scaleY: { from: 1.3, to: 1 }, duration: 160, yoyo: true, repeat: 2 }); return; }
      this.rocks = this.rocks.filter((r) => r !== k); k.s.destroy(); g.poof(k.x, k.y); this.s.coins += 200; g.float(k.x, k.y - 30, '+200 монет', 0xf2cd5c); g.egg('mimic', 'Сундук-мимик! +200 монет'); return; }
    k.hp -= dmg; k.s.setTintFill(0xffffff); g.time.delayedCall(60, () => k.s.active && k.s.clearTint());
    g.tweens.add({ targets: k.s, x: k.x + 1.5, duration: 40, yoyo: true, repeat: 1 }); audio.sfx('hit');
    for (let i = 0; i < 5; i++) { const o = g.add.image(k.x, k.y - 8, 'glow').setTint(0xbab0a8).setScale(0.05).setDepth(k.y + 5); g.tweens.add({ targets: o, x: k.x + (Math.random() - 0.5) * 26, y: k.y - 4 - Math.random() * 14, alpha: 0, duration: 380, onComplete: () => o.destroy() }); }
    if (k.hp > 0) return;
    this.rocks = this.rocks.filter((r) => r !== k); k.s.destroy(); g.poof(k.x, k.y);
    for (const [it, n] of k.drop) g.give(it, n); this.s.stats.ore++;
  }

  // ---------- кадр
  update(dt: number) {
    // «ИИ-враги» выключены — придуманные виды сразу уходят из каменоломни (обычные скелеты, слизни и т. п. остаются)
    if (!foeCfg.on) for (const m of this.mobs) if (m.foe && !m.dead) { m.dead = true; m.bar?.destroy(); m.a.spr.destroy(); this.g.actors = this.g.actors.filter((a) => a !== m.a); }
    const g = this.g, h = g.hero; this.heroGlow.setPosition(h.x, h.y - 10);
    this.spawnT += dt; if (this.spawnT > 6) { this.spawnT = 0; const far = this.M.spawns.filter(([x, y]) => Math.hypot(x - h.x, y - h.y) > 220); if (this.mobs.filter((m) => !m.d.boss).length < 16 && far.length) this.spawnAt(far[Math.floor(Math.random() * far.length)]); }
    for (const m of this.mobs) if (!m.dead) this.think(m, dt);
    this.mobs = this.mobs.filter((m) => !m.dead);
    for (const s of this.shots) { s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.o.setPosition(s.x, s.y - 10).setDepth(s.y + 30);
      if (qAt(this.M, s.x, s.y) === Q.WALL) s.life = 0;
      if (s.mine) { for (const m of this.mobs) if (!m.dead && Math.hypot(m.a.x - s.x, m.a.y - s.y) < 12) { this.hitMob(m, s.dmg * 1.5, [s.x, s.y]); s.life = 0; break; } continue; }
      if (Math.hypot(h.x - s.x, h.y - s.y) < 9) { s.life = 0; g.hurt(s.dmg, s.x, s.y); if (s.fx === 'burn') g.burnT = 2.5; if (s.fx === 'chill') g.slowT = 1.4; } }
    for (const s of this.shots) if (s.life <= 0) s.o.destroy(); this.shots = this.shots.filter((s) => s.life > 0);
  }
  private think(m: Mob, dt: number) {
    const g = this.g, h = g.hero, a = m.a; m.cd -= dt; m.inv -= dt; m.t1 -= dt; m.t2 -= dt;
    const dx = h.x - a.x, dy = h.y - a.y, d = Math.hypot(dx, dy), aggro = m.d.boss ? 170 : 120;
    // отдача
    if (Math.abs(m.vx) + Math.abs(m.vy) > 2) { const nx = a.x + m.vx * dt, ny = a.y + m.vy * dt; if (!g.blocked(nx, a.y, 4)) a.x = nx; if (!g.blocked(a.x, ny, 4)) a.y = ny; m.vx *= 0.85; m.vy *= 0.85; }
    const f = m.foe;
    if (f) {
      if (f.ab.includes('regen') && m.hp < m.max) m.hp = Math.min(m.max, m.hp + m.max * 0.025 * dt);
      if (f.ab.includes('shoot') && m.t1 <= 0 && d < f.shot.range && d > 30) { m.t1 = f.shot.cd; const v = 110; const o = g.add.image(a.x, a.y - 10, 'glow').setTint(Phaser.Display.Color.HexStringToColor(f.shot.color).color).setBlendMode(Phaser.BlendModes.ADD).setScale(0.22);
        this.shots.push({ o, x: a.x, y: a.y, vx: dx / d * v, vy: dy / d * v, life: f.shot.range / v + 0.3, dmg: f.shot.dmg, fx: f.ab.includes('burn') ? 'burn' : f.ab.includes('chill') ? 'chill' : '' }); audio.sfx('shot'); }
      if (f.ab.includes('dash') && m.t2 <= 0 && d < 100 && d > 30) { m.t2 = 3.5 + Math.random() * 2; m.vx = dx / d * 230; m.vy = dy / d * 230; }
      if (f.ab.includes('summon') && !m.child && m.t2 <= 0 && d < 120) { m.t2 = 9; if (this.mobs.length < 26) this.addMob('slime', a.x + 12, a.y + 4); }
    }
    // атака по кадру удара
    if (m.atkT > 0) { m.atkT -= dt; if (!m.hitDone && m.atkT <= m.hitAt) { m.hitDone = true; if (d < m.d.range + 10) { g.hurt(m.d.dmg, a.x, a.y); if (f?.ab.includes('burn')) g.burnT = 3; if (f?.ab.includes('chill')) g.slowT = 1.6; if (f?.ab.includes('drain')) m.hp = Math.min(m.max, m.hp + m.d.dmg); } } if (m.atkT > 0) return; }
    if (d < m.d.range + 6 && m.cd <= 0) {
      m.cd = m.d.boss ? 1.6 : 1.1; a.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : 3) : dy < 0 ? 2 : 0;
      const kk = K(m.d.base + m.d.atk), meta = MAN[kk];
      if (meta && meta.per > 1) { const dur = meta.per / (meta.fps || 10); m.atkT = dur; m.hitAt = dur - (meta.hit ?? meta.per / 2) / (meta.fps || 10); m.hitDone = false; g.playMode(a, m.d.atk as any, true); }
      else { m.atkT = 0.35; m.hitAt = 0.15; m.hitDone = false; m.vx = dx / d * 140; m.vy = dy / d * 140; }   // слизень — прыжок
      return;
    }
    if (d < aggro && d > m.d.range) { const sp = a.sp * (m.d.boss && m.hp < m.max / 2 ? 1.4 : 1); const old = a.sp; a.sp = sp; if (g.moveActorPub(a, dx, dy, dt)) g.playMode(a, 'walk'); a.sp = old; }
    else if (d >= aggro) { if (m.t2 < 0) { m.t2 = 2 + Math.random() * 3; a.tx = a.x + (Math.random() - 0.5) * 60; a.ty = a.y + (Math.random() - 0.5) * 40; } if (a.tx != null) { const ex = a.tx - a.x, ey = a.ty! - a.y; if (Math.hypot(ex, ey) > 3 && g.moveActorPub(a, ex, ey, dt)) g.playMode(a, 'walk'); else { a.tx = undefined; g.playMode(a, 'idle'); } } else g.playMode(a, 'idle'); }
    else g.playMode(a, 'idle');
    // полоска здоровья
    if (m.hp < m.max) { if (!m.bar) m.bar = g.add.graphics(); const w = m.d.boss ? 40 : 16, top = a.y - (MAN[K(m.d.base + 'idle')]?.fh ?? 40) * 0.62 - (m.d.boss ? 10 : 0);
      m.bar.clear().fillStyle(0x1a1420, 0.85).fillRect(a.x - w / 2 - 1, top - 1, w + 2, 4).fillStyle(m.d.boss ? 0xff6a4a : 0x7ae07a, 1).fillRect(a.x - w / 2, top, w * Math.max(0, m.hp / m.max), 2).setDepth(a.y + 1000); }
  }
  /** удар героя: дуга перед ним */
  heroStrike(px: number, py: number) {
    const dmg = 10 + this.s.pick * 4;
    for (const m of this.mobs) if (!m.dead && Math.hypot(m.a.x - px, m.a.y - 4 - py) < (m.d.boss ? 30 : 20)) this.hitMob(m, dmg, [this.g.hero.x, this.g.hero.y]);
    let best: RockS | null = null, bd = 18; for (const k of this.rocks) { const dd = Math.hypot(k.x - px, k.y - 4 - py); if (dd < bd) { bd = dd; best = k; } }
    if (best) this.hitRock(best, this.s.pick);
  }
  destroy() { this.mobs = []; this.rocks = []; this.shots = []; }
}
