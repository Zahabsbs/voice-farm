// Простой мультиплеер: комнаты по коду, игроки соединяются напрямую (WebRTC через Trystero, сигналинг — публичные Nostr-реле).
// Синхронизируется присутствие (где стоит, куда смотрит, идёт ли, локация, имя), удары друг по другу и короткие сообщения.
// Мир (грядки, звери, монстры) у каждого свой — это осознанно: без сервера и без «хоста» ничего не рассинхронизируется.
import { joinRoom } from 'trystero';

export interface MPState { x: number; y: number; d: number; w: 0 | 1; l: string; n: string; a: number }
export interface MPHost {
  spawnPeer(id: string, s: MPState): void; movePeer(id: string, s: MPState): void; removePeer(id: string): void;
  self(): MPState; say(t: string): void; gotHit(from: string, dmg: number, x: number, y: number, fx: string[]): void;
}
const APP = 'voicefarm-2-skyforge';
const LS_NAME = 'vf2_mp_name';
export const mpName = { get: () => localStorage.getItem(LS_NAME) || 'Фермер' + Math.floor(Math.random() * 900 + 100), set: (v: string) => localStorage.setItem(LS_NAME, v.slice(0, 16)) };
export const newCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

class MP {
  room: any = null; code = ''; host: MPHost | null = null; peers = new Map<string, MPState>();
  private sendPos: ((s: MPState) => Promise<void>) | null = null; private sendHit: ((h: any, to: string) => Promise<void>) | null = null; private sendChat: ((t: string) => Promise<void>) | null = null; private acc = 0; private last = '';
  get on() { return !!this.room; }
  attach(h: MPHost) { this.host = h; }
  async join(code: string, name: string) {
    await this.leave(); code = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); if (!code) throw new Error('Пустой код комнаты');
    mpName.set(name || mpName.get()); this.code = code;
    // свои Nostr-реле можно задать в localStorage vf2_mp_relays (через запятую), иначе — публичные по умолчанию
    const own = (localStorage.getItem('vf2_mp_relays') || '').split(',').map((u) => u.trim()).filter((u) => /^wss?:\/\//.test(u));
    const room = joinRoom(own.length ? { appId: APP, relayConfig: { urls: own } } : { appId: APP }, code); this.room = room;
    const pos = room.makeAction('pos'); const chat = room.makeAction('chat'); const hit = room.makeAction('hit');
    this.sendHit = (h, to) => hit.send(h, { target: to } as any);
    hit.onMessage((h: any, ctx: any) => { const s = this.peers.get(ctx?.peerId); if (!s || !h) return; this.host?.gotHit(s.n, Math.max(0, Math.min(40, +h.d || 0)), +h.x || s.x, +h.y || s.y, Array.isArray(h.f) ? h.f.slice(0, 3).map(String) : []); });
    this.sendPos = (s) => pos.send(s as any); this.sendChat = (t) => chat.send(t as any);
    pos.onMessage((data: any, ctx: any) => { const id = ctx?.peerId; if (!id || !data || typeof data.x !== 'number') return;
      const s: MPState = { x: +data.x || 0, y: +data.y || 0, d: (data.d | 0) & 3, w: data.w ? 1 : 0, l: data.l === 'quarry' ? 'quarry' : 'farm', n: String(data.n || 'Гость').slice(0, 16), a: data.a | 0 };
      if (!this.peers.has(id)) { this.peers.set(id, s); this.host?.spawnPeer(id, s); this.host?.say(`${s.n} в игре`); } else { this.peers.set(id, s); this.host?.movePeer(id, s); } });
    chat.onMessage((t: any, ctx: any) => { const s = this.peers.get(ctx?.peerId); this.host?.say(`${s?.n || 'Гость'}: ${String(t).slice(0, 120)}`); });
    room.onPeerJoin(() => { this.last = ''; });
    room.onPeerLeave((ctx: any) => { const id = ctx?.peerId; const s = this.peers.get(id); if (!s) return; this.peers.delete(id); this.host?.removePeer(id); this.host?.say(`${s.n} вышел`); });
    return code;
  }
  async leave() { if (!this.room) return; const r = this.room; this.room = null; this.sendPos = this.sendChat = null; this.sendHit = null; for (const id of this.peers.keys()) this.host?.removePeer(id); this.peers.clear(); this.code = ''; try { await r.leave(); } catch { /* сеть уже закрыта */ } }
  /** удар по другому игроку: урон считает тот, по кому попали (у каждого своё здоровье) */
  hit(id: string, dmg: number, x: number, y: number, fx: string[] = []) { this.sendHit?.({ d: Math.round(dmg), x: Math.round(x), y: Math.round(y), f: fx }, id).catch(() => {}); }
  chat(t: string) { if (this.sendChat && t.trim()) this.sendChat(t.trim().slice(0, 120)).catch(() => {}); }
  /** 10 раз в секунду, и только если что-то поменялось (плюс «пульс» раз в 2 с для новых игроков) */
  tick(dt: number) {
    if (!this.sendPos || !this.host) return; this.acc += dt; if (this.acc < 0.1) return;
    const s = this.host.self(); const k = `${Math.round(s.x)},${Math.round(s.y)},${s.d},${s.w},${s.l},${s.a}`;
    if (k === this.last && this.acc < 2) return; this.acc = 0; this.last = k; this.sendPos(s).catch(() => {});
  }
  count() { return this.peers.size; }
}
export const mp = new MP();
