// Player FPS counter (UI kit component for every game): a small corner chip «60 FPS · 16.7 мс · пинг 12 мс».
// FPS = frames presented in the last second; мс = average real frame time (tells a browser cap — e.g. a steady 33.3 ms from
// a laptop energy saver — from a real slowdown, where the frame time jumps around); пинг = round trip to the host (clients).
// The game shows it from a settings checkbox («Показывать FPS») and a rebindable hotkey (F3 by default) and gives it a slot
// in its Layout, so it is counted in the screen budget like any HUD panel (review kind 'fps').
//   const fps = new FpsCounter(scene, 30);  each frame: fps.update(time, on, ping); then fps.at(x, y) at a Layout slot (fps.w × fps.h)
import Phaser from 'phaser';
import { Panel, label, THEME } from './kit';

export class FpsCounter {
  p: Panel; t: Phaser.GameObjects.BitmapText; w = 0; h = 17; on = false;
  private frames: number[] = []; private last = 0; private shownAt = 0; private sig = '';
  constructor(public scene: Phaser.Scene, depth = 30, color = THEME.ink) {
    this.p = new Panel(scene, 'hud', 0, 0, 16, 16, depth, { kind: 'fps' });
    this.t = label(scene, 0, 0, '', color, depth + 0.5);
    this.setVisible(false);
  }
  /** call every frame (also while hidden: the numbers are ready the moment it is switched on) */
  update(time: number, on: boolean, ping: number | null = null) {
    const now = performance.now(); const dt = this.last ? now - this.last : 16.7; this.last = now;
    this.frames.push(now, dt); while (this.frames.length && this.frames[0] < now - 1000) this.frames.splice(0, 2);
    if (on !== this.on) { this.on = on; this.setVisible(on); this.shownAt = -1e9; }
    if (!on) return;
    if (time - this.shownAt < 250 && this.sig) return;     // text cache: redraw 4 times a second
    this.shownAt = time;
    const st = this.stats;
    const s = Math.round(st.fps) + ' FPS · ' + st.ms.toFixed(1) + ' мс' + (ping !== null ? ' · пинг ' + (ping < 0 ? '—' : Math.round(ping) + ' мс') : '');
    if (s !== this.sig) { this.sig = s; this.t.setText(s); this.w = this.t.width + 10; }
  }
  at(x: number, y: number) { this.p.set(x, y, this.w, this.h); this.t.setPosition(x + 5, y); return this; }
  setVisible(v: boolean) { this.p.setVisible(v); this.t.setVisible(v); return this; }
  /** numbers (also for tests): frames in the last second, average frame time, the text shown */
  get stats() { const n = this.frames.length / 2; let sum = 0; for (let i = 1; i < this.frames.length; i += 2) sum += this.frames[i]; return { fps: n, ms: n ? sum / n : 0, text: this.sig }; }
  destroy() { this.p.destroy(); this.t.destroy(); }
}
