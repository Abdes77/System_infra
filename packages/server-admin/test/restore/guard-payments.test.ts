// The payments of invoices under the guards of a tenant restore (part 15, track T15I, step T15IS17):
// `tenant.invoicing_payments` is a `guard` table, so a restore that would lose a payment recorded since,
// or make a voided one count again, is refused. The two guards of the swap are called by themselves, as
// in `guard-prints.test.ts`; a whole run is `swap.test.ts`, with an invoice.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { newEntity, put, setTenant } from '../../../db/test/documents/support.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { guardTableRewound, lockedGuardPrints } from '../../src/restore/replay.ts';

const TABLE = 'invoicing_payments';
let tenantId = '';
let entity = '';
let payment = '';

const paymentRow = () => {
  const row = tenantRows[TABLE]?.(tenantId).row;
  if (row === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...row, id: newId(), legal_entity_id: entity };
};

/** What the guard says after `change`, in a transaction of the swap's role that is rolled back. */
const rewoundAfter = (change: (c: SqlRunner) => Promise<unknown>): Promise<string | null> =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await setTenant(c, tenantId);
      const query = (text: string, params?: readonly unknown[]) => c.query(text, params ?? []);
      const before = await lockedGuardPrints(query, [TABLE], tenantId);
      expect(before.get(TABLE)?.split(':')[0]).toBe('1');
      await change(c);
      return await guardTableRewound(query, before, () => 1, tenantId);
    } finally {
      await c.query('rollback');
    }
  });

beforeAll(async () => {
  tenantId = (await createTestTenant()).tenantId;
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await setTenant(c, tenantId);
    entity = await newEntity(c, tenantId);
    const row = paymentRow();
    payment = row.id;
    await put(c, TABLE, row);
    await c.query('commit');
  });
}, 30_000);
afterAll(async () => {
  await purgeTenant(tenantId);
});

it('a restore after which every payment stands as it stood is let through', async () => {
  expect(await rewoundAfter(async () => {})).toBeNull();
});

it('a payment voided since is named, though the number of rows is the same', async () => {
  const voided = `update tenant.invoicing_payments
    set voided_at = now(), void_reason = 'Entered twice' where tenant_id = $1::uuid and id = $2::uuid`;
  expect(await rewoundAfter((c) => c.query(voided, [tenantId, payment]))).toBe(TABLE);
});

it('a payment recorded since is named', async () => {
  expect(await rewoundAfter((c) => put(c, TABLE, paymentRow()))).toBe(TABLE);
});
