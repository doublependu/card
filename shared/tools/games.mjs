// The game folders, for the tools that work across them: every folder in games/, and which of them deploy (those with a wrangler.jsonc).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

export const ROOT = new URL('../../', import.meta.url).pathname;
export const GAMES_DIR = join(ROOT, 'games');

export function allGames() {
  return readdirSync(GAMES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(GAMES_DIR, d.name, 'package.json')))
    .map((d) => d.name)
    .sort();
}

export const deploys = (id) => existsSync(join(GAMES_DIR, id, 'wrangler.jsonc'));

/** The game whose folder the tool runs in (npm runs a workspace's scripts there) */
export function currentGame(cwd = process.cwd()) {
  const pkg = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8'));
  return { id: pkg.name.replace(/^@card\//, ''), dir: cwd };
}

/**
 * Where recordings go: always the main checkout's recordings/<id>/, even from a worktree, so they survive `git worktree remove`.
 * git's common dir is the main checkout's .git.
 */
export function recordingsDir(id) {
  let main = ROOT;
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: ROOT, encoding: 'utf8' }).trim();
    main = join(common, '..');
  } catch { /* not a git checkout: use this one */ }
  return join(main, 'recordings', id);
}
