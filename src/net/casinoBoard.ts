// Casino unit 5: the public "who plays" board of the Loose Change Lodge, the wire (the board itself is game/casinoBoard.ts).
// Copied from net/leaderboard.ts: host-written durable town facts, offers sent as ToHost frames, names are the made-up
// name's indexes, NO service change and the same protocol version. Older pages ignore it (their host hands the unknown
// ToHost kind to its car code, which drops it; an older guest never reads the facts).
//
// FACTS (two keys; the service's FACT_MAX_KEYS is 32 and a value may hold 16 numbers):
//   casino.0  the last RECENT_MAX plays, newest first, one number each (0 = empty)
//   casino.1  the TOP_MAX biggest single-round wins, best first, one number each
// A play is one number: (packName(name) * 16 + game) * 2^27 + (net + 2^26): the made-up name (net/leaderboard.ts
// packName, under 2^19), the game's index in CASINO_GAMES (under 16) and the net result in whole dollars, biased so it is
// positive. Under 2^50, exact in a double.
//
// AN OFFER is a ToHost frame (8 bytes): 0 Frame.ToHost  1 id  2 CASINO_TOHOST_KIND (201, clear of ToHostKind 1..13 and of
// the leaderboard's 200)  3 game u8  4 net i32 (LE). The host takes the name from who sent it (nobody can file under
// another name), checks the game is a known one and that the net is believable for it (CASINO_MAX_WIN: the most a $500
// round can win in that game; a loss is never beyond CASINO_MAX_LOSS), allows one offer per player per 2 s, and writes
// the facts. The host's own plays go straight in. Guests send at most one offer per 2.1 s (a short queue behind it).
//
// Wiring: no line in net/index.ts. game/casinoBoard.ts builds this with the Net's connection and players and chains it
// onto the connection's welcome, message, frame and down callbacks, after the Net's own.

import type { Connection } from './conn';
import type { Remote } from './remote';
import { Frame, encodeMsg, type FactValue, type ServerMsg, type WelcomeMsg } from './protocol';
import { myName, nameText } from './names';
import { packName, unpackName } from './leaderboard';

export const CASINO_FACT_RECENT = 'casino.0';
export const CASINO_FACT_TOP = 'casino.1';
export const CASINO_TOHOST_KIND = 201;
export const RECENT_MAX = 12, TOP_MAX = 5;
/** Game indexes: append only (4 bits). */
export const CASINO_GAMES = ['slots', 'blackjack', 'videopoker', 'roulette', 'craps', 'baccarat', 'keno', 'wheel', 'poker'] as const;
/** The most a play of that game can win in net dollars from a $500 round (the table limit in all): keno 10 of 10 pays 50000 for 1, a
 * slot's free spins can stack past one spin's top line (1450 for 1 on 500), the rest are the pay table's best times 500 with room. */
export const CASINO_MAX_WIN: Record<(typeof CASINO_GAMES)[number], number> = {
  slots: 15_000_000, blackjack: 5000, videopoker: 400_000, roulette: 20_000, craps: 50_000, baccarat: 6000, keno: 25_000_000, wheel: 20_000, poker: 2500,
};
export const CASINO_MAX_LOSS = 2000;
export const OFFER_GAP_MS = 2000, SEND_GAP_MS = 2100;
const NET_BIAS = 2 ** 26, NET_SPAN = 2 ** 27;

export interface CasinoEntry { name: number[]; game: number; net: number }

export function packPlay(e: CasinoEntry): number { return (packName(e.name) * 16 + (e.game & 15)) * NET_SPAN + (Math.round(e.net) + NET_BIAS); }
export function unpackPlay(p: number): CasinoEntry | null {
  if (!(p > 0) || !Number.isFinite(p)) return null;
  const net = (p % NET_SPAN) - NET_BIAS, rest = Math.floor(p / NET_SPAN), game = rest % 16, name = unpackName(Math.floor(rest / 16));
  return game < CASINO_GAMES.length ? { name, game, net } : null;
}
/** Believable: a known game, a whole net within what that game can pay. */
export function believable(game: number, net: number): boolean {
  const g = CASINO_GAMES[game];
  return !!g && Number.isInteger(net) && net >= -CASINO_MAX_LOSS && net <= CASINO_MAX_WIN[g];
}
export function encodeOffer(id: number, game: number, net: number): ArrayBuffer {
  const buf = new ArrayBuffer(8), d = new DataView(buf);
  d.setUint8(0, Frame.ToHost); d.setUint8(1, id & 0xff); d.setUint8(2, CASINO_TOHOST_KIND); d.setUint8(3, game & 0xff); d.setInt32(4, net, true);
  return buf;
}

export interface CasinoLink { changed(): void }

export class TownCasino {
  readonly stats = { offersSent: 0, offersGot: 0, refused: 0, throttled: 0, written: 0, factsGot: 0 };
  recent: CasinoEntry[] = [];
  top: CasinoEntry[] = [];
  /** Bumped whenever recent or top changes. */
  version = 0;
  private welcomed = false;
  private readonly last = new Map<number, number>();
  private queue: { game: number; net: number }[] = [];
  private sentAt = 0;

  constructor(private readonly conn: Connection, private readonly remotes: Map<number, Remote>, private readonly link: CasinoLink) {
    const c = conn, w = c.onWelcome, m = c.onMsg, f = c.onFrame, d = c.onDown;
    c.onWelcome = (x) => { w(x); this.welcome(x); };
    c.onMsg = (x) => { m(x); this.msg(x); };
    c.onFrame = (b) => { if (!this.toHost(b)) f(b); };
    c.onDown = () => { d(); this.down(); };
  }

  private get online(): boolean { return this.conn.status === 'online'; }
  private get host(): boolean { return this.online && this.conn.host === this.conn.id; }
  inTown(): boolean { return this.online && this.welcomed; }

  /** This browser's own finished play. The host files it; a guest queues an offer for the host. */
  offer(game: number, net: number): void {
    if (!this.inTown() || !believable(game, net)) return;
    if (this.host) { this.take(myName(), game, net); return; }
    if (this.queue.length >= 3) this.queue.shift();
    this.queue.push({ game, net });
    this.pump(Date.now());
  }

  /** Called each frame: sends the next queued offer when the gap has passed. */
  pump(now: number): void {
    if (!this.queue.length || now - this.sentAt < SEND_GAP_MS || !this.inTown() || this.host) return;
    const o = this.queue.shift()!;
    if (this.conn.send(encodeOffer(this.conn.id, o.game, o.net))) { this.stats.offersSent++; this.sentAt = now; }
  }

  private welcome(m: WelcomeMsg): void {
    this.recent = []; this.top = []; this.last.clear(); this.queue = [];
    for (const k of Object.keys(m.facts)) this.fact(k, m.facts[k]);
    this.welcomed = true;
    this.bump();
  }

  private msg(m: ServerMsg): void {
    // The host is the only writer: its own copy is newer than any echo of its earlier writes.
    if (m.t !== 'fact' || this.host) return;
    if (this.fact(m.k, m.v)) { this.stats.factsGot++; this.bump(); }
  }

  private down(): void { this.welcomed = false; this.recent = []; this.top = []; this.queue = []; this.bump(); }
  private bump(): void { this.version++; this.link.changed(); }

  private fact(k: string, v: FactValue): boolean {
    if ((k !== CASINO_FACT_RECENT && k !== CASINO_FACT_TOP) || !Array.isArray(v)) return false;
    const list: CasinoEntry[] = [];
    for (const x of v) { const e = unpackPlay(Number(x)); if (e && believable(e.game, e.net)) list.push(e); }
    if (k === CASINO_FACT_RECENT) this.recent = list.slice(0, RECENT_MAX); else this.top = list.sort((a, b) => b.net - a.net).slice(0, TOP_MAX);
    return true;
  }

  /** A ToHost frame: true when it was a casino offer (whether or not it was taken). */
  private toHost(buf: ArrayBuffer): boolean {
    if (buf.byteLength !== 8) return false;
    const d = new DataView(buf);
    if (d.getUint8(0) !== Frame.ToHost || d.getUint8(2) !== CASINO_TOHOST_KIND) return false;
    const id = d.getUint8(1), r = this.remotes.get(id);
    if (!this.host || !r) return true;
    this.stats.offersGot++;
    const now = Date.now(), was = this.last.get(id) ?? 0;
    if (now - was < OFFER_GAP_MS - 100) { this.stats.throttled++; return true; }
    this.last.set(id, now);
    this.take(r.name.slice(), d.getUint8(3), d.getInt32(4, true));
    return true;
  }

  /** The host: one finished play. Checked, then it goes on the recent list, and on the top list if it is a top win. */
  private take(name: number[], game: number, net: number): void {
    if (name.length < 2 || !believable(game, net)) { this.stats.refused++; return; }
    const e: CasinoEntry = { name: unpackName(packName(name)), game, net };
    this.recent = [e, ...this.recent].slice(0, RECENT_MAX);
    this.write(CASINO_FACT_RECENT, this.recent);
    if (net > 0) {
      const t = [...this.top, e].sort((a, b) => b.net - a.net).slice(0, TOP_MAX);
      if (t.includes(e)) { this.top = t; this.write(CASINO_FACT_TOP, t); }
    }
    this.bump();
  }

  private write(k: string, list: CasinoEntry[]): void {
    if (this.conn.send(encodeMsg({ t: 'fact', k, v: list.map(packPlay) }))) this.stats.written++;
  }

  info(): Record<string, unknown> {
    const t = (l: CasinoEntry[]): string[] => l.map((e) => `${nameText(e.name)}:${CASINO_GAMES[e.game]}:${e.net}`);
    return { ...this.stats, inTown: this.inTown(), host: this.host, version: this.version, recent: t(this.recent), top: t(this.top), queued: this.queue.length };
  }
}
