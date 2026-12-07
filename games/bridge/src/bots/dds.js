// A double-dummy solver: with every hand known, how many of the tricks left can a side take with best play by all four players? Pure
// JavaScript: alpha-beta in its null-window form ("can this side take at least t tricks?"), searched a card at a time, with
//   - a transposition table at the start of each trick, with partition search: a result is stored with only the cards that mattered to
//     it (the ranks that won tricks against other cards of their suit, in relative rank, so an ace and a king that are the top two cards
//     left are the same whatever was played), the rest stored as suit lengths, so one entry answers many positions;
//   - equal cards searched once (a K and Q in one hand, with nothing between them left in other hands);
//   - quick tricks: winners the hand on lead can cash at once end a search early either way;
//   - moves ordered so the likely best come first (cash winners, second hand low, third hand high, win cheaply, ruff, discard low).
// Work is counted in nodes, never time, so the same question always gets the same answer; past the budget it throws BUDGET.
//
//   solve({ hands, trump, leader, trick }, { side, budget }) → tricks `side` takes of those left (the current trick included)
//   moveValues(position, { budget }) → [{ card, tricks }] for each card the player to move may play (tricks for that player's side)
// hands: [[card ids] × 4] still held; trump 0-3 or 4 for notrumps; trick: [{ seat, card }] already played to the trick in progress.

export const BUDGET = { budget: true };

const H = new Int32Array(16); // seat * 4 + suit → 13-bit rank mask
const tSeat = new Int32Array(4), tSuit = new Int32Array(4), tRank = new Int32Array(4);
let trump = 4, maxSide = 0, nodes = 0, limit = Infinity;

// Transposition table with partition search: buckets by (suit lengths of each hand, leader), each slot holding how many of the top cards
// of each suit mattered (k), their owners in order (pat), and a bound on the max side's tricks from there: a lower bound (type 1) from a
// search that succeeded, an upper bound (type 2) from one that failed.
const NB_BITS = 16, NB = 1 << NB_BITS, SLOTS = 4, TT_SIZE = NB * SLOTS;
const A0 = new Int32Array(TT_SIZE), A1 = new Int32Array(TT_SIZE), LD = new Int8Array(TT_SIZE).fill(-1), KP = new Uint16Array(TT_SIZE);
const PAT = new Int32Array(TT_SIZE * 4), BND = new Int8Array(TT_SIZE), TY = new Int8Array(TT_SIZE), NEXT = new Uint8Array(NB);
let ttTrump = -1, ttSide = -1;

function ttClear() { LD.fill(-1); HISTORY.fill(0); }

// Relevance: per search depth, per suit, the lowest rank that mattered below (13: none, only lengths)
const REL = new Int8Array(56 * 4);
const QREL = new Int8Array(4);
let runLow = 13;

const popcount = (x) => { x -= (x >>> 1) & 0x55555555; x = (x & 0x33333333) + ((x >>> 2) & 0x33333333); return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
const highBit = (x) => 31 - Math.clz32(x);
const lowBit = (x) => 31 - Math.clz32(x & -x);

const keys = new Int32Array(4);
function makeKey() {
  for (let s = 0; s < 4; s++) {
    let k = 1;
    const all = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
    for (let r = 12; r >= 0; r--) {
      const b = 1 << r;
      if (!(all & b)) continue;
      const owner = H[s] & b ? 0 : H[4 + s] & b ? 1 : H[8 + s] & b ? 2 : 3;
      k = k * 4 + owner;
    }
    keys[s] = k;
  }
}
const lens = new Int32Array(4); // remaining cards per suit, all hands
let agg0 = 0, agg1 = 0;
function makeAgg() {
  agg0 = 0; agg1 = 0;
  for (let s = 0; s < 4; s++) {
    agg0 = (agg0 << 4) | popcount(H[s]); agg0 = (agg0 << 4) | popcount(H[4 + s]);
    agg1 = (agg1 << 4) | popcount(H[8 + s]); agg1 = (agg1 << 4) | popcount(H[12 + s]);
    lens[s] = popcount(H[s] | H[4 + s] | H[8 + s] | H[12 + s]);
  }
}
const bucketOf = (leader) => {
  let h = Math.imul(agg0 ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ agg1 ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h + leader * 0x3779b9) & (NB - 1));
};

/** The rank of the k-th highest card left in suit s (13 for k = 0) */
function kthRank(s, k) {
  if (!k) return 13;
  const all = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
  for (let r = 12; r >= 0; r--) if (all & (1 << r) && --k === 0) return r;
  return 0;
}

/** The winner (index into the trick, 0-3) of the first n cards */
function winnerIndex(n) {
  let w = 0;
  for (let i = 1; i < n; i++) {
    if (tSuit[i] === tSuit[w]) { if (tRank[i] > tRank[w]) w = i; } else if (tSuit[i] === trump) w = i;
  }
  return w;
}

/** Tricks the hand on lead can take at once with its top cards (safe against ruffs), at most `left` */
function quickTricks(leader, left) {
  const lho = (leader + 1) & 3, rho = (leader + 3) & 3;
  let total = 0;
  let sideSuitsSafe = true;
  if (trump !== 4) {
    const oppTrumps = Math.max(popcount(H[lho * 4 + trump]), popcount(H[rho * 4 + trump]));
    if (oppTrumps > 0) {
      const run = topRun(leader, trump);
      if (run) QREL[trump] = Math.min(QREL[trump], runLow);
      if (run >= oppTrumps) total += cashable(leader, trump, lho, rho);
      else { total += run; sideSuitsSafe = false; }
    } else total += cashable(leader, trump, lho, rho);
  }
  for (let s = 0; s < 4; s++) {
    if (s === trump) continue;
    if (sideSuitsSafe) total += cashable(leader, s, lho, rho);
    else {
      const run = topRun(leader, s);
      if (run) QREL[s] = Math.min(QREL[s], runLow);
      total += Math.min(run, popcount(H[lho * 4 + s]), popcount(H[rho * 4 + s]));
    }
    if (total >= left) return left;
  }
  return Math.min(total, left);
}

/** Quick tricks after leading a small card to partner's top card in some suit (safe from a ruff on the way) */
function viaPartner(leader, left) {
  const pard = (leader + 2) & 3, lho = (leader + 1) & 3, rho = (leader + 3) & 3;
  const oppTrumps = trump !== 4 && (H[lho * 4 + trump] || H[rho * 4 + trump]);
  for (let s = 0; s < 4; s++) {
    const mine = H[leader * 4 + s], theirs = H[pard * 4 + s];
    if (!mine || !theirs) continue;
    const all = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
    if (!(theirs & (1 << highBit(all)))) continue;
    if (oppTrumps && s !== trump && (!H[lho * 4 + s] || !H[rho * 4 + s])) continue;
    QREL[s] = Math.min(QREL[s], highBit(all));
    return quickTricks(pard, left);
  }
  return 0;
}

/** How many of the top cards left in suit s the hand holds, in an unbroken run from the top */
function topRun(seat, s) {
  const mine = H[seat * 4 + s];
  if (!mine) return 0;
  const all = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
  let run = 0;
  runLow = 13;
  for (let r = 12; r >= 0; r--) {
    const b = 1 << r;
    if (!(all & b)) continue;
    if (mine & b) { run++; runLow = r; } else break;
  }
  return run;
}

/** Winners in suit s cashable from the top at notrumps: the top run, or the whole suit once the opponents can't follow */
function cashable(seat, s, lho, rho) {
  const run = topRun(seat, s);
  if (!run) return 0;
  QREL[s] = Math.min(QREL[s], runLow);
  const opp = Math.max(popcount(H[lho * 4 + s]), popcount(H[rho * 4 + s]));
  return run >= opp ? popcount(H[seat * 4 + s]) : run;
}

// Move lists per depth: up to 13 candidates each (52 cards deep)
const MOVES = Array.from({ length: 56 }, () => new Int32Array(14));
const SCORES = Array.from({ length: 56 }, () => new Float64Array(14));
const TOPS = Array.from({ length: 56 }, () => new Int32Array(14));

/** Fills MOVES[depth] with one card (suit * 16 + rank) per group of equals the seat may play, best-looking first; returns the count */
function genMoves(depth, seat, pos, leader) {
  const mv = MOVES[depth], sc = SCORES[depth], tops = TOPS[depth];
  let n = 0;
  const led = pos ? tSuit[0] : -1;
  const follow = pos && H[seat * 4 + led] ? led : -1;
  const side = seat & 1;
  let w = -1, partnerWins = false;
  if (pos) { w = winnerIndex(pos); partnerWins = (tSeat[w] & 1) === side; }
  for (let s = 0; s < 4; s++) {
    if (follow >= 0 && s !== follow) continue;
    const mine = H[seat * 4 + s];
    if (!mine) continue;
    // Cards of this suit held by others, or on the table in this trick: they separate my cards into groups
    let others = (H[s] | H[4 + s] | H[8 + s] | H[12 + s]) & ~mine;
    for (let i = 0; i < pos; i++) if (tSuit[i] === s) others |= 1 << tRank[i];
    const len = popcount(mine);
    const first = n;
    let prev = -1;
    for (let r = 12; r >= 0; r--) {
      if (!(mine & (1 << r))) continue;
      // Same group as the previous (higher) card of mine if nothing lies between; the group's card is its lowest, TOPS its highest
      if (prev >= 0 && !(others & (((1 << prev) - 1) & ~((1 << (r + 1)) - 1)))) { mv[n - 1] = s * 16 + r; prev = r; continue; }
      mv[n] = s * 16 + r;
      tops[n] = r;
      n++;
      prev = r;
    }
    for (let i = first; i < n; i++) sc[i] = scoreMove(seat, pos, s, mv[i] & 15, tops[i], len, others, w, partnerWins, follow, leader);
  }
  // Insertion sort, best first
  for (let i = 1; i < n; i++) {
    const m = mv[i], x = sc[i], t = tops[i];
    let j = i - 1;
    while (j >= 0 && sc[j] < x) { mv[j + 1] = mv[j]; sc[j + 1] = sc[j]; tops[j + 1] = tops[j]; j--; }
    mv[j + 1] = m; sc[j + 1] = x; tops[j + 1] = t;
  }
  return n;
}

// History: moves that cut the search off before, tried earlier next time (a tie-break on top of the rules of thumb)
const HISTORY = new Float64Array(4 * 64);

function scoreMove(seat, pos, s, r, top, len, others, w, partnerWins, follow, leader) {
  const higherOthers = others >>> (top + 1);
  const isTop = higherOthers === 0;
  const hist = HISTORY[seat * 64 + s * 16 + r] * 1e-7;
  if (pos === 0) {
    const lho = (seat + 1) & 3, rho = (seat + 3) & 3, pard = (seat + 2) & 3;
    let x = len * 0.5 + hist;
    const ruffable = trump !== 4 && s !== trump && ((!H[lho * 4 + s] && H[lho * 4 + trump]) || (!H[rho * 4 + s] && H[rho * 4 + trump]));
    if (isTop) x += ruffable ? -20 : 40 + (s === trump ? 5 : 0);
    else {
      const all = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
      const best = highBit(all);
      if (H[pard * 4 + s] & (1 << best)) x += 25 - r;
      else {
        x += -r * 0.5;
        // Leading away from an honour into the hand behind it costs
        if (top >= 9 && !isTop) x -= 8;
      }
      if (ruffable) x -= 30;
    }
    if (trump !== 4 && s !== trump && !H[pard * 4 + s] && H[pard * 4 + trump] && (H[lho * 4 + s] || !H[lho * 4 + trump])) x += 18;
    return x;
  }
  if (follow >= 0) {
    const curBeats = tSuit[w] === s && top > tRank[w];
    if (pos === 3) {
      if (partnerWins) return -r + hist;
      return (curBeats ? 60 : 0) - r + hist;
    }
    // Cards still to come in this suit from the player after me
    const nextSeat = (seat + 1) & 3;
    const nextMask = H[nextSeat * 4 + s];
    const nextVoidRuffs = !nextMask && trump !== 4 && s !== trump && H[nextSeat * 4 + trump];
    if (pos === 2) {
      if (partnerWins) {
        const pr = tRank[w];
        const safe = tSuit[w] === s && !(nextMask >>> (pr + 1)) && !nextVoidRuffs;
        if (safe || tSuit[w] === trump && s !== trump) return -r + hist;
      }
      if (curBeats) {
        const sure = !(nextMask >>> (top + 1)) && !nextVoidRuffs;
        return (sure ? 70 : 45) - r + hist;
      }
      return -r + hist;
    }
    // Second hand: low, but cover or win when it's sure
    if (curBeats) {
      const sure = isTop && !nextVoidRuffs;
      return (sure ? 30 : 5) - r + hist;
    }
    return 10 - r + hist;
  }
  // Can't follow: ruff or discard
  if (s === trump) {
    const overTrump = tSuit[w] !== trump || top > tRank[w];
    if (partnerWins) return -50 - r + hist;
    return overTrump ? 70 - r + hist : -40 - r + hist;
  }
  return 10 - r + len * 0.5 - (isTop ? 8 : 0) + hist;
}

const SAVE = new Int32Array(56 * 8), KS = new Int32Array(4), KK = new Int32Array(4), LL = new Int32Array(4);

function setRel(R, a, b, c, d) { REL[R] = a; REL[R + 1] = b; REL[R + 2] = c; REL[R + 3] = d; }

/** Which rank of a finished trick mattered: the winner's, if it beat another card of its suit. Updates REL at R. */
function trickRel(R, w) {
  const ws = tSuit[w];
  for (let i = 0; i < 4; i++) {
    if (i !== w && tSuit[i] === ws) { if (tRank[w] < REL[R + ws]) REL[R + ws] = tRank[w]; return; }
  }
}

/**
 * Can the max side take at least `target` tricks in all from here? maxWon: tricks it has in this search so far; left: tricks left.
 * Leaves in REL[depth] the ranks the answer depended on.
 */
function search(depth, pos, leader, maxWon, left, target) {
  if (++nodes > limit) throw BUDGET;
  const R = depth * 4;
  if (pos !== 0) return play(depth, pos, leader, maxWon, left, target);
  if (maxWon >= target || maxWon + left < target) { setRel(R, 13, 13, 13, 13); return maxWon >= target; }
  if (left === 1) {
    for (let k = 0; k < 4; k++) {
      const seat = (leader + k) & 3;
      for (let s = 0; s < 4; s++) { const m = H[seat * 4 + s]; if (m) { tSeat[k] = seat; tSuit[k] = s; tRank[k] = lowBit(m); break; } }
    }
    const wi = winnerIndex(4);
    setRel(R, 13, 13, 13, 13);
    trickRel(R, wi);
    return maxWon + ((tSeat[wi] & 1) === maxSide ? 1 : 0) >= target;
  }
  makeKey();
  makeAgg();
  const b = bucketOf(leader);
  const base = b * SLOTS;
  for (let j = base; j < base + SLOTS; j++) {
    if (LD[j] !== leader || A0[j] !== agg0 || A1[j] !== agg1) continue;
    const kp = KP[j];
    let match = true;
    for (let s = 0; s < 4; s++) {
      const k = (kp >> (4 * s)) & 15;
      if ((keys[s] >>> (2 * (lens[s] - k))) !== PAT[j * 4 + s]) { match = false; break; }
    }
    if (!match) continue;
    if ((TY[j] === 1 && maxWon + BND[j] >= target) || (TY[j] === 2 && maxWon + BND[j] < target)) {
      setRel(R, kthRank(0, kp & 15), kthRank(1, (kp >> 4) & 15), kthRank(2, (kp >> 8) & 15), kthRank(3, (kp >> 12) & 15));
      return TY[j] === 1;
    }
  }
  QREL[0] = QREL[1] = QREL[2] = QREL[3] = 13;
  const q = Math.max(quickTricks(leader, left), viaPartner(leader, left));
  if ((leader & 1) === maxSide ? maxWon + q >= target : maxWon + left - q < target) {
    setRel(R, QREL[0], QREL[1], QREL[2], QREL[3]);
    return (leader & 1) === maxSide;
  }
  // Later tricks: the hand holding the top trumps takes that many tricks whatever happens
  if (trump !== 4) {
    const all = H[trump] | H[4 + trump] | H[8 + trump] | H[12 + trump];
    if (all) {
      const top = 1 << highBit(all);
      const holder = H[trump] & top ? 0 : H[4 + trump] & top ? 1 : H[8 + trump] & top ? 2 : 3;
      const run = topRun(holder, trump);
      if ((holder & 1) === maxSide ? maxWon + run >= target : maxWon + left - run < target) {
        setRel(R, 13, 13, 13, 13);
        REL[R + trump] = runLow;
        return (holder & 1) === maxSide;
      }
    }
  }
  const S = depth * 8;
  SAVE[S] = keys[0]; SAVE[S + 1] = keys[1]; SAVE[S + 2] = keys[2]; SAVE[S + 3] = keys[3];
  SAVE[S + 4] = lens[0]; SAVE[S + 5] = lens[1]; SAVE[S + 6] = lens[2]; SAVE[S + 7] = lens[3];
  const g0 = agg0, g1 = agg1;
  const result = play(depth, 0, leader, maxWon, left, target);
  // Store it with only the top cards that mattered, as counts of the top cards left in each suit
  const ks = KS, kk = KK, ll = LL;
  let kp = 0;
  for (let s = 0; s < 4; s++) {
    const all = H[s] | H[4 + s] | H[8 + s] | H[12 + s];
    const thr = REL[R + s];
    ks[s] = thr >= 13 ? 0 : popcount(all >>> thr);
    kk[s] = SAVE[S + s];
    ll[s] = SAVE[S + 4 + s];
    kp |= ks[s] << (4 * s);
  }
  const type = result ? 1 : 2;
  const bound = result ? target - maxWon : target - maxWon - 1;
  let slot = -1;
  for (let j = base; j < base + SLOTS; j++) {
    if (LD[j] === leader && A0[j] === g0 && A1[j] === g1 && KP[j] === kp && TY[j] === type) {
      let same = true;
      for (let s = 0; s < 4; s++) if (PAT[j * 4 + s] !== (kk[s] >>> (2 * (ll[s] - ks[s])))) { same = false; break; }
      if (same) { slot = j; break; }
    }
  }
  if (slot < 0) { slot = base + NEXT[b]; NEXT[b] = (NEXT[b] + 1) % SLOTS; }
  else if (type === 1 ? BND[slot] >= bound : BND[slot] <= bound) return result;
  LD[slot] = leader; A0[slot] = g0; A1[slot] = g1; KP[slot] = kp; TY[slot] = type; BND[slot] = bound;
  for (let s = 0; s < 4; s++) PAT[slot * 4 + s] = kk[s] >>> (2 * (ll[s] - ks[s]));
  return result;
}

function play(depth, pos, leader, maxWon, left, target) {
  const seat = (leader + pos) & 3;
  const maxNode = (seat & 1) === maxSide;
  const n = genMoves(depth, seat, pos, leader);
  const mv = MOVES[depth];
  const tops = TOPS[depth];
  const R = depth * 4, C = R + 4;
  let a0 = 13, a1 = 13, a2 = 13, a3 = 13;
  for (let i = 0; i < n; i++) {
    const m = mv[i], s = m >> 4, r = m & 15, b = 1 << r;
    // A group of equal cards was searched as one: if the ranks that mattered below cut through the group, the equality (nothing between
    // them left elsewhere) holds only where the cards from its lowest up are where they are, so its lowest card matters too
    const grouped = tops[i] !== r;
    H[seat * 4 + s] &= ~b;
    tSeat[pos] = seat; tSuit[pos] = s; tRank[pos] = r;
    let res;
    if (pos < 3) res = search(depth + 1, pos + 1, leader, maxWon, left, target);
    else {
      const wi = winnerIndex(4);
      const w = tSeat[wi];
      // The next trick's search overwrites tSeat etc., so keep this trick's cards to restore afterwards
      const s0 = tSeat[0], s1 = tSeat[1], s2 = tSeat[2], s3 = tSeat[3], u0 = tSuit[0], u1 = tSuit[1], u2 = tSuit[2], u3 = tSuit[3];
      const r0 = tRank[0], r1 = tRank[1], r2 = tRank[2], r3 = tRank[3];
      res = search(depth + 1, 0, w, maxWon + ((w & 1) === maxSide ? 1 : 0), left - 1, target);
      tSeat[0] = s0; tSeat[1] = s1; tSeat[2] = s2; tSeat[3] = s3; tSuit[0] = u0; tSuit[1] = u1; tSuit[2] = u2; tSuit[3] = u3;
      tRank[0] = r0; tRank[1] = r1; tRank[2] = r2; tRank[3] = r3;
      trickRel(C, wi);
    }
    H[seat * 4 + s] |= b;
    if (grouped && r < REL[C + s] && tops[i] >= REL[C + s]) REL[C + s] = r;
    if (maxNode ? res : !res) {
      if (i > 0) HISTORY[seat * 64 + s * 16 + r] += left * left;
      setRel(R, REL[C], REL[C + 1], REL[C + 2], REL[C + 3]);
      return res;
    }
    if (REL[C] < a0) a0 = REL[C];
    if (REL[C + 1] < a1) a1 = REL[C + 1];
    if (REL[C + 2] < a2) a2 = REL[C + 2];
    if (REL[C + 3] < a3) a3 = REL[C + 3];
  }
  setRel(R, a0, a1, a2, a3);
  return !maxNode;
}

// --- set-up and the public calls ---

const suitOf = (c) => c & 3;
const rankOf = (c) => (c % 54) >> 2;

let rootPos = 0, rootLeader = 0, rootLeft = 13;

function setup({ hands, trump: t, leader, trick = [] }, side) {
  if (t !== ttTrump || side !== ttSide) { ttClear(); ttTrump = t; ttSide = side; }
  trump = t;
  maxSide = side;
  H.fill(0);
  for (let seat = 0; seat < 4; seat++) for (const c of hands[seat]) H[seat * 4 + suitOf(c)] |= 1 << rankOf(c);
  rootPos = trick.length;
  rootLeader = trick.length ? trick[0].seat : leader;
  trick.forEach((p, i) => { tSeat[i] = p.seat; tSuit[i] = suitOf(p.card); tRank[i] = rankOf(p.card); });
  const held = hands.reduce((a, h) => a + h.length, 0) + trick.length;
  rootLeft = Math.ceil(held / 4);
}

function test(target) {
  return search(0, rootPos, rootLeader, 0, rootLeft, target);
}

/** The exact number of tricks between lo and hi, by bisection on null-window tests */
function exact(lo, hi, t = test) {
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t(mid)) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Tricks `side` takes of those left, with best play all round (throws BUDGET past `budget` nodes) */
export function solve(position, { side, budget = Infinity } = {}) {
  setup(position, side);
  nodes = 0;
  limit = budget;
  return exact(0, rootLeft);
}

/** Nodes the last call searched */
export const lastNodes = () => nodes;

/**
 * The value of each card the player to move may play: tricks for that player's side of those left, with best play after it.
 * Equal cards get the same value. Returns [{ card, tricks }] (throws BUDGET past `budget` nodes).
 */
export function moveValues(position, { budget = Infinity, cards = null } = {}) {
  const seat = position.trick.length ? (position.trick[0].seat + position.trick.length) & 3 : position.leader;
  const side = seat & 1;
  setup(position, side);
  nodes = 0;
  limit = budget;
  const best = exact(0, rootLeft);
  const depth = 0;
  const n = genMoves(depth, seat, rootPos, rootLeader);
  const reps = Array.from(MOVES[depth].subarray(0, n));
  TOPS[55].set(TOPS[depth]);
  const values = new Map();
  for (const m of reps) {
    const s = m >> 4, r = m & 15;
    const tryCard = (target) => {
      const b = 1 << r;
      H[seat * 4 + s] &= ~b;
      tSeat[rootPos] = seat; tSuit[rootPos] = s; tRank[rootPos] = r;
      let res;
      if (rootPos < 3) res = search(1, rootPos + 1, rootLeader, 0, rootLeft, target);
      else {
        const w = tSeat[winnerIndex(4)];
        const s0 = tSeat[0], s1 = tSeat[1], s2 = tSeat[2], u0 = tSuit[0], u1 = tSuit[1], u2 = tSuit[2], r0 = tRank[0], r1 = tRank[1], r2 = tRank[2];
        res = search(1, 0, w, (w & 1) === side ? 1 : 0, rootLeft - 1, target);
        tSeat[0] = s0; tSeat[1] = s1; tSeat[2] = s2; tSuit[0] = u0; tSuit[1] = u1; tSuit[2] = u2; tRank[0] = r0; tRank[1] = r1; tRank[2] = r2;
      }
      H[seat * 4 + s] |= b;
      return res;
    };
    let v;
    if (tryCard(best)) v = best;
    else if (best > 0 && tryCard(best - 1)) v = best - 1;
    else v = Math.max(0, best - 2);
    values.set(m, v);
  }
  // Every card the player holds that may be played, valued by its group
  const out = [];
  const hand = position.hands[seat];
  const led = rootPos ? suitOf(position.trick[0].card) : -1;
  const mustFollow = led >= 0 && hand.some((c) => suitOf(c) === led);
  for (const c of hand) {
    if (mustFollow && suitOf(c) !== led) continue;
    if (cards && !cards.includes(c)) continue;
    const s = suitOf(c), r = rankOf(c);
    // Its group's representative: the lowest card of the run of mine it belongs to (as genMoves chose them)
    let rep = null;
    for (const m of reps) {
      if ((m >> 4) !== s) continue;
      const rr = m & 15;
      if (rr <= r && (rep === null || rr > (rep & 15))) rep = m;
    }
    out.push({ card: c, tricks: rep === null ? best : values.get(rep) });
  }
  return out;
}

/** Tricks for the declarer in each strain, with the given leader (for par and the result card): [♣, ♦, ♥, ♠, NT] */
export function strainTable(deal, declarer, { budget = Infinity } = {}) {
  const out = [];
  for (let strain = 0; strain < 5; strain++) out.push(solve({ hands: deal, trump: strain, leader: (declarer + 1) & 3, trick: [] }, { side: declarer & 1, budget }));
  return out;
}
