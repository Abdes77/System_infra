import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { buildId } from '../../tools/build/build-id.mjs';
import { cutCatalog } from './catalog';
import { tailwind } from './tailwind';

const repoRoot = join(import.meta.dirname, '..', '..');
const localesDir = join(repoRoot, 'packages', 'i18n', 'locales');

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

/** Staff, builder, server and member code: a portal is open to anybody (QU23.3). */
const FORBIDDEN =
  /^(?:packages\/(?:builder|blocks-staff|api-contract-admin|server-admin|server)|apps\/(?:client|admin))\//;
const BLOCK = /^packages\/blocks\/src\/blocks\/([^/]+)\//;

/** The types of the portal's blocks: the definitions packages/blocks/src/portal.ts imports. */
export function portalBlockTypes(
  source = readFileSync(join(repoRoot, 'packages', 'blocks', 'src', 'portal.ts'), 'utf8'),
): Set<string> {
  const imports = source.matchAll(/^import .* from '\.\/blocks\/([^/']+)\/definition\.ts';$/gm);
  const types = new Set([...imports].map((m) => m[1] as string));
  if (types.size === 0) throw new Error('packages/blocks/src/portal.ts imports no block');
  return types;
}

/** A module's path in the repository, without the marks and the query a plug-in put on its id. */
const pathOf = (id: string): string =>
  relative(repoRoot, id.replace(/^\0/, '').replace(/\?.*$/, '')).split(sep).join('/');

interface ModuleInfos {
  getModuleInfo(
    id: string,
  ): { importers: readonly string[]; dynamicImporters: readonly string[] } | null;
}

/**
 * Ends the build when it holds code that is not for a portal, and names the module and who imports
 * it. A module of `FORBIDDEN` may not even be read. The entry file of `@erp/blocks` names every
 * block, so of the blocks only what is left in the files of the build counts.
 */
export function portalModules(): Plugin {
  const types = portalBlockTypes();
  const refusal = (context: ModuleInfos, ids: string[]): string => {
    const lines = ids.map((id) => {
      const info = context.getModuleInfo(id);
      const by = [...new Set([...(info?.importers ?? []), ...(info?.dynamicImporters ?? [])])];
      return `  ${pathOf(id)}, imported by ${by.map(pathOf).sort().join(', ') || 'nothing'}`;
    });
    return `the portal's build may not hold:\n${lines.sort().join('\n')}`;
  };
  return {
    name: 'erp-portal-modules',
    apply: 'build',
    buildEnd(error) {
      if (error) return;
      const found = [...this.getModuleIds()].filter((id) => FORBIDDEN.test(pathOf(id)));
      if (found.length > 0) this.error(refusal(this, found));
    },
    generateBundle(_options, bundle) {
      const held = Object.values(bundle).flatMap((f) => (f.type === 'chunk' ? f.moduleIds : []));
      const found = [...new Set(held)].filter((id) => {
        const type = BLOCK.exec(pathOf(id))?.[1];
        return type !== undefined && !types.has(type);
      });
      if (found.length > 0) this.error(refusal(this, found));
    },
  };
}

export default defineConfig({
  plugins: [tailwind(), react(), locales(), portalModules()],
  define: {
    /** `<UTC timestamp>-<short hash>`, the form the server's build check compares. */
    __BUILD_ID__: JSON.stringify(buildId()),
    __APP_ENV__: JSON.stringify(process.env.APP_ENV ?? 'production'),
  },
  build: { target: 'es2023' },
  // The API finds the company by the address the page was opened on, so the proxy keeps it.
  server: {
    port: 3002,
    proxy: { '/api': { target: 'http://127.0.0.1:3102', changeOrigin: false } },
  },
});
