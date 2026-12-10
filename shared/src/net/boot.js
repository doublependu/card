// p3p2 for this game, made once: when a room is wanted, or at start in case the page is coming back to one. `start()` puts a reloaded
// page back in its room, or asks "Join?" for a page opened from an invite link; on an ordinary visit it resolves at once and asks no
// server anything. Eager, with p3p2's own 2 KB entry: everything else a room needs (net/, the game's room.js, p3p2's room client and
// panel) loads when a room opens.

import { P3P2 } from '@p3p2/client';
import { loadSettings } from '../save.js';
import { toast, GAME } from '../ui/dom.js';

/** A room's ops, and the shape of what the dealing page sends: pages on other versions are kept apart by the server */
export const OP_VERSION = '1';

let p3p2 = null;

/** The seats a room may have: the game's Players setting's range, else its table's */
export function seatsOf(def) {
  const opts = def.ruleSettings?.find((r) => r.key === 'players')?.options;
  if (opts?.length) return { min: Math.min(...opts.map((o) => Number(o[0]))), max: Math.max(...opts.map((o) => Number(o[0]))) };
  return def.roomSeats ?? { min: def.table.seats, max: def.table.seats };
}

/** The settings this browser offers a new room (Play with friends sets them): the game's rule settings as they are, unless set there */
export function roomSettings(app) {
  const s = loadSettings();
  return { players: s.rules.players ?? app.def.table.seats, ...(s.room ?? {}), rules: { ...s.rules, ...(s.room?.rules ?? {}) } };
}

/** Whether this page can play in a room: WebCrypto seals each page's cards, and needs a secure context (https, or localhost) */
export const canRoom = () => typeof window !== 'undefined' && window.isSecureContext && !!globalThis.crypto?.subtle;

export function getP3P2(app) {
  if (p3p2) return p3p2;
  // The panel opens from the menu and the pause screen: no button of its own in a corner
  p3p2 = new P3P2({ game: { id: `card-${GAME.id}`, version: OP_VERSION }, ui: { button: false, corner: 'top-left' } });
  p3p2.on('room', async (room) => {
    try {
      const mod = await app.def.room();
      if (mod.kind === 'race') {
        const { RacePage } = await import('./race-page.js');
        app.play(new RacePage(app, room, mod, { settings: roomSettings(app) }));
      } else {
        const { RoomPage } = await import('./room-page.js');
        app.play(new RoomPage(app, room, mod, { settings: roomSettings(app) }));
      }
    } catch (error) {
      console.error(error);
      toast(`The room couldn’t open: ${error.message}`);
    }
  });
  p3p2.on('leave', (reason) => {
    if (app.game?.mode === 'room') app.game.closed(reason);
  });
  return p3p2;
}

/** At start: back into this tab's room after a reload, or "Join?" for an invite link */
export async function bootNet(app) {
  if (!app.def.room || !canRoom()) return null;
  try {
    return await getP3P2(app).start();
  } catch (error) {
    console.warn('room', error);
    toast(`The room couldn’t open: ${error.message}`);
    return null;
  }
}
