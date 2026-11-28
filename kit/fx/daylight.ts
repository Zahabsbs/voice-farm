// Daylight FX for bright top-down pixel games (NO darkness, no vignette): floating dust motes in sunbeams, falling
// leaves that land and fade, gentle 1-px sway for tree crowns and grass tufts, and a tiny perf meter.
// All effects are pooled plain Images placed only around the camera, so they cost almost nothing.
import type Phaser from 'phaser';
import { hash2 } from '../gfx/noise';

/** create the small FX textures (idempotent) */
export function installDaylight(scene: Phaser.Scene) {
  const tx = scene.textures; if (tx.exists('fx_mote')) return;
  const mk = (key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; draw(g); tx.addCanvas(key, c); };
  mk('fx_mote', 3, 3, g => { g.fillStyle = 'rgba(255,250,220,0.55)'; g.fillRect(1, 0, 1, 3); g.fillRect(0, 1, 3, 1); g.fillStyle = '#fffbe6'; g.fillRect(1, 1, 1, 1); });
  mk('fx_mote1', 1, 1, g => { g.fillStyle = '#fff6d0'; g.fillRect(0, 0, 1, 1); });
  const leaf = (key: string, cols: string[]) => mk(key, 15, 5, g => { // 3 frames of 5x5: flat, tilted, edge-on
    g.fillStyle = cols[0]; g.fillRect(1, 2, 3, 1); g.fillRect(2, 1, 2, 3); g.fillStyle = cols[1]; g.fillRect(1, 3, 1, 1);
    g.fillStyle = cols[0]; g.fillRect(6, 1, 2, 2); g.fillRect(7, 2, 2, 2); g.fillStyle = cols[1]; g.fillRect(9, 3, 1, 1);
    g.fillStyle = cols[1]; g.fillRect(11, 2, 3, 1); g.fillStyle = cols[0]; g.fillRect(12, 2, 1, 1);
  });
  leaf('fx_leafA', ['#e0902e', '#a8501e']); leaf('fx_leafB', ['#d0602a', '#8a3a1a']); leaf('fx_leafC', ['#e8b840', '#a87a20']);
  for (const k of ['fx_leafA', 'fx_leafB', 'fx_leafC']) { const t = tx.get(k); for (let i = 0; i < 3; i++) t.add(i, 0, i * 5, 0, 5, 5); }
}

interface P { o: Phaser.GameObjects.Image; x: number; y: number; vx: number; vy: number; t: number; life: number; ph: number; kind: number; landY: number; landed: number }
export type ParticleMode = 'motes' | 'leaves' | 'off';
/** ambient particles around the camera; call update(dtMs, time) every frame, setMode() when the scene's look changes */
export class Ambient {
  pool: P[] = []; mode: ParticleMode = 'off'; enabled = true;
  constructor(public scene: Phaser.Scene, public max = 46, public depth = 49000, public groundDepth = -9400) {}
  setMode(m: ParticleMode) { if (m === this.mode) return; this.mode = m; for (const p of this.pool) p.o.destroy(); this.pool = []; }
  update(dtMs: number, time: number) {
    const cam = this.scene.cameras.main, v = cam.worldView, dt = Math.min(0.1, dtMs / 1000);
    if (this.mode === 'off' || !this.enabled) { for (const p of this.pool) p.o.setVisible(false); return; }
    const want = this.mode === 'motes' ? Math.round(this.max * 0.8) : Math.round(this.max * 0.6);
    while (this.pool.length < want) this.pool.push(this.spawn(v, true));
    for (const p of this.pool) {
      p.t += dt;
      if (this.mode === 'motes') {
        p.x += (p.vx + Math.sin(time / 900 + p.ph) * 3) * dt; p.y += (p.vy + Math.cos(time / 1300 + p.ph) * 2) * dt;
        const tw = 0.35 + 0.65 * Math.max(0, Math.sin(time / 600 + p.ph * 3));
        p.o.setAlpha(Math.min(1, p.t / 1.5, (p.life - p.t) / 1.5) * tw);
      } else {
        if (!p.landed) {
          p.x += (p.vx + Math.sin(time / 500 + p.ph) * 9) * dt; p.y += p.vy * dt;
          p.o.setFrame(Math.floor(time / 180 + p.ph * 7) % 3);
          if (p.y >= p.landY) { p.landed = p.t; p.o.setFrame(0).setDepth(this.groundDepth); }
          p.o.setAlpha(Math.min(1, p.t / 0.6));
        } else p.o.setAlpha(Math.max(0, 1 - (p.t - p.landed) / 2.5));
      }
      p.o.setPosition(Math.round(p.x), Math.round(p.y));
      const out = p.x < v.x - 40 || p.x > v.right + 40 || p.y < v.y - 60 || p.y > v.bottom + 40;
      if (p.t > p.life || out || (p.landed && p.t - p.landed > 2.5)) { p.o.destroy(); Object.assign(p, this.spawn(v, false)); }
    }
  }
  private spawn(v: Phaser.Geom.Rectangle, anywhere: boolean): P {
    const s = this.scene, r = Math.random;
    if (this.mode === 'motes') {
      const o = s.add.image(0, 0, r() < 0.3 ? 'fx_mote' : 'fx_mote1').setDepth(this.depth).setAlpha(0).setBlendMode(1 /* ADD */);
      return { o, x: v.x + r() * v.width, y: v.y + r() * v.height, vx: 2 + r() * 4, vy: -1 - r() * 3, t: 0, life: 5 + r() * 6, ph: r() * 6.28, kind: 0, landY: 0, landed: 0 };
    }
    const o = s.add.image(0, 0, ['fx_leafA', 'fx_leafB', 'fx_leafC'][Math.floor(r() * 3)], 0).setDepth(this.depth).setAlpha(0);
    const x = v.x + r() * v.width, y = anywhere ? v.y + r() * v.height * 0.8 : v.y - 10 - r() * 30;
    return { o, x, y, vx: 6 + r() * 6, vy: 12 + r() * 10, t: 0, life: 20, ph: r() * 6.28, kind: 1, landY: y + 40 + r() * 140, landed: 0 };
  }
  destroy() { for (const p of this.pool) p.o.destroy(); this.pool = []; }
}

/** gentle sway: objects drift ±amp px around their base x with a slow sine; positions stay whole pixels */
export class Sway {
  items: { o: Phaser.GameObjects.Image; bx: number; amp: number; ph: number; sp: number }[] = [];
  tufts: { o: Phaser.GameObjects.Image; x: number; ph: number }[] = [];
  add(o: Phaser.GameObjects.Image, amp = 1, sp = 1) { this.items.push({ o, bx: o.x, amp, ph: hash2(Math.round(o.x), Math.round(o.y), 3) * 6.28, sp: sp * (0.8 + hash2(Math.round(o.x), 1) * 0.4) }); return o; }
  /** grass tuft with a 3-frame strip (lean left / straight / right): frames follow a slow wind wave across x */
  tuft(o: Phaser.GameObjects.Image) { this.tufts.push({ o, x: o.x, ph: hash2(Math.round(o.x), Math.round(o.y), 5) }); return o; }
  update(time: number, view?: Phaser.Geom.Rectangle) {
    const gust = 0.6 + 0.4 * Math.sin(time / 4100);
    for (const it of this.items) { if (!it.o.visible) continue; if (view && (it.o.x < view.x - 64 || it.o.x > view.right + 64 || it.o.y < view.y - 32 || it.o.y > view.bottom + 96)) continue; const x = it.bx + Math.round(Math.sin(time / 1000 * it.sp + it.ph) * it.amp * gust); if (x !== it.o.x) it.o.x = x; }
    for (const t of this.tufts) { if (!t.o.visible) continue; if (view && (t.x < view.x - 16 || t.x > view.right + 16 || t.o.y < view.y - 16 || t.o.y > view.bottom + 16)) continue;
      const w = Math.sin(time / 700 - t.x / 40 + t.ph * 0.6) * gust; const f = w > 0.45 ? 2 : w < -0.65 ? 0 : 1; if ((t.o.frame.name as any) != f) t.o.setFrame(f); }
  }
}

/** rolling frame-time meter (perf check): avg fps and the 95th percentile frame time over the last N frames */
export class PerfMeter {
  ft: number[] = []; last = 0;
  constructor(public n = 240) {}
  tick(now = performance.now()) { if (this.last) { this.ft.push(now - this.last); if (this.ft.length > this.n) this.ft.shift(); } this.last = now; }
  reset() { this.ft = []; this.last = 0; }
  get stats() { const a = [...this.ft].sort((x, y) => x - y); const avg = a.reduce((s, v) => s + v, 0) / Math.max(1, a.length); return { frames: a.length, fps: avg ? 1000 / avg : 0, p95: a[Math.floor(a.length * 0.95)] || 0, worst: a[a.length - 1] || 0 }; }
}
