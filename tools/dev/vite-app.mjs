// Runs the Vite dev server of one app: node tools/dev/vite-app.mjs <client|admin> <port> <api port>
// The app's own vite.config.ts is used; the port and the `/api` proxy are set here, so the
// apps need not know the ports of the local stack. The Host header reaches the API unchanged.
// Every answer carries the Permissions-Policy of the app's vercel.json (tools/build/app-headers.mjs).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { permissionsPolicy } from '../build/app-headers.mjs';
import { root } from './lib.mjs';

const [app, port, apiPort] = process.argv.slice(2);
const appDir = join(root, 'apps', app);
const vitePath = createRequire(join(appDir, 'package.json')).resolve('vite');
const { createServer } = await import(pathToFileURL(vitePath).href);
const server = await createServer({
  root: appDir,
  plugins: [permissionsPolicy(app)],
  server: {
    host: '0.0.0.0',
    port: Number(port),
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
});
await server.listen();
console.log(`${app} app listening on ${port}`);
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close().finally(() => process.exit(0)));
}
