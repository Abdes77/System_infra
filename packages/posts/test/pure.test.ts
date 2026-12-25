// @vitest-environment node
// `src` is pure: it imports nothing from outside `src` but the packages listed for a file, and names no
// clock, no chance, no process and no locale. Only `src/time.ts` reads and writes times.
// The files are read as the tokens of `source-tokens.ts` of @erp/ads-signals, so no comment or text
// hides a name or makes one.
import { readdirSync, readFileSync } from 'node:fs';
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

/** The packages a file of `src` may import, by its path from the package. */
const PACKAGES: Readonly<Record<string, readonly string[]>> = {
  'src/finders.ts': ['tlds'],
  'src/kinds.ts': ['zod'],
  'src/rules/schema.ts': ['zod'],
  'src/stand-in/words.ts': ['emoji-regex', 'tlds'],
  'src/text.ts': ['emoji-regex'],
  'src/time.ts': ['@date-fns/tz'],
};

/** The one file that may use `Date.parse`, `Date.UTC` and `new Date(<one argument>)`. */
const TIME_FILE = 'src/time.ts';

/**
 * The check and the pretended networks judge the same post with code of their own
 * (autobuild/archive/TPO9/steps/TPO9-DEFINITIONS.md); neither may read the other's, or their agreement proves nothing.
 * The entry hands on the check, so the pretended networks may not import it either.
 */
const CHECK_SIDE = /^src\/(?:check|(?:finders|text|files)\.ts$)/;
const STAND_IN = /^src\/stand-in(?:\/|\.ts$)/;
/** What `src/stand-in/` may import of `src` besides its own files, and what of it as types alone. */
const STAND_IN_READS = /^src\/(?:rules\/[\w.-]+|limits\.ts|time\.ts)$/;
const STAND_IN_TYPES = /^src\/(?:doc|rules|wire)\.ts$/;

function crosses(file: string, target: string, isType: boolean): boolean {
  if (!STAND_IN.test(file)) return CHECK_SIDE.test(file) && STAND_IN.test(target);
  if (STAND_IN.test(target) || STAND_IN_READS.test(target)) return false;
  return !(isType && STAND_IN_TYPES.test(target));
}

/** Whether the import or export that ends with the path at `at` begins with `import type` or `export type`. */
function isTypeOnly(all: Token[], at: number): boolean {
  let k = at;
  while (k > 0 && !(all[k]?.kind === 'word' && /^(?:import|export)$/.test(all[k]?.value ?? ''))) {
    k -= 1;
  }
  return all[k + 1]?.value === 'type' && all[k + 2]?.value !== 'from';
}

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

/** One line per refused thing in `source`; `file` is its path from the package (`src/harm.ts`). */
export function violations(file: string, source: string, packages = PACKAGES): string[] {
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
      const target = posix.normalize(posix.join(posix.dirname(file), spec));
      const inSrc = /^\.\.?\/[\w./-]+$/.test(spec) && target.startsWith('src/');
      if (!inSrc && !packages[file]?.includes(spec)) {
        refuse(at, `imports ${spec}, which is no relative path inside src`);
      } else if (inSrc && crosses(file, target, isTypeOnly(all, at))) {
        refuse(at, `imports ${spec}: the check and the pretended networks are written apart`);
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

describe('packages/posts/src', () => {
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

  it('allows a package only to the file it is listed for', () => {
    const listed = { 'src/a.ts': ['some-package'] };
    const source = "import { x } from 'some-package';";
    expect(violations('src/a.ts', source, listed)).toEqual([]);
    expect(violations('src/b.ts', source, listed)).toHaveLength(1);
    expect(violations('src/a.ts', source)).toHaveLength(1);
  });

  it.each([
    ['src/check.ts', "import { judge } from './stand-in/judge.ts';"],
    ['src/check/words.ts', "import type { T } from '../stand-in/judge.ts';"],
    ['src/check-more.ts', "export { judge } from './check/../stand-in/index.ts';"],
    ['src/finders.ts', "import './stand-in/judge.ts';"],
    ['src/stand-in/judge.ts', "import { checkPost } from '../check.ts';"],
    ['src/stand-in/judge.ts', "import { hiddenSigns } from '../check/signs.ts';"],
    ['src/stand-in/judge.ts', "import type { Found } from '../finders.ts';"],
    ['src/stand-in/a/b.ts', "export { countText } from '../../text.ts';"],
    ['src/stand-in/judge.ts', "import { shapesFor } from '../files.ts';"],
    ['src/stand-in/judge.ts', "import { checkPost } from '../index.ts';"],
    ['src/stand-in/judge.ts', "import { countText } from '../text.ts';"],
    ['src/stand-in/judge.ts', "import '../text.ts';"],
    ['src/stand-in/judge.ts', "import { type CountWay, countText } from '../text.ts';"],
    ['src/stand-in/judge.ts', "import { POST_KINDS } from '../kinds.ts';"],
    ['src/stand-in/judge.ts', "import { nextTarget } from '../target.ts';"],
    ['src/stand-in/judge.ts', "import { slotRoom } from '../slots.ts';"],
    ['src/stand-in/judge.ts', "import { hiddenSigns } from '../check-more.ts';"],
    ['src/stand-in/judge.ts', "import { POST_ISSUE_CODES } from '../doc.ts';"],
    ['src/stand-in/judge.ts', "import { type PostDoc, POST_ISSUE_CODES } from '../doc.ts';"],
  ])('refuses in %s: %s', (file, source) => {
    expect(violations(file, source)).toHaveLength(1);
  });

  it('allows both sides the types, the rules, the limits and the times', () => {
    const source = `
      import type { PostDoc } from '../doc.ts';
      import { rulesOf } from '../rules/index.ts';
      import { OUR_LIMITS } from '../limits.ts';
      import { msOf } from '../time.ts';
    `;
    expect(violations('src/check/a.ts', source)).toEqual([]);
    expect(violations('src/stand-in/a.ts', source)).toEqual([]);
  });

  it('leads from the pretended networks to no file of the check, or any other than these', () => {
    const files = readTree(join(pkgRoot, 'src'));
    const reached = new Set<string>();
    const follow = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      const all = tokens(files[file] ?? '');
      for (const [at, { kind, value }] of all.entries()) {
        const spec = all[at + 1];
        const isPath = kind === 'word' && (value === 'from' || value === 'import');
        if (!isPath || spec?.kind !== 'text' || !spec.value.startsWith('.')) continue;
        if (!isTypeOnly(all, at)) follow(posix.join(posix.dirname(file), spec.value));
      }
    };
    follow('src/stand-in/index.ts');
    follow('src/stand-in/contract.ts');
    expect([...reached].filter((file) => file.endsWith('.ts')).sort()).toEqual([
      'src/limits.ts',
      'src/rules.ts',
      'src/rules/index.ts',
      'src/rules/schema.ts',
      ...Object.keys(files).filter((file) => file.startsWith('src/stand-in/')),
      'src/time.ts',
    ]);
  });

  it('allows members of Math, imports inside src and names in texts', () => {
    const source = `
      // Date.now() and process in a comment
      import type { T } from './sub/b.ts';
      export { a } from './a.ts';
      const n = Math.floor(1.5);
      const text = 'Math.random(), Date.parse and fetch';
    `;
    expect(violations('src/a.ts', source)).toEqual([]);
  });
});
