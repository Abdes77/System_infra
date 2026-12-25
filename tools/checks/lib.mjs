// Shared helpers of the static checks. Every check takes an optional root directory as its
// first argument (the fixtures of `pnpm check:selftest` use it); the default is the repository.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const rootFromArgs = () => process.argv[2] ?? repoRoot;

// Every app and package folder that exists, discovered on disk, never from a fixed list.
export function workspaceFolders(root) {
  const out = [];
  for (const d of ['apps', 'packages']) {
    const base = join(root, d);
    if (!existsSync(base)) continue;
    for (const n of readdirSync(base).sort()) {
      if (n !== 'node_modules' && statSync(join(base, n)).isDirectory()) out.push(`${d}/${n}`);
    }
  }
  return out;
}

const skipDirs = new Set([
  'node_modules',
  'dist',
  '.turbo',
  'coverage',
  '.vite',
  'build',
  '.vercel',
]);

// Files under apps/** and packages/** (or `folders`, never following symlinks), as paths relative
// to root. `skip` is a predicate on the relative path of a directory or file.
export function sourceFiles(
  root,
  { skip = () => false, extensions, folders = ['apps', 'packages'] } = {},
) {
  const out = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      const rel = relative(root, full).split('\\').join('/');
      if (e.isSymbolicLink() || skip(rel)) continue;
      if (e.isDirectory()) {
        if (!skipDirs.has(e.name)) walk(full);
      } else if (e.isFile() && (!extensions || extensions.some((x) => e.name.endsWith(x)))) {
        out.push(rel);
      }
    }
  };
  for (const d of folders) if (existsSync(join(root, d))) walk(join(root, d));
  return out;
}

export const read = (root, rel) => readFileSync(join(root, rel), 'utf8');

export function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

// Reports findings and sets the exit code. Returns nothing.
export function finish(name, errors, okMessage) {
  if (errors.length > 0) {
    console.error(`${name} check failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${name} ok: ${okMessage}`);
}

const identifier = /[A-Za-z_$][\w$]*/y;

export const codeExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];

// The identifiers and the string contents of a source text, comments left out: `{ at, text, string }`.
export function tokens(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const start = i + 1;
      i++;
      while (i < text.length && text[i] !== c) i += text[i] === '\\' ? 2 : 1;
      out.push({ at: start, text: text.slice(start, i), string: true });
      i++;
    } else if (/[A-Za-z_$]/.test(c)) {
      identifier.lastIndex = i;
      const m = identifier.exec(text);
      out.push({ at: i, text: m[0], string: false });
      i += m[0].length;
    } else i++;
  }
  return out;
}

/**
 * Test code: a file under the test folder of its package or app (`packages/<name>/test/`,
 * `apps/<name>/e2e/`). A folder or a file named like a test anywhere else (`src/test/helper.ts`,
 * `src/a.test.ts`) is source: production code beside it can import it, so every rule reads it.
 */
export function isTestPath(rel) {
  const [top, , folder, ...rest] = rel.split('/');
  if (top !== 'packages' && top !== 'apps') return false;
  return rest.length > 0 && ['test', 'tests', '__tests__', 'e2e'].includes(folder);
}
