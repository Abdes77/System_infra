// KDB1 (docs/design/part-30.md section 9): the statements one tenant transaction sends besides
// `begin` and `commit`, pinned as the code sends them today, so the hosting call (TS6AS06) can only
// ride the first statement and never add one. Counted on the client side: a module mock of
// `postgres` hands out the real driver and records, for every `sql.begin`, the statements its
// transaction sends through `unsafe` (as tenant-db.ts sends them all), so statements of other
// connections or other transactions are never counted. TS6AS06 may not change this file.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DbRole, TenantWriteTx } from '../../src/contract.ts';
import { endTenantPools, getTenantDb, runWriteTransaction } from '../../src/tenant-db.ts';
import { closeConnections, createTestTenant, tenantDatabases } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Counted {
  /** The database name of the pool the transaction ran on. */
  database: string;
  /** The statements the transaction sent, `begin` and `commit` excluded. */
  statements: string[];
}

const counter = vi.hoisted(() => ({ transactions: [] as Counted[] }));

vi.mock('postgres', async (importOriginal) => {
  const actual = await importOriginal<typeof import('postgres')>();
  type Fn = (...args: unknown[]) => unknown;
  const real = actual.default as unknown as Fn;
  const counting = (...args: unknown[]): unknown => {
    const sql = real(...args) as { begin: Fn };
    const database = typeof args[0] === 'string' ? new URL(args[0]).pathname.slice(1) : '';
    const begin = sql.begin;
    sql.begin = (...beginArgs: unknown[]) => {
      const fn = beginArgs.pop() as (tx: unknown) => unknown;
      const entry: Counted = { database, statements: [] };
      counter.transactions.push(entry);
      return begin(...beginArgs, (tx: { unsafe: Fn }) => {
        const unsafe = tx.unsafe;
        tx.unsafe = (...unsafeArgs: unknown[]) => {
          entry.statements.push(String(unsafeArgs[0]));
          return unsafe(...unsafeArgs);
        };
        return fn(tx);
      });
    };
    return sql;
  };
  Object.assign(counting, actual.default);
  return { ...actual, default: counting };
});

/** Today's numbers (KDB1): what a transaction whose function sends nothing sends itself. */
const PINNED = { read: 2, write: 3 } as const;
const ROLES: DbRole[] = ['client', 'admin'];

let tenantId = '';
let database = '';

/** The transactions `work` began, counted from its start. */
async function transactionsOf(work: () => Promise<unknown>): Promise<Counted[]> {
  counter.transactions.length = 0;
  await work();
  return [...counter.transactions];
}

const nothing = async (): Promise<void> => {};
const read = (role: DbRole, fn: (tx: TenantWriteTx) => Promise<unknown> = nothing) =>
  getTenantDb(tenantId, role).read(fn);
const write = (role: DbRole, fn: (tx: TenantWriteTx) => Promise<unknown> = nothing) =>
  runWriteTransaction(getTenantDb(tenantId, role), fn);

beforeAll(async () => {
  const tenant = await createTestTenant();
  tenantId = tenant.tenantId;
  database = tenantDatabases().find((d) => d.id === tenant.databaseId)?.name ?? '';
  expect(database).not.toBe('');
  // Warm: the tenant's database id is cached and the pools are open, so the transactions below
  // are the only ones the calls begin.
  for (const role of ROLES) {
    await read(role);
    await write(role);
  }
});

afterAll(async () => {
  await endTenantPools();
});

describe('KDB1: statements per tenant transaction', () => {
  for (const role of ROLES) {
    it(`a read of ${role} sends ${PINNED.read} statements besides begin and commit`, async () => {
      const counted = await transactionsOf(() => read(role));
      expect(counted.map((t) => t.database)).toEqual([database]);
      expect(counted[0]?.statements, JSON.stringify(counted)).toHaveLength(PINNED.read);
    });

    it(`a write of ${role} sends ${PINNED.write} statements besides begin and commit`, async () => {
      const counted = await transactionsOf(() => write(role));
      expect(counted.map((t) => t.database)).toEqual([database]);
      expect(counted[0]?.statements, JSON.stringify(counted)).toHaveLength(PINNED.write);
    });
  }

  it('counts every statement of the function too: one more is one more', async () => {
    const one = async (tx: TenantWriteTx) => tx.query('select 1');
    const reads = await transactionsOf(() => read('client', one));
    expect(reads[0]?.statements).toHaveLength(PINNED.read + 1);
    const writes = await transactionsOf(() => write('admin', one));
    expect(writes[0]?.statements).toHaveLength(PINNED.write + 1);
  });
});
