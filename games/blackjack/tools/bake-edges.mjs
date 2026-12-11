// npm run bake-edges: the house edge for each set of rules the Settings offer, for the menu (src/rules/edges.js). The calculator takes
// about half a second on a phone, too long before the menu answers; tests/strategy.test.mjs checks the table against it.
import { writeFileSync } from 'node:fs';
import { houseEdge } from '../src/rules/strategy.js';
import { RULE_SETS, edgeKey } from '../src/rules/edges.js';

const rows = RULE_SETS.map((r) => `  ${edgeKey(r)}: ${houseEdge(r)}`);
const file = new URL('../src/rules/edges.js', import.meta.url);
const src = (await import('node:fs')).readFileSync(file, 'utf8');
const out = src.replace(/export const EDGES = \{[\s\S]*?\n\};/, `export const EDGES = {\n${rows.join(',\n')}\n};`);
writeFileSync(file, out);
console.log(`${rows.length} rule sets: ${file.pathname}`);
