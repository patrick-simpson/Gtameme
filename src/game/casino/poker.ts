// No-Limit Texas Hold'em at the Loose Change Lodge's poker table (casino lane "poker", Dec 6): the player and three to five
// AI players (tight, loose and bluffer styles), blinds, check / call / raise / fold / all-in, side pots, a showdown that
// shows the winning hand. Maths and the table engine are in pokerRules.ts (tests: tools/casino/poker.mjs).
// House rules, said on the buy-in screen: NO RAKE (the casino takes nothing from any pot); buy-in $1 to $500; chips over
// the $500 table limit go back to the player's pocket between hands, so no bet passes the limit.
// Money: the buy-in is taken at once (ctx.pay) and the player's whole stack is paid back when she stands up. If she
// stands up, or the page closes (GAME-SEC-02), in the middle of a hand, that hand is cancelled and every chip goes back to
// whoever put it in, so a stake is never lost to a reload.
import '../../ui/casinoGames.css';
import '../../ui/casinoPoker.css';
import type { CasinoCtx, CasinoGame } from '../casinoFloor';
import { RANK_TEXT, SUIT_TEXT, type PokerCard } from './videoPokerMath';
import { BLINDS, PokerTable, aiAction, describe, pickOpponents, score7, type Seat } from './pokerRules';
import { $, cardFace, esc, Timers } from './common';

const STYLE_WORD = { tight: 'Tight', loose: 'Loose', bluffer: 'Bluffer', you: 'You' } as const;
const BUYINS = [20, 50, 100, 200, 500];
const SUIT_NAME = ['spades', 'hearts', 'diamonds', 'clubs'];

class Poker implements CasinoGame {
  readonly kind = 'poker' as const;
  readonly title = "Texas Hold'em";
  private ctx!: CasinoCtx;
  private root!: HTMLElement;
  private t = new Timers();
  private stage: 'buyin' | 'play' = 'buyin';
  private table: PokerTable | null = null;
  private blind = 1;
  private buyin = 100;
  private raiseTo = 0;
  private msg = '';
  private msgCls = '';
  private shown = false;      // the last hand's cards are face up
  private heroHandIn = false;
  private reported = false;
  private fresh = new Set<string>();
  private lastBoard = 0;
  private closed = true;

  open(panel: HTMLElement, ctx: CasinoCtx): void {
    this.ctx = ctx; this.closed = false;
    this.stage = 'buyin'; this.table = null; this.msg = ''; this.msgCls = '';
    this.buyin = Math.min(100, Math.max(ctx.limits.min, ctx.cash()));
    panel.innerHTML = '<div class="cg pk"></div>';
    this.root = panel.firstElementChild as HTMLElement;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
      if (b && !(b as HTMLButtonElement).disabled) this.act(b.dataset.a as string, Number(b.dataset.v ?? 0));
    });
    this.root.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.a === 'slide') { this.setRaise(Number(el.value)); }
    });
    this.draw();
  }

  /** Stand up: a hand in progress is cancelled (chips back to whoever put them in), then her whole stack is paid back. */
  close(): void {
    this.closed = true;
    this.t.clearAll();
    const t = this.table;
    if (t && this.stage === 'play') {
      if (t.handLive) t.voidHand();
      const me = t.seats[0];
      if (me.stack > 0) { this.ctx.pay(me.stack, 'poker cash out'); me.stack = 0; }
    }
    this.table = null; this.stage = 'buyin';
  }

  key(e: KeyboardEvent): boolean {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return false;
    const inBtn = !!(e.target as HTMLElement)?.closest?.('button');
    const c = e.code, t = this.table;
    if (this.stage === 'buyin') { if ((c === 'Space' || c === 'Enter') && !inBtn) { this.act('sit'); return true; } return false; }
    if (!t) return false;
    if (!t.handLive) { if ((c === 'Space' || c === 'Enter') && !inBtn) { this.act('next'); return true; } return false; }
    if (t.cur !== 0) return false;
    if (c === 'KeyF') { this.act('fold'); return true; }
    if (c === 'KeyC' || ((c === 'Space' || c === 'Enter') && !inBtn)) { this.act('call'); return true; }
    if (c === 'KeyR') { this.act('raise'); return true; }
    if (c === 'KeyA') { this.act('all'); return true; }
    if (c === 'ArrowUp' || c === 'ArrowDown') { this.setRaise(this.raiseTo + (c === 'ArrowUp' ? 1 : -1) * t.bb, true); return true; }
    return false;
  }

  // ---- actions from the panel ----
  private act(a: string, v = 0): void {
    const ctx = this.ctx;
    if (this.stage === 'buyin') {
      if (a === 'blind') { this.blind = v; this.fitBuyin(); this.draw(); }
      else if (a === 'buyin') { this.buyin = Math.max(ctx.limits.min, Math.min(ctx.limits.max, v, ctx.cash())); this.draw(); }
      else if (a === 'sit') this.sit();
      return;
    }
    const t = this.table;
    if (!t) return;
    if (a === 'next') { if (!t.handLive) this.deal(); return; }
    if (a === 'add') { this.addChips(v); return; }
    if (!t.handLive || t.cur !== 0) return;
    const L = t.legal(0);
    if (!L) return;
    let ok = false;
    if (a === 'fold') ok = t.act({ t: 'fold' });
    else if (a === 'call') ok = t.act(L.canCheck ? { t: 'check' } : { t: 'call' });
    else if (a === 'raise') ok = L.canRaise && t.act({ t: 'raise', to: this.raiseTo });
    else if (a === 'all') ok = t.act(L.maxTo > t.currentBet && L.canRaise ? { t: 'raise', to: L.maxTo } : { t: 'call' });
    else if (a === 'size') { this.setRaise(v, true); return; }
    else if (a === 'half' || a === 'pot') {
      const pot = t.potTotal + L.toCall;
      this.setRaise(t.currentBet + Math.round(pot * (a === 'half' ? 0.5 : 1)), true); return;
    }
    if (ok) this.afterAction();
  }

  private fitBuyin(): void {
    const bb = BLINDS[this.blind].bb, cash = this.ctx.cash();
    const lo = Math.min(cash, this.ctx.limits.max, Math.max(this.ctx.limits.min, bb * 10));
    this.buyin = Math.max(lo, Math.min(this.buyin, this.ctx.limits.max, cash));
  }

  private sit(): void {
    const ctx = this.ctx, bl = BLINDS[this.blind];
    const amt = Math.max(ctx.limits.min, Math.min(ctx.limits.max, this.buyin));
    if (ctx.cash() < amt || amt < ctx.limits.min) { this.msg = `You have ${$(ctx.cash())}: buy in for less.`; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-amt, 'poker buy-in')) return;
    const t = new PokerTable(bl.sb, bl.bb, ctx.rng, ctx.limits.max);
    t.addSeat('You', 'you', amt);
    const n = 3 + Math.floor(ctx.rng() * 3);
    for (const o of pickOpponents(n, ctx.rng)) t.addSeat(o.name, o.style, this.aiStack(bl.bb));
    this.table = t; this.stage = 'play';
    this.msg = `${n} players join you. Blinds ${$(bl.sb)}/${$(bl.bb)}. No rake.`; this.msgCls = '';
    this.draw();
    this.deal();
  }

  private aiStack(bb: number): number { return Math.min(this.ctx.limits.max, bb * (40 + Math.floor(this.ctx.rng() * 61))); }

  private addChips(v: number): void {
    const t = this.table, ctx = this.ctx;
    if (!t || t.handLive) return;
    const me = t.seats[0];
    const room = ctx.limits.max - me.stack;
    const amt = Math.max(0, Math.min(v <= 0 ? room : v, room, ctx.cash()));
    if (amt <= 0) { this.msg = room <= 0 ? `The table limit is ${$(ctx.limits.max)}.` : `You have ${$(ctx.cash())}.`; this.msgCls = 'lose'; this.draw(); return; }
    if (!ctx.pay(-amt, 'poker chips')) return;
    me.stack += amt;
    this.msg = `You add ${$(amt)} in chips.`; this.msgCls = '';
    this.draw();
  }

  /** Deal the next hand. */
  private deal(): void {
    const t = this.table, ctx = this.ctx;
    if (!t || t.handLive || this.closed) return;
    // chips over the table limit go home to her pocket
    const over = t.trimStacks();
    if (over[0] > 0) { ctx.pay(over[0], 'poker chips over the limit'); this.msg = `${$(over[0])} over the ${$(ctx.limits.max)} table limit went back to your pocket.`; this.msgCls = ''; }
    const log: string[] = [];
    for (const s of t.seats) if (s.id > 0 && s.stack < t.bb * 10) { s.stack = this.aiStack(t.bb); log.push(`${s.name} buys more chips`); }
    if (t.seats[0].stack <= 0) { this.msg = ctx.cash() > 0 ? 'You are out of chips: add some to keep playing.' : 'You are out of chips and cash.'; this.msgCls = 'lose'; this.draw(); return; }
    t.startHand();
    this.shown = false; this.reported = false; this.heroHandIn = t.seats[0].inHand;
    this.fresh = new Set(['h0', 'h1']); this.lastBoard = 0;
    if (!over[0]) { this.msg = ''; this.msgCls = ''; }
    this.draw();
    this.afterAction(true);
  }

  private afterAction(first = false): void {
    const t = this.table;
    if (!t || this.closed) return;
    if (!t.handLive) { this.finishHand(); return; }
    if (!first) this.fresh.clear();
    if (t.board.length > this.lastBoard) { for (let i = this.lastBoard; i < t.board.length; i++) this.fresh.add('b' + i); this.lastBoard = t.board.length; }
    this.preset();
    this.draw();
    if (t.cur !== 0) {
      const quick = t.seats[0].folded || t.seats[0].allIn;
      this.t.after(quick ? 280 : 520 + Math.floor(this.ctx.rng() * 520), () => {
        if (!this.table || this.closed || !t.handLive || t.cur === 0 || t.cur < 0) return;
        if (!t.act(aiAction(t, this.ctx.rng))) t.act({ t: 'fold' });
        this.afterAction();
      });
    }
  }

  /** A sensible raise size when it is her turn: the minimum. */
  private preset(): void {
    const t = this.table;
    if (!t || t.cur !== 0) return;
    const L = t.legal(0);
    if (L) this.raiseTo = Math.max(L.minTo, Math.min(L.maxTo, this.raiseTo < L.minTo ? L.minTo : this.raiseTo));
  }

  private setRaise(v: number, redraw = false): void {
    const t = this.table, L = t?.legal(0);
    if (!t || !L) return;
    this.raiseTo = Math.max(L.minTo, Math.min(L.maxTo, Math.round(v)));
    if (redraw) { this.draw(); return; }
    const lab = this.root.querySelector('[data-a="raise"]') as HTMLElement | null;
    if (lab) lab.innerHTML = this.raiseLabel(t, L.maxTo);
    const n = this.root.querySelector('.pk-amt') as HTMLElement | null;
    if (n) n.textContent = $(this.raiseTo);
  }

  private raiseLabel(t: PokerTable, maxTo: number): string {
    if (this.raiseTo >= maxTo) return 'All in';
    return `${t.currentBet === 0 ? 'Bet' : 'Raise to'} ${$(this.raiseTo)}`;
  }

  private finishHand(): void {
    const t = this.table;
    if (!t || !t.result) { this.draw(); return; }
    const r = t.result;
    this.shown = r.showdown;
    this.fresh.clear();
    if (t.board.length > this.lastBoard) { for (let i = this.lastBoard; i < t.board.length; i++) this.fresh.add('b' + i); this.lastBoard = t.board.length; }
    const net = r.net.get(0) ?? 0;
    if (this.heroHandIn && !this.reported) {
      this.reported = true;
      this.msg = net > 0 ? `You win ${$(net)}! ${r.headline}.` : net < 0 ? `${r.headline}. You lose ${$(-net)}.` : r.headline + '.';
      this.msgCls = net > 0 ? 'win' : net < 0 ? 'lose' : '';
      this.draw();
      this.ctx.report(net, `Hold'em: ${r.headline}`);
    } else { this.msg = r.headline + '.'; this.draw(); }
  }

  // ---- drawing ----
  private cardHtml(c: PokerCard | null, key: string, extra = ''): string {
    if (!c) return `<span class="bj-card back ${extra}"></span>`;
    const red = c.s === 1 || c.s === 2;
    const d = this.fresh.has(key) ? ` style="--d:${(key.startsWith('b') ? (Number(key.slice(1)) % 3) * 0.08 : 0).toFixed(2)}s"` : ' style="animation:none"';
    return `<span class="bj-card${red ? ' red' : ''} ${extra}"${d} role="img" aria-label="${RANK_TEXT[c.r]} of ${SUIT_NAME[c.s]}">${cardFace(RANK_TEXT[c.r], SUIT_TEXT[c.s])}</span>`;
  }

  private oppHtml(s: Seat, t: PokerTable): string {
    const r = t.result;
    const showFace = this.shown && !s.folded && s.inHand && r?.shown.has(s.id);
    const cards = s.hole.length ? s.hole.map((c, i) => this.cardHtml(showFace ? c : null, 'o' + s.id + i)).join('') : '';
    const won = r && (r.net.get(s.id) ?? 0) > 0;
    let status = '';
    if (!s.inHand) status = 'Sitting out';
    else if (s.folded) status = 'Folded';
    else if (s.allIn) status = 'All in';
    else if (t.cur === s.id) status = 'Thinking...';
    if (showFace && r) status = (r.shown.get(s.id) ?? '').replace(/^an? /, '');
    if (won && r) status = `Wins ${$((r.net.get(s.id) as number) + s.total)}`;
    const cls = ['pk-opp', showFace ? 'show' : '', t.cur === s.id ? 'act' : '', s.folded || !s.inHand ? 'fold' : '', won ? 'won' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}"><div class="pk-nm"><b>${esc(s.name)}</b>${s.id === t.button ? '<em class="pk-d">D</em>' : ''}</div>
      <small class="pk-sty ${s.style}">${STYLE_WORD[s.style]}</small>
      <div class="pk-cards">${cards}</div>
      <div class="pk-st">${$(s.stack)}${s.bet > 0 ? `<span class="pk-bet">bet ${$(s.bet)}</span>` : ''}</div>
      <div class="pk-tag">${esc(status)}</div></div>`;
  }

  private draw(): void {
    if (!this.root || this.closed) return;
    if (this.stage === 'buyin') { this.drawBuyin(); return; }
    const t = this.table, ctx = this.ctx;
    if (!t) return;
    const me = t.seats[0];
    const L = t.cur === 0 ? t.legal(0) : null;
    const r = t.result;
    const board = [0, 1, 2, 3, 4].map((i) => t.board[i] ? this.cardHtml(t.board[i], 'b' + i) : '<span class="bj-card empty"></span>').join('');
    const heroWon = r && (r.net.get(0) ?? 0) > 0;
    const hero = me.hole.map((c, i) => this.cardHtml(c, 'h' + i)).join('');
    let hint = '';
    if (me.hole.length === 2 && t.board.length >= 3 && !me.folded) hint = 'You have ' + describe(score7([...me.hole, ...t.board]));
    else if (me.hole.length === 2 && me.folded) hint = 'You folded';
    const pot = t.potTotal;
    let controls = '';
    if (t.handLive && L) {
      const canR = L.canRaise;
      const pre = canR ? `<div class="pk-size">
          <button class="cg-btn alt sm" data-a="size" data-v="${L.minTo}">Min</button>
          <button class="cg-btn alt sm" data-a="half">&frac12; pot</button>
          <button class="cg-btn alt sm" data-a="pot">Pot</button>
          <button class="cg-btn hot sm" data-a="all">All in</button>
          <input class="pk-slide" type="range" data-a="slide" min="${L.minTo}" max="${L.maxTo}" step="1" value="${this.raiseTo}" aria-label="Raise to">
          <b class="pk-amt">${$(this.raiseTo)}</b></div>` : '';
      controls = `${pre}<div class="cg-bar pk-act">
          <button class="cg-btn hot" data-a="fold">Fold <span class="cg-key">F</span></button>
          <button class="cg-btn big" data-a="call">${L.canCheck ? 'Check' : L.callAmt < L.toCall || L.callAmt === me.stack ? `Call ${$(L.callAmt)} all in` : `Call ${$(L.callAmt)}`} <span class="cg-key">C</span></button>
          ${canR ? `<button class="cg-btn" data-a="raise">${this.raiseLabel(t, L.maxTo)} <span class="cg-key">R</span></button>` : ''}
        </div>`;
    } else if (t.handLive) {
      controls = `<div class="cg-bar pk-act"><span class="pk-wait">${t.cur >= 0 ? esc(t.seats[t.cur].name) + ' is thinking...' : 'Dealing...'}</span></div>`;
    } else {
      const room = ctx.limits.max - me.stack;
      const add = room > 0 && ctx.cash() > 0 ? `<div class="cg-bar pk-add"><small>${me.stack <= 0 ? 'Rebuy' : 'Add chips'}</small>
          ${[20, 100].filter((v) => v < room && v <= ctx.cash()).map((v) => `<button class="cg-btn alt sm" data-a="add" data-v="${v}">+${$(v)}</button>`).join('')}
          <button class="cg-btn alt sm" data-a="add" data-v="0">Fill to ${$(Math.min(ctx.limits.max, me.stack + ctx.cash()))}</button></div>` : '';
      controls = `${add}<div class="cg-bar pk-act">${me.stack > 0 ? `<button class="cg-btn big" data-a="next">Next hand <span class="cg-key">Space</span></button>` : ''}</div>`;
    }
    const log = t.log.slice(-4).map((l) => `<div>${esc(l)}</div>`).join('');
    this.root.innerHTML = `<div class="pk-top"><span>No-Limit Hold'em &middot; blinds <b>${$(t.sb)}/${$(t.bb)}</b> &middot; no rake</span><span>Hand ${t.hands}</span></div>
      <div class="pk-felt">
        <div class="pk-opps">${t.seats.slice(1).map((s) => this.oppHtml(s, t)).join('')}</div>
        <div class="pk-mid"><div class="pk-board">${board}</div><div class="pk-pot">Pot <b>${$(pot)}</b>${t.street !== 'done' ? `<small>${t.street}</small>` : ''}</div></div>
        <div class="pk-me${heroWon ? ' won' : ''}${t.cur === 0 ? ' act' : ''}${me.folded ? ' fold' : ''}"><div class="pk-cards">${hero}</div>
          <div class="pk-mi"><b>You${t.seats[0].id === t.button ? ' <em class="pk-d">D</em>' : ''}</b><span class="pk-st">${$(me.stack)}${me.bet > 0 ? `<span class="pk-bet">bet ${$(me.bet)}</span>` : ''}</span><small>${esc(hint)}</small></div></div>
      </div>
      <div class="cg-msg ${this.msgCls}" aria-live="polite">${esc(this.msg) || '&nbsp;'}</div>
      <div class="pk-ctl">${controls}</div>
      <div class="pk-log">${log}</div>
      <div class="cg-fine">Chips cashed out when you stand up &middot; ${$(ctx.limits.min)} to ${$(ctx.limits.max)} limits &middot; <span class="cg-key">F</span> fold <span class="cg-key">C</span> check / call <span class="cg-key">R</span> raise <span class="cg-key">A</span> all in</div>`;
  }

  private drawBuyin(): void {
    const ctx = this.ctx, cash = ctx.cash(), bl = BLINDS[this.blind];
    const opts = BUYINS.filter((v) => v <= cash && v <= ctx.limits.max && v >= Math.min(bl.bb * 10, cash));
    if (cash > 0 && cash <= ctx.limits.max && !opts.includes(cash)) opts.push(cash);
    if (cash > ctx.limits.max && !opts.includes(ctx.limits.max)) opts.push(ctx.limits.max);
    opts.sort((a, b) => a - b);
    const blinds = BLINDS.map((b, i) => `<button class="cg-btn ${i === this.blind ? '' : 'alt'}" data-a="blind" data-v="${i}">${$(b.sb)} / ${$(b.bb)}</button>`).join('');
    const buys = opts.map((v) => `<button class="cg-btn ${v === this.buyin ? '' : 'alt'}" data-a="buyin" data-v="${v}">${$(v)}</button>`).join('');
    this.root.innerHTML = `<div class="pk-intro"><h3>No-Limit Texas Hold'em</h3>
      <p>You against three to five players: tight ones fold a lot, loose ones call everything, bluffers bet with nothing. Best five cards of your two and the five on the board win. <b>No rake</b>: the Lodge takes nothing from any pot.</p>
      <div class="pk-pick"><small>Blinds</small><div class="cg-bar">${blinds}</div></div>
      <div class="pk-pick"><small>Buy in (${$(ctx.limits.min)} to ${$(ctx.limits.max)}; you have ${$(cash)})</small><div class="cg-bar">${buys || '<span class="pk-wait">You have no cash to buy in with.</span>'}</div></div>
      <div class="cg-msg ${this.msgCls}">${esc(this.msg) || '&nbsp;'}</div>
      <div class="cg-bar"><button class="cg-btn big" data-a="sit" ${cash < ctx.limits.min ? 'disabled' : ''}>Sit down with ${$(Math.min(this.buyin, cash))} <span class="cg-key">Space</span></button></div>
      <div class="cg-fine">Your chips come back to your wallet when you stand up. A hand cancelled by standing up returns every chip. Chips over ${$(ctx.limits.max)} go back to your pocket between hands.</div></div>`;
  }
}

export const pokerGame = new Poker();
