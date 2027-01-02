// pnpm bundle:report: builds apps/client with Vite's manifest on and sums the gzip sizes of the
// entry and everything it imports statically (JavaScript and CSS): the client shell's first
// load. Lazy chunks (blocks, the builder, every dynamic import) are listed apart and are not
// counted. Writes apps/client/dist/bundle-report.json and prints a table. Pass `--no-build` to
// read the build that is already in apps/client/dist. The report says `parserInShell` and the
// command exits 1 when a file of the shell holds the formula parser: it is loaded only where a
// formula is checked, never on the first load (docs/design/part-07.md 2.12, part 8 2.24).
// `featureTextsInShell` does the same for the descriptions of the feature keys
// (packages/config/src/features.ts), which only staff read, and `readerInShell` for the reader of
// bar and QR codes (`@erp/ui/code-reader`), its component or its package: loaded when it opens.
//
// `--app portal` does it for apps/portal (spec QU23.3, KU23.1, KU23.2) and prints two figures: the
// first load, and the first load with the page runtime (the lazy entry `src/pages.tsx` and what it
// imports statically). It exits 1 when one is over its limit, when the formula parser is in the first
// load, or when a description of a feature key is in any file of the build.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { tsImport } from 'tsx/esm/api';

export const SHELL_MAX_KB = 350;
/** The portal's first load, and the same with the page runtime, gzip (KU23.1, KU23.2). */
export const PORTAL_FIRST_LOAD_MAX_KB = 250;
export const PORTAL_WITH_PAGES_MAX_KB = 330;
/** The portal's lazy entry with the page runtime, as the manifest names it. */
export const PORTAL_PAGES = 'src/pages.tsx';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const appDirOf = (app) => join(root, 'apps', app);
const distDirOf = (app) => join(appDirOf(app), 'dist');

/** Class names of Chevrotain's recognition errors, the formula parser's library; they survive
 * minification. */
export const PARSER_MARKERS = ['MismatchedTokenException', 'NoViableAltException'];

/** Whether the bytes of a built file hold the formula parser. */
export const holdsParser = (bytes) => {
  const text = Buffer.from(bytes).toString('utf8');
  return PARSER_MARKERS.some((m) => text.includes(m));
};

/** Two messages of the package that reads bar and QR codes in the worker of `@erp/ui/code-reader`
 * (TIP10S03); they survive minification. Only that worker may hold it. */
export const READER_MARKERS = [
  'GenericGFPolys do not have same GenericGF field',
  'ModulusPolys do not have same ModulusGF field',
];

/** Whether the bytes of a built file hold the package that reads codes. */
export const holdsReader = (bytes) => {
  const text = Buffer.from(bytes).toString('utf8');
  return READER_MARKERS.some((m) => text.includes(m));
};

/** A text key the component of `@erp/ui/code-reader` asks for, and nothing else; the catalogs hold
 * it in parts. */
export const COMPONENT_MARKER = 'codeReader.typeHint';

/** Whether the bytes of a built file hold the component of the code reader. */
export const holdsComponent = (bytes) => Buffer.from(bytes).includes(COMPONENT_MARKER);

/** A text key that only the settings of the block `tabs` name: who holds it holds the definitions of
 * the standard blocks (`@erp/blocks/standard`), which the client loads on their own. */
export const BLOCKS_MARKER = 'tabs.settings.tabId';

/** Whether the bytes of a built file hold the definitions of the standard blocks. */
export const holdsBlocks = (bytes) => Buffer.from(bytes).includes(BLOCKS_MARKER);

/** The descriptions of all feature keys, read from their one source. */
export async function featureTexts() {
  const { FEATURES } = await tsImport('../../packages/config/src/features.ts', import.meta.url);
  const texts = FEATURES.map((f) => f.description);
  if (texts.length === 0) throw new Error('packages/config/src/features.ts has no feature key');
  return texts;
}

const unescaped = (text) => text.replaceAll('\\', '');

/** Whether the bytes of a built file hold one of `texts`, however the minifier quoted it. */
export const holdsText = (bytes, texts) => {
  const file = unescaped(Buffer.from(bytes).toString('utf8'));
  return texts.some((t) => file.includes(unescaped(t)));
};

export const kb = (bytes) => Math.round((bytes / 1000) * 100) / 100;

const entriesOf = (manifest) => {
  const entries = Object.entries(manifest).filter(([, c]) => c.isEntry && !c.isDynamicEntry);
  if (entries.length === 0) throw new Error('the manifest has no entry');
  return entries.map(([key]) => key);
};

/** The scripts and styles of the chunks `keys` and of everything they import statically. */
function closure(manifest, keys) {
  const files = new Set();
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`the manifest has no chunk "${key}"`);
    if (chunk.file.endsWith('.js') || chunk.file.endsWith('.css')) files.add(chunk.file);
    for (const css of chunk.css ?? []) files.add(css);
    for (const next of chunk.imports ?? []) visit(next);
  };
  for (const key of keys) visit(key);
  return files;
}

const totalOf = (files) => files.reduce((n, f) => n + f.gzipBytes, 0);

/**
 * The report for a Vite manifest (`{ [key]: { file, css?, imports?, dynamicImports?, isEntry? } }`)
 * of the build in `dist`. `read(file)` returns the bytes of a file of the build; `texts` are the
 * descriptions of the feature keys (`featureTexts`), looked for in the files of the shell.
 */
export function buildReport(manifest, read, texts = []) {
  const shell = closure(manifest, entriesOf(manifest));
  const sizes = new Map();
  const parsers = new Set();
  const readers = new Set();
  const sizeOf = (file) => {
    if (!sizes.has(file)) {
      const bytes = read(file);
      if (file.endsWith('.js') && holdsParser(bytes)) parsers.add(file);
      if (file.endsWith('.js') && (holdsReader(bytes) || holdsComponent(bytes))) {
        readers.add(file);
      }
      sizes.set(file, {
        file,
        bytes: bytes.length,
        gzipBytes: gzipSync(bytes, { level: 9 }).length,
      });
    }
    return sizes.get(file);
  };
  const lazy = new Set();
  for (const chunk of Object.values(manifest)) {
    if (shell.has(chunk.file)) continue;
    for (const file of [chunk.file, ...(chunk.css ?? [])]) {
      if (!shell.has(file) && (file.endsWith('.js') || file.endsWith('.css'))) lazy.add(file);
    }
  }
  const shellFiles = [...shell].map(sizeOf).sort((a, b) => b.gzipBytes - a.gzipBytes);
  const lazyFiles = [...lazy].map(sizeOf).sort((a, b) => b.gzipBytes - a.gzipBytes);
  const parserFiles = shellFiles
    .map((f) => f.file)
    .filter((f) => parsers.has(f))
    .sort();
  const readerFiles = shellFiles
    .map((f) => f.file)
    .filter((f) => readers.has(f))
    .sort();
  const featureTextFiles = shellFiles
    .map((f) => f.file)
    .filter((f) => f.endsWith('.js') && holdsText(read(f), texts))
    .sort();
  const blockFiles = shellFiles
    .map((f) => f.file)
    .filter((f) => f.endsWith('.js') && holdsBlocks(read(f)))
    .sort();
  return {
    shellKb: kb(totalOf(shellFiles)),
    shellBytesGzip: totalOf(shellFiles),
    targetKb: SHELL_MAX_KB,
    pass: kb(totalOf(shellFiles)) <= SHELL_MAX_KB,
    parserInShell: parserFiles.length > 0,
    parserFiles,
    readerInShell: readerFiles.length > 0,
    readerFiles,
    featureTextsInShell: featureTextFiles.length > 0,
    featureTextFiles,
    blocksInShell: blockFiles.length > 0,
    blockFiles,
    shell: shellFiles,
    lazy: lazyFiles,
    lazyKb: kb(totalOf(lazyFiles)),
  };
}

const rows = (files) => files.map((f) => `  ${String(kb(f.gzipBytes)).padStart(9)} kB  ${f.file}`);

export function table(report) {
  return [
    `Client shell (entry and static imports), gzip: ${report.shellKb} kB (target <= ${report.targetKb} kB)`,
    ...rows(report.shell),
    report.parserInShell
      ? `The formula parser is in the shell: ${report.parserFiles.join(', ')}`
      : 'The formula parser is not in the shell.',
    report.readerInShell
      ? `The reader of bar and QR codes is in the shell: ${report.readerFiles.join(', ')}`
      : 'The reader of bar and QR codes is not in the shell.',
    report.featureTextsInShell
      ? `Descriptions of feature keys are in the shell: ${report.featureTextFiles.join(', ')}`
      : 'The descriptions of the feature keys are not in the shell.',
    report.blocksInShell
      ? `The definitions of the standard blocks are in the shell: ${report.blockFiles.join(', ')}`
      : 'The definitions of the standard blocks are not in the shell.',
    `Lazy chunks (not in the shell), gzip: ${report.lazyKb} kB in ${report.lazy.length} files`,
    ...rows(report.lazy),
  ].join('\n');
}

/**
 * The portal's report for the manifest of its build. `read(file)` returns the bytes of a file of the
 * build, `files` are the names of all its files (a description of a feature key, one of `texts`, may
 * be in none of them, the catalog files included). `withPagesKb` is null as long as the manifest
 * has no `src/pages.tsx`.
 */
export function buildPortalReport(manifest, read, files, texts) {
  const { shell: firstLoad, lazy: others, ...first } = buildReport(manifest, read);
  const withPages = manifest[PORTAL_PAGES]
    ? closure(manifest, [...entriesOf(manifest), PORTAL_PAGES])
    : null;
  const pages = others.filter((f) => withPages?.has(f.file));
  const lazy = others.filter((f) => !withPages?.has(f.file));
  const withPagesKb = withPages && kb(totalOf([...firstLoad, ...pages]));
  const report = {
    firstLoadKb: first.shellKb,
    firstLoadMaxKb: PORTAL_FIRST_LOAD_MAX_KB,
    withPagesKb,
    withPagesMaxKb: PORTAL_WITH_PAGES_MAX_KB,
    parserFiles: first.parserFiles,
    featureTextFiles: files.filter((f) => holdsText(read(f), texts)).sort(),
    firstLoad,
    pages,
    lazy,
    lazyKb: kb(totalOf(lazy)),
  };
  return { ...report, problems: portalProblems(report) };
}

/** Why the portal's build is refused, a line each. */
function portalProblems(report) {
  const over = (what, size, max) =>
    size !== null && size > max ? [`${what} is ${size} kB, at most ${max} kB`] : [];
  return [
    ...over('the first load', report.firstLoadKb, report.firstLoadMaxKb),
    ...over('the first load with the page runtime', report.withPagesKb, report.withPagesMaxKb),
    ...report.parserFiles.map((f) => `the formula parser is in the first load: ${f}`),
    ...report.featureTextFiles.map(
      (f) => `a description of a feature key is in ${f}; import the keys, not FEATURES`,
    ),
  ];
}

export function portalTable(report) {
  const pages =
    report.withPagesKb === null
      ? `not there yet (no ${PORTAL_PAGES} in the build)`
      : `${report.withPagesKb} kB`;
  return [
    `Portal, first load (entry and static imports), gzip: ${report.firstLoadKb} kB (at most ${report.firstLoadMaxKb} kB)`,
    ...rows(report.firstLoad),
    `Portal, first load with the page runtime, gzip: ${pages} (at most ${report.withPagesMaxKb} kB)`,
    ...rows(report.pages),
    `Other lazy chunks, gzip: ${report.lazyKb} kB in ${report.lazy.length} files`,
    ...rows(report.lazy),
  ].join('\n');
}

async function build(app) {
  const appDir = appDirOf(app);
  const vitePath = createRequire(join(appDir, 'package.json')).resolve('vite');
  const { build: viteBuild } = await import(pathToFileURL(vitePath).href);
  await viteBuild({ root: appDir, logLevel: 'warn', build: { manifest: true } });
}

/** The manifest of the build in apps/<app>/dist (Vite writes it to `.vite/manifest.json`). */
export function readManifest(app = 'client') {
  const file = join(distDirOf(app), '.vite', 'manifest.json');
  if (!existsSync(file))
    throw new Error(`apps/${app}/dist has no .vite/manifest.json; build first`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

const readerOf = (app) => (file) => readFileSync(join(distDirOf(app), file));

function save(app, report) {
  writeFileSync(join(distDirOf(app), 'bundle-report.json'), `${JSON.stringify(report, null, 2)}\n`);
}

export async function run({ build: doBuild = true } = {}) {
  if (doBuild) await build('client');
  const report = buildReport(readManifest(), readerOf('client'), await featureTexts());
  save('client', report);
  console.log(table(report));
  return report;
}

export async function runPortal({ build: doBuild = true } = {}) {
  if (doBuild) await build('portal');
  const files = readdirSync(distDirOf('portal'), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(distDirOf('portal'), join(f.parentPath, f.name)));
  const report = buildPortalReport(
    readManifest('portal'),
    readerOf('portal'),
    files,
    await featureTexts(),
  );
  save('portal', report);
  console.log(portalTable(report));
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const options = { build: !args.includes('--no-build') };
  // `--app=portal` is the same: read as nothing, it would measure the client and pass.
  const at = args.findIndex((a) => a === '--app' || a.startsWith('--app='));
  const app = at < 0 ? 'client' : args[at] === '--app' ? args[at + 1] : args[at].slice(6);
  if (app === 'portal') {
    const { problems } = await runPortal(options);
    for (const problem of problems) console.error(`bundle:report: ${problem}`);
    if (problems.length > 0) process.exitCode = 1;
  } else if (app === 'client') {
    const report = await run(options);
    if (report.parserInShell) {
      console.error('bundle:report: the formula parser must never reach the client shell');
      process.exitCode = 1;
    }
    if (report.readerInShell) {
      console.error(
        'bundle:report: the reader of bar and QR codes must never reach the client shell; load @erp/ui/code-reader with import()',
      );
      process.exitCode = 1;
    }
    if (report.featureTextsInShell) {
      console.error(
        'bundle:report: the descriptions of the feature keys must never reach the client shell; import the keys, not FEATURES',
      );
      process.exitCode = 1;
    }
    if (report.blocksInShell) {
      console.error(
        'bundle:report: the definitions of the standard blocks must never reach the client shell; load @erp/blocks/standard with import()',
      );
      process.exitCode = 1;
    }
  } else {
    console.error(`bundle:report: --app is client or portal, not "${app ?? ''}"`);
    process.exitCode = 1;
  }
}
