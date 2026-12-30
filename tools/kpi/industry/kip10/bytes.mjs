// KIP10: what the code reader adds to the start of the client app: the entry with everything it
// imports statically, as K6 counts it (`tools/bundle/report.mjs`). The app is built twice, as it is
// and with one dynamic import of the reader in a lazy file; the difference is the reading. A second
// build that does not show the reader where it belongs measured nothing, and throws.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { tsImport } from 'tsx/esm/api';
import { buildReport, holdsComponent, holdsReader } from '../../../bundle/report.mjs';

/** Of the lazy chunk `builder-<hash>.js`; not every file that looks lazy is in a build at all. */
const LAZY_FILE = 'packages/builder/src/Builder.tsx';
const PROBE = '__kip10';
const OUT = '.tmp/tip10';

/** Adds the import to the lazy file. It has to be an effect: an unused export is dropped. */
const withReader = (root) => ({
  name: 'kip10-reader',
  enforce: 'pre',
  transform(code, id) {
    if (id.split('?')[0].replaceAll('\\', '/') !== join(root, LAZY_FILE)) return null;
    return {
      code: `${code}\nglobalThis.${PROBE} = () => import('@erp/ui/code-reader');\n`,
      map: null,
    };
  },
});

/** Every JavaScript file of a build but the service worker, with its bytes; `/` between folders. */
function scriptsOf(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js') && entry.name !== 'sw.js')
    .map((entry) => join(entry.parentPath, entry.name))
    .map((path) => ({
      file: relative(dir, path).replaceAll('\\', '/'),
      bytes: readFileSync(path),
    }));
}

/** Builds the client into `name` below `OUT`, never into its `dist`. */
export async function buildClient({ root, name, plugins = [] }) {
  const appDir = join(root, 'apps', 'client');
  const vitePath = createRequire(join(appDir, 'package.json')).resolve('vite');
  const { build } = await import(pathToFileURL(vitePath).href);
  const dir = join(root, OUT, name);
  // From the app: one of its plugins joins the two.
  const outDir = relative(appDir, dir);
  await build({
    root: appDir,
    logLevel: 'warn',
    plugins,
    build: { manifest: true, outDir, emptyOutDir: true },
  });
  const manifest = JSON.parse(readFileSync(join(dir, '.vite', 'manifest.json'), 'utf8'));
  return {
    report: buildReport(manifest, (file) => readFileSync(join(dir, file))),
    scripts: scriptsOf(dir),
  };
}

const startOf = ({ report }) => report.shell.reduce((sum, { bytes }) => sum + bytes, 0);

/** The one file of a build that `holds`; throws when there is none or more than one. */
function onlyFile({ scripts }, what, holds) {
  const files = scripts.filter(({ bytes }) => holds(bytes)).map(({ file }) => file);
  if (files.length === 1) return files[0];
  const found = files.length === 0 ? 'no file' : files.join(' and ');
  throw new Error(`the second build proves nothing: ${what} is in ${found}`);
}

/**
 * The bytes the reader adds, before gzip: the names of the files hold a hash, so equal builds differ
 * a little after it. Never 0 while the reader is in the start of one of the two builds.
 */
export function startBytesOf(plain, other) {
  const inStart = [...new Set([...plain.report.readerFiles, ...other.report.readerFiles])];
  const probe = onlyFile(other, `the import ${PROBE}`, (bytes) => bytes.includes(PROBE));
  const component = onlyFile(other, 'the component', holdsComponent);
  const worker = onlyFile(other, 'the package', holdsReader);
  if (plain.scripts.some(({ bytes }) => bytes.includes(PROBE))) {
    throw new Error(`the first build proves nothing: it holds the import ${PROBE}`);
  }
  const start = new Set(other.report.shell.map(({ file }) => file));
  if (start.has(probe)) throw new Error(`the second build proves nothing: ${probe} is not lazy`);
  const difference = startOf(other) - startOf(plain);
  if (inStart.length === 0) {
    if (!/(^|\/)worker-[^/]*\.js$/.test(worker)) {
      throw new Error(`the second build proves nothing: the package is in ${worker}, no worker`);
    }
    return { startBytes: difference, inStart, places: { probe, component, worker } };
  }
  // Both builds have it, so the difference does not say how much it is: at most those files.
  const held = [...plain.report.shell, ...other.report.shell].filter((f) =>
    inStart.includes(f.file),
  );
  const most = Math.max(...held.map(({ bytes }) => bytes));
  return { startBytes: Math.max(difference, most), inStart, places: { probe, component, worker } };
}

/** What the reader's folder adds to the stylesheet of the client, which both builds hold alike. */
async function stylesheetBytes(root) {
  const { compileFor, styleSources } = await tsImport(
    pathToFileURL(join(root, 'packages/ui/tailwind.ts')).href,
    import.meta.url,
  );
  const file = join(root, 'packages/ui/src/styles.css');
  const sources = styleSources(join(root, 'apps', 'client'));
  const reader = join(root, 'packages/ui/src/components/code-reader');
  const code = readFileSync(file, 'utf8');
  const [all, rest] = [
    await compileFor(code, file, sources),
    await compileFor(code, file, sources, reader),
  ];
  return Buffer.byteLength(all) - Buffer.byteLength(rest);
}

/** What the reader's texts add to the English catalog, which the browser loads as a file. */
function textBytes(root) {
  const all = JSON.parse(readFileSync(join(root, 'packages/i18n/locales/en.json'), 'utf8'));
  const { codeReader, ...common } = all.common;
  if (codeReader === undefined) throw new Error('en.json has no common.codeReader');
  const size = (texts) => gzipSync(`${JSON.stringify(texts, null, 2)}\n`, { level: 9 }).length;
  return size(all) - size({ ...all, common });
}

export async function measureBytes({ root, log }, build = buildClient) {
  const plain = await build({ root, name: 'kip10-a' });
  const other = await build({ root, name: 'kip10-b', plugins: [withReader(root)] });
  log(`KIP10: the start has ${startOf(plain)} bytes, with the import ${startOf(other)}`);
  const { startBytes, inStart, places } = startBytesOf(plain, other);
  log(
    `KIP10: import in ${places.probe}, component in ${places.component}, package in ${places.worker}`,
  );
  return { startBytes, inStart, stylesheet: await stylesheetBytes(root), texts: textBytes(root) };
}
