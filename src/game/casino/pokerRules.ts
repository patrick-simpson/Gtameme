// No-Limit Texas Hold'em's pure maths and table engine (no DOM): the 7-card evaluator, side pots, the betting round state
// machine and the AI players' decisions. Used by poker.ts (the panel) and tools/casino/poker.mjs (the tests).
// House rules: no rake at all (the casino takes nothing from a pot); whole dollars; the player's stack never passes the
// table's $500 limit and a buy-in is $1 to $500.
import { shuffled, type PokerCard } from './videoPokerMath';

export type { PokerCard };
export const CAT_NAME = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush', 'Royal flush'];
const R = ['', '', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
const RN = ['', '', 'twos', 'threes', 'fours', 'fives', 'sixes', 'sevens', 'eights', 'nines', 'tens', 'jacks', 'queens', 'kings', 'aces'];
const B = 15;
const SUIT = ['s', 'h', 'd', 'c'];

/** Score of exactly five cards: category (0 high card .. 8 straight flush) then the ranks that decide it, packed base 15. */
export function score5(h: PokerCard[]): number {
  const rs = h.map((c) => c.r).sort((a, b) => b - a);
  const flush = h.every((c) => c.s === h[0].s);
  const cnt = new Map<number, number>();
  for (const r of rs) cnt.set(r, (cnt.get(r) ?? 0) + 1);
  // ranks ordered by (count desc, rank desc): the tie-break order
  const ord = [...cnt.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const g = ord.map((e) => e[1]);
  let straightHi = 0;
  if (cnt.size === 5) {
    if (rs[0] - rs[4] === 4) straightHi = rs[0];
    else if (rs[0] === 14 && rs[1] === 5 && rs[2] === 4 && rs[3] === 3 && rs[4] === 2) straightHi = 5;
  }
  let cat: number, key: number[];
  if (straightHi && flush) { cat = 8; key = [straightHi]; }
  else if (g[0] === 4) { cat = 7; key = ord.map((e) => e[0]); }
  else if (g[0] === 3 && g[1] === 2) { cat = 6; key = ord.map((e) => e[0]); }
  else if (flush) { cat = 5; key = rs; }
  else if (straightHi) { cat = 4; key = [straightHi]; }
  else if (g[0] === 3) { cat = 3; key = ord.map((e) => e[0]); }
  else if (g[0] === 2 && g[1] === 2) { cat = 2; key = ord.map((e) => e[0]); }
  else if (g[0] === 2) { cat = 1; key = ord.map((e) => e[0]); }
  else { cat = 0; key = rs; }
  let s = cat;
  for (let i = 0; i < 5; i++) s = s * B + (key[i] ?? 0);
  return s;
}

const COMBOS7: number[][] = [];
for (let a = 0; a < 7; a++) for (let b = a + 1; b < 7; b++) COMBOS7.push([0, 1, 2, 3, 4, 5, 6].filter((i) => i !== a && i !== b));

/** Best five of five, six or seven cards: the score (bigger wins; equal scores split) and the five cards. */
export function best5(cards: PokerCard[]): { score: number; five: PokerCard[] } {
  if (cards.length === 5) return { score: score5(cards), five: cards.slice() };
  let bs = -1, bf: PokerCard[] = [];
  const n = cards.length;
  const pick = (idx: number[]): void => { const f = idx.map((i) => cards[i]); const s = score5(f); if (s > bs) { bs = s; bf = f; } };
  if (n === 7) for (const c of COMBOS7) pick(c);
  else for (let skip = 0; skip < n; skip++) pick([...Array(n).keys()].filter((i) => i !== skip));
  return { score: bs, five: bf };
}
const pack = (cat: number, key: number[]): number => { let s = cat; for (let i = 0; i < 5; i++) s = s * B + (key[i] ?? 0); return s; };
/** Highest card of a straight in a rank-presence array (index 2..14, the ace also counts low), or 0. */
function straightHigh(has: ArrayLike<number>): number {
  for (let hi = 14; hi >= 6; hi--) { let k = 0; while (k < 5 && has[hi - k]) k++; if (k === 5) return hi; }
  return has[14] && has[2] && has[3] && has[4] && has[5] ? 5 : 0;
}
/** The score of the best five of five, six or seven cards, worked out directly (same numbers best5 gives, much faster). */
export function score7(cards: PokerCard[]): number {
  const cnt = new Array<number>(15).fill(0), bySuit: number[][] = [[], [], [], []];
  for (const c of cards) { cnt[c.r]++; bySuit[c.s].push(c.r); }
  let fl = -1;
  for (let s = 0; s < 4; s++) if (bySuit[s].length >= 5) fl = s;
  if (fl >= 0) {
    const has = new Array<number>(15).fill(0);
    for (const r of bySuit[fl]) has[r] = 1;
    const sf = straightHigh(has);
    if (sf) return pack(8, [sf]);
  }
  const quads: number[] = [], trips: number[] = [], pairs: number[] = [], singles: number[] = [];
  for (let r = 14; r >= 2; r--) { const n = cnt[r]; if (n === 4) quads.push(r); else if (n === 3) trips.push(r); else if (n === 2) pairs.push(r); else if (n === 1) singles.push(r); }
  const others = (skip: number[], k: number): number[] => { const o: number[] = []; for (let r = 14; r >= 2 && o.length < k; r--) if (cnt[r] && !skip.includes(r)) o.push(r); return o; };
  if (quads.length) return pack(7, [quads[0], ...others([quads[0]], 1)]);
  if (trips.length && (pairs.length || trips.length > 1)) return pack(6, [trips[0], Math.max(pairs[0] ?? 0, trips[1] ?? 0)]);
  if (fl >= 0) return pack(5, bySuit[fl].slice().sort((a, b) => b - a).slice(0, 5));
  const sh = straightHigh(cnt);
  if (sh) return pack(4, [sh]);
  if (trips.length) return pack(3, [trips[0], ...others([trips[0]], 2)]);
  if (pairs.length >= 2) return pack(2, [pairs[0], pairs[1], ...others([pairs[0], pairs[1]], 1)]);
  if (pairs.length) return pack(1, [pairs[0], ...others([pairs[0]], 3)]);
  return pack(0, singles.slice(0, 5));
}
/** Category 0..9 (9 is the royal flush) of a score. */
export function category(score: number): number {
  const c = Math.floor(score / B ** 5);
  return c === 8 && Math.floor(score / B ** 4) % B === 14 ? 9 : c;
}
/** "Full house, kings full of fours" style words for a score. */
export function describe(score: number): string {
  const k = [4, 3, 2, 1, 0].map((p) => Math.floor(score / B ** p) % B);
  const c = category(score);
  switch (c) {
    case 9: return 'a royal flush';
    case 8: return `a straight flush, ${R[k[0]]} high`;
    case 7: return `four of a kind, ${RN[k[0]]}`;
    case 6: return `a full house, ${RN[k[0]]} full of ${RN[k[1]]}`;
    case 5: return `a flush, ${R[k[0]]} high`;
    case 4: return `a straight, ${R[k[0]]} high`;
    case 3: return `three of a kind, ${RN[k[0]]}`;
    case 2: return `two pair, ${RN[k[0]]} and ${RN[k[1]]}`;
    case 1: return `a pair of ${RN[k[0]]}`;
    default: return `${R[k[0]]} high`;
  }
}

// ---- side pots ----
export interface Contrib { id: number; total: number; folded: boolean }
export interface Pot { amount: number; eligible: number[] }
/** Main pot and side pots from what each player put in this hand. Folded players' chips stay in the pots they reached
 * but they can win none of them. A level only one live player reached (an uncalled bet) is a pot of its own with that one
 * player eligible: that is his chips coming back. */
export function buildPots(cs: Contrib[]): Pot[] {
  const levels = [...new Set(cs.filter((c) => !c.folded && c.total > 0).map((c) => c.total))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const lv of levels) {
    let amount = 0;
    for (const c of cs) amount += Math.max(0, Math.min(c.total, lv) - Math.min(c.total, prev));
    const eligible = cs.filter((c) => !c.folded && c.total >= lv).map((c) => c.id);
    const last = pots[pots.length - 1];
    if (last && last.eligible.length === eligible.length && last.eligible.every((e, i) => e === eligible[i])) last.amount += amount;
    else pots.push({ amount, eligible });
    prev = lv;
  }
  // Chips from folded players above the top live level (cannot happen in a legal hand) go to the last pot.
  let extra = 0;
  for (const c of cs) if (c.folded && c.total > prev) extra += c.total - prev;
  if (extra && pots.length) pots[pots.length - 1].amount += extra;
  return pots.filter((p) => p.amount > 0);
}

/** Share out pots: scores by player id; the odd chip of a split goes to the first winner after the button (order = seat order from the button). */
export function awardPots(pots: Pot[], scores: Map<number, number>, orderFromButton: number[]): { won: Map<number, number>; detail: { amount: number; winners: number[]; score: number }[] } {
  const won = new Map<number, number>();
  const detail: { amount: number; winners: number[]; score: number }[] = [];
  for (const p of pots) {
    let top = -1;
    for (const id of p.eligible) top = Math.max(top, scores.get(id) ?? -1);
    const ws = orderFromButton.filter((id) => p.eligible.includes(id) && (scores.get(id) ?? -1) === top);
    const share = Math.floor(p.amount / ws.length);
    let rem = p.amount - share * ws.length;
    for (const id of ws) { const x = share + (rem > 0 ? 1 : 0); if (rem > 0) rem--; won.set(id, (won.get(id) ?? 0) + x); }
    detail.push({ amount: p.amount, winners: ws, score: top });
  }
  return { won, detail };
}

// ---- the table ----
export type Style = 'tight' | 'loose' | 'bluffer' | 'you';
export type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'done';
export interface Seat {
  id: number; name: string; style: Style; stack: number; bet: number; total: number;
  folded: boolean; allIn: boolean; acted: boolean; canRaise: boolean; hole: PokerCard[]; inHand: boolean;
  /** Chips at the start of this hand. */
  start: number;
}
export type Action = { t: 'fold' } | { t: 'check' } | { t: 'call' } | { t: 'raise'; to: number };
export interface Legal { toCall: number; canCheck: boolean; canRaise: boolean; minTo: number; maxTo: number; callAmt: number }
export interface HandResult {
  /** Net chips for each seat id this hand (won minus put in). */
  net: Map<number, number>;
  pots: { amount: number; winners: number[]; score: number }[];
  /** Seats whose cards are shown (a showdown), with their hand words. */
  shown: Map<number, string>;
  showdown: boolean;
  /** Who won the most, for the headline. */
  headline: string;
}

export const BLINDS = [{ sb: 1, bb: 2 }, { sb: 2, bb: 4 }, { sb: 5, bb: 10 }] as const;
export const AI_NAMES: { name: string; style: Style }[] = [
  { name: 'Rocky Rhodes', style: 'tight' }, { name: 'Miss Prim', style: 'tight' }, { name: 'Old Walt', style: 'tight' },
  { name: 'Lucky Lou', style: 'loose' }, { name: 'Big Bev', style: 'loose' }, { name: 'Calling Carl', style: 'loose' },
  { name: 'Slick Vic', style: 'bluffer' }, { name: 'Dolly Bluff', style: 'bluffer' }, { name: 'Ace Mulligan', style: 'bluffer' },
];

export class PokerTable {
  seats: Seat[] = [];
  board: PokerCard[] = [];
  deck: PokerCard[] = [];
  street: Street = 'done';
  button = -1;
  cur = -1;
  currentBet = 0;
  minRaise = 0;
  pot = 0;
  log: string[] = [];
  result: HandResult | null = null;
  hands = 0;

  constructor(public sb: number, public bb: number, private rng: () => number, public maxStack = 500) {}

  /** Seat 0 is the player; ais come from AI_NAMES order picked by the caller. */
  addSeat(name: string, style: Style, stack: number): Seat {
    const s: Seat = { id: this.seats.length, name, style, stack, bet: 0, total: 0, folded: false, allIn: false, acted: false, canRaise: true, hole: [], inHand: false, start: stack };
    this.seats.push(s);
    return s;
  }

  get handLive(): boolean { return this.street !== 'done'; }
  private liveSeats(): Seat[] { return this.seats.filter((s) => s.inHand && !s.folded); }
  /** Seat order starting just after seat `from`, round the table. */
  private after(from: number): Seat[] { const n = this.seats.length; return Array.from({ length: n }, (_, i) => this.seats[(from + 1 + i) % n]); }
  /** All chips in the middle: collected pots plus bets on the table. */
  get potTotal(): number { return this.seats.reduce((a, s) => a + s.total, 0); }

  /** Between hands: chips over the table's $500 limit go back to the player's pocket (so no bet ever passes the limit).
   * Returns what each seat took off the table, by seat id. */
  trimStacks(): number[] { return this.seats.map((q) => { const x = Math.max(0, q.stack - this.maxStack); q.stack -= x; return x; }); }

  /** Can a hand start: two or more seats with chips. */
  canDeal(): boolean { return this.seats.filter((s) => s.stack > 0).length >= 2; }

  startHand(): void {
    this.hands++;
    this.log = []; this.result = null; this.board = [];
    this.deck = shuffled(this.rng);
    for (const s of this.seats) { s.inHand = s.stack > 0; s.folded = !s.inHand; s.allIn = false; s.acted = false; s.canRaise = true; s.bet = 0; s.total = 0; s.hole = []; s.start = s.stack; }
    const live = this.seats.filter((s) => s.inHand);
    // the button moves to the next seat with chips
    let b = this.button;
    for (let i = 0; i < this.seats.length; i++) { b = (b + 1) % this.seats.length; if (this.seats[b].inHand) break; }
    this.button = b;
    const heads = live.length === 2;
    const order = this.after(b).filter((s) => s.inHand);       // clockwise from the button's left
    const sbSeat = heads ? this.seats[b] : order[0];
    const bbSeat = heads ? order[0] : order[1];
    for (let r = 0; r < 2; r++) for (const s of this.after(b)) if (s.inHand) s.hole.push(this.deck.shift() as PokerCard);
    this.street = 'preflop';
    this.post(sbSeat, this.sb, 'small blind');
    this.post(bbSeat, this.bb, 'big blind');
    this.currentBet = Math.max(sbSeat.bet, bbSeat.bet);
    this.minRaise = this.bb;
    // first to act: left of the big blind (heads up that is the button, who is the small blind)
    this.resolve(bbSeat.id);
  }

  private post(s: Seat, amt: number, what: string): void {
    const a = Math.min(amt, s.stack);
    s.stack -= a; s.bet += a; s.total += a;
    if (s.stack === 0) s.allIn = true;
    this.log.push(`${s.name} posts the ${what}${s.allIn ? ' (all in)' : ''}: $${a}`);
  }

  legal(id = this.cur): Legal | null {
    const s = this.seats[id];
    if (!s || !this.handLive || id !== this.cur || s.folded || s.allIn) return null;
    const toCall = Math.max(0, this.currentBet - s.bet);
    const callAmt = Math.min(toCall, s.stack);
    const maxTo = s.bet + s.stack;
    const minTo = Math.min(maxTo, Math.max(this.currentBet + this.minRaise, this.bb));
    const canRaise = s.canRaise && s.stack > toCall;
    return { toCall, callAmt, canCheck: toCall === 0, canRaise, minTo, maxTo };
  }

  /** Apply the current player's action. Returns false (nothing changes) if it is not allowed. */
  act(a: Action): boolean {
    const L = this.legal();
    if (!L) return false;
    const s = this.seats[this.cur];
    if (a.t === 'check') { if (!L.canCheck) return false; this.log.push(`${s.name} checks`); }
    else if (a.t === 'fold') { s.folded = true; this.log.push(`${s.name} folds`); }
    else if (a.t === 'call') {
      if (L.toCall === 0) return false;
      s.stack -= L.callAmt; s.bet += L.callAmt; s.total += L.callAmt;
      if (s.stack === 0) s.allIn = true;
      this.log.push(`${s.name} calls $${L.callAmt}${s.allIn ? ' (all in)' : ''}`);
    } else {
      let to = Math.floor(a.to);
      if (!Number.isFinite(to) || !L.canRaise) return false;
      if (to > L.maxTo) to = L.maxTo;
      if (to <= this.currentBet) return false;
      if (to < L.minTo && to !== L.maxTo) return false;
      const put = to - s.bet, inc = to - this.currentBet;
      s.stack -= put; s.bet = to; s.total += put;
      if (s.stack === 0) s.allIn = true;
      const full = inc >= this.minRaise;
      if (full) { this.minRaise = inc; for (const o of this.seats) if (o.id !== s.id && !o.folded && !o.allIn) { o.acted = false; o.canRaise = true; } }
      else { for (const o of this.seats) if (o.id !== s.id && o.acted) o.canRaise = false; }   // a short all-in does not reopen the betting
      const word = this.currentBet === 0 && this.street !== 'preflop' ? 'bets' : 'raises to';
      this.currentBet = to;
      this.log.push(`${s.name} ${word} $${to}${s.allIn ? ' (all in)' : ''}`);
    }
    s.acted = true;
    this.advance();
    return true;
  }

  private needsToAct(s: Seat): boolean { return s.inHand && !s.folded && !s.allIn && (!s.acted || s.bet < this.currentBet); }

  private advance(): void { this.resolve(this.cur); }

  /** Find who acts next after seat `from`; when the betting round is closed (or nobody left can bet) deal the next street,
   * run the board out, or go to the showdown. */
  private resolve(from: number): void {
    for (;;) {
      const live = this.liveSeats();
      if (live.length === 1) { this.finish(false); return; }
      const nxt = this.after(from).find((s) => this.needsToAct(s));
      const canAct = live.filter((s) => !s.allIn);
      const maxBet = Math.max(...live.map((s) => s.bet));
      const closed = !nxt || (canAct.length === 1 && canAct[0].bet >= maxBet);
      if (!closed) { this.cur = nxt.id; return; }
      if (this.street === 'river') { this.finish(true); return; }
      this.nextStreet();
      from = this.button;
    }
  }

  private nextStreet(): void {
    for (const s of this.seats) { s.bet = 0; s.acted = false; s.canRaise = true; }
    this.currentBet = 0; this.minRaise = this.bb;
    this.deck.shift();                                          // burn
    if (this.street === 'preflop') { this.board.push(...(this.deck.splice(0, 3) as PokerCard[])); this.street = 'flop'; }
    else if (this.street === 'flop') { this.board.push(this.deck.shift() as PokerCard); this.street = 'turn'; }
    else if (this.street === 'turn') { this.board.push(this.deck.shift() as PokerCard); this.street = 'river'; }
    this.log.push(`-- ${this.street}: ${this.board.map((c) => R[c.r] + SUIT[c.s]).join(' ')}`);
  }

  private finish(showdown: boolean): void {
    const live = this.liveSeats();
    // deal out any missing board cards so a showdown is complete
    if (showdown) while (this.board.length < 5) { this.deck.shift(); this.board.push(this.deck.shift() as PokerCard); }
    const scores = new Map<number, number>();
    if (showdown) for (const s of live) scores.set(s.id, score7([...s.hole, ...this.board]));
    else scores.set(live[0].id, 0);
    const pots = buildPots(this.seats.map((s) => ({ id: s.id, total: s.total, folded: s.folded || !s.inHand })));
    const order = this.after(this.button).map((s) => s.id);
    const { won, detail } = awardPots(pots, scores, order);
    const net = new Map<number, number>();
    for (const s of this.seats) {
      if (!s.inHand) continue;
      const w = won.get(s.id) ?? 0;
      s.stack += w;
      net.set(s.id, w - s.total);
    }
    const shown = new Map<number, string>();
    if (showdown) for (const s of live) shown.set(s.id, describe(scores.get(s.id) as number));
    const top = [...won.entries()].sort((a, b) => b[1] - a[1])[0];
    const wn = this.seats[top[0]];
    const headline = showdown ? `${wn.name} wins $${top[1]} with ${describe(scores.get(wn.id) as number)}` : `${wn.name} wins $${top[1]}; everyone else folded`;
    this.log.push(headline);
    this.result = { net, pots: detail, shown, showdown, headline };
    this.street = 'done';
    this.cur = -1;
    for (const s of this.seats) s.bet = 0;
  }

  /** Abandon the hand with nobody the winner: every chip goes back to who put it in. (The player stood up, or the page closed.) */
  voidHand(): void {
    if (!this.handLive) return;
    for (const s of this.seats) { s.stack += s.total; s.total = 0; s.bet = 0; }
    this.result = { net: new Map(this.seats.map((s) => [s.id, 0])), pots: [], shown: new Map(), showdown: false, headline: 'Hand cancelled: chips returned' };
    this.street = 'done'; this.cur = -1;
  }
}

// ---- the AI players ----
/** Chance to win (ties count half) against `opp` random hands, by sampling. */
export function equity(hole: PokerCard[], board: PokerCard[], opp: number, rng: () => number, samples = 120): number {
  const used = new Set([...hole, ...board].map((c) => c.s * 15 + c.r));
  const rest: PokerCard[] = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) if (!used.has(s * 15 + r)) rest.push({ r, s });
  const need = 5 - board.length;
  let win = 0;
  const m = rest.length;
  for (let t = 0; t < samples; t++) {
    const k = need + 2 * opp;
    for (let i = 0; i < k; i++) { const j = i + Math.floor(rng() * (m - i)); const x = rest[i]; rest[i] = rest[j]; rest[j] = x; }
    const full = board.concat(rest.slice(0, need));
    const mine = score7([...hole, ...full]);
    let best = 0, ties = 0;
    for (let o = 0; o < opp; o++) {
      const sc = score7([rest[need + 2 * o], rest[need + 2 * o + 1], ...full]);
      if (sc > best) { best = sc; ties = 1; } else if (sc === best) ties++;
    }
    if (mine > best) win += 1; else if (mine === best) win += 1 / (ties + 1);
  }
  return win / samples;
}

const PROFILE = {
  // callMult: how much equity over the pot odds she wants to call (low = loose); raiseR: raise when equity is this many times her fair share;
  // bluff: chance of betting or raising with nothing; openBB: preflop open size in big blinds
  tight: { callMult: 1.3, raiseR: 1.9, bluff: 0.03, size: 0.6 },
  loose: { callMult: 0.8, raiseR: 1.75, bluff: 0.07, size: 0.55 },
  bluffer: { callMult: 1.0, raiseR: 1.45, bluff: 0.26, size: 0.8 },
  you: { callMult: 1, raiseR: 1.7, bluff: 0.05, size: 0.6 },
} as const;

/** What the seat at the table's turn does. */
export function aiAction(t: PokerTable, rng: () => number): Action {
  const s = t.seats[t.cur], L = t.legal() as Legal;
  const opp = t.seats.filter((o) => o.inHand && !o.folded && o.id !== s.id).length;
  const p = PROFILE[s.style];
  const e = equity(s.hole, t.board, Math.max(1, opp), rng, t.street === 'preflop' ? 90 : 110);
  const fair = 1 / (opp + 1);
  const r = e / fair;
  const pot = t.potTotal;
  const need = L.toCall / Math.max(1, pot + L.toCall);
  const noise = (rng() - 0.5) * 0.12;
  const bluffNow = rng() < p.bluff && (t.street !== 'preflop' || s.style === 'bluffer');
  const want = r + noise;
  const raiseTo = (frac: number): Action => {
    let to = Math.round(t.currentBet + Math.max(t.minRaise, frac * (pot + L.toCall)));
    if (t.street === 'preflop' && t.currentBet <= t.bb) to = Math.round(t.bb * (2.2 + rng() * 1.6));
    to = Math.max(L.minTo, Math.min(L.maxTo, to));
    // committed more than 60% of her stack: shove
    if (to - s.bet >= (s.bet + s.stack - s.bet) * 0.6) to = L.maxTo;
    return { t: 'raise', to };
  };
  if (L.canRaise && ((want >= p.raiseR && e > need * 1.2) || (bluffNow && L.toCall <= s.stack * 0.3))) {
    return raiseTo(p.size * (0.7 + rng() * 0.6));
  }
  if (L.canCheck) {
    // a free card; a small bet with a decent hand
    if (L.canRaise && want > 1.25 && rng() < (s.style === 'tight' ? 0.35 : 0.5)) return raiseTo(0.45 + rng() * 0.3);
    return { t: 'check' };
  }
  const price = L.toCall / (s.stack + s.bet || 1);
  if (e >= need * p.callMult || (s.style === 'loose' && e > 0.18 && price < 0.12)) return { t: 'call' };
  return { t: 'fold' };
}

/** Make N distinct AI opponents (3 to 5) with a spread of styles. */
export function pickOpponents(n: number, rng: () => number): { name: string; style: Style }[] {
  const pool = AI_NAMES.slice();
  const out: { name: string; style: Style }[] = [];
  const need: Style[] = ['tight', 'loose', 'bluffer', 'loose', 'tight'];
  for (let i = 0; i < n; i++) {
    const cand = pool.filter((p) => p.style === need[i]);
    const c = (cand.length ? cand : pool)[Math.floor(rng() * (cand.length || pool.length))];
    pool.splice(pool.indexOf(c), 1);
    out.push(c);
  }
  return out;
}
