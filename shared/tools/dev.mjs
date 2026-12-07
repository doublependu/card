// npm run dev -- guandan: one game's dev server (each game has its own port, from its vite.config.js)
import { spawn } from 'node:child_process';
import { allGames } from './games.mjs';

const id = process.argv[2];
if (!allGames().includes(id)) {
  console.error(`Which game? npm run dev -- <${allGames().join(' | ')}>`);
  process.exit(1);
}
spawn('npm', ['run', 'dev', '-w', `games/${id}`, '--', ...process.argv.slice(3)], { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
