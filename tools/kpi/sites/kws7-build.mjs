// Builds the client app of one tree and says what its first load weighs, for KWS7
// (./kws7-bundle.mjs): `node tools/kpi/sites/kws7-build.mjs <json>` with `{ tree, out }`. The figures
// are those of that tree's own tools/bundle/report.mjs, the build the one `pnpm bundle:report` makes.
// Beside them stands which files of packages/site it read and what each built file says, also those
// that are loaded later and the page itself: `out` gets `{ shellBytesGzip, catalogBytesGzip, inputs,
// siteInputs, files, texts }`, `catalogBytesGzip` the English text catalog, which the app loads first
// too and report.mjs does not count, `inputs` the number of all files, `texts` as ./kws7-texts.mjs
// gives it.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { comparedFiles, textsOf } from './kws7-texts.mjs';

const { tree, out } = JSON.parse(process.argv[2] ?? '{}');
const app = join(tree, 'apps', 'client');

// Every file of the graph, also one of which nothing is left in the end: whoever imports a file of
// the websites into the client app has made a mistake, however little of it is sent.
const read = new Set();
const noting = {
  name: 'kws7-inputs',
  generateBundle() {
    for (const id of this.getModuleIds()) read.add(relative(tree, id.split('?')[0]));
  },
};
const vite = createRequire(join(app, 'package.json')).resolve('vite');
const { build } = await import(pathToFileURL(vite).href);
await build({ root: app, logLevel: 'warn', build: { manifest: true }, plugins: [noting] });

const { run } = await import(pathToFileURL(join(tree, 'tools', 'bundle', 'report.mjs')).href);
const { shellBytesGzip, shell } = await run({ build: false });
const siteInputs = [...read].filter((file) => file.startsWith(join('packages', 'site')));
const files = shell.map(({ file, gzipBytes }) => ({ file, gzipBytes }));
const dist = join(app, 'dist');
const paths = readdirSync(dist, { recursive: true }).filter((path) =>
  statSync(join(dist, path)).isFile(),
);
const texts = textsOf(
  comparedFiles(paths).map(({ path, file }) => ({ file, bytes: readFileSync(join(dist, path)) })),
);
const catalog = readFileSync(join(dist, 'locales', 'en.json'));
const catalogBytesGzip = gzipSync(catalog, { level: 9 }).length;
const said = { shellBytesGzip, catalogBytesGzip, inputs: read.size, siteInputs, files, texts };
writeFileSync(out, JSON.stringify(said));
