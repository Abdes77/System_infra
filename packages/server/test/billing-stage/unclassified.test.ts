// A procedure without `effect` counts as `change` (docs/design/part-01.md 2.5): a procedure another
// track adds and nobody classifies is refused in the read-only stage. The contract is mocked with
// two stub procedures, one without `effect` and one with `effect: 'read'`, so the request path
// (packages/server/src/middleware/rpc.ts) sees them like any procedure of the contract.
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../../src/middleware/context.ts';
import { stageRefusal } from '../../src/middleware/rpc.ts';
import { impl } from '../../src/procedures/base.ts';
import { procedures } from '../../src/procedures/index.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('@erp/api-contract', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@erp/api-contract')>();
  const { z } = await import('zod');
  const out = z.object({ ok: z.boolean() });
  return {
    ...actual,
    contract: {
      ...actual.contract,
      stageStub: {
        unclassified: actual.procedure({ feature: 'core', scope: 'tenant' }).output(out),
        reader: actual.procedure({ feature: 'core', scope: 'tenant', effect: 'read' }).output(out),
      },
    },
  };
});

const DAY = 86_400_000;
type StubHandler = { handler: (fn: () => { ok: boolean }) => unknown };
const stub = (impl as unknown as Record<string, Record<string, StubHandler>>).stageStub ?? {};
const router = {
  ...procedures,
  stageStub: {
    unclassified: stub.unclassified?.handler(() => ({ ok: true })),
    reader: stub.reader?.handler(() => ({ ok: true })),
  },
} as unknown as Router<never, RequestContext>;

async function overdueFor(tenantId: string, days: number | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
    ),
  );
}

let tenantId = '';
let host = '';
let session: TestSession;
beforeAll(async () => {
  const owner = `${unique('stub')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('stub'), plan: 'standard', users: [owner] });
  tenantId = tenant.tenantId;
  host = tenant.host;
  session = await signInAs(owner, host);
}, 60_000);

describe('a procedure without effect', () => {
  it('counts as change in the one decision of the stage', () => {
    expect(stageRefusal({}, 'restricted')).toBe('TENANT_READ_ONLY');
    expect(stageRefusal({}, 'shut')).toBe('TENANT_LOCKED');
    expect(stageRefusal({}, 'past_due')).toBeNull();
    expect(stageRefusal({}, 'ok')).toBeNull();
  });

  it('answers while paid up or past due, and is refused in restricted with TENANT_READ_ONLY', async () => {
    const call = (name: string) => testApp({ router }).as(session, host).call(name);
    await overdueFor(tenantId, null);
    expect(await call('stageStub.unclassified')).toEqual({ status: 200, data: { ok: true } });
    await overdueFor(tenantId, 1);
    expect(await call('stageStub.unclassified')).toEqual({ status: 200, data: { ok: true } });

    await overdueFor(tenantId, 15);
    expect((await platformApi().billing_stage(tenantId)).stage).toBe('restricted');
    const refused = await call('stageStub.unclassified');
    expect(refused.status).toBe(402);
    expect(refused.data).toMatchObject({ code: 'TENANT_READ_ONLY' });
    // The same stub marked `read` answers.
    expect(await call('stageStub.reader')).toEqual({ status: 200, data: { ok: true } });

    await overdueFor(tenantId, 31);
    for (const name of ['stageStub.unclassified', 'stageStub.reader']) {
      const shut = await call(name);
      expect(shut.status).toBe(402);
      expect(shut.data).toMatchObject({ code: 'TENANT_LOCKED' });
    }
  });
});
