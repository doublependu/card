// Structural diffs for the room's updates: the dealing page sends each seat the change to its masked state after every ruling, not the
// whole state (5-15 KB for 108 cards; a change is usually well under 1 KB). A list that only grew sends what was added; a list of the same
// length sends its changed places; anything else is sent whole. `hashOf` lets a page check it holds what the dealing page holds, and ask
// for the whole state when it doesn't.

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (isObject(a)) {
    if (!isObject(b)) return false;
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
  }
  return false;
}

/** The changes from `a` to `b`, as [{ p: path, v } | { p, add: [...] } | { p, del: 1 }] */
export function diff(a, b, path = [], out = []) {
  if (same(a, b)) return out;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (b.length > a.length && a.every((x, i) => same(x, b[i]))) { out.push({ p: path, add: b.slice(a.length) }); return out; }
    if (b.length === a.length && b.length > 0) {
      const changed = [];
      b.forEach((x, i) => { if (!same(a[i], x)) changed.push(i); });
      // Most of it changed: send it whole
      if (changed.length * 2 > b.length) { out.push({ p: path, v: b }); return out; }
      for (const i of changed) diff(a[i], b[i], [...path, i], out);
      return out;
    }
    out.push({ p: path, v: b });
    return out;
  }
  if (isObject(a) && isObject(b)) {
    for (const k of Object.keys(a)) if (!Object.hasOwn(b, k)) out.push({ p: [...path, k], del: 1 });
    for (const k of Object.keys(b)) {
      if (!Object.hasOwn(a, k)) out.push({ p: [...path, k], v: b[k] });
      else diff(a[k], b[k], [...path, k], out);
    }
    return out;
  }
  out.push({ p: path, v: b });
  return out;
}

/** `value` with `ops` applied: a new value that shares what didn't change (`value` itself isn't changed) */
export function patch(value, ops) {
  const mine = new Set();
  const own = (x) => {
    if (mine.has(x)) return x;
    const y = Array.isArray(x) ? x.slice() : { ...x };
    mine.add(y);
    return y;
  };
  let root = value;
  for (const op of ops) {
    if (!op.p.length) {
      root = op.add ? [...root, ...structuredClone(op.add)] : structuredClone(op.v);
      if (root && typeof root === 'object') mine.add(root);
      continue;
    }
    root = own(root);
    let at = root;
    for (const k of op.p.slice(0, -1)) { at[k] = own(at[k]); at = at[k]; }
    const last = op.p[op.p.length - 1];
    if (op.del) delete at[last];
    else if (op.add) at[last] = [...at[last], ...structuredClone(op.add)];
    else at[last] = structuredClone(op.v);
  }
  return root;
}

/**
 * A short fingerprint of a JSON value, keys in a fixed order: a 53-bit hash (cyrb53's mixing) fed straight from the structure, to catch a
 * page that drifted, not to keep secrets
 */
export function hashOf(value) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const mix = (x) => {
    h1 = Math.imul(h1 ^ x, 2654435761);
    h2 = Math.imul(h2 ^ x, 1597334677);
  };
  const walk = (x) => {
    if (Array.isArray(x)) {
      mix(91);
      mix(x.length);
      for (const y of x) walk(y);
    } else if (isObject(x)) {
      mix(123);
      for (const k of Object.keys(x).sort()) {
        if (x[k] === undefined) continue;
        for (let i = 0; i < k.length; i++) mix(k.charCodeAt(i));
        mix(58);
        walk(x[k]);
      }
    } else if (typeof x === 'number') {
      if (Number.isInteger(x) && Math.abs(x) < 2 ** 31) { mix(35); mix(x | 0); } else { const t = String(x); mix(36); for (let i = 0; i < t.length; i++) mix(t.charCodeAt(i)); }
    } else if (typeof x === 'string') {
      mix(34);
      mix(x.length);
      for (let i = 0; i < x.length; i++) mix(x.charCodeAt(i));
    } else mix(x === true ? 1 : x === false ? 2 : 3);
  };
  walk(value);
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
