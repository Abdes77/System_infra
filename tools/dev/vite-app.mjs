// Runs the Vite dev server of one app:
//   node tools/dev/vite-app.mjs <client|admin|portal|workspace> <port> <api port>
// The app's own vite.config.ts is used; the port and the `/api` proxy are set here, so the
// apps need not know the ports of the local stack. The Host header reaches the API unchanged.
// Every answer carries the Permissions-Policy of the app's vercel.json (tools/build/app-headers.mjs).
// Imported (tools/dev/test/vite-app.test.ts), it only gives its functions and starts nothing.
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { permissionsPolicy } from '../build/app-headers.mjs';
import { root } from './lib.mjs';

/**
 * The options of the development server. CORS is the API's alone: Vite's own (`server.cors`, on by
 * default, for localhost origins only) answers every preflight before the proxy, so a call from
 * another site, such as the website chat's, would never reach the API.
 */
export function serverOptions(port, apiPort) {
  return {
    host: '0.0.0.0',
    port: Number(port),
    strictPort: true,
    cors: false,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  };
}

/** The Vite an app uses: it is a dependency of the apps, not of the repository root. */
export async function viteOf(app) {
  const vitePath = createRequire(join(root, 'apps', app, 'package.json')).resolve('vite');
  return import(pathToFileURL(vitePath).href);
}

async function main([app, port, apiPort]) {
  const { createServer } = await viteOf(app);
  const server = await createServer({
    root: join(root, 'apps', app),
    plugins: [permissionsPolicy(app)],
    server: serverOptions(port, apiPort),
  });
  await server.listen();
  console.log(`${app} app listening on ${port}`);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close().finally(() => process.exit(0)));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2));
}
