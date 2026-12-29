// North America is closed in a freshly migrated platform database (docs/design/part-31.md 2.15 and
// 2.16, Q31.40 and Q31.45; TS7BS16c): with everything else there that a region needs, an accepting
// database and a hosting project this process can use, the row of `platform.regions` alone refuses
// it. The database is this file's own (`regionScratch`) as the migrations leave it: **no statement
// before the last case changes `platform.regions`**; the last case opens `na`, and the same process
// offers it. The staff's half is packages/server-admin/test/tenants/region-closed.test.ts.
import { platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type RegionScratch,
  regionScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../../db/test/regions/scratch.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  ensureCrmTemplate,
  ensureStandardPlan,
  type SignupRig,
  signupRig,
  unique,
} from '../signup/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let db: RegionScratch;
let rig: SignupRig;
let session: TestSession;

beforeAll(async () => {
  db = await regionScratch();
  for (const [name, value] of Object.entries(db.stub)) vi.stubEnv(name, value);
  // Nothing of the machine's own settings reaches a case; without a token the mock hosting answers.
  for (const name of [
    'APP_REGION',
    'HOSTING_API_TOKEN',
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_NA',
  ]) {
    vi.stubEnv(name, undefined);
  }
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  // A row nothing connects to: `platform.tenants_place` would put a new tenant of `na` there.
  await db.sql(
    `insert into platform.databases (id, region, kind, state, accepts_new)
     values ('na1', 'na', 'shared', 'active', true)`,
  );
  const email = `${unique('closed')}@example.test`;
  await findOrCreateUser(email);
  session = await signInAs(email, APP_HOST);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await rig?.close();
  vi.unstubAllEnvs();
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

const app = () => testApp().as(session, APP_HOST);
const start = (region: string) =>
  app().call('signup.start', { workspaceName: 'Closed Ltd', subdomain: unique('c'), region });

/** What a signup leaves: the rows of `platform.signups` and the Checkouts. */
async function left(): Promise<{ signups: number; checkouts: number }> {
  const [row] = await db.sql<{ n: number }>('select count(*)::int as n from platform.signups');
  return { signups: Number(row?.n), checkouts: rig.mock.state.sessions.size };
}

/** `signup.start` in `region` succeeds; the id of its signup. */
async function started(region: string): Promise<string> {
  const res = await start(region);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { signupId: string }).signupId;
}
const regionOf = async (signupId: string) =>
  (await db.sql('select region from platform.signups where id = $1::uuid', [signupId]))[0]?.region;

describe('a platform database as the migrations leave it', () => {
  it('holds na and ca closed; eu alone is open to the client', async () => {
    expect(await db.sql('select id, open from platform.regions order by id')).toEqual([
      { id: 'ca', open: false },
      { id: 'eu', open: true },
      { id: 'na', open: false },
    ]);
    expect(await platformApi('client', db.env).regions_open()).toEqual(['eu']);
  });

  it('signup.regions names eu alone', async () => {
    expect((await app().call('signup.regions')).data).toEqual({
      regions: [{ id: 'eu', default: true }],
    });
  });

  it('signup.start with na or ca is region_closed and leaves no signup and no Checkout', async () => {
    const before = await left();
    for (const region of ['na', 'NA', 'ca']) {
      const res = await start(region);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'region', code: 'region_closed' }] },
      });
    }
    expect(await left()).toEqual(before);
  });

  it('signup_set_region with na on an own signup is REGION_CLOSED, and the signup keeps eu', async () => {
    const signupId = await started('eu');
    await expect(
      platformApi('client', db.env).signup_set_region(signupId, 'na'),
    ).rejects.toMatchObject({ name: 'PlatformApiError', code: 'REGION_CLOSED' });
    expect(await regionOf(signupId)).toBe('eu');
  });
});

// Last: from here on `na` is open.
it('nothing but the closed row refused: opened by the migrator, na is offered and taken', async () => {
  await db.sql(`update platform.regions set open = true where id = 'na'`);
  expect((await app().call('signup.regions')).data).toEqual({
    regions: [
      { id: 'eu', default: true },
      { id: 'na', default: false },
    ],
  });
  const signupId = await started('na');
  expect(await regionOf(signupId)).toBe('na');
});
