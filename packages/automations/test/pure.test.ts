// @vitest-environment node
// `src` is pure: it imports nothing from outside `src` and names no clock, no chance and no process.
// The files are read as the tokens of `source-tokens.ts` of @erp/ads-signals, so no comment or text
// hides a name or makes one.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tokens } from '../../ads-signals/test/source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Names that `src` may not write at all, as a word or as the text of `x['name']`. */
const REFUSED = new Set([
  'require',
  'performance',
  'crypto',
  'process',
  'globalThis',
  'fetch',
  'Intl',
  'localeCompare',
  'eval',
  'Function',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'clearTimeout',
  'clearInterval',
  'clearImmediate',
  'queueMicrotask',
  'requestAnimationFrame',
  'requestIdleCallback',
]);

/** One line per refused thing in `source`; `file` is its path from the package (`src/harm.ts`). */
export function violations(file: string, source: string): string[] {
  const found: string[] = [];
  // A directive is a comment to the tokens, and brings types from outside.
  if (/^\s*\/\/\/\s*<reference/m.test(source)) found.push(`${file}: a reference directive`);
  const all = tokens(source);
  const is = (at: number, kind: 'word' | 'sign' | 'text', value?: string) =>
    all[at]?.kind === kind && (value === undefined || all[at].value === value);
  const refuse = (at: number, what: string) => found.push(`${file}:${all[at]?.line}: ${what}`);
  for (const [at, { kind, value }] of all.entries()) {
    if (kind === 'text') {
      const isKey = is(at - 1, 'sign', '[') && is(at + 1, 'sign', ']');
      if (isKey && REFUSED.has(value)) refuse(at, value);
      continue;
    }
    if (kind !== 'word') continue;
    if (REFUSED.has(value)) refuse(at, value);
    // `Date.parse` reads a time that was handed in; every other use of `Date` may read the clock.
    else if (value === 'Date') {
      if (!(is(at + 1, 'sign', '.') && is(at + 2, 'word', 'parse'))) refuse(at, 'Date');
    } else if (value === 'Math') {
      // Only a member written out, so that no alias or computed name reaches `random`.
      const member = is(at + 1, 'sign', '.') && is(at + 2, 'word') ? all[at + 2]?.value : undefined;
      if (member === undefined || member === 'random') refuse(at, 'Math.random');
    } else if (value === 'import' && is(at + 1, 'sign', '(')) {
      refuse(at, 'a dynamic import');
    } else if ((value === 'import' || value === 'from') && is(at + 1, 'text')) {
      // `import 'x'`, `import … from 'x'` and `export … from 'x'`.
      const spec = all[at + 1]?.value as string;
      const target = posix.normalize(posix.join(posix.dirname(file), spec));
      if (!/^\.\.?\/[\w./-]+$/.test(spec) || !target.startsWith('src/')) {
        refuse(at, `imports ${spec}, which is no relative path inside src`);
      }
    }
  }
  return found;
}

function readTree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(out, readTree(full));
    else out[relative(pkgRoot, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

describe('packages/automations/src', () => {
  it('has files and nothing impure', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.entries(files).flatMap(([file, source]) => violations(file, source))).toEqual([]);
  });

  it.each([
    ['a package', "import { x } from 'zod';"],
    ['a workspace package', "export { x } from '@erp/db';"],
    ['a node: module', "import 'node:fs';"],
    ['a path that leaves src', "import { x } from '../test/x.ts';"],
    ['an absolute path', "import { x } from '/x.ts';"],
    // Put together, because `pnpm check` (no-eval) refuses this form in the text of every file.
    ['a dynamic import', `const m = await import${"('./a.ts')"};`],
    ['require', "const m = require('./a.ts');"],
    ['a reference directive', '/// <reference types="node" />'],
    ['Date.now', 'const a = Date.now();'],
    ['Date()', 'const a = Date();'],
    ['new Date()', 'const a = new Date();'],
    ['new Date of a time', 'const a = new Date(0);'],
    ['an alias of Date', 'const D = Date;'],
    ['Math.random', 'const a = Math.random();'],
    ['Math by a computed name', "const a = Math['random']();"],
    ['an alias of Math', 'const { random } = Math;'],
    ['performance', 'const a = performance.now();'],
    ['crypto', 'const a = crypto.randomUUID();'],
    ['process', 'const a = process.env;'],
    ['globalThis', 'const a = globalThis;'],
    ['fetch', "const a = fetch('x');"],
    ['Intl', 'const a = Intl.Collator;'],
    ['localeCompare', "const a = 'a'.localeCompare('b');"],
    ['localeCompare as a text key', "const a = 'a'['localeCompare']('b');"],
    ['eval', `${'eval'}('1');`],
    ['Function', `const a = new ${'Function'}('return 1');`],
    ['setTimeout', 'setTimeout(() => 1, 1);'],
    ['setInterval', 'setInterval(() => 1, 1);'],
    ['setImmediate', 'setImmediate(() => 1);'],
    ['queueMicrotask', 'queueMicrotask(() => 1);'],
  ])('refuses %s', (_name, source) => {
    expect(violations('src/a.ts', source)).toHaveLength(1);
  });

  it('allows Date.parse, other members of Math, imports inside src and names in texts', () => {
    const source = `
      // Date.now() and process in a comment
      import type { T } from './sub/b.ts';
      export { a } from './a.ts';
      const at = Date.parse('2026-01-01T00:00:00Z') + Math.floor(1.5);
      const text = 'Math.random() and fetch';
    `;
    expect(violations('src/a.ts', source)).toEqual([]);
  });
});
