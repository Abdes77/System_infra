// The kinds of the files a deletion keeps (`retained_archives_kind_check`): more than one track widens the
// list, each migration replaces it whole, and the migrator applies by number the files a database does not
// have yet. So the newest of them has to hold every kind, on a new database and on one that had the
// migrations of `main` before the track of the ledger came (docs/DECISIONS.md, "T18L merge of main 4").
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { authDb } from '../../src/index.ts';
import { defaultMigrationsDir, migrate } from '../../src/migrate.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const dir = join(defaultMigrationsDir, 'platform');
const textOf = (name: string) => readFileSync(join(dir, name), 'utf8');
/** The migrations that replace the list, in the order the migrator applies them. */
const FILES = readdirSync(dir)
  .sort()
  .filter((name) => textOf(name).includes('add constraint retained_archives_kind_check'));
const kindsIn = (text: string): string[] =>
  [
    ...(
      /check \(+kind.*?(?:in|any) \(([\s\S]*?)\)\s*(?:not valid|\)|$)/i.exec(text)?.[1] ?? ''
    ).matchAll(/'([a-z]+)'/g),
  ].map((m) => String(m[1]));
const ALL = [...new Set(FILES.flatMap((name) => kindsIn(textOf(name))))].sort();

const dbs = scratchDatabases('erp_kept_kinds_');
let db: ScratchDb;
const run = (text: string, params: unknown[] = []) =>
  authDb('migrator', db.env).query(text, params);

/** The kinds the database takes. */
async function taken(): Promise<string[]> {
  const [row] = await run(
    `select pg_get_constraintdef(oid) as def, convalidated as valid from pg_constraint
      where conname = 'retained_archives_kind_check'
        and conrelid = 'platform.retained_archives'::regclass`,
  );
  expect(row?.valid).toBe(true);
  return [...String(row?.def).matchAll(/'([a-z]+)'/g)].map((m) => String(m[1])).sort();
}
/** Takes `names` back: they are not applied, and the list is the one of the file `now`. */
async function without(names: string[], now: string) {
  await run('delete from platform.retained_archives');
  await db
    .connect('migrator')
    .unsafe(textOf(now).replace(/alter table \S+ add column [^;]*;/g, ''))
    .simple();
  await run(
    `delete from meta.schema_migrations where kind = 'platform' and name = any($1::text[])`,
    [names],
  );
}
/** One registered file of `kind`. */
const register = (kind: string) =>
  run(
    `insert into platform.retained_archives
       (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256, expires_at)
     values ($1::uuid, $1::uuid, $2, 'deletion', $3, now(), now(), 1, 1, repeat('a', 64), now())`,
    [uuid(), kind, `retained/${uuid()}/${kind}/x.jsonl.gz`],
  );
const apply = async () =>
  (await migrate({ env: db.env, generated: 'skip', log: () => {} })).applied
    .filter((a) => a.kind === 'platform')
    .map((a) => a.name);

beforeAll(async () => {
  db = await dbs.createMigrated();
}, SCRATCH_TIMEOUT_MS);

describe('the kinds of retained files', () => {
  it('stand all in the newest migration that replaces the list', () => {
    expect(FILES.slice(0, 3)).toEqual([
      '1517_retained_documents.sql',
      '4172_retained_ads.sql',
      '4174_retained_kinds.sql',
    ]);
    expect(kindsIn(textOf(FILES.at(-1) as string)).sort()).toEqual(ALL);
    expect(ALL).toEqual(expect.arrayContaining(['audit', 'adsfunds', 'ledgeraccounts']));
  });

  it('are all taken by a new database', async () => {
    expect(await taken()).toEqual(ALL);
    const [first, ...later] = FILES as [string, ...string[]];
    await without(later, first);
    expect(await taken()).toEqual(['audit', 'documentfiles', 'documents']);
    expect(await apply()).toEqual(later);
    expect(await taken()).toEqual(ALL);
  }, 60_000);

  it("are all taken by a database that had main's migrations first, with files of its kinds", async () => {
    const [, main, ...later] = FILES as [string, string, ...string[]];
    await without(later, main);
    expect(await taken()).not.toContain('ledgeraccounts');
    for (const kind of await taken()) await register(kind);
    expect(await apply()).toEqual(later);
    expect(await taken()).toEqual(ALL);
    for (const kind of ALL) await register(kind);
    await expect(register('unknown')).rejects.toThrow(/retained_archives_kind_check/);
  }, 60_000);
});
