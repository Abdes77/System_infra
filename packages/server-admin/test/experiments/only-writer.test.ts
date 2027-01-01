// One file writes the modes and the staff's lists: src/experiments/policy.ts (design part 43, 5.7).
// Every other source is read for a statement that writes one of the two tables, and a planted text
// proves that each form is seen. Then the database itself: the client role writes none of the four
// tables of the guard.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const WRITER = 'packages/server-admin/src/experiments/policy.ts';
/** Where drizzle's table is declared, which is not a use of it. */
const DECLARATION = 'packages/db/src/schema/platform.ts';
const MIGRATIONS = /^packages\/db\/migrations\/platform\/432\d_[^/]+\.sql$/;
const TESTS = /(^|\/)(test|tests|__tests__|e2e)\/|\.test\.[a-z]+$/;
const SKIPPED = new Set([
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.turbo',
  '.vite',
  '.vercel',
]);

const TABLES = '(experiment_kinds|experiment_limit_history)';
/** A name in SQL, also one that a template fills in. */
const NAME = String.raw`(?:"[^"]+"|\$\{[^}]*\}|[\w$]+)`;
const SPACE = String.raw`(?:\s|--[^\n]*\n|/\*[\s\S]*?\*/)`;
const SQL_WRITE = new RegExp(
  String.raw`\b(insert${SPACE}+into|update|delete${SPACE}+from|truncate(?:${SPACE}+table)?|merge${SPACE}+into)` +
    `${SPACE}+(?:only${SPACE}+)?` +
    // Other tables of the same truncate.
    String.raw`(?:${NAME}(?:\s*\.\s*${NAME})?\s*\*?\s*,\s*(?:only\s+)?)*` +
    String.raw`(?:${NAME}\s*\.\s*)?"?${TABLES}\b`,
  'gi',
);
/** Drizzle's tables: whoever does not declare them has no use for them but a statement. */
const DRIZZLE = /\b(experimentKinds|experimentLimitHistory)\b/g;

const writesIn = (text: string): string[] =>
  [...text.matchAll(SQL_WRITE), ...text.matchAll(DRIZZLE)].map(([found]) => found);

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    const path = relative(ROOT, full).replaceAll('\\', '/');
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) yield* sources(full);
    } else if (entry.isFile() && /\.(ts|mjs|sql)$/.test(entry.name) && !TESTS.test(path)) {
      yield path;
    }
  }
}

describe('the modes and the lists have one writer', () => {
  it('no other file of packages, apps and tools writes them', () => {
    const files = ['packages', 'apps', 'tools']
      .flatMap((dir) => [...sources(join(ROOT, dir))])
      .filter((path) => !MIGRATIONS.test(path) && path !== DECLARATION);
    // The walk reaches each of the three, and each sort of file.
    expect(files.length).toBeGreaterThan(1_000);
    for (const start of ['packages/server/src/', 'apps/worker/', 'tools/checks/']) {
      expect(files.some((path) => path.startsWith(start))).toBe(true);
    }
    expect(files.some((path) => path.endsWith('.sql'))).toBe(true);
    const writers = files.filter((path) => writesIn(readFileSync(join(ROOT, path), 'utf8')).length);
    expect(writers).toEqual([WRITER]);
  });

  it.each([
    ['insert', 'insert into platform.experiment_kinds (kind) values ($1)'],
    ['insert, over lines', 'INSERT\n  INTO "platform"."experiment_limit_history"\n (kind)'],
    ['update', 'update platform.experiment_kinds set mode = null'],
    ['update only', 'update only platform.experiment_kinds k set mode = null'],
    ['update without a schema', 'update experiment_kinds set mode = null'],
    ['a schema that is filled in', `update \${schema}.experiment_kinds set mode = null`],
    ['in a with', 'with x as (update platform.experiment_kinds set rev = 1) select 1'],
    ['delete', 'delete from platform.experiment_limit_history where kind = $1'],
    ['delete with a comment', 'delete /* old */ from -- all\n platform.experiment_kinds'],
    ['truncate', 'truncate platform.experiment_kinds'],
    ['truncate of several', 'truncate table platform.tenants, platform.experiment_limit_history'],
    ['merge', 'merge into platform.experiment_kinds k using (select 1) s on true'],
    ['drizzle, insert', 'db.insert(experimentKinds).values({ kind })'],
    ['drizzle, update', 'db.update(schema.experimentLimitHistory).set({ reason })'],
    ['drizzle under another name', `import { experimentKinds as k } from '../schema/platform.ts'`],
  ])('sees a planted %s', (_, text) => {
    expect(writesIn(`const before = 1;\n${text};\n`)).toHaveLength(1);
  });

  it('takes a read and another table for what they are', () => {
    for (const text of [
      'select kind from platform.experiment_kinds where kind = $1 for update',
      'select * from platform.experiment_limit_history order by limits_rev desc',
      'insert into platform.experiment_applies (kind) select kind from platform.experiment_kinds',
      'update platform.experiments set rev = 2; select 1 from platform.experiment_kinds',
      'update platform.experiment_kinds_old set rev = 2',
    ]) {
      expect(writesIn(text), text).toEqual([]);
    }
  });
});

describe('the client role', () => {
  const TABLES_OF_GUARD = [
    'experiment_kinds',
    'experiment_limit_history',
    'experiment_applies',
    'experiment_touches',
  ];
  const codeOf = (statement: string) =>
    withConn('client', 'platform', async (c) => {
      // Rolled back with the connection, should the database ever let one through.
      await c.query('begin');
      return c.query(statement).then(
        () => 'written',
        (error: { code?: string }) => error.code,
      );
    });

  it.each(TABLES_OF_GUARD)('may not write platform.%s in any way', async (table) => {
    for (const statement of [
      `insert into platform.${table} (kind) values ('policy_in.client')`,
      `update platform.${table} set kind = kind`,
      `delete from platform.${table}`,
      `truncate platform.${table}`,
      `merge into platform.${table} t using (select 1) s on true when matched then delete`,
    ]) {
      expect(await codeOf(statement), statement).toBe('42501');
    }
  });
});
