// commitChange beyond the frozen contract test (docs/contracts/tenancy.md §5.1, §5.2): checks
// registered and removed, a rolled-back apply, a database error in apply, and no handle but
// the one of getTenantDb.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Change, TestTenant } from '../../src/contract.ts';
import * as erp from '../../src/index.ts';
import { getTenantDb, InvalidChangeError, registerPreCommitCheck } from '../../src/index.ts';
import {
  closeConnections,
  createTestTenant,
  newTenantId,
  purgeTenant,
  withConn,
} from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const COUNT = `select (select count(*) from tenant.audit_log where request_id = $1)::int as audit,
  (select count(*) from tenant.outbox where payload->>'request' = $1)::int as outbox`;

describe('commitChange', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const stored = (request: string) =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query(COUNT, [request]);
      await c.query('rollback');
      return rows[0];
    });

  function change(request: string, over: Partial<Change<string>> = {}): Change<string> {
    return {
      actor: { userId: null, staffId: newTenantId(), requestId: request },
      action: 'test.write',
      object: { kind: 'test', id: request },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => 'done',
      audit: (r) => ({ r }),
      events: () => [{ topic: 'test.write', payload: { request } }],
      ...over,
    };
  }

  it('stores a null user and a staff actor, and returns the result of apply', async () => {
    const request = newTenantId();
    await expect(erp.commitChange(getTenantDb(tenant.tenantId), change(request))).resolves.toBe(
      'done',
    );
    expect(await stored(request)).toEqual({ audit: 1, outbox: 1 });
  });

  it('runs a registered check before validate, and a refusing check stops the change; removing it lifts the refusal', async () => {
    const order: string[] = [];
    const refuse = new Error('refused by check');
    let refusing = true;
    const remove = registerPreCommitCheck(async (c) => {
      if (c.action !== 'test.check') return;
      order.push('check');
      if (refusing) throw refuse;
    });
    const make = (request: string) =>
      change(request, {
        action: 'test.check',
        validate: async () => {
          order.push('validate');
        },
        apply: async () => {
          order.push('apply');
          return 'ok';
        },
      });
    const first = newTenantId();
    await expect(erp.commitChange(getTenantDb(tenant.tenantId), make(first))).rejects.toBe(refuse);
    expect(order).toEqual(['check']);
    expect(await stored(first)).toEqual({ audit: 0, outbox: 0 });

    refusing = false;
    order.length = 0;
    await erp.commitChange(getTenantDb(tenant.tenantId), make(newTenantId()));
    expect(order).toEqual(['check', 'validate', 'apply']);

    remove();
    order.length = 0;
    await erp.commitChange(getTenantDb(tenant.tenantId), make(newTenantId()));
    expect(order).toEqual(['validate', 'apply']);
  });

  it('a check registered twice is removed independently', async () => {
    let calls = 0;
    const check = async () => {
      calls += 1;
    };
    const removeA = registerPreCommitCheck(check);
    const removeB = registerPreCommitCheck(check);
    await erp.commitChange(getTenantDb(tenant.tenantId), change(newTenantId()));
    expect(calls).toBe(2);
    removeA();
    removeA();
    await erp.commitChange(getTenantDb(tenant.tenantId), change(newTenantId()));
    expect(calls).toBe(3);
    removeB();
  });

  it('rolls back the writes of apply when a later stage fails, and passes a database error on as it is', async () => {
    const request = newTenantId();
    const boom = new Error('later failure');
    const writes = change(request, {
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.outbox (tenant_id, id, topic, payload)
          values ($1::uuid, $2::uuid, 'direct', jsonb_build_object('request', $3::text))`,
          [tx.tenantId, newTenantId(), request],
        );
        return 'x';
      },
      audit: () => {
        throw boom;
      },
    });
    await expect(erp.commitChange(getTenantDb(tenant.tenantId), writes)).rejects.toBe(boom);
    expect(await stored(request)).toEqual({ audit: 0, outbox: 0 });

    const bad = change(newTenantId(), {
      apply: async (tx) => (await tx.query('select 1/0')) as never,
    });
    await expect(erp.commitChange(getTenantDb(tenant.tenantId), bad)).rejects.toMatchObject({
      code: '22012',
    });
  });

  it('refuses an event without a topic or a payload that is not JSON, and leaves nothing', async () => {
    for (const events of [
      () => [{ topic: '', payload: null }],
      () => [{ topic: 't', payload: undefined as never }],
    ]) {
      const request = newTenantId();
      await expect(
        erp.commitChange(getTenantDb(tenant.tenantId), change(request, { events })),
      ).rejects.toBeInstanceOf(InvalidChangeError);
      expect(await stored(request)).toEqual({ audit: 0, outbox: 0 });
    }
  });

  it('refuses a second statement in one query text', async () => {
    const sneaky = change(newTenantId(), {
      apply: async (tx) => {
        await tx.query('select 1; commit');
        return 'x';
      },
    });
    await expect(erp.commitChange(getTenantDb(tenant.tenantId), sneaky)).rejects.toBeDefined();
  });
});
