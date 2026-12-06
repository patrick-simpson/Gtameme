// Casino unit 5: the public "who plays" board of the Loose Change Lodge (tools/briefs/casino.md, owner decision 2).
// A marquee on the gaming floor's wall (a canvas texture on the kit's board slot) and a panel at the board's seat, both
// showing the same two lists: the last plays (made-up name, game, net result) and the biggest single-round wins.
//
// In a town the lists are the town's (net/casinoBoard.ts: host-written durable facts casino.0 and casino.1, a guest offers
// its own plays to the host); alone or offline they are this browser's own plays this visit (casinoFloor.plays) under the
// player's made-up name. Nothing is kept privately, nothing but the made-up name travels, nothing is typed.
// The canvas is repainted only when the data changes (or when the board's mesh turns up).

import * as THREE from 'three';
import type { Game } from '../core/game';
import { myName, nameText } from '../net/names';
import { packName } from '../net/leaderboard';
import { CASINO_GAMES, RECENT_MAX, TOP_MAX, TownCasino, type CasinoEntry } from '../net/casinoBoard';
import { casinoInteriorRef } from '../world/casinoInterior';
import type { CasinoGame, CasinoPlay } from './casinoFloor';

/** One line of either list, ready to draw. */
export interface BoardLine { name: string; game: string; net: number; me: boolean }

const GAME_WORD: Record<string, string> = { slots: 'Slots', blackjack: 'Blackjack', videopoker: 'Video poker', roulette: 'Roulette', craps: 'Craps', baccarat: 'Baccarat', keno: 'Keno', wheel: 'Big Wheel', poker: "Hold'em" };
const gameWord = (k: string): string => GAME_WORD[k] ?? k;
export const dollars = (n: number): string => `${n > 0 ? '+' : n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

const W = 2048, H = 288;
const HEAD = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';

export class CasinoBoard {
  readonly stats = { drawn: 0, applied: 0, plays: 0, offers: 0 };
  private link: TownCasino | null = null;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: THREE.CanvasTexture;
  private dirty = true;
  private sig = '';
  private t = 0;
  private panels = new Set<() => void>();
  /** The text the marquee shows, for the tests. */
  shown: { recent: string[]; wins: string[]; town: boolean } = { recent: [], wins: [], town: false };

  constructor(private readonly game: Game) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.flipY = false; // the kit's UVs are glTF's
    this.tex.anisotropy = 4;
    // The board's seat opens the panel (the floor made a placeholder for it).
    game.todo.casino.register(this.panel());
    game.todo.casino.onPlay((p) => this.played(p));
    // The wire chains onto the Net's connection once it exists (the Net is made after the things to do).
    try { const n = game.net; if (n && n.conn) this.link = new TownCasino(n.conn, n.remotes, { changed: () => this.changed() }); } catch (e) { console.warn('casino board: no town link', e); }
  }

  get inTown(): boolean { return !!this.link && this.link.inTown(); }

  changed(): void { this.dirty = true; for (const f of this.panels) { try { f(); } catch { /* panel gone */ } } }

  private played(p: CasinoPlay): void {
    this.stats.plays++;
    const i = CASINO_GAMES.indexOf(p.kind as (typeof CASINO_GAMES)[number]);
    if (this.link && this.link.inTown() && i >= 0) { this.link.offer(i, p.net); this.stats.offers++; }
    this.changed();
  }

  private line(e: CasinoEntry, mine: number): BoardLine {
    // Same wire name, not the same words: the shown name drops a bracketed third word, so two players can read alike.
    return { name: nameText(e.name), game: gameWord(CASINO_GAMES[e.game]), net: e.net, me: mine >= 0 && packName(e.name) === mine };
  }

  /** The two lists as they stand: the town's, or this browser's own plays. */
  lists(max = RECENT_MAX): { recent: BoardLine[]; wins: BoardLine[]; town: boolean } {
    let mine = -1;
    try { mine = packName(myName()); } catch { /* no name yet */ }
    if (this.link && this.link.inTown()) {
      return { recent: this.link.recent.slice(0, max).map((e) => this.line(e, mine)), wins: this.link.top.map((e) => this.line(e, mine)), town: true };
    }
    const mk = (p: CasinoPlay): BoardLine => ({ name: p.name, game: gameWord(p.kind), net: p.net, me: true });
    const plays = this.game.todo.casino.plays;
    return {
      recent: plays.slice(0, max).map(mk),
      wins: plays.filter((p) => p.net > 0).sort((a, b) => b.net - a.net).slice(0, TOP_MAX).map(mk),
      town: false,
    };
  }

  update(dt: number): void {
    this.link?.pump(Date.now());
    this.t += dt;
    if (this.t < 0.4) return;
    this.t = 0;
    if (this.dirty) { this.dirty = false; this.draw(); }
    const it = casinoInteriorRef, mesh = it?.board;
    if (it && mesh && (mesh.material as THREE.MeshBasicMaterial).map !== this.tex) { it.setBoardTexture(this.tex); this.stats.applied++; }
  }

  // ── The marquee ────────────────────────────────────────────────────────────

  private draw(): void {
    const L = this.lists(5), sig = JSON.stringify(L);
    if (sig === this.sig) return;
    this.sig = sig;
    this.stats.drawn++;
    this.shown = { recent: L.recent.map((r) => `${r.name} | ${r.game} | ${dollars(r.net)}`), wins: L.wins.map((r) => `${r.name} | ${r.game} | ${dollars(r.net)}`), town: L.town };
    const c = this.ctx;
    c.clearRect(0, 0, W, H);
    c.fillStyle = '#12060a'; c.fillRect(0, 0, W, H);
    // Title band and the column heads.
    c.fillStyle = '#5a0e1a'; c.fillRect(0, 0, W, 56);
    c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillStyle = '#ffcf4a'; c.font = `bold 46px ${HEAD}`;
    c.fillText("LOOSE CHANGE LODGE  ·  WHO'S PLAYING", 40, 30);
    c.fillText('BIGGEST WINS', 1340, 30);
    c.fillStyle = '#12060a'; c.fillRect(1310, 56, 4, H - 56);
    c.fillStyle = '#ffcf4a'; c.fillRect(1310, 56, 4, H - 56);
    this.rows(c, L.recent, 5, 36, 600, 1290, 660, 'NO PLAYS YET  ·  TAKE A SEAT', 24, 1290);
    this.rows(c, L.wins, 5, 1340, 340, 2010, 1700, 'NO WINS YET', 1334, 2010);
    // Marquee bulbs along the top and bottom edges.
    for (let x = 14; x < W; x += 32) {
      for (const y of [5, H - 5]) { c.fillStyle = (x / 32) % 2 ? '#ffe9a0' : '#ff9d2e'; c.beginPath(); c.arc(x, y, 3.2, 0, 6.3); c.fill(); }
    }
    this.tex.needsUpdate = true;
  }

  private rows(c: CanvasRenderingContext2D, list: BoardLine[], n: number, nameX: number, nameW: number, netX: number, gameX: number, empty: string, emptyX: number, right: number): void {
    const y0 = 62, rh = 44;
    if (!list.length) {
      c.fillStyle = '#9fb4c8'; c.font = `bold 34px ${HEAD}`; c.textAlign = 'left';
      c.fillText(empty, emptyX + 12, y0 + rh * 2 + 20);
      return;
    }
    for (let i = 0; i < n && i < list.length; i++) {
      const r = list[i], cy = y0 + i * rh + rh / 2;
      c.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.11)'; c.fillRect(nameX - 12, y0 + i * rh, right - nameX + 24 - (right > 1500 ? 14 : 0), rh - 2);
      c.textAlign = 'left';
      c.fillStyle = r.me ? '#ffe9a0' : '#f4ecd8';
      let px = 37; c.font = `bold ${px}px ${HEAD}`;
      while (px > 18 && c.measureText(r.name.toUpperCase()).width > nameW) { px--; c.font = `bold ${px}px ${HEAD}`; }
      c.fillText(r.name.toUpperCase(), nameX, cy + 1);
      c.fillStyle = '#9fb4c8'; c.font = `bold 30px ${HEAD}`;
      c.fillText(r.game.toUpperCase(), gameX, cy + 1);
      c.textAlign = 'right'; c.font = `bold 40px ${HEAD}`;
      c.fillStyle = r.net > 0 ? '#7dff7a' : r.net < 0 ? '#ff7b6b' : '#d8d8d8';
      c.fillText(dollars(r.net), netX, cy + 1);
    }
    c.textAlign = 'left';
  }

  // ── The panel at the board's seat ─────────────────────────────────────────

  private panel(): CasinoGame {
    const me = this;
    let render: (() => void) | null = null;
    return {
      kind: 'board',
      title: 'The board',
      open(panel: HTMLElement): void {
        render = (): void => {
          const L = me.lists(RECENT_MAX), mine = me.game.todo.casino.plays.slice(0, 10);
          const rows = (a: BoardLine[], none: string): string => a.length
            ? a.map((r) => `<div class="cb-row${r.me ? ' me' : ''}"><b>${esc(r.name)}</b><span>${esc(r.game)}</span><i class="${r.net > 0 ? 'up' : r.net < 0 ? 'dn' : ''}">${esc(dollars(r.net))}</i></div>`).join('')
            : `<p class="cb-none">${esc(none)}</p>`;
          panel.innerHTML = `<div class="cb">
            <p class="cf-fine">${L.town ? 'Everybody in town who has played here, under their made-up names.' : 'Your plays this visit, under your made-up name. In a town, everybody’s show up here.'}</p>
            <div class="cb-cols">
              <section><h3>Who&rsquo;s playing</h3>${rows(L.recent, 'No plays yet. Take a seat.')}</section>
              <section><h3>Biggest wins</h3>${rows(L.wins, 'No wins yet.')}</section>
            </div>
            ${L.town && mine.length ? `<section class="cb-mine"><h3>Your plays this visit</h3>${rows(mine.map((p) => ({ name: p.name, game: gameWord(p.kind), net: p.net, me: true })), '')}</section>` : ''}
          </div>`;
        };
        render();
        me.panels.add(render);
      },
      close(): void { if (render) me.panels.delete(render); render = null; },
    };
  }

  info(): Record<string, unknown> {
    return { ...this.stats, inTown: this.inTown, shown: this.shown, net: this.link ? this.link.info() : null, version: this.link?.version ?? 0 };
  }
}
