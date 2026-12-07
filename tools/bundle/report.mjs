// pnpm bundle:report: builds apps/client with Vite's manifest on and sums the gzip sizes of the
// entry and everything it imports statically (JavaScript and CSS): the client shell's first
// load. Lazy chunks (blocks, the builder, every dynamic import) are listed apart and are not
// counted. Writes apps/client/dist/bundle-report.json and prints a table. Pass `--no-build` to
// read the build that is already in apps/client/dist.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

export const SHELL_MAX_KB = 350;
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const appDir = join(root, 'apps', 'client');
const distDir = join(appDir, 'dist');

export const kb = (bytes) => Math.round((bytes / 1000) * 100) / 100;

/**
 * The report for a Vite manifest (`{ [key]: { file, css?, imports?, dynamicImports?, isEntry? } }`)
 * of the build in `dist`. `read(file)` returns the bytes of a file of the build.
 */
export function buildReport(manifest, read) {
  const entries = Object.entries(manifest).filter(([, c]) => c.isEntry && !c.isDynamicEntry);
  if (entries.length === 0) throw new Error('the manifest has no entry');
  const sizes = new Map();
  const sizeOf = (file) => {
    if (!sizes.has(file)) {
      const bytes = read(file);
      sizes.set(file, {
        file,
        bytes: bytes.length,
        gzipBytes: gzipSync(bytes, { level: 9 }).length,
      });
    }
    return sizes.get(file);
  };
  const shell = new Set();
  const seen = new Set();
  const visit = (key) => {
    if (seen.has(key)) return;
    seen.add(key);
    const chunk = manifest[key];
    if (!chunk) throw new Error(`the manifest has no chunk "${key}"`);
    if (chunk.file.endsWith('.js') || chunk.file.endsWith('.css')) shell.add(chunk.file);
    for (const css of chunk.css ?? []) shell.add(css);
    for (const next of chunk.imports ?? []) visit(next);
  };
  for (const [key] of entries) visit(key);

  const lazy = new Set();
  for (const chunk of Object.values(manifest)) {
    if (shell.has(chunk.file)) continue;
    for (const file of [chunk.file, ...(chunk.css ?? [])]) {
      if (!shell.has(file) && (file.endsWith('.js') || file.endsWith('.css'))) lazy.add(file);
    }
  }
  const total = (files) => files.reduce((n, f) => n + f.gzipBytes, 0);
  const shellFiles = [...shell].map(sizeOf).sort((a, b) => b.gzipBytes - a.gzipBytes);
  const lazyFiles = [...lazy].map(sizeOf).sort((a, b) => b.gzipBytes - a.gzipBytes);
  return {
    shellKb: kb(total(shellFiles)),
    shellBytesGzip: total(shellFiles),
    targetKb: SHELL_MAX_KB,
    pass: kb(total(shellFiles)) <= SHELL_MAX_KB,
    shell: shellFiles,
    lazy: lazyFiles,
    lazyKb: kb(total(lazyFiles)),
  };
}

export function table(report) {
  const rows = (files) =>
    files.map((f) => `  ${String(kb(f.gzipBytes)).padStart(9)} kB  ${f.file}`).join('\n');
  return [
    `Client shell (entry and static imports), gzip: ${report.shellKb} kB (target <= ${report.targetKb} kB)`,
    rows(report.shell),
    `Lazy chunks (not in the shell), gzip: ${report.lazyKb} kB in ${report.lazy.length} files`,
    rows(report.lazy),
  ].join('\n');
}

async function build() {
  const vitePath = createRequire(join(appDir, 'package.json')).resolve('vite');
  const { build: viteBuild } = await import(pathToFileURL(vitePath).href);
  await viteBuild({ root: appDir, logLevel: 'warn', build: { manifest: true } });
}

/** The manifest of the build in apps/client/dist (Vite writes it to `.vite/manifest.json`). */
export function readManifest() {
  const file = join(distDir, '.vite', 'manifest.json');
  if (!existsSync(file))
    throw new Error('apps/client/dist has no .vite/manifest.json; build first');
  return JSON.parse(readFileSync(file, 'utf8'));
}

export async function run({ build: doBuild = true } = {}) {
  if (doBuild) await build();
  const report = buildReport(readManifest(), (file) => readFileSync(join(distDir, file)));
  writeFileSync(join(distDir, 'bundle-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(table(report));
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run({ build: !process.argv.includes('--no-build') });
}
