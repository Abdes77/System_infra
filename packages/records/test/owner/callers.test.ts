// Who uses `setRecordOwner`, who writes `owner_id` and who locks a row for a write, read from the
// sources (docs/contracts/records.md §6.17; docs/design/part-40-settings.md section 10). A text scan
// sees names and paths, no values: a name put together at run time passes it, and so does a
// `.set(patch)` whose object is built elsewhere, so each list is also what a reviewer reads. Names in
// comments count too.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// The callers are the frozen list `test/contract/owner-callers.allow.json`. A new one needs its own
// line there, a change of docs/contracts/records.md §6.17 and an independent review
// (docs/design/part-40-settings.md section 10).
const CALLERS: readonly string[] = JSON.parse(
  readFileSync(new URL('../contract/owner-callers.allow.json', import.meta.url), 'utf8'),
);

const INDEX = 'packages/records/src/index.ts';
const OWNER = 'packages/records/src/store/owner.ts';
const WRITE = 'packages/records/src/store/write.ts';

/**
 * Every file that names `owner_id`. `records-split.ts` copies the column with the whole row to the
 * new layout; `generated/render.ts` declares and indexes it in a generated table; `perf/csv.ts`
 * inserts copies of a row with its owner; `lifecycle/export-columns.ts` names the
 * columns an archive holds; in `sources/pipedrive.ts` it is a field of Pipedrive's API,
 * not the column; in `4640_shared_screens.sql` and `share/store.ts` it is a column of
 * `tenant.shared_screens`, who shared a screen, in `personal.ts` of another table, who shared a page of
 * their own, both of no record; the other files read it, declare it
 * or insert it with a new row (`documents.ts` the rows only the system makes).
 */
const NAMES_OWNER_ID: readonly string[] = [
  'packages/db/migrations/tenant/0004_records.sql',
  'packages/db/migrations/tenant/0251_records_v2.sql',
  'packages/db/migrations/tenant/1512_invoicing_tables.sql',
  'packages/db/migrations/tenant/1601_inventory_moves.sql',
  'packages/db/migrations/tenant/1602_inventory_ledger.sql',
  'packages/db/migrations/tenant/1603_inventory_reorder.sql',
  'packages/db/migrations/tenant/4640_shared_screens.sql',
  'packages/db/src/generated/render.ts',
  'packages/db/src/personal.ts',
  'packages/db/src/records-split.ts',
  'packages/db/src/schema/tenant.ts',
  'packages/records/src/contract.ts',
  'packages/records/src/store/documents.ts',
  'packages/records/src/store/get.ts',
  OWNER,
  WRITE,
  'packages/records/src/testing.ts',
  'packages/server-admin/src/lifecycle/export-columns.ts',
  'packages/server/src/intake/sources/pipedrive.ts',
  'packages/server/src/share/store.ts',
  'tools/perf/csv.ts',
  'tools/perf/seed.ts',
  'tools/rehearse/tenant-restore.ts',
];

// ---------- the files ----------

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BUILT = ['node_modules', 'dist', '.next', '.turbo', '.vercel'];
const TEST_DIRS = ['test', 'tests', '__tests__', 'fixtures'];
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|sql)$/;
const TEST_FILE = /\.(test|spec)\.[a-z]+$/;
/** Everything below a package's `src` ships, a folder with the name `test` too. */
const SHIPPED = /^packages\/[^/]+\/src\//;

/** The source files below `dir` (a path from the repository root). */
function sources(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) {
      const skipped =
        BUILT.includes(entry.name) || (TEST_DIRS.includes(entry.name) && !SHIPPED.test(path));
      return skipped ? [] : sources(path);
    }
    return SOURCE.test(entry.name) && !TEST_FILE.test(entry.name) ? [path] : [];
  });
}

const texts = new Map(
  ['packages', 'apps', 'templates', 'tools']
    .flatMap(sources)
    .map((file) => [file, readFileSync(join(root, file), 'utf8')] as const),
);
/** The files for which `scan` holds, sorted. */
const found = (scan: (file: string, text: string) => boolean): string[] =>
  [...texts].flatMap(([file, text]) => (scan(file, text) ? [file] : [])).sort();

// ---------- the scans ----------

const bare = (path: string): string => path.replace(/\.[cm]?[jt]sx?$/, '');

/** Where the text of `file` holds a path to `module` (a file of `packages/records/src`) in quotes. */
function pathsTo(module: string, file: string, text: string): number[] {
  const target = bare(module);
  const inPackage = target.replace('packages/records/src/', '');
  return [...text.matchAll(/(?<=['"`])[^'"`\s]+(?=['"`])/g)].flatMap((match) => {
    const path = bare(match[0]);
    const hit = path.startsWith('.')
      ? posix.join(posix.dirname(file), path) === target
      : path === `@erp/records/${inPackage}` || path.endsWith(`records/src/${inPackage}`);
    return hit ? [match.index] : [];
  });
}

/** True when `file` names `setRecordOwner` or holds a path to `store/owner`. */
const usesSetOwner = (file: string, text: string): boolean =>
  /\bsetRecordOwner\b/.test(text) || pathsTo(OWNER, file, text).length > 0;

/** The files that use the function without being in the list, and the entries that do not use it. */
const compare = (using: readonly string[], callers: readonly string[]) => ({
  unlisted: using.filter((file) => ![INDEX, OWNER, ...callers].includes(file)),
  unused: callers.filter((file) => !using.includes(file)),
});

/**
 * The first argument of each `.set(…)` and the text of each `set: {…}` (an upsert). A query builder
 * takes one argument; what follows a comma is the value of a map (`overlay.ts` of the runtime keeps
 * rows of the device so).
 */
function setClauses(text: string): string[] {
  return [...text.matchAll(/\.set\s*\(|\bset\s*:\s*\{/g)].map((match) => {
    const start = match.index + match[0].length;
    const call = match[0].endsWith('(');
    let depth = 1;
    let end = start;
    for (; end < text.length && depth > 0; end += 1) {
      if (call && depth === 1 && text.charAt(end) === ',') break;
      if ('({['.includes(text.charAt(end))) depth += 1;
      else if (')}]'.includes(text.charAt(end))) depth -= 1;
    }
    return text.slice(start, end);
  });
}

/**
 * True when `text` gives `owner_id` a value: `owner_id =` (a comparison written so counts too),
 * `set (…, owner_id, …) =` or `ownerId` in a `.set(…)`.
 */
const assignsOwner = (_file: string, text: string): boolean =>
  /\bowner_id\b\\?["'`\]]*\s*=(?![=>])/.test(text) ||
  /\bset\s*\([^)]*\bowner_id\b[^)]*\)\s*=/i.test(text) ||
  setClauses(text).some((clause) => /\bownerId\b/.test(clause));

const namesOwnerId = (_file: string, text: string): boolean => /\bowner_id\b/.test(text);

/**
 * True when `file` takes `locked` from `store/write`. Only a list of names between braces without
 * `locked` is free of it; whatever takes the whole module (`import *`, `export *`, a dynamic import)
 * takes `locked` too.
 */
const takesLocked = (file: string, text: string): boolean =>
  pathsTo(WRITE, file, text).some((at) => {
    const statement =
      text
        .slice(0, at)
        .split(/\b(?:import|export)\b/)
        .at(-1) ?? '';
    const names = /^\s*(?:type\s*)?\{([^{}]*)\}\s*from\s*['"`]$/.exec(statement)?.[1];
    return names === undefined || /\blocked\b/.test(names);
  });

// ---------- the tests ----------

const SERVER = 'packages/server/src/x.ts';
const STORE = 'packages/records/src/store/x.ts';

describe('the files that are read', () => {
  it('are the sources of packages, apps, templates and tools without tests and build output', () => {
    const files = [...texts.keys()];
    for (const start of ['packages/server/src/', 'apps/', 'tools/', 'packages/db/migrations/']) {
      expect(
        files.some((file) => file.startsWith(start)),
        start,
      ).toBe(true);
    }
    expect(files).toEqual(expect.arrayContaining([INDEX, OWNER, WRITE]));
    expect(files.filter((file) => /\/(node_modules|dist)\/|\.test\./.test(file))).toEqual([]);
    expect(files).not.toContain('packages/records/test/owner/set-owner.ts');
  });
});

describe('who uses setRecordOwner (records.md §6.17)', () => {
  it.each([
    ['a named import', SERVER, `import { setRecordOwner } from '@erp/records';`, true],
    ['a renamed import', SERVER, `import { setRecordOwner as give } from '@erp/records';`, true],
    [
      'a member of the whole package',
      SERVER,
      `import * as records from '@erp/records';\nawait records.setRecordOwner(deps, t, id, i);`,
      true,
    ],
    [
      'a dynamic import',
      SERVER,
      `const { setRecordOwner: give } = await import('@erp/records');`,
      true,
    ],
    ['a re-export', SERVER, `export { setRecordOwner } from '@erp/records';`, true],
    ['the whole file re-exported', STORE, `export * from './owner.ts';`, true],
    ['the whole file by a dynamic import', STORE, `const m = await import("./owner");`, true],
    [
      'a relative path from another package',
      'packages/server/src/a/b.ts',
      `import * as owner from '../../../records/src/store/owner.ts';`,
      true,
    ],
    ['a path that turns back', STORE, `import * as o from '../store/../store/owner.js';`, true],
    ['a path of the package', SERVER, `import * as o from '@erp/records/store/owner';`, true],
    ['an apostrophe before the path', STORE, `/* don't */ import * as o from './owner.ts';`, true],
    ['another import', SERVER, `import { createRecordStore } from '@erp/records';`, false],
    ['longer names', SERVER, `resetRecordOwner(); setRecordOwners(); setRecordOwnerId();`, false],
    ['another owner file', SERVER, `import { owner } from './store/owner.ts';`, false],
    ['a file with a longer name', STORE, `import { x } from './owner-list.ts';`, false],
  ])('the scan reads %s in %s', (_what, file, text, expected) => {
    expect(usesSetOwner(file, text)).toBe(expected);
  });

  it('a file outside the list and an entry without a use are both found', () => {
    expect(compare([INDEX, OWNER, 'a.ts', 'b.ts'], ['a.ts', 'c.ts'])).toEqual({
      unlisted: ['b.ts'],
      unused: ['c.ts'],
    });
    expect(compare([INDEX, OWNER, 'a.ts'], ['a.ts'])).toEqual({ unlisted: [], unused: [] });
  });

  it('only the listed callers use it, and each of them does', () => {
    const using = found(usesSetOwner);
    expect(using).toEqual(expect.arrayContaining([INDEX, OWNER]));
    expect(compare(using, CALLERS)).toEqual({ unlisted: [], unused: [] });
  });

  it('the package exports it once and under its own name', () => {
    // Under another name a caller would pass the scan above.
    const lines = (texts.get(INDEX) ?? '').split('\n');
    expect(lines.filter((line) => usesSetOwner(INDEX, line))).toEqual([
      `export { type SetOwnerInput, setRecordOwner } from './store/owner.ts';`,
    ]);
  });
});

describe('who writes an owner (records.md §6.8)', () => {
  it.each([
    ['an update', 'update tenant.records set owner_id = $1::uuid', true],
    ['an update over lines', 'set version = 2,\n  owner_id\n  = $1', true],
    ['a quoted column', String.raw`"update t set \"owner_id\"=$1"`, true],
    ['an upsert', 'do update set owner_id = excluded.owner_id', true],
    ['a list of columns', 'update t set (version, owner_id) = (2, $1)', true],
    ['a query builder', 'db.update(t).set({ version: next(1), ownerId: user.id })', true],
    ['a short property', 'db.update(t).set({ ownerId })', true],
    ['an upsert of a query builder', 'onConflictDoUpdate({ target, set: { ownerId: u } })', true],
    ['a chosen object', 'db.update(t).set(give ? { version, ownerId } : { version })', true],
    ['a row kept in a map', 'rows.set(item.id, { id: item.id, ownerId: item.userId })', false],
    ['a selected column', 'select r.owner_id, r.version = 1 from t r', false],
    ['a comparison in code', 'if (raw.owner_id === user) go();', false],
    ['another column', 'update t set co_owner_id = $1, owner_ids = $2', false],
    ['a property outside the set', 'db.update(t).set({ version: 2 }); add({ ownerId });', false],
  ])('the scan reads %s', (_what, text, expected) => {
    expect(assignsOwner(SERVER, text)).toBe(expected);
  });

  it('only store/owner.ts assigns owner_id', () => {
    expect(found(assignsOwner)).toEqual([OWNER]);
  });

  it.each([
    ['a column in SQL', 'insert into t (id, owner_id) values', true],
    ['a column in a list', `const COLUMNS = ['id', 'owner_id'];`, true],
    ['other names', 'co_owner_id owner_ids records_owner_idx ownerId', false],
  ])('the scan of the name reads %s', (_what, text, expected) => {
    expect(namesOwnerId(SERVER, text)).toBe(expected);
  });

  it('only the files of the list name owner_id', () => {
    expect(found(namesOwnerId)).toEqual([...NAMES_OWNER_ID].sort());
  });
});

describe('who may lock a row for a write', () => {
  it.each([
    ['a named import', STORE, `import { idsOf, locked } from './write.ts';`, true],
    ['a renamed import', STORE, `import {\n  locked as lock,\n} from './write.ts';`, true],
    ['a member of the file', STORE, `import * as w from './write.ts';\nw.locked(ctx);`, true],
    ['a dynamic import', STORE, `const { locked } = await import('./write.ts');`, true],
    ['a re-export', INDEX, `export { locked } from './store/write.ts';`, true],
    ['the whole file re-exported', INDEX, `export * from './store/write.ts';`, true],
    ['a relative path', SERVER, `import { locked } from '../../records/src/store/write';`, true],
    ['other names of the file', STORE, `import { create, update } from './write.ts';`, false],
    [
      'the word beside other names',
      STORE,
      `import { create } from './write.ts';\nconst locked = 1;`,
      false,
    ],
    ['a longer name', STORE, `import { blocked, lockedBy } from './write.ts';`, false],
    ['another file', STORE, `import { locked } from './after-write.ts';`, false],
  ])('the scan reads %s in %s', (_what, file, text, expected) => {
    expect(takesLocked(file, text)).toBe(expected);
  });

  it('only store/owner.ts takes locked from store/write.ts', () => {
    expect(found(takesLocked)).toEqual([OWNER]);
  });
});
