// Standard windows every game gets for free: settings (volumes, language, FPS, fullscreen, keys), key rebinding, pause, about.
// Open them through the app: app.open('settings' | 'keys' | 'pause' | 'about') — they live in the Shell scene above everything.
import Phaser from 'phaser';
import { openWin, Win, toast, Item } from './ui';
import { input, keyName, RISKY } from './input';
import { audio } from './audio';
import { t, L, setLang, getLang } from './i18n';
import type { App } from './app';

const pct = (v: number) => Math.round(v * 100) + '%';
export function settingsWin(app: App) {
  const sc = app.shell, s = app.store.settings;
  const vol = (k: 'master' | 'music' | 'sfx', key: string): Item => ({ label: () => t(key), value: () => pct(s[k]), step: (d) => { s[k] = Math.round(Phaser.Math.Clamp(s[k] + d * 0.1, 0, 1) * 10) / 10; app.applyVolumes(); app.store.saveSettings(); audio.sfx('click'); } });
  return openWin(sc, { name: 'settings', title: () => t('m_settings'), w: 340, rows: 7, build: (w) => w.list([
    vol('master', 's_master'), vol('music', 's_music'), vol('sfx', 's_sfx'),
    { label: () => t('s_lang'), value: () => t('lang_name'), step: () => { s.lang = getLang() === 'ru' ? 'en' : 'ru'; s.langPicked = true; setLang(s.lang); app.store.saveSettings(); app.relayout(); } },
    { label: () => t('s_fps'), value: () => t(s.showFps ? 'on' : 'off'), step: () => { s.showFps = !s.showFps; app.store.saveSettings(); } },
    { label: () => t('s_full'), value: () => t(input.fullscreen ? 'on' : 'off'), act: () => { input.toggleFullscreen(); setTimeout(() => w.redraw(), 300); } },
    { label: () => t('s_keys'), act: () => keysWin(app) },
  ]) });
}

export function keysWin(app: App) {
  const sc = app.shell; let stop: (() => void) | null = null;
  const capture = (a: string, slot: 0 | 1, w: Win) => {
    if (input.capturing) return; input.capturing = true; toast(sc, t('k_press'), 60000);
    const done = (code: string | null, cancel = false) => {
      input.capturing = false; stop?.(); stop = null; clearTimeout(timer); app.clearToasts();
      if (!cancel) { const r = input.assign(a, slot, code); if (r.swapped) toast(sc, t('k_swapped', { a: input.name(r.swapped) })); if (r.risky) toast(sc, t('k_risky')); }
      w.redraw();
    };
    // capture sits above every other key handler; a click outside cancels; 8 s timeout
    stop = input.pushKeysCapture((code) => { if (code === 'Escape') done(null, true); else if (code === 'Delete') done(null); else if (code !== 'Mouse0') done(code); return true; });
    const timer = setTimeout(() => { if (input.capturing) done(null, true); }, 8000);
  };
  return openWin(sc, { name: 'keys', title: () => t('k_title'), w: 420, h: 330, onClose: () => { if (input.capturing) { input.capturing = false; stop?.(); app.clearToasts(); } }, build: (w) => {
    const items: Item[] = input.order.map(a => ({ label: () => input.name(a), slots: [() => keyName(input.binds[a][0]), () => keyName(input.binds[a][1])], slot: (i: 0 | 1) => capture(a, i, w) } as Item));
    items.push({ label: () => t('k_reset'), act: () => { input.reset(); w.redraw(); } });
    w.list(items, { bottom: 18 });
    w.cy = w.y + w.h - 22; w.text(t('k_hint'), 0x9d9ca0);
  } });
}

export function pauseWin(app: App) {
  if (Win.has('pause')) return Win.stack.find(w => w.name === 'pause')!;
  app.pauseGame('window');
  const extra = app.cfg.pauseItems ? app.cfg.pauseItems(app) : [];   // game-specific rows (e.g. «Подсказки»), closes the pause first
  return openWin(app.shell, { name: 'pause', title: () => t('pause'), w: 260, rows: 4 + extra.length, onClose: () => app.resumeGame('window'), build: (w) => w.list([
    { label: () => t('m_resume'), act: () => w.close() },
    { label: () => t('m_settings'), act: () => settingsWin(app) },
    { label: () => t('m_keys'), act: () => keysWin(app) },
    ...extra.map((it) => ({ label: it.label, act: () => { w.close(); it.act(); } })),
    { label: () => t('m_menu'), act: () => { w.close(); app.toMenu(); } },
  ]) });
}

export function aboutWin(app: App) {
  const c = app.cfg; return openWin(app.shell, { name: 'about', title: () => L(c.title), w: 380, h: 200, build: (w) => { w.text(c.about ? L(c.about) : ''); w.text('v' + app.version + ' · ' + app.build, 0x9d9ca0); w.list([{ label: () => t('close'), act: () => w.close() }], { y: w.y + w.h - 30 }); } });
}
export { RISKY };
