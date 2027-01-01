import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { buildId as makeBuildId } from '../../tools/build/build-id.mjs';
import { chatScript } from '../../tools/build/chat-plugin.mjs';
import { tailwind } from './tailwind';

const localesDir = join(import.meta.dirname, '..', '..', 'packages', 'i18n', 'locales');

/** `<UTC timestamp>-<short hash>`, the form the server's build check compares. */
const buildId = makeBuildId();

/**
 * The builder is loaded by one dynamic import (`views/builder.tsx`); its entry would be named
 * `index-<hash>.js` like the main chunk, so it gets a name of its own: `builder-<hash>.js`.
 * `pnpm test:pwa` looks for that name to prove that users without the builder never load it.
 */
const BUILDER_ENTRY = '/packages/builder/src/index.';
function chunkName(chunk: { facadeModuleId?: string | null }): string {
  const entry = (chunk.facadeModuleId ?? '').replaceAll('\\', '/');
  return entry.includes(BUILDER_ENTRY) ? 'assets/builder-[hash].js' : 'assets/[name]-[hash].js';
}

/**
 * Two files for what the first load always needs and few releases change: the packages of
 * `node_modules`, and `@erp/ui`. Without them the main chunk holds most of the libraries beside the
 * build id, so every release made each browser load them again (133 of 329 kB; now 22 of 319). Not
 * one file for the whole first load: that is smaller still, but it holds the build id, every lazy
 * chunk names it, and each release would replace the whole client (docs/DECISIONS.md, order 185).
 *
 * `runtime`: the lazy `AnswerScreen` shares code with the runtime's index, so the bundler would cut
 * the runtime in two files that compress worse. This keeps what the start takes of the runtime in one
 * chunk. Only that (`$initial`): the index also names what later chunks use, as offline use and the
 * writing of the device copy. A file of re-exports in the runtime must have no code of its own: used
 * at the start, it would bring all it names (`device/load-boot-offline.ts`).
 *
 * `settings`: the start and the lazy components share the settings files of `@erp/print` and
 * `@erp/blocks`, which the bundler would cut into a dozen small files that compress badly.
 * `contracts`: a group also takes what its files import. In a file of their own the contracts that
 * nearly every chunk names stay as they are when a settings file changes; in one file with the
 * settings each such change would replace 582 kB of the client, not 249.
 */
const SHELL = [
  { name: 'vendor', tags: ['$initial' as const], test: /[\\/]node_modules[\\/]/, priority: 2 },
  {
    name: 'ui',
    tags: ['$initial' as const],
    test: /[\\/]packages[\\/]ui[\\/]src[\\/]/,
    priority: 1,
  },
  {
    name: 'contracts',
    tags: ['$initial' as const],
    test: /[\\/]packages[\\/](?:config|records|permissions|blocks)[\\/]src[\\/](?:contract|feature-keys|panels|expr[\\/]schema)\.ts$/,
    priority: 0.5,
  },
  {
    name: 'settings',
    tags: ['$initial' as const],
    test: /[\\/]packages[\\/](?:print|blocks)[\\/]src[\\/].*settings.*\.ts$/,
  },
  {
    name: 'runtime',
    tags: ['$initial' as const],
    test: /[\\/]packages[\\/]runtime[\\/]src[\\/]/,
  },
];

/** Serves the catalogs of `@erp/i18n` as `/locales/<lang>.json`, in development and in the build. */
function locales(): Plugin {
  const name = /^\/locales\/([A-Za-z-]+)\.json$/;
  return {
    name: 'erp-locales',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const lang = name.exec((req.url ?? '').split('?')[0] ?? '')?.[1];
        const file = lang ? join(localesDir, `${lang}.json`) : '';
        if (!file || !existsSync(file)) return next();
        res.setHeader('content-type', 'application/json');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const file of readdirSync(localesDir).filter((f) => f.endsWith('.json'))) {
        this.emitFile({
          type: 'asset',
          fileName: `locales/${file}`,
          source: readFileSync(join(localesDir, file)),
        });
      }
    },
  };
}

// vite-plugin-pwa starts loading `workbox-build` for every build, though only a worker made with
// Workbox needs it (ours is not: see `precache`). The module is not installed, and the plugin
// leaves that failed load unhandled; this lets exactly that failure pass and nothing else.
process.on('unhandledRejection', (reason) => {
  const error = reason as { code?: string; message?: string } | null;
  if (error?.code === 'MODULE_NOT_FOUND' && /workbox-build/.test(error.message ?? '')) return;
  throw reason;
});

/** Every file under `dir`, as paths from `base`, with forward slashes. */
function filesOf(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = join(dir, name);
    return statSync(file).isDirectory()
      ? filesOf(file, base)
      : [relative(base, file).replaceAll('\\', '/')];
  });
}

/**
 * Writes the list of the build's files into the service worker (`FILES` in src/pwa/sw.ts), once
 * vite-plugin-pwa has built it: every file of the build, lazy chunks and locale files included,
 * except the worker itself, source maps and the website chat's script (`widget/`), which is for
 * other people's websites: nobody who signs in downloads it. The worker is not built with Workbox,
 * so the plugin has no manifest to inject.
 */
function precache(): Plugin {
  let outDir = '';
  return {
    name: 'erp-precache',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      handler() {
        const worker = join(outDir, 'sw.js');
        if (!existsSync(worker)) return; // the build of the worker itself
        const files = filesOf(outDir)
          .filter((f) => f !== 'sw.js' && !f.endsWith('.map') && !f.startsWith('widget/'))
          .map((f) => `/${f}`);
        const source = readFileSync(worker, 'utf8');
        if (!source.includes('__PRECACHE_FILES__')) throw new Error('sw.js has no precache list');
        writeFileSync(worker, source.replace('__PRECACHE_FILES__', files.join(' ')));
      },
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [
    tailwind(),
    react(),
    locales(),
    chatScript(),
    // The build of the service worker (src/pwa/sw.ts), which precaches every file of this build,
    // lazy chunks and locale files included, and never touches `/api`. There is no manifest here:
    // the server answers `/api/manifest.webmanifest` per hostname (the tenant's name and icons),
    // and `index.html` links it.
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/pwa',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      manifest: false,
      // No Workbox: the list of files is written by `precache` above.
      injectManifest: { injectionPoint: undefined },
    }),
    precache(),
  ],
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
    __APP_ENV__: JSON.stringify(process.env.APP_ENV ?? 'production'),
    // The service worker is registered by a build, never by the development server.
    __SERVICE_WORKER__: JSON.stringify(command === 'build'),
  },
  build: {
    target: 'es2023',
    rollupOptions: { output: { chunkFileNames: chunkName, codeSplitting: { groups: SHELL } } },
  },
  server: { port: 3000, proxy: { '/api': 'http://localhost:3001' } },
}));
