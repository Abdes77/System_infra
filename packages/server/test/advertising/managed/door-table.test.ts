// The attack case of the door's table for managed accounts (Q41.1284, point 4): our Business Center
// named at the door of a tenant, whose request carries our token (step TADMS07b).
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { withManagerRows } from '../../../../db/test/ads-managers-lock.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import { sendWire } from '../../../src/advertising/transport/index.ts';
import { setPaceScopeForTests } from '../../../src/advertising/transport/pacing.ts';
import type { WireRequest } from '../../../src/advertising/transport/wire-types.ts';
import {
  type AdsTenant,
  adsTenant,
  alarmsOf,
  inputFor,
  managedRow,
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

const ACCOUNT = '7111111111111111111';
const CENTER = '7000000000000000001';
const API = 'https://business-api.tiktok.com/open_api/v1.3';
const TOKEN = { 'Access-Token': '{{secret:oauthAccessToken}}' };

let world: Platforms;
let t1: AdsTenant;
let release: (() => Promise<void>) | undefined;

beforeAll(async () => {
  world = await startPlatforms();
  t1 = await adsTenant();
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
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(async () => {
  setEgressForTests(null);
  setPaceScopeForTests(null);
  await release?.();
  await world?.close();
});

const list = (query: string): WireRequest => ({
  method: 'GET',
  url: `${API}/identity/get/?advertiser_id=${ACCOUNT}&${query}`,
  headers: TOKEN,
  secrets: ['oauthAccessToken'],
});

/** The ad under T1's linked TikTok account 301, our center in the body as the wire writes it. */
const create = (query = ''): WireRequest => ({
  method: 'POST',
  url: `${API}/smart_plus/ad/create/${query}`,
  headers: { ...TOKEN, 'Content-Type': 'application/json' },
  secrets: ['oauthAccessToken'],
  body: JSON.stringify({
    advertiser_id: ACCOUNT,
    creative_list: [
      {
        creative_info: {
          ad_format: 'SINGLE_VIDEO',
          identity_type: 'BC_AUTH_TT',
          identity_id: '301',
          identity_authorized_bc_id: CENTER,
        },
      },
    ],
  }),
});

describe(managedCase('M4-18').title, () => {
  it('nothing of it is sent, and each attempt raises one alarm', async () => {
    await putManager('tiktok', { externalId: CENTER });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const row = managedRow('tiktok', { externalId: ACCOUNT, parentExternalId: CENTER });
    const objects = { ids: ['301', CENTER], owned: async () => true };
    const send = (request: WireRequest, vouched = true) =>
      sendWire(inputFor(t1, row, { request, priority: 'safety', ...(vouched ? { objects } : {}) }));
    const alarms = async () => (await alarmsOf(t1.tenantId)).tiktok ?? 0;

    const center = `identity_authorized_bc_id=${CENTER}`;
    const attempts: [string, WireRequest, boolean?][] = [
      ['the list of our center', list(`identity_type=BC_AUTH_TT&${center}`)],
      ['the list of TT_USER', list('identity_type=TT_USER')],
      ['the list of TT_USER, not vouched for', list('identity_type=TT_USER'), false],
      ['the list of CUSTOMIZED_USER', list('identity_type=CUSTOMIZED_USER')],
      ['our center in the query of an ad', create(`?${center}`)],
      ['our center as `bc_id` in the query of an ad', create(`?bc_id=${CENTER}`)],
    ];
    for (const [what, request, vouched] of attempts) {
      const before = await alarms();
      expect(await send(request, vouched), what).toEqual({
        kind: 'not_sent',
        reason: 'wrong_account',
        retryAfterMs: null,
      });
      expect(await alarms(), what).toBe(before + 1);
    }
    expect(world.api).toHaveLength(0);
    expect(log).toHaveBeenCalledTimes(attempts.length);

    expect((await send(create())).kind).toBe('answered');
    expect(world.api.map(({ body }) => body)).toEqual([create().body]);
    expect(await alarms()).toBe(attempts.length);
  });
});
