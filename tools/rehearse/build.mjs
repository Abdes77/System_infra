// node tools/rehearse/build.mjs --out <folder>: a production build of the client app (service
// worker included) into <folder>, with the build id of `BUILD_ID` (tools/build/build-id.mjs reads
// it while vite.config.ts loads). `pnpm rehearse:upgrade` makes build A and build B with it.
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildId } from '../build/build-id.mjs';
import { root } from '../dev/lib.mjs';

const argv = process.argv.slice(2);
const at = argv.indexOf('--out');
if (at < 0 || !argv[at + 1]) {
  console.error('usage: BUILD_ID=<id> node tools/rehearse/build.mjs --out <folder>');
  process.exit(1);
}
const id = buildId(); // throws for a BUILD_ID that is not an id
const appDir = join(root, 'apps', 'client');
// vite.config.ts joins the root of the app and `outDir`, so the folder is given relative to it.
const outDir = relative(appDir, resolve(argv[at + 1]));
const vitePath = createRequire(join(appDir, 'package.json')).resolve('vite');
const { build } = await import(pathToFileURL(vitePath).href);
await build({ root: appDir, logLevel: 'warn', build: { outDir, emptyOutDir: true } });
console.log(`rehearse: build ${id} in ${argv[at + 1]}`);
