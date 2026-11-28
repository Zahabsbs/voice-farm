// Оружие, способности, ловушки и фамильяры, созданные ИИ. Всё приходит из проверенных параметров (ai.ts → validateCreation),
// движок сам решает, как это летает и бьёт. Код от модели не исполняется.
import Phaser from 'phaser';
import { audio } from '@shared/starter/runtime';
import { MAN, key as K } from '../gfx/art';
import { TS } from '../world/map';
import { CROPS, ripe } from '../sim/sim';
import type { GameScene, Actor } from './GameScene';
import type { Mob } from './quarry';
import type { Made } from '../sim/sim';

const col = (h: string) => Phaser.Display.Color.HexStringToColor(h).color;
interface Proj { o: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite; x: number; y: number; vx: number; vy: number; life: number; max: number; dmg: number; fx: string[]; hit: Set<Mob>; kind: 'shoot' | 'throw' | 'fam' | 'reflect'; pvp?: boolean; spin?: boolean }
export class Powers {
  projs: Proj[] = []; cd: Record<string, number> = {}; wcd = 0; barrier = 0; barrierT = 0; reflectT = 0; speedT = 0; lightT = 0; orbitT = 0; orbs: Phaser.GameObjects.Sprite[] = []; orbHit = new Map<Mob, number>(); pvpOrbT = 0;
  handSpr: Phaser.GameObjects.Sprite | null = null; aura!: Phaser.GameObjects.Graphics; lightO: Phaser.GameObjects.Image | null = null; trapCd = new Map<string, number>(); famCd = new Map<Actor, number>();
  constructor(public g: GameScene) {}
  get s() { return this.g.s; }
  weapon(): Made | undefined { const id = this.s.equip; return id ? this.s.made.find((m) => m.id === id && m.c.kind === 'weapon') : undefined; }
  abilities(): Made[] { return this.s.made.filter((m) => m.c.kind === 'ability').slice(-4); }
  /** после смены локации: заново создать спрайт в руке и ауру */
  attach() {
    this.projs = []; this.orbs = []; this.orbitT = 0; this.handSpr = null; this.lightO = null;
    this.aura = this.g.add.graphics().setDepth(97500);
    const w = this.weapon(); if (w && this.g.textures.exists(K('mk' + w.id))) this.handSpr = this.g.add.sprite(0, 0, K('mk' + w.id), 0).setScale(0.9).setOrigin(0.5, 0.85);
  }
  equip(m: Made | null) { this.s.equip = m ? m.id : null; this.handSpr?.destroy(); this.handSpr = null; if (m && this.g.textures.exists(K('mk' + m.id))) this.handSpr = this.g.add.sprite(0, 0, K('mk' + m.id), 0).setScale(0.9).setOrigin(0.5, 0.85); this.g.heroBase(); }

  // ---------- атака оружием (в каменоломне; на ферме — просто взмах)
  attack(): boolean {
    const w = this.weapon(); if (!w?.c.weapon || this.wcd > 0) return !!w;
    const W = w.c.weapon, h = this.g.hero, d = [[0, 1], [-1, 0], [0, -1], [1, 0]][h.dir]; this.wcd = W.cooldown;
    if (W.attack === 'swing') { this.g.anim('slash'); this.swingFx(W.color); this.g.time.delayedCall(140, () => { this.g.q.mobs.forEach((m) => { if (!m.dead && Math.hypot(m.a.x - (h.x + d[0] * 14), m.a.y - (h.y - 4 + d[1] * 12)) < 14 + W.range * 5) this.hitMob(m, W.damage, W.fx, h.x, h.y); }); this.g.hitPeers(h.x + d[0] * 14, h.y - 4 + d[1] * 12, 14 + W.range * 5, W.damage * 0.5, W.fx); }); }
    if (W.attack === 'shoot') { this.g.anim('slash'); const v = 230; const o = this.g.add.image(h.x + d[0] * 10, h.y - 12, 'glow').setBlendMode(Phaser.BlendModes.ADD).setTint(col(W.color)).setScale(0.28, 0.16);
      this.projs.push({ o, x: h.x + d[0] * 10, y: h.y - 2 + d[1] * 6, vx: d[0] * v, vy: d[1] * v, life: W.range * TS / v + 0.2, max: 1, dmg: W.damage, fx: W.fx, hit: new Set(), kind: 'shoot' }); audio.sfx('shot'); }
    if (W.attack === 'throw') { const v = 200; const o = this.g.add.sprite(h.x, h.y - 12, K('mk' + w.id), 0).setScale(0.7); this.handSpr?.setVisible(false);
      this.projs.push({ o, x: h.x, y: h.y - 2, vx: d[0] * v, vy: d[1] * v, life: W.range * TS / v * 2 + 0.4, max: W.range * TS / v * 2 + 0.4, dmg: W.damage, fx: W.fx, hit: new Set(), kind: 'throw', spin: true }); audio.sfx('shot'); }
    if (W.attack === 'orbit') { this.orbitT = 6; this.orbs.forEach((o) => o.destroy()); this.orbs = [0, 1, 2].map(() => this.g.add.sprite(h.x, h.y, K('mk' + w.id), 0).setScale(0.55)); this.orbHit.clear(); audio.sfx('magic'); }
    return true;
  }
  private swingFx(c: string) { const h = this.g.hero, d = [[0, 1], [-1, 0], [0, -1], [1, 0]][h.dir]; const gfx = this.g.add.graphics().setDepth(h.y + 40).setBlendMode(Phaser.BlendModes.ADD);
    const a0 = Math.atan2(d[1], d[0]); gfx.lineStyle(3, col(c), 0.9).beginPath().arc(h.x, h.y - 8, 18, a0 - 1.1, a0 + 1.1).strokePath();
    if (this.handSpr) this.g.tweens.add({ targets: this.handSpr, angle: { from: -70, to: 70 }, duration: 160, yoyo: true });
    this.g.tweens.add({ targets: gfx, alpha: 0, duration: 220, onComplete: () => gfx.destroy() }); }
  hitMob(m: Mob, dmg: number, fx: string[], fx0: number, fy0: number) {
    const q = this.g.q; q.hitMob(m, dmg, [fx0, fy0], fx.includes('push') ? 260 : 120);
    if (fx.includes('burn')) { let n = 0; const t = this.g.time.addEvent({ delay: 500, repeat: 5, callback: () => { if (!m.dead) { m.hp -= 3; if (m.hp <= 0) q.hitMob(m, 1, [fx0, fy0]); } n++; } }); void t; m.a.spr.setTint(0xff9a5a); this.g.time.delayedCall(3000, () => m.a.spr.active && m.a.spr.clearTint()); }
    if (fx.includes('freeze')) { const sp = m.a.sp; m.a.sp = sp * 0.35; m.a.spr.setTint(0x8ad8ff); this.g.time.delayedCall(2200, () => { m.a.sp = sp; m.a.spr.active && m.a.spr.clearTint(); }); }
    if (fx.includes('explode')) q.boom(m.a.x, m.a.y, 28, 0, true, dmg * 0.6);
    if (fx.includes('heal_self')) this.s.hp = Math.min(100, this.s.hp + dmg * 0.15);
    if (fx.includes('chain')) { let from = m; const hit = new Set([m]); for (let i = 0; i < 2; i++) { const nx = q.mobs.filter((o) => !o.dead && !hit.has(o) && Math.hypot(o.a.x - from.a.x, o.a.y - from.a.y) < 60).sort((a, b) => Math.hypot(a.a.x - from.a.x, a.a.y - from.a.y) - Math.hypot(b.a.x - from.a.x, b.a.y - from.a.y))[0]; if (!nx) break;
      this.bolt(from.a.x, from.a.y - 10, nx.a.x, nx.a.y - 10, 0xa8c8ff); q.hitMob(nx, dmg * 0.6, [from.a.x, from.a.y]); hit.add(nx); from = nx; } }
  }
  bolt(x1: number, y1: number, x2: number, y2: number, c: number) { const gfx = this.g.add.graphics().setDepth(98000).setBlendMode(Phaser.BlendModes.ADD); gfx.lineStyle(2, c, 1).beginPath(); gfx.moveTo(x1, y1);
    for (let i = 1; i < 6; i++) gfx.lineTo(x1 + (x2 - x1) * i / 6 + (Math.random() - 0.5) * 8, y1 + (y2 - y1) * i / 6 + (Math.random() - 0.5) * 8); gfx.lineTo(x2, y2).strokePath(); this.g.tweens.add({ targets: gfx, alpha: 0, duration: 200, onComplete: () => gfx.destroy() }); }

  // ---------- способности
  cast(i: number) {
    const m = this.abilities()[i]; if (!m?.c.ability) { this.g.say('В этом слоте нет способности. Создай: «барьер», «дождь», «молния»…'); return; }
    const A = m.c.ability, left = (this.cd[m.id] || 0) - this.g.s.t; if (left > 0) { this.g.say(`«${m.c.name}» перезаряжается: ${Math.ceil(left)} с`); return; }
    this.cd[m.id] = this.g.s.t + A.cooldown; const s = this.s, h = this.g.hero, R = 40 + A.power * 14; let msg = m.c.name;
    switch (A.effect) {
      case 'rain': { let n = 0; for (const p of Object.values(s.plots)) if (!p.wet && !ripe(p)) { p.wet = true; n++; } this.g.redrawPlots(); this.g.rainFx(); msg = n ? `Полито грядок: ${n}` : 'Дождь прошёл, поливать нечего'; break; }
      case 'grow': { let n = 0; for (const [k, p] of Object.entries(s.plots)) { const [x, y] = k.split(',').map(Number); if (Math.hypot(x * TS - h.x, y * TS - h.y) < R * 1.5 && !ripe(p)) { p.grow++; n++; } } this.g.redrawPlots(); msg = n ? `Подросло: ${n}` : 'Рядом нечему расти'; break; }
      case 'harvest': { let n = 0; for (const [k, p] of Object.entries({ ...s.plots })) { const [x, y] = k.split(',').map(Number); if (Math.hypot(x * TS - h.x, y * TS - h.y) < R * 1.5 && ripe(p)) { delete s.plots[k]; this.g.give(p.crop, 1); n++; } } this.g.redrawPlots(); msg = n ? `Собрано: ${n}` : 'Рядом нет спелого'; break; }
      case 'heal': s.hp = Math.min(100, s.hp + 15 * A.power); msg = 'Здоровье восстановлено'; break;
      case 'speed': this.speedT = A.duration; msg = `Быстрые ноги на ${Math.round(A.duration)} с`; break;
      case 'light': this.lightT = A.duration * 2; msg = 'Светло!'; break;
      case 'coins': { const c = 4 * A.power; s.coins += c; msg = `+${c} монет`; break; }
      case 'explode': this.g.q.boom(h.x, h.y, R, 0, true, 18 * A.power); msg = 'Бабах!'; break;
      case 'shield': this.barrier = Math.min(60, 10 + A.power * 10); this.barrierT = A.duration; msg = `Барьер ${this.barrier} на ${Math.round(A.duration)} с`; break;
      case 'reflect': this.reflectT = Math.min(8, A.duration); msg = 'Зеркальная аура'; break;
      case 'smite': { const t = this.g.q.mobs.filter((o) => !o.dead && Math.hypot(o.a.x - h.x, o.a.y - h.y) < R * 2).slice(0, 3); for (const o of t) { this.bolt(o.a.x, o.a.y - 60, o.a.x, o.a.y - 6, 0xfff070); this.g.q.hitMob(o, 15 * A.power, [h.x, h.y]); } this.g.cameras.main.flash(80, 255, 250, 200); msg = t.length ? `Молния: ${t.length}` : 'Молния ударила в пустоту'; break; }
      case 'feed_all': { for (const a of this.g.actors) if (a.tag && a.tag !== 'dog') { a.daily = -1; this.g.float(a.x, a.y - 30, '♥', 0xff7a9a); } msg = 'Звери накормлены и довольны'; break; }
      case 'quake': { let n = 0; for (const k of [...this.g.q.rocks]) if (Math.hypot(k.x - h.x, k.y - h.y) < R * 1.4) { this.g.q.hitRock(k, 99); n++; } this.g.cameras.main.shake(300, 0.008); msg = n ? `Разбито камней: ${n}` : 'Земля дрогнула'; break; }
    }
    this.g.poof(h.x, h.y); this.g.say(msg); audio.sfx('magic');
  }
  /** входящий урон проходит через барьер, щит в руке и отражение; src — моб при касании */
  shieldDamage(dmg: number) { const w = this.weapon(); if (w?.c.weapon?.block) dmg *= 1 - w.c.weapon.block; if (this.barrier > 0) { const ab = Math.min(this.barrier, dmg); this.barrier -= ab; dmg -= ab; if (this.barrier <= 0) this.g.float(this.g.hero.x, this.g.hero.y - 40, 'барьер лопнул', 0x9be7ff); } return dmg; }

  // ---------- кадр
  update(dt: number) {
    const g = this.g, h = g.hero, q = g.q, inQ = this.s.loc === 'quarry';
    this.wcd = Math.max(0, this.wcd - dt); if (this.barrierT > 0 && (this.barrierT -= dt) <= 0) this.barrier = 0; if (this.reflectT > 0) this.reflectT -= dt; if (this.speedT > 0) this.speedT -= dt;
    h.spd = this.speedT > 0 ? 1.6 : 1;
    if (this.lightT > 0) { this.lightT -= dt; if (!this.lightO) this.lightO = g.add.image(h.x, h.y, 'glow').setBlendMode(Phaser.BlendModes.ADD).setTint(0xfff0c0).setScale(6).setAlpha(0.5).setDepth(96001); this.lightO.setPosition(h.x, h.y - 10); } else if (this.lightO) { this.lightO.destroy(); this.lightO = null; }
    // оружие в руке
    if (this.handSpr) { const side = h.dir === 1 ? -1 : 1; this.handSpr.setPosition(h.x + side * 7, h.y - 10).setDepth(h.dir === 2 ? h.y - 1 : h.y + 1).setFlipX(side < 0); }
    // аура барьера / отражения
    this.aura.clear(); if (this.barrier > 0) this.aura.lineStyle(1.5, 0x9be7ff, 0.6 + 0.2 * Math.sin(g.s.t * 6)).strokeEllipse(h.x, h.y - 10, 24, 26).fillStyle(0x7fd3ff, 0.12).fillEllipse(h.x, h.y - 10, 24, 26);
    if (this.reflectT > 0) { for (let i = 0; i < 3; i++) { const a = g.s.t * 4 + i * 2.09; this.aura.lineStyle(1, 0xffe07a, 0.8).beginPath().arc(h.x, h.y - 10, 14, a, a + 0.9).strokePath(); } }
    // снаряды игрока
    for (const p of this.projs) {
      p.life -= dt; if (p.kind === 'throw' && p.life < p.max / 2) { const dx = h.x - p.x, dy = h.y - p.y, d = Math.hypot(dx, dy) || 1, v = Math.hypot(p.vx, p.vy); p.vx += (dx / d * v - p.vx) * Math.min(1, dt * 6); p.vy += (dy / d * v - p.vy) * Math.min(1, dt * 6); if (d < 10) p.life = 0; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.o.setPosition(p.x, p.y - 10).setDepth(p.y + 30); if (p.spin) p.o.angle += dt * 900;
      if (inQ && q.blocked(p.x, p.y, 1) && p.kind !== 'throw') { p.life = 0; if (p.fx.includes('explode')) q.boom(p.x, p.y, 26, 0, true, p.dmg * 0.6); }
      if (p.life > 0 && !p.pvp && p.kind !== 'fam' && this.g.hitPeers(p.x, p.y, 12, p.dmg * 0.5, p.fx, 1)) { p.pvp = true; if (p.kind !== 'throw' && !p.fx.includes('pierce')) p.life = 0; }
      for (const m of q.mobs) if (!m.dead && !p.hit.has(m) && Math.hypot(m.a.x - p.x, m.a.y - 6 - p.y) < 12) { p.hit.add(m); this.hitMob(m, p.dmg, p.fx, p.x, p.y); if (p.kind !== 'throw' && !p.fx.includes('pierce')) { p.life = 0; break; } }
    }
    for (const p of this.projs) if (p.life <= 0) { p.o.destroy(); if (p.kind === 'throw') this.handSpr?.setVisible(true); } this.projs = this.projs.filter((p) => p.life > 0);
    // кружащее оружие
    if (this.orbitT > 0) { this.orbitT -= dt; const W = this.weapon()?.c.weapon; this.orbs.forEach((o, i) => { const a = g.s.t * 4 + i * 2.09; o.setPosition(h.x + Math.cos(a) * 24, h.y - 8 + Math.sin(a) * 14).setDepth(h.y + Math.sin(a) * 14); o.angle += dt * 400;
        if (W) for (const m of q.mobs) if (!m.dead && Math.hypot(m.a.x - o.x, m.a.y - 8 - o.y) < 12 && (this.orbHit.get(m) || 0) < g.s.t) { this.orbHit.set(m, g.s.t + 0.5); this.hitMob(m, W.damage, W.fx, o.x, o.y); } if (W && this.pvpOrbT < g.s.t && g.hitPeers(o.x, o.y + 8, 12, W.damage * 0.4, W.fx, 1)) this.pvpOrbT = g.s.t + 0.6; });
      if (this.orbitT <= 0) { this.orbs.forEach((o) => o.destroy()); this.orbs = []; } }
    // отражение вражеских снарядов (в каменоломне); фамильяры и ловушки работают и на ферме — ночью там крысы
    if (inQ && this.reflectT > 0) for (const sh of q.shots) if (Math.hypot(sh.x - h.x, sh.y - h.y) < 22 && !sh.mine) { sh.vx *= -1.3; sh.vy *= -1.3; sh.mine = true; sh.life = 1.2; }
    // фамильяры стреляют сами
    for (const a of g.actors) { const at = a.made?.c.attack; if (!at) continue; if ((this.famCd.get(a) || 0) > g.s.t) continue;
      const t = q.mobs.filter((m) => !m.dead && Math.hypot(m.a.x - a.x, m.a.y - a.y) < at.range * TS).sort((x, y) => Math.hypot(x.a.x - a.x, x.a.y - a.y) - Math.hypot(y.a.x - a.x, y.a.y - a.y))[0]; if (!t) continue;
      this.famCd.set(a, g.s.t + at.cooldown); const dx = t.a.x - a.x, dy = t.a.y - a.y, d = Math.hypot(dx, dy) || 1, v = 200; const o = g.add.image(a.x, a.y - 14, 'glow').setBlendMode(Phaser.BlendModes.ADD).setTint(col(at.color)).setScale(0.18);
      this.projs.push({ o, x: a.x, y: a.y - 4, vx: dx / d * v, vy: dy / d * v, life: at.range * TS / v + 0.2, max: 1, dmg: at.damage, fx: [], hit: new Set(), kind: 'fam' }); }
    // ловушки
    for (const a of g.actors) { const tr = a.made?.c.trap; if (!tr) continue; if ((this.trapCd.get(a.made!.id) || 0) > g.s.t) continue;
      const m = q.mobs.find((o) => !o.dead && Math.hypot(o.a.x - a.x, o.a.y - a.y) < 14); if (!m) continue; this.trapCd.set(a.made!.id, g.s.t + 4);
      if (tr.effect === 'explode') q.boom(a.x, a.y, 34, 0, true, tr.damage); else { this.hitMob(m, tr.damage, tr.effect === 'freeze' ? ['freeze'] : [], a.x, a.y); }
      g.tweens.add({ targets: a.spr, scaleY: { from: 1.3, to: 1 }, duration: 200 }); }
  }
}
export { CROPS };
