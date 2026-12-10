// A race in a room (net/race.js), as app.play runs it: the game's own controller plays the deal on this page, and this keeps the room's
// log, the board and the way into each race. Everyone plays the same deal from its number, each pressing Start when ready; the clock is
// the server's, from your Start to your finish, and doesn't stop for a pause. A reload carries on where you were (the moves so far are
// kept in this tab); giving up (New deal) counts as a result. While you race, the status line carries the others' progress (presence:
// cards home and moves); at your end, and between races, the race card shows the board, Start, the next race and the ranking.

import { h, toast, announce } from '../ui/dom.js';
import { createRace, raceApply, board, clock } from './race.js';
import { cryptoRng } from '../rules/deck.js';
import { Stopped } from '../game/controller.js';

const KEPT = 'card-race';

export class RacePage {
  constructor(app, room, mod, { settings = {} } = {}) {
    this.mode = 'room';
    this.app = app;
    this.table = app.table;
    this.room = room;
    this.mod = mod;
    this.game = mod.RACE;
    this.wanted = { mode: String(settings.rules?.[app.def.raceKey ?? 'draw'] ?? settings.mode ?? this.game.modes[0].id), rank: settings.rank ?? 'time', hints: !!settings.hints };
    this.offs = [];
    this.stopped = false;
    this.ready = false;
    this.racing = null;
    this.card = null;
    this._fast = false;
    this.test = { results: [], boards: [] };
  }

  get pid() { return this.room.self.pid; }
  get fast() { return this._fast; }
  set fast(on) { this._fast = on; if (this.ctl) this.ctl.fast = on; }

  async run() {
    await this.open();
    if (this.stopped) return;
    await new Promise((r) => { this.done = r; });
  }

  async open() {
    const room = this.room;
    const table = await room.offer('table', this.wanted);
    this.net = createRace(table ?? this.wanted, this.game);
    this.ctl = await this.mod.controller(this.app, this);
    this.ctl.fast = this._fast;
    const changed = () => this.changed();
    this.offs.push(
      room.on('member-state', changed), room.on('member-join', changed), room.on('member-leave', changed), room.on('status', changed),
      room.on('close', (reason) => this.closed(reason)),
      room.presence.on(() => this.changedSoon())
    );
    await room.log.open({
      load: (state) => { if (state?.v === 1 && state.kind === 'race') this.net = state; },
      apply: (op, entry) => this.onOp(op, entry),
      save: () => this.net
    });
    if (this.stopped) return;
    this.ready = true;
    if (this.net.names[this.pid] !== room.self.name) room.log.submit({ t: 'name', name: room.self.name });
    // A new room starts with race 1, on a winnable deal: the host sets it
    if (!this.net.races.length && room.isHost) this.nextRace(this.net.settings.mode);
    this.timer = setInterval(() => this.tick(), 500);
    this.tick();
  }

  onOp(op, entry) {
    const r = raceApply(this.net, op, entry, this.game);
    this.net = r.net;
    if (r.error) return;
    if (op.t === 'result') {
      const res = this.net.races[op.no - 1].results[entry.pid];
      if (res.dropped && !entry.replayed) toast(`${this.net.names[entry.pid] ?? 'A player'}’s result is off the board: ${res.dropped}.`, 5);
      if (entry.pid === this.pid) this.test.results.push({ no: op.no, ...res, trail: undefined });
    }
    if (this.ready) this.changed();
  }

  // --- the races ---

  /** The latest race */
  get latest() { return this.net?.races.at(-1) ?? null; }

  /** The race this page is in: begun and not finished (the newest such) */
  mine() {
    for (let i = this.net.races.length - 1; i >= 0; i--) {
      const r = this.net.races[i];
      if (r.begins[this.pid] !== undefined && !r.results[this.pid]) return r;
    }
    return null;
  }

  /** Starts the next race: any player may (the log's order decides between two at once) */
  nextRace(mode) {
    const recent = this.net.races.filter((r) => r.mode === mode).map((r) => r.seed);
    const seed = this.game.pickSeed(mode, cryptoRng(), recent);
    this.room.log.submit({ t: 'race', no: this.net.races.length + 1, mode, seed });
  }

  start() {
    const r = this.latest;
    if (!r || r.begins[this.pid] !== undefined) return;
    this.room.log.submit({ t: 'begin', no: r.no });
  }

  keptKey(no) { return `${KEPT}:${this.room.name}:${no}`; }

  /** Plays race `r` on this page until a win or giving up, then sends the result */
  async race(r) {
    const no = r.no;
    let trail = null;
    try { trail = JSON.parse(sessionStorage.getItem(this.keptKey(no)) ?? 'null')?.trail ?? null; } catch { trail = null; }
    this.racing = { no };
    this.hideCard();
    this.changed();
    let out, sent = false;
    const send = (o) => {
      if (sent || o.aborted || this.stopped) return;
      sent = true;
      this.room.log.submit({ t: 'result', no, won: o.won, score: o.score, moves: this.game.encode(o.trail) });
      try { sessionStorage.removeItem(this.keptKey(no)); } catch { /* gone */ }
      this.room.presence.set({ no, done: true });
    };
    try {
      out = await this.ctl.race({
        no, seed: r.seed, mode: r.mode, options: this.game.optionsOf(r.mode), label: this.game.label(r),
        beginAt: r.begins[this.pid], now: () => this.room.now(), hints: this.net.settings.hints,
        trail: trail ? this.game.decode(trail) : null,
        onEnd: send,
        onMove: (list, state) => {
          const moves = this.game.encode(list);
          try { sessionStorage.setItem(this.keptKey(no), JSON.stringify({ trail: moves })); } catch { /* full */ }
          this.room.presence.set({ no, home: this.game.home(state), moves: list.length });
        }
      });
    } catch (error) {
      this.racing = null;
      if (error instanceof Stopped || this.stopped) return;
      throw error;
    }
    this.racing = null;
    if (this.stopped || out.aborted) return;
    send(out);
    announce(out.won ? 'You finished the race.' : 'You gave up this race.');
    this.changed();
  }

  // --- what shows ---

  changedSoon() {
    if (this.soon) return;
    this.soon = setTimeout(() => { this.soon = null; this.changed(); }, 250);
  }

  tick() {
    if (this.stopped || !this.ready) return;
    const r = this.mine();
    if (r && !this.racing) this.race(r).catch((e) => { console.error(e); toast(`The race stopped: ${e.message}`); });
    this.changed();
  }

  live(pid) {
    const m = this.room.members.find((x) => x.pid === pid);
    const p = m ? this.room.presence.get(m) : null;
    return p && typeof p === 'object' ? p : null;
  }

  boardFor(race) {
    const here = this.room.members.filter((m) => m.state === 'here' && m.pid).map((m) => m.pid);
    return board(this.net, race, { live: (pid) => (pid === this.pid ? null : this.live(pid)), now: this.room.now(), here: race === this.latest ? here : [] });
  }

  changed() {
    if (this.stopped || !this.ready) return;
    // A result for this page came from elsewhere (another tab, a forged op): the race is over here too
    if (this.racing && this.net.races[this.racing.no - 1]?.results[this.pid] && !this.racing.aborting) {
      this.racing.aborting = true;
      this.ctl.command?.('abort');
    }
    if (this.racing) {
      this.hideCard();
      this.app.actions.setStatus(this.strip(this.net.races[this.racing.no - 1]));
    } else {
      this.app.actions.setStatus(this.room.status === 'open' ? null : 'Reconnecting to the server…');
      this.showCard();
    }
  }

  /** The others in your race, in one line: "Bo 20/52 · Cy won 3:10 · Di gave up" */
  strip(race) {
    const rows = this.boardFor(race).filter((x) => x.pid !== this.pid);
    if (!rows.length) return `${this.game.label(race)} · nobody else yet`;
    return rows.map((x) => `${x.name} ${x.status === 'won' ? `won ${clock(x.seconds)}` : x.status === 'out' ? 'gave up' : x.status === 'racing' ? `${x.home}/${this.game.total}` : x.status === 'dropped' ? 'dropped' : 'not started'}`).join(' · ');
  }

  /** What a board row says of a racer */
  statusText(x) {
    return x.status === 'won' ? 'won' : x.status === 'out' ? 'gave up' : x.status === 'racing' ? `racing · ${x.home} of ${this.game.total} home` : x.status === 'dropped' ? `off the board: ${x.why}` : 'not started';
  }

  /** A race's board: place and name, how they did, time, score, moves */
  boardBox(race) {
    const rows = this.boardFor(race);
    let place = 0;
    return h('div', { class: 'race-board', 'data-board': race.no },
      h('div', { class: 'rb head' }, h('span', {}, ''), h('span', {}, 'Time'), h('span', {}, 'Score'), h('span', {}, 'Moves')),
      ...rows.map((x) => {
        const placed = x.status === 'won' || x.status === 'out';
        if (placed) place++;
        return h('div', { class: `rb ${x.status}${x.pid === this.pid ? ' me' : ''}`, 'data-racer': x.name },
          h('span', { class: 'who' }, h('b', {}, `${placed ? `${place}. ` : ''}${x.name}${x.pid === this.pid ? ' (you)' : ''}`), h('small', {}, this.statusText(x))),
          h('span', {}, x.seconds === null ? '–' : clock(x.seconds)),
          h('span', {}, x.score === null ? '–' : String(x.score)),
          h('span', {}, String(x.moves)));
      }));
  }

  /** The race card: the latest race's board, Start, the next race, the ranking; and your last race's board when a newer one has started */
  showCard() {
    const net = this.net, r = this.latest;
    if (!this.card) {
      this.card = h('div', { class: 'result-card race-card', role: 'dialog', 'aria-label': 'Race', 'data-race-card': '' });
      this.app.ui.append(this.card);
    }
    const sig = JSON.stringify([net.seq, this.room.status, r && this.boardFor(r).map((x) => [x.status, x.home]), Math.floor(this.room.now() / 1000)]);
    if (sig === this.cardSig) return;
    this.cardSig = sig;
    const last = [...net.races].reverse().find((x) => x.results[this.pid]);
    const begun = r && r.begins[this.pid] !== undefined;
    const modes = this.game.modes;
    this.card.replaceChildren(...[
      h('h3', {}, r ? this.game.label(r) : 'Waiting for the first race'),
      h('p', { class: 'sub' }, r ? `${net.settings.rank === 'score' ? 'Ranked by score' : 'Wins ranked by time, then the rest by score'} · ${net.settings.hints ? 'hints allowed' : 'no hints'}` : 'The host starts it as soon as they’re here.'),
      r ? this.boardBox(r) : null,
      last && last !== r ? h('h4', {}, `Your last: ${this.game.label(last)}`) : null,
      last && last !== r ? this.boardBox(last) : null,
      h('div', { class: 'row end race-next' },
        h('span', { class: 'sub' }, 'Next race:'),
        ...modes.map((m) => h('button', { class: 'chip-btn', 'data-race': `next-${m.id}`, onclick: () => this.nextRace(m.id) }, m.label)),
        h('button', { class: 'chip-btn', 'data-race': 'rank', onclick: () => this.room.log.submit({ t: 'rank', by: net.settings.rank === 'score' ? 'time' : 'score' }) },
          net.settings.rank === 'score' ? 'Rank by time' : 'Rank by score')),
      r && !begun ? h('div', { class: 'row end' }, h('button', { class: 'btn', 'data-race': 'start', onclick: () => this.start() }, 'Start')) : null
    ].filter(Boolean));
  }

  hideCard() {
    this.card?.remove();
    this.card = null;
    this.cardSig = null;
  }

  // --- the shell ---

  pauseItems() {
    const items = [];
    if (!this.ready) return items;
    if (this.racing) items.push(['Give up this race', () => this.ctl.command?.('new'), 'It goes on the board as given up.', 'give-up']);
    items.push([this.net.settings.hints ? 'Turn hints off for the room' : 'Allow hints in the room', () => this.room.log.submit({ t: 'hints', on: !this.net.settings.hints }), 'From the next race.', 'hints']);
    return items;
  }

  pauseSub() { return this.racing ? 'Your race clock doesn’t stop while you’re here.' : 'The room carries on.'; }

  closed(reason) {
    if (this.stopped) return;
    toast(reason === 'kicked' ? 'You were removed from the room.' : reason === 'ended' ? 'The room was closed.' : reason === 'replaced' ? 'The room is open in another tab.' : 'You left the room.');
    this.app.leaveTable();
  }

  pause() { this.ctl?.pause?.(); }
  resume() { this.ctl?.resume?.(); }

  leave() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.soon);
    for (const off of this.offs) off?.();
    this.hideCard();
    this.app.actions.setStatus(null);
    this.app.actions.hide();
    this.ctl?.leave();
    try { this.room.leave(); } catch { /* already gone */ }
    this.done?.();
  }

  onTablePress(x, y, e) { return this.racing ? this.ctl?.onTablePress?.(x, y, e) ?? null : null; }
  onTableTap(x, y) { return this.ctl?.onTableTap?.(x, y) ?? false; }
  advice() { return this.racing && this.net?.settings.hints ? this.ctl?.advice?.() ?? null : null; }
  avoidRects() { return this.ctl?.avoidRects?.() ?? []; }
  zoomPoints() { return this.ctl?.zoomPoints?.() ?? null; }
  tablePoint(c) { return this.ctl?.tablePoint?.(c) ?? null; }

  sheet() {
    const races = (this.net?.races ?? []).slice().reverse();
    return {
      title: 'Races', sub: 'This room’s races, newest first',
      body: h('div', { class: 'race-card' }, ...races.map((r) => h('div', {}, h('h4', {}, this.game.label(r)), this.boardBox(r))))
    };
  }

  /** For the play scripts: the races and boards as this page has them, and the game's own view */
  visible() {
    const net = this.net, r = this.latest;
    return {
      mode: 'room', kind: 'race', seq: net?.seq ?? 0, connection: this.room.status, racing: this.racing?.no ?? null, settings: net ? { ...net.settings } : null,
      latest: r ? { no: r.no, mode: r.mode, seed: r.seed, begun: r.begins[this.pid] !== undefined, finished: !!r.results[this.pid] } : null,
      races: net ? net.races.length : 0,
      boards: net ? net.races.map((race) => this.boardFor(race).filter((x) => x.status !== 'ready' && x.status !== 'racing').map((x) => `${x.name}:${x.status}:${x.score}:${x.moves}:${x.why ?? ''}:${Math.round(x.seconds)}`)) : [],
      card: !!this.card, strip: this.racing ? this.strip(this.net.races[this.racing.no - 1]) : null,
      game: this.racing ? this.ctl?.visible?.() ?? null : null
    };
  }

  takeTest() {
    const out = this.test;
    this.test = { results: [], boards: [] };
    return out;
  }
}
