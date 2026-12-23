// The two tables of the standbys (platform migration 3105, docs/design/part-31.md 3.2, Q31.30):
// no application role reaches a sealed URL, erp_admin only reads the state of a standby, and the
// checks, defaults and keys the later steps of TS7C stand on.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';

const [DENIED, CHECK, DUPLICATE] = ['42501', '23514', '23505'];
const RUN = `ts7c_${newId().replaceAll('-', '').slice(-12)}`;
const STANDBYS = 'platform.database_standbys';
const CREDENTIALS = 'platform.standby_credentials';
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** The SQLSTATE a statement fails with, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) => String((e as { code?: unknown }).code ?? e),
  );
let seq = 0;
const id = (): string => `${RUN}_${++seq}`;
const SEEDED = `${RUN}_seeded`;

const addStandby = (
  row: { host?: string; state?: string; providerRef?: string } = {},
  databaseId = id(),
) =>
  sql(
    `insert into platform.database_standbys (database_id, host, region, state, provider_ref)
     values ($1, $2, 'eu', $3, $4::jsonb)`,
    [databaseId, row.host ?? 'local', row.state ?? 'preparing', row.providerRef ?? '{}'],
  );
const addCredential = (databaseId: string, role: string) =>
  sql(
    `insert into platform.standby_credentials (database_id, role, sealed, key_id)
     values ($1, $2, 'not-a-real-value', 'k1')`,
    [databaseId, role],
  );

/** Every write as valid SQL, so that only a missing privilege can refuse it. */
const WRITES: Record<string, string[]> = {
  [STANDBYS]: [
    `insert into ${STANDBYS} (database_id, host, region) values ('${RUN}_denied', 'local', 'eu')`,
    `update ${STANDBYS} set error = 'x' where database_id = '${SEEDED}'`,
    `delete from ${STANDBYS} where database_id = '${SEEDED}'`,
    `truncate ${STANDBYS}`,
  ],
  [CREDENTIALS]: [
    `insert into ${CREDENTIALS} (database_id, role, sealed, key_id)
     values ('${RUN}_denied', 'client', 'x', 'k1')`,
    `update ${CREDENTIALS} set key_id = 'x' where database_id = '${SEEDED}'`,
    `delete from ${CREDENTIALS} where database_id = '${SEEDED}'`,
    `truncate ${CREDENTIALS}`,
  ],
};
const every = (table: string): string[] => [`select 1 from ${table}`, ...(WRITES[table] ?? [])];

beforeAll(async () => {
  await addStandby({}, SEEDED);
  await addCredential(SEEDED, 'client');
});

afterAll(async () => {
  for (const table of [STANDBYS, CREDENTIALS]) {
    await sql(`delete from ${table} where starts_with(database_id, $1)`, [RUN]);
  }
});

describe('who reaches the tables of the standbys', () => {
  it.each<[DbRole, string]>([
    ['client', CREDENTIALS],
    ['admin', CREDENTIALS],
    ['client', STANDBYS],
  ])('erp_%s gets 42501 on %s for every verb', async (role, table) => {
    const statements = every(table);
    expect(statements).toHaveLength(5);
    for (const text of statements) {
      expect(await failure(sql(text, [], role)), text).toBe(DENIED);
    }
  });

  it('erp_admin reads platform.database_standbys and gets 42501 for each write', async () => {
    const read = `select database_id, state from ${STANDBYS} where database_id = $1`;
    const seeded = [{ database_id: SEEDED, state: 'preparing' }];
    expect(await sql(read, [SEEDED], 'admin')).toEqual(seeded);
    for (const text of WRITES[STANDBYS] ?? []) {
      expect(await failure(sql(text, [], 'admin')), text).toBe(DENIED);
    }
    expect(await sql(read, [SEEDED], 'admin')).toEqual(seeded);
  });

  it('PUBLIC and erp_dispatch hold nothing; SELECT of erp_admin is the only grant', async () => {
    const grants = await sql(
      `select c.oid::regclass::text as "table", a.privilege_type::text as verb,
              case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee)::text end as grantee
         from pg_class c cross join lateral aclexplode(c.relacl) a
        where c.oid in ($1::regclass, $2::regclass) and a.grantee <> c.relowner`,
      [STANDBYS, CREDENTIALS],
    );
    expect(grants).toEqual([{ table: STANDBYS, verb: 'SELECT', grantee: 'erp_admin' }]);
    // What a role holds in the end, by membership or by a grant on one column too.
    const held = await sql(
      `select r.rolname::text as role, t.name as "table", v.verb
         from pg_roles r, unnest(array[$1, $2]::text[]) t(name),
              unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) v(verb)
        where r.rolname in ('erp_client', 'erp_admin', 'erp_dispatch')
          and (has_table_privilege(r.oid, t.name::regclass, v.verb)
               or (v.verb in ('SELECT', 'INSERT', 'UPDATE')
                   and has_any_column_privilege(r.oid, t.name::regclass, v.verb)))`,
      [STANDBYS, CREDENTIALS],
    );
    expect(held).toEqual([{ role: 'erp_admin', table: STANDBYS, verb: 'SELECT' }]);
  });
});

describe('the rows of the standbys', () => {
  it('a new standby is preparing, with an empty provider_ref and nothing measured', async () => {
    const [row] = await sql(
      `insert into platform.database_standbys (database_id, host, region)
       values ($1, 'neon', 'eu')
       returning state, provider_ref, lag_seconds, checked_at, error,
                 created_at is not null and updated_at is not null as dated`,
      [id()],
    );
    expect(row).toEqual({
      state: 'preparing',
      provider_ref: {},
      lag_seconds: null,
      checked_at: null,
      error: null,
      dated: true,
    });
  });

  it('every host and state of the design is accepted, any other is refused', async () => {
    for (const host of ['neon', 'postgres', 'local']) {
      expect(await failure(addStandby({ host })), host).toBe('resolved');
    }
    const states = ['preparing', 'copying', 'streaming', 'disabled', 'switched', 'retired'];
    for (const state of states) {
      expect(await failure(addStandby({ state })), state).toBe('resolved');
    }
    expect(await failure(addStandby({ host: 'aws' }))).toBe(CHECK);
    expect(await failure(addStandby({ state: 'ready' }))).toBe(CHECK);
  });

  it('provider_ref is an object, never a list', async () => {
    expect(await failure(addStandby({ providerRef: '{"project":"p"}' }))).toBe('resolved');
    expect(await failure(addStandby({ providerRef: '[]' }))).toBe(CHECK);
  });

  it('a credential names its role in 2 to 16 lower-case letters', async () => {
    const databaseId = id();
    for (const role of ['Client', 'CLIENT', 'c', 'a'.repeat(17), 'erp_client']) {
      expect(await failure(addCredential(databaseId, role)), role).toBe(CHECK);
    }
    expect(await failure(addCredential(databaseId, 'client'))).toBe('resolved');
  });

  it('one standby per database, one credential per database and role', async () => {
    const [a, b] = [id(), id()];
    await addStandby({}, a);
    expect(await failure(addStandby({}, a))).toBe(DUPLICATE);
    await addCredential(a, 'client');
    expect(await failure(addCredential(a, 'client'))).toBe(DUPLICATE);
    expect(await failure(addCredential(a, 'admin'))).toBe('resolved');
    expect(await failure(addCredential(b, 'client'))).toBe('resolved');
  });

  it('both tables have a primary key, which logical replication needs', async () => {
    const keys = await sql(
      `select conrelid::regclass::text as "table", pg_get_constraintdef(oid) as key
         from pg_constraint
        where contype = 'p' and conrelid in ($1::regclass, $2::regclass) order by 1`,
      [STANDBYS, CREDENTIALS],
    );
    expect(keys).toEqual([
      { table: STANDBYS, key: 'PRIMARY KEY (database_id)' },
      { table: CREDENTIALS, key: 'PRIMARY KEY (database_id, role)' },
    ]);
  });

  it("'platform' is a database_id, although no registry row has it", async () => {
    // Rolled back: the row of the platform's own standby is not the test's to keep or to delete.
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      for (const text of [
        `insert into ${STANDBYS} (database_id, host, region) values ('platform', 'local', 'eu')
         on conflict (database_id) do update set region = excluded.region returning database_id`,
        `insert into ${CREDENTIALS} (database_id, role, sealed, key_id)
         values ('platform', 'client', 'x', 'k1')
         on conflict (database_id, role) do update set key_id = excluded.key_id
         returning database_id`,
      ]) {
        expect(await c.query(text)).toEqual([{ database_id: 'platform' }]);
      }
      await c.query('rollback');
    });
  });
});
