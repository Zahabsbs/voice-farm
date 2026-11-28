// Build glue + honest monetization rules. «play» build: offline, no ads (a rewarded button simply gives the reward), localStorage.
// «yandex» build: SDK via ysdk.ts, cloud saves (guest player data; the newer copy wins at boot), language from the SDK, ads, purchases.
// Rules (defaults, per game in config.ads):
//  * rewarded only behind a labelled button, per-placement daily limit (rewarded: { revive: { perDay: 3 } });
//  * interstitial only at natural breaks the game chooses, ≥ gap s apart (180), none in the first `first` s (180), never after «no ads»;
//  * game + sound paused while any ad is open (the app listens to onAd).
import type { Store } from './store';
import { YSDK } from './ysdk';
import { RU_LANGS } from './i18n';
declare const __BUILD__: string;

export interface AdsConfig { interstitial?: { gap?: number; first?: number }; rewarded?: Record<string, { perDay: number }>; noAdsProduct?: string }
export interface PlatformConfig { id: string; ads?: AdsConfig; products?: Record<string, string> }

export class Platform {
  readonly YA = __BUILD__ === 'yandex';
  readonly ysdk: YSDK; private lastInter = -1e9; private t0 = performance.now() / 1000;
  /** test hook: seconds added to the session clock and to «today» (window.__game.time.shift(s)) */
  shift = 0; lastReason = '';
  onAd: ((open: boolean) => void) | null = null;
  private timer: any = null;
  constructor(public store: Store, public cfg: PlatformConfig) { this.ysdk = new YSDK(cfg.id); }
  clock() { return performance.now() / 1000 + this.shift; }
  today() { return new Date(Date.now() + this.shift * 1000).toISOString().slice(0, 10); }

  async boot() {
    if (!this.YA) return;
    await this.ysdk.init(); await this.cloudPull();
    this.ysdk.onPause((p, why) => { if (why === 'api') this.onAd?.(p); });
    this.store.onPersist = (kind) => { clearTimeout(this.timer); this.timer = setTimeout(() => this.cloudPush(kind === 'save'), kind === 'save' ? 2500 : 1200); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cloudPush(true); });
  }
  /** SDK language → settings, unless the player picked one */
  applyLang() { const s = this.store.settings; if (!this.YA || !this.ysdk.lang || s.langPicked) return; s.lang = RU_LANGS.test(this.ysdk.lang) ? 'ru' : 'en'; }
  syncPurchases() { if (!this.YA) return; const m = this.store.meta; m.owned = m.owned || {}; let ch = false; for (const [k, id] of Object.entries(this.cfg.products || {})) if (this.ysdk.has(id) && !m.owned[k]) { m.owned[k] = 1; ch = true; } if (ch) this.store.saveMeta(); }
  get adsOn() { return this.YA && this.ysdk.available; }
  get shopOn() { return this.YA && this.ysdk.paymentsOk; }
  owns(k: string) { return !!this.store.meta.owned?.[k] || (this.YA && !!this.cfg.products?.[k] && this.ysdk.has(this.cfg.products[k])); }
  async buy(k: string) { const id = this.cfg.products?.[k]; if (!id || !this.shopOn) return false; const ok = await this.ysdk.buy(id); if (ok) { this.store.meta.owned = { ...(this.store.meta.owned || {}), [k]: 1 }; this.store.saveMeta(); } return ok; }

  // ------------------------------------------------------------------ rewarded (daily limit per placement)
  private counts() { const m = this.store.meta; const d = this.today(); if (!m.ads || m.ads.day !== d) m.ads = { day: d, n: {} }; return m.ads.n; }
  rewardedLeft(placement: string) { const lim = this.cfg.ads?.rewarded?.[placement]?.perDay; if (lim == null) return Infinity; return Math.max(0, lim - (this.counts()[placement] || 0)); }
  /** true = give the reward. Reasons for false in lastReason: 'limit' | 'noad' | 'closed' */
  async rewarded(placement: string): Promise<boolean> {
    if (this.rewardedLeft(placement) <= 0) { this.lastReason = 'limit'; return false; }
    let ok: boolean;
    if (!this.YA) ok = true;                                   // play build: no ads, the reward is just given (local testing)
    else if (!this.adsOn) { this.lastReason = 'noad'; return false; }
    else { this.onAd?.(true); ok = await this.ysdk.showRewarded(); this.onAd?.(false); if (!ok) this.lastReason = 'closed'; }
    if (ok) { const n = this.counts(); n[placement] = (n[placement] || 0) + 1; this.store.saveMeta(); }
    return ok;
  }
  // ------------------------------------------------------------------ interstitial (gap / first / no-ads)
  canInterstitial() {
    const c = this.cfg.ads?.interstitial || {}; const now = this.clock();
    if (this.cfg.ads?.noAdsProduct && this.owns(this.cfg.ads.noAdsProduct)) return false;
    return now - this.t0 >= (c.first ?? 180) && now - this.lastInter >= (c.gap ?? 180);
  }
  /** call at a natural break (level end, death screen). Returns true when an ad was shown. */
  async interstitial(): Promise<boolean> {
    if (!this.canInterstitial()) { this.lastReason = 'rule'; return false; }
    if (!this.adsOn) { this.lastReason = 'noad'; return false; }
    this.lastInter = this.clock(); this.onAd?.(true); const ok = await this.ysdk.showInterstitial(); this.onAd?.(false); return ok;
  }

  // ------------------------------------------------------------------ cloud saves
  private snapshot() { return { t: Date.now(), settings: this.store.settings, meta: this.store.meta, save: this.store.loadGame() }; }
  cloudPush(flush: boolean) { if (!this.YA || !this.ysdk.player) return; const d = this.snapshot(); try { localStorage.setItem(this.cfg.id + '.cloudT', String(d.t)); } catch (e) { /* noop */ } this.ysdk.cloudSave(d, flush); }
  private async cloudPull() {
    const d = await this.ysdk.cloudLoad(); if (!d || !d.t) return; const K = this.store.keys;
    let local = 0; try { local = +(localStorage.getItem(this.cfg.id + '.cloudT') || 0); } catch (e) { /* noop */ }
    if (d.t <= local) return;
    try {
      if (d.settings) localStorage.setItem(K.settings, JSON.stringify(d.settings)); if (d.meta) localStorage.setItem(K.meta, JSON.stringify(d.meta));
      if (d.save) localStorage.setItem(K.save, JSON.stringify(d.save)); localStorage.setItem(this.cfg.id + '.cloudT', String(d.t));
    } catch (e) { /* storage blocked */ }
  }
}
