// The Places panel on the big map: every business and landmark in Tepid Falls, by category and by name.
// Picking one centres the map on its door and sets the waypoint (the route and the turns come from game/nav.ts).
// Works by touch: big rows, chips that scroll sideways, a tab that folds the panel away on a phone.

import './places.css';
import type { Game } from '../core/game';
import type { ThingsToDo } from '../game/index';
import { distText } from '../game/nav';
import { CATEGORIES, CATEGORY_NAME, findPlaces, type Category, type Place } from '../world/business';
import { CAT_COLOR } from '../world/shopSigns';
import { asDest, hubs, type Dest } from '../game/travel';
import { STATIONS } from '../world/railway';
import { DOCKS } from '../world/ferryRoute';
import { STREETS_NEW } from '../world/streets';
import type { Gig } from '../game/gigs';
import type { EventRow } from '../game/events';
import type { ShotRow } from '../game/shots';
import type { FindRow } from '../game/finds';
import type { FolkRow } from '../game/townsfolk';
import { BOARD } from '../game/project';
import { PROJECT_NAME } from '../world/progress';
import { stationPoint, PLATFORM_IN, PLATFORM_W } from '../world/trainStations';

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

export interface MapView {
  /** Centre the map on a point, zooming in to at least `k` (pixels per metre). */
  focus(x: number, z: number, k: number): void;
  redraw(): void;
}

/** Make `el.innerHTML = same markup` a no-op, so a periodic refresh leaves focus, hover and a click in progress alone. */
function skipSameHtml(el: HTMLElement): void {
  const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  if (!d || !d.get || !d.set) return;
  const get = d.get, set = d.set;
  let last = el.innerHTML;
  Object.defineProperty(el, 'innerHTML', { configurable: true, get() { return get.call(el) as string; }, set(v: string) { if (v === last) return; last = v; set.call(el, v); } });
}

export class PlacesPanel {
  readonly el: HTMLElement;
  private readonly q: HTMLInputElement;
  private readonly chips: HTMLElement;
  private readonly list: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly sel: HTMLElement;
  private cat: Category | null = null;
  /** The chip "Cab stops" is on: the list is the Courtesy Cab's hub stops. */
  private hub = false;
  private hubList: Place[] = [];
  /** The chip "Stations" is on: the list is the Budget Line's three stations, with when the next train is in. */
  private rail = false;
  private railList: Place[] = [];
  /** The chip "Ferry" is on: the list is the Calamity Shuttle's two landings, with when the next sailing is in. */
  private ferry = false;
  private ferryList: Place[] = [];
  /** The chip "Gigs" is on: the list is the delivery orders on the board (game/gigs.ts), each from a real counter to a real door. */
  private gigs = false;
  private gigList: Gig[] = [];
  private gigSel: Gig | null = null;
  /** The chip "Events" is on: this week's town events with their countdowns (game/events.ts). */
  private events = false;
  private evList: EventRow[] = [];
  /** The chip "Photos" is on: today's photo challenges (game/shots.ts); photo mode is the O key. */
  private photos = false;
  private phList: ShotRow[] = [];
  /** The chip "Finds" is on: the lost ducks and bridge-bond receipts of Tepid Falls, with counts (game/finds.ts). */
  private finds = false;
  private fdList: FindRow[] = [];
  /** The chip "Townsfolk" is on: the twelve named people of the town and where each usually is right now (game/townsfolk.ts). */
  private folk = false;
  private tfList: FolkRow[] = [];
  /** The chip "Project" is on: the town's project, the Millpond Promenade, with its stages and the bar (game/project.ts). */
  private project = false;
  /** The chip "Notice" is on: today's three Town Notice challenges (game/notice.ts). */
  private notice = false;
  private shown: Place[] = [];
  private decided = false;

  constructor(host: HTMLElement, private readonly game: Game, private readonly todo: ThingsToDo, private readonly view: MapView) {
    const el = document.createElement('div');
    el.className = 'pl';
    el.innerHTML = `<button type="button" class="pl-tab" aria-expanded="true">Places</button>
<div class="pl-pane">
  <input class="pl-q" type="search" placeholder="Search by name or kind" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" aria-label="Search places">
  <div class="pl-chips" role="tablist"></div>
  <div class="pl-sel"></div>
  <ul class="pl-list"></ul>
  <div class="pl-foot"></div>
</div>`;
    host.appendChild(el);
    this.el = el;
    this.q = el.querySelector('.pl-q') as HTMLInputElement;
    this.chips = el.querySelector('.pl-chips') as HTMLElement;
    this.list = el.querySelector('.pl-list') as HTMLElement;
    this.foot = el.querySelector('.pl-foot') as HTMLElement;
    this.sel = el.querySelector('.pl-sel') as HTMLElement;
    // The once-a-second refresh of the Events tab must not rebuild a list that has not changed: a rebuild between mousedown and
    // mouseup eats the click and drops keyboard focus (audit UI-BUG-03). Setting identical markup is skipped.
    skipSameHtml(this.list); skipSameHtml(this.sel);
    this.chips.innerHTML = [`<button type="button" class="pl-chip on" data-cat="">All</button>`, `<button type="button" class="pl-chip pl-ntchip" data-cat="notice"><i style="background:#e4a11b"></i>Notice</button>`, `<button type="button" class="pl-chip pl-gigchip" data-cat="gigs"><i style="background:#2a9d8f"></i>Gigs</button>`, `<button type="button" class="pl-chip pl-evchip" data-cat="events"><i style="background:#b3262e"></i>Events</button>`, `<button type="button" class="pl-chip pl-phchip" data-cat="photos"><i style="background:#6a4c93"></i>Photos</button>`, ...(STREETS_NEW ? [`<button type="button" class="pl-chip pl-fdchip" data-cat="finds"><i style="background:#f0c419"></i>Finds</button>`] : []), ...(this.todo.townsfolk.on ? [`<button type="button" class="pl-chip pl-tfchip" data-cat="folk"><i style="background:#e07a3a"></i>Townsfolk</button>`] : []), ...(this.todo.project.on ? [`<button type="button" class="pl-chip pl-pjchip" data-cat="project"><i style="background:#2f5d4a"></i>Project</button>`] : []), `<button type="button" class="pl-chip pl-hubchip" data-cat="hubs"><i style="background:#e4572e"></i>Cab stops</button>`, ...(STATIONS.length ? [`<button type="button" class="pl-chip pl-railchip" data-cat="rail"><i style="background:#2a7a45"></i>Train stations</button>`] : []), ...(STREETS_NEW ? [`<button type="button" class="pl-chip pl-ferrychip" data-cat="ferry"><i style="background:#1d5566"></i>Ferry</button>`] : []), ...CATEGORIES.map((c) => `<button type="button" class="pl-chip" data-cat="${c}"><i style="background:${CAT_COLOR[c]}"></i>${esc(CATEGORY_NAME[c])}</button>`)].join('');

    this.chips.querySelectorAll('.pl-chip').forEach((c) => { c.setAttribute('role', 'tab'); c.setAttribute('aria-selected', String(c.classList.contains('on'))); });
    (el.querySelector('.pl-tab') as HTMLElement).addEventListener('click', () => this.fold(!el.classList.contains('fold')));
    this.foot.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('.pl-ant')) { this.todo.events.setWearing(!this.todo.events.wearingAntlers); this.refresh(); } });
    // The Events list counts down on the wall clock, paused or not.
    window.setInterval(() => { if (this.events && el.offsetParent) this.refresh(); }, 1000);
    // Typing here is not steering the map: keep the menu's and the game's key handlers out of it (Escape still reaches them).
    const keep = (e: KeyboardEvent): void => { if (e.code !== 'Escape') e.stopPropagation(); };
    this.q.addEventListener('keydown', (e) => { keep(e); if (e.code === 'Enter') { e.preventDefault(); this.pick(this.shown[0]); this.q.blur(); } });
    this.q.addEventListener('keyup', keep);
    this.q.addEventListener('input', () => this.refresh());
    this.chips.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('.pl-chip');
      if (!b) return;
      this.hub = b.dataset.cat === 'hubs';
      this.rail = b.dataset.cat === 'rail';
      this.ferry = b.dataset.cat === 'ferry';
      this.gigs = b.dataset.cat === 'gigs';
      this.events = b.dataset.cat === 'events';
      this.photos = b.dataset.cat === 'photos';
      this.finds = b.dataset.cat === 'finds';
      this.folk = b.dataset.cat === 'folk';
      this.project = b.dataset.cat === 'project';
      this.notice = b.dataset.cat === 'notice';
      this.gigSel = null;
      this.cat = this.hub || this.rail || this.ferry || this.gigs || this.events || this.photos || this.finds || this.folk || this.project || this.notice ? null : ((b.dataset.cat || null) as Category | null);
      this.chips.querySelectorAll('.pl-chip').forEach((c) => { c.classList.toggle('on', c === b); c.setAttribute('aria-selected', String(c === b)); });
      this.refresh();
    });
    this.list.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
      if (li && this.gigs) { this.pickGig(this.gigList[Number(li.dataset.i)]); return; }
      if (li && this.finds) { this.pickFind(this.fdList[Number(li.dataset.i)]); return; }
      if (li && this.folk) { this.pickFolk(this.tfList[Number(li.dataset.i)]); return; }
      if (li && this.project) { this.pickProject(); return; }
      if (li && this.photos) { this.pickShot(this.phList[Number(li.dataset.i)]); return; }
      if (li && this.events) { this.pickEvent(this.evList[Number(li.dataset.i)]); return; }
      if (li) this.pick(this.shown[Number(li.dataset.i)]);
    });
    this.sel.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.pl-gigacc') && this.gigSel) { const gg = this.gigSel; if (this.todo.gigs.accept(gg)) { this.gigSel = null; this.todo.go(null); this.refresh(); this.view.redraw(); } return; }
      if (t.closest('.pl-gigcancel')) { this.todo.gigs.stop('Order cancelled. The counter shrugs.'); this.refresh(); this.view.redraw(); return; }
      if (t.closest('.pl-cv')) { this.todo.convoy.press(); this.refresh(); this.view.redraw(); return; }
      if (t.closest('.pl-clear')) { this.todo.go(null); this.refresh(); this.view.redraw(); return; }
      const tr = t.closest<HTMLButtonElement>('.pl-train');
      if (tr && !tr.disabled) { const i = Number(tr.dataset.st); if (this.game.rail.travel(i) === '') this.refresh(); return; }
      const fy = t.closest<HTMLButtonElement>('.pl-ferry');
      if (fy && !fy.disabled) { const i = Number(fy.dataset.dk); if (this.game.ferry.travel(i) === '') this.refresh(); return; }
      const go = t.closest<HTMLButtonElement>('.pl-go');
      if (go && !go.disabled) { const d = this.routeDest(); if (d) this.todo.travel.go(d); }
    });
  }

  private fold(on: boolean): void {
    this.el.classList.toggle('fold', on);
    (this.el.querySelector('.pl-tab') as HTMLElement).setAttribute('aria-expanded', String(!on));
  }

  /** The places that are on the map: placed ones only. */
  all(): Place[] { return this.todo.places().filter((p) => p.placed); }

  /** Rebuild the list: for the query and category, nearest first. */
  refresh(): void {
    // A phone (or any window under 700 px wide) starts with the panel folded (the map is the page); known only once the menu is first opened.
    if (!this.decided) { this.decided = true; this.fold(this.game.input.touch || window.innerWidth < 700); }
    const p = this.game.player, all = this.todo.places();
    if (this.gigs) { this.refreshGigs(); return; }
    if (this.events) { this.refreshEvents(); return; }
    if (this.photos) { this.refreshPhotos(); return; }
    if (this.finds) { this.refreshFinds(); return; }
    if (this.folk) { this.refreshFolk(); return; }
    if (this.project) { this.refreshProject(); return; }
    if (this.notice) { this.refreshNotice(); return; }
    const placed = all.filter((x) => x.placed);
    const found = this.ferry ? this.ferryPlaces().filter((x) => findPlaces([x], this.q.value, null).length > 0) : this.rail ? this.railPlaces().filter((x) => findPlaces([x], this.q.value, null).length > 0) : this.hub ? this.hubPlaces().filter((x) => findPlaces([x], this.q.value, null).length > 0) : findPlaces(all, this.q.value, this.cat);
    if (!this.hub && !this.rail && !this.ferry) found.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    this.shown = found.slice(0, 80);
    this.list.innerHTML = this.shown.map((x, i) => {
      const d = Math.hypot(x.x - p.x, x.z - p.z);
      const fare = this.todo.travel.fareTo(x), on = this.todo.dest === x || ((this.hub || this.rail || this.ferry) && this.todo.dest?.name === x.name);
      if (this.ferry) return `<li><button type="button" class="pl-row${on ? ' on' : ''}" data-i="${i}"><i style="background:#1d5566"></i><span class="pl-nm">${esc(x.name)}</span><span class="pl-sub">Ferry landing · ${distText(d)} · ${esc(this.game.ferry.nextFerryText(-200 - x.id))}</span></button></li>`;
      if (this.rail) return `<li><button type="button" class="pl-row${on ? ' on' : ''}" data-i="${i}"><i style="background:#2a7a45"></i><span class="pl-nm">${esc(x.name)}</span><span class="pl-sub">Train station · ${distText(d)} · ${esc(this.game.rail.nextTrainText(-100 - x.id))}</span></button></li>`;
      return `<li><button type="button" class="pl-row${on ? ' on' : ''}" data-i="${i}"><i style="background:${CAT_COLOR[x.cat]}"></i><span class="pl-nm">${esc(x.name)}</span><span class="pl-sub">${esc(this.hub ? 'Cab stop' : CATEGORY_NAME[x.cat])} · ${distText(d)} · cab ${fare === 0 ? 'free' : '$' + fare}</span></button></li>`;
    }).join('') || `<li class="pl-none">Nothing by that name. Try a kind of place: pizza, bank, church, bakery.</li>`;
    this.foot.textContent = `${found.length > 80 ? 'Nearest 80 of ' : ''}${found.length} of ${placed.length} places in town` + (all.length > placed.length ? ` · ${all.length - placed.length} more not built yet` : '');
    this.showSel();
  }

  /** This week's town events: the next to open first, with the countdown; picking one sets the waypoint to it. */
  private refreshEvents(): void {
    const p = this.game.player, ev = this.todo.events;
    this.shown = [];
    this.evList = ev.rows();
    this.list.innerHTML = this.evList.map((x, i) => {
      const d = Math.hypot(x.x - p.x, x.z - p.z);
      return `<li><button type="button" class="pl-row${x.when.open ? ' on' : ''}" data-i="${i}"><i style="background:#b3262e"></i><span class="pl-nm">${esc(x.title)} · ${esc(x.day)}</span><span class="pl-sub">${esc(x.where)} · ${distText(d)} · ${esc(x.text)}</span></button></li>`;
    }).join('');
    const footHtml = `Evenings, 5 pm to 11 pm on the town clock · the same for everyone · a toast tells you when one opens nearby${ev.hasAntlers ? ` · <button type="button" class="pl-ant">Antlers: ${ev.wearingAntlers ? 'on' : 'off'}</button>` : ''}`;
    // The other tabs write the foot with textContent, so check it still holds this text before skipping the rewrite.
    if (this.foot.dataset.k !== footHtml || !this.foot.firstChild?.textContent?.startsWith('Evenings,')) { this.foot.innerHTML = footHtml; this.foot.dataset.k = footHtml; }
    this.sel.innerHTML = ''; this.sel.classList.remove('on');
  }

  /** The Town Notice: today's three challenges with progress, the purse and the streak. */
  private refreshNotice(): void {
    const nt = this.todo.notice, rows = nt.rows(), left = nt.left();
    this.shown = [];
    const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60);
    this.list.innerHTML = `<li class="pl-none">${esc(nt.dateText())}</li>` + rows.map((x) => `<li><span class="pl-row${x.done ? ' on' : ''}"><i style="background:#e4a11b"></i><span class="pl-nm">${x.done ? '[done] ' : ''}${esc(x.text)}</span><span class="pl-sub">${x.done ? 'Done' : esc(x.label)} · ${esc(x.level)}</span></span></li>`).join('')
      + `<li><span class="pl-row${nt.doneToday() ? ' on' : ''}"><i style="background:#2f5d4a"></i><span class="pl-nm">Notice streak: ${nt.streak()} day${nt.streak() === 1 ? '' : 's'}</span><span class="pl-sub">${nt.doneToday() ? 'Paid today. Next notice at midnight' : 'All three pays $' + nt.purse()} · $300, +$50 a day in a row, up to $600</span></span></li>`;
    this.foot.textContent = `A new notice at midnight Maine time, the same for everyone · ${left >= 86400 ? '' : h + ' h ' + m + ' min left · '}jobs, rides, photos, finds, fish and more count on their own; boards stand at Quorum Square and Mercy Park`;
    this.sel.innerHTML = ''; this.sel.classList.remove('on');
  }

  /** Today's photo challenges: what to shoot and what it pays; picking one points the waypoint at it when it can be found. */
  private refreshPhotos(): void {
    const p = this.game.player, sh = this.game.photo.shots;
    this.shown = [];
    this.phList = sh.rows();
    this.list.innerHTML = this.phList.map((x, i) => {
      const d = x.x === null || x.z === null ? null : Math.hypot(x.x - p.x, x.z - p.z);
      return `<li><button type="button" class="pl-row${x.done ? ' on' : ''}" data-i="${i}"><i style="background:#6a4c93"></i><span class="pl-nm">${x.done ? '[done] ' : ''}${esc(x.title)} · $${x.pay}${x.ribbon ? '' : ' + ribbon'}</span><span class="pl-sub">${esc(x.hint)}${d === null ? '' : ' · ' + distText(d)}</span></button></li>`;
    }).join('') || `<li class="pl-none">Nothing to shoot today.</li>`;
    this.foot.textContent = `Press O for photo mode, line a subject up, press Enter (or Snap) · ${this.phList.filter((x) => x.done).length} of ${this.phList.length} today · ${sh.ribbons()} photo ribbon${sh.ribbons() === 1 ? '' : 's'} · new subjects every day`;
    this.sel.innerHTML = ''; this.sel.classList.remove('on');
  }

  /** The finds: one row per set with how many are home and how far the nearest missing one is; picking one points the waypoint at it. */
  private refreshFinds(): void {
    const fd = this.todo.finds;
    this.shown = [];
    this.fdList = fd.rows();
    this.list.innerHTML = this.fdList.map((x, i) => `<li><button type="button" class="pl-row${x.prize ? ' on' : ''}" data-i="${i}"><i style="background:${x.id === 'duck' ? '#f0c419' : '#c9d6df'}"></i><span class="pl-nm">${esc(x.label)} · ${x.got} of ${x.total}${x.prize ? ' · ' + esc(x.prizeTitle) : ''}</span><span class="pl-sub">${x.dist === null ? 'All found. The town is oddly quiet.' : 'Nearest missing one: ' + distText(x.dist) + ' away (tap to set the waypoint)'}</span></button></li>`).join('');
    this.foot.textContent = `Hidden all over Tepid Falls: ducks by the river, the pond and the back yards; receipts in alleys, at shelters, on platforms and on the campus · walk or drive through one · a radar badge shows the nearest within 150 m`;
    this.sel.innerHTML = ''; this.sel.classList.remove('on');
  }

  /** The townsfolk: nearest first, each with where they usually are at this hour of the town clock; picking one points the waypoint at them. */
  private refreshFolk(): void {
    this.shown = [];
    this.tfList = this.todo.townsfolk.rows();
    this.list.innerHTML = this.tfList.map((x, i) => `<li><button type="button" class="pl-row${x.moving ? ' on' : ''}" data-i="${i}"><i style="background:#e07a3a"></i><span class="pl-nm">${esc(x.name)} · ${esc(x.role)}</span><span class="pl-sub">${esc(x.where)} · ${distText(x.dist)} (tap to set the waypoint)</span></button></li>`).join('');
    this.foot.textContent = `Everyone keeps a day on the town clock, the same for every player · walk up and press G to say hello; the line depends on the hour and where they are`;
    this.sel.innerHTML = ''; this.sel.classList.remove('on');
  }

  private pickFolk(x: FolkRow | undefined): void {
    if (!x) return;
    this.todo.waypoint = { x: x.x, z: x.z };
    this.todo.dest = null;
    this.view.focus(x.x, x.z, 1.3);
    this.refresh();
    this.view.redraw();
  }

  /** The town project: one row per stage (done, in hand, to come) and the bar's numbers; picking one points the waypoint at the yard. */
  private refreshProject(): void {
    const pj = this.todo.project, p = this.game.player;
    this.shown = [];
    const d = Math.hypot(BOARD.x - p.x, BOARD.z - p.z);
    this.list.innerHTML = pj.rows().map((r, i) => `<li><button type="button" class="pl-row${r.current ? ' on' : ''}" data-i="${i}"><i style="background:${r.done ? '#2f5d4a' : r.current ? '#e4572e' : '#c9d6df'}"></i><span class="pl-nm">${r.done ? '[done] ' : ''}${i + 1}. ${esc(r.name)}</span><span class="pl-sub">${r.done ? 'Open' : r.current ? `${r.have} of ${r.cost} points · ${distText(d)}` : `${r.cost ? 'Costs ' + r.cost + ' points · ' : ''}Not yet`}</span></button></li>`).join('');
    this.foot.textContent = `${PROJECT_NAME}: ${pj.status()} Walk up to the board by the gate on Water St and press G to give cash; jobs, finds, deliveries and events count on their own.`;
    this.sel.innerHTML = ''; this.sel.classList.remove('on');
  }

  private pickProject(): void {
    this.todo.waypoint = { x: BOARD.x - 4, z: BOARD.z };
    this.todo.dest = null;
    this.view.focus(BOARD.x, BOARD.z, 1.3);
    this.refresh();
    this.view.redraw();
  }

  private pickFind(x: FindRow | undefined): void {
    if (!x || x.x === null || x.z === null) return;
    this.todo.waypoint = { x: x.x, z: x.z };
    this.todo.dest = null;
    this.view.focus(x.x, x.z, 1.3);
    this.refresh();
    this.view.redraw();
  }

  private pickShot(x: ShotRow | undefined): void {
    if (!x || x.x === null || x.z === null) return;
    this.todo.waypoint = { x: x.x, z: x.z };
    this.todo.dest = null;
    this.view.focus(x.x, x.z, 1.3);
    this.refresh();
    this.view.redraw();
  }

  private pickEvent(x: EventRow | undefined): void {
    if (!x) return;
    this.todo.waypoint = { x: x.x, z: x.z };
    this.todo.dest = null;
    this.view.focus(x.x, x.z, 1.3);
    this.refresh();
    this.view.redraw();
  }

  /** The Gigs list: orders near her, nearest pickup first, with the pay; picking one sets the route to its pickup door. */
  private refreshGigs(): void {
    const p = this.game.player, gg = this.todo.gigs;
    this.shown = [];
    if (gg.busy) {
      const i = gg.info();
      this.gigList = [];
      this.list.innerHTML = `<li class="pl-none">${i ? `On an order: ${esc(gg.cargoDef(i.cargo).label)} from ${esc(i.from)} to ${esc(i.to)}.` : 'On shift.'}</li>`;
      this.foot.textContent = 'The route to it is on the map and the radar.';
      this.showSel();
      return;
    }
    this.gigList = gg.board();
    this.list.innerHTML = this.gigList.map((x, i) => {
      const d = Math.hypot(x.from.x - p.x, x.from.z - p.z), c = gg.cargoDef(x.cargo), on = this.gigSel === x;
      return `<li><button type="button" class="pl-row${on ? ' on' : ''}" data-i="${i}"><i style="background:${c.color}"></i><span class="pl-nm">${esc(c.label)}: ${esc(x.from.name)} to ${esc(x.to.name)}</span><span class="pl-sub">${esc(gg.payText(x))} · pickup ${distText(d)} · ${distText(x.len)} run</span></button></li>`;
    }).join('') || `<li class="pl-none">No orders on the board near here. Try the other side of the river, or wait a minute for the phone.</li>`;
    this.foot.textContent = `${this.gigList.length} order${this.gigList.length === 1 ? '' : 's'} near you · or stop at a pizza place, florist, hardware store or pharmacy door and press G`;
    this.showSel();
  }

  private pickGig(x: Gig | undefined): void {
    if (!x) return;
    this.gigSel = x;
    this.todo.go(x.from);
    this.view.focus(x.from.x, x.from.z, 1.3);
    this.refresh();
    this.view.redraw();
  }

  private showSel(): void {
    if (this.events || this.photos || this.finds || this.folk || this.project || this.notice) { this.sel.innerHTML = ''; this.sel.classList.remove('on'); return; }
    if (this.gigs) {
      const gg = this.todo.gigs, x = this.gigSel, act = gg.busy ? gg.info() : null;
      if (act) { this.sel.classList.add('on'); this.sel.innerHTML = `<b>On an order</b><span>${esc(act.phase === 0 ? 'Pickup: ' + act.from : 'Drop: ' + act.to)}</span><div class="pl-btns"><button type="button" class="pl-go pl-gigcancel">Cancel the order</button></div>`; return; }
      if (!x) { this.sel.innerHTML = ''; this.sel.classList.remove('on'); return; }
      const c = gg.cargoDef(x.cargo), nv = this.todo.navigator, p = this.game.player;
      const how = nv.ok ? `${distText(nv.total)} by road to the pickup` : `${distText(Math.hypot(x.from.x - p.x, x.from.z - p.z))} to the pickup`;
      this.sel.classList.add('on');
      this.sel.innerHTML = `<b>${esc(c.label)}: ${esc(x.item)}</b><span>${esc(x.from.name)} to ${esc(x.to.name)}${x.to.house ? ' (a house)' : ''}</span><span>${esc(gg.payText(x))} · ${esc(how)} · ${esc(gg.needText(x))}</span><div class="pl-btns"><button type="button" class="pl-go pl-gigacc">Accept this order</button><button type="button" class="pl-go pl-clear" style="background:var(--ink)">Clear</button></div>`;
      return;
    }
    const d = this.routeDest(), nv = this.todo.navigator;
    if (!d || this.todo.waypoint === null) {
      const cv = this.convoyHtml();
      this.sel.innerHTML = cv; this.sel.classList.toggle('on', cv !== '');
      return;
    }
    const turns = nv.turns.filter((t) => t.dir !== 'straight').length;
    const p = this.game.player, how = d.custom ? `${distText(Math.hypot(d.x - p.x, d.z - p.z))} away` : nv.ok ? `${distText(nv.total)} by road, ${turns} turn${turns === 1 ? '' : 's'}` : 'No road there yet';
    const cab = this.todo.travel.label(d);
    // A station: when its next train is in, and the train from the platform she stands on.
    const si = STATIONS.findIndex((s) => s.name === d.name);
    const rail = si >= 0 ? this.game.rail.status(si) : null;
    const extra = si >= 0 ? `<span>${esc(this.game.rail.etaText(si))}</span>` : '';
    const fi = DOCKS.findIndex((s) => s.name === d.name);
    const fer = fi >= 0 ? this.game.ferry.status(fi) : null;
    const ferExtra = fi >= 0 ? `<span>${esc(this.game.ferry.etaText(fi))}</span>` : '';
    const ferry = fer ? `<button type="button" class="pl-go pl-ferry" data-dk="${fi}" ${fer.ok ? '' : 'disabled'} title="The Calamity Shuttle">${esc(fer.text)}</button>` : '';
    const train = rail ? `<button type="button" class="pl-go pl-train" data-st="${si}" ${rail.ok ? '' : 'disabled'} title="The Budget Line">${esc(rail.text)}</button>` : '';
    this.sel.classList.add('on');
    this.sel.innerHTML = `<b>${esc(d.name)}</b><span>${esc(how)}</span>${extra}${ferExtra}<div class="pl-btns">${train}${ferry}<button type="button" class="pl-go" ${cab.ok ? '' : 'disabled'} title="Calamity Courtesy Cab">${esc(cab.text)}</button><button type="button" class="pl-clear">Clear route</button></div>${this.convoyHtml()}`;
  }

  /** The convoy line and its button (game/convoy.ts): join an open one, lead one to the waypoint, leave the one in hand. */
  private convoyHtml(): string {
    const cv = this.todo.convoy, label = cv.label(), line = cv.status();
    if (!label && !line) return '';
    return `<b>Convoy</b>${line ? `<span>${esc(line)}</span>` : ''}${label ? `<div class="pl-btns"><button type="button" class="pl-go pl-cv">${esc(label)}</button></div>` : ''}`;
  }

  /** Where the route card's Travel button would go: the place picked from the list or the map, or a waypoint set by hand. */
  routeDest(): (Dest & { custom?: boolean }) | null {
    const w = this.todo.waypoint;
    if (!w) return null;
    const d = this.todo.dest;
    if (d && Math.hypot(w.x - d.x, w.z - d.z) < 1) return asDest(d);
    return { name: `Waypoint on ${this.game.plan.streetAt(w.x, w.z)}`, x: w.x, z: w.z, nx: 0, nz: 0, custom: true };
  }

  /** The hub stops as places, so that picking one sets a route like any other. */
  private hubPlaces(): Place[] {
    if (!this.hubList.length) this.hubList = hubs(this.game).map((h, i) => ({ id: -1 - i, name: h.name, cat: 'civic' as Category, x: h.x, z: h.z, nx: h.nx, nz: h.nz, wx: h.x, wz: h.z, rx: h.x, rz: h.z, placed: true, open: false, game: true, sign: false, at: 'cab stop' }));
    return this.hubList;
  }

  /** The Budget Line's stations as places (ids -100 and below), so that picking one sets a route like any other. */
  /** The ferry landings as places (ids -200 and below). */
  private ferryPlaces(): Place[] {
    if (!this.ferryList.length) this.ferryList = DOCKS.map((h, i) => ({ id: -200 - i, name: h.name, cat: 'civic' as Category, x: h.ex, z: h.ez, nx: 0, nz: 0, wx: h.ex, wz: h.ez, rx: h.ex, rz: h.ez, placed: true, open: false, game: true, sign: false, at: 'ferry landing' }));
    return this.ferryList;
  }

  private railPlaces(): Place[] {
    if (!this.railList.length) this.railList = STATIONS.map((h, i) => { const q = stationPoint(h, 0, PLATFORM_IN + PLATFORM_W / 2, { x: 0, z: 0 }); return { id: -100 - i, name: h.name, cat: 'civic' as Category, x: q.x, z: q.z, nx: 0, nz: 0, wx: q.x, wz: q.z, rx: q.x, rz: q.z, placed: true, open: false, game: true, sign: false, at: 'train station' }; });
    return this.railList;
  }

  /** Choose a place: centre the map on its door, set the waypoint, say how far. */
  pick(p: Place | undefined): void {
    if (!p) return;
    this.todo.go(p);
    this.view.focus(p.x, p.z, 1.3);
    this.refresh();
    this.view.redraw();
  }
}
