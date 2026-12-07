// What a game keeps in this browser: its stats, the lessons done, a match to resume, and settings. Each game has its own keys
// (`<id>-save`, `<id>-settings`), set once at boot by configureSave. Versioned, so a later format can migrate. Nothing here is money:
// scores are points (Decision 8).

const VERSION = 1;
let ids = { save: 'card-save', settings: 'card-settings' };
let gameDefaults = { settings: {}, rules: {}, stats: {} };

export const DEFAULT_SETTINGS = {
  shuffle: 'full', // full | quick | off
  speed: 'normal', // slow | normal | fast
  fourColor: false,
  sound: true,
  hints: false,
  difficulty: 'normal', // easy | normal | hard
  resolution: 1,
  handLayout: 'auto', // auto | arc | rows | columns
  sort: 'rank', // rank | suit | none (by hand)
  dimUnplayable: true
};

/**
 * Sets this game's keys and defaults. `settings`: extra settings and their defaults; `rules`: the game's rule settings (Decision 4) and
 * their defaults; `stats`: the game's stats and their starting values.
 */
export function configureSave({ id, settings = {}, rules = {}, stats = {} } = {}) {
  ids = { save: `${id}-save`, settings: `${id}-settings` };
  gameDefaults = { settings, rules, stats };
  current = null;
  settingsCache = null;
}

const memory = new Map();
const store = () => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* disabled */ }
  return { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, String(v)), removeItem: (k) => memory.delete(k) };
};

function read(key) {
  try {
    return JSON.parse(store().getItem(key));
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    store().setItem(key, JSON.stringify(value));
  } catch { /* Storage may be disabled or full: the game still plays, it just won't remember. */ }
}

function freshSave() {
  return { v: VERSION, stats: { played: 0, won: 0, ...structuredClone(gameDefaults.stats) }, lessons: {}, match: null };
}

function migrate(save) {
  if (!save || typeof save !== 'object' || save.v !== VERSION) return freshSave();
  const fresh = freshSave();
  return { ...fresh, ...save, stats: { ...fresh.stats, ...save.stats }, lessons: { ...save.lessons } };
}

let current = null;

/** The save, loaded once */
export function loadSave() {
  if (!current) current = migrate(read(ids.save));
  return current;
}

export function storeSave() {
  if (current) write(ids.save, current);
}

/** Stats and lessons cleared; settings kept */
export function resetSave() {
  current = freshSave();
  storeSave();
  return current;
}

/** Adds to the stats: bumpStats({ played: 1, won: 1 }); numbers add, others replace; `best*` keys keep the larger (or `fast*` the smaller) */
export function bumpStats(patch) {
  const s = loadSave().stats;
  for (const [k, v] of Object.entries(patch)) {
    if (typeof v !== 'number') s[k] = v;
    else if (k.startsWith('best')) s[k] = Math.max(s[k] ?? -Infinity, v);
    else if (k.startsWith('fast')) s[k] = s[k] ? Math.min(s[k], v) : v;
    else s[k] = (s[k] ?? 0) + v;
  }
  storeSave();
  return s;
}

export function markLesson(id) {
  loadSave().lessons[id] = Date.now();
  storeSave();
}

/** A match in progress, to resume after a reload (or null) */
export function saveMatch(match) {
  loadSave().match = match;
  storeSave();
}

let settingsCache = null;
export function loadSettings() {
  if (!settingsCache) {
    const stored = read(ids.settings) ?? {};
    settingsCache = {
      ...DEFAULT_SETTINGS, ...gameDefaults.settings, ...stored,
      rules: { ...gameDefaults.rules, ...(stored.rules ?? {}) }
    };
  }
  return settingsCache;
}

export function saveSettings(patch) {
  const was = loadSettings();
  settingsCache = { ...was, ...patch, rules: { ...was.rules, ...(patch.rules ?? {}) } };
  write(ids.settings, settingsCache);
  return settingsCache;
}

/** The game's rule settings */
export const ruleSettings = () => loadSettings().rules;

/** Seconds scale for animations and robot thinking */
export function speedScale() {
  const s = loadSettings().speed;
  return s === 'fast' ? 0.5 : s === 'slow' ? 1.4 : 1;
}
