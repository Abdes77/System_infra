// K1, track TS7B: the regions. This file is the track's isolation file; each case's title starts
// `regions:`. The shared test database has only `eu` open. Signups and tenants of this file only.
// The cases of the pool guard (TS7BS12) and of the scheduled call (TS7BS13) have two regions of their
// own (`twoRegions`); the clients of the database driver and the queues are recorded.
import {
  getTenantDb,
  type PlatformApi,
  PlatformApiError,
  platformApi,
  WrongRegionError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';
import { mockHostedDomains } from '../../src/adapters/hosting.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { provision } from '../../src/provision.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { NOTHING, runCron, touched } from '../regions/cron-run.ts';
import {
  clientSessions,
  deployWithMockHosting,
  providerHosting,
  tablesNaming,
} from '../regions/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { ensureCrmTemplate, ensureStandardPlan, startSignup } from '../signup/support.ts';

vi.mock('postgres', async (importOriginal) =>
  (await import('../../../db/test/regions/recording.ts')).recordPostgres(
    await importOriginal<{ default: unknown }>(),
  ),
);
vi.mock('@erp/db/queue', async (importOriginal) =>
  (await import('../../../db/test/regions/recording.ts')).recordQueues(
    await importOriginal<typeof import('@erp/db/queue')>(),
  ),
);

const api: PlatformApi = platformApi('client');
const DENIED = '42501';
/** A started signup and a provisioned one, as the signup flow makes them. */
let started: string;
let provisioned: string;

const migrator = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** Every column of the two signups of this file. */
const signupRows = () =>
  migrator(
    'select to_jsonb(s) as row from platform.signups s where s.id = any($1::uuid[]) order by s.id',
    [`{${started},${provisioned}}`],
  );
const regionRows = () =>
  migrator('select to_jsonb(r) as row from platform.regions r order by r.id');

/** The error a call is refused with: the platform code, else the SQLSTATE; or 'resolved'. */
const refusal = (call: Promise<unknown>): Promise<string> =>
  call.then(
    () => 'resolved',
    (e: { code?: string }) =>
      e instanceof PlatformApiError ? `PlatformApiError ${e.code}` : String(e.code ?? e),
  );

beforeAll(async () => {
  // Its plan exists once a test tenant does.
  const { tenantId } = await createTestTenant();
  const [plan] = await migrator('select plan_key from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  const make = async (): Promise<{ id: string; subdomain: string }> => {
    const id = newId();
    const subdomain = `rg${id.replaceAll('-', '').slice(-14)}`;
    await api.signup_create({
      id,
      email: `${subdomain}@example.test`,
      userId: newId(),
      companyName: 'Regions',
      subdomain,
      planKey: String(plan?.plan_key),
      seats: 1,
    });
    return { id, subdomain };
  };
  started = (await make()).id;
  const second = await make();
  provisioned = second.id;
  await api.signup_mark_paid(provisioned);
  await api.provision_tenant(provisioned, newId(), newId(), `${second.subdomain}.erp.test`);
});

describe('the regions, as erp_client', () => {
  it('regions: signup_set_region refuses a closed region, ca, an unknown region, a provisioned signup and an unknown signup, and changes nothing', async () => {
    const before = [await signupRows(), await regionRows()];
    expect(before[0]).toHaveLength(2);
    const set = (id: string, region: string | null) =>
      refusal(api.signup_set_region(id, region as string));
    for (const region of ['na', 'ca', 'zz', 'EU', '', null]) {
      expect(await set(started, region), String(region)).toBe('PlatformApiError REGION_CLOSED');
    }
    expect(await set(provisioned, 'eu')).toBe('PlatformApiError SIGNUP_PROVISIONED');
    expect(await set(provisioned, 'na')).toBe('PlatformApiError SIGNUP_PROVISIONED');
    expect(await set(newId(), 'eu')).toBe('PlatformApiError SIGNUP_NOT_FOUND');
    expect([await signupRows(), await regionRows()]).toEqual(before);
  });

  it('regions: regions_open tells a client the ids of the open regions and nothing else; the table and serving_region are closed to it', async () => {
    const client = (text: string) => withConn('client', 'platform', (c) => c.query(text));
    expect(await client('select * from platform_api.regions_open()')).toEqual([{ id: 'eu' }]);
    const before = await regionRows();
    for (const text of [
      'select id from platform.regions',
      `insert into platform.regions (id, serving_region, open) values ('zz', 'eu', true)`,
      'update platform.regions set open = true',
      'delete from platform.regions',
      `select platform.serving_region('ca')`,
    ]) {
      expect(await refusal(client(text)), text).toBe(DENIED);
    }
    // The admin role reads the table; it opens no region either.
    expect(
      await refusal(
        withConn('admin', 'platform', (c) => c.query('update platform.regions set open = true')),
      ),
    ).toBe(DENIED);
    expect(await regionRows()).toEqual(before);
  });
});

describe('the regions, as a signed-in user of the signup page', () => {
  it('regions: signup.regions names only open regions, and signup.start with a closed one is VALIDATION and leaves no signup', async () => {
    const email = `${unique('rg-user')}@example.test`;
    await findOrCreateUser(email);
    const client = testApp().as(await signInAs(email, APP_HOST), APP_HOST);
    const offered = await client.call('signup.regions');
    expect(offered.status).toBe(200);
    expect(offered.data).toEqual({ regions: [{ id: 'eu', default: true }] });
    for (const region of ['na', 'ca', 'zz', '']) {
      const res = await client.call('signup.start', {
        workspaceName: 'Regions',
        subdomain: unique('rg'),
        region,
      });
      expect(res.status, region).toBe(422);
      expect(res.data, region).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'region', code: 'region_closed' }] },
      });
    }
    expect(await migrator('select id from platform.signups where email = $1', [email])).toEqual([]);
  });
});

describe('the databases of another region, as erp_client in an eu process', () => {
  let regions: TwoRegions;

  beforeAll(async () => {
    regions = await twoRegions();
    deployWithMockHosting(regions, 'eu');
    await ensureStandardPlan();
    await ensureCrmTemplate();
  }, SCRATCH_TIMEOUT_MS);

  afterAll(async () => {
    vi.unstubAllEnvs();
    await regions?.drop();
  }, SCRATCH_TIMEOUT_MS);

  beforeEach(() => {
    deployWithMockHosting(regions, 'eu');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function paidForNa() {
    const signup = await startSignup();
    await platformApi().signup_set_region(signup.id, 'na');
    await platformApi().signup_mark_paid(signup.id);
    return signup;
  }
  const read = (tenantId: string) =>
    getTenantDb(tenantId).read(async (tx) => tx.query('select tenant_id from tenant.audit_log'));

  it('regions: getTenantDb of a na tenant throws without a connection to its database, also beside a running provisioning', async () => {
    const other = await regions.createTenant('na');
    await expect(read(other.tenantId)).rejects.toBeInstanceOf(WrongRegionError);
    expect(clientSessions(regions.naDatabase)).toEqual([]);

    // Provisioning is held while it asks the hosting: it has its connection to `na1` by then.
    let release = (status: number): void => void status;
    const held = new Promise<number>((resolve) => {
      release = resolve;
    });
    let asked = (): void => {};
    const waiting = new Promise<void>((resolve) => {
      asked = resolve;
    });
    providerHosting(() => {
      asked();
      return held;
    });
    const signup = await paidForNa();
    const running = provision(signup.id);
    await waiting;
    const [made] = await regions.sql<{ id: string }>(
      'platform',
      'select id::text as id from platform.tenants where subdomain = $1',
      [signup.subdomain],
    );
    const sessions = clientSessions(regions.naDatabase);
    expect(sessions).not.toEqual([]);
    for (const tenantId of [other.tenantId, String(made?.id)]) {
      await expect(read(tenantId)).rejects.toBeInstanceOf(WrongRegionError);
    }
    // No connection more, and no statement on the one that is there.
    expect(clientSessions(regions.naDatabase)).toEqual(sessions);
    release(200);
    expect((await running).tenantId).toBe(made?.id);
    await expect(read(String(made?.id))).rejects.toBeInstanceOf(WrongRegionError);
  });

  it('regions: a na signup is provisioned in a na database and on the na project, and no table of main names its tenant', async () => {
    const { tenantId, host } = await provision((await paidForNa()).id);
    const placed = await regions.sql(
      'platform',
      `select t.region, d.region as database_region from platform.tenants t
         join platform.databases d on d.id = t.database_id where t.id = $1::uuid`,
      [tenantId],
    );
    expect(placed).toEqual([{ region: 'na', database_region: 'na' }]);
    expect(mockHostedDomains('client', 'na')).toEqual([host]);
    expect(mockHostedDomains('client', 'eu')).toEqual([]);
    expect(tablesNaming(regions.euDatabase, tenantId)).toEqual([]);
    // The probe sees what is there.
    expect(tablesNaming(regions.naDatabase, tenantId)).toContain('tenant.config_state');
  });

  it('regions: a sweep names no tenant of the other region, and one whole cron run of either touches neither its database nor its cursors and notices', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const ids = { eu: [] as string[], na: [] as string[] };
    for (const region of ['eu', 'na'] as const) {
      for (let i = 0; i < 2; i += 1) {
        const { tenantId } = await regions.createTenant(region);
        // Past due: the next billing sweep that serves it hands on a notice.
        await regions.sql(
          'platform',
          'insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, now())',
          [tenantId],
        );
      }
      const rows = await regions.sql<{ id: string }>(
        'platform',
        `select id::text as id from platform.tenants
          where region = $1 and status = 'active' order by id`,
        [region],
      );
      ids[region] = rows.map((row) => row.id);
    }
    for (const region of ['eu', 'na'] as const) {
      expect(await platformApi().sweep_region_tenants(region, null, 500)).toEqual(ids[region]);
    }

    const cursors = async (region: 'eu' | 'na') =>
      regions.sql(
        'platform',
        `select name, cursor from platform.job_cursors
          where name !~ ':' and (name like '%.na') = $1 order by name`,
        [region === 'na'],
      );
    const noticed = async (region: 'eu' | 'na') =>
      regions.sql(
        'platform',
        `select tenant_id::text as tenant, attempts, claimed_at from platform.billing_notices
          where tenant_id = any($1::uuid[]) order by 1`,
        [ids[region]],
      );
    for (const [here, there] of [
      ['eu', 'na'],
      ['na', 'eu'],
    ] as const) {
      deployWithMockHosting(regions, here);
      const before = [await cursors(there), await noticed(there)];
      const run = await runCron();
      expect(run).toMatchObject({ done: true, visits: ids[here], drain: { ran: true } });
      expect(touched(regions, there), here).toEqual(NOTHING);
      expect([await cursors(there), await noticed(there)]).toEqual(before);
      expect(await cursors(here)).not.toEqual([]);
      expect(await noticed(here)).toHaveLength(2);
    }
  });
});
