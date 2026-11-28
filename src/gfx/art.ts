// Весь арт мира — запечённые атласы Кузницы 2.5D (tools/art/world25.ts → src/assets/w). Здесь только регистрация.
// Кадры «вид-major»: направление × кадры. 4 направления: 0 — к зрителю (вниз), 1 — влево, 2 — от зрителя (вверх), 3 — вправо.
import Phaser from 'phaser';
import { style, ramp, forge, toCanvas, ellipse } from '@shared/forge/core';
import manifest from '../assets/w/manifest.json';
export interface Meta { fw: number; fh: number; n: number; cols: number; ox: number; oy: number; foot: number; per: number; fps: number; loop: boolean; speed: number; hit: number | null }
export const MAN = manifest as Record<string, Meta>;
const PNG = import.meta.glob('../assets/w/*.png', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
const IMG: Record<string, HTMLImageElement> = {};
export const key = (k: string) => k.replace(/[^a-z0-9]/gi, '');

/** до старта Phaser: раскодировать все атласы */
export function decodeArt(): Promise<void> {
  return Promise.all(Object.entries(PNG).map(([p, url]) => new Promise<void>((res) => { const im = new Image(); im.onload = () => { IMG[p.split('/').pop()!.slice(0, -4)] = im; res(); }; im.onerror = () => res(); im.src = url; }))).then(() => undefined);
}
export const S = style({ outline: '#1a1420', ramps: { gold: ramp('#f2be3a', { n: 5, at: 2 }) } });
export function installArt(scene: Phaser.Scene) {
  const tx = scene.textures;
  for (const [k, m] of Object.entries(MAN)) {
    if (tx.exists(k) || !IMG[k]) continue;
    tx.addSpriteSheet(k, IMG[k], { frameWidth: m.fw, frameHeight: m.fh });
    if (m.per > 1) for (let d = 0; d < m.n / m.per; d++) scene.anims.create({ key: `${k}_${d}`, frames: scene.anims.generateFrameNumbers(k, { start: d * m.per, end: d * m.per + m.per - 1 }), frameRate: m.fps || 8, repeat: m.loop ? -1 : 0 });
  }
  if (!tx.exists('coin')) tx.addCanvas('coin', toCanvas(forge(S, { w: 10, h: 10, parts: [{ name: 'coin', shape: ellipse(5, 5, 4, 4), mat: 'gold', round: 2 }] })));
  // мягкая тень и свечение (эффекты, не объекты)
  if (!tx.exists('shadow')) { const c = document.createElement('canvas'); c.width = 24; c.height = 10; const g = c.getContext('2d')!; const gr = g.createRadialGradient(12, 5, 1, 12, 5, 12); gr.addColorStop(0, 'rgba(20,16,32,.45)'); gr.addColorStop(1, 'rgba(20,16,32,0)'); g.fillStyle = gr; g.scale(1, 0.42); g.beginPath(); g.arc(12, 12, 12, 0, 7); g.fill(); tx.addCanvas('shadow', c); }
  if (!tx.exists('glow')) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(1, 'rgba(255,240,200,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); tx.addCanvas('glow', c); }
}
/** кадр направления для статичного атласа (1, 2 или 4 стороны) */
export const dirFrame = (k: string, dir: number) => { const m = MAN[k]; return m ? Math.min(m.n - 1, m.n >= 4 ? dir : 0) : 0; };
/** первый кадр атласа как маленький холст (иконки в DOM-окнах) */
export function iconCanvas(k: string, size = 44): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = c.height = size; const m = MAN[k], im = IMG[k]; if (!m || !im) return c;
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false; const sc = Math.min(size / m.fw, size / m.fh) * 1.35; const w = m.fw * sc, h = m.fh * sc;
  g.drawImage(im, 0, 0, m.fw, m.fh, (size - w) / 2 + (0.5 - m.ox) * w * 0.4, size - h + (1 - m.oy) * h * 0.6, w, h); return c;
}
