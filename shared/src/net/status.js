// The room's status line: one sentence saying what the table is doing now and who it waits for, on every page in a room. Poker's, made
// general. Pure, so the tests run it in Node: room-page.js gathers what it needs from the room and the page.
//
// `x`:
//   net          the room's state (state.js)
//   me           this page's seat, or -1
//   screen       this page is the table screen
//   name(seat)   a seat's name: the player's, or its robot's
//   presence     (pid) → 'here' | 'away' | 'lost' | null (null: not in the room)
//   dealer       { pid, label } of the page that deals: this hand's while a hand is in play, else the one that would deal the next.
//                `label` is "your page", "the table screen" or "Ada’s page"; null when no page can deal
//   now          the server's time, ms
//   connected    false while the connection is being restored
//   catching     this page is skipping to now
//   dealing      this page is still drawing the shuffle and the deal
//   behind       this page hasn't had the ruling the log has (its cards are on their way)
//   verb         what a turn is called: 'play' ("Ada to play"), 'bid', …
//   openText     what an open phase is called (the game's room.js openText: Shengji's "dealing: show a level card to declare trumps")
//
// → { text, key }. `key` is the text without its countdown, so a screen reader hears the line when who or what changes, not every second.

import { nextHandAt, waitingFor, canDeal, live as handLive, waitingOnDealer, VOID_MS } from './state.js';

const LATE_MS = 3000;
const BEHIND_MS = 2500;
/** A move waiting this long for the dealing page to take it says so */
const PENDING_MS = 2000;

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (names) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]);
const secs = (ms) => `${Math.max(0, Math.ceil(ms / 1000))} s`;

/** Why a page isn't answering, as a clause: "it's in the background" */
export function trouble(state) {
  return state === 'away' ? 'it’s in the background' : state === 'lost' ? 'its connection dropped' : state ? null : 'it has left';
}

export function statusLine(x) {
  const line = (text) => ({ text, key: text.replace(/\d+ s\b/g, '#') });
  const { net, me, screen, presence, dealer, now } = x;
  const h = net.hand;
  const verb = x.verb ?? 'play';
  const name = (s) => (s === me ? 'you' : x.name(s));
  const ownerState = (s) => (net.owners[s] ? presence(net.owners[s]) : 'here');
  const dealerState = dealer ? presence(dealer.pid) : null;
  const dl = dealer?.label ?? null;

  if (x.connected === false) return line('Reconnecting to the server…');
  if (x.catching) return line('Catching up…');

  if (!handLive(net)) {
    const free = Object.keys(net.owners).length < net.settings.players;
    if (net.match.over) {
      const w = net.match.winner;
      return line(`${w === me ? 'You won' : `${x.name(w)} won`} the match · New match starts another`);
    }
    if (me < 0 && !screen) return line(free ? 'Take a seat to play, or watch from here' : 'Watching: every seat is taken');
    if (!canDeal(net)) return line('Waiting for players: send them the invite link, or turn robots on for a new room');
    if (!dealer) return line('Waiting for a page that can deal: a player’s, or the table screen');
    const here = new Set(Object.values(net.owners).filter((pid) => presence(pid) === 'here'));
    const at = nextHandAt(net, here);
    // Late: the hand is due and its dealing page hasn't started it
    if (now > at + LATE_MS) {
      const why = trouble(dealerState);
      return line(`Waiting for ${dl} to deal${why ? `: ${why}` : ''}`);
    }
    if (h?.voided) return line(`Hand cancelled: the dealing page went quiet, so it’s dealt again · in ${secs(at - now)}`);
    if (h?.over) {
      const seats = waitingFor(net).filter((s) => ownerState(s) === 'here');
      if (seats.length) {
        const names = seats.map(name).sort((a, b) => (a === 'you' ? -1 : b === 'you' ? 1 : 0));
        return line(`Waiting for ${list(names)} to press Next hand · ${secs(at - now)}`);
      }
    }
    if (!h) return line(`The first hand in ${secs(at - now)} · ${dl} deals`);
    return line(`Next hand in ${secs(at - now)} · ${dl} deals`);
  }

  // A hand in play
  if (x.dealing) return line(`Hand ${h.no} · ${dl ?? 'the dealing page'} is dealing`);
  const late = now > h.lastTs + LATE_MS;
  const cancelIn = secs(h.lastTs + VOID_MS - now);
  if (waitingOnDealer(net) && late && dealerState !== 'here') {
    return line(`Waiting for ${dl}: ${trouble(dealerState)} · the hand is cancelled in ${cancelIn} if it doesn’t come back`);
  }
  if (h.k === 0) return line(`Hand ${h.no} · ${dl} is dealing`);
  if (x.behind && now > h.lastTs + BEHIND_MS) return line(`Waiting for your cards from ${dl}…`);
  const s = h.turn;
  if (s < 0) return line(h.open && x.openText ? `Hand ${h.no} · ${x.openText}` : `Hand ${h.no}`);
  if (h.pending && now > h.pending.ts + PENDING_MS) {
    const why = dealerState === 'here' ? null : trouble(dealerState);
    return line(`Waiting for ${dl} to take ${s === me ? 'your' : `${x.name(s)}’s`} move${why ? `: ${why}` : ''}`);
  }
  if (h.pending) return line(`${cap(name(s))} ${s === me ? 'play' : 'plays'}…`);
  if (net.owners[s] === undefined) return line(`${x.name(s)} (robot) is thinking`);
  if (h.auto?.[s]) return line(s === me ? 'A robot is playing for you: play your next turn to take your seat back' : `Robot playing for ${x.name(s)}`);
  const total = net.settings.seconds;
  const left = total ? ` · ${secs(Math.min(total * 1000, h.turnTs + total * 1000 - now))}` : '';
  if (s === me) return line(`Your turn${left}`);
  const why = ownerState(s) === 'here' ? null : trouble(ownerState(s));
  return line(`${x.name(s)} to ${verb}${left}${why ? ` · ${x.name(s)}’s page: ${why}` : ''}`);
}
