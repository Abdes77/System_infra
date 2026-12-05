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

const skipDirs = new Set(['node_modules', 'dist', '.turbo', 'coverage', '.vite', 'build']);

// Files under apps/** and packages/** (never following symlinks), as paths relative to root.
// `skip` is a predicate on the relative path of a directory or file.
export function sourceFiles(root, { skip = () => false, extensions } = {}) {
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
  for (const d of ['apps', 'packages']) if (existsSync(join(root, d))) walk(join(root, d));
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

export const codeExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];
