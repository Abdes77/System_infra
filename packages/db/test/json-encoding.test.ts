// One JSON encoding for every connection (json-types.ts): what each kind stores for each form of a
// JSON parameter. Before the types were shared, the platform pool (every role; sign-in runs on it)
// and the migration connection encoded a text a second time and stored a JSON string.
import type postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { connectSeed } from '../../../tools/seed/connect.mjs';
import type { SqlRunner, TestTenant } from '../src/contract.ts';
import {
  authDb,
  closeSnapshot,
  commitChange,
  getTenantDb,
  snapshotPlatformDb,
} from '../src/index.ts';
import { JSON_TYPES } from '../src/json-types.ts';
import { connect } from '../src/migrate.ts';
import { endTenantPools, openTenantPool } from '../src/tenant-db.ts';
import { createTestTenant, newTenantId, withConn, withTempObjects } from '../src/testing.ts';
import { cellsOf, createJsonTable, expectedCells } from './json-table.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './registry/scratch.ts';

let db = '';
let tenant: TestTenant;

/** The runner of an open transaction of the driver, sent as the product sends (`unsafe`). */
const runnerOf = (tx: postgres.TransactionSql | postgres.Sql): SqlRunner => ({
  query: async (text, params = []) => (await tx.unsafe(text, params as never[])) as never,
});
/** The cells of a connection of its own, which is closed afterwards. */
const onOwn = async (sql: postgres.Sql) => {
  try {
    return await cellsOf((fn) => fn(runnerOf(sql)));
  } finally {
    await sql.end({ timeout: 5 });
  }
};
const migratorUrl = () => platformUrlFor('migrator', db).toString();
/** The address of the role that fills the place catalogue: tools/finder opens it with `connect`. */
const importUrl = () => {
  const url = platformUrlFor('migrator', db);
  url.username = 'erp_finder_import';
  url.password = 'erp_finder_import_local';
  return url.toString();
};

beforeAll(async () => {
  db = await createScratch('erp_ts6a_json_');
  await createJsonTable(db);
  for (const [key, value] of Object.entries(envFor(db))) {
    if (key.endsWith('URL')) vi.stubEnv(key, value);
  }
  tenant = await createTestTenant();
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await endTenantPools();
  vi.unstubAllEnvs();
  dropScratch(db);
}, SCRATCH_TIMEOUT_MS);

type Cells = ReturnType<typeof cellsOf>;
const roles = ['client', 'admin', 'migrator'] as const;
const KINDS: [string, () => Cells][] = [
  ...roles.flatMap((role): [string, () => Cells][] => [
    [
      `the platform pool: a transaction of authDb('${role}')`,
      () => cellsOf((fn) => authDb(role).transaction(fn)),
    ],
    [`the platform pool: authDb('${role}')`, () => cellsOf((fn) => fn(authDb(role)))],
  ]),
  ['the migration connection: connect', () => onOwn(connect(migratorUrl()))],
  ['connect as the finder import', () => onOwn(connect(importUrl()))],
  ...roles.map((role): [string, () => Cells] => [
    `the tenant pool as ${role}`,
    async () => {
      const pool = await openTenantPool('main', role);
      return cellsOf(async (fn) => (await pool.begin((tx) => fn(runnerOf(tx)))) as never);
    },
  ]),
  [
    'commitChange',
    () =>
      cellsOf((fn) =>
        commitChange(getTenantDb(tenant.tenantId), {
          actor: { userId: null, staffId: newTenantId(), requestId: newTenantId() },
          action: 'test.write',
          object: { kind: 'test', id: newTenantId() },
          authorize: async () => {},
          validate: async () => {},
          apply: fn,
          audit: () => ({}),
          events: () => [{ topic: 'test.write', payload: {} }],
        }),
      ),
  ],
  ['the seed connection: connectSeed', () => onOwn(connectSeed(migratorUrl()))],
  ['withConn', () => withConn('admin', 'platform', (conn) => cellsOf((fn) => fn(conn)))],
];

describe('what a connection stores for a JSON parameter', () => {
  it.each(KINDS)('%s', async (_name, cells) => {
    expect(await cells()).toEqual(expectedCells());
  });

  it('a handle of withTempObjects', async () => {
    const [row] = await withTempObjects('client', 'platform', (conn) =>
      conn.query('select jsonb_typeof($1::jsonb) as text, jsonb_typeof($2::jsonb) as given', [
        '{"a":1}',
        { a: 1 },
      ]),
    );
    expect(row).toEqual({ text: 'object', given: 'object' });
  });

  it('the snapshot pool, which only reads', async () => {
    const snapshot = { database: db };
    try {
      const [row] = await snapshotPlatformDb(snapshot).query(
        `select jsonb_typeof($1::jsonb) as text, jsonb_typeof($2::jsonb) as given,
                json_typeof($3::json) as json`,
        ['{"a":1}', { a: 1 }, '[1]'],
      );
      expect(row).toEqual({ text: 'object', given: 'object', json: 'array' });
    } finally {
      await closeSnapshot(snapshot);
    }
  });

  it('sql.json: an object once, a text as the JSON it is', async () => {
    const sql = connect(migratorUrl());
    try {
      const [row] = await sql`
        select ${sql.json({ a: 1 })}::jsonb as given, ${sql.json('{"a":1}')}::jsonb as text`;
      expect(row).toEqual({ given: { a: 1 }, text: { a: 1 } });
    } finally {
      await sql.end({ timeout: 5 });
    }
  });

  it('reads a JSON string back as a text, as before: rows of the old encoding stay as they are', async () => {
    const old = JSON.stringify(JSON.stringify({ a: 1 }));
    const [row] = await authDb('admin').query('select $1::jsonb as v', [old]);
    expect(row?.v).toBe('{"a":1}');
  });

  it('the shared types encode an object once and leave a text alone', () => {
    for (const type of [JSON_TYPES.json, JSON_TYPES.jsonb]) {
      expect(type.serialize({ a: 1 })).toBe('{"a":1}');
      expect(type.serialize('{"a":1}')).toBe('{"a":1}');
      expect(type.serialize(12)).toBe('12');
      expect(type.serialize(null)).toBe('null');
    }
  });
});
