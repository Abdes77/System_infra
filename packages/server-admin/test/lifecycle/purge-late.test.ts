// A write that was let in before the tenant closed and commits while its deletion purges (chain F,
// repairs 21): a foreign key that refuses a batch starts the list of tables again, a limited number
// of times; any other error does not; a row that came into a table after it was emptied, or after
// the whole purge, or that is not committed yet when the deletion looks, never outlives a deletion
// that ends `done`; its audit row is kept like the others; another tenant's rows stay.
//
// No foreign key of today refuses a batch (each deletes with its parent), so the refusal is the
// wrapper's, on the rule such a key has: no conversation goes while a message names it.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../src/index.ts';
import { createDeleteRunner, deleteTenant, PURGE_RESTARTS } from '../../src/lifecycle/delete.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import {
  auditLog,
  inTenant,
  newTenant,
  operationRow,
  plantAudit,
  platformCount,
  quietly,
  registered,
  retainedLines,
  runToEnd,
  stubStores,
} from './delete-support.ts';

const hooks = vi.hoisted(() => ({
  beforeBatch: undefined as undefined | ((tenantId: string, table: string) => Promise<void>),
  afterRest: undefined as undefined | ((tenantId: string) => Promise<void>),
  beforeRest: undefined as undefined | (() => Promise<void>),
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    purgeTenantBatch: async (...args: Parameters<typeof real.purgeTenantBatch>) => {
      await hooks.beforeBatch?.(args[0], args[1]);
      return real.purgeTenantBatch(...args);
    },
    purgeTenantData: async (...args: Parameters<typeof real.purgeTenantData>) => {
      await hooks.beforeRest?.();
      await real.purgeTenantData(...args);
      await hooks.afterRest?.(args[0]);
    },
  };
});
const { commitChange, getTenantDb } = await import('@erp/db');

const TABLES = ['ai_messages', 'ai_conversations', 'file_objects'];
const CLOSED = { cancelSubscriptions: false };
let b: { tenantId: string; subdomain: string };

const conversation = (tenantId: string, id = newId()): Promise<string> =>
  inTenant(tenantId, async (q) => {
    await q(
      `insert into tenant.ai_conversations (tenant_id, id, user_id, access_digest, expires_at)
       values ($1, $2, $3, 'x', now() + interval '1 day') on conflict do nothing`,
      [tenantId, id, newId()],
    );
    return id;
  });
const message = (tenantId: string, conversationId: string, seq: number) =>
  inTenant(tenantId, (q) =>
    q(
      `insert into tenant.ai_messages (tenant_id, conversation_id, seq, id, role, parts)
       values ($1, $2, $3, $4, 'user', '[]')`,
      [tenantId, conversationId, seq, newId()],
    ),
  );
const FILE = `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
  values ($1, $2, 'attachment', 'late.txt', 'text/plain', 1, 'clean')`;
const file = (tenantId: string) => inTenant(tenantId, (q) => q(FILE, [tenantId, newId()]));
const count = async (tenantId: string, table: string): Promise<number> =>
  inTenant(tenantId, async (q) => {
    const [row] = await q(`select count(*)::int as n from tenant.${table} where tenant_id = $1`, [
      tenantId,
    ]);
    return Number(row?.n);
  });
const left = async (tenantId: string): Promise<number[]> =>
  Promise.all([...TABLES, 'audit_log', 'audit_log_v2'].map((t) => count(tenantId, t)));

/** The refusal of a foreign key without a cascade: a message still names a conversation. */
async function refuseNamed(tenantId: string, table: string): Promise<void> {
  if (table === 'ai_conversations' && (await count(tenantId, 'ai_messages')) > 0) {
    throw Object.assign(new Error('update or delete violates foreign key constraint'), {
      code: '23503',
      table_name: 'ai_messages',
    });
  }
}

async function run(tenantId: string) {
  const op = await createOperation(tenantId, 'delete');
  const runner = createDeleteRunner({ ...CLOSED, onlyTables: TABLES });
  const { state, runs } = await quietly(() => runToEnd(op.id, { runner }));
  return { state, runs, row: await operationRow(op.id) };
}

beforeAll(async () => {
  stubStores();
  b = await newTenant('plb', 'active');
  await message(b.tenantId, await conversation(b.tenantId), 1);
  await file(b.tenantId);
}, 30_000);
beforeEach(() => {
  hooks.beforeBatch = undefined;
  hooks.afterRest = undefined;
  hooks.beforeRest = undefined;
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('a write that commits while the tenant is purged', () => {
  it('starts the list again when a foreign key refuses a batch, and ends done', async () => {
    const { tenantId } = await newTenant('pla');
    const id = await conversation(tenantId);
    let late = 0;
    hooks.beforeBatch = async (tenant, table) => {
      if (table === 'ai_conversations' && late < 2) {
        late += 1;
        await message(tenantId, id, late);
      }
      await refuseNamed(tenant, table);
    };
    const beforeB = await left(b.tenantId);
    const { state, runs } = await run(tenantId);
    expect(state).toBe('done');
    expect(runs).toBe(1);
    expect(await left(tenantId)).toEqual([0, 0, 0, 0, 0]);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await left(b.tenantId)).toEqual(beforeB);
  }, 60_000);

  it('gives up after a limited number of starts, with a name, and leaves the platform rows', async () => {
    const { tenantId } = await newTenant('plc');
    const id = await conversation(tenantId);
    let tries = 0;
    hooks.beforeBatch = async (tenant, table) => {
      if (table !== 'ai_conversations') return;
      tries += 1;
      await message(tenantId, id, tries);
      await refuseNamed(tenant, table);
    };
    const { state, runs, row } = await run(tenantId);
    expect(state).toBe('failed');
    expect(row?.error_code).toBe('purge_refused');
    expect(runs).toBe(1);
    expect(tries).toBe(PURGE_RESTARTS + 1);
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
  }, 60_000);

  it('does not start the list again for any other error', async () => {
    const { tenantId } = await newTenant('pld');
    await conversation(tenantId);
    const seen: string[] = [];
    let thrown = false;
    hooks.beforeBatch = async (_tenant, table) => {
      seen.push(table);
      if (table === 'ai_conversations' && !thrown) {
        thrown = true;
        throw Object.assign(new Error('deadlock detected'), { code: '40P01' });
      }
    };
    const { state, runs } = await run(tenantId);
    // The tick's own second try, from the table where it stopped.
    expect([state, runs]).toEqual(['done', 2]);
    expect(seen.filter((t) => t === 'ai_messages').length).toBe(2);
    expect(seen.indexOf('file_objects')).toBeGreaterThan(seen.indexOf('ai_conversations'));
  }, 60_000);

  it('counts and keeps a late row of an emptied table and its audit row', async () => {
    const { tenantId } = await newTenant('ple');
    const before = await auditLog(tenantId);
    const audit = newId();
    let done = false;
    hooks.beforeBatch = async (_tenant, table) => {
      // The last table: every other one, and the first audit table, are empty by now.
      if (table !== 'audit_log' || done || (await count(tenantId, table)) > 0) return;
      done = true;
      await file(tenantId);
      await plantAudit(tenantId, [
        { table: 'audit_log_v2', id: audit, at: new Date().toISOString() },
      ]);
    };
    const { state } = await run(tenantId);
    expect(done).toBe(true);
    expect(state).toBe('done');
    expect(await left(tenantId)).toEqual([0, 0, 0, 0, 0]);
    const kept: string[] = [];
    for (const f of await registered(tenantId)) {
      for (const line of await retainedLines(f.object_key)) kept.push(String(line.id));
    }
    expect(kept.sort()).toEqual([...before.keys(), audit].sort());
  }, 60_000);

  it('finds a row written after the whole purge, committed or not, before it ends done', async () => {
    const { tenantId } = await newTenant('plf');
    let writer: Promise<unknown> | undefined;
    let times = 0;
    hooks.afterRest = async () => {
      times += 1;
      if (times === 1) await file(tenantId);
      if (times !== 2) return;
      // A write of the app role that has its row and commits a moment later.
      await new Promise<void>((written) => {
        writer = commitChange(getTenantDb(tenantId, 'client'), {
          actor: { userId: null, staffId: null, requestId: 'test-late' },
          action: 'test.late',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async (tx) => {
            await tx.query(FILE, [tenantId, newId()]);
            written();
            await new Promise((r) => setTimeout(r, 400));
          },
          audit: () => ({}),
          events: () => [{ topic: 'test.late', payload: {} }],
        });
      });
    };
    const { state } = await run(tenantId);
    await writer;
    expect(state).toBe('done');
    expect(await left(tenantId)).toEqual([0, 0, 0, 0, 0]);
    expect(times).toBe(3);
  }, 60_000);

  it('starts the list again when a foreign key refuses the last sweep, and for no other error of it', async () => {
    const { tenantId } = await newTenant('plh');
    // What `tenant_fn.purge_tenant` raises when a key keeps tables.
    const refused = (message: string) => Object.assign(new Error(message), { code: 'P0001' });
    let times = 0;
    hooks.beforeRest = async () => {
      times += 1;
      if (times < 3) throw refused('purge_tenant: cannot delete from {portal_users,ai_messages}');
    };
    await expect(deleteTenant(tenantId, undefined, CLOSED)).rejects.toMatchObject({
      code: 'rows_left',
      tables: ['portal_users', 'ai_messages'],
    });
    const { state, runs } = await run(tenantId);
    expect([state, runs, times]).toEqual(['done', 1, 3]);

    const other = await newTenant('pli');
    hooks.beforeRest = async () => {
      throw refused('invalid_argument');
    };
    await expect(deleteTenant(other.tenantId, undefined, CLOSED)).rejects.toThrow(
      'invalid_argument',
    );
  }, 60_000);

  it('fails with a name when rows come after every purge, and deletes no platform row', async () => {
    const { tenantId } = await newTenant('plg');
    hooks.afterRest = async () => {
      await file(tenantId);
    };
    await expect(deleteTenant(tenantId, undefined, CLOSED)).rejects.toMatchObject({
      code: 'rows_left',
      tables: ['file_objects'],
    });
    const { state, row } = await run(tenantId);
    expect(state).toBe('failed');
    expect(row?.error_code).toBe('rows_left');
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(1);
  }, 60_000);
});
