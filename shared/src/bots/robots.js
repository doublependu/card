// The six robots from poker, at every game (Decision 7). Their personalities are parameters each game's robots read, so the same robot
// feels the same everywhere:
//   bold      0-1, how readily it spends power (bombs, high cards, trumps) rather than holding it
//   patient   0-1, how long it keeps control cards for the right moment
//   tricky    0-1, how often it does something unexpected (a bluff, an odd lead, an underlead)
//   careful   0-1, how hard it works to stop an opponent who is close to winning
//   bidder    0-1, how high it bids or how readily it takes on a contract (Dou Dizhu, Bridge)
// `look.body` colours the robot's name plate and floor cushion. Pure: runs in Node.

export const ROBOTS = [
  { id: 'rivet', name: 'Rivet', style: 'Solid and steady', bold: 0.5, patient: 0.75, tricky: 0.1, careful: 0.8, bidder: 0.5, look: { body: '#7c8a99', trim: '#c9d3dc', eyes: '#5ee0ff' } },
  { id: 'sprocket', name: 'Sprocket', style: 'Pushy: plays big early', bold: 0.85, patient: 0.3, tricky: 0.3, careful: 0.5, bidder: 0.8, look: { body: '#c2572e', trim: '#f0b27a', eyes: '#ffe066' } },
  { id: 'dialup', name: 'Dial-Up', style: 'Easy-going, a little slow', bold: 0.3, patient: 0.4, tricky: 0.05, careful: 0.3, bidder: 0.35, look: { body: '#4f7a5a', trim: '#a9d6b0', eyes: '#9dff7a' } },
  { id: 'gasket', name: 'Gasket', style: 'Holds everything back', bold: 0.2, patient: 0.95, tricky: 0.05, careful: 0.7, bidder: 0.3, look: { body: '#4b4f6b', trim: '#9ea3c7', eyes: '#ff7a7a' } },
  { id: 'widget', name: 'Widget', style: 'Tricky and patient', bold: 0.5, patient: 0.7, tricky: 0.6, careful: 0.6, bidder: 0.55, look: { body: '#8a5aa8', trim: '#d6b3ea', eyes: '#7affd9' } },
  { id: 'volt', name: 'Volt', style: 'Wild: spends power freely', bold: 0.95, patient: 0.15, tricky: 0.5, careful: 0.4, bidder: 0.9, look: { body: '#d9b51f', trim: '#fff1a6', eyes: '#ff4fd8' } }
];

/** You: the colour of your cushion and plate */
export const YOU = { id: 'you', name: 'You', style: '', look: { body: '#2f8f4e', trim: '#ffd23f', eyes: '#ffd23f' } };

/** Pip the coach (the lessons' voice), and its style for hints: the Hard robot's choices */
export const COACH = { id: 'pip', name: 'Pip', style: 'Your coach', bold: 0.55, patient: 0.6, tricky: 0, careful: 0.8, bidder: 0.5, look: { body: '#2f8f4e', trim: '#ffd23f', eyes: '#ffd23f' } };

export const robotById = (id) => ROBOTS.find((r) => r.id === id) ?? (id === COACH.id ? COACH : null);

/**
 * How many mistakes they make, for every game:
 *   mistakes  chance of a deliberately second-best choice at a decision
 *   memory    share of played cards remembered (Easy forgets; Hard remembers every card)
 *   search    iterations for determinized search near the end of a hand (0: none). Counted in iterations, not milliseconds, so the same
 *             seed plays the same game however busy the computer is; sized to fit 150 ms on a phone.
 *   partner   in team games your robot partner plays one notch better than the opponents on Easy and Normal (Decision 7)
 */
export const DIFFICULTIES = {
  easy: { id: 'easy', label: 'Easy', mistakes: 0.28, memory: 0.35, search: 0 },
  normal: { id: 'normal', label: 'Normal', mistakes: 0.07, memory: 0.85, search: 0 },
  hard: { id: 'hard', label: 'Hard', mistakes: 0, memory: 1, search: 400 }
};

export const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];

/** The difficulty your partner plays at: one notch up on Easy and Normal */
export const partnerLevel = (level) => (level === 'easy' ? 'normal' : level === 'normal' ? 'hard' : 'hard');

/** Robots for seats 1..n-1, in a fixed order per seed so a seeded game always seats the same faces */
export function seatRobots(n, rng = null) {
  const pool = ROBOTS.slice();
  if (rng) {
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rng() % (i + 1);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
  }
  return [YOU, ...pool.slice(0, n - 1)];
}
