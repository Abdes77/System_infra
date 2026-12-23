// K1, track TS7B: the regions. This file is the track's isolation file; each case's title starts
// `regions:`. The shared test database has only `eu` open. Signups and tenants of this file only.
import { type PlatformApi, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';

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
