// @vitest-environment node
// The rules of the package that its text shows. `src` is pure: no connection, clock, chance, process,
// locale or changing module state, times in `src/time.ts` alone, only the imports listed here, only
// TypeScript that plain `node` runs. The files are read as the tokens of `source-tokens.ts` of
// @erp/ads-signals, so no comment or text hides a name or makes one. The form is that of
// packages/posts/test/pure.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Token, tokens } from '../../ads-signals/test/source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Names that `src` may not write at all, as a word or as the text of `x['name']`. */
const REFUSED = new Set([
  'require',
  'performance',
  'crypto',
  'process',
  'globalThis',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'navigator',
  'Buffer',
  'Intl',
  'localeCompare',
  'toLocaleString',
  'toLocaleDateString',
  'toLocaleTimeString',
  'toLocaleLowerCase',
  'toLocaleUpperCase',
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

/** The packages a file of `src` may import whole, by its path from the package. */
const PACKAGES: Readonly<Record<string, readonly string[]>> = {
  'src/notice.ts': ['@noble/hashes/hmac.js', '@noble/hashes/sha2.js', '@noble/hashes/utils.js'],
};
/** From here every file may import types, and these values. */
const POSTS = '@erp/posts';
const POSTS_VALUES = ['rulesOf', 'NO_ACCOUNT_FACTS'];

/** The one file that may use `Date.parse`, `Date.UTC` and `new Date(<one argument>)`. */
const TIME_FILE = 'src/time.ts';

/** Words of one trade (`pnpm check`, no-crm-code), as a name or as a word of a text. */
const TRADE = /(?<![A-Za-z0-9_])(?:deal|contact|company|companies)(?![A-Za-z0-9_])/i;

/** Whether the `(` at `at` holds exactly one argument, written out: no spread, a last comma allowed. */
function oneArgument(all: Token[], at: number): boolean {
  let depth = 0;
  for (let k = at; k < all.length; k += 1) {
    const { kind, value } = all[k] as Token;
    if (kind !== 'sign') continue;
    if ('([{'.includes(value)) depth += 1;
    else if (')]}'.includes(value)) {
      depth -= 1;
      if (depth === 0) return k > at + 1;
    } else if (depth === 1 && value === ',' && all[k + 1]?.value !== ')') return false;
    else if (depth === 1 && value === '.' && all[k + 1]?.value === '.') return false;
  }
  return false;
}

/** Whether the import or export whose `from` stands at `at` takes only types, or the values allowed. */
function takesAllowed(all: Token[], at: number): boolean {
  let start = at;
  while (start >= 0 && !['import', 'export'].includes((all[start] as Token).value)) start -= 1;
  const words = all.slice(start + 1, at).map((t) => t.value);
  if (words[0] === 'type' && words[1] !== ',' && words.length > 1) return true;
  if (all[start]?.value !== 'import' || words[0] !== '{' || words.at(-1) !== '}') return false;
  const names = words.slice(1, -1).join(' ').split(',');
  return names.every((name) => {
    const [first = '', second] = name.trim().split(' ');
    if (first === '') return true;
    return (first === 'type' && second !== undefined) || POSTS_VALUES.includes(first);
  });
}

/** One line per refused thing in `source`; `file` is its path from the package (`src/harm.ts`). */
function violations(file: string, source: string, packages = PACKAGES): string[] {
  const found: string[] = [];
  // A directive is a comment to the tokens, and brings types from outside.
  if (/^\s*\/\/\/\s*<reference/m.test(source)) found.push(`${file}: a reference directive`);
  try {
    stripTypeScriptTypes(source);
  } catch {
    found.push(`${file}: plain node cannot run it`);
  }
  const all = tokens(source);
  const is = (at: number, kind: Token['kind'], value?: string) =>
    all[at]?.kind === kind && (value === undefined || all[at].value === value);
  const signs = (at: number, text: string) =>
    [...text].every((sign, k) => is(at + k, 'sign', sign));
  const refuse = (at: number, what: string) => found.push(`${file}:${all[at]?.line}: ${what}`);
  let depth = 0;
  for (const [at, { kind, value }] of all.entries()) {
    if (kind !== 'number' && TRADE.test(value)) refuse(at, 'a word of one trade');
    if (kind === 'text') {
      const isKey = is(at - 1, 'sign', '[') && is(at + 1, 'sign', ']');
      if (isKey && REFUSED.has(value)) refuse(at, value);
      continue;
    }
    if (kind === 'sign') {
      // What stands empty at the top of a module is there to be filled.
      if (depth === 0 && value === '=' && (signs(at + 1, '[]') || signs(at + 1, '{}'))) {
        refuse(at, 'changing module state');
      }
      if ('([{'.includes(value)) depth += 1;
      if (')]}'.includes(value)) depth -= 1;
      continue;
    }
    if (kind !== 'word') continue;
    if (depth === 0 && (value === 'let' || value === 'var')) refuse(at, 'changing module state');
    if (depth === 0 && /^(?:Weak)?(?:Map|Set)$/.test(value) && is(at - 1, 'word', 'new')) {
      // Past the types: `new Map<string, number>()`.
      const open = all.findIndex((t, k) => k > at && t.kind === 'sign' && '(;'.includes(t.value));
      if (open < 0 || !is(open, 'sign', '(') || is(open + 1, 'sign', ')')) {
        refuse(at, 'changing module state');
      }
    }
    if (REFUSED.has(value)) refuse(at, value);
    // Every use of `Date` may read the clock or the zone of the machine; `time.ts` has three that do not.
    else if (value === 'Date') {
      const member = is(at + 1, 'sign', '.') ? all[at + 2]?.value : undefined;
      const fixed =
        member === 'parse' ||
        member === 'UTC' ||
        (is(at - 1, 'word', 'new') && is(at + 1, 'sign', '(') && oneArgument(all, at + 1));
      if (!(file === TIME_FILE && fixed)) refuse(at, 'Date');
    } else if (value === 'Math') {
      // Only a member written out, so that no alias or computed name reaches `random`.
      const member = is(at + 1, 'sign', '.') && is(at + 2, 'word') ? all[at + 2]?.value : undefined;
      if (member === undefined || member === 'random') refuse(at, 'Math.random');
    } else if (value === 'import' && is(at + 1, 'sign', '(')) {
      refuse(at, 'a dynamic import');
    } else if ((value === 'import' || value === 'from') && is(at + 1, 'text')) {
      // `import 'x'`, `import … from 'x'` and `export … from 'x'`.
      const spec = all[at + 1]?.value as string;
      if (spec === POSTS) {
        if (value === 'import' || !takesAllowed(all, at)) {
          refuse(at, `takes more from ${POSTS} than types, ${POSTS_VALUES.join(' and ')}`);
        }
        continue;
      }
      const target = posix.normalize(posix.join(posix.dirname(file), spec));
      const inSrc = /^\.\.?\/[\w./-]+\.ts$/.test(spec) && target.startsWith('src/');
      if (!inSrc && !packages[file]?.includes(spec)) {
        refuse(at, `imports ${spec}, which is no .ts file inside src`);
      }
    }
  }
  return found;
}

/** What no test file of the package may have. */
function testViolations(file: string, source: string): string[] {
  const found: string[] = [];
  if (!source.startsWith('// @vitest-environment node\n'))
    found.push(`${file}: no environment line`);
  const code = source.replace(/^\s*\/\/.*$/gm, '');
  if (/\b(?:it|test|describe)\s*\.\s*(?:skip|skipIf|runIf|todo|only|fails)\b/.test(code)) {
    found.push(`${file}: a test that does not run or may fail`);
  }
  if (/\b(?:skip|todo|only|fails)\s*:\s*true\b/.test(code)) {
    found.push(`${file}: a test that does not run or may fail, by an option`);
  }
  if (/\bretry\s*:/.test(code)) found.push(`${file}: a test that is tried again`);
  if (/\b(?:testT|t)imeout\s*:/.test(code)) found.push(`${file}: a time limit of its own`);
  // Not `/docs/` in an address of Meta.
  if (/(?:['"`]\/?|\.\.\/|\}\/)(?:docs|autobuild)['"`/]/.test(code)) {
    found.push(`${file}: a path to docs/ or autobuild/`);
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

describe('packages/posts-wire-meta', () => {
  it('src has files and nothing impure', () => {
    const files = readTree(join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.entries(files).flatMap(([file, source]) => violations(file, source))).toEqual([]);
  });

  it('every test file runs on node, whole and once', () => {
    const files = Object.entries(readTree(join(pkgRoot, 'test')));
    const tests = files.filter(([file]) => file.endsWith('.test.ts'));
    expect(tests.length).toBeGreaterThan(4);
    expect(tests.flatMap(([file, source]) => testViolations(file, source))).toEqual([]);
  });

  it('has one "." entry and depends on the posts package and the hashes alone', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(pkg).toMatchObject({ name: '@erp/posts-wire-meta', private: true, type: 'module' });
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg.dependencies).toEqual({ '@erp/posts': 'workspace:*', '@noble/hashes': 'catalog:' });
    expect(pkg).not.toHaveProperty('peerDependencies');
    expect(Object.keys(pkg.devDependencies).filter((name) => name.startsWith('@erp/'))).toEqual([]);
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
    ['Date.parse', "const a = Date.parse('2026-01-01T00:00:00Z');"],
    ['Date.UTC', 'const a = Date.UTC(2026, 0, 1);'],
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
    ['toLocaleString', 'const a = (1.5).toLocaleString();'],
    ['toLocaleUpperCase', "const a = 'i'.toLocaleUpperCase();"],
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

  it.each([
    ['Date.now', 'const a = Date.now();'],
    ['Date()', 'const a = Date();'],
    ['new Date()', 'const a = new Date();'],
    ['new Date of nothing written', 'const a = new Date;'],
    ['new Date of two numbers', 'const a = new Date(2026, 0);'],
    ['new Date of a spread', 'const a = new Date(...[]);'],
    ['an alias of Date', 'const D = Date;'],
    ['Intl', 'const a = new Intl.DateTimeFormat();'],
  ])('refuses %s in src/time.ts too', (_name, source) => {
    expect(violations('src/time.ts', source)).toHaveLength(1);
  });

  it('allows the three fixed uses of Date in src/time.ts', () => {
    const source = `
      const a = Date.parse(text);
      const b = Date.UTC(2026, 0, 1);
      const c = new Date(Math.max(a, b));
      const d = new Date(
        a + b,
      );
    `;
    expect(violations('src/time.ts', source)).toEqual([]);
  });

  it.each([
    ['a path without .ts', "import { x } from './x';"],
    ['the hashes outside src/notice.ts', "import { hmac } from '@noble/hashes/hmac.js';"],
    ['another value of the posts package', "import { checkPost } from '@erp/posts';"],
    ['it beside an allowed one', "import { rulesOf, checkPost } from '@erp/posts';"],
    ['it beside a type', "import { type SendPlan, checkPost as c } from '@erp/posts';"],
    ['the whole posts package', "import * as posts from '@erp/posts';"],
    ['a default of the posts package', "import type_ from '@erp/posts';"],
    ['the posts package for its effects', "import '@erp/posts';"],
    ['a value handed on', "export { rulesOf } from '@erp/posts';"],
    ['everything handed on', "export * from '@erp/posts';"],
    ['an inner file of the posts package', "import type { T } from '@erp/posts/src/wire.ts';"],
    ['XMLHttpRequest', 'const a = new XMLHttpRequest();'],
    ['WebSocket', "const a = new WebSocket('wss://x');"],
    ['Buffer', "const a = Buffer.from('x');"],
    ['let at the top', 'let count = 0;'],
    ['var at the top', 'export var count = 0;'],
    ['an empty Map at the top', 'const seen = new Map<string, () => number>();'],
    ['an empty Set at the top', 'const seen = new Set;'],
    ['an empty list at the top', 'const seen: string[] = [];'],
    ['an empty object at the top', 'const seen: Record<string, string> = {};'],
    ['an enum', 'enum A { B }'],
    ['a parameter property', 'class A { constructor(readonly b: string) {} }'],
    ['a namespace with values', 'namespace A { export const b = 1; }'],
    ['a word of one trade as a name', 'const Contact = 1;'],
    ['a word of one trade in a text', "const a = 'the company page';"],
  ])('refuses %s', (_name, source) => {
    expect(violations('src/a.ts', source)).toHaveLength(1);
  });

  it('allows the types of the posts package and its two values', () => {
    const source = `
      import type { WireRequest } from '@erp/posts';
      import { NO_ACCOUNT_FACTS, rulesOf, type SendPlan } from '@erp/posts';
      export type { WireAnswer } from '@erp/posts';
    `;
    expect(violations('src/a.ts', source)).toEqual([]);
  });

  it('allows the hashes to src/notice.ts alone, and only these three', () => {
    const source = `
      import { hmac } from '@noble/hashes/hmac.js';
      import { sha256 } from '@noble/hashes/sha2.js';
      import { utf8ToBytes } from '@noble/hashes/utils.js';
    `;
    expect(violations('src/notice.ts', source)).toEqual([]);
    expect(violations('src/read.ts', source)).toHaveLength(3);
    expect(violations('src/notice.ts', "import x from '@noble/hashes/sha3.js';")).toHaveLength(1);
  });

  it('allows members of Math, imports inside src, fixed lists, state inside a function', () => {
    const source = `
      // Date.now(), let and process, the company in a comment
      import type { T } from './sub/b.ts';
      export { a } from './a.ts';
      const n = Math.floor(1.5);
      const words = new Set(['a', 'b']);
      const text = 'Math.random(), Date.parse and fetch';
      const contacts = (list = []) => { let k = 0; const all = new Map(); return [k, all]; };
    `;
    expect(violations('src/a.ts', source)).toEqual([]);
  });

  it.each([
    ['no environment line', "it('a', () => {});"],
    ['a skipped test', `// @vitest-environment node\n${'it'}.skip('a', () => {});`],
    ['a single test', `// @vitest-environment node\n${'describe'}.only('a', () => {});`],
    ['a second try', `// @vitest-environment node\nit('a', { ${'retry'}: 2 }, () => {});`],
    ['a test skipped by option', `// @vitest-environment node\nit('a', { ${'skip'}: true }, f);`],
    ['a longer time', `// @vitest-environment node\nit('a', { ${'timeout'}: 9000 }, f);`],
    ['a document', `// @vitest-environment node\nread('../../${'../do'}cs/a.md');`],
    ['a document by its folder', `// @vitest-environment node\njoin(root, ${"'do"}cs', 'a.md');`],
    ['the plan of the build', `// @vitest-environment node\nread(${"'auto"}build/a.md');`],
  ])('refuses in a test file: %s', (_name, source) => {
    expect(testViolations('test/a.test.ts', source)).toHaveLength(1);
  });
});
