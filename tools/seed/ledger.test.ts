// The demo books of `pnpm seed` (step T18LS18): the plan of entries, and `seedLedger` on a tenant of
// this file only: with a locked period, resumed after a run that stopped half way, and again with
// nothing left to do.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  commitVersion,
  loadAccess,
  resetLoaderCaches,
} from '../../packages/config/src/server/index.ts';
import { newId } from '../../packages/db/src/id.ts';
import { getTenantDb } from '../../packages/db/src/index.ts';
import { closeConnections, purgeTenant, withConn } from '../../packages/db/src/testing.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import { ensureDefaultEntity } from '../../packages/records/src/entities.ts';
import { createRecordStore } from '../../packages/records/src/index.ts';
import { lockPeriod, reopenPeriod } from '../../packages/server/src/finance/periods.ts';
import { verifyBalances } from '../../packages/server/src/ledger/balances.ts';
import { seedTenant } from '../../packages/server/src/testing.ts';
import { crmVersion, objectOf, ROLE_IDS } from '../../packages/server/test/procedures/support.ts';
import {
  COST_CENTERS,
  dayBefore,
  LEDGER_FEATURES,
  ledgerPlan,
  PROJECT,
  seedId,
  seedLedger,
} from './ledger.mjs';

const NOW = new Date('2026-05-20T23:30:00Z');

describe('the plan of the demo books', () => {
  const plan = ledgerPlan(NOW);

  it('has a balanced entry of at least two lines for every reference, each once', () => {
    expect(new Set(plan.map((e) => e.reference)).size).toBe(plan.length);
    for (const e of plan) {
      expect(e.lines.length, e.reference).toBeGreaterThanOrEqual(2);
      const lines = e.lines as { debit?: number; credit?: number }[];
      const sum = (side: 'debit' | 'credit') =>
        lines.reduce((total, l) => total + (l[side] ?? 0), 0);
      expect(sum('debit'), e.reference).toBe(sum('credit'));
      expect(sum('debit'), e.reference).toBeGreaterThan(0);
      for (const l of lines) {
        expect((l.debit === undefined) !== (l.credit === undefined), e.reference).toBe(true);
      }
    }
  });

  it('is a dozen posted entries with one opening, one reversal and one draft', () => {
    expect(plan.filter((e) => e.post)).toHaveLength(12);
    expect(plan.filter((e) => !e.post)).toHaveLength(1);
    expect(plan.filter((e) => e.reverse)).toHaveLength(1);
    expect(plan.filter((e) => e.kind === 'opening')).toHaveLength(1);
  });

  it('lies in the last three months and never in the future, the oldest first', () => {
    for (const today of [NOW, new Date('2026-01-01T00:00:00Z'), new Date()]) {
      const dates = ledgerPlan(today).map((e) => e.date);
      expect(dates).toEqual([...dates].sort());
      expect(dates.every((d) => d < today.toISOString().slice(0, 10))).toBe(true);
      expect((dates[0] as string) >= dayBefore(today, 92)).toBe(true);
    }
  });

  it('gives a command the same id every time, another per tenant and name', () => {
    const tenant = newId();
    const id = seedId(tenant, 'SEED-01:post');
    expect(seedId(tenant, 'SEED-01:post')).toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(seedId(tenant, 'SEED-02:post')).not.toBe(id);
    expect(seedId(newId(), 'SEED-01:post')).not.toBe(id);
  });
});

describe('seeding the books of a tenant', () => {
  const actor = { userId: null, staffId: null, requestId: 'test.seed.ledger' };
  const typeId = (key: string) => objectOf('record_type', key).id;
  const fieldId = (type: string, key: string) => objectOf('field', key, typeId(type)).id;
  const today = new Date();
  /** The last day of the month two months back: part of the entries lie on or before it. */
  const lockedThrough = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 0))
    .toISOString()
    .slice(0, 10);
  let tenantId = '';
  let adminId = '';
  let entityId = '';

  beforeAll(async () => {
    const email = `seed-ledger-${newId()}@example.test`;
    const made = await seedTenant({
      subdomain: `sl${newId().slice(-12)}`,
      plan: 'standard',
      users: [email],
    });
    tenantId = made.tenantId;
    adminId = made.users[email] as string;
    const db = getTenantDb(tenantId);
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      pins: [{ templateId: '0190f200-0000-7000-8000-000000000001', version: await crmVersion() }],
      doc: { schemaVersion: 1, objects: [] },
    });
    await setUserRoles(db, actor, adminId, [ROLE_IDS.admin]);
    await withConn('migrator', 'platform', async (c) => {
      for (const key of LEDGER_FEATURES) {
        await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
          key,
        ]);
      }
    });
    entityId = (await ensureDefaultEntity(db, actor, { name: 'Seeded' })).id;
  }, 180_000);

  afterAll(async () => {
    if (tenantId) await purgeTenant(tenantId);
    await closeConnections();
  });

  const seed = () => seedLedger({ tenantId, adminId, today });
  const rows = <T>(text: string) =>
    getTenantDb(tenantId).read((tx) => tx.query<T & Record<string, unknown>>(text));
  const state = async () => ({
    entries: await rows<{ reference: string | null; status: string; id: string }>(
      `select reference, status, id::text as id from tenant.rt_ledger_entry
        where deleted_at is null order by reference nulls last, id`,
    ),
    lines: await rows(
      `select id::text as id, version from tenant.rt_ledger_line where deleted_at is null order by id`,
    ),
    dimensions: [
      ...(await dimensionRows('ledger_cost_center')),
      ...(await dimensionRows('ledger_project')),
    ],
  });

  it('leaves out what a locked period refuses, and says which', async () => {
    const db = getTenantDb(tenantId);
    await lockPeriod(
      { db, actor: { ...actor, userId: adminId } },
      { legalEntityId: entityId, area: 'ledger', through: lockedThrough },
    );
    const planned = ledgerPlan(today);
    const closed = planned.filter((e) => e.post && e.date <= lockedThrough);
    expect(closed.length).toBeGreaterThan(0);
    const done = await seed();
    expect(done).not.toHaveProperty('reason');
    expect(done.leftOut).toEqual(closed.map((e) => e.reference));
    expect(done.made).toBe(planned.length);
    expect(done.posted).toBe(12 - closed.length);
    const { entries } = await state();
    for (const e of closed) {
      expect(entries.find((r) => r.reference === e.reference)?.status, e.reference).toBe('draft');
    }
  });

  it('finishes what a run left half done, and then has nothing more to do', async () => {
    const db = getTenantDb(tenantId);
    // As a run stopped between two lines: the oldest draft has lost its last one.
    const [first] = await rows<{ id: string }>(
      `select id::text as id from tenant.rt_ledger_entry where reference = 'SEED-01'`,
    );
    const gone = await rows<{ id: string }>(
      `select id::text as id from tenant.rt_ledger_line
        where entry_id = '${first?.id}' order by position desc limit 1`,
    );
    await removeLine(gone[0]?.id as string);
    const [lock] = await rows<{ version: number }>(
      `select version from tenant.period_locks where legal_entity_id = '${entityId}'`,
    );
    await reopenPeriod(
      { db, actor: { ...actor, userId: adminId } },
      {
        legalEntityId: entityId,
        area: 'ledger',
        through: '2000-12-31',
        reason: 'test',
        expectedVersion: Number(lock?.version),
      },
    );
    const done = await seed();
    expect(done.leftOut).toEqual([]);
    expect(done.made).toBe(0);
    const after = await state();
    const planned = ledgerPlan(today);
    for (const e of planned) {
      const row = after.entries.find((r) => r.reference === e.reference);
      expect(row?.status, e.reference).toBe(e.reverse ? 'reversed' : e.post ? 'posted' : 'draft');
    }
    // The planned entries and the one reversal.
    expect(after.entries).toHaveLength(planned.length + 1);
    expect(after.lines).toHaveLength(
      planned.reduce((n, e) => n + e.lines.length, 0) +
        (planned.find((e) => e.reverse)?.lines.length ?? 0),
    );
    expect(after.dimensions).toHaveLength(COST_CENTERS.length + [PROJECT].length);
    expect(await verifyBalances(db)).toEqual([]);

    expect(await seed()).toEqual({ made: 0, posted: 0, reversed: 0, leftOut: [] });
    expect(await state()).toEqual(after);
  });

  async function adminStore() {
    resetLoaderCaches();
    const { schema, policy } = await loadAccess({
      tenantId,
      user: { id: adminId },
      features: [...LEDGER_FEATURES],
    });
    return createRecordStore({
      db: getTenantDb(tenantId),
      schema,
      policy,
      actor: { ...actor, userId: adminId },
    });
  }

  async function dimensionRows(key: string) {
    const listed = await (await adminStore()).list({ typeId: typeId(key), limit: 50 });
    return listed.rows.map((r) => ({ id: r.id, version: r.version }));
  }

  async function removeLine(id: string): Promise<void> {
    const store = await adminStore();
    const row = await store.get(typeId('ledger_line'), id);
    expect(row?.values[fieldId('ledger_line', 'position')]).toBeGreaterThan(1);
    await store.remove(typeId('ledger_line'), id, { expectedVersion: row?.version ?? 0 });
  }
});
