// npm run build (at the root): runs a script in every game folder in turn, and stops at the first failure.
// node shared/tools/each.mjs <script> [game ...]
import { spawnSync } from 'node:child_process';
import { allGames } from './games.mjs';

const [script, ...only] = process.argv.slice(2);
const games = only.length ? only : allGames();
for (const id of games) {
  console.log(`\n=== ${id}: npm run ${script}`);
  const r = spawnSync('npm', ['run', script, '-w', `games/${id}`, '--if-present'], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\n${id}: npm run ${script} failed`);
    process.exit(r.status ?? 1);
  }
}
console.log(`\nnpm run ${script}: ok for ${games.join(', ')}`);
