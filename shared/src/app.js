// The shell every game shares: the menu over the carpet, settings, the rules page, stats, Learn, pause, the corner buttons, and the test
// hook the play scripts read. Builds the table behind the loading screen, then the rest of the deck's faces in idle time. What the menu
// offers, the game's rule settings, its rules page and how a match runs all come from the game's definition (see API.md).

import { createStage } from './render/stage.js';
import { Table } from './table/table.js';
import { ActionBar } from './ui/actions.js';
import { createSound } from './audio/sound.js';
import { h, linkRow, LOGO_SVG, PAUSE_SVG, ZOOM_SVG, FIT_SVG, SHEET_SVG, toast, GAME, SINGLE } from './ui/dom.js';
import { attachInput } from './render/view-control.js';
import { loadSave, loadSettings, saveSettings, resetSave } from './save.js';
import { CHOICES, saveChoice } from './quality.js';
import { DIFFICULTIES, ROBOTS, YOU } from './bots/robots.js';
import { bootNet } from './net/boot.js';

export async function startApp(game, { quality, progress, started, test, version }) {
  const canvas = document.getElementById('scene');
  const stage = createStage(canvas, quality);
  progress(0.45, 'Drawing the cards…');
  const app = new App(stage, quality, game, { test, version });
  progress(0.7, 'Plumping the cushions…');
  try {
    await stage.renderer.compileAsync(stage.scene, stage.camera);
  } catch { /* compiles on first draw instead */ }
  stage.request(2);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  progress(1, 'Ready');
  app.menu();
  const loading = document.getElementById('loading');
  loading.classList.add('gone');
  loading.setAttribute('aria-busy', 'false');
  setTimeout(() => loading.remove(), 400);
  app.interactiveMs = performance.now() - started;
  app.afterInteractive();
  return app;
}

export class App {
  constructor(stage, quality, game, { test, version }) {
    this.stage = stage;
    this.quality = quality;
    this.def = game;
    this.version = version;
    this.ui = document.getElementById('ui');
    this.sound = createSound();
    stage.resize(false);
    this.table = new Table(stage, quality, {
      ...game.table, labelsRoot: document.getElementById('labels'), uiRoot: this.ui, sound: (n, at) => this.sound.play(n, at)
    });
    this.actions = new ActionBar(this.ui, this.table.hand, stage);
    this.table.onBand = () => this.actions.place();
    // On an upright phone your plate sits over your hand, and the buttons above it
    this.actions.avoidBelow = () => this.table.plates.mineTop();
    this.applyHandSettings();
    this.screen = 'loading';
    this.game = null;
    this.lesson = null;
    this.panel = null;
    this.coach = null;
    this.pauseBtn = h('button', { class: 'corner-btn', 'aria-label': 'Pause', html: PAUSE_SVG, hidden: true, 'data-pause': '', onclick: () => this.pause() });
    this.zoomBtn = h('button', { class: 'corner-btn zoom-btn', 'aria-label': 'Look closer', html: ZOOM_SVG, hidden: true, 'data-zoom': '', onclick: () => this.toggleZoom() });
    this.sheetBtn = h('button', { class: 'corner-btn sheet-btn', 'aria-label': 'Score sheet', html: SHEET_SVG, hidden: true, 'data-sheet-btn': '', onclick: () => this.openSheet() });
    this.ui.append(this.pauseBtn, this.zoomBtn, this.sheetBtn);
    const vc = stage.viewControl;
    stage.onCamera.add(() => {
      const zoomed = vc.goal.z > 1.03;
      if (this.zoomBtn.dataset.zoomed !== String(zoomed)) {
        this.zoomBtn.dataset.zoomed = String(zoomed);
        this.zoomBtn.innerHTML = zoomed ? FIT_SVG : ZOOM_SVG;
        this.zoomBtn.setAttribute('aria-label', zoomed ? 'Back to your seat' : 'Look closer');
      }
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.screen === 'playing') this.pause();
        else if (this.screen === 'paused') this.resume();
        return;
      }
      if (this.screen !== 'playing' || e.target?.closest?.('input, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'z' || e.key === 'Z') this.toggleZoom();
    });
    // Taps on the table: skip a running shuffle or deal; the game's own (the stock, dummy's cards); back from a zoom
    attachInput(stage, vc, {
      active: () => this.screen === 'playing',
      // A press skips a running shuffle; otherwise the game may take it as a gesture of its own (Solitaire's drag and drop)
      onPress: (x, y, e) => {
        if (this.table.shuffling) { this.table.skipShuffle(); return true; }
        if (this.screen !== 'playing') return false;
        return this.game?.onTablePress?.(x, y, e) ?? false;
      },
      onTap: (x, y) => {
        if (this.screen !== 'playing') return;
        if (this.game?.onTableTap?.(x, y)) return;
        if (vc.zoomed) vc.home();
      }
    });
    // No pinch or double-tap zoom of the page: iOS Safari ignores user-scalable=no, so block the gestures too
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    let lastTouch = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      // Only a cancelable touchend: Chrome logs an error for preventDefault on one it has marked uncancelable (after a drag)
      if (e.cancelable && now - lastTouch < 300 && (e.target === stage.canvas || e.target?.closest?.('.hand-zone'))) e.preventDefault();
      lastTouch = now;
    }, { passive: false });
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    stage.onOffer = (level) => {
      toast(`This device has frames to spare: try ${level} graphics in Settings.`, 5);
      stage.watcher?.offerSeen();
    };
    this.installTestHook(test);
  }

  applyHandSettings() {
    const s = loadSettings();
    this.table.hand.setMode(s.handLayout);
    this.table.hand.setSort(s.sort);
  }

  // --- panels ---
  show(screen, ...children) {
    this.panel?.remove();
    this.screen = screen;
    this.panel = h('div', { class: 'panel', 'data-screen': screen }, ...children);
    this.ui.append(this.panel);
    this.cornerButtons();
    const first = this.panel.querySelector('button:not(:disabled), a');
    if (first && matchMedia('(pointer: fine)').matches) first.focus({ preventScroll: true });
    return this.panel;
  }

  hidePanel(screen = 'playing') {
    this.panel?.remove();
    this.panel = null;
    this.screen = screen;
    this.cornerButtons();
  }

  cornerButtons() {
    const playing = this.screen === 'playing';
    this.pauseBtn.hidden = !playing;
    this.zoomBtn.hidden = !playing;
    this.sheetBtn.hidden = !playing || !this.game?.sheet;
  }

  header(title, sub) {
    return h('div', { class: 'head' }, h('span', { html: LOGO_SVG }), h('div', {}, h('h2', {}, title), sub ? h('div', { class: 'sub' }, sub) : null));
  }

  toggleZoom() {
    const vc = this.stage.viewControl;
    if (vc.zoomed) { vc.home(); return; }
    const pts = this.game?.zoomPoints?.() ?? this.table.fitPoints();
    vc.frame(pts, { margin: 0.12 });
  }

  // --- the menu ---
  menu() {
    this.endGame();
    this.table.reset(this.def.menuCards?.() ?? null);
    this.table.plates.hideAll();
    this.table.pillows.colour?.(Object.fromEntries(ROBOTS.slice(0, 5).map((r, k) => [k + 1, r.look.body])));
    const items = this.def.menu(this);
    // A game known by a Chinese name shows it (pinyin, then characters) at the start of the line under its English title; one with
    // several (Tractor) shows them on a line of their own, as the loading screen does
    const name = ({ name: n, chinese }) => h('b', { class: 'aka' }, n, n && chinese ? ' ' : null, chinese ? h('span', { lang: 'zh' }, chinese) : null);
    const aka = GAME.aka ?? [];
    const sub = aka.length
      ? h('span', {}, h('span', { class: 'akas' }, ...aka.flatMap((a, k) => (k ? [' · ', name(a)] : [name(a)]))), this.def.tagline)
      : GAME.pinyin || GAME.chinese ? h('span', {}, name({ name: GAME.pinyin, chinese: GAME.chinese }), ' · ', this.def.tagline) : this.def.tagline;
    const box = h('div', { class: 'box' },
      this.header(GAME.title, sub),
      h('div', { class: 'stack-list' },
        ...items.map((it, i) => h('button', { class: `big${i === 0 ? ' primary' : ''}`, 'data-go': it.id, onclick: it.onClick },
          h('span', {}, h('b', {}, it.title), it.sub ? h('small', {}, it.sub) : null), h('span', { class: 'right' }, it.right ?? '▶'))),
        this.def.room ? h('button', { class: 'big', 'data-go': 'friends', onclick: () => this.friends() },
          h('span', {}, h('b', {}, this.def.race ? 'Race your friends' : 'Play with friends'), h('small', {}, this.def.race ? 'The same deal for everyone, each on their own phone or computer' : 'Each on their own phone or computer, in a room')), h('span', { class: 'right' }, '⇄')) : null,
        h('button', { class: 'big', 'data-go': 'learn', onclick: () => this.learn() },
          h('span', {}, h('b', {}, 'Learn'), h('small', {}, this.def.learnSub ?? 'The rules and strategy, with Pip the coach')), h('span', { class: 'right' }, '?')),
        h('div', { class: 'row' },
          h('button', { class: 'chip-btn', 'data-go': 'settings', onclick: () => this.settings(() => this.menu()) }, 'Settings'),
          h('button', { class: 'chip-btn', 'data-go': 'rules', onclick: () => this.rules(() => this.menu()) }, 'Rules'),
          h('button', { class: 'chip-btn', 'data-go': 'stats', onclick: () => this.stats() }, 'Stats'))),
      linkRow());
    this.show('menu', box);
  }

  /** Play with friends: what a room needs, a new room's settings, and p3p2's panel */
  async friends() {
    try {
      const { openFriends } = await import('./net/friends.js');
      openFriends(this);
    } catch (error) {
      console.error(error);
      toast('That page couldn’t load. Reload to try again.');
    }
  }

  /** The first menu item: the game's Play */
  startPlay() {
    this.def.menu(this)[0].onClick();
  }

  /** Runs a controller until it finishes or you leave, then back to the menu */
  async play(controller) {
    this.endGame();
    this.game = controller;
    this.hidePanel('playing');
    if (loadSettings().hints) await this.loadCoach();
    try {
      await controller.run();
    } catch (error) {
      if (error?.message !== 'stopped') { console.error(error); toast('Something went wrong in that hand. Sorry!'); }
    }
    if (this.game === controller) this.game = null;
    if (this.screen === 'playing' || this.screen === 'paused') this.menu();
  }

  endGame() {
    if (this.game) {
      this.game.leave?.();
      this.game = null;
    }
    this.onHide?.();
    this.onHide = null;
    document.querySelectorAll('.result-card').forEach((el) => el.remove());
    this.actions.hide();
    this.coach?.hide();
    this.table.hand.setEnabled(false);
    this.table.hand.setGlow([]);
    this.table.hand.setDim([]);
  }

  // --- pause ---
  pause() {
    if (this.screen !== 'playing') return;
    this.game?.pause?.();
    this.table.skipShuffle();
    const lesson = !!this.lesson;
    // In a room the table carries on: the room's own items (Deal from my page, This screen is the table, a seat) and the multiplayer panel
    const room = this.game?.mode === 'room';
    const roomItems = room ? [
      ...this.game.pauseItems().map(([label, act, note, go]) => h('button', { class: 'big', 'data-go': go, onclick: () => { this.resume(); act(); } },
        h('span', {}, h('b', {}, label), note ? h('small', {}, note) : null))),
      h('button', { class: 'big', 'data-go': 'panel', onclick: () => { this.resume(); import('./net/boot.js').then((m) => m.getP3P2(this).open()); } },
        h('span', {}, h('b', {}, 'Invite, chat and players'), h('small', {}, 'The multiplayer panel')))
    ] : [];
    this.show('paused', h('div', { class: 'box' },
      this.header('Paused', room ? this.game.pauseSub() : 'The robots will wait.'),
      h('div', { class: 'stack-list' },
        h('button', { class: 'big primary', 'data-go': 'resume', onclick: () => this.resume() }, h('b', {}, 'Resume'), h('span', { class: 'right' }, 'Esc')),
        ...roomItems,
        h('button', { class: 'big', 'data-go': 'settings', onclick: () => this.settings(() => this.pauseAgain()) }, h('b', {}, 'Settings')),
        h('button', { class: 'big', 'data-go': 'rules', onclick: () => this.rules(() => this.pauseAgain()) }, h('b', {}, 'Rules')),
        this.game?.sheet ? h('button', { class: 'big', onclick: () => this.openSheet(() => this.pauseAgain()) }, h('b', {}, 'Score sheet')) : null,
        h('button', { class: 'big', 'data-go': 'leave', onclick: () => this.leaveTable() }, h('b', {}, lesson ? 'Leave the lesson' : room ? 'Leave the room' : this.def.leaveLabel ?? 'Leave the table'))),
      linkRow()));
  }

  pauseAgain() {
    this.screen = 'playing';
    this.pause();
  }

  resume() {
    this.hidePanel('playing');
    this.game?.resume?.();
  }

  leaveTable() {
    const wasLesson = !!this.lesson;
    if (this.lesson) { this.lesson.game?.leave(); this.lesson = null; }
    this.game?.saveForLater?.();
    this.endGame();
    this.table.reset();
    if (wasLesson) this.learn(); else this.menu();
  }

  openSheet(back = null) {
    const sheet = this.game?.sheet?.();
    if (!sheet) return;
    // Opened from the table (the corner button, a result card), the sheet pauses the game, and its Back resumes it whatever else
    // Back does. Opened from the pause screen, Back goes back there, still paused.
    const wasPlaying = this.screen === 'playing';
    if (wasPlaying) this.game?.pause?.();
    this.show('sheet', h('div', { class: 'box wide' }, this.header(sheet.title ?? 'Score sheet', sheet.sub ?? ''), sheet.body,
      h('div', { class: 'row end' }, h('button', { class: 'btn', 'data-go': 'back', onclick: () => {
        if (back) back();
        else this.hidePanel('playing');
        if (wasPlaying || !back) this.game?.resume?.();
      } }, 'Back'))));
  }

  // --- settings, rules, stats ---
  settings(back) {
    const s = loadSettings();
    const choice = (key, options, after, group = null) => h('div', { class: 'row' }, options.map(([value, label]) => h('button', {
      class: 'chip-btn', 'aria-pressed': String((group ? loadSettings()[group][key] : loadSettings()[key]) === value), 'data-setting': `${key}=${value}`,
      onclick: (e) => {
        saveSettings(group ? { [group]: { [key]: value } } : { [key]: value });
        for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
        after?.(value);
      }
    }, label)));
    const level = this.quality.choice;
    const levelRow = h('div', { class: 'row' }, CHOICES.map((c) => h('button', {
      class: 'chip-btn', 'aria-pressed': String(level === c), 'data-quality': c,
      onclick: () => { saveChoice(c); if (c !== level) reloadNote.hidden = false; for (const b of levelRow.children) b.setAttribute('aria-pressed', String(b.dataset.quality === c)); }
    }, c[0].toUpperCase() + c.slice(1))));
    const reloadNote = h('p', { class: 'note', hidden: true }, 'Applies when the page reloads. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); location.reload(); } }, 'Reload now'));
    const res = h('input', { type: 'range', min: 0.6, max: 1, step: 0.05, value: s.resolution, 'aria-label': 'Resolution' });
    res.addEventListener('input', () => {
      saveSettings({ resolution: Number(res.value) });
      this.stage.renderer.setPixelRatio(this.quality.basePixelRatio * Number(res.value));
      this.stage.resize(false);
    });
    const row = (label, control, note = null) => h('div', { class: 'setting' }, h('label', {}, label), control, note ? h('p', { class: 'note span' }, note) : null);
    const hand = this.def.hand ?? {};
    const rules = (this.def.ruleSettings ?? []).map((r) => row(r.label, choice(r.key, r.options, null, 'rules'), r.note));
    // The game's own settings (not rules: they apply at once, through the controller's onSetting(key, value))
    const own = (this.def.settingsRows ?? []).map((r) => row(r.label, choice(r.key, r.options, (v) => this.game?.onSetting?.(r.key, v)), r.note));
    this.show('settings', h('div', { class: 'box wide' },
      this.header('Settings', `Graphics now: ${this.quality.level}${this.quality.choice === 'auto' ? ' (chosen for this device)' : ''}`),
      row('Graphics', levelRow), reloadNote,
      row('Resolution', res),
      this.def.noRobots ? null : row('Robots', choice('difficulty', Object.values(DIFFICULTIES).map((d) => [d.id, d.label]))),
      row('Hints from Pip', choice('hints', [[false, 'Off'], [true, 'On']], (on) => { if (on) this.loadCoach(); else this.coach?.hide(); })),
      row('Speed', choice('speed', [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']])),
      this.def.noShuffle ? null : row('Shuffle', choice('shuffle', [['full', 'Full'], ['quick', 'Quick'], ['off', 'Off']])),
      hand.noLayout ? null : row('Hand layout', choice('handLayout', [['auto', 'Auto'], ['arc', 'Arc'], ['rows', 'Rows'], ...(hand.columns ? [['columns', 'Columns']] : [])], (v) => this.table.hand.setMode(v))),
      hand.noSort ? null : row('Sort my hand', choice('sort', [['rank', 'By rank'], ['suit', 'By suit'], ['none', 'By hand']], (v) => this.table.hand.setSort(v))),
      hand.dim ? row('Dim cards I can’t play', choice('dimUnplayable', [[true, 'On'], [false, 'Off']], () => this.game?.refreshDim?.())) : null,
      row('Four-colour deck', choice('fourColor', [[false, 'Off'], [true, 'On']], (on) => this.table.atlas.setFourColor(on))),
      row('Sound', choice('sound', [[true, 'On'], [false, 'Off']], (on) => this.sound.setEnabled(on))),
      ...own,
      rules.length ? h('h3', {}, 'House rules') : null,
      rules.length ? h('p', { class: 'note' }, 'Rule changes apply from the next match.') : null,
      ...rules,
      h('p', { class: 'note' }, `v.${this.version} · ${this.quality.seen.renderer || 'unknown GPU'}`),
      h('div', { class: 'row end' }, h('button', { class: 'btn', 'data-go': 'done', onclick: back }, 'Done'))));
  }

  rules(back) {
    const page = this.def.rulesPage(this);
    this.show('rules', h('div', { class: 'box wide rules-page' },
      this.header('Rules', page.sub ?? GAME.title),
      ...page.body.map((p) => (typeof p === 'string' ? h('p', {}, p) : p)),
      h('div', { class: 'row end' },
        h('button', { class: 'chip-btn', onclick: () => this.learn() }, 'Lessons'),
        h('button', { class: 'btn', 'data-go': 'back', onclick: back }, 'Back'))));
  }

  stats() {
    const save = loadSave();
    const rows = this.def.statsRows?.(save.stats) ?? [['Played', save.stats.played], ['Won', save.stats.won]];
    this.show('stats', h('div', { class: 'box' },
      this.header('Your stats', 'Kept in this browser'),
      h('div', { class: 'stats-grid' }, ...rows.flatMap(([k, v]) => [h('span', {}, k), h('b', {}, String(v))]),
        h('span', {}, 'Lessons done'), h('b', {}, String(Object.keys(save.lessons).length))),
      h('div', { class: 'row end', style: { marginTop: '12px' } },
        h('button', { class: 'chip-btn', onclick: () => { if (confirm('Clear your stats and lessons? Settings stay.')) { resetSave(); this.menu(); } } }, 'Start over'),
        h('button', { class: 'btn', 'data-go': 'back', onclick: () => this.menu() }, 'Back'))));
  }

  async learn() {
    this.endGame();
    this.show('learn-loading', h('div', { class: 'box' }, h('p', {}, 'Opening the lessons…')));
    try {
      const [{ openLessons }, mod] = await Promise.all([import('./tutorial/engine.js'), this.def.lessons()]);
      await this.loadCoach();
      openLessons(this, mod.LESSONS);
    } catch (error) {
      console.error(error);
      toast('The lessons couldn’t load. Reload the page to try again.');
      this.menu();
    }
  }

  async loadCoach() {
    if (this.coach) return this.coach;
    const { Coach } = await import('./tutorial/coach.js');
    this.coach = new Coach(this);
    return this.coach;
  }

  /** Pip's hint for your turn now: the game's controller works it out */
  adviceFor() {
    return this.game?.advice?.() ?? null;
  }

  /** What the coach must keep clear of, beyond your hand and the plates */
  avoidRects() {
    return this.game?.avoidRects?.() ?? [];
  }

  afterInteractive() {
    this.table.atlas.fillIdle();
    this.def.afterInteractive?.(this);
    // Back into a room after a reload, or Join? for an invite link (nothing at all on an ordinary visit)
    bootNet(this);
  }

  // --- for the play scripts: what's on screen, never another seat's cards ---
  installTestHook(test) {
    if (!test) return;
    const app = this;
    const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
    window.__game = {
      id: GAME.id,
      state: () => {
        const hand = app.table.hand;
        const res = hand.result;
        return {
          screen: app.screen,
          paused: !!app.game?.paused,
          quality: app.quality.level,
          version: app.version,
          interactiveMs: app.interactiveMs,
          frames: app.stage.frames,
          lastFrameMs: app.stage.lastFrameMs,
          idleReady: app.table.atlas.drawn.every(Boolean),
          viewport: { w: app.stage.width, h: app.stage.height },
          hand: res ? {
            mode: res.mode, rows: res.rows, cardH: +res.cardH.toFixed(1), indexPx: +(res.cardH * 0.21).toFixed(1), strip: +res.strip.toFixed(1),
            minStrip: res.minStrip, top: Math.round(res.top), enabled: hand.enabled, cards: hand.rects()
          } : null,
          buttons: [...app.actions.buttons.values()].map((b) => ({ id: b.id, label: b.el.querySelector('.lbl').textContent, sub: b.el.querySelector('small')?.textContent ?? '', disabled: b.el.disabled, rect: rect(b.el) })),
          info: app.actions.el.hidden ? '' : app.actions.info.textContent,
          actionBar: app.actions.el.hidden ? null : app.actions.mode,
          statusLine: app.actions.statusEl.hidden ? null : app.actions.statusEl.textContent,
          plates: app.table.plates.els.map((el, seat) => (el.hidden ? null : { seat, text: el.textContent, rect: rect(el) })).filter(Boolean),
          coach: app.coach && !app.coach.el.hidden ? {
            text: app.coach.el.textContent, rect: rect(app.coach.el), buttons: [...app.coach.el.querySelectorAll('[data-coach-btn],[data-answer]')].map((b) => b.textContent),
            compact: app.coach.el.classList.contains('compact'), page: app.coach.index, history: app.coach.history.length, earlier: app.coach.el.classList.contains('past')
          } : null,
          coachTab: app.coach ? !app.coach.tab.hidden : false,
          result: document.querySelector('.result-card') ? { text: document.querySelector('.result-card').textContent } : null,
          versionRect: rect(document.getElementById('version')),
          cornerRects: [app.pauseBtn, app.zoomBtn, app.sheetBtn, app.coach?.hintBtn].filter((b) => b && !b.hidden).map(rect),
          game: app.game?.visible?.() ?? null,
          lesson: app.lesson?.visible?.() ?? null,
          stats: loadSave().stats
        };
      },
      /** In a room: what this page recorded since the last call (updates received, its hand at each ruling, what it dealt), or null */
      net: () => app.game?.takeTest?.() ?? null,
      /** In a room: submits an op to the room's log as this page, as a page altered in its developer tools could (mp's forged result) */
      tamper: (op) => app.game?.room?.log.submit(op) ?? false,
            /** Pip's bubble and the boxes of the cards on screen it keeps clear of (coach.js), or null before Pip has loaded */
      pip: () => app.coach?.boxes() ?? null,
      /** Why Pip folded: each spot's worst cover */
      pipSpots: () => app.coach?.explain() ?? null,
      /** A point to click on card `c` in your hand (CSS px), or null */
      handPoint: (c) => app.table.hand.tapPoint(c),
      /** A table card's screen rectangle (for cards the game shows face up on the table) */
      tableRect: (c) => app.table.cardRect(c),
      /** A point to tap on a table card: the game's own (on the visible strip of an overlapped card), else the card's centre */
      tablePoint: (c) => app.game?.tablePoint?.(c) ?? app.table.cardRect(c),
      memory: () => {
        const info = app.stage.renderer.info;
        const t = app.table.atlas.texture;
        const img = t?.image;
        const atlasMB = img ? (img.width * img.height * (img.depth ?? 1) * 4 * 1.33) / 1048576 : 0;
        return { textures: info.memory.textures, geometries: info.memory.geometries, calls: info.render.calls, triangles: info.render.triangles, atlasMB: +atlasMB.toFixed(1),
          heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
      },
      grab: () => {
        app.stage.renderer.render(app.stage.scene, app.stage.camera);
        return app.stage.canvas.toDataURL('image/jpeg', 0.7);
      },
      fast: (on = true) => { if (app.game) app.game.fast = on; },
      settings: (patch) => { saveSettings(patch); app.applyHandSettings(); },
      single: SINGLE
    };
  }
}

export { YOU };
