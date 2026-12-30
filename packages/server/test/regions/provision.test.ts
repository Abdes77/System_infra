// Provisioning across regions (TS7BS12; docs/design/part-31.md 2.17, 2.18, Q31.41, Q31.46): until
// track TS7E the control plane makes the workspace of a North American signup, however it is paid,
// in `na1` and on the `na` hosting project; an EU signup is made as before. A run that failed after
// the tenant exists is finished by `signup.status`, which gives nothing back to a founder the
// workspace let go. A regional deployment makes no workspace. The databases are `twoRegions()`'s.
import { getPublished } from '@erp/config/server';
import type { Signup } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What the next first configuration version fails with, and how many were asked for. */
const versions = vi.hoisted(() => ({ fails: false, asked: 0 }));
vi.mock('@erp/config/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/config/server')>();
  return {
    ...real,
    commitVersion: async (...args: Parameters<typeof real.commitVersion>) => {
      versions.asked += 1;
      if (versions.fails) {
        versions.fails = false;
        throw new Error('killed');
      }
      return real.commitVersion(...args);
    },
  };
});

const { getTenantDb, platformApi, setDbRole, withCrossRegion } = await import('@erp/db');
const { getUserRoleIds, setUserRoles } = await import('@erp/permissions/server');
const { listEntities } = await import('@erp/records/entities');
const { mockHostedDomains } = await import('../../src/adapters/hosting.ts');
const { isMember } = await import('../../src/auth/index.ts');
const { provision, RESUME_AFTER_MS } = await import('../../src/provision.ts');
const { signInAs, testApp } = await import('../../src/testing.ts');
const { APP_HOST, DOMAIN, ensureCrmTemplate, ensureStandardPlan, startSignup, unique } =
  await import('../signup/support.ts');
const support = await import('./support.ts');
const { deployWithMockHosting, mockHosting, providerHosting, tablesNaming } = support;

const CARDLESS = 'provision_cardless';
let regions: TwoRegions;

const sql = <T extends object = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  regions.sql<T>('platform', text, params);

beforeAll(async () => {
  regions = await twoRegions();
  deployWithMockHosting(regions, 'eu');
  await ensureStandardPlan();
  await ensureCrmTemplate();
  await sql('insert into platform.plans (key, name) values ($1, $1)', [CARDLESS]);
  await sql(
    `insert into platform.trial_offers (id, scope, plan_key, days, card_required, created_by)
     values (gen_random_uuid(), 'plan', $1, 14, false, gen_random_uuid())`,
    [CARDLESS],
  );
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  deployWithMockHosting(regions, 'eu');
  // An address the mock has not verified is logged.
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  versions.fails = false;
  versions.asked = 0;
});

afterEach(() => {
  setDbRole('client');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A signup of a new user in `region`, paid by its Checkout. */
async function paid(region: 'eu' | 'na'): Promise<Signup> {
  const signup = await startSignup();
  if (region !== 'eu') await platformApi().signup_set_region(signup.id, region);
  await platformApi().signup_mark_paid(signup.id);
  return signup;
}

/** A card-less trial whose address was proven, for `na`. */
async function trial(): Promise<Signup> {
  const api = platformApi();
  const { id, email, userId, companyName, subdomain } = await startSignup();
  await sql('update platform.signups set plan_key = $2 where id = $1::uuid', [id, CARDLESS]);
  await api.signup_set_region(id, 'na');
  const offer = await api.trial_offer_resolve(CARDLESS, null, email);
  await api.signup_set_offer(id, String(offer?.id));
  expect(await api.signup_mark_trial(id, unique('address'))).toBe(true);
  return { ...((await api.signup_get(id)) as Signup), userId, companyName, subdomain };
}

/** A signup staff made for `na`, in the staff process (`tenants.create`). */
async function staff(): Promise<Signup> {
  const { email, userId, companyName, planKey } = await startSignup();
  setDbRole('admin');
  const signup = await platformApi().signup_create_staff({
    id: newId(),
    email,
    userId,
    companyName,
    subdomain: unique('st'),
    planKey,
    seats: 1,
  });
  await platformApi().signup_set_region(signup.id, 'na');
  return signup;
}

const tenantsOf = (signup: Signup) =>
  sql<{ id: string; region: string; database_id: string }>(
    'select id::text as id, region, database_id from platform.tenants where subdomain = $1',
    [signup.subdomain],
  );

/** The finished workspace of a signup, read as the admin in whatever database it lies. */
async function workspaceOf(signup: Signup) {
  const [tenant] = await tenantsOf(signup);
  if (!tenant) throw new Error('the signup has no tenant');
  const db = getTenantDb(tenant.id, 'admin');
  return {
    ...tenant,
    version: (await getPublished(db))?.version,
    roles: (await getUserRoleIds(db, signup.userId as string)).length,
    entities: (await listEntities(db)).map((e) => e.name),
    member: await isMember(tenant.id, signup.userId as string),
  };
}
const finished = (signup: Signup, region: 'eu' | 'na') => ({
  id: expect.any(String),
  region,
  database_id: region === 'na' ? 'na1' : 'main',
  version: 1,
  roles: 1,
  entities: [signup.companyName],
  member: true,
});

const hostOf = (signup: Signup) => `${signup.subdomain}.${DOMAIN}`;
const projects = () => ({
  eu: mockHostedDomains('client', 'eu'),
  na: mockHostedDomains('client', 'na'),
});

const WAITING = { status: 'paid', host: null, handoffUrl: null };
type Status = { status: string; host: string | null; handoffUrl: string | null };

/** `signup.status` as the founder, the second time after an interrupted run may be resumed. */
async function polled(signup: Signup): Promise<[Status, Status]> {
  const session = await signInAs(signup.email, APP_HOST);
  const ask = async () => {
    const answer = await testApp()
      .as(session, APP_HOST)
      .call('signup.status', { signupId: signup.id });
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    return answer.data as Status;
  };
  const first = await ask();
  const real = Date.now.bind(Date);
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + RESUME_AFTER_MS + 1000);
  const second = await ask();
  clock.mockRestore();
  return [first, second];
}

/** The founder is handed over to the workspace, which knows them by the signup. */
function expectHandedOver(answer: Status, signup: Signup): void {
  expect(answer).toMatchObject({ status: 'provisioned', host: hostOf(signup) });
  expect(new URL(String(answer.handoffUrl)).searchParams.get('signup')).toBe(signup.id);
}

describe('a signup for na', () => {
  it.each([
    ['a paid signup', () => paid('na')],
    ['a card-less trial', trial],
    ['a signup made by staff', staff],
  ] as const)('%s ends in na1, on the na project', async (_name, make) => {
    const signup = await make();
    const made = await provision(signup.id);
    expect(made.host).toBe(hostOf(signup));
    expect(await workspaceOf(signup)).toEqual({ ...finished(signup, 'na'), id: made.tenantId });
    expect(projects()).toEqual({ eu: [], na: [made.host] });
    expect(tablesNaming(regions.euDatabase, made.tenantId)).toEqual([]);
    expect(tablesNaming(regions.naDatabase, made.tenantId)).toEqual(
      expect.arrayContaining(['tenant.config_state', 'tenant.legal_entities', 'tenant.audit_log']),
    );
    // The platform, which has no region, knows what is published there (T12HS06).
    expect(
      await sql(
        'select published_version as version from platform.tenant_config_state where tenant_id = $1::uuid',
        [made.tenantId],
      ),
    ).toEqual([{ version: 1 }]);
    // Again: the same one, and nothing is written.
    expect((await provision(signup.id)).tenantId).toBe(made.tenantId);
    expect(versions.asked).toBe(1);
  });

  it('with the hosting down is waiting for its founder, and finished once it is up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const signup = await paid('na');
    const calls = providerHosting(() => 500);
    await expect(provision(signup.id)).rejects.toThrow('hosting: the provider answered 500');
    expect(calls).toEqual(['POST /v10/projects/prj_na/domains']);
    const [tenant, ...others] = await tenantsOf(signup);
    expect(others).toEqual([]);
    // Nothing of the workspace exists yet.
    const organizations = () =>
      sql('select 1 from auth.organization where id = $1::uuid', [tenant?.id]);
    expect(await organizations()).toEqual([]);
    expect(await polled(signup)).toEqual([WAITING, WAITING]);
    expect(await organizations()).toEqual([]);

    mockHosting();
    const [first, second] = await polled(signup);
    expect(first).toEqual(WAITING);
    expectHandedOver(second, signup);
    expect(await workspaceOf(signup)).toEqual({ ...finished(signup, 'na'), id: tenant?.id });
    expect(projects()).toEqual({ eu: [], na: [hostOf(signup)] });
  });

  it('without a first configuration is not handed over, then finished once', async () => {
    const signup = await paid('na');
    versions.fails = true;
    await expect(provision(signup.id)).rejects.toThrow('killed');
    const [tenant] = await tenantsOf(signup);
    // The founder is a member already: only the workspace's own database tells it is unfinished.
    expect(await isMember(String(tenant?.id), signup.userId as string)).toBe(true);
    versions.asked = 0;
    const [first, second] = await polled(signup);
    expect(first).toEqual(WAITING);
    expectHandedOver(second, signup);
    expect(versions.asked).toBe(1);
    for (const answer of await polled(signup)) expectHandedOver(answer, signup);
    expect(versions.asked).toBe(1);
    expect(await workspaceOf(signup)).toEqual({ ...finished(signup, 'na'), id: tenant?.id });
  });
});

describe('a finished na workspace that let its founder go', () => {
  const actor = { userId: null, staffId: null, requestId: 'provision-regions-tests' };
  async function letGo(removed: boolean) {
    const signup = await paid('na');
    const { tenantId } = await provision(signup.id);
    const founder = signup.userId as string;
    await setUserRoles(getTenantDb(tenantId, 'admin'), actor, founder, []);
    if (removed) {
      await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        tenantId,
        founder,
      ]);
    }
    return signup;
  }

  it('a removed founder stays out', async () => {
    const signup = await letGo(true);
    expect(await polled(signup)).toEqual([WAITING, WAITING]);
    expect(await workspaceOf(signup)).toMatchObject({ version: 1, roles: 0, member: false });
    expect(versions.asked).toBe(1);
  });

  it('a demoted founder is handed over without the role', async () => {
    const signup = await letGo(false);
    for (const answer of await polled(signup)) expectHandedOver(answer, signup);
    expect(await workspaceOf(signup)).toMatchObject({ version: 1, roles: 0, member: true });
    expect(versions.asked).toBe(1);
  });
});

describe('a signup for eu', () => {
  it('is made in main as before and asks the hosting nothing', async () => {
    const calls = providerHosting(() => 500);
    const signup = await paid('eu');
    const made = await provision(signup.id);
    expect(await workspaceOf(signup)).toEqual({ ...finished(signup, 'eu'), id: made.tenantId });
    expect(calls).toEqual([]);
    expect(tablesNaming(regions.naDatabase, made.tenantId)).toEqual([]);
    const [first] = await polled(signup);
    expect(first).toMatchObject({ status: 'provisioned', host: made.host });
    expect([...new URL(String(first.handoffUrl)).searchParams.keys()]).toEqual(['token']);
  });
});

describe('signup.status in the na deployment', () => {
  it('hands the founder of a finished eu workspace over without asking its database', async () => {
    const signup = await paid('eu');
    await provision(signup.id);
    deployWithMockHosting(regions, 'na');
    for (const answer of await polled(signup)) expectHandedOver(answer, signup);
  });

  it('resumes nothing of an eu workspace, finished or not', async () => {
    const signup = await paid('eu');
    versions.fails = true;
    await expect(provision(signup.id)).rejects.toThrow('killed');
    const [tenant] = await tenantsOf(signup);
    await sql('delete from auth.member where organization_id = $1::uuid', [tenant?.id]);
    versions.asked = 0;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    deployWithMockHosting(regions, 'na');
    expect(await polled(signup)).toEqual([WAITING, WAITING]);
    // Nor was a run tried and refused.
    expect(error).not.toHaveBeenCalled();
    expect(versions.asked).toBe(0);
  });
});

describe('a signup whose address names another workspace meanwhile', () => {
  it('is not judged by the region of that one: its own database is refused', async () => {
    const [signup, other] = [await paid('na'), await paid('na')];
    const { tenantId } = await provision(signup.id);
    const { tenantId: otherId } = await provision(other.id);
    const holder = (id: string) =>
      sql('update platform.tenant_domains set tenant_id = $2::uuid where hostname = $1', [
        hostOf(signup),
        id,
      ]);
    await holder(otherId);
    versions.asked = 0;
    try {
      await expect(provision(signup.id)).rejects.toMatchObject({ code: 'WRONG_REGION' });
      expect(versions.asked).toBe(0);
    } finally {
      await holder(tenantId);
    }
    expect((await provision(signup.id)).tenantId).toBe(tenantId);
  });
});

describe('a regional deployment', () => {
  it('makes no workspace: refused before anything is written', async () => {
    const signups = [await startSignup(), await paid('na'), await paid('eu')];
    const rows = () =>
      sql(
        'select to_jsonb(s) as row from platform.signups s where id = any($1::uuid[]) order by id',
        [`{${signups.map((s) => s.id).join(',')}}`],
      );
    const before = await rows();
    deployWithMockHosting(regions, 'na');
    for (const signup of signups) {
      await expect(provision(signup.id)).rejects.toMatchObject({
        name: 'ProvisionError',
        reason: 'not_control_plane',
      });
      expect(await tenantsOf(signup)).toEqual([]);
    }
    expect(await rows()).toEqual(before);
    expect(projects()).toEqual({ eu: [], na: [] });
    const entered = vi.fn(async () => {});
    await expect(withCrossRegion('provision', entered)).rejects.toThrow('only the control plane');
    expect(entered).not.toHaveBeenCalled();
  });
});
