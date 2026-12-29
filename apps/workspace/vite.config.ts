import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { type ConfigEnv, defineConfig, type Plugin, type PluginOption } from 'vite';
import clientConfig from '../client/vite.config';
import { tailwind } from './tailwind';

/** The client's plugin that serves the catalogs of `@erp/i18n` as `/locales/<lang>.json`. */
function localesOf(plugins: PluginOption[] | undefined): Plugin {
  const found = (plugins ?? [])
    .flat(5)
    .find(
      (p): p is Plugin =>
        typeof p === 'object' && p !== null && 'name' in p && p.name === 'erp-locales',
    );
  if (!found) {
    throw new Error(
      'apps/workspace/vite.config.ts: apps/client/vite.config.ts has no plugin named "erp-locales", so this app would have no texts',
    );
  }
  return found;
}

/**
 * The client app is built here a second time, with the staff workspace's blocks: its catalogs,
 * constants, chunks and icons are the client's own, taken from its configuration, never copied.
 * There is no service worker and no manifest (docs/design/part-19.md 4.5).
 */
export default defineConfig((env: ConfigEnv) => {
  const client = clientConfig(env);
  return {
    plugins: [tailwind(), react(), localesOf(client.plugins)],
    publicDir: join(import.meta.dirname, '..', 'client', 'public'),
    define: { ...client.define, __SERVICE_WORKER__: 'false' },
    build: client.build,
    server: { port: 5175, proxy: { '/api': 'http://localhost:3005' } },
  };
});
