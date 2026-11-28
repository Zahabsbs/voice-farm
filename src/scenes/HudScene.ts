// HUD поверх мира. Слева сверху: день, время, монеты, здоровье. Справа сверху: задание и кнопки «Меню» и «Создать».
// По центру сверху: крупные сообщения. Слева снизу: что подобрал. Внизу: семена (ферма) и «в руках» + способности (справа).
import Phaser from 'phaser';
import { input } from '@shared/starter/runtime';
import { Panel, HintRow, label, THEME } from '@shared/ui/kit';
import { CROP_ORDER } from '../sim/sim';
import { MAN, key as K } from '../gfx/art';
import type { GameScene } from './GameScene';

interface Btn { r: Phaser.Geom.Rectangle; on: () => void }
export class HudScene extends Phaser.Scene {
  g!: GameScene; p!: Panel; t!: Phaser.GameObjects.BitmapText; coin!: Phaser.GameObjects.Image; q!: Panel; qt!: Phaser.GameObjects.BitmapText; hint!: HintRow; bar!: Phaser.GameObjects.Container; barW = 0; private sig = '';
  hp!: Panel; hpg!: Phaser.GameObjects.Graphics; ab!: Phaser.GameObjects.Container; abg!: Phaser.GameObjects.Graphics; private absig = ''; private abW = 0;
  note!: Panel; noteT!: Phaser.GameObjects.BitmapText; private noteUntil = 0; feed: { o: Phaser.GameObjects.Container; t: number }[] = []; btns: Btn[] = []; bm!: Phaser.GameObjects.Container;
  constructor() { super('Hud'); }
  create() {
    this.g = this.scene.get('Game') as GameScene;
    this.p = new Panel(this, 'hud', 4, 4, 120, 22, 10, { kind: 'hud' }); this.t = label(this, 10, 9, '', THEME.ink, 11); this.coin = this.add.image(0, 0, 'itcoin', 0).setDepth(11).setOrigin(0.5, 0.5);
    this.hp = new Panel(this, 'hud', 4, 28, 110, 14, 10, { kind: 'hud' }); this.hpg = this.add.graphics().setDepth(11);
    this.q = new Panel(this, 'hud', 0, 4, 120, 22, 10, { kind: 'hud' }); this.qt = label(this, 0, 9, '', THEME.ink, 11);
    this.note = new Panel(this, 'window', 0, 30, 100, 24, 20, { kind: 'toast' }); this.noteT = label(this, 0, 36, '', THEME.ink, 21); this.note.setVisible(false); this.noteT.setVisible(false);
    this.ab = this.add.container(0, 0).setDepth(10); this.abg = this.add.graphics().setDepth(12); this.bm = this.add.container(0, 0).setDepth(10);
    this.hint = new HintRow(this, 10); this.bar = this.add.container(0, 0).setDepth(10);
    this.makeButtons(); this.scale.on('resize', () => { this.makeButtons(); this.layout(); }); this.dirty(); this.layout();
    this.g.events.once('shutdown', () => this.scene.stop());
  }
  bind(g: GameScene) { this.g = g; this.dirty(); }
  dirty() { this.sig = ''; this.absig = ''; }
  /** клик по HUD не должен превращаться в удар в мире */
  hit(p: Phaser.Input.Pointer) { return this.btns.some((b) => b.r.contains(p.x, p.y)) || (p.y > this.scale.gameSize.height - 40 && Math.abs(p.x - this.scale.gameSize.width / 2) < this.barW / 2 + 4); }
  private makeButtons() {
    this.bm.removeAll(true); this.btns = []; const W = this.scale.gameSize.width; let x = W - 4;
    for (const [txt, on] of [['Меню', () => this.g.openSettingsWin('inv')], ['✨ Создать', () => this.g.openCreate()]] as const) {
      const l = label(this, 0, 0, txt, txt.startsWith('✨') ? THEME.accent : THEME.ink, 0); const w = l.width + 14; x -= w; const pn = new Panel(this, 'button', x, 30, w, 20, 10); l.setPosition(x + 7, 34);
      this.bm.add([...pn.objs, l]); this.btns.push({ r: new Phaser.Geom.Rectangle(x, 30, w, 20), on }); x -= 4; }
    this.input.off('pointerdown'); this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { for (const b of this.btns) if (b.r.contains(p.x, p.y)) { b.on(); return; } });
  }
  private layout() { const W = this.scale.gameSize.width, H = this.scale.gameSize.height; this.bar.setPosition(Math.round((W - this.barW) / 2), H - 34); void W; }
  /** крупное сообщение по центру сверху; держится по длине текста */
  notice(text: string) { const W = this.scale.gameSize.width; this.noteT.setText(this.wrap(text, Math.min(70, Math.floor(W / 7.5)))); const w = this.noteT.width + 20, h = this.noteT.height + 12; const x = Math.round((W - w) / 2);
    this.note.set(x, 54, w, h); this.noteT.setPosition(x + 10, 60); this.note.setVisible(true); this.noteT.setVisible(true); this.noteUntil = this.time.now + Math.min(7000, 2600 + text.length * 55); }
  private wrap(t: string, n: number) { const out: string[] = []; let line = ''; for (const w of t.split(' ')) { if ((line + ' ' + w).trim().length > n) { out.push(line.trim()); line = w; } else line += ' ' + w; } out.push(line.trim()); return out.join('\n'); }
  /** лента подобранного слева снизу: значок + текст */
  pickup(icon: string, text: string) { const c = this.add.container(8, 0).setDepth(15); const pn = new Panel(this, 'hud', 0, 0, 10, 20, 15); const has = MAN[icon] && this.textures.exists(icon);
    const im = has ? this.add.image(11, 18, icon, 0).setOrigin(MAN[icon].ox, MAN[icon].oy).setScale(Math.min(1, 18 / MAN[icon].fh * 1.4)) : null; const l = label(this, has ? 22 : 6, 4, text, THEME.ink, 0); pn.set(0, 0, l.x + l.width + 8, 20);
    c.add([...pn.objs, ...(im ? [im] : []), l]); this.feed.unshift({ o: c, t: this.time.now + 3200 }); if (this.feed.length > 5) this.feed.pop()!.o.destroy(); }
  private renderBar() {
    const s = this.g.s; this.bar.removeAll(true); let x = 0;
    CROP_ORDER.forEach((c, i) => { const has = s.seeds[c] || 0, sel = s.sel === c;
      const pn = new Panel(this, 'hud', 0, 0, 30, 30, 10); const k = K(c + '2'), m = MAN[k];
      const hi = this.add.rectangle(0, 0, 30, 30).setOrigin(0, 0).setStrokeStyle(2, 0xf2cd5c).setVisible(sel);
      const ic = this.add.image(15, 25, k, 0).setOrigin(m.ox, m.oy).setAlpha(has ? 1 : 0.35);
      const n = label(this, 0, 16, String(has), has ? THEME.ink : THEME.inkDim, 0); n.setX(27 - n.width); const kk = label(this, 3, -1, String(i + 1), sel ? THEME.accent : THEME.inkDim, 0);
      const box = this.add.container(x, 0, [...pn.objs, ic, hi, n, kk]); this.bar.add(box); x += 33; });
    this.barW = x - 3; this.layout();
  }
  update() {
    const g = this.g; if (!g?.s || !g.sys.isActive()) return; const s = g.s, W = this.scale.gameSize.width, H = this.scale.gameSize.height, now = this.time.now;
    const sig = JSON.stringify([s.seeds, s.sel, s.loc]); if (sig !== this.sig) { this.sig = sig; this.renderBar(); } this.bar.setVisible(s.loc !== 'quarry');
    const hh = Math.floor(s.hour), mm = Math.floor((s.hour % 1) * 6) * 10;
    this.t.setText(`День ${s.day}   ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}       ${s.coins}`);
    this.p.set(4, 4, this.t.width + 14, 22); this.coin.setPosition(10 + this.t.width - String(s.coins).length * 6 - 9, 15);
    this.hpg.clear(); const k = Math.max(0, s.hp / 100); this.hp.set(4, 28, 110, 14); this.hpg.fillStyle(0x1a1420, 1).fillRect(9, 32, 100, 6).fillStyle(k > 0.5 ? 0x7ae07a : k > 0.25 ? 0xf2cd5c : 0xff6a5a, 1).fillRect(9, 32, 100 * k, 6);
    if (g.pw.barrier > 0) this.hpg.fillStyle(0x9be7ff, 1).fillRect(9, 31, Math.min(100, g.pw.barrier * 1.6), 2);
    const ores = ['stone', 'copper', 'iron', 'gold', 'crystal'].reduce((a, k2) => a + (s.inv[k2] || 0), 0);
    const night = s.hour >= 21 || s.hour < 5;
    const qs = s.loc === 'quarry' ? `Добыча: ${ores} · побед: ${s.stats.kills}` : night ? 'Ночь: гони крыс с грядок (Пробел)' : ['Собери урожай (E у грядки)', 'Продай урожай в лавке (деревня)', 'Создай что-нибудь с ИИ (T)', 'Загляни в каменоломню (юг)', 'Обустраивай ферму'][Math.min(4, s.quest)];
    this.qt.setText(qs); this.q.set(W - this.qt.width - 18, 4, this.qt.width + 14, 22); this.qt.setPosition(W - this.qt.width - 11, 9);
    // в руках + способности — справа снизу, целиком в экране
    const abs = g.pw.abilities(), wpn = g.pw.weapon(); const asig = abs.map((a) => a.id).join() + '|' + (wpn?.id || '') + s.loc + g.s.made.length;
    if (asig !== this.absig) { this.absig = asig; this.ab.removeAll(true); let x = 0;
      const slot = (key: string, tex: string | null, cap: string) => { const pn = new Panel(this, 'hud', x, 0, 30, 30, 10); const kk = tex ? tex.replace(/[^a-z0-9]/gi, '') : ''; const im = kk && this.textures.exists(kk) ? this.add.image(x + 15, 15, kk, 0).setDisplaySize(24, 24) : null; const l = label(this, x + 2, -2, key, THEME.accent, 0); this.ab.add([...pn.objs, ...(im ? [im] : []), l]); if (cap) { const c = label(this, x, 31, cap, THEME.inkDim, 0); this.ab.add(c); } x += 33; };
      if (wpn || s.loc === 'quarry' || g.s.made.some((m) => m.c.kind === 'weapon')) slot(input.label('swap'), wpn ? 'mk' + wpn.id : s.loc === 'quarry' ? 'itpickaxe' : null, '');
      abs.forEach((a, i) => slot(input.label('ab' + (i + 1)), 'mk' + a.id, ''));
      this.abW = x - 3; }
    const inHand = wpn ? wpn.c.name : s.loc === 'quarry' ? 'Кирка' : 'Руки';
    this.ab.setPosition(W - this.abW - 6, H - 34); this.abg.clear();
    abs.forEach((a, i) => { const left = (g.pw.cd[a.id] || 0) - s.t; if (left > 0) { const kk = Math.min(1, left / (a.c.ability?.cooldown || 1)); this.abg.fillStyle(0x0a0810, 0.65).fillRect(this.ab.x + (i + (this.abW > abs.length * 33 ? 1 : 0)) * 33 + 2, this.ab.y + 2 + 26 * (1 - kk), 26, 26 * kk); } });
    const t = g.hint(); this.hint.set(t ? [{ key: input.label('act') }, t.text, ' ', { key: input.label('attack') }, 'удар', ' ', { key: input.label('make') }, 'создать'] : [{ key: input.label('attack') }, `удар (${inHand})`, ' ', { key: input.label('make') }, 'создать', ' ', { key: input.label('inv') }, 'инвентарь']);
    this.hint.at(Math.round((W - this.hint.w) / 2), H - (s.loc === 'quarry' ? 8 : 36) - this.hint.h - 4);
    if (this.note.visible && now > this.noteUntil) { this.note.setVisible(false); this.noteT.setVisible(false); }
    let fy = H - (s.loc === 'quarry' ? 34 : 64); for (let i = this.feed.length - 1; i >= 0; i--) { const f = this.feed[i]; if (now > f.t) { f.o.destroy(); this.feed.splice(i, 1); } }
    this.feed.forEach((f, i) => { fy -= 23; f.o.setPosition(8, fy); f.o.setAlpha(Math.min(1, (f.t - now) / 500)); void i; });
  }
}
