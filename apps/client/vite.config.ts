import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { tailwind } from './tailwind';

const localesDir = join(import.meta.dirname, '..', '..', 'packages', 'i18n', 'locales');

/** `<UTC timestamp>-<short hash>`, the form the server's build check compares. */
const buildId =
  process.env.BUILD_ID ?? `${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}-local`;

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

export default defineConfig({
  plugins: [tailwind(), react(), locales()],
  define: {
    __BUILD_ID__: JSON.stringify(buildId),
    __APP_ENV__: JSON.stringify(process.env.APP_ENV ?? 'production'),
  },
  build: { target: 'es2023' },
  server: { port: 3000, proxy: { '/api': 'http://localhost:3001' } },
});
