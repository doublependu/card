// "Play with friends": what a room needs, the settings for a new room (the game's own rules, the seats, the time to act, robots and
// hints), and the way into p3p2's panel.

import { h, GAME } from '../ui/dom.js';
import { saveSettings } from '../save.js';
import { getP3P2, canRoom, seatsOf, roomSettings } from './boot.js';
import { sanitize, SECONDS } from './state.js';

const HUB = 'https://hub.p3p2.me';
const SETUP = 'https://maize.live/setup-p3p2.html';

export function openFriends(app) {
  if (app.def.race) return openRaceFriends(app);
  const secure = canRoom();
  const seats = seatsOf(app.def);
  const set = (patch) => {
    const was = sanitize(roomSettings(app), { seats });
    const next = sanitize({ ...was, ...patch, rules: { ...was.rules, ...(patch.rules ?? {}) } }, { seats });
    saveSettings({ room: next });
    return next;
  };
  const s = sanitize(roomSettings(app), { seats });
  const choice = (get, put, options, current) => h('div', { class: 'row' }, options.map(([value, label]) => h('button', {
    class: 'chip-btn', 'aria-pressed': String(current === value), 'data-room': `${get}=${value}`,
    onclick: (e) => { put(value); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); }
  }, label)));
  const row = (label, control, note = null) => h('div', { class: 'setting' }, h('label', {}, label), control, note ? h('p', { class: 'note span' }, note) : null);
  // A rule setting with room: false is for playing alone (Bridge's "you declare every contract your side wins")
  const rules = (app.def.ruleSettings ?? []).filter((r) => r.key !== 'players' && r.room !== false).map((r) => row(r.label, choice(r.key, (v) => set({ rules: { [r.key]: v } }), r.options, s.rules[r.key]), r.note));
  const players = [];
  for (let n = seats.min; n <= seats.max; n++) players.push([n, String(n)]);
  app.show('friends', h('div', { class: 'box wide' },
    app.header('Play with friends', 'Each player on their own phone, tablet or computer'),
    h('p', {}, `Rooms go through a p3p2 server: a small relay that you and your friends share. Whoever runs it makes a room for ${GAME.title} and sends everyone the invite link, or shows its QR code. Open the link and you’re at the table.`),
    h('p', {}, h('a', { href: HUB, target: '_blank', rel: 'noopener' }, 'A free temporary server'), ' (one room, up to 5 people, an hour at most) · ',
      h('a', { href: SETUP, target: '_blank', rel: 'noopener' }, 'Set up your own')),
    h('h3', {}, 'The table, for a new room'),
    h('p', { class: 'note' }, 'Whoever opens a room first sets these. Rooms don’t count towards your stats.'),
    players.length > 1 ? row('Seats', choice('players', (v) => set({ players: v }), players, s.players)) : null,
    row('Time to act', choice('seconds', (v) => set({ seconds: v }), SECONDS.map((x) => [x, x ? `${x} s` : 'Off']), s.seconds), 'When it runs out, or a player’s page is away, a robot plays that turn for them; their next move takes the seat back.'),
    row('Robots in empty seats', choice('robots', (v) => set({ robots: v }), [[true, 'Yes'], [false, 'No']], s.robots)),
    row('Hints from Pip', choice('hints', (v) => set({ hints: v }), [[true, 'Allowed'], [false, 'Off']], s.hints)),
    ...rules,
    h('h3', {}, 'Who deals'),
    h('p', { class: 'note' }, 'Whoever opens the room deals from their own page while they play: nobody needs a second screen. Any player can take over with Deal from my page, and a TV or tablet can be the table instead (This screen is the table, in the pause menu). The game never shows the dealing page anyone else’s cards, but a browser’s developer tools could, so use a table screen if that matters. Every card is promised in advance with a hash that the other pages check, and what each page may see is sealed so only it can read it, even on the server.'),
    secure ? null : h('p', { class: 'note' }, 'This page isn’t on a secure (https) address, so it can’t seal cards: open the game’s site to play in a room.'),
    h('div', { class: 'row end', style: { marginTop: '10px' } },
      h('button', { class: 'chip-btn', 'data-go': 'back', onclick: () => app.menu() }, 'Back'),
      h('button', { class: 'btn', disabled: !secure, 'data-go': 'panel', onclick: () => getP3P2(app).open() }, 'Open multiplayer'))));
}

/** A race game's page (Solitaire): everyone plays the same deal, each from their own Start, and the room keeps a results board */
function openRaceFriends(app) {
  const secure = canRoom();
  const s = roomSettings(app);
  const set = (patch) => saveSettings({ room: { ...roomSettings(app), ...patch, rules: { ...roomSettings(app).rules, ...(patch.rules ?? {}) } } });
  const choice = (get, put, options, current) => h('div', { class: 'row' }, options.map(([value, label]) => h('button', {
    class: 'chip-btn', 'aria-pressed': String(String(current) === String(value)), 'data-room': `${get}=${value}`,
    onclick: (e) => { put(value); for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); }
  }, label)));
  const row = (label, control, note = null) => h('div', { class: 'setting' }, h('label', {}, label), control, note ? h('p', { class: 'note span' }, note) : null);
  // The rule setting that picks a race's mode: the game's raceKey (Spider's suits), else Solitaire's draw
  const key = app.def.raceKey ?? 'draw';
  const modes = app.def.ruleSettings?.find((r) => r.key === key);
  app.show('friends', h('div', { class: 'box wide' },
    app.header('Race your friends', 'The same deal for everyone, each on their own phone, tablet or computer'),
    h('p', {}, `Rooms go through a p3p2 server: a small relay that you and your friends share. Whoever runs it makes a room for ${GAME.title} and sends everyone the invite link, or shows its QR code. Open the link and the race is waiting: press Start when you’re ready, and your clock runs from then.`),
    h('p', {}, h('a', { href: HUB, target: '_blank', rel: 'noopener' }, 'A free temporary server'), ' (one room, up to 5 people, an hour at most) · ',
      h('a', { href: SETUP, target: '_blank', rel: 'noopener' }, 'Set up your own')),
    h('h3', {}, 'The first race, for a new room'),
    h('p', { class: 'note' }, `Whoever opens a room first sets these; anyone can start the next race, ${modes ? modes.options.map(([, label]) => label).join(' or ').toLowerCase() : 'in any mode'}. Races don’t count towards your stats.`),
    modes ? row(modes.label, choice(key, (v) => set({ rules: { [key]: v } }), modes.options, s.rules[key] ?? modes.options[0][0])) : null,
    row('Hints from Pip', choice('hints', (v) => set({ hints: v }), [[true, 'Allowed'], [false, 'Off']], !!s.hints), 'Undo is always allowed, and counts as a move.'),
    row('The board', choice('rank', (v) => set({ rank: v }), [['time', 'Wins by time'], ['score', 'By score']], s.rank ?? 'time'), 'By time: the wins, fastest first, then everyone else by score.'),
    h('h3', {}, 'Fair play'),
    h('p', { class: 'note' }, 'Your time is the server’s, from your Start to your finish, and doesn’t stop for a pause. Every page replays each result’s moves on the deal, so a result its moves don’t reach comes off the board.'),
    secure ? null : h('p', { class: 'note' }, 'This page isn’t on a secure (https) address: open the game’s site to play in a room.'),
    h('div', { class: 'row end', style: { marginTop: '10px' } },
      h('button', { class: 'chip-btn', 'data-go': 'back', onclick: () => app.menu() }, 'Back'),
      h('button', { class: 'btn', disabled: !secure, 'data-go': 'panel', onclick: () => getP3P2(app).open() }, 'Open multiplayer'))));
}
