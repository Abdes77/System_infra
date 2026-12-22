// An entity id given in upper case (review of step T14ES12, docs/design/part-14.md section 5): the
// money entity changes accept a UUID in either case, as PostgreSQL does, but every audit row and
// event they write must name the entity by its stored (lower-case) id, so the audit search by
// object id, the command log and the consumers of `money.entity.updated` find the change.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  createEntity,
  type MoneyCallContext,
  setDefaultEntity,
  setEntityArchived,
  updateEntity,
} from '../../src/money/entities.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.money.entity-id-case' };
const tenants: TestTenant[] = [];

async function fresh(): Promise<{ t: TestTenant; db: TenantDb; ctx: MoneyCallContext }> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  return { t, db, ctx: { db, actor, tenant: { id: t.tenantId, name: 'Workspace' }, limits: {} } };
}

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

const admin = <T = Record<string, unknown>>(t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

/** The object ids of the audit rows and the ids of the events written for these actions. */
async function namesOf(t: TestTenant, action: string) {
  const audit = await admin<{ object_id: string }>(
    t,
    `select object_id::text as object_id from tenant.audit_log where action = $1`,
    [action],
  );
  const events = await admin<{ id: string }>(
    t,
    `select payload->>'id' as id from tenant.outbox
      where topic = 'money.entity.updated' order by created_at, id`,
  );
  return { audit: audit.map((r) => r.object_id), events: events.map((r) => r.id) };
}

describe('an entity id given in upper case', () => {
  it('update writes its audit row and event with the stored lower-case id', async () => {
    const { t, ctx } = await fresh();
    const entity = await createEntity(ctx, { code: 'A1', name: 'A', baseCurrency: 'EUR' });
    const after = await updateEntity(ctx, {
      id: entity.id.toUpperCase(),
      expectedVersion: entity.version,
      patch: { name: 'B' },
    });
    expect(after.id).toBe(entity.id);
    expect(after.name).toBe('B');
    expect(await namesOf(t, 'money.entity.update')).toEqual({
      audit: [entity.id],
      events: [entity.id],
    });
  });

  it('setDefault and setArchived write their audit rows and events with the stored id', async () => {
    const { t, ctx } = await fresh();
    const first = await createEntity(ctx, { code: 'A1', name: 'A', baseCurrency: 'EUR' });
    const second = await createEntity(ctx, { code: 'B1', name: 'B', baseCurrency: 'EUR' });
    expect(first.isDefault).toBe(true);

    const made = await setDefaultEntity(ctx, { id: second.id.toUpperCase() });
    expect(made.id).toBe(second.id);
    expect(made.isDefault).toBe(true);
    expect((await namesOf(t, 'money.entity.default')).audit).toEqual([second.id]);

    const archived = await setEntityArchived(ctx, { id: first.id.toUpperCase(), archived: true });
    expect(archived.id).toBe(first.id);
    expect(archived.archivedAt).not.toBeNull();
    const names = await namesOf(t, 'money.entity.archive');
    expect(names.audit).toEqual([first.id]);
    // setDefault: the new default and the old one; setArchived: the archived one.
    expect([...names.events].sort()).toEqual([first.id, first.id, second.id].sort());
    for (const id of names.events) expect(id).toBe(id.toLowerCase());
  });
});
