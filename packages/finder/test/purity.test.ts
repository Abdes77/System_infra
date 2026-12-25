// @vitest-environment node
// `src` is pure: it imports only relative files inside `src`, `tldts` and `libphonenumber-js`, and
// names no clock, no randomness, no network and nothing of the machine it runs on. The reader of
// tokens is the one of @erp/ads-signals: no comment or text is taken for code.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { endsValue, type Token, tokens } from '../../ads-signals/test/source-tokens.ts';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

/** The two packages, a subpath of them, or an old version under the alias `-v<number>`. */
const PACKAGE = /^(?:tldts|libphonenumber-js)(?:-v\d+)?(?:\/[\w-]+)*$/;
const REFUSED = new Set(
  'process globalThis performance crypto fetch eval Function localeCompare setTimeout'.split(' '),
);

function importViolation(file: string, spec: string): string | undefined {
  if (PACKAGE.test(spec)) return undefined;
  const inside =
    /^\.\.?\/[\w./-]+$/.test(spec) && posix.join(posix.dirname(file), spec).startsWith('src/');
  return inside ? undefined : `imports ${spec}`;
}

/** One line per violation in one file of `src`; `file` is its path from the package folder. */
function violations(file: string, source: string): string[] {
  const all: Token[] = tokens(source);
  const found: string[] = [];
  const is = (at: number, value: string) => all[at]?.kind !== 'text' && all[at]?.value === value;
  // `x.name`, `x?.name`, `x['name']` and `x?.['name']`
  const member = (at: number) => {
    const name = is(at + 1, '?.') && is(at + 2, '[') ? at + 3 : at + 2;
    return ['.', '?.', '['].some((sign) => is(at + 1, sign)) ? all[name]?.value : undefined;
  };
  // `const { random } = Math`: the members of `x` are taken out by name.
  const takenApart = (at: number) => is(at - 1, '=') && is(at - 2, '}') && !member(at);
  if (/^\s*\/\/\/\s*<reference/m.test(source)) found.push(`${file} has a reference directive`);
  for (const [at, { kind, value, line }] of all.entries()) {
    const refuse = (what: string) => found.push(`${file}:${line} ${what}`);
    if (kind === 'text') {
      // A member named by a text: `text['localeCompare']`, but no list: `return ['process']`.
      const named = is(at - 1, '[') && (endsValue(all, at - 2) || is(at - 2, '?.'));
      if (named && (REFUSED.has(value) || value.startsWith('toLocale'))) refuse(value);
      continue;
    }
    if (kind !== 'word') continue;
    if (value === 'import' || value === 'from' || value === 'require') {
      if (is(at - 1, '.')) continue;
      let spec: Token | undefined;
      if (is(at + 1, '(')) {
        spec = all[at + 2];
        if (spec?.kind !== 'text' || !is(at + 3, ')')) refuse('an import that no plain text names');
      } else spec = all[at + 1];
      const wrong = spec?.kind === 'text' ? importViolation(file, spec.value) : undefined;
      if (wrong) refuse(wrong);
    }
    if (REFUSED.has(value) || value.startsWith('toLocale')) refuse(value);
    if (value === 'Intl' && file !== 'src/days.ts') refuse('Intl');
    if (value === 'Math' && (member(at) === 'random' || takenApart(at))) refuse('Math.random');
    if (value === 'Date') {
      const noArgument = is(at + 1, '(') && is(at + 2, ')');
      if (member(at) === 'now' || takenApart(at)) refuse('Date.now');
      else if (noArgument || (is(at - 1, 'new') && !is(at + 1, '('))) {
        refuse('the clock of new Date()');
      }
    }
  }
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return entry.name.endsWith('.json') ? [] : [relative(pkgRoot, full).split(sep).join('/')];
  });
}

describe('packages/finder/src is pure', () => {
  it('has no violation in any file', () => {
    const files = sources(join(pkgRoot, 'src'));
    expect(files).toContain('src/index.ts');
    expect(files.flatMap((f) => violations(f, readFileSync(join(pkgRoot, f), 'utf8')))).toEqual([]);
  });

  it('has the two runtime packages, old versions of them and no other in its manifest', () => {
    const manifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));
    const names = Object.keys(manifest.dependencies);
    expect(names).toEqual(expect.arrayContaining(['libphonenumber-js', 'tldts']));
    expect(names.filter((name) => name.includes('/') || !PACKAGE.test(name))).toEqual([]);
  });

  it('accepts what is allowed', () => {
    const source = [
      "import { a } from './internal/a.ts';",
      "import words from './data/w.json' with { type: 'json' };",
      "import { getDomain } from 'tldts';",
      "import { parse } from 'libphonenumber-js/max';",
      "import { old } from 'tldts-v1';",
      "export * from 'libphonenumber-js-v2/max';",
      '// Date.now, process and fetch in a comment, from "zod"',
      "const text = 'new Date() and Math.random';",
      "function words() { return ['process', 'fetch']; }",
      'const d = new Date(value); const e = Date.UTC(2026, 0, 1); const f = Math.round(1);',
    ].join('\n');
    expect(violations('src/a.ts', source)).toEqual([]);
    expect(violations('src/days.ts', "new Intl.DateTimeFormat('en-GB');")).toEqual([]);
  });

  // Some are put together here, because `pnpm check` (no-eval) reads the text of every file.
  it.each([
    "import { x } from '@erp/db';",
    "import { x } from 'zod';",
    "import { x } from 'node:fs';",
    "import { x } from 'tldts-experimental';",
    "import x from '../test/x.ts';",
    "import x from '/etc/x.ts';",
    "export * from 'zod';",
    "import'zod';",
    `const m = await import${"('zod')"};`,
    `const m = await import${'(name)'};`,
    "const m = require('fs');",
    '/// <reference types="node" />',
    'const t = Date.now();',
    "const t = Date['now']();",
    "const t = Date?.['now']();",
    'const { now } = Date;',
    'const t = new Date();',
    'const t = new Date;',
    'const t = Date();',
    'const r = Math.random();',
    'const { random } = Math;',
    'const e = process.argv;',
    'const g = globalThis;',
    'const p = performance.now();',
    'const id = crypto.randomUUID();',
    "await fetch('https://example.org');",
    `const v = eval${"('1')"};`,
    `const f = new Function${"('return 1')"};`,
    'const s = n.toLocaleString();',
    "const s = n['toLocaleDateString']();",
    "const s = text.trim()['toLocaleUpperCase']();",
    "const s = text?.['toLocaleUpperCase']();",
    'const c = a.localeCompare(b);',
    'setTimeout(done, 1);',
    "new Intl.Collator('sv');",
  ])('refuses %s', (source) => {
    expect(violations('src/a.ts', source)).toHaveLength(1);
  });
});
