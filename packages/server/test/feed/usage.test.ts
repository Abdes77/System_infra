// T06AS05: a poll of the change feed writes no usage (docs/design/part-06.md 2.3, 4.1 `usage.ts`):
// the one path `/api/rpc/changes/since` is exempt, nothing broader. Only this file's own tenant's
// usage rows are counted (other files write theirs at the same time).
import type { UsageItem } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { USAGE_EXEMPT_PATH } from '../../src/middleware/usage.ts';
import {
  type SeededTenant,
  seedTenant,
  signInAs,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';

const CASE_MS = 15_000;
const today = () => new Date().toISOString().slice(0, 10);

let tenant: SeededTenant;
let session: TestSession;
beforeAll(async () => {
  const email = `${unique('feed-usage')}@example.test`;
  tenant = await seedTenant({ subdomain: unique('feedusage'), plan: 'standard', users: [email] });
  await overrideFeatures(tenant.tenantId, { 'changes.feed': true });
  session = await signInAs(email, tenant.host);
}, 30_000);

/** A POST of the RPC protocol to `path` on the tenant's host, with the member's session. */
const post = (app: ReturnType<typeof testApp>, path: string, input: unknown) =>
  app.fetch(
    new Request(`https://${tenant.host}${path}`, {
      method: 'POST',
      headers: {
        origin: `https://${tenant.host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json: input }),
    }),
  );

/** This tenant's `api_calls` of today (0 without a row). */
const apiCalls = async (): Promise<number> => {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select value from platform.usage_daily where tenant_id = $1 and metric = 'api_calls' and day = $2`,
      [tenant.tenantId, today()],
    ),
  );
  return rows.reduce((sum, r) => sum + Number(r.value), 0);
};

describe('usage of a changes.since request', () => {
  it(
    'a changes.since request writes no usage_add; a records.list request of the tenant writes one',
    async () => {
      const calls: UsageItem[][] = [];
      const app = testApp({ usage: async (batch) => void calls.push(batch) });
      const first = await post(app, USAGE_EXEMPT_PATH, { cursor: null });
      expect(first.status).toBe(200);
      const { cursor } = ((await first.json()) as { json: { cursor: string } }).json;
      expect((await post(app, USAGE_EXEMPT_PATH, { cursor })).status).toBe(200);
      // A refused poll (an input over 120 characters) is not counted either.
      expect((await post(app, USAGE_EXEMPT_PATH, { cursor: 'v'.repeat(121) })).status).toBe(400);
      expect(calls).toEqual([]);

      const list = await post(app, '/api/rpc/records/list', {
        typeId: '0190d6a0-0000-7000-8000-00000000f001',
      });
      expect(list.status).toBeGreaterThanOrEqual(200);
      expect(calls).toEqual([
        [{ tenantId: tenant.tenantId, day: today(), metric: 'api_calls', value: 1 }],
      ]);
    },
    CASE_MS,
  );

  it(
    'the exemption is that one path only: a longer or a neighbouring path is counted',
    async () => {
      const calls: UsageItem[][] = [];
      const app = testApp({ usage: async (batch) => void calls.push(batch) });
      for (const path of [
        `${USAGE_EXEMPT_PATH}x`,
        `${USAGE_EXEMPT_PATH}/more`,
        '/api/rpc/changes',
        '/api/rpc/changes/sinc',
      ]) {
        await post(app, path, { cursor: null });
      }
      expect(calls).toHaveLength(4);
      for (const batch of calls) {
        expect(batch[0]).toEqual({
          tenantId: tenant.tenantId,
          day: today(),
          metric: 'api_calls',
          value: 1,
        });
      }
    },
    CASE_MS,
  );

  it(
    "through the real usage_add: polls leave the tenant's api_calls as they were",
    async () => {
      const app = testApp();
      const before = await apiCalls();
      const first = await post(app, USAGE_EXEMPT_PATH, { cursor: null });
      const { cursor } = ((await first.json()) as { json: { cursor: string } }).json;
      for (let i = 0; i < 5; i += 1) await post(app, USAGE_EXEMPT_PATH, { cursor });
      expect(await apiCalls()).toBe(before);
      await post(app, '/api/rpc/me/get', undefined);
      expect(await apiCalls()).toBe(before + 1);
    },
    CASE_MS,
  );
});
