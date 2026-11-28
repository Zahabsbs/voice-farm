// Yandex Games SDK v2 adapter. Only the Yandex build has the SDK (<script src="/sdk.js">); everywhere else every method is a
// harmless no-op. Every call is guarded: a missing SDK, a timeout or an exception never breaks the game.
// Covers: init + LoadingAPI.ready + GameplayAPI start/stop, game_api_pause/resume, guest player data (cloud saves),
// rewarded + fullscreen ads (raw; limits live in platform.ts), purchases (restored on every start), leaderboards, review request.
declare const YaGames: any;
type PauseCb = (paused: boolean, why: string) => void;
export interface Product { id: string; title: string; price: string }

export class YSDK {
  sdk: any = null; player: any = null; payments: any = null; lang: string | null = null;
  ready = false; adOpen = false; paymentsOk = false; products: Product[] = []; owned = new Set<string>();
  private gameplayOn = false; private pauseCbs: PauseCb[] = [];
  /** call log for tests: window.__game.ya.log */
  log: string[] = [];
  constructor(public dataKey = 'game') { }

  async init(timeoutMs = 4000) {
    if (typeof YaGames === 'undefined') { this.log.push('nosdk'); return; }
    try {
      this.sdk = await Promise.race([YaGames.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('ysdk timeout')), timeoutMs))]);
      this.log.push('init'); this.lang = this.sdk?.environment?.i18n?.lang || null;
      try { this.sdk.on('game_api_pause', () => this.emit(true, 'api')); this.sdk.on('game_api_resume', () => this.emit(false, 'api')); } catch (e) { /* older sdk */ }
      try { this.player = await this.sdk.getPlayer({ scopes: false }); this.log.push('player'); } catch (e) { this.player = null; }
      await this.initPayments();
    } catch (e) { this.sdk = null; this.log.push('initfail'); }
  }
  get available() { return !!this.sdk; }
  get authorized() { try { return !!this.player && this.player.getMode && this.player.getMode() !== 'lite'; } catch (e) { return false; } }
  async login() { if (!this.sdk) return false; try { await this.sdk.auth.openAuthDialog(); this.player = await this.sdk.getPlayer({ scopes: false }); this.log.push('login'); return this.authorized; } catch (e) { return false; } }

  onPause(cb: PauseCb) { this.pauseCbs.push(cb); }
  emit(p: boolean, why: string) { for (const cb of this.pauseCbs) cb(p, why); }
  loadingReady() { if (this.ready) return; this.ready = true; this.log.push('ready'); try { this.sdk?.features?.LoadingAPI?.ready(); } catch (e) { /* noop */ } }
  /** «the player is actually playing»: game scene, not paused, no ad, tab visible (the app decides every frame) */
  gameplay(on: boolean) {
    if (on === this.gameplayOn || !this.ready) return; this.gameplayOn = on; this.log.push(on ? 'start' : 'stop');
    try { if (on) this.sdk?.features?.GameplayAPI?.start(); else this.sdk?.features?.GameplayAPI?.stop(); } catch (e) { /* noop */ }
  }
  get playing() { return this.gameplayOn; }

  /** fullscreen ad; resolves true when it was shown. Pause + mute are emitted around it. */
  showInterstitial(): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sdk) return resolve(false); this.log.push('inter');
      let done = false; const fin = (shown: boolean) => { if (done) return; done = true; this.adOpen = false; this.emit(false, 'ad'); resolve(shown); };
      try { this.adOpen = true; this.emit(true, 'ad'); this.sdk.adv.showFullscreenAdv({ callbacks: { onClose: (shown: boolean) => fin(shown !== false), onError: () => fin(false), onOffline: () => fin(false) } }); setTimeout(() => fin(false), 90000); } catch (e) { fin(false); }
    });
  }
  /** rewarded video; resolves true only when the reward was earned */
  showRewarded(): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sdk) return resolve(false); this.log.push('rewarded');
      let got = false, done = false; const fin = () => { if (done) return; done = true; this.adOpen = false; this.emit(false, 'ad'); resolve(got); };
      try { this.adOpen = true; this.emit(true, 'ad'); this.sdk.adv.showRewardedVideo({ callbacks: { onRewarded: () => { got = true; }, onClose: () => fin(), onError: () => fin() } }); setTimeout(fin, 120000); } catch (e) { fin(); }
    });
  }

  async cloudLoad(): Promise<any | null> { if (!this.player) return null; try { const d = await this.player.getData([this.dataKey]); this.log.push('getData'); return d && d[this.dataKey] ? d[this.dataKey] : null; } catch (e) { return null; } }
  cloudSave(data: any, flush = false) { if (!this.player) return; try { const r = this.player.setData({ [this.dataKey]: data }, flush); this.log.push('setData'); if (r && r.catch) r.catch(() => { /* rate limit / offline */ }); } catch (e) { /* noop */ } }

  private async initPayments() {
    try {
      this.payments = await this.sdk.getPayments({ signed: false }); const cat = await this.payments.getCatalog();
      this.products = (cat || []).map((p: any) => ({ id: p.id, title: p.title, price: p.price }));
      for (const p of (await this.payments.getPurchases()) || []) this.owned.add(p.productID);
      this.paymentsOk = this.products.length > 0; this.log.push('payments:' + (this.paymentsOk ? 'on' : 'off'));
    } catch (e) { this.payments = null; this.paymentsOk = false; this.log.push('payments:off'); }
  }
  price(id: string) { return this.products.find(p => p.id === id)?.price || ''; }
  has(id: string) { return this.owned.has(id); }
  async buy(id: string) { if (!this.payments || !this.paymentsOk) return false; try { const r = await this.payments.purchase({ id }); this.log.push('buy:' + id); if (r) this.owned.add(id); return !!r; } catch (e) { return false; } }
  async setScore(lb: string, n: number) { if (!this.sdk || !this.authorized) return; try { await this.sdk.leaderboards.setScore(lb, Math.round(n)); this.log.push('score:' + lb); } catch (e) { /* not configured */ } }
  async top(lb: string, n = 8) { if (!this.sdk) return null; try { const r = await this.sdk.leaderboards.getEntries(lb, { quantityTop: n, includeUser: this.authorized, quantityAround: 1 }); return (r?.entries || []).map((e: any) => ({ rank: e.rank, name: e.player?.publicName || '—', score: e.score })); } catch (e) { return null; } }
  async askReview() { if (!this.sdk?.feedback) return false; try { const c = await this.sdk.feedback.canReview(); if (!c?.value) return false; const r = await this.sdk.feedback.requestReview(); this.log.push('review'); return !!r?.feedbackSent; } catch (e) { return false; } }
}
