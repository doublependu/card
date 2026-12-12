// npm run mp -- [handsA] [handsB], in a game's folder: two rooms on a local p3p2 server (Docker, p3p2/p3p2:0.2.0), each person in a
// browser profile of their own, playing through the interface with the game's own play strategy (tools/strategies.mjs). Ported from
// poker's tools/play/mp.mjs.
//   Room A, with no table screen: Ada opens it and deals while she plays; Bo and Cy (on a phone) join, with a robot in the fourth seat.
//   Cy's page goes to the background for two hands and must catch up within 3 s of coming back. Bo presses Deal from my page and deals
//   a hand; then Bo's page closes in the middle of the next one it deals, which is cancelled after 30 s and dealt again from another
//   page, and Bo comes back. Later Cy's page reloads mid-hand.
//   Room B: a table screen, three players and a robot. A player's connection drops for 6 s, and the table screen (which deals) freezes
//   long enough for its hand to be cancelled and dealt again.
// Checked in both, on every page:
//   - after every ruling it draws, the table matches its masked state (your hand, each seat's cards, nothing face up it can't see);
//   - your own hand at each ruling is the seat's real hand at that ruling (as the dealing page held it);
//   - a page is only ever sent updates for its own seat (or the public one);
//   - privacy: every frame each page receives is recorded, and the salt of a card that was never shown reaches no page;
//   - the status line is never empty; the next hand starts within 2 s of the last Next hand;
//   - every page ends at the same op, with the same score.
// Screenshots of every page at hand 2 and at a hand's end. Writes recordings/<game>/mp-<date>/report.json.
//
// A race game (its room.js says kind = 'race': Solitaire) gets one race room instead, `npm run mp -- [races]`: Ada (following Pip's
// hints), Bo and Cy (on a phone) start the same deal at different times; Bo's page reloads mid-race and must carry on from his moves;
// Cy gives up; Di sends a forged result (a win its moves don't reach), which every page must drop. Checked: every page shows the same
// board; each time is the server's, from the racer's Start to the result; the status line carries the others while racing.
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as lib from './lib.mjs';

const { serveDist, launchBrowser, stamp, writeJson, screenshot, GAME, RECORDINGS, gameStrategies, scriptRng } = lib;
const RACE = existsSync(join(GAME.dir, 'src', 'room.js')) && /export const kind = 'race'/.test(readFileSync(join(GAME.dir, 'src', 'room.js'), 'utf8'));
const IMAGE = 'p3p2/p3p2:0.2.0';
const PASSWORD = 'pw-local-test';
const dir = `${RECORDINGS}/mp-${stamp()}`;
const name = `card-mp-${process.pid}`;
const port = 18000 + (process.pid % 1000);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// How long after the last Next hand the next hand may take to start, and how long a page that comes back may take to catch up
const NEXT_MS = 2000;
const CATCH_UP_MS = 3000;
const POLL_SLACK = 600;
// A game's tools/strategies.mjs may set MP: { rules (the room's rule settings for this run), minutesPerHand (Go Fish's hand is a whole
// game, longer than one deal of the others), hands: { A, B } (the rooms' hands when none are given: enough for every scripted event) }
const { STRATEGIES, MP = {} } = await gameStrategies();
const HAND_MS = (MP.minutesPerHand ?? 1) * 60000;
const RACES = RACE ? Number(process.argv[2] ?? 1) : 0;
const HANDS_A = Number(process.argv[2] ?? process.env.HANDS_A ?? MP.hands?.A ?? 20);
const HANDS_B = Number(process.argv[3] ?? process.env.HANDS_B ?? MP.hands?.B ?? 12);
const rng = scriptRng(7);

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

const site = await serveDist(0);
const gameUrl = site.url;
docker('run', '-d', '--rm', '--name', name, '-p', `127.0.0.1:${port}:8080`, '-e', `P3P2_PUBLIC_URL=http://127.0.0.1:${port}`, '-e', 'P3P2_DATA_DIR=:memory:',
  '-e', `P3P2_OWNER_PASSWORD=${PASSWORD}`, '-e', 'P3P2_LOG_LEVEL=warn', IMAGE);
const server = `http://127.0.0.1:${port}`;
const browser = await launchBrowser();
const report = { game: GAME.id, hands: { A: HANDS_A, B: HANDS_B }, problems: [], events: [], rooms: {} };
const problem = (text) => { if (report.problems.includes(text)) return; report.problems.push(text); log('PROBLEM', text); };

/** A page's document.hidden, faked: the page sees itself in the background (as p3p2 does), and its frames stop until it's back */
const HIDE_SCRIPT = () => {
  const raf = window.requestAnimationFrame.bind(window);
  const queue = [];
  window.__hidden = false;
  window.requestAnimationFrame = (f) => (window.__hidden ? (queue.push(f), 0) : raf(f));
  window.__hide = (on) => {
    window.__hidden = on;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => on });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (on ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
    if (!on) for (const f of queue.splice(0)) raf(f);
  };
};

async function makeRoom(owner, roomName) {
  await owner.goto(`${server}/`);
  await owner.getByLabel('Game URL').fill(gameUrl);
  await owner.getByLabel('Room name').fill(roomName);
  await owner.getByRole('button', { name: 'Create room' }).click();
  let invite = owner.getByLabel('Invite link', { exact: true });
  await invite.or(owner.getByRole('button', { name: 'Create invite' })).first().waitFor({ timeout: 10000 });
  if (!(await invite.count())) await owner.getByRole('button', { name: 'Create invite' }).click();
  await owner.getByLabel('Invite link', { exact: true }).waitFor({ timeout: 10000 });
  invite = await owner.getByLabel('Invite link', { exact: true }).inputValue();
  log(roomName, invite);
  return invite;
}

/** One person's browser profile, its frames recorded from the start */
async function profile(who, { phone = false, room = { seconds: 20, robots: true, hints: false, rules: { target: 1000, ...(MP.rules ?? {}) } } } = {}) {
  const context = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1100, height: 700 } });
  await context.addInitScript(({ id, room }) => {
    localStorage.setItem(`${id}-settings`, JSON.stringify({ sound: false, shuffle: 'quick', speed: 'fast', hints: false, room }));
  }, { id: GAME.id, room });
  await context.addInitScript(HIDE_SCRIPT);
  return { who, context, page: null, frames: [], errors: [], here: true, seat: null, rec: { received: [], mine: [], dealt: [], secret: [], hiddenAt: [], bad: [] } };
}

async function openPage(p, invite) {
  const page = await p.context.newPage();
  p.page = page;
  page.on('websocket', (ws) => {
    ws.on('framereceived', (f) => { p.frames.push(typeof f.payload === 'string' ? f.payload : Buffer.from(f.payload).toString('latin1')); });
  });
  page.on('pageerror', (e) => p.errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/WebSocket|net::ERR|Failed to load resource/.test(m.text())) p.errors.push(m.text()); });
  const url = new URL(invite);
  url.searchParams.set('test', '1');
  url.searchParams.set('quality', 'low');
  await page.goto(url.toString());
  // The Join form, or (a page this tab's session brings back) the room itself; a slow machine may take a while to show either
  const inRoom = () => page.waitForFunction(() => window.__game?.state().game?.mode === 'room', null, { timeout: 60000 });
  const form = page.getByLabel('Your name').waitFor({ timeout: 60000 }).then(() => 'form', () => null);
  const room = inRoom().then(() => 'room', () => null);
  const first = (await Promise.race([form, room])) ?? (await form) ?? (await room);
  if (!first) {
    await screenshot({ page }, `${dir}/join-${p.who}-${Date.now()}.png`).catch(() => {});
    throw new Error(`${p.who}’s page showed neither the Join form nor the room`);
  }
  if (first === 'form') {
    await page.getByLabel('Your name').fill(p.who);
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await inRoom();
    log(p.who, 'in the room');
  } else log(p.who, 'back in the room without the Join form');
}

const st = (p) => (p.page && !p.page.isClosed() ? p.page.evaluate(() => window.__game.state()).catch(() => null) : null);
const clickText = (p, text) => p.page.getByRole('button', { name: text }).first().click({ timeout: 3000 }).then(() => true).catch(() => false);

/** What a page recorded since the last look */
async function collect(p) {
  if (!p.page || p.page.isClosed()) return;
  const x = await p.page.evaluate(() => window.__game.net()).catch(() => null);
  if (!x) return;
  for (const k of ['received', 'mine', 'dealt', 'secret', 'hiddenAt', 'bad']) p.rec[k].push(...(x[k] ?? []));
}

/** The play scripts' lib, for a page in a room: the game's own view is one level down (the room page's visible() holds it) */
const unwrap = (x) => (x?.game?.mode === 'room' ? { ...x, game: x.game.game } : x);
const inRoom = { ...lib, state: async (g) => unwrap(await lib.state(g)), until: async (g, fn, o) => unwrap(await lib.until(g, (x) => fn(unwrap(x)), o)) };

/** Your turn, as the game's play script takes it, through the interface (its lib reads the game's own view, as offline) */
async function takeTurn(p, s) {
  const g = s.game?.game;
  if (!s.game.asking || !g?.myTurn || !g.legal?.length) return;
  const view = { ...s, game: g };
  await STRATEGIES.solid({ page: p.page }, view, rng, inRoom).catch(() => {});
}

/**
 * Plays a room to `hands`, checking as it goes. `script(pass)` runs once per pass for the room's own events (disruptions); it gets the
 * pass's states and the hand number.
 */
async function play(label, all, players, hands, script) {
  const r = { label, hands: 0, nextHand: [], catchUps: [], dealers: {}, statusChecks: 0 };
  report.rooms[label] = r;
  let lastNo = 0;
  const ends = {};
  const started = Date.now();
  // Hands count on across matches: a match that ends (Guandan's side past A) is followed by New match, whose hands count from 1 again
  const finals = {};
  const cumOf = (g, no) => {
    let b = 0;
    for (let m = 1; m < (g.matches ?? 1); m++) b += finals[m] ?? 0;
    return b + no;
  };
  // A hand whose rulings stop for STALL_MS: what each page shows, once (for the report: why a hand is slow)
  const STALL_MS = 20000;
  let mark = { key: '', at: Date.now(), logged: false };
  while (lastNo < hands && Date.now() - started < hands * HAND_MS) {
    const states = new Map();
    for (const p of all) states.set(p, await st(p));
    const now = Date.now();
    const lead = [...states.values()].map((x) => x?.game?.hand).find((h) => h && !h.over && !h.voided);
    const key = lead ? `${lead.no}:${lead.k}:${lead.pending ? 'p' : ''}` : '';
    if (key !== mark.key) mark = { key, at: now, logged: false };
    else if (key && !mark.logged && now - mark.at > STALL_MS) {
      mark.logged = true;
      const pages = all.filter((p) => p.here).map((p) => {
        const s = states.get(p), g = s?.game;
        return { who: p.who, hidden: !!p.hidden, me: g?.me, view: g?.view ? `${g.view.no}:${g.view.k}` : null, asking: g?.asking, queued: g?.queued, catching: g?.catching,
          dealing: g?.dealing, myTurn: !!g?.game?.myTurn, legal: g?.game?.legal?.length ?? null, actionBar: s?.actionBar ?? null, status: s?.statusLine ?? null };
      });
      const stall = { hand: lead.no, k: lead.k, turn: lead.turn, pending: !!lead.pending, open: !!lead.open, s: Math.round((now - mark.at) / 1000), pages };
      (r.stalls ??= []).push(stall);
      log(`${label}: hand ${lead.no} has stood at ruling ${lead.k} for ${stall.s} s (turn ${lead.turn}${lead.pending ? ', a move pending' : ''})`);
      for (const x of pages) log(`   ${x.who}: ${JSON.stringify(x)}`);
    }
    for (const p of all) {
      const s = states.get(p);
      const g = s?.game;
      if (!g || !p.here || p.hidden) continue;
      const h = g.hand;
      const m = g.matches ?? 1;
      if (h) finals[m] = Math.max(finals[m] ?? 0, h.no);
      const no = h ? cumOf(g, h.no) : 0;
      if (h && no > lastNo && !h.voided) {
        lastNo = no;
        r.hands = lastNo;
        if (m > 1 && h.no === 1) { r.matches = m; report.events.push({ room: label, at: no, what: `match ${m}` }); }
        log(label, 'hand', no, m > 1 ? `(match ${m}, its hand ${h.no})` : '');
        const e = ends[no - 1];
        // (Not after a match's end: the match's card and New match come between)
        if (e?.lastPress && !e.timed && !(m > 1 && h.no === 1)) {
          e.timed = true;
          const seen = [...states.values()].map((x) => x?.game?.startedAt).filter((x) => x?.no === h.no).map((x) => x.at);
          const ms = (seen.length ? Math.min(...seen) : now) - e.lastPress;
          r.nextHand.push(ms);
          if (ms > NEXT_MS + POLL_SLACK) problem(`${label}: hand ${no} started ${ms} ms after the last Next hand`);
        }
      }
      if (h && g.dealing) r.dealers[no] = p.who;
      // Hands that ended at the deal (Blackjack: the dealer's blackjack): the deal's ruling was the last
      if (h && h.over && h.k === 1 && !h.voided && !(r.endedAtDeal ??= []).includes(no)) r.endedAtDeal.push(no);
      if (!s.statusLine && !(s.actionBar === 'turn' && s.viewport.h > s.viewport.w)) problem(`${label}: ${p.who}'s page has no status line (${h ? `hand ${h.no}, k ${h.k}` : 'between hands'})`);
      if (h && !h.over && !h.voided && h.turn >= 0 && g.view?.k === h.k && !g.catching && !g.queued && s.statusLine) {
        r.statusChecks++;
        const actor = g.names[h.turn];
        const want = h.turn === g.me ? /^Your turn|^A robot is playing for you|^You play…/ : new RegExp(`^${actor}|^Robot playing for ${actor}|plays…`);
        if (!want.test(s.statusLine) && !/Catching up|Reconnecting|Waiting for/.test(s.statusLine)) {
          p.statusBad = (p.statusBad ?? 0) + 1;
          if (p.statusBad > 3) problem(`${label}: ${p.who}'s status line says "${s.statusLine}" while ${actor} is to play`);
        } else p.statusBad = 0;
      }
      if (!players.includes(p)) continue;
      // After a hand: the result card's Next hand
      if (h?.over && s.result) {
        const e = (ends[no] ??= { presses: {}, lastPress: 0 });
        const at = await p.page.evaluate(() => { const b = document.querySelector('.result-card [data-next]'); if (!b) return 0; b.click(); return Date.now(); }).catch(() => 0);
        if (at) { e.presses[p.who] = at; e.lastPress = Math.max(e.lastPress, at); }
      } else if (h && !h.over) await takeTurn(p, s);
    }
    for (const p of all) {
      const s = states.get(p), g = s?.game, h = g?.hand;
      if (!g || !p.here || p.hidden || !h || g.queued) continue;
      p.shots ??= {};
      if (!p.shots.two && h.no === 2 && h.k >= 3 && !h.over) { p.shots.two = true; await screenshot({ page: p.page }, `${dir}/${label}-hand2-${p.who}.png`); }
      if (!p.shots.end && h.no >= 2 && h.over && s.result) { p.shots.end = true; await screenshot({ page: p.page }, `${dir}/${label}-end-${p.who}.png`); }
    }
    for (const p of all) if (p.here && !p.hidden) await collect(p);
    // (noOf: a page's hand as the room counts them, across matches)
    await script({ states, lastNo, noOf: (g) => (g?.hand ? cumOf(g, g.hand.no) : 0) });
    await sleep(200);
  }
  log(label, 'played to hand', lastNo);
  if (lastNo < hands) problem(`${label}: only ${lastNo} of ${hands} hands were played`);
}

/** Every page ends at the same op and score; what each page was sent and drew; privacy over every frame */
async function finalChecks(label, all) {
  await sleep(4000);
  for (const p of all) if (p.here) await collect(p);
  const finals = {};
  for (const p of all) if (p.here) finals[p.who] = (await st(p))?.game;
  const seqs = Object.values(finals).map((g) => g?.seq);
  if (new Set(seqs).size !== 1) problem(`${label}: pages are at different ops: ${JSON.stringify(seqs)}`);
  const totals = Object.values(finals).map((g) => JSON.stringify(g?.totals));
  if (new Set(totals).size !== 1) problem(`${label}: pages disagree about the score: ${totals}`);
  const room = report.rooms[label];
  room.totals = finals[all[0].who]?.totals;
  // What each page drew, after every ruling
  for (const p of all) for (const b of p.rec.bad.slice(0, 2)) problem(`${label}: ${p.who}'s page draws ${b.problems.join('; ')} (hand ${b.no}, ruling ${b.k})`);
  room.drawnChecks = Object.fromEntries(all.map((p) => [p.who, (p.rec.mine.length)]));
  // Your hand at each ruling, against the seat's real hand as the dealing page held it
  const dealt = new Map();
  for (const p of all) for (const d of p.rec.dealt) dealt.set(`${d.c}:${d.k}`, d.hands);
  let handChecks = 0;
  for (const p of all) {
    for (const m of p.rec.mine) {
      const hands = dealt.get(`${m.c}:${m.k}`);
      if (!hands) continue;
      handChecks++;
      if (JSON.stringify(hands[m.seat]) !== JSON.stringify(m.cards)) { problem(`${label}: ${p.who}'s hand at hand ${m.no}, ruling ${m.k} is ${m.cards}, not ${hands[m.seat]}`); break; }
    }
  }
  room.handChecks = handChecks;
  if (!handChecks) problem(`${label}: no page's hand could be checked against the deal`);
  // Only its own seat's updates, or the public one
  for (const p of all) {
    const wrong = p.rec.received.filter((u) => u.v !== -1 && u.v !== p.seat);
    if (wrong.length) problem(`${label}: ${p.who} (seat ${p.seat}) was sent seat ${wrong[0].v}'s update (hand ${wrong[0].no})`);
  }
  // The salts of cards never shown: no page's frames may hold one. As a control, the salts of cards that were shown must be found.
  const secret = all.flatMap((p) => p.rec.secret.flatMap((x) => x.salts));
  let leaks = 0;
  for (const p of all) for (const salt of secret) if (p.frames.some((f) => f.includes(salt))) { leaks++; problem(`${label}: ${p.who} received the salt of a card nobody was shown`); break; }
  const shownSalts = all.flatMap((p) => p.frames).join('\n').match(/"shown":\[\[\d+,\d+,"[0-9a-f]{32}"/g) ?? [];
  // Mid-hand: a card still hidden at a ruling (no ruling of its hand had shown it): no page may have its salt by the time it has that
  // ruling (in any frame up to the one holding the ruling). Games that show every card in the end (bridge, every hand turned up) rely on
  // this; the check above sees only the cards never shown.
  const hiddenAt = all.flatMap((p) => p.rec.hiddenAt);
  let midChecks = 0;
  for (const p of all) {
    for (const x of hiddenAt) {
      // The frame bringing that ruling (the op's keys in any order); one bringing several (a snapshot on joining) may hold later rulings
      // that show the card, so it's skipped
      const no = new RegExp(`"no":${x.no}[,}]`), k = new RegExp(`"k":${x.k}[,}]`);
      const at = p.frames.findIndex((f) => f.includes('"t":"rule"') && no.test(f) && k.test(f));
      if (at < 0 || (p.frames[at].match(/"t":"rule"/g) ?? []).length > 1) continue;
      midChecks++;
      const early = p.frames.slice(0, at + 1).findIndex((f) => x.salts.some((salt) => f.includes(salt)));
      if (early >= 0) { problem(`${label}: ${p.who} had the salt of a card still hidden at hand ${x.no}, ruling ${x.k}`); break; }
    }
  }
  room.secretSalts = secret.length;
  room.midHandChecks = midChecks;
  room.shownSalts = shownSalts.length;
  if (!secret.length && !midChecks) problem(`${label}: no secret salts were recorded, so the privacy check can't see anything`);
  if (!shownSalts.length) problem(`${label}: no shown card's salt was found in any frame, so the privacy check may not be reading them`);
  room.frames = Object.fromEntries(all.map((p) => [p.who, p.frames.length]));
  room.errors = Object.fromEntries(all.map((p) => [p.who, p.errors.slice(0, 5)]));
  for (const p of all) if (p.errors.length) problem(`${label}: ${p.who}: ${p.errors[0]}`);
  void leaks;
}

async function sitDown(p) {
  await p.page.waitForFunction(() => document.querySelector('[data-act="sit"]'), null, { timeout: 15000 }).catch(() => {});
  await p.page.locator('[data-act="sit"]').click({ timeout: 5000 }).catch(() => {});
  await p.page.waitForFunction(() => window.__game.state().game?.me >= 0, null, { timeout: 10000 });
  p.seat = (await st(p)).game.me;
}

async function roomA(invite) {
  const ada = await profile('Ada'), bo = await profile('Bo'), cy = await profile('Cy', { phone: true });
  const players = [ada, bo, cy];
  for (const p of players) { await openPage(p, invite); await sitDown(p); }
  const s0 = await st(ada);
  if (!s0.game.dealer) problem('A: Ada opened the room but her page isn’t the one that deals');
  await ada.page.locator('[data-act="go"]').click({ timeout: 5000 });
  log('A: dealing from Ada’s page');
  let hidden = null, dealAsked = null, closed = null, back = false, reloaded = false;
  await play('A', players, players, HANDS_A, async ({ states, lastNo, noOf }) => {
    const gOf = (p) => states.get(p)?.game;
    // Cy's page in the background for two hands
    if (!hidden && lastNo >= 3) {
      hidden = { at: lastNo, catchUps: gOf(cy)?.catchUps ?? 0 };
      log('A: Cy’s page to the background');
      report.events.push({ room: 'A', at: lastNo, what: 'Cy hidden for two hands' });
      cy.hidden = true;
      await cy.page.evaluate(() => window.__hide(true));
    } else if (hidden && !hidden.back && lastNo >= hidden.at + 2) {
      hidden.back = true;
      log('A: Cy’s page back');
      await cy.page.evaluate(() => window.__hide(false));
      cy.hidden = false;
      const t0 = Date.now();
      let ok = false, last = null;
      while (Date.now() - t0 < CATCH_UP_MS) {
        last = await st(cy);
        const g = last?.game;
        if (g && !g.queued && !g.catching && g.view && g.hand && g.view.no === g.hand.no && g.view.k === g.hand.k) { ok = true; break; }
        await sleep(100);
      }
      const ms = Date.now() - t0;
      report.rooms.A.catchUps.push({ ms, ok, skips: (last?.game?.catchUps ?? 0) - hidden.catchUps });
      if (!ok) problem(`A: Cy's page hadn't caught up ${CATCH_UP_MS} ms after coming back`);
      if ((last?.game?.catchUps ?? 0) <= hidden.catchUps) problem('A: Cy’s page came back without skipping to now');
    }
    // Bo deals from his page
    if (!dealAsked && hidden?.back && lastNo >= hidden.at + 3 && states.get(bo)?.actionBar !== 'turn') {
      dealAsked = { at: lastNo };
      log('A: Bo presses Deal from my page');
      await bo.page.keyboard.press('Escape');
      const ok = await bo.page.locator('[data-go="deal-here"]').click({ timeout: 3000 }).then(() => true).catch(() => false);
      if (!ok) { problem('A: Bo’s pause menu has no Deal from my page'); await bo.page.keyboard.press('Escape'); }
      report.events.push({ room: 'A', at: lastNo, what: 'Bo: Deal from my page' });
    }
    // Once Bo's page has dealt a hand, it closes in the middle of the next one it deals: that hand is cancelled and dealt again
    if (dealAsked && !closed) {
      const g = gOf(bo), bh = g?.hand;
      if (bh && g.dealing && noOf(g) > dealAsked.at) {
        report.rooms.A.boDealt ??= noOf(g);
        if (noOf(g) > report.rooms.A.boDealt && bh.k >= 2) {
          closed = { at: noOf(g), t: Date.now() };
          log('A: closing Bo’s page in the middle of hand', closed.at);
          report.events.push({ room: 'A', at: closed.at, what: 'Bo’s page closed mid-hand' });
          bo.here = false;
          await collect(bo);
          await bo.page.close();
        }
      }
    }
    if (closed && !back) {
      const g = gOf(ada), ah = g?.hand;
      if (ah && noOf(g) === closed.at && !ah.voided && g.dealing && ah.k >= 1) {
        report.rooms.A.dealtAgain = { no: closed.at, s: Math.round((Date.now() - closed.t) / 1000) };
        log('A: hand', closed.at, 'dealt again from Ada’s page; Bo comes back');
        back = true;
        await openPage(bo, invite);
        bo.here = true;
        await sleep(1500);
        bo.seat = (await st(bo))?.game?.me ?? bo.seat;
        if (bo.seat < 0) await sitDown(bo);
      } else if (ah && noOf(g) > closed.at) {
        problem(`A: hand ${closed.at} wasn’t dealt again after Bo’s page closed`);
        back = true;
        await openPage(bo, invite);
        bo.here = true;
        await sitDown(bo);
      }
    }
    // Cy reloads in the middle of a hand
    if (back && !reloaded && lastNo >= (closed?.at ?? 0) + 2) {
      const g = gOf(cy);
      if (g?.hand && !g.hand.over && g.hand.k >= 2) {
        reloaded = true;
        log('A: Cy reloads mid-hand');
        report.events.push({ room: 'A', at: lastNo, what: 'Cy reloads' });
        await collect(cy);
        await cy.page.reload();
        await cy.page.waitForFunction(() => window.__game?.state().game?.mode === 'room' && window.__game.state().game.me >= 0, null, { timeout: 30000 })
          .catch(() => problem('A: Cy didn’t come back to the room after a reload'));
        const t0 = Date.now();
        while (Date.now() - t0 < 8000) {
          const x = (await st(cy))?.game;
          if (x?.view && x.hand && x.view.no === x.hand.no && x.view.k === x.hand.k) break;
          await sleep(200);
        }
        const x = (await st(cy))?.game;
        if (!(x?.view && x.hand && x.view.no === x.hand.no)) problem('A: Cy’s page had no cards 8 s after reloading');
      }
    }
  });
  if (!dealAsked) problem('A: Bo never pressed Deal from my page');
  else if (!report.rooms.A.boDealt) problem('A: Bo’s page never dealt');
  if (!closed) problem('A: Bo’s page never closed mid-hand');
  if (!reloaded) problem('A: Cy never reloaded');
  await finalChecks('A', players);
  for (const p of players) await p.context.close();
}

async function roomB(invite) {
  const tv = await profile('Table');
  await openPage(tv, invite);
  tv.seat = -1;
  // This screen is the table, from the pause menu
  await tv.page.keyboard.press('Escape');
  await tv.page.locator('[data-go="screen"]').click({ timeout: 3000 });
  await tv.page.waitForFunction(() => window.__game.state().game?.screen, null, { timeout: 10000 });
  const players = [];
  for (const who of ['Ada', 'Bo', 'Cy']) {
    const p = await profile(who);
    await openPage(p, invite);
    await sitDown(p);
    players.push(p);
  }
  await players[0].page.locator('[data-act="go"]').click({ timeout: 5000 });
  log('B: dealing from the table screen');
  const all = [tv, ...players];
  let cut = false, frozen = false;
  await play('B', all, players, HANDS_B, async ({ states, lastNo }) => {
    if (!cut && lastNo >= 3) {
      cut = true;
      const p = players[2];
      log('B: cutting', p.who);
      report.events.push({ room: 'B', at: lastNo, what: `offline 6 s ${p.who}` });
      await p.context.setOffline(true);
      await sleep(6000);
      await p.context.setOffline(false);
    }
    const tg = states.get(tv)?.game;
    if (!frozen && lastNo >= 6 && tg?.dealing && tg.hand?.k >= 2) {
      frozen = { at: tg.hand.no };
      log('B: freezing the table screen in hand', tg.hand.no);
      report.events.push({ room: 'B', at: lastNo, what: 'table screen frozen 40 s' });
      tv.here = false;
      await collect(tv);
      const cdp = await tv.context.newCDPSession(tv.page);
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await sleep(40000);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      tv.here = true;
      const g = (await st(players[0]))?.game;
      report.rooms.B.afterFreeze = g?.hand ? { no: g.hand.no, voided: g.hand.voided, k: g.hand.k } : null;
    }
  });
  if (!frozen) problem('B: the table screen never froze while dealing');
  await finalChecks('B', all);
  for (const p of all) await p.context.close();
}

/**
 * A race room (a patience game): four pages, three racers starting at different times, a reload mid-race, a racer who gives up, and a
 * forged result. Every page must end with the same board.
 */
async function raceRoom(invite, label) {
  const room = { hints: true, rank: 'time', rules: { draw: 1 } };
  const ada = await profile('Ada', { room }), bo = await profile('Bo', { room }), cy = await profile('Cy', { phone: true, room }), di = await profile('Di', { room });
  const all = [ada, bo, cy, di];
  const r = (report.rooms[label] = { label, starts: {}, results: {}, reload: null, statusChecks: 0, errors: {} });
  await openPage(ada, invite);
  for (const p of [bo, cy, di]) await openPage(p, invite);
  const latest = async (p) => (await st(p))?.game?.latest ?? null;
  for (const p of all) {
    for (let i = 0; i < 40 && !(await latest(p)); i++) await sleep(250);
    if (!(await latest(p))) problem(`${label}: ${p.who}'s page never saw race 1`);
  }
  const first = await latest(ada);
  log(`${label}: race ${first?.no}, draw ${first?.mode}, deal ${first?.seed}`);
  const startAt = { Ada: 0, Di: 1000, Bo: 4000, Cy: 8000 };
  const t0 = Date.now();
  const strategy = { Ada: STRATEGIES.learner, Bo: STRATEGIES.solid, Cy: STRATEGIES.solid };
  const moves = { Ada: 0, Bo: 0, Cy: 0 };
  let reloaded = false, forged = false;
  const finished = new Set();
  const deadline = Date.now() + 8 * 60000;
  while (finished.size < 3 && Date.now() < deadline) {
    for (const p of all) {
      const s = await st(p);
      const g = s?.game;
      if (!g || g.kind !== 'race') continue;
      if (!g.racing && !g.latest?.begun && Date.now() - t0 >= startAt[p.who]) {
        if (await p.page.locator('[data-race="start"]').click({ timeout: 2000 }).then(() => true).catch(() => false)) {
          r.starts[p.who] = Date.now();
          log(`${label}: ${p.who} starts`);
        }
        continue;
      }
      if (p === di) {
        if (g.racing && !forged) {
          forged = true;
          // A win its moves don't reach, claimed with a huge score
          await p.page.evaluate((no) => window.__game.tamper({ t: 'result', no, won: true, score: 99999, moves: 'd,d,d' }), g.racing);
          log(`${label}: Di sends a forged result`);
        }
        continue;
      }
      if (g.latest?.finished && !g.racing) {
        if (!finished.has(p.who)) { finished.add(p.who); r.results[p.who] = Date.now(); log(`${label}: ${p.who} finished`); }
        continue;
      }
      if (g.racing) {
        r.statusChecks++;
        if (!s.statusLine) problem(`${label}: ${p.who}'s status line is empty while racing`);
      }
      // The give-up card (Cy, and anyone whose strategy gave up)
      if (s.result) { await p.page.locator('.result-card [data-next]').click({ timeout: 2000 }).catch(() => {}); continue; }
      const gg = g.game;
      if (!gg?.myTurn) continue;
      if (p === cy && moves.Cy >= 25) { await lib.act({ page: p.page }, 'new').catch(() => {}); continue; }
      if (p === bo && !reloaded && moves.Bo >= 15) {
        reloaded = true;
        const before = gg.moves;
        const trail = (await st(p))?.game?.game;
        log(`${label}: Bo reloads mid-race at ${moves.Bo} moves`);
        await p.page.reload();
        await p.page.waitForFunction(() => window.__game?.state().game?.racing, null, { timeout: 30000 }).catch(() => {});
        await p.page.waitForFunction(() => window.__game?.state().game?.game?.myTurn, null, { timeout: 20000 }).catch(() => {});
        const after = (await st(p))?.game?.game;
        r.reload = { before, after: after?.moves ?? null, deal: trail?.deal ?? null, dealAfter: after?.deal ?? null };
        if (!after) problem(`${label}: Bo's page didn't carry on racing after the reload`);
        else if (after.deal !== trail?.deal || after.moves < before) problem(`${label}: Bo's race didn't carry on after the reload (moves ${before} → ${after.moves}, deal ${trail?.deal} → ${after.deal})`);
        continue;
      }
      if (gg.auto && s.buttons.some((b) => b.id === 'auto')) { await lib.act({ page: p.page }, 'auto').catch(() => {}); continue; }
      const did = await strategy[p.who]({ page: p.page, touch: false }, { ...s, game: gg }, rng, inRoom).catch((e) => ({ error: e.message }));
      if (!did?.waited) moves[p.who]++;
    }
    await sleep(120);
  }
  if (finished.size < 3) problem(`${label}: only ${[...finished].join(', ') || 'nobody'} finished in 8 minutes`);
  if (!reloaded) problem(`${label}: Bo never reloaded`);
  if (!forged) problem(`${label}: Di never sent the forged result`);
  // Every page's boards, once the log has settled
  await sleep(1500);
  const views = [];
  for (const p of all) views.push([p.who, (await st(p))?.game]);
  const boards = views.map(([who, g]) => [who, JSON.stringify(g?.boards ?? null)]);
  r.boards = Object.fromEntries(views.map(([who, g]) => [who, g?.boards ?? null]));
  r.seq = Object.fromEntries(views.map(([who, g]) => [who, g?.seq ?? null]));
  if (new Set(boards.map(([, b]) => b)).size !== 1) problem(`${label}: the pages' boards differ: ${boards.map(([w, b]) => `${w} ${b}`).join(' | ')}`);
  const board = views[0][1]?.boards?.[0] ?? [];
  const row = (who) => board.find((x) => x.startsWith(`${who}:`));
  if (!/^Di:dropped:/.test(row('Di') ?? '')) problem(`${label}: Di's forged result isn't dropped: ${row('Di')}`);
  if (!/^Cy:out:/.test(row('Cy') ?? '')) problem(`${label}: Cy's giving up isn't on the board: ${row('Cy')}`);
  for (const who of ['Ada', 'Bo']) if (!/^\w+:(won|out):/.test(row(who) ?? '')) problem(`${label}: ${who} isn't on the board: ${row(who)}`);
  // The server's time: from the racer's Start to the result, near what the harness measured (it sees a result up to a pass late)
  r.times = {};
  for (const who of ['Ada', 'Bo', 'Cy']) {
    const secs = Number((row(who) ?? '').split(':')[5]);
    const measured = r.results[who] && r.starts[who] ? (r.results[who] - r.starts[who]) / 1000 : null;
    r.times[who] = { board: secs, measured };
    if (measured !== null && !(Math.abs(secs - measured) <= 5)) problem(`${label}: ${who}'s time on the board is ${secs} s; from Start to the result took ${measured.toFixed(1)} s`);
  }
  r.board = board;
  for (const p of all) {
    r.errors[p.who] = p.errors.slice(0, 10);
    if (p.errors.length) problem(`${label}: ${p.who}'s page had errors: ${p.errors[0]}`);
    await screenshot(p, `${dir}/${label}-${p.who}.png`).catch(() => {});
  }
  for (const p of all) await p.context.close();
}

try {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${server}/healthz`)).ok) break; } catch { /* starting */ }
    await sleep(500);
  }
  const owner = await (await browser.newContext()).newPage();
  await owner.goto(`${server}/login`);
  await owner.getByLabel('Password').fill(PASSWORD);
  await owner.getByRole('button', { name: 'Log in' }).click();
  await owner.getByLabel('Game URL').waitFor({ timeout: 10000 });
  if (RACE) {
    for (let i = 1; i <= RACES; i++) await raceRoom(await makeRoom(owner, `${GAME.id} race ${i}`), `R${i}`);
  } else {
    const inviteA = HANDS_A > 0 ? await makeRoom(owner, `${GAME.id} A`) : null;
    const inviteB = HANDS_B > 0 ? await makeRoom(owner, `${GAME.id} B`) : null;
    if (inviteA) await roomA(inviteA);
    if (inviteB) await roomB(inviteB);
  }
} catch (error) {
  problem(`stopped: ${error.message.split('\n')[0]}`);
} finally {
  writeJson(`${dir}/report.json`, report);
  await browser.close();
  await site.close();
  try { writeFileSync(`${dir}/server.log`, execFileSync('docker', ['logs', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); } catch { /* none */ }
  try { docker('rm', '-f', name); } catch { /* gone */ }
}
log(report.problems.length ? `${report.problems.length} problem(s)` : 'mp: ok', dir);
if (report.problems.length) process.exitCode = 1;
