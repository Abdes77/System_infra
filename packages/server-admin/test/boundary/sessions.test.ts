// The two sign-in instances do not accept each other's sessions (R21): a client-app session
// cookie is refused by the admin API, also when its token is replayed under the admin cookie name
// (signed or not), and a staff session cookie is refused by the client API.
import { createHmac } from 'node:crypto';
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { seedTenant, signInAs, testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const procedures = contractToJson(adminContract).procedures.map((p) => p.path);
const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;

/** The value of a cookie in a `cookie` header whose name ends with `suffix`. */
function cookieValue(header: string, suffix: string): { name: string; value: string } {
  for (const part of header.split(';')) {
    const [name = '', ...rest] = part.trim().split('=');
    if (name.endsWith(suffix)) return { name, value: rest.join('=') };
  }
  throw new Error(`no cookie ending with ${suffix} in "${header}"`);
}

/** The token of a signed session cookie value (`<token>.<signature>`, URI-encoded). */
const tokenOf = (value: string): string => {
  const raw = decodeURIComponent(value);
  return raw.slice(0, raw.lastIndexOf('.'));
};

/** A cookie value signed the way the library signs it, with `secret`. */
const signed = (token: string, secret: string): string =>
  encodeURIComponent(`${token}.${createHmac('sha256', secret).update(token).digest('base64')}`);

const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET as string;

describe('the admin boundary between the two sign-in instances', () => {
  let client = { cookie: '', host: '' };
  let staff: StaffTestSession;
  let adminName = '';
  let clientName = '';
  beforeAll(async () => {
    const owner = `${unique('owner')}@example.test`;
    const tenant = await seedTenant({ subdomain: unique('bnd'), plan: 'standard', users: [owner] });
    const session = await signInAs(owner, tenant.host);
    client = { cookie: session.cookie, host: tenant.host };
    staff = await signInStaff('owner');
    adminName = cookieValue(staff.cookie, 'erp_admin.session_token').name;
    clientName = cookieValue(client.cookie, 'erp.session_token').name;
  });

  async function refusedEverywhere(cookie: string): Promise<string[]> {
    const app = staffApp();
    const open: string[] = [];
    for (const path of procedures) {
      const res = await app.call(path, {}, cookie);
      if (res.status !== 401) open.push(`${path} answered ${res.status}`);
    }
    return open;
  }

  it('the cookies have different names', () => {
    expect(adminName).toMatch(/erp_admin\.session_token$/);
    expect(clientName).toMatch(/(^|-)erp\.session_token$/);
    expect(adminName).not.toBe(clientName);
  });

  it('a client-app session works in the client API and nowhere in the admin API', async () => {
    expect((await testApp().as(client, client.host).call('me.get')).status).toBe(200);
    expect(await refusedEverywhere(client.cookie)).toEqual([]);
  });

  it('a client-app token replayed under the admin cookie name is refused', async () => {
    const { value } = cookieValue(client.cookie, 'erp.session_token');
    const token = tokenOf(value);
    // As it was signed for the client app, bare, and signed with the admin secret.
    for (const replay of [value, encodeURIComponent(token), signed(token, ADMIN_SECRET)]) {
      expect(await refusedEverywhere(`${adminName}=${replay}`)).toEqual([]);
    }
  });

  it('re-signing works for a staff token, so the refusal above is the session, not the format', async () => {
    const { value } = cookieValue(staff.cookie, 'erp_admin.session_token');
    const own = `${adminName}=${signed(tokenOf(value), ADMIN_SECRET)}`;
    expect((await staffApp().call('staff.me', undefined, own)).status).toBe(200);
  });

  it('a staff session cookie is refused by the client API, under either name', async () => {
    expect((await staffApp().call('staff.me', undefined, staff.cookie)).status).toBe(200);
    const { value } = cookieValue(staff.cookie, 'erp_admin.session_token');
    const tries = [
      staff.cookie,
      `${clientName}=${value}`,
      `${clientName}=${encodeURIComponent(tokenOf(value))}`,
    ];
    for (const cookie of tries) {
      expect((await testApp().as({ cookie }, client.host).call('me.get')).status, cookie).toBe(401);
    }
  });
});
