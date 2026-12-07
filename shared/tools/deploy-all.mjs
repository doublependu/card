// npm run deploy (at the root): every game with a wrangler.jsonc, or only those named (npm run deploy -- bridge guandan).
//   1. Warns once if the tree has uncommitted changes, since the version would show the last commit.
//   2. Builds and checks every game first. If any build fails, nothing is deployed, so the live set never mixes versions because of a
//      broken build.
//   3. Then deploys each in turn and prints what wrangler says. A failed upload doesn't stop the rest; the summary names it and the
//      exit code is 1. `npm run deploy` in that game's folder retries just that one.
// Extra flags go to wrangler: npm run deploy -- --dry-run checks every Worker's config and assets without publishing.
import { spawnSync } from 'node:child_process';
import { allGames, deploys } from './games.mjs';

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('-'));
const named = args.filter((a) => !a.startsWith('-'));
const unknown = named.filter((id) => !allGames().includes(id));
if (unknown.length) {
  console.error(`No such game: ${unknown.join(', ')}. Games: ${allGames().join(', ')}`);
  process.exit(1);
}
const games = (named.length ? named : allGames()).filter((id) => {
  if (deploys(id)) return true;
  if (named.length) console.warn(`${id}: no wrangler.jsonc yet, skipped`);
  return false;
});
if (!games.length) {
  console.error('Nothing to deploy.');
  process.exit(1);
}

spawnSync('node', [new URL('./predeploy.mjs', import.meta.url).pathname], { stdio: 'inherit' });

for (const id of games) {
  console.log(`\n=== build ${id}`);
  const r = spawnSync('npm', ['run', 'build', '-w', `games/${id}`], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\n${id} failed to build: nothing was deployed.`);
    process.exit(1);
  }
}

const failed = [];
for (const id of games) {
  console.log(`\n=== deploy ${id}${flags.length ? ` (${flags.join(' ')})` : ''}`);
  const r = spawnSync('npx', ['wrangler', 'deploy', ...flags], { stdio: 'inherit', cwd: new URL(`../../games/${id}/`, import.meta.url).pathname });
  if (r.status !== 0) failed.push(id);
}
console.log(`\n${process.argv.includes('--dry-run') ? 'Dry run passed (nothing uploaded)' : 'Deployed'}: ${games.filter((g) => !failed.includes(g)).join(', ') || 'none'}`);
if (failed.length) {
  console.error(`Failed: ${failed.join(', ')}. Retry one with npm run deploy in its folder.`);
  process.exit(1);
}
