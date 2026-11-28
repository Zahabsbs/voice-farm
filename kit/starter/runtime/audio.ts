// Tiny WebAudio mixer: master / music / sfx buses (volumes from settings, applied instantly), synthesized sfx presets,
// a looping chiptune pattern for music, mute reasons (hidden tab, ad, pause). Starts after the first input (browser rule).
//   audio.sfx('click' | 'ok' | 'back' | 'coin' | 'hit' | 'error' | 'jump') · audio.sfxDef('name', { wave, f0, f1, ms, vol })
//   audio.music([60, 64, 67, 72], 0.18)  (MIDI notes, step s) · audio.music(null) · audio.setMuted('ad', true)
export interface SfxDef { wave?: OscillatorType; f0: number; f1?: number; ms: number; vol?: number; noise?: boolean }
const SFX: Record<string, SfxDef> = {
  click: { wave: 'square', f0: 880, ms: 40, vol: 0.25 }, ok: { wave: 'square', f0: 660, f1: 990, ms: 90, vol: 0.3 }, back: { wave: 'square', f0: 520, f1: 330, ms: 90, vol: 0.25 },
  coin: { wave: 'square', f0: 990, f1: 1480, ms: 120, vol: 0.3 }, hit: { wave: 'sawtooth', f0: 220, f1: 80, ms: 140, vol: 0.35 }, error: { wave: 'square', f0: 180, ms: 160, vol: 0.3 },
  jump: { wave: 'triangle', f0: 300, f1: 700, ms: 120, vol: 0.35 },
};
class Audio {
  ctx: AudioContext | null = null; master: GainNode | null = null; bus: { music: GainNode | null; sfx: GainNode | null } = { music: null, sfx: null };
  vol = { master: 0.8, music: 0.5, sfx: 0.8 }; private muted = new Set<string>(); private mtimer: any = null; private notes: number[] | null = null; private step = 0.18; private mi = 0;
  /** test hook: the effective master gain */
  get gain() { return this.muted.size ? 0 : this.vol.master; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { /* noop */ }); return; }
    try { const AC = (window as any).AudioContext || (window as any).webkitAudioContext; if (!AC) return; this.ctx = new AC(); } catch (e) { return; }
    const c = this.ctx!; this.master = c.createGain(); this.master.connect(c.destination); this.bus.music = c.createGain(); this.bus.sfx = c.createGain();
    this.bus.music.connect(this.master); this.bus.sfx.connect(this.master); this.apply(); if (this.notes) this.music(this.notes, this.step);
  }
  setVolumes(v: { master: number; music: number; sfx: number }) { this.vol = { ...v }; this.apply(); }
  setMuted(why: string, on: boolean) { if (on) this.muted.add(why); else this.muted.delete(why); this.apply(); }
  isMuted(why?: string) { return why ? this.muted.has(why) : this.muted.size > 0; }
  private apply() { if (!this.ctx) return; const t = this.ctx.currentTime; this.master!.gain.setTargetAtTime(this.gain, t, 0.02); this.bus.music!.gain.setTargetAtTime(this.vol.music * 0.5, t, 0.02); this.bus.sfx!.gain.setTargetAtTime(this.vol.sfx, t, 0.02); }
  sfxDef(name: string, d: SfxDef) { SFX[name] = d; }
  sfx(name: string) {
    const d = SFX[name]; const c = this.ctx; if (!d || !c || this.muted.size) return;
    const t = c.currentTime, dur = d.ms / 1000; const g = c.createGain(); g.gain.setValueAtTime(d.vol ?? 0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); g.connect(this.bus.sfx!);
    const o = c.createOscillator(); o.type = d.wave || 'square'; o.frequency.setValueAtTime(d.f0, t); if (d.f1) o.frequency.exponentialRampToValueAtTime(d.f1, t + dur); o.connect(g); o.start(t); o.stop(t + dur + 0.02);
  }
  music(notes: number[] | null, step = 0.18) {
    this.notes = notes; this.step = step; clearInterval(this.mtimer); this.mtimer = null; if (!notes || !this.ctx) return;
    this.mtimer = setInterval(() => {
      const c = this.ctx; if (!c || this.muted.size) return; const n = notes[this.mi++ % notes.length]; if (n == null || n <= 0) return;
      const t = c.currentTime; const g = c.createGain(); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.001, t + step * 0.95); g.connect(this.bus.music!);
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 440 * Math.pow(2, (n - 69) / 12); o.connect(g); o.start(t); o.stop(t + step);
    }, step * 1000);
  }
}
export const audio = new Audio();
