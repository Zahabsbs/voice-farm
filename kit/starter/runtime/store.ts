// Persistent storage (localStorage, every access guarded): settings (saved on every change), the game save, meta
// (purchases mirror, ad counters, flags). The Yandex build mirrors all three to the cloud (platform.ts) and pulls the newer copy at boot.
import type { Lang } from './i18n';
export type Bind = [string | null, string | null];
export interface Settings { master: number; music: number; sfx: number; lang: Lang; langPicked?: boolean; showFps: boolean; binds: Record<string, Bind>; updated: number; [k: string]: any }
export interface Meta { sessions: number; ads?: { day: string; n: Record<string, number> }; owned?: Record<string, 1>; [k: string]: any }

function lsGet(k: string): any { try { const s = localStorage.getItem(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
function lsSet(k: string, v: any) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* quota / privacy mode: the game keeps running */ } }

export class Store {
  onPersist: ((kind: 'settings' | 'meta' | 'save') => void) | null = null;
  settings!: Settings; meta: Meta = { sessions: 0 };
  keys: { settings: string; save: string; meta: string };
  constructor(public id: string, private defaults: () => Settings) { this.keys = { settings: id + '.settings.v1', save: id + '.save.v1', meta: id + '.meta.v1' }; this.settings = defaults(); }
  load(normBinds: (b: any) => Record<string, Bind>) {
    const s = lsGet(this.keys.settings) || {}; this.settings = Object.assign(this.defaults(), s); this.settings.binds = normBinds(this.settings.binds);
    for (const k of ['master', 'music', 'sfx']) { const v = +this.settings[k]; this.settings[k] = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : this.defaults()[k]; }
    this.meta = Object.assign({ sessions: 0 }, lsGet(this.keys.meta) || {});
  }
  saveSettings() { this.settings.updated = Date.now(); lsSet(this.keys.settings, this.settings); this.onPersist?.('settings'); }
  saveMeta() { lsSet(this.keys.meta, this.meta); this.onPersist?.('meta'); }
  loadGame(): any { return lsGet(this.keys.save); }
  saveGame(d: any) { lsSet(this.keys.save, d); this.onPersist?.('save'); }
  clearGame() { try { localStorage.removeItem(this.keys.save); } catch (e) { /* noop */ } this.onPersist?.('save'); }
  hasGame() { return !!this.loadGame(); }
}
