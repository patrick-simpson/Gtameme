// The Loose Change Lodge's sit-down framework (tools/briefs/casino.md, unit 2). Every machine, table place, keno chair,
// the big wheel, the Telnet Game Room's terminals and the public board are SEATS (world/casinoLayout.json, made by
// tools/blender/casino_interior.py). Walk up to a free one and the prompt offers it ("[G] Play blackjack"; on a phone
// the USE button, ui/touch.ts, shows for any prompt); G sits the player there, puts the camera on the game and opens
// the panel, into which the game module for that kind renders. Esc, the Leave button or the phone's back gesture
// stands her up again.
//
// Game modules (units 3, 4, 5, 5b) implement CasinoGame and call casinoFloor.register(game); until then every kind
// has a placeholder ("Opening soon"); the Telnet Game Room's live terminal is casino/telnet.ts (TelnetCard below is its
// stand-in if that module is ever left out).
// Money goes through the player's purse and the save the way betting.ts does it (player.money, save.credit).
// A finished play is reported with ctx.report(net); listeners added with onPlay() get it (unit 5's public board).
// Local only: no protocol, no fact key.

import * as THREE from 'three';
import '../ui/nightPanel.css';
import '../ui/casinoFloor.css';
import type { Game } from '../core/game';
import { money } from '../core/util';
import { save } from './save';
import { myName, nameText } from '../net/names';
import { CS } from '../world/casinoSite';
import { CASINO_LAYOUT, type CasinoKind, type CasinoSeatDef } from '../world/casinoInterior';
import { prefetch } from '../core/lazy';
import { celebrate } from './casino/common';

export type { CasinoKind } from '../world/casinoInterior';

/** A seat in world space (x, z, heading h), its kind, and where the camera goes while sitting there. */
export interface CasinoSeat { id: string; kind: CasinoKind; title: string; x: number; z: number; h: number; cam: [number, number, number, number, number, number]; pose: 'sit' | 'stand'; y: number }

/** What a game module gets when its panel opens. */
export interface CasinoCtx {
  readonly seat: Readonly<CasinoSeat>;
  /** The player's cash, whole dollars. */
  cash(): number;
  /** Take a stake (negative) or pay a win (positive), whole dollars, with a reason for the log. False, and nothing
   * changes, when the player cannot cover a negative amount. */
  pay(delta: number, why: string): boolean;
  /** One play finished (a spin, a hand, a round): its net result in dollars, for the public board. */
  report(net: number, note?: string): void;
  /** Stand up and close the panel. */
  leave(): void;
  /** Random numbers for the game: crypto-backed where the browser has it. */
  rng(): number;
  /** Table limits per bet (brief: $1 to $500). */
  readonly limits: { readonly min: number; readonly max: number };
}

/** One casino game. open() renders into the panel's body; close() must stop timers and drop listeners. */
export interface CasinoGame {
  readonly kind: CasinoKind;
  readonly title: string;
  open(panel: HTMLElement, ctx: CasinoCtx): void;
  close(): void;
  /** Each frame while open (animations). */
  update?(dt: number): void;
  /** A key while open (desktop); return true if the game used it. Esc is the floor's, unless ownsEscape says otherwise. */
  key?(e: KeyboardEvent): boolean;
  /** True while Esc belongs to the game (the live terminal sends it to the BBS); the Leave button still stands her up. */
  ownsEscape?(): boolean;
}

/** A finished play, as the public board will show it: made-up name, game, net result. */
export interface CasinoPlay { name: string; kind: CasinoKind; title: string; seat: string; net: number; note: string; at: number }

export const CASINO_LIMITS = { min: 1, max: 500 } as const;
const REACH = 1.15;

const TITLE: Record<CasinoKind, string> = {
  slots: 'Slots', blackjack: 'Blackjack', videopoker: 'Video poker', roulette: 'Roulette', craps: 'Craps',
  baccarat: 'Baccarat', keno: 'Keno', wheel: 'The Big Wheel', poker: "Texas Hold'em", telnet: 'Telnet Game Room', board: 'The board',
};
const VERB: Record<CasinoKind, string> = {
  slots: 'Play the slots', blackjack: 'Play blackjack', videopoker: 'Play video poker', roulette: 'Play roulette', craps: 'Play craps',
  baccarat: 'Play baccarat', keno: 'Play keno', wheel: 'Spin the Big Wheel', poker: "Play Texas Hold'em", telnet: 'Sit at a Telnet Game Room terminal', board: 'Read the board',
};
const STANDING: CasinoKind[] = ['craps', 'wheel', 'board'];
const CLOSE_UP: CasinoKind[] = ['slots', 'videopoker', 'telnet', 'keno'];
/** Table games whose panel docks to the side on a wide screen so the table shows. */
const TABLE_SIDE: CasinoKind[] = ['blackjack', 'roulette', 'craps', 'baccarat', 'wheel', 'poker'];
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function seatOf(d: CasinoSeatDef): CasinoSeat {
  const c = d.cam;
  const pose = STANDING.includes(d.kind) ? 'stand' : 'sit';
  const y = pose === 'stand' ? 0 : d.kind === 'slots' || d.kind === 'videopoker' ? 0.76 : 0.56;
  return {
    id: d.id, kind: d.kind, title: d.title ?? TITLE[d.kind], x: CS.CX + d.x, z: CS.CZ + d.z, h: d.h, pose, y,
    cam: [CS.CX + c[0], c[1], CS.CZ + c[2], CS.CX + c[3], c[4], CS.CZ + c[5]],
  };
}

/** The game every kind has until its unit lands. */
class Placeholder implements CasinoGame {
  constructor(readonly kind: CasinoKind, readonly title: string) {}
  open(panel: HTMLElement, ctx: CasinoCtx): void {
    panel.innerHTML = `<div class="cf-soon"><b>Opening soon</b><p>${esc(ctx.seat.title)}: the dealers are still learning the rules. Pull up a seat again in a day or two.</p>
      <p class="cf-fine">You have ${esc(money(ctx.cash()))}. Bets here will run ${esc(money(CASINO_LIMITS.min))} to ${esc(money(CASINO_LIMITS.max))}, in-game cash only.</p></div>`;
  }
  close(): void { /* nothing running */ }
}

/** The Telnet Game Room until the live terminal (unit 5b): the warning card and the way to the real BBS. */
class TelnetCard implements CasinoGame {
  readonly kind = 'telnet' as const;
  readonly title = 'Telnet Game Room';
  open(panel: HTMLElement): void {
    panel.innerHTML = `<div class="cf-tgr"><pre class="cf-crt">TGR-BIOS (C) 1994 &middot; brosil.io port 24816
CONNECT 14400</pre>
      <p><b>This is a real BBS run by someone else on the internet: other people are there, and it asks you for a name.</b></p>
      <p>Battleship, Connect Four, Artillery, Liar's Dice, Doodle, Typing Race, Light Cycles and a slots jackpot. The terminals in this room will connect to it soon; for now it opens in its own tab.</p>
      <div class="nl-bar"><a class="nl-btn" href="https://brosil.io:24816" target="_blank" rel="noopener noreferrer">Open brosil.io in a new tab</a></div>
      <p class="cf-fine">Nothing you type there passes through this game. Be kind to the sysop.</p></div>`;
  }
  close(): void { /* nothing running */ }
}

export class CasinoFloor {
  readonly seats: CasinoSeat[] = CASINO_LAYOUT.seats.map(seatOf);
  /** Seats a patron sits in: not offered. */
  readonly taken = new Set(CASINO_LAYOUT.folk.map((f) => f.seat).filter((s): s is string => !!s));
  /** The finished plays this visit, newest first (the board's single-player source). */
  readonly plays: CasinoPlay[] = [];
  prompt: string | null = null;
  /** The seat she is in, or null. */
  seat: CasinoSeat | null = null;
  readonly stats = { sat: 0, plays: 0, paid: 0, taken: 0 };
  private games = new Map<CasinoKind, CasinoGame>();
  private listeners: ((p: CasinoPlay) => void)[] = [];
  private current: CasinoGame | null = null;
  private back: HTMLDivElement;
  private body: HTMLDivElement;
  private head: HTMLDivElement;
  private standAt: { x: number; z: number; h: number } | null = null;
  private pushed = false;
  /** True while leave() is closing the game: a play reported then does not celebrate over a panel that is going away. */
  private closing = false;
  private cashShown = NaN;
  private leaveShown = '';

  constructor(private readonly game: Game, private readonly idle: () => boolean) {
    for (const k of Object.keys(TITLE) as CasinoKind[]) if (k !== 'telnet') this.games.set(k, new Placeholder(k, TITLE[k]));
    this.games.set('telnet', new TelnetCard());
    // The games pack (game/casino/*, about 150 kB) is its own script: fetched in idle time after the start, or at once
    // if she sits down before that. The placeholders hold the seats until it has run.
    prefetch(() => this.loadGames());
    this.back = document.createElement('div'); this.back.className = 'nl-back cf-back';
    const card = document.createElement('div'); card.className = 'nl-card cf-card';
    this.head = document.createElement('div'); this.head.className = 'cf-head';
    this.body = document.createElement('div'); this.body.className = 'cf-body';
    card.append(this.head, this.body);
    this.back.appendChild(card);
    document.body.appendChild(this.back);
    game.input.addNav(this.back);
    this.head.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-a="leave"]')) this.leave(); });
    addEventListener('keydown', (e) => {
      if (!this.seat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.code === 'Escape' && !this.current?.ownsEscape?.()) { e.preventDefault(); e.stopImmediatePropagation(); this.leave(); return; }
      if (this.current?.key?.(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      // Keep the game's own keys (G, map, pause) from acting under the panel.
      e.stopImmediatePropagation();
    }, true);
    // The phone's back gesture (and the browser's Back) stands her up.
    // The page is closed, reloaded or sent to the background (a phone switching apps): stakes on the table are settled
    // now, while the game can still pay them back, before ThingsToDo's own pagehide/hidden handler writes the save
    // (this listener is added first, so it runs first). The stake is taken at once by ctx.pay, so without this a
    // reload mid-round would keep the loss. Settling the round is what leave() already does, so a reload gets the
    // stakes back once and only once.
    addEventListener('pagehide', () => { if (this.seat) this.leave(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && this.seat && this.seat.kind !== 'telnet') this.leave(); });
    addEventListener('popstate', () => { if (this.seat && this.pushed) { this.pushed = false; this.leave(); } });
  }

  private pack: Promise<void> | null = null;
  private packed = false;
  /** Fetch and register the games pack (game/casino/index.ts). Safe to call any number of times. */
  loadGames(): Promise<void> {
    return this.pack ??= import('./casinoGames').then((m) => { m.registerCasinoGames(this); this.packed = true; })
      .catch((e: unknown) => { this.pack = null; throw e; });
  }

  /** Units 3-5b: put a real game in place of a placeholder. */
  register(g: CasinoGame): void { this.games.set(g.kind, g); }
  /** Unit 5 (the public board): hear about every finished play. Returns a function that stops listening. */
  onPlay(cb: (p: CasinoPlay) => void): () => void { this.listeners.push(cb); return () => { this.listeners = this.listeners.filter((f) => f !== cb); }; }
  gameFor(kind: CasinoKind): CasinoGame | undefined { return this.games.get(kind); }

  update(dt: number): void {
    this.prompt = null;
    const g = this.game, p = g.player;
    if (this.seat) {
      if (g.state !== 'play' || p.health <= 0) { this.leave(); return; }
      const s = this.seat, per = p.person;
      p.atTable = true;
      per.x = s.x; per.z = s.z; per.h = s.h; per.y = CS.FLOOR + (s.pose === 'sit' ? s.y - 0.03 : 0);
      per.pose = s.pose; per.bench = s.pose === 'sit'; per.speed = 0;
      // At a machine or a terminal the camera looks over her shoulder at a screen: she steps out of the picture.
      if (CLOSE_UP.includes(s.kind)) per.visible = false;
      this.current?.update?.(dt);
      if (g.player.money !== this.cashShown || this.leaveLabel() !== this.leaveShown) this.drawHead();
      return;
    }
    if (p.vehicle || p.health <= 0 || !this.idle()) return;
    const x = p.x - CS.CX, z = p.z - CS.CZ, I = CASINO_LAYOUT.interior;
    if (x < I.x0 || x > I.x1 || z < I.z0 || z > I.z1 || p.y > 3) return;
    let best: CasinoSeat | null = null, bd = REACH;
    for (const s of this.seats) {
      if (this.taken.has(s.id)) continue;
      const d = Math.hypot(p.x - s.x, p.z - s.z);
      if (d < bd) { bd = d; best = s; }
    }
    if (!best) return;
    this.prompt = `[G] ${VERB[best.kind]}${best.kind === 'slots' ? `: ${best.title}` : ''}`;
    if (g.input.eat('interact')) this.sit(best);
  }

  /** Sit at a seat by id (the tests use it too). */
  sitAt(id: string): boolean {
    const s = this.seats.find((q) => q.id === id);
    if (!s || this.seat) return false;
    this.sit(s);
    return true;
  }

  private sit(s: CasinoSeat): void {
    const g = this.game, p = g.player;
    this.standAt = { x: p.x, z: p.z, h: s.h };
    this.seat = s; this.stats.sat++;
    p.atTable = true;
    const c = s.cam;
    const pos = new THREE.Vector3(c[0], c[1], c[2]), target = new THREE.Vector3(c[3], c[4], c[5]);
    // At a table on a wide screen the panel docks to the right and the camera turns a little right, so the table, the
    // dealer and the room stay in view on the left. (On phones the panel covers the screen, as before.)
    const side = TABLE_SIDE.includes(s.kind) && innerWidth >= 980 && innerWidth / Math.max(1, innerHeight) >= 1.3;
    this.back.classList.toggle('side', side);
    if (side) {
      const dir = target.clone().sub(pos), up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(dir, up).normalize();
      const dh = Math.hypot(dir.x, dir.z);
      target.addScaledVector(right, dh * 0.62);
      pos.addScaledVector(right, -0.25).y += 0.25;
    }
    g.view = { pos, target };
    g.input.unlock(); g.input.setEnabled(false);
    this.back.classList.add('on');
    this.drawHead();
    this.body.innerHTML = '';
    if (this.packed || s.kind === 'board') this.openGame(s);
    else {
      // Sat down before the idle fetch got here: the dealer shuffles for the moment the pack takes to arrive.
      this.body.innerHTML = '<p class="nl-sub">The dealer is shuffling&hellip;</p>';
      this.loadGames().catch((e: unknown) => console.warn('casino games failed to load', e))
        .finally(() => { if (this.seat === s && !this.current) { this.body.innerHTML = ''; this.openGame(s); } });
    }
    try { history.pushState({ casino: s.id }, ''); this.pushed = true; } catch { this.pushed = false; }
  }

  private openGame(s: CasinoSeat): void {
    const game = this.games.get(s.kind) ?? new Placeholder(s.kind, TITLE[s.kind]);
    this.current = game;
    try { game.open(this.body, this.ctx(s)); } catch (e) { console.warn('casino game failed to open', e); this.body.textContent = 'This table is closed for a moment.'; }
  }

  /** Stand up: close the game, put the camera back on her, give the controls back. */
  leave(): void {
    const s = this.seat;
    if (!s) return;
    this.closing = true;
    try { this.current?.close(); } catch (e) { console.warn('casino game failed to close', e); }
    this.closing = false;
    this.current = null; this.seat = null;
    this.body.innerHTML = '';
    this.body.parentElement?.querySelectorAll('.cg-cele').forEach((e) => e.remove());
    this.back.classList.remove('on');
    const g = this.game, per = g.player.person;
    g.player.atTable = false;
    if (g.view) g.view = null;
    per.pose = 'stand'; per.bench = false; per.visible = true;
    // Step back from the seat, away from what she faced.
    const bx = s.x - Math.sin(s.h) * (s.pose === 'sit' ? 0.7 : 0.3), bz = s.z - Math.cos(s.h) * (s.pose === 'sit' ? 0.7 : 0.3);
    g.player.teleport(bx, bz, s.h);
    per.y = CS.FLOOR;
    g.cam.yaw = s.h; g.cam.snap();
    g.input.setEnabled(true);
    if (this.pushed) { this.pushed = false; try { if (history.state?.casino === s.id) history.back(); } catch { /* fine */ } }
    void this.standAt;
  }

  private ctx(s: CasinoSeat): CasinoCtx {
    const g = this.game;
    return {
      seat: s,
      limits: CASINO_LIMITS,
      cash: () => Math.floor(g.player.money),
      pay: (delta: number, why: string) => {
        const d = Math.round(delta);
        if (!Number.isFinite(d)) return false;
        if (d < 0 && g.player.money < -d) return false;
        g.player.money += d; save.credit(d);
        if (d > 0) this.stats.paid += d; else this.stats.taken -= d;
        void why;
        this.drawHead();
        return true;
      },
      report: (net: number, note = '') => {
        let name = 'You';
        try { name = nameText(myName()); } catch { /* no name yet */ }
        const play: CasinoPlay = { name, kind: s.kind, title: s.title, seat: s.id, net: Math.round(net), note, at: Date.now() };
        // Only a round's profit counts as earned (a stake coming back is not income: betting.ts does the same).
        if (play.net > 0) save.data.stats.earned += play.net;
        this.plays.unshift(play); if (this.plays.length > 50) this.plays.length = 50;
        this.stats.plays++;
        for (const f of this.listeners) { try { f(play); } catch (e) { console.warn(e); } }
        // The shared win moment: a gold flash and the amount counting up (not when she is already standing up).
        const card = this.body.parentElement;
        if (play.net > 0 && card && this.seat && !this.closing && this.back.classList.contains('on')) celebrate(card, play.net, play.net >= 200 || /big win|natural|royal/i.test(note));
      },
      leave: () => this.leave(),
      rng: () => { if (typeof crypto !== 'undefined' && crypto.getRandomValues) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; } return Math.random(); },
    };
  }

  /** The Leave button's words: while a game keeps Esc for itself (the live BBS terminal) the button is the only way out. */
  private leaveLabel(): string { return this.current?.ownsEscape?.() ? 'Hang up &amp; leave' : 'Leave &middot; Esc'; }

  private drawHead(): void {
    const s = this.seat;
    if (!s) return;
    this.cashShown = this.game.player.money;
    this.leaveShown = this.leaveLabel();
    this.head.innerHTML = `<div><h2>${esc(TITLE[s.kind])}</h2><div class="nl-sub">${esc(s.title)} &middot; Loose Change Lodge</div></div>
      <div class="cf-right"><span class="nl-wallet">${esc(money(Math.floor(this.game.player.money)))}</span><button class="nl-btn alt" data-a="leave">${this.leaveShown}</button></div>`;
  }

  /** For the tests. */
  info(): Record<string, unknown> {
    return { ...this.stats, seats: this.seats.length, takenSeats: this.taken.size, seat: this.seat?.id ?? null, prompt: this.prompt, played: this.plays.length, open: this.back.classList.contains("on") };
  }
}
