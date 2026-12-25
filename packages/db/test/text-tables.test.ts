// The wordings of the platform's own mails (TAB6S02, autobuild/SPEC.md Q43.603, platform migration
// 4350): each check refuses a value that breaks only it; a wording of another group cannot be put
// into use; staff's process adds a wording and never changes or deletes one; a tenant's process
// reaches the words through `texts_in_use()` alone, which answers one row per wording in use.
// Every row lies in a transaction that is rolled back: other test files send mails at the same time.
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi, textsInUseOf } from '../src/platform-api.ts';
import * as drizzlePlatform from '../src/schema/platform.ts';
import { withConn } from '../src/testing.ts';
import { DENIED, inTenant } from './contract/support.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN = '23503';
const NOT_NULL = '23502';
const TABLES = ['text_versions', 'texts_in_use'] as const;
type Table = (typeof TABLES)[number];
const NOW = '2026-01-02T10:00:00Z';
const LATER = '2026-01-03T10:00:00Z';
/** Groups of this run: no other test file waits for a row of this one. */
const RUN = `t${newId().replaceAll('-', '').slice(-12)}`;
const [FIRST, SECOND] = [`${RUN}.a`, `${RUN}.b`];

/** One transaction as `role`, rolled back. */
const inTx = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant(role, 'platform', null, fn);

let sums = 0;
/** A check sum no other row of this file has. */
const sum = (): string => (++sums).toString(16).padStart(64, '0');

/** A valid row of `table`, with `over` set on it. */
function rowOf(table: Table, over: JsonObject = {}): JsonObject {
  if (table === 'texts_in_use')
    return { group_key: FIRST, version_id: null, updated_at: NOW, ...over };
  const texts = { 'mail.subject': { en: 'Hello' } };
  const row = { id: newId(), group_key: FIRST, texts, sha256: sum(), origin: 'staff', at: NOW };
  return { ...row, ...over };
}

/** Runs one statement in a savepoint: the rows it reached, or `<SQLSTATE> <constraint>`. */
async function attempt(c: SqlRunner, text: string, params: readonly unknown[] = []) {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(`with x as (${text} returning 1) select count(*)::int as n from x`, [
      ...params,
    ]);
    await c.query('release savepoint attempt');
    return Number(rows[0]?.n);
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name } = e as { code?: string; constraint_name?: string };
    return `${code ?? String(e)} ${constraint_name ?? ''}`.trim();
  }
}
const insert = (c: SqlRunner, table: Table, row: JsonObject) => {
  const cols = Object.keys(row).join(', ');
  return attempt(
    c,
    `insert into platform.${table} (${cols})
     select ${cols} from jsonb_populate_record(null::platform.${table}, $1::text::jsonb)`,
    [JSON.stringify(row)],
  );
};
/** Adds a wording of `group` and answers its id. */
async function versionIn(c: SqlRunner, group: string, over: JsonObject = {}): Promise<string> {
  const row = rowOf('text_versions', { group_key: group, ...over });
  expect(await insert(c, 'text_versions', row)).toBe(1);
  return row.id as string;
}
const use = (c: SqlRunner, group: string, version: string | null) =>
  insert(c, 'texts_in_use', rowOf('texts_in_use', { group_key: group, version_id: version }));
const point = (c: SqlRunner, group: string, version: string | null) =>
  attempt(
    c,
    `update platform.texts_in_use set version_id = $2::uuid, rev = rev + 1, updated_at = $3::timestamptz
      where group_key = $1`,
    [group, version, LATER],
  );

/** An object that the database prints in so many bytes. */
const textsOf = (bytes: number, char = 'x'): JsonObject => {
  const room = bytes - '{"k": {"en": ""}}'.length;
  return { k: { en: char.repeat(room / Buffer.byteLength(char)) } };
};

const BAD_GROUPS: [string, JsonObject][] = [
  ['an empty group', { group_key: '' }],
  ['a group with a capital', { group_key: 'Mail' }],
  ['a group that starts with a digit', { group_key: '1mail' }],
  ['a group that starts with a dot', { group_key: '.mail' }],
  ['a group with a hyphen', { group_key: 'mail-trial' }],
  ['a group with a colon', { group_key: 'mail:trial' }],
  ['a group that ends in a newline', { group_key: 'mail\n' }],
];
/** Per check, the values that break it and no other check of the table. */
const BAD: Record<Table, Record<string, [string, JsonObject][]>> = {
  text_versions: {
    text_versions_group_key_check: BAD_GROUPS,
    text_versions_group_key_len: [['a group of 81 characters', { group_key: 'g'.repeat(81) }]],
    text_versions_texts_check: [
      ['no text', { texts: {} }],
      ['texts that are a list', { texts: [{ k: { en: 'x' } }] }],
      ['texts that are a text', { texts: 'x' }],
      ['texts that are a number', { texts: 1 }],
    ],
    text_versions_texts_len: [
      ['20,001 bytes', { texts: textsOf(20001) }],
      ['20,001 bytes in fewer characters', { texts: textsOf(20001, '\u00e9') }],
    ],
    text_versions_sha256_check: [
      ['63 characters', { sha256: 'a'.repeat(63) }],
      ['65 characters', { sha256: 'a'.repeat(65) }],
      ['a capital', { sha256: 'A'.repeat(64) }],
      ['a letter that is no hex', { sha256: 'g'.repeat(64) }],
      ['a newline at the end', { sha256: `${'a'.repeat(64)}\n` }],
      ['nothing', { sha256: '' }],
    ],
    text_versions_origin_check: [
      ['an origin of tests alone', { origin: 'kind' }],
      ['an empty origin', { origin: '' }],
    ],
  },
  texts_in_use: {
    texts_in_use_group_key_check: BAD_GROUPS,
    texts_in_use_group_key_len: [['a group of 81 characters', { group_key: 'g'.repeat(81) }]],
    texts_in_use_rev_check: [
      ['rev 0', { rev: 0 }],
      ['rev -1', { rev: -1 }],
    ],
  },
};
/** Per table, the values at the limits of its checks. */
const GOOD: Record<Table, JsonObject[]> = {
  text_versions: [
    { group_key: 'mail.trial_ending', origin: 'ai' },
    { group_key: 'mail.payment_failed', origin: 'staff' },
    { group_key: 'g'.repeat(80), sha256: 'f'.repeat(64) },
    { texts: textsOf(20000) },
  ],
  texts_in_use: [
    { group_key: `${RUN}${'g'.repeat(80 - RUN.length)}`, rev: 1 },
    { group_key: `${RUN}_1.`, rev: 2_147_483_647 },
  ],
};

describe('the checks', () => {
  it.each(TABLES)('%s: each refuses the values that break only it', async (table) => {
    await inTx('admin', async (c) => {
      const checks = await c.query<{ name: string; expr: string }>(
        `select o.conname::text as name, pg_get_expr(o.conbin, o.conrelid) as expr
           from pg_constraint o
          where o.conrelid = $1::regclass and o.contype = 'c' order by 1`,
        [`platform.${table}`],
      );
      expect(Object.keys(BAD[table]).sort(), 'every check has a case').toEqual(
        checks.map((x) => x.name).sort(),
      );
      const broken = checks.map((x) => `case when (${x.expr}) is false then '${x.name}' end`);
      for (const [name, cases] of Object.entries(BAD[table])) {
        for (const [what, over] of cases) {
          const row = rowOf(table, over);
          const [found] = await c.query<{ broken: string }>(
            `select array_to_string(array[${broken.join(', ')}], ',') as broken
               from jsonb_populate_record(null::platform.${table}, $1::text::jsonb)`,
            [JSON.stringify(row)],
          );
          expect(found?.broken, what).toBe(name);
          expect(await insert(c, table, row), what).toBe(`${CHECK} ${name}`);
        }
      }
    });
  });

  it.each(TABLES)('%s: they accept the values at their limits', async (table) => {
    await inTx('admin', async (c) => {
      for (const over of GOOD[table]) {
        const got = await insert(c, table, rowOf(table, over));
        expect(got, JSON.stringify(over).slice(0, 80)).toBe(1);
      }
    });
  });

  it('no column but the pointer may be null, and only `rev` has a default', async () => {
    await inTx('admin', async (c) => {
      for (const table of TABLES) {
        for (const column of Object.keys(rowOf(table))) {
          const wanted = column === 'version_id' ? 1 : NOT_NULL;
          expect(await insert(c, table, rowOf(table, { [column]: null })), column).toBe(wanted);
        }
      }
      const [row] = await c.query('select rev from platform.texts_in_use where group_key = $1', [
        FIRST,
      ]);
      expect(row).toEqual({ rev: 1 });
    });
  });
});

describe('the keys', () => {
  it('the same words of a group are stored once; another group may have the same check sum', async () => {
    await inTx('admin', async (c) => {
      const sha256 = sum();
      const id = await versionIn(c, FIRST, { sha256 });
      const again = rowOf('text_versions', { sha256 });
      expect(await insert(c, 'text_versions', again)).toBe(
        `${UNIQUE} text_versions_group_sha256_key`,
      );
      expect(await insert(c, 'text_versions', rowOf('text_versions', { id }))).toBe(
        `${UNIQUE} text_versions_pkey`,
      );
      await versionIn(c, SECOND, { sha256 });
    });
  });

  it('a group has one pointer', async () => {
    await inTx('admin', async (c) => {
      expect(await use(c, FIRST, null)).toBe(1);
      expect(await use(c, FIRST, null)).toBe(`${UNIQUE} texts_in_use_pkey`);
    });
  });

  it('a wording of another group or an unknown one cannot be put into use', async () => {
    const refused = `${FOREIGN} texts_in_use_version_fkey`;
    await inTx('admin', async (c) => {
      const own = await versionIn(c, FIRST);
      const other = await versionIn(c, SECOND);
      expect(await use(c, FIRST, other)).toBe(refused);
      expect(await use(c, FIRST, newId())).toBe(refused);
      expect(await use(c, FIRST, own)).toBe(1);
      expect(await point(c, FIRST, other)).toBe(refused);
      expect(
        await attempt(c, 'update platform.texts_in_use set group_key = $2 where group_key = $1', [
          FIRST,
          SECOND,
        ]),
      ).toBe(refused);
      expect(await point(c, FIRST, null)).toBe(1);
      expect(await point(c, FIRST, own)).toBe(1);
    });
  });

  it('are the named ones and no other', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string; def: string }>(
        `select o.conname::text as name, pg_get_constraintdef(o.oid) as def from pg_constraint o
          where o.conrelid = any($1::text[]::regclass[]) and o.contype <> 'c'`,
        [TABLES.map((t) => `platform.${t}`)],
      ),
    );
    expect(Object.fromEntries(rows.map((r) => [r.name, r.def]))).toEqual({
      text_versions_pkey: 'PRIMARY KEY (id)',
      text_versions_group_sha256_key: 'UNIQUE (group_key, sha256)',
      text_versions_group_id_key: 'UNIQUE (group_key, id)',
      texts_in_use_pkey: 'PRIMARY KEY (group_key)',
      texts_in_use_version_fkey:
        'FOREIGN KEY (group_key, version_id) REFERENCES platform.text_versions(group_key, id)',
    });
  });
});

describe('the rights', () => {
  const VERBS = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger'];

  it('erp_admin adds wordings and moves pointers, erp_client has none, on tables and columns', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ t: string; role: string; verbs: string[] }>(
        `select t, r as role,
                array(select p.name from unnest($3::text[]) with ordinality p(name, place)
                       where has_table_privilege(r, 'platform.' || t, p.name)
                          or case when p.name in ('select', 'insert', 'update', 'references')
                                  then has_any_column_privilege(r, 'platform.' || t, p.name) end
                       order by p.place) as verbs
           from unnest($1::text[]) t, unnest($2::text[]) r order by 1, 2`,
        [[...TABLES], ['erp_client', 'erp_admin'], VERBS],
      ),
    );
    expect(rows).toEqual([
      { t: 'text_versions', role: 'erp_admin', verbs: ['select', 'insert'] },
      { t: 'text_versions', role: 'erp_client', verbs: [] },
      { t: 'texts_in_use', role: 'erp_admin', verbs: ['select', 'insert', 'update'] },
      { t: 'texts_in_use', role: 'erp_client', verbs: [] },
    ]);
  });

  it('a stored wording is not changed or deleted, a pointer not deleted, as erp_admin', async () => {
    await inTx('admin', async (c) => {
      const id = await versionIn(c, FIRST);
      expect(await use(c, FIRST, id)).toBe(1);
      for (const [column, value] of Object.entries(rowOf('text_versions'))) {
        const text = `update platform.text_versions t set ${column} = r.${column}
          from jsonb_populate_record(null::platform.text_versions, $1::text::jsonb) r where t.id = $2::uuid`;
        const params = [JSON.stringify({ [column]: value }), id];
        expect(await attempt(c, text, params), column).toBe(DENIED);
      }
      // Nor by way of an insert that finds the row.
      expect(
        await attempt(
          c,
          `insert into platform.text_versions
             select * from platform.text_versions where id = $1::uuid
           on conflict (id) do update set texts = '{"k": {"en": "other"}}'`,
          [id],
        ),
      ).toBe(DENIED);
      for (const table of TABLES) {
        expect(await attempt(c, `delete from platform.${table}`), table).toBe(DENIED);
      }
    });
  });

  it('the function is security definer with pg_temp last, granted to the two roles by name only', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.oid::regprocedure::text as name, pg_get_function_result(p.oid) as result,
                p.prosecdef as definer, p.provolatile::text as volatile,
                pg_get_userbyid(p.proowner)::text as owner, p.proconfig as config,
                array(select case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end
                             || ':' || a.privilege_type
                        from aclexplode(p.proacl) a
                       where a.grantee <> p.proowner order by 1) as grantees
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'platform_api' and p.proname = 'texts_in_use'`,
      ),
    );
    expect(rows).toEqual([
      {
        name: 'platform_api.texts_in_use()',
        result: 'TABLE(group_key text, version_id uuid, texts jsonb)',
        definer: true,
        volatile: 's',
        owner: 'erp_migrator',
        config: ['search_path=pg_catalog, platform, pg_temp'],
        grantees: ['erp_admin:EXECUTE', 'erp_client:EXECUTE'],
      },
    ]);
  });
});

describe('texts_in_use', () => {
  const ask = async (c: SqlRunner) =>
    (await c.query('select * from platform_api.texts_in_use()')).map(textsInUseOf);

  it('answers one row for each group with a wording in use, by group, and none for the built-in words', async () => {
    const texts = {
      'mail.subject': { en: 'First', sv: 'F\u00f6rsta' },
      'mail.intro': { en: '{{n}}' },
    };
    await inTx('admin', async (c) => {
      // Whatever a run that was cut off left in use is not looked at.
      await c.query(
        'update platform.texts_in_use set version_id = null where version_id is not null',
      );
      expect(await ask(c), 'no row').toEqual([]);

      const second = await versionIn(c, SECOND);
      const first = await versionIn(c, FIRST, { texts });
      const newer = await versionIn(c, FIRST);
      expect(await ask(c), 'stored, not in use').toEqual([]);

      expect(await use(c, SECOND, second)).toBe(1);
      expect(await use(c, FIRST, null)).toBe(1);
      const other = {
        groupKey: SECOND,
        versionId: second,
        texts: { 'mail.subject': { en: 'Hello' } },
      };
      expect(await ask(c), 'a null pointer').toEqual([other]);

      expect(await point(c, FIRST, first)).toBe(1);
      expect(await ask(c), 'both groups').toEqual([
        { groupKey: FIRST, versionId: first, texts },
        other,
      ]);
      expect(await point(c, FIRST, newer)).toBe(1);
      expect((await ask(c)).map((r) => r.versionId)).toEqual([newer, second]);

      const [row] = await c.query('select * from platform_api.texts_in_use()');
      expect(Object.keys(row ?? {})).toEqual(['group_key', 'version_id', 'texts']);
    });
  });

  it.each(['client', 'admin'] as const)('is answered through platformApi() as %s', async (role) => {
    // Nothing of this file is committed, so its groups are in nobody's answer.
    const groups = (await platformApi(role).texts_in_use()).map((r) => r.groupKey);
    expect(groups.filter((g) => g.startsWith(RUN))).toEqual([]);
  });
});

it('the Drizzle definitions are the tables of the database', async () => {
  const defined = Object.values(drizzlePlatform)
    .filter((t): t is PgTable => is(t, PgTable))
    .map((t) => getTableConfig(t))
    .filter((t) => (TABLES as readonly string[]).includes(t.name));
  expect(defined.map((t) => t.name).sort()).toEqual([...TABLES]);
  await withConn('migrator', 'platform', async (c) => {
    for (const t of defined) {
      const columns = await c.query(
        `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
                a.attnotnull as needed, a.atthasdef as filled
           from pg_attribute a where a.attrelid = $1::regclass and a.attnum > 0 order by a.attnum`,
        [`platform.${t.name}`],
      );
      expect(
        t.columns.map((x) => ({
          name: x.name,
          type: x.getSQLType(),
          needed: x.notNull,
          filled: x.default !== undefined,
        })),
        t.name,
      ).toEqual(columns);
      const named = await c.query<{ name: string }>(
        `select o.conname::text as name from pg_constraint o
          where o.conrelid = $1::regclass and o.contype <> 'p' order by 1`,
        [`platform.${t.name}`],
      );
      expect(
        [
          ...t.checks.map((x) => x.name),
          ...t.uniqueConstraints.map((x) => x.name),
          ...t.foreignKeys.map((x) => x.getName()),
        ].sort(),
        t.name,
      ).toEqual(named.map((r) => r.name).sort());
    }
  });
});
