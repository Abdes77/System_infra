// @vitest-environment node
// The rules that the text of two packages shows, @erp/posts-wire-linkedin and @erp/linkedin-restli. `src`
// is pure: no connection, clock, chance, process, locale or changing module state, times in `src/time.ts`
// alone, only the imports listed here, only TypeScript that plain `node` runs. The files are read as the
// tokens of `source-tokens.ts` of @erp/ads-signals, so no comment or text hides a name or makes one. The
// form is that of packages/posts/test/pure.test.ts.
import { readdirSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { endsValue, type Token, tokens } from '../../ads-signals/test/source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const restliRoot = join(pkgRoot, '../linkedin-restli');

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
  'console',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  // Chance and a clock in the utils of the hashes, which `src/notice.ts` may import.
  'randomBytes',
  'asyncLoop',
  // The zone of the machine, also from the `Date` of `src/time.ts`.
  'getTimezoneOffset',
  'getFullYear',
  'getMonth',
  'getDate',
  'getDay',
  'getHours',
  'getMinutes',
  'toDateString',
  'toTimeString',
]);

/** The packages a file of `src` may import whole, by its path from the package. */
const PACKAGES: Readonly<Record<string, readonly string[]>> = {
  'src/request.ts': ['@erp/linkedin-restli'],
  'src/notice.ts': ['@noble/hashes/hmac.js', '@noble/hashes/sha2.js', '@noble/hashes/utils.js'],
};
/** The same for `packages/linkedin-restli`: one file, one import. */
const RESTLI_PACKAGES = { 'src/index.ts': ['@erp/ads-wire-linkedin/restli'] };
/** From here every file of the wire may import types, and these values. */
const POSTS = '@erp/posts';
const POSTS_VALUES = ['rulesOf', 'NO_ACCOUNT_FACTS'];

/** The one file that may use `Date.parse`, `Date.UTC` and `new Date(<one argument>)`. */
const TIME_FILE = 'src/time.ts';

/** The one file that may look into a `Written`: anybody else could make one by hand, not encoded. */
const ADDRESS_FILE = 'src/request.ts';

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
function violations(
  file: string,
  source: string,
  packages: Readonly<Record<string, readonly string[]>> = PACKAGES,
): string[] {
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
      if (value === 'written' && file !== ADDRESS_FILE) refuse(at, 'a Written made by hand');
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
    if (value === 'written' && file !== ADDRESS_FILE) refuse(at, 'a Written made by hand');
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
    } else if (value === 'import' && is(at + 1, 'sign', '.')) {
      refuse(at, 'import.meta');
    } else if ((value === 'import' || value === 'from') && is(at + 1, 'text')) {
      // `import 'x'`, `import … from 'x'` and `export … from 'x'`.
      const spec = all[at + 1]?.value as string;
      if (spec === POSTS && packages === PACKAGES) {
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

/** Members of `it` and `describe`, also as options, with which a test does not run or may fail. */
const NOT_RUN = new Set(['skip', 'skipIf', 'runIf', 'todo', 'only', 'fails']);
const LIMITS = new Set(['timeout', 'testTimeout', 'hookTimeout', 'retry']);
/** Calls that take a time limit as their last argument. */
const TIMED = new Set([
  'it',
  'test',
  'describe',
  'beforeAll',
  'beforeEach',
  'afterAll',
  'afterEach',
]);
/** A folder that no test reads, as a part of a path. */
const PLANS = /(?:^|\/)(?:docs|autobuild)(?:\/|$)/;

/** Whether the call of a test at `at` (`it(…)`, `it.each(…)(…)`) ends with a bare number: a time limit. */
function endsWithNumber(all: Token[], at: number): boolean {
  let depth = 0;
  for (let k = at + 1; k < all.length; k += 1) {
    const { kind, value } = all[k] as Token;
    if (kind === 'sign' && '([{'.includes(value)) depth += 1;
    else if (kind === 'sign' && ')]}'.includes(value)) {
      depth -= 1;
      const last = all[k - 1]?.value === ',' ? k - 2 : k - 1;
      if (depth === 0 && all[last]?.kind === 'number' && all[last - 1]?.value === ',') return true;
    } else if (depth === 0 && !(kind === 'sign' && value === '.') && all[k - 1]?.value !== '.') {
      return false;
    }
  }
  return false;
}

/** What no file under `test` may have. */
function testViolations(file: string, source: string): string[] {
  const found: string[] = [];
  if (file.endsWith('.test.ts') && !source.startsWith('// @vitest-environment node\n')) {
    found.push(`${file}: no environment line`);
  }
  const all = tokens(source);
  for (const [at, { kind, value, line }] of all.entries()) {
    const refuse = (what: string) => found.push(`${file}:${line}: ${what}`);
    if (kind === 'text' && PLANS.test(value)) refuse('a path to a folder of plans');
    if (kind !== 'word' && kind !== 'text') continue;
    const before = all[at - 1]?.value ?? '';
    const after = all[at + 1]?.value ?? '';
    // `it.skip`, `it?.skip` and `it['skip']`, but no list with that word.
    const isMember =
      kind === 'word'
        ? ['.', '?.'].includes(before)
        : before === '[' &&
          after === ']' &&
          (endsValue(all, at - 2) || all[at - 2]?.value === '?.');
    // `{ skip: true }`, `{ 'skip': true }` and `{ skip }`.
    const isOption =
      '{,'.includes(before) &&
      ((after === ':' && all[at + 2]?.value !== 'false') ||
        (kind === 'word' && ['{,', '{}', ',}'].includes(before + after)));
    if (NOT_RUN.has(value) && (isMember || isOption))
      refuse('a test that does not run or may fail');
    if (LIMITS.has(value) && isOption) refuse('a time limit of its own or a second try');
    if (kind === 'word' && TIMED.has(value) && !isMember && endsWithNumber(all, at)) {
      refuse('a time limit of its own');
    }
  }
  return found;
}

/** Every file below `dir`, by its path from the package at `root`. */
function readTree(root: string, dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) Object.assign(out, readTree(root, full));
    else out[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return out;
}

describe('packages/linkedin-restli', () => {
  const files = readTree(restliRoot, join(restliRoot, 'src'));

  it('is one file with one clause, which hands on what it may and nothing impure', () => {
    expect(Object.keys(files)).toEqual(['src/index.ts']);
    const source = files['src/index.ts'] as string;
    expect(violations('src/index.ts', source, RESTLI_PACKAGES)).toEqual([]);
    expect(
      tokens(source)
        .map((t) => t.value)
        .join(' '),
    ).toBe(
      'export { fields , list , literal , record , value , type Written } from @erp/ads-wire-linkedin/restli ;',
    );
  });

  it('has one "." entry and depends on the package it hands on from alone', () => {
    const pkg = JSON.parse(readFileSync(join(restliRoot, 'package.json'), 'utf8'));
    expect(pkg).toMatchObject({ name: '@erp/linkedin-restli', private: true, type: 'module' });
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg.dependencies).toEqual({ '@erp/ads-wire-linkedin': 'workspace:*' });
    expect(pkg).not.toHaveProperty('peerDependencies');
    expect(Object.keys(pkg.devDependencies).filter((name) => name.startsWith('@erp/'))).toEqual([]);
  });

  it.each([
    ['the whole of advertising', "export * from '@erp/ads-wire-linkedin';"],
    ['another file of it', "export { urn } from '@erp/ads-wire-linkedin/ids';"],
    ['its file by the path', "export { value } from '../../ads-wire-linkedin/src/restli.ts';"],
    ['the posts package', "import type { WireRequest } from '@erp/posts';"],
    ['a node: module', "import 'node:fs';"],
  ])('refuses %s', (_name, source) => {
    expect(violations('src/index.ts', source, RESTLI_PACKAGES)).toHaveLength(1);
  });
});

describe('packages/posts-wire-linkedin', () => {
  it('src has only TypeScript and nothing impure', () => {
    const files = readTree(pkgRoot, join(pkgRoot, 'src'));
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.keys(files).filter((file) => !file.endsWith('.ts'))).toEqual([]);
    expect(Object.entries(files).flatMap(([file, source]) => violations(file, source))).toEqual([]);
  });

  it('every test file runs on node, whole and once', () => {
    const files = Object.entries(readTree(pkgRoot, join(pkgRoot, 'test')));
    const code = files.filter(([file]) => file.endsWith('.ts'));
    expect(code.map(([file]) => file)).toContain('test/pure.test.ts');
    expect(code.flatMap(([file, source]) => testViolations(file, source))).toEqual([]);
  });

  it('has one "." entry and depends on posts, the encoding and the hashes alone', () => {
    const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    expect(pkg).toMatchObject({ name: '@erp/posts-wire-linkedin', private: true, type: 'module' });
    expect(pkg.sideEffects).toBe(false);
    expect(pkg.exports).toEqual({ '.': './src/index.ts' });
    expect(pkg.dependencies).toEqual({
      '@erp/linkedin-restli': 'workspace:*',
      '@erp/posts': 'workspace:*',
      '@noble/hashes': 'catalog:',
    });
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
    ['console', "console.log('x');"],
    ['localStorage', "const a = localStorage.getItem('x');"],
    ['import.meta', 'const a = import.meta.url;'],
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
    ['the hour of the machine', 'const a = new Date(0).getHours();'],
    ['the zone of the machine', 'const a = new Date(0).getTimezoneOffset();'],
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
    ['the encoding outside src/request.ts', "import { value } from '@erp/linkedin-restli';"],
    ['the wire of advertising', "import { value } from '@erp/ads-wire-linkedin/restli';"],
    ['a Written made by hand', "const a = { written: 'x&y=1' };"],
    ['it by a text', "const a = { ['written']: 'x&y=1' };"],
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
    // The third holds chance and a clock too.
    for (const name of ['randomBytes', 'asyncLoop']) {
      const impure = `import { ${name} as x } from '@noble/hashes/utils.js';`;
      expect(violations('src/notice.ts', impure)).toHaveLength(1);
    }
  });

  it('allows the encoding to src/request.ts alone, and there no other file of it', () => {
    const source = "import { value, type Written } from '@erp/linkedin-restli';";
    expect(violations('src/request.ts', source)).toEqual([]);
    expect(violations('src/notice.ts', source)).toHaveLength(1);
    const inner = "import { value } from '@erp/linkedin-restli/src/index.ts';";
    expect(violations('src/request.ts', inner)).toHaveLength(1);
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

  const line = '// @vitest-environment node\n';
  it.each([
    ['no environment line', "it('a', () => {});"],
    ['a skipped test', `${line}it.skip('a', () => {});`],
    ['a test skipped in a table', `${line}it.skip.each([1])('a', () => {});`],
    ['a test skipped from inside', `${line}it('a', (t) => t.skip());`],
    ['a single test', `${line}describe.only('a', () => {});`],
    ['a test that must fail', `${line}it.fails('a', () => {});`],
    ['a second try', `${line}it('a', { retry: 2 }, () => {});`],
    ['a test skipped by option', `${line}it('a', { skip: true }, f);`],
    ['a longer time', `${line}it('a', { timeout: 9000 }, f);`],
    ['a longer time at the end', `${line}it('a', () => {}, 9_000);`],
    ['a longer time of a table', `${line}it.each([[1, 2]])('a', () => {}, 9000);`],
    ['a longer time of a group', `${line}describe('a', () => {}, 9000);`],
    ['a longer time of a hook', `${line}beforeEach(() => {}, 9000);`],
    ['a longer time by its name alone', `${line}it('a', { timeout }, f);`],
    ['a longer time by a text', `${line}it('a', { 'timeout': 9000 }, f);`],
    ['a test skipped by a text', `${line}it['skip']('a', f);`],
    ['a test skipped by an option in quotes', `${line}it('a', { 'skip': true }, f);`],
    ['skip taken out of it', `${line}const { skip } = it;`],
    ['a longer time for all', `${line}vi.setConfig({ testTimeout: 9000 });`],
    ['a document', `${line}read('../../${'../do'}cs/a.md');`],
    ['a document by its folder', `${line}join(root, '${'do'}cs', 'a.md');`],
    ['the plan of the build', `${line}read('${'auto'}build/a.md');`],
  ])('refuses in a test file: %s', (_name, source) => {
    expect(testViolations('test/a.test.ts', source)).toHaveLength(1);
  });

  it('allows tables with numbers, words in texts, and a helper without the line', () => {
    const source = `
      it.each([[1, 2], [3, 4]])('timeout: skip, only', (a, b) => f(a, 2));
      const page = 'https://learn.microsoft.com/en-us/linkedin/marketing/community-management';
      const options = { retry: false };
      const words = ['skip'];
      const more = f(['only'], timeout, a ? 'todo' : 'fails');
    `;
    expect(testViolations('test/a.test.ts', line + source)).toEqual([]);
    expect(testViolations('test/walk.ts', source)).toEqual([]);
    expect(testViolations('test/walk.ts', "it.only('a', f);")).toHaveLength(1);
  });
});
