// Staff create a workspace in a region (docs/design/part-31.md 2.16, Q31.45): `tenants.create`
// stores the region on the signup before it is provisioned; a region that is not offered is
// refused and leaves no signup and no user. The file has a database of its own (`regionScratch`),
// so `na` can be open. `na` has an accepting database, whose address nothing answers at: the runner of the
// staff task takes it as a database that is away. A
// workspace finished there is packages/server/test/regions/provision.test.ts's (TS7BS12).
import { join } from 'node:path';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
const CLOSED = { issues: [{ path: 'region', code: 'region_closed' }] };

/** An address nobody listens at. */
const AWAY = 'postgres://erp_admin:nobody@127.0.0.1:1/na1';
let db: RegionScratch;
let owner: StaffTestSession;

beforeAll(async () => {
  db = await regionScratch();
  for (const [name, value] of Object.entries(db.stub)) vi.stubEnv(name, value);
  vi.stubEnv('ADMIN_TENANT_DATABASE_URL_NA1', AWAY);
  await db.sql(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
  );
  const actor = { userId: null, staffId: null, requestId: 'tenants-region-tests' };
  await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  owner = await signInStaff('owner');
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  for (const name of [
    'APP_REGION',
    'HOSTING_API_TOKEN',
    'HOSTING_PROJECT_ID',
    'HOSTING_PROJECT_ID_NA',
  ]) {
    vi.stubEnv(name, undefined);
  }
  await open('eu');
  await databaseOfNa({ state: 'active', acceptsNew: true });
});

/** Exactly these regions are open. */
const open = (...ids: string[]) =>
  db.sql('update platform.regions set open = (id = any($1::text[]))', [`{${ids.join(',')}}`]);

/** The one database of `na` is there with this state and acceptance, or not at all (null). */
async function databaseOfNa(as: { state: string; acceptsNew: boolean } | null): Promise<void> {
  if (!as) {
    // A row with tenants cannot be deleted, so those of earlier cases are moved away first.
    await db.sql(`update platform.tenants set database_id = 'main' where database_id = 'na1'`);
    await db.sql(`delete from platform.databases where id = 'na1'`);
    return;
  }
  await db.sql(
    `insert into platform.databases (id, region, state, accepts_new) values ('na1', 'na', $1, $2)
     on conflict (id) do update set state = excluded.state, accepts_new = excluded.accepts_new`,
    [as.state, as.acceptsNew],
  );
}

/** `tenants.create` for an owner no user exists for yet; the answer and what it left behind. */
async function create(extra: Record<string, unknown> = {}) {
  const subdomain = unique('t');
  const email = `${unique('owner')}@example.test`;
  const res = await app.call(
    'tenants.create',
    { name: `Company ${subdomain}`, subdomain, ownerEmail: email, planKey: 'standard', ...extra },
    owner.cookie,
  );
  return {
    res,
    signups: await db.sql('select region, status from platform.signups where email = $1', [email]),
    users: await db.sql('select 1 from auth."user" where email = $1', [email]),
    tenants: await db.sql('select region, database_id from platform.tenants where subdomain = $1', [
      subdomain,
    ]),
  };
}

async function refused(extra: Record<string, unknown>) {
  const { res, signups, users, tenants } = await create(extra);
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  expect(res.data).toMatchObject({ code: 'VALIDATION', data: CLOSED });
  expect({ signups, users, tenants }).toEqual({ signups: [], users: [], tenants: [] });
}

describe('tenants.create with a region', () => {
  it('stores an open region on the signup it provisions, whatever its case', async () => {
    await open('eu', 'na');
    for (const region of ['eu', ' EU ']) {
      const made = await create({ region });
      expect(made.res.status, JSON.stringify(made.res.data)).toBe(200);
      expect(made.signups).toEqual([{ region: 'eu', status: 'provisioned' }]);
      expect(made.tenants).toHaveLength(1);
    }
  });

  it('takes na while a database there accepts tenants: stored on the signup, the tenant placed there', async () => {
    // Nothing can connect to `na1`, so the call ends after the placement; the whole workspace, and
    // the answer, are TS7BS12's. Here: the region is not refused, and reaches the tenant.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await open('eu', 'na');
      for (const region of ['na', ' NA ']) {
        const made = await create({ region });
        expect(made.res.status, JSON.stringify(made.res.data)).not.toBe(422);
        expect(made.signups).toEqual([{ region: 'na', status: 'provisioned' }]);
        expect(made.tenants).toEqual([{ region: 'na', database_id: 'na1' }]);
      }
    } finally {
      error.mockRestore();
    }
  });

  it('without a region: eu, and nothing is asked about regions', async () => {
    // With no region open a call that asked would be refused.
    await open();
    const made = await create();
    expect(made.res.status, JSON.stringify(made.res.data)).toBe(200);
    expect(made.signups).toEqual([{ region: 'eu', status: 'provisioned' }]);
  });

  it('refuses a closed, an unknown and an empty region, and ca; no signup and no user is left', async () => {
    await refused({ region: 'na' });
    await open('eu', 'na', 'ca');
    for (const region of ['ca', 'zz', '']) await refused({ region });
  });

  it('refuses an open region whose hosting project this process cannot use', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await open('eu', 'na');
      vi.stubEnv('HOSTING_API_TOKEN', 'region-test-token');
      await refused({ region: 'na' });
      const lines = warn.mock.calls.map(String).filter((l) => l.startsWith('regions.'));
      expect(lines).toEqual(['regions.hosting_missing {"region":"na"}']);
    } finally {
      warn.mockRestore();
    }
  });

  it('refuses an open region whose database is missing, closed or draining, logged once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await open('eu', 'na');
      for (const as of [
        null,
        { state: 'active', acceptsNew: false },
        { state: 'draining', acceptsNew: true },
      ]) {
        await databaseOfNa(as);
        await refused({ region: 'na' });
      }
      const lines = warn.mock.calls.map(String).filter((l) => l.startsWith('regions.'));
      expect(lines).toEqual(['regions.no_database {"region":"na"}']);
    } finally {
      warn.mockRestore();
    }
  });

  it('a region that closes in between: the same refusal, no signup keeps the name, no tenant', async () => {
    await open('eu', 'na');
    await db.sql(
      `create function platform.region_test() returns trigger language plpgsql as $$
       begin update platform.regions set open = false where id = 'na'; return new; end $$`,
    );
    await db.sql(
      `create trigger region_test after insert on platform.signups
       for each row execute function platform.region_test()`,
    );
    try {
      const { res, signups, tenants } = await create({ region: 'na' });
      expect(res.status).toBe(422);
      expect(res.data).toMatchObject({ code: 'VALIDATION', data: CLOSED });
      expect({ signups, tenants }).toEqual({ signups: [], tenants: [] });
    } finally {
      await db.sql('drop function platform.region_test() cascade');
    }
  });

  it('the last database closes in between: an error, no signup keeps the name, no tenant', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open('eu', 'na');
    // Closed once the region is stored on the signup, before its tenant is made.
    await db.sql(
      `create function platform.region_test() returns trigger language plpgsql as $$
       begin update platform.databases set accepts_new = false where region = 'na'; return new; end $$`,
    );
    await db.sql(
      `create trigger region_test after update of region on platform.signups
       for each row execute function platform.region_test()`,
    );
    const subdomain = unique('t');
    try {
      const { res, signups } = await create({ region: 'na', subdomain });
      expect(res.status).toBe(500);
      expect(signups).toEqual([]);
      expect(
        await db.sql('select 1 from platform.tenants where subdomain = $1', [subdomain]),
      ).toEqual([]);
    } finally {
      await db.sql('drop function platform.region_test() cascade');
      error.mockRestore();
    }
    // The name is free again.
    const again = await create({ subdomain });
    expect(again.res.status, JSON.stringify(again.res.data)).toBe(200);
  });

  it('any other failure to store the region: an error, no signup keeps the name, no tenant', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await open('eu', 'na');
    await db.sql(
      `create function platform.region_test() returns trigger language plpgsql as $$
       begin raise exception 'region test failure'; end $$`,
    );
    await db.sql(
      `create trigger region_test before update of region on platform.signups
       for each row execute function platform.region_test()`,
    );
    try {
      const { res, signups, tenants } = await create({ region: 'na' });
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.data)).not.toContain('region test failure');
      expect({ signups, tenants }).toEqual({ signups: [], tenants: [] });
    } finally {
      await db.sql('drop function platform.region_test() cascade');
      error.mockRestore();
    }
  });
});
