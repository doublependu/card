// The Vite config every game shares. A game's vite.config.js is one call: makeConfig({ id, title, pinyin, chinese, tagline, accent, port }).
//
// - The version: v.ab12, the first four characters of the monorepo's commit, put into the markup so it paints with the loading screen.
// - The loading screen: one template (loading.html) filled with the game's title, so seven copies of the markup can't drift.
// - Two builds: the site into dist/, and with --mode single one HTML file with everything inlined, copied to dist/<id>.html.
// - What loads before play is one script; the lessons and the robots' worker follow lazily.
// - dist/_headers: caching and the content security policy, with the single file's name in it.
// - A dev server port per game, so dev servers running side by side don't collide.

import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export const REPO = 'https://github.com/doublependu/card';

// Slice the full hash: --short=4 grows when four characters are ambiguous
function commitPrefix() {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).slice(0, 4);
  } catch {
    return 'dev';
  }
}

const TEMPLATE = readFileSync(new URL('./loading.html', import.meta.url), 'utf8');

/** The head and body parts of the shared shell, filled in for one game */
export function shellParts({ id, title, pinyin = '', chinese = '', tagline, accent, version, versionCorner = 'top-left' }) {
  // A game known by a Chinese name shows it (pinyin, then characters) at the start of the line under its English title
  const native = [pinyin, chinese && `<span lang="zh">${chinese}</span>`].filter(Boolean).join(' ');
  const fill = (s) => s
    .replaceAll('%TITLE%', title)
    .replaceAll('%NATIVE%', native ? `<b class="aka">${native}</b> · ` : '')
    .replaceAll('%TAGLINE%', tagline)
    .replaceAll('%ACCENT%', accent)
    .replaceAll('%REPO_URL%', `${REPO}/tree/main/games/${id}`)
    .replaceAll('%SINGLE_NAME%', `${id}.html`)
    .replaceAll('%VERSION_CORNER%', versionCorner)
    .replaceAll('%APP_VERSION%', version);
  const [, head, body] = TEMPLATE.split(/<!--card:(?:head|body)-->/);
  return { head: fill(head), body: fill(body) };
}

export function headersFor(id) {
  return `# Vite puts a hash of each file's contents in its name under assets/
/assets/*
  Cache-Control: public, max-age=31536000, immutable

/
  Cache-Control: public, max-age=0, must-revalidate
/index.html
  Cache-Control: public, max-age=0, must-revalidate

/${id}.html
  Cache-Control: public, max-age=86400

/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'
`;
}

// Lazy: the lessons, the coach and the robots (shared and each game's), which follow once the menu shows
const LAZY = /\/(shared\/src\/(tutorial|bots)|src\/(lessons|bots|tutorial))[/.]/;

export function makeConfig(game) {
  const { id, port } = game;
  const version = commitPrefix();
  process.env.VITE_APP_VERSION = version;
  const parts = shellParts({ ...game, version });
  const shell = () => ({
    name: 'card-shell',
    transformIndexHtml: (html) => html
      .replace('</head>', `${parts.head}  </head>`)
      .replace('<!--card:shell-->', parts.body.trim())
  });
  const singleName = `${id}.html`;
  const placeSingle = () => ({
    name: 'place-single',
    apply: 'build',
    closeBundle() {
      mkdirSync('dist', { recursive: true });
      copyFileSync('dist-single/index.html', `dist/${singleName}`);
      rmSync('dist-single', { recursive: true, force: true });
    }
  });
  const headers = () => ({
    name: 'card-headers',
    apply: 'build',
    writeBundle() {
      writeFileSync('dist/_headers', headersFor(id));
    }
  });
  return defineConfig(({ mode }) => {
    const single = mode === 'single';
    return {
      base: './',
      define: {
        __SINGLE__: JSON.stringify(single),
        __GAME__: JSON.stringify({ id, title: game.title, pinyin: game.pinyin ?? '', chinese: game.chinese ?? '', singleName, repo: `${REPO}/tree/main/games/${id}` })
      },
      plugins: [shell(), ...(single ? [viteSingleFile({ removeViteModuleLoader: true }), placeSingle()] : [headers()])],
      worker: { format: 'es' },
      build: {
        target: 'es2022',
        outDir: single ? 'dist-single' : 'dist',
        emptyOutDir: true,
        assetsInlineLimit: single ? 100000000 : 4096,
        chunkSizeWarningLimit: 1200,
        modulePreload: { polyfill: false },
        rolldownOptions: single ? {} : {
          output: {
            codeSplitting: {
              groups: [{ name: (moduleId) => (LAZY.test(moduleId) ? null : 'index'), debugName: 'eager' }]
            }
          }
        }
      },
      server: { port, strictPort: true, host: true },
      preview: { port: port + 100, strictPort: true }
    };
  });
}
