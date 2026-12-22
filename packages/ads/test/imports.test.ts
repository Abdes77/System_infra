// @vitest-environment node
// What `src` may import and what it may not contain (autobuild/steps/TADK-common.md, "Never"):
// the gate loads `src/index.ts` with plain `node`, and equal inputs must give equal outputs.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const PACKAGES = ['@erp/money', '@erp/workflow/canonical', 'zod', 'get-east-asian-width'];
/** The only files whose values the simulated platform may use; all else it may only type with. */
const SIMULATE_VALUES = ['src/capabilities.ts', 'src/calendar.ts'];

/** The source without comments; strings stay, so `'https://…'` does not start a comment. */
export function withoutComments(source: string): string {
  const token =
    /\\.|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/.*/g;
  return source.replace(token, (t) => (t.startsWith('//') || t.startsWith('/*') ? ' ' : t));
}

/** Module specifiers of `source`; `typeOnly` only for `import type` and `export type`. */
export function imports(source: string): { spec: string; typeOnly: boolean }[] {
  const code = withoutComments(source);
  const patterns = [
    /\b(?:import|export)\b\s*(type\s+(?!from\b))?(?:[^'"();=]*?\bfrom\b\s*)?['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*()['"`]([^'"`]+)['"`]/g,
    /\brequire\s*\(\s*()['"`]([^'"`]+)['"`]/g,
  ];
  return patterns.flatMap((re) =>
    [...code.matchAll(re)].map((m) => ({ spec: m[2] as string, typeOnly: Boolean(m[1]) })),
  );
}

const inSimulate = (file: string) => file.startsWith('src/simulate/');

/** `files` maps a path relative to the package folder to its source. One line per violation. */
export function importViolations(files: Record<string, string>): string[] {
  const errors: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    for (const { spec, typeOnly } of imports(source)) {
      const refuse = (why: string) => errors.push(`${file} imports ${spec}, ${why}`);
      if (spec.endsWith('.json')) {
        refuse('a JSON file');
      } else if (!spec.startsWith('./') && !spec.startsWith('../')) {
        if (!PACKAGES.includes(spec) && !spec.startsWith('@noble/hashes/')) {
          refuse('which is not an allowed package');
        }
      } else {
        const target = posix.join(posix.dirname(file), spec);
        if (!target.startsWith('src/')) refuse('which leaves src');
        else if (!target.endsWith('.ts')) refuse('without .ts');
        else if (!inSimulate(file) && inSimulate(target)) refuse('the simulated platform');
        else if (inSimulate(file) && !inSimulate(target)) {
          if (!typeOnly && !SIMULATE_VALUES.includes(target)) refuse('a value it may not use');
        }
      }
    }
  }
  return errors;
}

const FORBIDDEN: [name: string, pattern: RegExp][] = [
  ['a clock', /\bDate\s*\.\s*now\b|\bperformance\s*\.\s*now\b/],
  ['a clock', /\bnew\s+Date\b(?!\s*\(\s*[^)\s])/],
  ['a clock', /(?<![.\w$])(?<!\bnew\s+)Date\s*\(\s*\)/],
  ['randomness', /\bMath\s*\.\s*random\b|\brandomUUID\b|\bgetRandomValues\b/],
  ['the locale', /\btoLocale\w*/],
  ['export *', /\bexport\s*(?:type\s*)?\*/],
  ['a Node global', /(?<![.\w$])(?:process|Buffer|__dirname|__filename|require)\s*[.([]/],
  ['enum', /\benum\s+[A-Za-z_$]/],
  ['namespace', /\b(?:namespace|module)\s+[A-Za-z_$][\w$.]*\s*\{/],
  [
    'a parameter property',
    /\bconstructor\s*\([^)]*\b(?:public|private|protected|readonly|override)\s+[\w$]/,
  ],
];

/** One line per thing `src` may not contain. */
export function nameViolations(files: Record<string, string>): string[] {
  return Object.entries(files).flatMap(([file, source]) => {
    const code = withoutComments(source);
    return FORBIDDEN.filter(([, re]) => re.test(code)).map(([name]) => `${file} has ${name}`);
  });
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

describe('src of packages/ads', () => {
  const files = readTree(join(pkgRoot, 'src'));

  it('has files and no forbidden import', () => {
    expect(Object.keys(files)).toContain('src/index.ts');
    expect(Object.keys(files)).toContain('src/simulate/index.ts');
    expect(importViolations(files)).toEqual([]);
  });

  it('has no forbidden name', () => {
    expect(nameViolations(files)).toEqual([]);
  });
});

describe('the import rules', () => {
  const one = (file: string, source: string) => importViolations({ [file]: source });

  it('accepts the allowed packages and relative imports inside src', () => {
    const source = [
      "import { isRate } from '@erp/money';",
      "import { canonicalJson } from '@erp/workflow/canonical';",
      "import { sha256 } from '@noble/hashes/sha2.js';",
      "import { z } from 'zod';",
      "import { eastAsianWidth } from 'get-east-asian-width';",
      "export type { A } from './a.ts';",
      "// import x from '@erp/db';",
      "const u = 'https://x.test'; /* import y from 'node:fs'; */",
    ].join('\n');
    expect(one('src/index.ts', source)).toEqual([]);
  });

  it('accepts what the simulated platform may use', () => {
    const source = [
      "import { world } from './world.ts';",
      "import type { Change } from '../index.ts';",
      "export type { SpendRule } from '../capabilities.ts';",
      "import { CAPABILITIES } from '../capabilities.ts';",
      "import { dayOf } from '../calendar.ts';",
      "import { z } from 'zod';",
    ].join('\n');
    expect(one('src/simulate/index.ts', source)).toEqual([]);
  });

  it.each([
    ["import { x } from '@erp/db';"],
    ["import { x } from '@erp/workflow';"],
    ["import { x } from '@erp/money/src/rates.ts';"],
    ["import Big from 'big.js';"],
    ["import { readFileSync } from 'node:fs';"],
    ["const m = await import('@erp/db');"],
    ["const m = require('fs');"],
    ["type T = import('@erp/db').Db;"],
  ])('refuses the package in %s', (source) => {
    expect(one('src/a.ts', source)).toHaveLength(1);
  });

  it('refuses a path leaving src, an absolute path, JSON and a missing .ts', () => {
    expect(one('src/a.ts', "import x from '../test/x.ts';")).toHaveLength(1);
    expect(one('src/a.ts', "import x from '/etc/x.ts';")).toHaveLength(1);
    expect(one('src/a.ts', "import x from './x.json' with { type: 'json' };")).toHaveLength(1);
    expect(one('src/a.ts', "import { x } from './x';")).toHaveLength(1);
  });

  it('keeps the simulated platform out of the rest of src', () => {
    const source = "export { createSimPlatform } from './simulate/index.ts';";
    expect(one('src/index.ts', source)).toHaveLength(1);
    expect(one('src/a.ts', "import type { S } from './simulate/index.ts';")).toHaveLength(1);
  });

  it.each([
    ["import { x } from '../spend.ts';"],
    ["import { type Change } from '../change.ts';"],
    ["export { changeKey } from '../change.ts';"],
    ["import type from '../spend.ts';"],
  ])('refuses in the simulated platform the value of %s', (source) => {
    expect(one('src/simulate/index.ts', source)).toHaveLength(1);
  });
});

describe('the forbidden names', () => {
  it.each([
    ['const t = Date.now();'],
    ['const t = performance.now();'],
    ['const t = new Date();'],
    ['const t = new Date;'],
    ['const t = Date();'],
    ['const r = Math.random();'],
    ['const r = crypto.randomUUID();'],
    ['const s = n.toLocaleString();'],
    ["export * from './a.ts';"],
    ['const e = process.cwd();'],
    ["const b = Buffer.from('a');"],
    ['enum A { B }'],
    ['namespace A { export const b = 1; }'],
    ['class A { constructor(private readonly b: number) {} }'],
    ["const u = 'https://x.test'; const t = Date.now();"],
    ['const re = /^https:\\/\\//; const t = Date.now();'],
  ])('finds %s', (source) => {
    expect(nameViolations({ 'src/a.ts': source })).toHaveLength(1);
  });

  it('accepts a date from an argument, and the names in comments', () => {
    const source = [
      'const d = new Date(at);',
      'const e = new Date(Date.UTC(2027, 0, 1));',
      '// Date.now() and Math.random() are not used.',
      '/** No enum A, no toLocaleString. */',
    ].join('\n');
    expect(nameViolations({ 'src/a.ts': source })).toEqual([]);
  });
});
