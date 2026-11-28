// Живое меню: ферма за меню, медленный пролёт камеры. Те же запечённые объекты и автотайловая земля, что в игре.
import Phaser from 'phaser';
import { makeWorld, TS } from '../world/map';
import { paintWorld } from '../world/terrain';
import { MAN, key as K, dirFrame } from './art';
import { tgCorner } from '../ui/style';
export function menuBg(scene: Phaser.Scene, W: number, H: number) {
  const w = makeWorld(7); if (!scene.textures.exists('ground_menu')) scene.textures.addCanvas('ground_menu', paintWorld(w).canvas);
  const c = scene.add.container(0, 0).setDepth(-10); c.add(scene.add.image(0, 0, 'ground_menu').setOrigin(0, 0));
  const objs: Phaser.GameObjects.Sprite[] = [];
  for (const o of w.objs) { const k = K(o.k), m = MAN[k]; if (!m || Math.abs(o.x - 56 * TS) > 520 || Math.abs(o.y - 36 * TS) > 320) continue; const s = scene.add.sprite(o.x, o.y, k, dirFrame(k, 0)).setOrigin(m.ox, m.oy); objs.push(s); }
  const walkers: { s: Phaser.GameObjects.Sprite; x: number; y: number; vx: number; base: string }[] = [];
  for (const [b, x, y] of [['cow', 64, 39], ['sheep', 69, 41], ['cow', 71, 38], ['pig', 66, 42], ['chicken', 57, 42], ['chicken', 58, 41]] as const) {
    const k = K(b + 'walk'), m = MAN[k] || MAN[K(b)]; const s = scene.add.sprite(x * TS, y * TS, MAN[k] ? k : K(b), 0).setOrigin(m.ox, m.oy); if (MAN[k]) s.play(`${k}_3`); objs.push(s); walkers.push({ s, x: x * TS, y: y * TS, vx: 6 + Math.random() * 6, base: b });
  }
  objs.sort((a, b) => a.y - b.y); c.add(objs);
  const vig = scene.add.rectangle(0, 0, W, H, 0x0c0a12, 0.35).setOrigin(0, 0).setDepth(-9);
  let t = 0; const cx = 52 * TS, cy = 36 * TS;
  const tick = (_t: number, d: number) => { t += d / 1000; const x = cx + Math.sin(t * 0.05) * 110 - W / 2, y = cy + Math.cos(t * 0.04) * 40 - H / 2; c.setPosition(-Math.round(x), -Math.round(y));
    for (const w2 of walkers) { w2.x += w2.vx * d / 1000 * Math.sign(Math.sin(t * 0.2 + w2.y)); const dir = Math.sin(t * 0.2 + w2.y) > 0 ? 3 : 1; const k = K(w2.base + 'walk'); if (MAN[k] && w2.s.anims.currentAnim?.key !== `${k}_${dir}`) w2.s.play(`${k}_${dir}`); w2.s.x = Math.round(w2.x); } };
  scene.events.on('update', tick); tgCorner(true);
  return { destroy: () => { scene.events.off('update', tick); c.destroy(); vig.destroy(); tgCorner(false); } };
}
