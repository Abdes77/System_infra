// Staff cannot create a workspace in North America on a freshly migrated platform database
// (docs/design/part-31.md 2.16, Q31.45; TS7BS16c): with an accepting database and a hosting project
// this process can use, the closed row of `platform.regions` alone refuses it. The database is this
// file's own (`regionScratch`) as the migrations leave it: **no statement before the last case
// changes `platform.regions`**; the last case opens `na`, and the same process takes it. The
// visitor's half is packages/server/test/regions/closed.test.ts.
import { join } from 'node:path';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import {
  type RegionScratch,
  regionScratch,
  SCRATCH_TIMEOUT_MS,
} from '../../../db/test/regions/scratch.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const app = staffApp();
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

let db: RegionScratch;
let owner: StaffTestSession;

beforeAll(async () => {
  db = await regionScratch();
  for (const [name, value] of Object.entries(db.stub)) vi.stubEnv(name, value);
  // An address nobody listens at: the runner of the staff task takes `na1` as a database that is away.
  vi.stubEnv('ADMIN_TENANT_DATABASE_URL_NA1', 'postgres://erp_admin:nobody@127.0.0.1:1/na1');
  // Without a token the mock hosting answers for every region.
  for (const name of [
    'APP_REGION',
    'HOSTING_API_TOKEN',
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_NA',
  ]) {
    vi.stubEnv(name, undefined);
  }
  await db.sql(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
  );
  // A row nothing connects to: `platform.tenants_place` would put a new tenant of `na` there.
  await db.sql(
    `insert into platform.databases (id, region, kind, state, accepts_new)
     values ('na1', 'na', 'shared', 'active', true)`,
  );
  const actor = { userId: null, staffId: null, requestId: 'tenants-region-closed-tests' };
  await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  owner = await signInStaff('owner');
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

/** `tenants.create` in `region` for an owner no user exists for yet; the answer and what it left. */
async function create(region: string) {
  const subdomain = unique('t');
  const email = `${unique('owner')}@example.test`;
  const res = await app.call(
    'tenants.create',
    { name: `Company ${subdomain}`, subdomain, ownerEmail: email, planKey: 'standard', region },
    owner.cookie,
  );
  return {
    res,
    left: {
      signups: await db.sql('select region from platform.signups where email = $1', [email]),
      users: await db.sql('select 1 from auth."user" where email = $1', [email]),
      tenants: await db.sql(
        'select region, database_id from platform.tenants where subdomain = $1',
        [subdomain],
      ),
    },
  };
}

it('na and ca are closed as the migrations leave them', async () => {
  expect(await db.sql('select id, open from platform.regions order by id')).toEqual([
    { id: 'ca', open: false },
    { id: 'eu', open: true },
    { id: 'na', open: false },
  ]);
});

it('tenants.create with na or ca is region_closed and leaves no signup, no user and no tenant', async () => {
  for (const region of ['na', 'NA', 'ca']) {
    const { res, left } = await create(region);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'region', code: 'region_closed' }] },
    });
    expect(left).toEqual({ signups: [], users: [], tenants: [] });
  }
});

// Last: from here on `na` is open.
it('nothing but the closed row refused: opened by the migrator, na is taken and placed', async () => {
  // Nothing can connect to `na1`, so the call ends after the placement, as in region.test.ts.
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await db.sql(`update platform.regions set open = true where id = 'na'`);
    const { res, left } = await create('na');
    expect(res.status, JSON.stringify(res.data)).not.toBe(422);
    expect(left.signups).toEqual([{ region: 'na' }]);
    expect(left.tenants).toEqual([{ region: 'na', database_id: 'na1' }]);
  } finally {
    error.mockRestore();
  }
});
