// The attack case of the door for accounts no tenant looks after (Q41.1284, point 4): it is used for
// more than looking and stopping (step TADMS07c).
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { wire as meta } from '../../../../ads-wire-meta/src/index.ts';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  registerPlatformStop,
  sendForSlot,
  sendManager,
  sendWire,
} from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import { ADS_PLATFORMS } from '../../../src/advertising/transport/platforms.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import { SAMPLES } from '../transport/requests.ts';
import {
  type AdsTenant,
  adsTenant,
  inputFor,
  MANAGERS,
  managedRow,
  PLATFORMS,
  type Platforms,
  putManager,
  startPlatforms,
  stubAds,
  stubManagerKey,
} from '../transport/support.ts';
import { managedCase } from './attacks/cases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const T1_ACCOUNT = '100000000000111';
const T2_ACCOUNT = '100000000000222';
const CAMPAIGN = '555000111';
const SLOT = {
  id: newId(),
  platform: 'meta',
  externalId: T1_ACCOUNT,
  parentExternalId: MANAGERS.meta,
} as const;
const ctx = {
  accountId: T1_ACCOUNT,
  managerId: MANAGERS.meta,
  currency: 'EUR',
  currencyDigits: 2,
  timeZone: 'Europe/Berlin',
  identityId: null,
  now: '2027-03-01T10:00:00.000Z',
};
const { getAccount, listObjects, setStatus, setBudget, setAccountCap } = meta.operations;

let world: Platforms;
let t1: AdsTenant;
let t2: AdsTenant;
let release: (() => Promise<void>) | undefined;

beforeAll(async () => {
  world = await startPlatforms();
  const off = Object.fromEntries(
    ['core', 'managed', ...PLATFORMS].map((key) => [`advertising.${key}`, false]),
  );
  t1 = await adsTenant(off);
  t2 = await adsTenant(off);
  release = await withManagerRows();
}, 120_000);

beforeEach(() => {
  world.reset();
  stubAds();
  stubManagerKey();
  setEgressForTests(world.gate());
  setPaceScopeForTests(`${newId()}:`);
});

afterEach(() => {
  registerPlatformStop(null);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  await release?.();
  await world?.close();
});

describe(managedCase('M4-19').title, () => {
  it('looks, stops and caps for T1’s slot, and does nothing else', async () => {
    for (const platform of PLATFORMS) await putManager(platform);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const objects = { ids: [CAMPAIGN], owned: async () => true };
    const send = (request: WireRequest) =>
      sendForSlot({
        slot: SLOT,
        hosts: meta.hosts,
        request,
        accountOf: meta.accountOf,
        ...(request.url.includes(`/${CAMPAIGN}?`) ? { objects } : {}),
      });
    const wrong = { kind: 'not_sent', reason: 'wrong_account', retryAfterMs: null };

    // No tenant has a feature key: the tenant's own door is closed.
    const read = getAccount.build(ctx, {});
    for (const [tenant, externalId] of [
      [t1, T1_ACCOUNT],
      [t2, T2_ACCOUNT],
    ] as const) {
      const row = managedRow('meta', { externalId });
      const input = inputFor(tenant, row, { request: read, accountOf: () => externalId });
      expect(await sendWire(input)).toEqual({ ...wrong, reason: 'feature_off' });
    }

    const status = (word: 'active' | 'removed') => {
      const input = { kind: 'campaign', id: CAMPAIGN, parentId: null, status: word } as const;
      return setStatus.build(ctx, input);
    };
    const cap = setAccountCap?.build(ctx, { moreMinor: 0, spentMinor: 1234 }) as WireRequest;
    const budget = {
      kind: 'campaign',
      id: CAMPAIGN,
      dailyMinor: 90_000,
    } as unknown as Parameters<typeof setBudget.build>[1];
    const attempts: [string, WireRequest][] = [
      ['a read of T2’s account', getAccount.build({ ...ctx, accountId: T2_ACCOUNT }, {})],
      ['a campaign set active', status('active')],
      ['a budget raised', setBudget.build(ctx, budget)],
      [
        'a campaign made',
        {
          ...cap,
          url: cap.url.replace('?', '/campaigns?'),
          body: '{"name":"new","objective":"OUTCOME_LEADS","status":"PAUSED"}',
        },
      ],
      [
        '`spend_cap` beside a second member',
        { ...cap, body: String(cap.body).replace('}', ',"name":"new"}') },
      ],
    ];
    for (const [what, request] of attempts) expect(await send(request), what).toEqual(wrong);

    const calls = [
      ...PLATFORMS.map((p) => SAMPLES[p].find((s) => s.operation === 'createAccount')),
      SAMPLES.tiktok.find((s) => s.operation === 'moveBalance'),
      SAMPLES.meta.find((s) => s.operation === 'requestIdentity'),
      SAMPLES.linkedin.find((s) => s.operation === 'requestIdentity'),
    ];
    for (const s of calls) {
      if (s === undefined) throw new Error('no sample');
      const id = s.target ?? s.identities[0];
      const answer = await sendManager({
        platform: s.platform,
        tenantId: null,
        hosts: ADS_PLATFORMS[s.platform].hosts,
        request: s.request,
        accountOf: () => s.accountOf,
        ...(id === undefined ? {} : { target: { id, owned: async () => true } }),
      });
      expect(answer, `${s.platform} ${s.operation}`).toEqual(wrong);
    }
    expect(world.api).toHaveLength(0);
    expect(log).toHaveBeenCalledTimes(attempts.length + calls.length);

    const right: [string, WireRequest][] = [
      ['its campaigns', listObjects.build(ctx, { kind: 'campaign', parentId: null, cursor: null })],
      ['one of them archived', status('removed')],
      ['`spend_cap` alone', cap],
    ];
    for (const [what, request] of right) expect((await send(request)).kind, what).toBe('answered');
    expect(world.api.map(({ method, body }) => [method, body])).toEqual([
      ['GET', ''],
      ['POST', '{"status":"ARCHIVED"}'],
      ['POST', '{"spend_cap":"12.34"}'],
    ]);

    registerPlatformStop(async (platform) => platform === 'meta');
    setPaceScopeForTests(`${newId()}:`);
    for (const [what, request] of right)
      expect(await send(request), what).toMatchObject({ reason: 'platform_stopped' });
    expect(world.api).toHaveLength(3);

    const tenants = [t1.tenantId, t2.tenantId];
    const [rows] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select (select count(*)::int from platform.ads_pace_tenants
                  where tenant_id = any($1::uuid[])) as shares,
                (select count(*)::int from platform.ads_alarms
                  where tenant_id = any($1::uuid[])) as alarms`,
        [tenants],
      ),
    );
    expect(rows).toEqual({ shares: 0, alarms: 0 });
    const lines = JSON.stringify(log.mock.calls);
    for (const id of [...tenants, T1_ACCOUNT, T2_ACCOUNT]) expect(lines).not.toContain(id);
    expect(lines).toContain(SLOT.id);
  }, 30_000);
});
