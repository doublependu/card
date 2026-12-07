// Before npm run deploy: a build from a dirty tree would show the last commit's version, so say so.
import { execSync } from 'node:child_process';

try {
  const dirty = execSync('git status --porcelain', { encoding: 'utf8' }).trim();
  if (dirty) console.warn('predeploy: uncommitted changes; the deployed version will show the last commit.');
} catch { /* not a git checkout */ }
