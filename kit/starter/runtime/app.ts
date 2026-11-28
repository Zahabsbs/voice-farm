// The game shell (dev kit §16): everything except gameplay. A game calls startGame(config) and writes only its Game scene.
// Gives: Yandex SDK boot + cloud saves + ads with limits, saves, settings, key rebinding, pause on focus loss, RU/EN, menu,
// FPS counter, toasts, crisp integer scaling, review hook, bug journal, profiler and the test/debug hook window.__game.
//
//   startGame({ id: 'my-game', title: ['Моя игра', 'My game'], actions: { jump: { keys: ['Space', 'KeyW'], label: ['Прыжок', 'Jump'] } },
//               newGame: () => ({ ... }), scenes: [GameScene] })
// Game scene contract (extend GameBase): this.save = the save it starts from · getSave() → JSON · focusRect() → the main object
// (shots / review protect) · onResize?(). Natural break → await this.app.platform.interstitial(). Reward → await this.app.platform.rewarded('revive').
import Phaser from 'phaser';
import { installKit, type KitTheme, type Style, type Spec } from '../../ui/kit';
import { installReviewHook } from '../../review/hook';
import { installJournal } from '../../debug/journal';
import { Profiler } from '../../perf/optimizer';
import { FpsCounter } from '../../ui/fps';
import { Store, type Settings } from './store';
import { input, type ActionDef } from './input';
import { audio } from './audio';
import { Platform, type AdsConfig } from './platform';
import { setLang, getLang, addStrings, setKeyResolver, allStrings, L, t, type Tr } from './i18n';
import { decodeFonts, installFonts, missingGlyphs } from './fonts';
import { Win, OptionList, toast, tickToasts, layoutToasts, clearToasts, confirmWin, openWin, type Item } from './ui';
import { settingsWin, keysWin, pauseWin, aboutWin } from './windows';
declare const __APP_VERSION__: string;
declare const __BUILD__: string;

export interface GameConfig {
  id: string; title: Tr; about?: Tr; subtitle?: Tr;
  actions: Record<string, ActionDef>; strings?: Record<string, Tr>;
  scenes: (new (...a: any[]) => Phaser.Scene)[];
  newGame: () => any;
  ads?: AdsConfig; products?: Record<string, string>;
  /** logical size rule: an INTEGER number of device px per game px; base 640×360, height up to maxH */
  size?: { w?: number; h?: number; maxH?: number };
  theme?: Partial<KitTheme>; bg?: string;
  /** world-style UI frames: per-style 9-slice colour overrides for the kit (scene25 template: WORLD_LOOK) */
  look?: Partial<Record<Style, Partial<Spec>>>;
  /** boot-time textures (forge sprites → this.textures.addCanvas) */
  textures?: (scene: Phaser.Scene) => void;
  /** extra rows in the pause window (label + action; the pause closes before the action) */
  pauseItems?: (app: App) => { label: () => string; act: () => void }[];
  menu?: { music?: number[]; /** hide built-in rows to keep the menu short (no scroll): 'continue'|'new'|'settings'|'keys'|'full'|'about' */ hide?: string[]; items?: (app: App) => Item[]; background?: (scene: Phaser.Scene, w: number, h: number) => void | { destroy(): void }; listY?: number };
  sample?: () => any[];
  hook?: Record<string, any>;
}
const BASE_ACTIONS: Record<string, ActionDef> = {
  menu: { keys: ['KeyP', 'Escape'], label: ['Меню и пауза', 'Menu and pause'] }, fps: { keys: ['F3', null], label: ['Счётчик FPS', 'FPS counter'] },
};

/** device-crisp logical size: k = floor(min(fw/640, fh/360)) device px per game px; portrait phones by width; else fractional fallback */
export function logicalSize(pw: number, ph: number, dpr: number, base = { w: 640, h: 360, maxH: 450 }) {
  const fw = pw * dpr, fh = ph * dpr; const portrait = ph > pw * 1.05;
  if (!portrait) {
    const k = Math.floor(Math.min(fw / base.w, fh / base.h));
    if (k >= 1) { const w = Math.round(fw / k), h = Math.round(fh / k); if (h <= base.maxH && w <= 2400) return { w, h, k }; }
    const a = pw / ph; return a >= base.w / base.h ? { w: Math.min(2400, Math.round(base.h * a)), h: base.h, k: 0 } : { w: base.w, h: Math.min(1000, Math.round(base.w / a)), k: 0 };
  }
  const k = Math.floor(fw / base.h);
  if (k >= 1) { const w = Math.round(fw / k), h = Math.round(fh / k); if (w < 480 && h <= 1100 && h >= 560) return { w, h, k }; }
  return { w: base.h, h: Math.max(560, Math.min(1100, Math.round(base.h * ph / pw))), k: 0 };
}

export class App {
  game!: Phaser.Game; store: Store; platform: Platform; shell!: ShellScene; version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0'; build = typeof __BUILD__ !== 'undefined' ? __BUILD__ : 'play';
  private pauses = new Set<string>(); ready = false; errors: string[] = [];
  constructor(public cfg: GameConfig) {
    input.define({ ...cfg.actions, ...Object.fromEntries(Object.entries(BASE_ACTIONS).filter(([k]) => !cfg.actions[k])) });
    if (cfg.strings) addStrings(cfg.strings);
    const defaults = (): Settings => ({ master: 0.8, music: 0.5, sfx: 0.8, lang: (navigator.language || 'ru').toLowerCase().startsWith('ru') ? 'ru' : 'en', showFps: false, binds: input.defaults(), updated: 0 });
    this.store = new Store(cfg.id, defaults); this.platform = new Platform(this.store, { id: cfg.id, ads: cfg.ads, products: cfg.products });
  }
  async start() {
    window.addEventListener('error', (e) => this.errors.push(String(e.message))); window.addEventListener('unhandledrejection', (e: any) => this.errors.push(String(e.reason)));
    await this.platform.boot();
    this.store.load((b) => input.norm(b)); this.platform.applyLang(); this.platform.syncPurchases(); setLang(this.store.settings.lang);
    this.store.meta.sessions = (this.store.meta.sessions || 0) + 1; this.store.saveMeta(); this.applyVolumes();
    setKeyResolver((a) => input.actions[a] ? input.label(a) : a);
    const fonts = await decodeFonts();
    document.getElementById('boot')?.remove();
    const parent = document.getElementById('game')!; const base = { w: 640, h: 360, maxH: 450, ...(this.cfg.size || {}) };
    const logical = () => logicalSize(Math.max(1, parent.clientWidth || window.innerWidth), Math.max(1, parent.clientHeight || window.innerHeight), window.devicePixelRatio || 1, base);
    const sz = logical(); const canvas = document.createElement('canvas'); parent.appendChild(canvas);
    let gl = false; try { const c = document.createElement('canvas'); gl = !!(c.getContext('webgl') || c.getContext('experimental-webgl')); } catch (e) { gl = false; }
    const app = this;
    this.game = new Phaser.Game({
      type: gl ? Phaser.WEBGL : Phaser.CANVAS, parent: 'game', canvas, width: sz.w, height: sz.h, pixelArt: true, roundPixels: true, antialias: false, backgroundColor: this.cfg.bg || '#1c1826',
      scale: { mode: Phaser.Scale.ENVELOP, autoCenter: Phaser.Scale.NO_CENTER }, input: { keyboard: { target: canvas }, mouse: { target: canvas, preventDefaultWheel: true }, activePointers: 2 },
      audio: { noAudio: true }, disableContextMenu: true, banner: false, fps: { target: 60, smoothStep: true }, render: { powerPreference: 'high-performance', batchSize: 4096 },
      scene: [BootScene, MenuScene, ...this.cfg.scenes, ShellScene],
      callbacks: { preBoot: (g) => { g.registry.set('app', app); g.registry.set('fonts', fonts); } },
    } as any);
    let rt: any = null;
    const resize = () => { const n = logical(); if (n.w !== this.game.scale.gameSize.width || n.h !== this.game.scale.gameSize.height) { this.game.scale.setGameSize(n.w, n.h); clearTimeout(rt); rt = setTimeout(() => this.relayout(), 60); } else this.game.scale.refresh(); };
    window.addEventListener('resize', resize); document.addEventListener('fullscreenchange', () => setTimeout(resize, 50)); if ((window as any).ResizeObserver) new ResizeObserver(resize).observe(parent);
    input.install(canvas, this.store, () => { if (this.inGame() && !this.platform.ysdk.adOpen && !Win.stack.length) pauseWin(this); });
    const unlock = () => audio.unlock(); window.addEventListener('pointerdown', unlock, true); window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', () => { audio.setMuted('hidden', document.hidden); if (document.hidden) this.saveNow(); });
    window.addEventListener('beforeunload', () => this.saveNow());
    this.platform.onAd = (open) => { audio.setMuted('ad', open); if (open) this.pauseGame('ad'); else this.resumeGame('ad'); };
    this.game.events.on('poststep', () => input.endFrame());
    new Profiler(this.game);
    installReviewHook(this.game, { fonts: { px: 12, title: 8 }, titleFonts: ['title'], protect: () => this.protect() });
    installJournal(this.game, { game: this.cfg.id, version: this.version, storage: [this.cfg.id + '.'], upload: false, sample: this.cfg.sample || (() => [this.game.scene.getScenes(true).map(s => s.sys.settings.key).join('+'), Win.stack.map(w => w.name).join('+')]) } as any);
    this.installHook();
  }
  // ------------------------------------------------------------------ flow
  inGame() { return !!this.game && (this.game.scene.isActive('Game') || this.game.scene.isPaused('Game')); }
  gameScene(): GameBase | null { const s = this.game.scene.getScene('Game') as any; return s && (this.game.scene.isActive('Game') || this.game.scene.isPaused('Game')) ? s : null; }
  /** start the Game scene from a save (null = new game) */
  play(save: any = null) {
    Win.closeAll(); clearToasts(); this.pauses.clear();
    const s = save ?? this.cfg.newGame(); this.game.scene.stop('Menu'); this.game.scene.stop('Game'); this.game.scene.start('Game', { save: s }); this.shell.scene.bringToTop();
    if (!save) this.store.saveGame(s);
  }
  continueGame() { const s = this.store.loadGame(); if (s) this.play(s); }
  newGame() { if (this.store.hasGame()) confirmWin(this.shell, t('m_overwrite'), () => this.play(null)); else this.play(null); }
  toMenu() { this.saveNow(); Win.closeAll(); this.pauses.clear(); this.game.scene.stop('Game'); this.game.scene.start('Menu'); this.shell.scene.bringToTop(); }
  saveNow() { const g = this.gameScene(); if (!g) return; try { const s = g.getSave(); if (s) this.store.saveGame(s); } catch (e) { /* never lose the session over a save error */ } }
  pauseGame(why: string) { this.pauses.add(why); if (this.game.scene.isActive('Game')) this.game.scene.pause('Game'); }
  resumeGame(why: string) { this.pauses.delete(why); if (!this.pauses.size && this.game.scene.isPaused('Game')) { this.game.scene.resume('Game'); input.focus(); } }
  get paused() { return this.pauses.size > 0; }
  applyVolumes() { const s = this.store.settings; audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx }); }
  relayout() { setLang(this.store.settings.lang); Win.rebuildAll(); layoutToasts(this.shell); if (this.game.scene.isActive('Menu')) (this.game.scene.getScene('Menu') as MenuScene).layout(); this.gameScene()?.onResize?.(); this.shell.layout(); }
  open(name: 'settings' | 'keys' | 'pause' | 'about') { return name === 'settings' ? settingsWin(this) : name === 'keys' ? keysWin(this) : name === 'pause' ? pauseWin(this) : aboutWin(this); }
  toast(s: string, ms?: number) { toast(this.shell, s, ms); }
  clearToasts() { clearToasts(); }
  protect() { const g = this.gameScene(); if (!g || !this.game.scene.isVisible('Game')) return []; const out = (g.protectRects?.() || []).map(r => ({ scene: 'Game', ...r })); const f = g.focusRect?.(); if (f) out.unshift({ scene: 'Game', name: 'focus', ...f }); return out; }
  private installHook() {
    const app = this;
    (window as any).__game = Object.assign((window as any).__game || {}, {
      app, game: this.game, store: this.store, input, audio, platform: this.platform, ya: this.platform.ysdk, Win, L, t,
      scene: (k = 'Game') => this.game.scene.getScene(k), active: () => this.game.scene.getScenes(true).map(s => s.sys.settings.key),
      state: () => this.gameScene()?.getSave() ?? null, load: (save: any) => this.play(save), newGame: () => this.play(null), toMenu: () => this.toMenu(),
      open: (n: any) => { this.open(n); }, closeAll: () => Win.closeAll(), top: () => Win.top()?.name || null, windows: () => Win.stack.map(w => w.name),
      lang: (l: 'ru' | 'en') => { this.store.settings.lang = l; this.store.settings.langPicked = true; this.store.saveSettings(); this.relayout(); },
      /** glyphs the font cannot draw, over every string in both languages (must be '') */
      missingGlyphs: () => missingGlyphs(Object.values(allStrings()).flat().join('') + input.order.map(a => input.actions[a].label.join('')).join('')),
      press: (a: string, ms = 120) => input.tap(a, ms), key: (code: string) => input.key(code), time: { shift: (sec: number) => { this.platform.shift += sec; } },
      ...(this.cfg.hook || {}),
    });
    // getters must be defined, not copied (Object.assign would freeze their current value)
    Object.defineProperty((window as any).__game, 'ready', { get: () => app.ready, configurable: true });
    Object.defineProperty((window as any).__game, 'errors', { get: () => app.errors, configurable: true });
  }
}
/** base class for the game's own scene(s); the first gameplay scene must use the key 'Game' */
export abstract class GameBase extends Phaser.Scene {
  app!: App; save: any;
  init(data: any) { this.app = this.registry.get('app'); this.save = data?.save ?? this.app.cfg.newGame(); }
  abstract getSave(): any;
  /** the main object (player) in this scene's world coordinates: shots check it is in frame and not under UI */
  focusRect?(): { x: number; y: number; w: number; h: number } | null;
  /** other objects the HUD must not cover */
  protectRects?(): { name: string; x: number; y: number; w: number; h: number }[];
  onResize?(): void;
}

class BootScene extends Phaser.Scene {
  constructor() { super('Boot'); }
  create() {
    const app: App = this.registry.get('app'); installFonts(this, this.registry.get('fonts'));
    installKit(this, { font: 'px', size: 12, lh: 16, ink: 0xf4f0e2, inkDim: 0xa8a4a0, accent: 0xf8d860, danger: 0xff8a7a, ...(app.cfg.theme || {}) }, app.cfg.look || {});
    app.cfg.textures?.(this);
    this.scene.launch('Shell'); this.scene.start('Menu');
  }
}

export class MenuScene extends Phaser.Scene {
  app!: App; list: OptionList | null = null; objs: Phaser.GameObjects.GameObject[] = []; static st = { sel: 0, top: 0, slot: 0 as 0 | 1 };
  constructor() { super('Menu'); }
  create() {
    this.app = this.registry.get('app'); this.layout(); this.events.once('shutdown', () => this.clear());
    if (this.app.cfg.menu?.music) audio.music(this.app.cfg.menu.music);
    const p = this.app.platform; p.ysdk.loadingReady(); this.app.ready = true; this.app.shell?.scene.bringToTop();
  }
  private clear() { this.list?.destroy(); this.list = null; for (const o of this.objs) o.destroy(); this.objs = []; }
  layout() {
    this.clear(); const W = this.scale.gameSize.width, H = this.scale.gameSize.height, app = this.app, c = app.cfg;
    if (c.menu?.background) { const bg = c.menu.background(this, W, H); if (bg) this.objs.push(bg as any); } else { const g = this.add.graphics(); g.fillGradientStyle(0x1c2440, 0x1c2440, 0x3a2a48, 0x3a2a48, 1); g.fillRect(0, 0, W, H); this.objs.push(g); }
    const title = L(c.title).toUpperCase(); const k = W >= 560 && title.length <= 22 ? 3 : 2;
    const tt = this.add.bitmapText(0, Math.round(H * 0.14), 'title', title, 8).setScale(k).setTint(0xf8d860); tt.setX(Math.round((W - tt.width) / 2)); tt.setMaxWidth(W - 20); this.objs.push(tt);
    if (c.subtitle) { const st = this.add.bitmapText(0, Math.round(tt.y + tt.height + 6), 'px', L(c.subtitle), 12).setTint(0xdcdad2); st.setX(Math.round((W - st.width) / 2)); this.objs.push(st); }
    const has = app.store.hasGame();
    const hide = new Set(c.menu?.hide || []); const B = (k: string, it: Item): Item[] => hide.has(k) ? [] : [it];
    const items: Item[] = [
      ...B('continue', { label: () => t('m_continue'), act: () => app.continueGame(), enabled: () => has }),
      ...B('new', { label: () => t('m_new'), act: () => app.newGame() }),
      ...(c.menu?.items?.(app) || []),
      ...B('settings', { label: () => t('m_settings'), act: () => app.open('settings') }),
      ...B('keys', { label: () => t('m_keys'), act: () => app.open('keys') }),
      ...B('full', { label: () => t('m_full'), act: () => input.toggleFullscreen() }),
      ...(c.about ? B('about', { label: () => t('m_about'), act: () => app.open('about') }) : []),
    ];
    if (!has && MenuScene.st.sel === 0 && !hide.has('continue')) MenuScene.st.sel = 1;
    const w = 220, y = Math.round(Math.max(tt.y + tt.height + 34, H * (c.menu?.listY ?? 0.42))); const rows = Math.max(3, Math.floor((H - y - 24) / 20));
    this.list = new OptionList(this, Math.round((W - w) / 2), y, w, items, MenuScene.st, rows, 20, 10);
    const v = this.add.bitmapText(6, H - 18, 'px', 'v' + app.version, 12).setTint(0xb8b4b0); this.objs.push(v);
  }
}

export class ShellScene extends Phaser.Scene {
  app!: App; fps!: FpsCounter; private off: (() => void) | null = null;
  constructor() { super('Shell'); }
  create() {
    this.app = this.registry.get('app'); this.app.shell = this; this.fps = new FpsCounter(this, 2000);
    // lowest-priority global keys: menu/pause and the FPS toggle (windows above swallow keys while open)
    this.off = input.pushKeys((code) => {
      if (input.actions.fps && input.is('fps', code)) { const s = this.app.store.settings; s.showFps = !s.showFps; this.app.store.saveSettings(); return true; }
      if (input.is('menu', code)) { if (Win.stack.length) Win.top()!.close(); else if (this.app.inGame()) pauseWin(this.app); return true; }
      return false;
    });
    this.events.once('shutdown', () => this.off?.()); this.layout();
  }
  layout() { /* the FPS chip follows the top-right corner in update() */ }
  update(time: number) {
    const s = this.app.store.settings; this.fps.update(time, !!s.showFps); if (s.showFps) this.fps.at(this.scale.gameSize.width - this.fps.w - 4, 4);
    tickToasts(this);
    // any window over the game (settings, keys, a game window) pauses it; closing the last one resumes
    if (Win.stack.length && this.game.scene.isActive('Game')) this.app.pauseGame('ui'); else if (!Win.stack.length && this.app.paused) this.app.resumeGame('ui');
    const y = this.app.platform.ysdk; y.gameplay(this.game.scene.isActive('Game') && !this.app.paused && !y.adOpen && !document.hidden);
  }
}
export function startGame(cfg: GameConfig) { const app = new App(cfg); app.start().catch((e) => { console.error(e); const b = document.getElementById('boot'); if (b) b.textContent = 'Error: ' + e.message; }); return app; }
export { openWin, confirmWin, toast, Win, OptionList, getLang };
export type { Item };
