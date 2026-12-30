import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { buildId } from '../../tools/build/build-id.mjs';
import { cutCatalog } from './catalog';
import { tailwind } from './tailwind';

const localesDir = join(import.meta.dirname, '..', '..', 'packages', 'i18n', 'locales');

/** The languages the portal has: English and the test language. */
const LANGUAGES = ['en', 'ar-XB'];

/** The catalog file of a language, cut down to what the portal shows (`catalog.ts`). */
const catalogFile = (lang: string): string =>
  JSON.stringify(cutCatalog(JSON.parse(readFileSync(join(localesDir, `${lang}.json`), 'utf8'))));

/** Serves the cut catalogs as `/locales/<lang>.json`, in development and in the build. */
export function locales(): Plugin {
  const name = /^\/locales\/([A-Za-z-]+)\.json$/;
  return {
    name: 'erp-portal-locales',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const lang = name.exec((req.url ?? '').split('?')[0] ?? '')?.[1];
        if (!lang || !LANGUAGES.includes(lang)) return next();
        res.setHeader('content-type', 'application/json');
        res.end(catalogFile(lang));
      });
    },
    generateBundle() {
      for (const lang of LANGUAGES) {
        this.emitFile({
          type: 'asset',
          fileName: `locales/${lang}.json`,
          source: catalogFile(lang),
        });
      }
    },
  };
}

export default defineConfig({
  plugins: [tailwind(), react(), locales()],
  define: {
    /** `<UTC timestamp>-<short hash>`, the form the server's build check compares. */
    __BUILD_ID__: JSON.stringify(buildId()),
  },
  build: { target: 'es2023' },
  // The API finds the company by the address the page was opened on, so the proxy keeps it.
  server: {
    port: 3002,
    proxy: { '/api': { target: 'http://127.0.0.1:3102', changeOrigin: false } },
  },
});
