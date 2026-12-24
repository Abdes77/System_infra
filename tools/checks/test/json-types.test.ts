// The json-types check beside its fixtures: the forms of a call it must accept, and the ways a
// connection without the shared types could hide.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '..', 'json-types.mjs');
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'json-types-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
/** The errors of the check for the files of the root, without their indent. */
const errors = () => {
  const r = spawnSync('node', [script, root], { encoding: 'utf8' });
  if (r.status === 0) return [];
  expect(r.stderr).toMatch(/^json-types check failed:/);
  return r.stderr
    .split('\n')
    .filter((l) => l.startsWith('  '))
    .map((l) => l.trim());
};
const errorsOf = (body: string, rel = 'packages/db/src/a.ts') => {
  put(rel, body);
  return errors();
};
const HEAD =
  "import postgres from 'postgres';\nimport { JSON_TYPES } from './json-types.ts';\ndeclare const url: string;\ndeclare const o: object;\n";
const NO_TYPES = 'opens a connection without `types: JSON_TYPES`';

describe('json-types check', () => {
  it.each([
    ['the types last', 'export const a = postgres(url, { max: 1, types: JSON_TYPES });'],
    ['the types after a spread', 'export const a = postgres(url, { ...o, types: JSON_TYPES });'],
    ['one options object', "export const a = postgres({ host: 'x', types: JSON_TYPES });"],
    ['a comment and a text', "// postgres(url)\nexport const a = 'postgres(url)';"],
    ['the driver as a type', 'export type Sql = ReturnType<typeof postgres> | postgres.Sql;'],
  ])('passes %s', (_name, body) => {
    expect(errorsOf(`${HEAD}${body}\n`)).toEqual([]);
  });

  it.each([
    ['no options', 'export const a = postgres(url);'],
    ['options from elsewhere', 'export const a = postgres(url, o);'],
    ['a spread after the types', 'export const a = postgres(url, { types: JSON_TYPES, ...o });'],
    ['other types', 'const T = {};\nexport const a = postgres(url, { types: T });'],
    ['the types deeper', 'export const a = postgres(url, { connection: { types: JSON_TYPES } });'],
    ['a cast around the driver', 'export const a = (postgres as any)(url, { max: 1 });'],
    ['many lines', 'export const a = postgres(\n  url,\n  {\n    max: 1,\n  },\n);'],
  ])('refuses %s', (_name, body) => {
    const found = errorsOf(`${HEAD}${body}\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(NO_TYPES);
  });

  it('knows the driver by the name the file gives it, and the constant by where it comes from', () => {
    expect(errorsOf("import pg from 'postgres';\nexport const a = pg('x');\n")).toEqual([
      `packages/db/src/a.ts:2: ${NO_TYPES}`,
    ]);
    expect(
      errorsOf(
        "const { default: open } = await import('postgres');\nexport const a = open('x');\n",
        'tools/x/a.mjs',
      ),
    ).toContain(`tools/x/a.mjs:2: ${NO_TYPES}`);
    rmSync(join(root, 'packages'), { recursive: true });
    expect(
      errorsOf(
        "import postgres from 'postgres';\nimport { JSON_TYPES } from './mine.ts';\nexport const a = postgres('x', { types: JSON_TYPES });\n",
        'tools/x/a.mjs',
      ),
    ).toEqual([`tools/x/a.mjs:3: ${NO_TYPES}`]);
  });

  it.each([
    ['another name', 'const make = postgres;\nexport const a = make(url);'],
    ['an argument', 'export const a = [url].map(postgres);'],
    ['a shorthand member', 'export const a = { postgres };'],
    ['an export', 'export { postgres };'],
    ['a default export', 'export default postgres;'],
  ])('refuses the driver handed on as %s', (_name, body) => {
    const found = errorsOf(`${HEAD}${body}\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('hands the driver on');
  });

  it.each([
    ["export * from 'postgres';", 'hands the driver on'],
    ["export { default } from 'postgres';", 'hands the driver on'],
    ["import * as pg from 'postgres';\npg.default('x');", 'loads the driver in a way'],
    ["export const a = (await import('postgres')).default('x');", 'loads the driver in a way'],
    ["export const a = require('postgres')('x');", 'loads the driver in a way'],
    ["export const a = (await import(`postgres`)).default('x');", 'loads the driver in a way'],
    ["export const a = require(('postgres' as string))('x');", 'loads the driver in a way'],
    [
      "import { createRequire } from 'node:module';\nexport const a = createRequire(import.meta.url)('postgres')('x');",
      'loads the driver in a way',
    ],
    [
      "import module from 'node:module';\nconst load = module.createRequire(import.meta.url);\nexport const a = load('postgres')('x');",
      'loads the driver in a way',
    ],
  ])('refuses %s', (body, why) => {
    const found = errorsOf(`${body}\n`);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain(why);
  });

  it('refuses a second copy of the types, and a further call in a listed file', () => {
    expect(errorsOf('export const T = { json: { to: 114 }, jsonb: { to: 3802 } };\n')).toHaveLength(
      2,
    );
    rmSync(join(root, 'packages'), { recursive: true });
    const one = "import postgres from 'postgres';\nexport const a = postgres('x', { max: 1 });\n";
    expect(errorsOf(one, 'tools/backup/run.mjs')).toEqual([]);
    const two = errorsOf(`${one}export const b = postgres('x');\n`, 'tools/backup/run.mjs');
    expect(two).toHaveLength(2);
    expect(two[1]).toMatch(/^tools\/backup\/run\.mjs:3: .*\(1 listed: /);
  });

  it('leaves tests alone, and only tests', () => {
    const plain = "import postgres from 'postgres';\nexport const a = postgres('x');\n";
    for (const rel of ['packages/db/test/a.ts', 'tools/x/test/a.ts', 'tools/x/a.test.ts']) {
      put(rel, plain);
    }
    expect(errors()).toEqual([]);
    for (const rel of ['packages/db/src/test/a.ts', 'apps/x/server/a.ts', 'tools/x/tests.mjs']) {
      put(rel, plain);
    }
    expect(errors()).toHaveLength(3);
  });
});
