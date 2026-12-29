// @vitest-environment node
// The rules are pure: `src` reads no clock, random number, network or process and keeps no changing module
// state. The words and signs of the code are searched, as the token reader of @erp/ads-signals gives them:
// comments and the content of texts are not code.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tokens } from '../../ads-signals/test/source-tokens.ts';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

const RULES: [string, RegExp][] = [
  ['Date.now', /\bDate\s*\.\s*now\b/],
  ['new Date', /\bnew\s+Date\b/],
  ['performance', /\bperformance\b/],
  ['Math.random', /\bMath\s*\.\s*random\b/],
  ['crypto', /\bcrypto\b/],
  ['process', /\bprocess\b/],
  ['globalThis', /\bglobalThis\b/],
  ['fetch', /\bfetch\b/],
  ['setTimeout', /\bsetTimeout\b/],
  ['eval', /\beval\b/],
  ['Function call', /\bFunction\s*\(/],
  ['Intl', /\bIntl\b/],
];

/** A `let` or `var` outside every pair of braces. */
function hasModuleState(all: ReturnType<typeof tokens>): boolean {
  let depth = 0;
  return all.some(({ kind, value }) => {
    if (kind === 'sign' && value === '{') depth += 1;
    if (kind === 'sign' && value === '}') depth -= 1;
    return depth === 0 && kind === 'word' && (value === 'let' || value === 'var');
  });
}

/** The names of the rules `source` breaks. */
function impurities(source: string): string[] {
  const all = tokens(source);
  const code = all.map(({ kind, value }) => (kind === 'text' ? "''" : value)).join(' ');
  const broken = RULES.filter(([, pattern]) => pattern.test(code)).map(([name]) => name);
  if (hasModuleState(all)) broken.push('module state');
  return broken;
}

describe('packages/units/src is pure', () => {
  // `src/testing/` is for the tests of other packages and may keep state.
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
    (f) => f.endsWith('.ts') && !/^testing[\\/]/.test(f),
  );

  it('reads the files of the rules', () => {
    expect(files).toContain('index.ts');
  });

  it.each(files)('%s', (file) => {
    expect(impurities(readFileSync(join(src, file), 'utf8'))).toEqual([]);
  });

  // `eval` and `Function` are put together, because `pnpm check` (no-eval) refuses them in every file.
  it.each([
    ['Date.now', 'const t = Date.now();'],
    ['new Date', 'const t = new Date(0);'],
    ['performance', 'const t = performance.now();'],
    ['Math.random', 'const r = Math.random();'],
    ['crypto', 'const id = crypto.randomUUID();'],
    ['process', 'const e = process.env;'],
    ['globalThis', 'const g = globalThis;'],
    ['fetch', "const r = fetch('x');"],
    ['setTimeout', 'setTimeout(f, 1);'],
    ['eval', `${'eval'}('1');`],
    ['Function call', `const f = ${'Function'}('return 1');`],
    ['Intl', 'const f = new Intl.NumberFormat();'],
    ['module state', 'let count = 0;'],
    ['module state', 'export var count = 0;'],
    ['module state', 'for (let i = 0; i < 1; i += 1) {}'],
  ])('refuses %s', (rule, source) => {
    expect(impurities(source)).toEqual([rule]);
  });

  it('accepts Date.parse, comments, constants and a let inside a function', () => {
    const source = `
      // Date.now and process are named in a comment only.
      export const t = Date.parse('2026-01-01T00:00:00Z');
      export function sum(xs: number[]) { let s = 0; for (const x of xs) s += x; return s; }
    `;
    expect(impurities(source)).toEqual([]);
  });
});
