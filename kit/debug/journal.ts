// Automatic bug journal (dev tool, invisible for the player). The game silently keeps a ring buffer of the last ~60 s:
// input (keys, mouse buttons, wheel) and a compact state sample a few times a second. On an incident it writes a crash
// file to localStorage and, when the page came from the LAN server (start.bat / start.ps1 / server.mjs), POSTs it to
// /log, which saves it as logs/<game>-<time>-<kind>.json next to index.html. Incidents:
//   error      window 'error' (uncaught exception, also inside the game loop)
//   rejection  unhandled promise rejection
//   hang       FPS < 10 for more than 3 s, or one frame longer than 3 s (the page froze and came back)
//   stuck      movement keys held, the game says the way is free, but the player does not move for 1.5 s
//   window     a window did not close after its close action (✕ / Q / RMB / Esc / hotkey) — via journal.expect()
//   expect     any other journal.expect(label, check, ms) that failed
// No UI. tools/shared/debug/replay.mjs replays a crash file in headless Chromium and checks that the bug comes back.
//
//   installJournal(game, { game: 'loop-camp', version: '0.1.3', sample: () => [...], move: () => ({ want, x, y }) | null })
//   journal.expect('window «board» did not close', () => !wm.has(win), 800)
import type Phaser from 'phaser';

export interface JournalOpts {
  game: string; version: string;
  /** compact state sample, e.g. [scene, layer, x, y, loop, clock, openWindow]; restored by the replay adapter */
  sample?: () => any;
  /** movement probe each frame: want = movement keys held AND the game thinks the next step is free */
  move?: () => { want: boolean; x: number; y: number } | null;
  /** localStorage keys (prefix match) copied into the crash file: settings, saves */
  storage?: string[];
  ringSec?: number; sampleHz?: number;
  /** upload endpoint (default '/log', only over http) — false to disable */
  upload?: string | false;
  /** max incidents per page session (default 6); the same kind+message is reported once per 30 s */
  maxIncidents?: number;
}
export interface CrashFile {
  v: 1; game: string; version: string; kind: string; msg: string; stack: string; at: string; t: number;
  url: string; ua: string; view: [number, number, number]; storage: Record<string, string>;
  /** ring buffer: inputs [t, 'd'|'u', code] | [t, 'm'|'mu', button, x, y] | [t, 'w', dy]; samples [t, held[], sample] */
  inputs: any[]; samples: any[]; fpsTail: number[]; extra?: any;
}

class Journal {
  o: JournalOpts | null = null; game: Phaser.Game | null = null;
  t0 = performance.now(); inputs: any[] = []; samples: any[] = []; held = new Set<string>();
  incidents: { kind: string; msg: string; file?: string; uploaded?: boolean; key: string }[] = [];
  private seen = new Map<string, number>(); private lowSince = 0; private stuckSince = 0; private lastPos: [number, number] | null = null;
  private frames: number[] = []; private lastFrame = 0; private lastSample = 0; private fpsTail: number[] = [];
  private expects: { label: string; check: () => boolean; at: number; kind: string }[] = [];
  get on() { return !!this.o; }
  now() { return Math.round(performance.now() - this.t0); }
  install(game: Phaser.Game, o: JournalOpts) {
    this.o = { ringSec: 60, sampleHz: 4, upload: '/log', maxIncidents: 6, storage: [], ...o }; this.game = game;
    (window as any).__journal = this;
    window.addEventListener('keydown', (e) => { if (e.repeat) return; this.held.add(e.code); this.push([this.now(), 'd', e.code]); }, true);
    window.addEventListener('keyup', (e) => { this.held.delete(e.code); this.push([this.now(), 'u', e.code]); }, true);
    window.addEventListener('blur', () => { this.held.clear(); });
    window.addEventListener('mousedown', (e) => this.push([this.now(), 'm', e.button, e.clientX, e.clientY]), true);
    window.addEventListener('mouseup', (e) => this.push([this.now(), 'mu', e.button, e.clientX, e.clientY]), true);
    window.addEventListener('wheel', (e) => this.push([this.now(), 'w', Math.sign(e.deltaY)]), { capture: true, passive: true });
    window.addEventListener('error', (e) => this.incident('error', (e.error && e.error.message) || e.message || 'error', (e.error && e.error.stack) || (e.filename + ':' + e.lineno)));
    window.addEventListener('unhandledrejection', (e) => { const r: any = e.reason; this.incident('rejection', (r && r.message) || String(r), (r && r.stack) || ''); });
    const tick = (t: number) => { try { this.frame(t); } catch (err) { /* the journal never breaks the game */ } requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  private push(ev: any[]) { if (!this.o) return; this.inputs.push(ev); this.trim(); }
  private trim() {
    const lim = this.now() - this.o!.ringSec! * 1000;
    while (this.inputs.length && this.inputs[0][0] < lim) this.inputs.shift();
    while (this.samples.length > 1 && this.samples[1][0] < lim) this.samples.shift();   // keep one sample before the window: the replay starts from it
  }
  private frame(t: number) {
    if (!this.o) return;
    const dt = this.lastFrame ? t - this.lastFrame : 16; this.lastFrame = t;
    if (document.hidden) { this.lowSince = 0; this.frames.length = 0; return; }
    if (dt > 3000) this.incident('hang', 'frame took ' + Math.round(dt) + ' ms (page froze)', '');
    this.frames.push(t); while (this.frames.length && this.frames[0] < t - 1000) this.frames.shift();
    const fps = this.frames.length;
    if (t - this.t0 > 4000 && fps < 10) { if (!this.lowSince) this.lowSince = t; else if (t - this.lowSince > 3000) { this.incident('hang', 'FPS ' + fps + ' (< 10) for ' + ((t - this.lowSince) / 1000).toFixed(1) + ' s', ''); this.lowSince = t + 1e9; } }
    else if (fps >= 10) this.lowSince = 0;
    if (t - this.lastSample >= 1000 / this.o.sampleHz!) {
      this.lastSample = t; this.fpsTail.push(fps); if (this.fpsTail.length > 30) this.fpsTail.shift();
      let s: any = null; try { s = this.o.sample ? this.o.sample() : null; } catch (e) { s = null; }
      this.samples.push([this.now(), [...this.held], s]); this.trim();
    }
    // movement probe
    const m = this.o.move ? this.o.move() : null;
    if (m && m.want) {
      if (this.lastPos && Math.hypot(m.x - this.lastPos[0], m.y - this.lastPos[1]) > 0.5) { this.stuckSince = 0; this.lastPos = [m.x, m.y]; }
      else { if (!this.lastPos) this.lastPos = [m.x, m.y]; if (!this.stuckSince) this.stuckSince = t; else if (t - this.stuckSince > 1500) { this.incident('stuck', 'movement keys held, way is free, player stands still at ' + Math.round(m.x) + ',' + Math.round(m.y), ''); this.stuckSince = t + 1e9; } }
    } else { this.stuckSince = 0; this.lastPos = m ? [m.x, m.y] : null; }
    // expectations
    for (let i = this.expects.length - 1; i >= 0; i--) { const x = this.expects[i]; if (performance.now() < x.at) continue; this.expects.splice(i, 1); let okv = true; try { okv = x.check(); } catch (e) { okv = false; } if (!okv) this.incident(x.kind, x.label, ''); }
  }
  /** after `ms`, check() must be true — else an incident (kind 'window' when the label is about a window) */
  expect(label: string, check: () => boolean, ms = 800, kind = /window|окно/i.test(label) ? 'window' : 'expect') { if (this.o) this.expects.push({ label, check, at: performance.now() + ms, kind }); }
  incident(kind: string, msg: string, stack: string, extra?: any) {
    if (!this.o) return;
    const key = kind + ':' + String(msg).replace(/\d+/g, '#'); const last = this.seen.get(key) ?? -1e9; const now = performance.now();
    if (now - last < 30000 || this.incidents.length >= this.o.maxIncidents!) return;
    this.seen.set(key, now);
    const storage: Record<string, string> = {};
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (this.o.storage!.some(p => k.startsWith(p))) storage[k] = localStorage.getItem(k)!; } } catch (e) { /* noop */ }
    const c: CrashFile = { v: 1, game: this.o.game, version: this.o.version, kind, msg: String(msg).slice(0, 500), stack: String(stack || '').slice(0, 3000), at: new Date().toISOString(), t: this.now(),
      url: location.href, ua: navigator.userAgent, view: [window.innerWidth, window.innerHeight, window.devicePixelRatio || 1], storage, inputs: [...this.inputs], samples: [...this.samples], fpsTail: [...this.fpsTail], extra };
    const inc = { kind, msg: c.msg, key, file: '', uploaded: false }; this.incidents.push(inc);
    const json = JSON.stringify(c);
    try { // localStorage: the last 3 crash files
      const pre = this.o.game + '.crash.'; const keys: string[] = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(pre)) keys.push(k); }
      keys.sort(); while (keys.length >= 3) localStorage.removeItem(keys.shift()!);
      const k = pre + Date.now(); localStorage.setItem(k, json); inc.file = k;
    } catch (e) { /* storage full: still try the upload */ }
    if (this.o.upload && /^https?:$/.test(location.protocol)) {
      try { fetch(this.o.upload, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json, keepalive: json.length < 60000 }).then(r => r.ok ? r.json() : null).then(j => { if (j && j.file) { inc.uploaded = true; inc.file = j.file; } }).catch(() => { /* offline: localStorage has it */ }); } catch (e) { /* noop */ }
    }
  }
  /** crash files kept in this browser (oldest first) */
  stored(): CrashFile[] { const out: CrashFile[] = []; if (!this.o) return out; const pre = this.o.game + '.crash.'; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith(pre)) try { out.push(JSON.parse(localStorage.getItem(k)!)); } catch (e) { /* noop */ } } return out.sort((a, b) => a.at < b.at ? -1 : 1); }
}
/** the singleton: safe to call before install (does nothing) */
export const journal = new Journal();
export function installJournal(game: Phaser.Game, o: JournalOpts) { journal.install(game, o); return journal; }
