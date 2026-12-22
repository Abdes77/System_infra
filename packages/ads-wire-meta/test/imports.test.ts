// @vitest-environment node
// The package stands alone and does nothing by itself. Every file under `src` imports only a
// relative path that stays inside `src`, or `@noble/hashes/*`: no `@erp/` package, no other
// package, no `node:` module. No file opens a connection, reads the clock or draws a random number.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Module specifiers named by import, export-from, dynamic import and require in `source`. */
function specifiers(source: string): string[] {
  const out: string[] = [];
  source = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^'"();]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const re of patterns) for (const m of source.matchAll(re)) out.push(m[1] as string);
  return out;
}

/** `files` maps a path relative to the package folder (`src/index.ts`) to its source. */
function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const spec of specifiers(source)) {
      const relativePath = spec.startsWith('./') || spec.startsWith('../');
      const inside = posix.normalize(posix.join(posix.dirname(file), spec));
      const ok = relativePath
        ? inside === 'src' || inside.startsWith('src/')
        : spec.startsWith('@noble/hashes/') && !spec.split('/').includes('..');
      if (!ok) errors.push(`${file} imports ${spec}`);
    }
  }
  return errors;
}

const FORBIDDEN: Record<string, RegExp> = {
  'fetch(': /\bfetch\s*\(/,
  XMLHttpRequest: /XMLHttpRequest/,
  'Date.now': /\bDate\s*\.\s*now\b/,
  'new Date() without argument': /\bnew\s+Date\b(?!\s*\(\s*[^\s)])/,
  'Math.random': /\bMath\s*\.\s*random\b/,
};

/** One line per forbidden text that a file holds. */
function clockViolations(files: Record<string, string>): string[] {
  return Object.entries(files).flatMap(([file, source]) =>
    Object.entries(FORBIDDEN)
      .filter(([, pattern]) => pattern.test(source))
      .map(([name]) => `${file} holds ${name}`),
  );
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, e.name);
    if (e.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

describe('imports of packages/ads-wire-meta/src', () => {
  it('imports: the real files break no rule', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('imports: relative paths inside src and @noble/hashes subpaths pass', () => {
    const files = {
      'src/index.ts': "export { a } from './a.ts';\nimport type { T } from './sub/b.ts';",
      'src/sub/b.ts': "import { a } from '../a.ts';",
      'src/a.ts': "// import x from '@erp/db';\nimport { sha256 } from '@noble/hashes/sha2.js';",
    };
    expect(importViolations(files)).toEqual([]);
  });

  it.each([
    ['a workspace package', "import { x } from '@erp/db';"],
    ['another package', "import Big from 'big.js';"],
    ['a re-export of a package', "export * from 'zod';"],
    ['the bare hash package', "import x from '@noble/hashes';"],
    ['a look-alike of the hash package', "import x from '@noble/hashes-x/sha2.js';"],
    ['a path out of the hash package', "import x from '@noble/hashes/../../zod';"],
    ['a node: module', "import { readFileSync } from 'node:fs';"],
    ['a path leaving src', "import x from '../test/x.ts';"],
    ['an absolute path', "import x from '/etc/x.ts';"],
    ['a dynamic import', "const m = await import('@erp/db');"],
    ['a require', "const m = require('fs');"],
  ])('imports: refuses %s', (_name, source) => {
    expect(importViolations({ 'src/a.ts': source })).toHaveLength(1);
  });
});

describe('no connection, clock or chance in packages/ads-wire-meta/src', () => {
  it('no-clock: the real files hold none of the forbidden texts', () => {
    expect(clockViolations(readTree(join(pkgRoot, 'src')))).toEqual([]);
  });

  it.each([
    ['fetch(', "await fetch('https://example.com');"],
    ['XMLHttpRequest', 'const r = new XMLHttpRequest();'],
    ['Date.now', 'const t = Date.now();'],
    ['new Date() without argument', 'const t = new Date();'],
    ['new Date() without argument', 'const t = new Date( ).getTime();'],
    ['new Date() without argument', 'const t = new Date;'],
    ['Math.random', 'const n = Math.random();'],
  ])('no-clock: refuses %s', (name, source) => {
    expect(clockViolations({ 'src/a.ts': source })).toEqual([`src/a.ts holds ${name}`]);
  });

  it('no-clock: a date made from an argument passes', () => {
    const source = 'const a = new Date(ctx.now);\nconst b = new Date(Date.UTC(2026, 0, 1));';
    expect(clockViolations({ 'src/a.ts': source })).toEqual([]);
  });
});
