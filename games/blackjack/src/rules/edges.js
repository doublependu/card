// The house edge against basic strategy for each set of rules the Settings offer, worked out by the calculator (rules/strategy.js) and
// baked here by tools/bake-edges.mjs, so the menu can show it at once. tests/strategy.test.mjs checks every value against the calculator.

/** Every set of rules the Settings offer: the shoe, soft 17, surrender, the peek */
export const RULE_SETS = [1, 2].flatMap((decks) => [false, true].flatMap((h17) => [false, true].flatMap((surrender) =>
  [true, false].map((peek) => ({ decks, h17, surrender, peek })))));

/** A rule set's key in EDGES: "d2_s17_nr_peek" */
export const edgeKey = (r) => `d${r.decks}_${r.h17 ? 'h17' : 's17'}_${r.surrender ? 'ls' : 'nr'}_${r.peek ? 'peek' : 'enhc'}`;

export const EDGES = {
  d1_s17_nr_peek: -0.0012623796158308597,
  d1_s17_nr_enhc: -0.0003434769328937234,
  d1_s17_ls_peek: -0.0013999813714692221,
  d1_s17_ls_enhc: -0.00048028068901489687,
  d1_h17_nr_peek: 0.0008790810394156461,
  d1_h17_nr_enhc: 0.0018637034369025534,
  d1_h17_ls_peek: 0.0005533367105098943,
  d1_h17_ls_enhc: 0.0015506123732839823,
  d2_s17_nr_peek: 0.0023204028289281887,
  d2_s17_nr_enhc: 0.003306450418519728,
  d2_s17_ls_peek: 0.0018601976982584793,
  d2_s17_ls_enhc: 0.0028123958781013625,
  d2_h17_nr_peek: 0.004448706060620442,
  d2_h17_nr_enhc: 0.005488595463956931,
  d2_h17_ls_peek: 0.0038173115674512946,
  d2_h17_ls_enhc: 0.0048260070706375256
};

/** The house edge for these rules (positive: the player loses that much a hand), or null for rules not baked */
export const edgeFor = (r) => EDGES[edgeKey(r)] ?? null;
