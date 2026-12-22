// commitChange follows the flag (T11AS03, design part-11 2.3; tenancy §5.1, §5.2): the audit row
// and the outbox rows of a save go to the tables `logTables` names, and only there; with `legacy`
// they land exactly as before part 11. Flag states come from the per-process seam; the shared
// test database's own flag is the run's (`testLogFlag()`).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Change, TestTenant } from '../../src/contract.ts';
import { commitChange, getTenantDb, writeEvent } from '../../src/index.ts';
import {
  createTestTenant,
  newTenantId,
  purgeTenant,
  testLogFlag,
  useTestLogFlag,
} from '../../src/testing.ts';
import { pointers } from '../write-path/support.ts';
import { asAdmin, countsWhere } from './support.ts';

afterEach(() => {
  useTestLogFlag(null);
});

const BY_REQUEST = { audit: 'request_id = $2', outbox: `payload->>'request' = $2` };

/** A save with one audit row and three events: two from `events`, one by `writeEvent` in `apply`. */
function save(request: string): Change<string> {
  return {
    actor: { userId: newTenantId(), staffId: null, requestId: request },
    action: 'test.logs',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic: 'test.logs.inner', payload: { request } }),
    audit: (inner) => ({ request, inner }),
    events: () => [
      { topic: 'test.logs.a', payload: { request } },
      { topic: 'test.logs.b', payload: { request, n: 2 } },
    ],
  };
}

const AUDIT_ROW = `select tenant_id::text, actor_user_id::text, actor_staff_id, action, object_kind,
  object_id, detail, request_id, abs(extract(epoch from now() - at)) < 300 as new`;
const OUTBOX_ROW = `select id::text, tenant_id::text, topic, payload, attempts, processed_at,
  available_at = created_at as due_now, abs(extract(epoch from now() - created_at)) < 300 as new`;

/** The rows of one save as they are stored, whichever table holds them. */
async function stored(tenant: TestTenant, request: string, flag: 'legacy' | 'v2') {
  const audit = flag === 'v2' ? 'tenant.audit_log_v2' : 'tenant.audit_log';
  const outbox = flag === 'v2' ? 'tenant.outbox_v2' : 'tenant.outbox';
  return asAdmin(tenant, async (q) => ({
    audit: (await q(`${AUDIT_ROW} from ${audit} where request_id = $1`, [request])).map((r) => ({
      ...r,
      actor_user_id: 'user',
      // The id of the event `apply` wrote, which differs from save to save.
      detail: { ...(r.detail as object), inner: typeof (r.detail as { inner?: unknown }).inner },
    })),
    outbox: (
      await q(`${OUTBOX_ROW} from ${outbox} where payload->>'request' = $1 order by topic`, [
        request,
      ])
    ).map(({ id, ...r }) => ({ ...r, id: typeof id })),
    ids: (
      await q<{ id: string }>(`select id::text from ${outbox} where payload->>'request' = $1`, [
        request,
      ])
    )
      .map((r) => r.id)
      .sort(),
  }));
}

describe('commitChange writes to the tables of the flag', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each([
    ['legacy', 'tenant.audit_log', 'tenant.outbox'],
    ['v2', 'tenant.audit_log_v2', 'tenant.outbox_v2'],
  ] as const)(
    'with %s: the audit row goes to %s and the outbox rows to %s, nothing elsewhere',
    async (flag, audit, outbox) => {
      useTestLogFlag(flag);
      const request = newTenantId();
      await commitChange(getTenantDb(tenant.tenantId), save(request));
      const counts = await countsWhere(tenant, BY_REQUEST, [request]);
      expect(counts).toEqual({
        'tenant.audit_log': audit === 'tenant.audit_log' ? 1 : 0,
        'tenant.audit_log_v2': audit === 'tenant.audit_log_v2' ? 1 : 0,
        'tenant.outbox': outbox === 'tenant.outbox' ? 3 : 0,
        'tenant.outbox_v2': outbox === 'tenant.outbox_v2' ? 3 : 0,
      });
      // Each outbox row has its pointer, for this tenant.
      const rows = await stored(tenant, request, flag);
      const due = await pointers<{ outbox_id: string; tenant_id: string }>(
        tenant,
        'tenant_id = $1::uuid and outbox_id = any($2::uuid[])',
        [tenant.tenantId, rows.ids],
      );
      expect(due.map((p) => p.outbox_id).sort()).toEqual(rows.ids);
      expect(new Set(due.map((p) => p.tenant_id))).toEqual(new Set([tenant.tenantId]));
    },
  );

  it('with v2 the rows are the very rows legacy writes, only in the other tables', async () => {
    const rows: Record<string, unknown> = {};
    for (const flag of ['legacy', 'v2'] as const) {
      useTestLogFlag(flag);
      const request = `same.${flag}`;
      await commitChange(getTenantDb(tenant.tenantId), save(request));
      const got = await stored(tenant, request, flag);
      rows[flag] = JSON.parse(
        JSON.stringify({ audit: got.audit, outbox: got.outbox }).replaceAll(request, 'REQ'),
      );
    }
    expect(rows.v2).toEqual(rows.legacy);
    const legacy = rows.legacy as { audit: Record<string, unknown>[]; outbox: unknown[] };
    expect(legacy.audit).toEqual([
      {
        tenant_id: tenant.tenantId,
        actor_user_id: 'user',
        actor_staff_id: null,
        action: 'test.logs',
        object_kind: 'test',
        object_id: 'REQ',
        detail: { request: 'REQ', inner: 'string' },
        request_id: 'REQ',
        new: true,
      },
    ]);
    expect(legacy.outbox).toHaveLength(3);
    expect(legacy.outbox[0]).toEqual({
      tenant_id: tenant.tenantId,
      topic: 'test.logs.a',
      payload: { request: 'REQ' },
      attempts: 0,
      processed_at: null,
      due_now: true,
      new: true,
      id: 'string',
    });
  });

  it("without the seam a save writes to the tables of the database's flag", async () => {
    const request = newTenantId();
    await commitChange(getTenantDb(tenant.tenantId), save(request));
    const counts = await countsWhere(tenant, BY_REQUEST, [request]);
    const v2 = testLogFlag() === 'v2';
    expect(counts).toEqual({
      'tenant.audit_log': v2 ? 0 : 1,
      'tenant.audit_log_v2': v2 ? 1 : 0,
      'tenant.outbox': v2 ? 0 : 3,
      'tenant.outbox_v2': v2 ? 3 : 0,
    });
  });

  it('a failing save leaves nothing in any of the four tables', async () => {
    for (const flag of ['legacy', 'v2'] as const) {
      useTestLogFlag(flag);
      const request = newTenantId();
      const boom = new Error('late');
      const failing = { ...save(request), events: () => [] as never[] };
      await expect(commitChange(getTenantDb(tenant.tenantId), failing)).rejects.toThrow();
      const throwing = {
        ...save(request),
        audit: () => {
          throw boom;
        },
      };
      await expect(commitChange(getTenantDb(tenant.tenantId), throwing)).rejects.toBe(boom);
      expect(await countsWhere(tenant, BY_REQUEST, [request])).toEqual({
        'tenant.audit_log': 0,
        'tenant.audit_log_v2': 0,
        'tenant.outbox': 0,
        'tenant.outbox_v2': 0,
      });
    }
  });
});
