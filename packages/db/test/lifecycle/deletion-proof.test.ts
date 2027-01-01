// The deletion functions ask the tenant's own database whether a deletion closed the tenant (chain F,
// 1 January 2027; migration 3002; docs/contracts/tenancy.md §2.5): for a tenant in any other state
// both of them, and the look `tenantRowsLeft`, are refused and every row is still there; the owner's
// `set_state` ends the proof, also for a deletion that waits; the owner itself is not asked.
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeTenantToChanges,
  closeTenantUnless,
  purgeTenantBatch,
  purgeTenantData,
  TenantNotBeingDeletedError,
  tenantIsOpen,
  tenantRowsLeft,
} from '../../src/purge.ts';
import { createTestTenant, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { fingerprint, plantEveryTable, type TenantTable, tenantTables } from './support.ts';

const BATCH = 'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, $3::int4) as n';
const WHOLE = 'select tenant_fn.purge_tenant($1::uuid)';
const CLOSE = 'select tenant_fn.close_tenant_writes($1::uuid) as closed';
const SET = `select set_config('app.tenant_id', $1, true)`;
const SETTING = `select coalesce(current_setting('app.tenant_id', true), '') as value`;
const REFUSED = { code: 'P0001', message: 'not_closed_for_deletion' };

let a = '';
let b = '';
let tables: TenantTable[] = [];

const setState = (tenantId: string, state: string | null, movedTo: string | null = null) =>
  withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2, $3)', [tenantId, state, movedTo]),
  );
const row = (tenantId: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(SET, [tenantId]);
    const [found] = await c.query<{ state: string; closed_for: string | null }>(
      'select state, closed_for from hosting.tenants where tenant_id = $1::uuid',
      [tenantId],
    );
    await c.query('commit');
    return found ? { ...found } : null;
  });
const rowsOf = (tenantId: string) => fingerprint('tenant', tenantId, tables);

beforeAll(async () => {
  a = (await createTestTenant()).tenantId;
  b = (await createTestTenant()).tenantId;
  tables = await tenantTables('tenant');
  for (const id of [a, b]) await plantEveryTable('tenant', id, 2);
}, 60_000);
afterAll(async () => {
  for (const id of [a, b]) {
    await setState(id, null);
    await purgeTenant(id);
  }
});

describe('a tenant that no deletion closed', () => {
  it.each([
    ['no row', null, null],
    ['active', 'active', null],
    ['the window of a move', 'read_only', null],
    ['incoming', 'incoming', null],
    ['moved', 'moved', 'elsewhere'],
    ['restored', 'restored', null],
  ] as const)('%s: nothing of it can be removed, and no setting stays', async (_, state, to) => {
    await setState(a, state, to);
    const before = await rowsOf(a);
    expect(before.length).toBeGreaterThan(tables.length);
    await withConn('admin', 'tenant', async (c) => {
      for (const [text, params] of [
        [BATCH, [a, 'files', 10]],
        [WHOLE, [a]],
      ] as const) {
        await c.query('begin');
        await c.query(SET, [b]);
        await c.query('savepoint attempt');
        await expect(c.query(text, params)).rejects.toMatchObject(REFUSED);
        await c.query('rollback to savepoint attempt');
        expect((await c.query<{ value: string }>(SETTING))[0]?.value).toBe(b);
        await c.query('commit');
      }
    });
    await expect(purgeTenantBatch(a, 'files', 10)).rejects.toThrow(TenantNotBeingDeletedError);
    await expect(purgeTenantData(a)).rejects.toThrow(TenantNotBeingDeletedError);
    await expect(tenantRowsLeft(a, ['files'])).rejects.toThrow(TenantNotBeingDeletedError);
    expect(await rowsOf(a)).toEqual(before);
  });

  it('stays so when a deletion closed another tenant', async () => {
    await setState(a, 'active');
    expect(await closeTenantToChanges(b)).toBe(true);
    const before = await rowsOf(a);
    await expect(purgeTenantData(a)).rejects.toThrow(TenantNotBeingDeletedError);
    expect(await rowsOf(a)).toEqual(before);
    await setState(b, null);
  });

  it('is told apart from one a move holds: a deletion cannot close that one, and changes nothing', async () => {
    await setState(a, 'read_only');
    await expect(closeTenantToChanges(a)).rejects.toThrow(TenantNotBeingDeletedError);
    let asked = false;
    const keep = async () => {
      asked = true;
      return false;
    };
    await expect(closeTenantUnless(a, keep)).rejects.toThrow(TenantNotBeingDeletedError);
    expect(asked).toBe(false);
    expect(await row(a)).toEqual({ state: 'read_only', closed_for: null });
  });
});

describe('a tenant that a deletion closed', () => {
  it('lets its rows go, and the owner who opens it ends that', async () => {
    await setState(a, 'active');
    const theirs = await rowsOf(b);
    expect(await closeTenantToChanges(a)).toBe(true);
    expect(await row(a)).toEqual({ state: 'read_only', closed_for: 'deletion' });
    // Again, as each later phase of a deletion does.
    expect(await closeTenantToChanges(a)).toBe(false);
    expect(await tenantRowsLeft(a, ['files'])).toEqual(['files']);
    expect(await purgeTenantBatch(a, 'files', 1)).toBe(1);

    for (const [state, to] of [
      ['active', null],
      ['read_only', null],
      ['moved', 'elsewhere'],
      ['incoming', null],
    ] as const) {
      await setState(a, state, to);
      expect(await row(a)).toEqual({ state, closed_for: null });
      await expect(purgeTenantBatch(a, 'files', 1)).rejects.toThrow(TenantNotBeingDeletedError);
      await setState(a, null);
      expect(await closeTenantToChanges(a)).toBe(true);
    }
    await purgeTenantData(a);
    expect(await tenantRowsLeft(a)).toEqual([]);
    expect(await rowsOf(b)).toEqual(theirs);
    await setState(a, null);
    await plantEveryTable('tenant', a, 2);
  });

  it('a closing that is undone proves nothing', async () => {
    await setState(a, 'active');
    expect(await closeTenantUnless(a, async () => true)).toBe(false);
    expect(await row(a)).toEqual({ state: 'active', closed_for: null });
    await expect(purgeTenantData(a)).rejects.toThrow(TenantNotBeingDeletedError);
  });

  it('a reopening waits for the batch under way, and a batch that waited for a reopening is refused', async () => {
    await setState(a, null);
    await closeTenantToChanges(a);
    await withConn('admin', 'tenant', async (batch) => {
      await batch.query('begin');
      await batch.query(BATCH, [a, 'files', 1]);
      await withConn('migrator', 'tenant', async (c) => {
        await c.query(`set lock_timeout = '300ms'`);
        await expect(
          c.query(`select hosting.set_state($1::uuid, 'active', null)`, [a]),
        ).rejects.toMatchObject({ code: '55P03' });
      });
      await batch.query('rollback');

      const before = await rowsOf(a);
      await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select hosting.set_state($1::uuid, 'active', null)`, [a]);
        const waiting = batch.query(BATCH, [a, 'files', 1]).then(
          () => 'accepted',
          (error: { message?: string }) => error.message,
        );
        const first = await Promise.race([
          waiting,
          new Promise((r) => setTimeout(() => r('waits'), 300)),
        ]);
        expect(first).toBe('waits');
        await c.query('commit');
        expect(await waiting).toBe('not_closed_for_deletion');
      });
      expect(await rowsOf(a)).toEqual(before);
    });
  });
});

describe('who is asked', () => {
  it('not the owner; no app role may call the question or write its answer', async () => {
    await setState(a, 'active');
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      expect(await c.query(BATCH, [a, 'files', 1])).toEqual([{ n: 1 }]);
      await c.query(WHOLE, [a]);
      await c.query('rollback');
    });
    for (const role of ['client', 'admin'] as const) {
      await withConn(role, 'tenant', async (c) => {
        for (const [text, params] of [
          ['select tenant_fn.assert_purgeable($1::uuid)', [a]],
          [`update hosting.tenants set closed_for = 'deletion'`, []],
        ] as const) {
          await expect(c.query(text, params)).rejects.toMatchObject({ code: '42501' });
        }
      });
    }
    await withConn('client', 'tenant', async (c) => {
      for (const [text, params] of [
        [BATCH, [a, 'files', 1]],
        [WHOLE, [a]],
        [CLOSE, [a]],
      ] as const) {
        await expect(c.query(text, params)).rejects.toMatchObject({ code: '42501' });
      }
    });
  });

  it('the reason stands with read_only alone', async () => {
    await withConn('migrator', 'tenant', async (c) => {
      for (const [state, reason] of [
        ['active', 'deletion'],
        ['read_only', 'move'],
      ]) {
        await c.query('begin');
        await c.query(SET, [a]);
        await expect(
          c.query(
            'update hosting.tenants set state = $2, closed_for = $3 where tenant_id = $1::uuid',
            [a, state, reason],
          ),
        ).rejects.toMatchObject({ code: '23514' });
        await c.query('rollback');
      }
    });
  });

  it('every tenant database has the proof, its table still binds the owner, and an active tenant takes writes as before', async () => {
    for (const { target } of tenantDatabases()) {
      const [found] = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relrowsecurity and c.relforcerowsecurity as forced,
                  to_regprocedure('tenant_fn.assert_purgeable(uuid)') is not null as asked
             from pg_class c where c.oid = 'hosting.tenants'::regclass`,
        ),
      );
      expect(found, target).toEqual({ forced: true, asked: true });
    }
    await setState(a, 'active');
    expect(await tenantIsOpen(a)).toBe(true);
  });
});

describe('the migration on a database in use', () => {
  it('gives the reason to the tenants that are read_only then, and to no other', async () => {
    const file = new URL('../../migrations/tenant/3002_deletion_proof.sql', import.meta.url);
    const text = await readFile(file, 'utf8');
    const from = text.indexOf('alter table hosting.tenants no force');
    const end = 'alter table hosting.tenants force row level security;';
    const backfill = text.slice(from, text.indexOf(end) + end.length);
    expect(backfill).toContain('update hosting.tenants');
    // On a copy of the table in a transaction that is rolled back: the real one is every test's.
    const COPY = 'hosting.tenants_probe';
    await withConn('migrator', 'tenant', async (c) => {
      const of = async (id: string) => {
        await c.query(SET, [id]);
        const [found] = await c.query<{ closed_for: string | null }>(
          `select closed_for from ${COPY} where tenant_id = $1::uuid`,
          [id],
        );
        return found?.closed_for;
      };
      await c.query('begin');
      try {
        await c.query(`create table ${COPY} (like hosting.tenants including all)`);
        await c.query(`select tenant_fn.protect('${COPY}')`);
        for (const [id, state] of [
          [a, 'read_only'],
          [b, 'active'],
        ]) {
          await c.query(SET, [id]);
          await c.query(`insert into ${COPY} (tenant_id, state) values ($1::uuid, $2)`, [
            id,
            state,
          ]);
        }
        await c.query(`select set_config('app.tenant_id', '', true)`);
        for (const statement of backfill.replaceAll('hosting.tenants', COPY).split(';')) {
          if (statement.trim()) await c.query(statement);
        }
        expect([await of(a), await of(b)]).toEqual(['deletion', null]);
        const [table] = await c.query<{ forced: boolean }>(
          'select relforcerowsecurity as forced from pg_class where oid = $1::text::regclass',
          [COPY],
        );
        expect(table?.forced).toBe(true);
      } finally {
        await c.query('rollback');
      }
    });
  });
});
