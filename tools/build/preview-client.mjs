// pnpm preview:client [--port 3000] [--api-port 3100] [--no-build]
// Builds the client app (production mode, service worker included) and serves the build, with
// `/api` going to the client API, the way the local stack serves the development server. The
// build id comes from tools/build/build-id.mjs. Every answer carries the Permissions-Policy of the
// client's vercel.json (tools/build/app-headers.mjs).
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root } from '../dev/lib.mjs';
import { permissionsPolicy } from './app-headers.mjs';

const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const at = argv.indexOf(`--${name}`);
  return at >= 0 ? argv[at + 1] : fallback;
};
const port = Number(option('port', '3000'));
const apiPort = Number(option('api-port', '3100'));

const appDir = join(root, 'apps', 'client');
const vitePath = createRequire(join(appDir, 'package.json')).resolve('vite');
const { build, preview } = await import(pathToFileURL(vitePath).href);

if (!argv.includes('--no-build')) await build({ root: appDir, logLevel: 'warn' });

const server = await preview({
  root: appDir,
  plugins: [permissionsPolicy('client')],
  preview: {
    host: '0.0.0.0',
    port,
    strictPort: true,
    allowedHosts: true,
    // CORS is the API's alone, as in the development server (tools/dev/vite-app.mjs).
    cors: false,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
});
console.log(`client app (production build) listening on ${port}`);
const stop = () => server.close().finally(() => process.exit(0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
