// The lesson engine. A lesson is a short async script (each game's lessons.js) run against that game's own controller in lesson mode:
// set the table, stack the deck, let robots play scripted moves, ask for a move, glow cards, have Pip say something. Every game's rules
// play the hand as they would anywhere else.
//
//   export const LESSONS = [{ id: 'match', title: 'Matching', sub: 'Rank or suit', run: async (lesson) => { … } }]
//   lesson.say(text) / lesson.ask(text, options) / lesson.glow(cards) / lesson.done()
// The game's controller gives the lesson its table (lesson.game), with stacked deals and scripted robots (Controller.script).

import { h, toast } from '../ui/dom.js';
import { Stopped } from '../game/controller.js';
import { loadSave, markLesson } from '../save.js';

export class Lesson {
  constructor(app, def) {
    this.app = app;
    this.def = def;
    this.coach = app.coach;
    this.game = null; // set by the lesson script when it makes a controller
  }

  check() {
    if (this.app.lesson !== this) throw new Stopped();
    this.game?.check();
  }

  async say(text, opts) {
    this.check();
    const r = await this.coach.say(text, opts);
    this.check();
    return r;
  }

  /** `opts.right`: the right answer, for when Pip pages back to the question */
  async ask(text, options, opts) {
    this.check();
    const r = await this.coach.ask(text, options, opts);
    this.check();
    return r;
  }

  /** Asks a question until the right answer is chosen; `explain[i]` is what Pip says for each wrong answer */
  async quiz(text, options, right, explain = []) {
    for (;;) {
      const i = await this.ask(text, options, { right });
      if (i === right) { this.coach.hideBubble(); return; }
      await this.say(explain[i] ?? 'Not quite. Try again.', { buttons: [['Try again', true]] });
    }
  }

  glow(cards) {
    this.app.table.hand.setGlow(cards.filter((c) => this.app.table.hand.cards.includes(c)));
    this.app.table.glow(cards.filter((c) => !this.app.table.hand.cards.includes(c)));
  }

  unglow() {
    this.app.table.hand.setGlow([]);
    this.app.table.glow([]);
  }

  /** What the play scripts see */
  visible() {
    return { id: this.def.id, title: this.def.title, step: this.step ?? 0 };
  }
}

/** The Learn screen: the lessons with ticks for those done; picking one runs it */
export function openLessons(app, lessons, { title = 'Learn', sub = 'Short lessons with Pip, on real hands' } = {}) {
  const done = loadSave().lessons;
  app.table.reset();
  app.table.plates.hideAll();
  const groups = lessons.groups ?? [{ title: null, list: lessons.list ?? lessons }];
  app.show('learn', h('div', { class: 'box wide' },
    app.header(title, sub),
    ...groups.map((g) => h('div', {},
      g.title ? h('h3', {}, g.title) : null,
      h('div', { class: 'stack-list' }, g.list.map((l, i) => h('button', { class: 'big', 'data-lesson': l.id, onclick: () => runLesson(app, l, lessons) },
        h('span', {}, h('b', {}, `${i + 1}. ${l.title}`), h('small', {}, l.sub ?? '')), h('span', { class: 'right' }, done[l.id] ? '✓' : '▶')))))),
    h('div', { class: 'row end' }, h('button', { class: 'chip-btn', onclick: () => app.menu() }, 'Back'))));
}

export async function runLesson(app, def, lessons) {
  app.endGame();
  const lesson = new Lesson(app, def);
  app.lesson = lesson;
  app.hidePanel('playing');
  const coach = await app.loadCoach();
  coach.always = true;
  coach.startLesson();
  try {
    await def.run(lesson);
    markLesson(def.id);
    app.sound.play('win');
    const all = lessons.list ?? lessons.groups?.flatMap((g) => g.list) ?? lessons;
    const next = all[all.indexOf(def) + 1];
    const i = await coach.say(next ? `Lesson done! Next: ${next.title}.` : 'Lesson done! That’s the last one: you’re ready to play.', { buttons: next ? [['Lessons', false], ['Next lesson', true]] : [['Lessons', false], ['Play', true]] });
    if (app.lesson !== lesson) return;
    endLesson(app, lesson);
    if (i === 1 && next) return runLesson(app, next, lessons);
    if (i === 1) return app.startPlay();
    app.learn();
  } catch (error) {
    if (!(error instanceof Stopped)) {
      console.error(error);
      toast('That lesson hit a snag. Sorry!');
    }
    if (app.lesson === lesson) {
      endLesson(app, lesson);
      app.learn();
    }
  }
}

function endLesson(app, lesson) {
  lesson.game?.leave();
  app.lesson = null;
  app.game = null;
  app.coach.always = false;
  app.coach.override = null;
  app.coach.hide();
  app.actions.hide();
}
