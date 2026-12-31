// What a retried transaction holds across its attempts (review of the TS6A merge of main): the
// place of the tenant's cap on database work (T06C) is taken once for both attempts and given
// back once, also when the transaction ends in a refusal; the attempt that runs has its own
// storage scope, and the database key the log flag is read by (T11A) is the key of the database
// the attempt runs on, not of the one that refused. On target `multi`: `erp_multi_a` is `main`,
// `erp_multi_b` is `b`; a move is staged as retry.test.ts stages it.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type Change,
  type TenantDb,
  TenantMovedError,
  TenantMovingError,
  type TenantReadTx,
} from '../../src/contract.ts';
import { type Env, loadDbEnv } from '../../src/env.ts';
import {
  currentTenantStorage,
  endTenantPools,
  tenantDbFor,
  transactionDatabaseKey,
} from '../../src/tenant-db.ts';
import {
  setTenantWorkLimit,
  setTenantWorkWaitMs,
  TenantBusyError,
  tenantWorkInUse,
} from '../../src/tenant-work.ts';
import { commitChange } from '../../src/write-path.ts';
import { createMultiTenant, type MultiTenant, multiEnv } from '../multi.ts';

type Sql = ReturnType<typeof postgres>;

let env: Env = {};
let platform: Sql | undefined;
const owners: Partial<Record<string, Sql>> = {};
const KEYS = { main: '', b: '' };

const client = (t: MultiTenant): TenantDb => tenantDbFor(t.tenantId, 'client', env);

function owner(id: string): Sql {
  const url = loadDbEnv('migrator', env).tenantUrls[id];
  if (!url) throw new Error(`target multi has no tenant database "${id}"`);
  owners[id] ??= postgres(url, { max: 1, onnotice: () => {} });
  return owners[id];
}

const setState = (id: string, t: MultiTenant, state: string, movedTo: string | null = null) =>
  owner(id).unsafe('select hosting.set_state($1::uuid, $2, $3)', [t.tenantId, state, movedTo]);

const route = async (t: MultiTenant, databaseId: string) => {
  await platform?.unsafe('update platform.tenants set database_id = $2 where id = $1::uuid', [
    t.tenantId,
    databaseId,
  ]);
};

async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a rejection');
}

function change(request: string, apply: (tx: TenantReadTx) => Promise<void>): Change<string> {
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.hosting',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await apply(tx);
      return 'written';
    },
    audit: () => ({ request }),
    events: () => [{ topic: 'test.hosting', payload: { request } }],
  };
}

/** A tenant on `main` with the client's database id cached as `main` and a cap of one place. */
async function cappedOnMain(): Promise<MultiTenant> {
  const t = await createMultiTenant(env, 'main');
  setTenantWorkLimit(t.tenantId, { max: 1, enforce: true });
  await client(t).read(async () => {});
  expect(tenantWorkInUse(t.tenantId)).toBe(0);
  return t;
}

const databaseOf = async (tx: TenantReadTx): Promise<string> => {
  const [row] = await tx.query<{ name: string }>('select current_database() as name');
  return String(row?.name);
};

beforeAll(async () => {
  env = await multiEnv();
  const urls = loadDbEnv('migrator', env);
  for (const id of ['main', 'b'] as const) {
    const url = new URL(urls.tenantUrls[id] ?? '');
    KEYS[id] = `${url.host}${url.pathname}`;
  }
  platform = postgres(urls.platformUrl, { max: 1, onnotice: () => {} });
  // A waiter that should never have waited fails within the test's time, not after 2 seconds.
  setTenantWorkWaitMs(300);
});

afterAll(async () => {
  setTenantWorkWaitMs(null);
  await endTenantPools();
  await platform?.end({ timeout: 5 });
  for (const sql of Object.values(owners)) await sql?.end({ timeout: 5 });
});

describe('a retried transaction of the role client under a cap of one place', () => {
  it('holds one place over both attempts, lends it to a nested transaction, and gives it back once', async () => {
    const t = await cappedOnMain();
    await setState('main', t, 'moved', 'b');
    await route(t, 'b');

    let runs = 0;
    const seen = await client(t).read(async (tx) => {
      runs += 1;
      // One place, though the transaction was attempted twice (main refused, b runs).
      const inUse = tenantWorkInUse(t.tenantId);
      // A transaction of the same tenant opened inside runs under that place: with a cap of one
      // it would otherwise wait for itself and end in TenantBusyError.
      const nested = await client(t).read(async (inner) => ({
        database: await databaseOf(inner),
        inUse: tenantWorkInUse(t.tenantId),
        key: transactionDatabaseKey(inner),
      }));
      return {
        database: await databaseOf(tx),
        inUse,
        nested,
        // The scope of the attempt that runs: its storage object and its database.
        storage: currentTenantStorage() === tx.storage,
        key: transactionDatabaseKey(tx),
        wrapperKey: transactionDatabaseKey({ ...tx }),
      };
    });

    expect(runs).toBe(1);
    expect(seen.database).toBe(KEYS.b.split('/')[1]);
    expect(seen.inUse).toBe(1);
    expect(seen.nested).toEqual({ database: KEYS.b.split('/')[1], inUse: 1, key: KEYS.b });
    expect(seen.storage).toBe(true);
    expect(seen.key).toBe(KEYS.b);
    expect(seen.wrapperKey).toBe(KEYS.b);
    expect(tenantWorkInUse(t.tenantId)).toBe(0);
  });

  it('a write that is retried holds one place and writes on the database that serves the tenant', async () => {
    const t = await cappedOnMain();
    await setState('main', t, 'moved', 'b');
    await route(t, 'b');

    const during: { inUse: number; key: string | undefined; database: string }[] = [];
    const done = await commitChange(
      client(t),
      change('on b', async (tx) => {
        during.push({
          inUse: tenantWorkInUse(t.tenantId),
          key: transactionDatabaseKey(tx),
          database: await databaseOf(tx),
        });
      }),
    );
    expect(done).toBe('written');
    expect(during).toEqual([{ inUse: 1, key: KEYS.b, database: KEYS.b.split('/')[1] }]);
    expect(tenantWorkInUse(t.tenantId)).toBe(0);
    // The audit row and the outbox row are in b, none in main.
    for (const [id, expected] of [
      ['main', 0],
      ['b', 1],
    ] as const) {
      // The owner is bound by the forced policy too: the tenant is set for the count.
      const n = await owner(id).begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
        const [row] = await tx.unsafe(
          `select count(*)::int as n from tenant.outbox
            where tenant_id = $1::uuid and topic = 'test.hosting'`,
          [t.tenantId],
        );
        return Number(row?.n);
      });
      expect([id, n]).toEqual([id, expected]);
    }
  });

  it('gives the place back when the retry ends in a refusal, and when no retry is made', async () => {
    const t = await cappedOnMain();
    // Refused on main, the route unchanged: thrown after one lookup.
    await setState('main', t, 'moved', 'b');
    expect(await rejection(client(t).read(async () => {}))).toBeInstanceOf(TenantMovedError);
    expect(tenantWorkInUse(t.tenantId)).toBe(0);

    // Refused on main, then on b (incoming): thrown after the second attempt.
    await setState('b', t, 'incoming');
    await route(t, 'b');
    const refused = await rejection(
      commitChange(
        client(t),
        change('never', async () => {}),
      ),
    );
    expect(refused).toMatchObject({ code: 'TENANT_NOT_HOSTED', databaseId: 'b' });
    expect(tenantWorkInUse(t.tenantId)).toBe(0);

    // A write in the read-only window is never retried and holds nothing afterwards.
    await setState('b', t, 'read_only');
    expect(
      await rejection(
        commitChange(
          client(t),
          change('never', async () => {}),
        ),
      ),
    ).toBeInstanceOf(TenantMovingError);
    expect(tenantWorkInUse(t.tenantId)).toBe(0);

    // The one place is free: the next transaction does not wait for a place nobody gives back.
    const read = await rejection(
      client(t)
        .read(async (tx) => databaseOf(tx))
        .then((database) => {
          throw new Error(`served by ${database}`);
        }),
    );
    expect(read).not.toBeInstanceOf(TenantBusyError);
    expect(read.message).toBe(`served by ${KEYS.b.split('/')[1]}`);
  });

  it('a second transaction of the tenant waits for the place while the first is retried, and is refused as busy', async () => {
    const t = await cappedOnMain();
    await setState('main', t, 'moved', 'b');
    await route(t, 'b');
    let release = (): void => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = (): void => {};
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const first = client(t).read(async () => {
      entered();
      await held;
    });
    await inside;
    // The retried transaction holds the tenant's one place: another one is not let in beside it.
    expect(await rejection(client(t).read(async () => {}))).toBeInstanceOf(TenantBusyError);
    release();
    await first;
    expect(tenantWorkInUse(t.tenantId)).toBe(0);
  });
});
