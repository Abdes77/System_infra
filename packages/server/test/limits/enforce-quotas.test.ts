// `limits.enforce_quotas` (TOF1S07b; Q42.108; docs/design/part-42.md 4.2, 4.4): the amounts of one
// company refuse while the installation only observes. Every quota and ceiling there is today is
// asked; its request rate, its database work and the size of a direct import stay in the mode of the
// installation; without the switch nothing differs.
import { FAIR_USE } from '@erp/config';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// The files that define the other quotas, so that `definedQuotas` has them all.
import '../../src/api-keys/usage.ts';
import '../../src/datasources/limits.ts';
import '../../src/voice/limits.ts';
import '../../src/webhooks/limits.ts';
import { limitsMode } from '../../src/limits/mode.ts';
import {
  amountsHold,
  ceilingRefusal,
  definedQuotas,
  type QuotaContext,
  quotaRefusal,
  quotaUsageCache,
} from '../../src/limits/quota.ts';
import { memoryRateStore } from '../../src/limits/rate.ts';
import { testApp } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { setLimits } from '../portal/limits-support.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

const SWITCH = { 'limits.enforce_quotas': 1 };
const CEILINGS = [FAIR_USE.portalUsers.key, FAIR_USE.portalLinks.key];

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** A company that has used nothing, asked with these limits; `usage` holds what was counted. */
function asked(limits: Record<string, number>): QuotaContext & { usage: UsageCounters } {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  return {
    tenantId: newId(),
    limits,
    usage: new UsageCounters(),
    cache: quotaUsageCache({ read: async () => [] }),
    count: async () => 0,
  };
}

describe('the rule of the switch', () => {
  it('knows the quotas of today, each of them by its key', () => {
    expect(definedQuotas().map((q) => q.key)).toEqual([
      'records.count',
      'storage.bytes',
      'ai.tokens_month',
      'api.calls_month',
      'datasources.calls_month',
      'voice.seconds_month',
      'webhooks.deliveries_month',
    ]);
  });

  it.each([
    'records.count',
    'storage.bytes',
    'ai.tokens_month',
    'api.calls_month',
    'datasources.calls_month',
    'voice.seconds_month',
    'webhooks.deliveries_month',
  ])('%s refuses with it, and only with it, while the installation observes', async (key) => {
    const refusal = { key, used: 0, limit: 0 };
    expect(await quotaRefusal(asked({ [key]: 0, ...SWITCH }), key)).toEqual(refusal);
    // A company that would only be observed itself: the switch still holds for its amounts.
    expect(await quotaRefusal(asked({ [key]: 0, 'limits.enforce': 0, ...SWITCH }), key)).toEqual(
      refusal,
    );
    for (const off of [{}, { 'limits.enforce_quotas': 0 }, { 'limits.enforce_quotas': 2 }]) {
      expect(await quotaRefusal(asked({ [key]: 0, ...off }), key)).toBeNull();
    }
    vi.stubEnv('LIMITS_ENFORCE', '1');
    expect(await quotaRefusal(asked({ [key]: 0 }), key)).toEqual(refusal);
  });

  it.each(CEILINGS)('the ceiling %s refuses with it, and only with it', async (key) => {
    const refusal = { key, used: 3, limit: 3 };
    expect(await ceilingRefusal(asked({ [key]: 3, ...SWITCH }), key, 3)).toEqual(refusal);
    expect(await ceilingRefusal(asked({ [key]: 3, ...SWITCH }), key, 2)).toBeNull();
    expect(await ceilingRefusal(asked({ [key]: 3 }), key, 3)).toBeNull();
  });

  it('use beyond the tokens that is billed stays allowed', async () => {
    const quota = { ...asked({ 'ai.tokens_month': 0, ...SWITCH }), billedBeyond: async () => true };
    expect(await quotaRefusal(quota, 'ai.tokens_month')).toBeNull();
  });

  it('leaves the mode as it is: rates, database work and the size of an import follow that', () => {
    expect(limitsMode(SWITCH)).toBe('observe');
    expect(amountsHold(SWITCH)).toBe(true);
    expect(amountsHold({})).toBe(false);
    expect(amountsHold({ 'limits.enforce': 1 })).toBe(true);
  });
});

describe('a company with the switch, over its requests', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
  }, 120_000);
  afterAll(() => purgeTenant(ws.tenantId));

  const api = () => testApp({ rateStore: memoryRateStore() }).as(ws.members.admin.session, ws.host);
  const add = (client: ReturnType<typeof api>) =>
    client.call('records.create', { typeId: DEAL, values: { [NAME]: 'One', [STAGE]: 'lead' } });
  const status = async (client: ReturnType<typeof api>) =>
    (
      await answer<{
        mode: string;
        items: { key: string; used: number | null; limit: number | null }[];
      }>(client.call('limits.status'))
    ).data;

  it('refuses the amount and not the rate, and says so on the usage page', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await setLimits(ws.tenantId, { 'records.count': 2, 'rate.user': 2, 'db.concurrent': 1 });
    const watched = api();
    for (let n = 0; n < 2; n++) expect((await add(watched)).status).toBe(200);
    // Observed: the third one is added, over the limit and over the rate.
    expect((await add(watched)).status).toBe(200);
    expect((await status(watched)).mode).toBe('observe');

    await setLimits(ws.tenantId, SWITCH);
    const held = api();
    const refused = await add(held);
    expect([refused.status, refused.data]).toMatchObject([
      402,
      { code: 'QUOTA_EXCEEDED', data: { key: 'records.count', used: 3, limit: 2 } },
    ]);
    // Beyond two requests a minute, and two at once with one place in the database.
    for (const res of await Promise.all([
      held.call('records.list', { typeId: DEAL }),
      held.call('records.list', { typeId: DEAL }),
      held.call('records.list', { typeId: DEAL }),
    ])) {
      expect(res.status).toBe(200);
    }
    const told = await status(held);
    expect(told.mode).toBe('enforce');
    expect(told.items.find((item) => item.key === 'records.count')).toMatchObject({
      used: 3,
      limit: 2,
    });
  });

  it('shows the records of the moment beside a small limit, and the measure without the switch', async () => {
    await setLimits(ws.tenantId, { 'records.count': 5, 'rate.user': 600 });
    const records = async () =>
      (await status(api())).items.find((item) => item.key === 'records.count');
    expect(await records()).toMatchObject({ used: 3, limit: 5 });
    await setLimits(ws.tenantId, { 'limits.enforce_quotas': 0 });
    expect(await records()).toMatchObject({ used: 0, limit: 5 });
  });
});
