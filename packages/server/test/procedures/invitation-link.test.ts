// The link of an invitation email opens the invited workspace (found by the Fable review of
// T01AS09). `members.invite` creates the invitation from server code, where the sign-in library
// has no request, so the link went to `app.<APP_DOMAIN>`: the one kind of address where an
// invitation is never accepted (the hook answers 403 there, and the client app has no such page
// on the shared address). The browser suite did not see it: it takes only the path of the link
// and opens it on the workspace's host. Since track T02A merged, the email is the job
// `auth.invitation.email` (packages/server/src/jobs/invitation-email.ts): the link names the
// hostname stored with the invited workspace, only while it resolves to that workspace, so
// whatever host the inviter's call named, the link is an address of the invited workspace. The
// cases run the job for the tenant before they read the mail.
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { inviteMember } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

let ws: Workspace;
const tenants: string[] = [];
const app = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  tenants.push(ws.tenantId);
}, 120_000);
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  resetJobs();
}, 30_000);

/** The link of the newest invitation email to `email`, after the jobs of `tenantId` ran. */
async function linkTo(email: string, tenantId: string = ws.tenantId): Promise<URL> {
  await runJobsUntilIdle({ tenantIds: [tenantId] });
  const mail = (await readFakeInbox(email)).at(-1);
  const link = mail?.text.match(/https?:\/\/\S+\/accept-invitation\?id=[0-9a-f-]+/)?.[0];
  expect(link, `an invitation email to ${email}`).toBeDefined();
  return new URL(link as string);
}

const accept = (a: ReturnType<typeof app>, host: string, invitationId: string, cookie: string) =>
  a.fetch(
    new Request(`https://${host}/api/auth/organization/accept-invitation`, {
      method: 'POST',
      headers: { origin: `https://${host}`, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ invitationId }),
    }),
  );

describe('the link of an invitation email', () => {
  it('opens the workspace the inviter was on, where the invitation is accepted', async () => {
    const a = app();
    const guest = `${unique('linkguest')}@example.test`;
    const made = await answer<{ id: string }>(
      a.as(ws.members.admin.session, ws.host).call('members.invite', { email: guest, roleIds: [] }),
    );
    expect(made.status).toBe(200);

    const link = await linkTo(guest);
    expect(link.origin).toBe(`https://${ws.host}`);
    expect(link.pathname).toBe('/accept-invitation');
    expect(link.searchParams.get('id')).toBe(made.data.id);

    // Following it works: signed in on the link's host, the guest joins.
    const session = await signInAs(guest, link.host);
    expect((await accept(a, link.host, made.data.id, session.cookie)).status).toBe(200);
  }, 60_000);

  it('with the workspaces on their own domain, it is under TENANT_DOMAIN, not app.<APP_DOMAIN>', async () => {
    vi.stubEnv('TENANT_DOMAIN', `${unique('linkws')}.example`);
    const owner = `${unique('linkowner')}@example.test`;
    const tenant = await seedTenant({ subdomain: unique('lk'), plan: 'standard', users: [owner] });
    tenants.push(tenant.tenantId);
    expect(tenant.host).toBe(`${tenant.subdomain}.${process.env.TENANT_DOMAIN}`);
    const inviter = await signInAs(owner, tenant.host);
    const guest = `${unique('linkguest')}@example.test`;
    // The headers of a request on the workspace's address, as the RPC path passes them on.
    const headers = new Headers({ cookie: inviter.cookie, host: tenant.host });
    const made = await inviteMember(headers, tenant.tenantId, guest, []);

    const link = await linkTo(guest, tenant.tenantId);
    expect(link.origin).toBe(`https://${tenant.host}`);
    expect(link.host).not.toBe(APP_HOST);
    expect(link.searchParams.get('id')).toBe(made.id);
  }, 60_000);

  it('is the hostname as it resolves: no port, capitals or trailing dot of the call', async () => {
    const cookie = ws.members.admin.session.cookie;
    for (const host of [`${ws.host}:8443`, ws.host.toUpperCase(), `${ws.host}.`]) {
      const guest = `${unique('linkguest')}@example.test`;
      await inviteMember(new Headers({ cookie, host }), ws.tenantId, guest, []);
      const link = await linkTo(guest);
      expect(link.origin, `the call named host "${host}"`).toBe(`https://${ws.host}`);
    }
  }, 60_000);

  it('never carries a host that is not an address of the invited workspace', async () => {
    const other = await seedTenant({
      subdomain: unique('lo'),
      plan: 'standard',
      users: [`${unique('linkother')}@example.test`],
    });
    tenants.push(other.tenantId);
    const cookie = ws.members.admin.session.cookie;
    for (const host of [other.host, 'evil.example', `${ws.host}.evil.example`, '']) {
      const guest = `${unique('linkguest')}@example.test`;
      await inviteMember(
        new Headers({ cookie, ...(host ? { host } : {}) }),
        ws.tenantId,
        guest,
        [],
      );
      const link = await linkTo(guest);
      expect(link.origin, `the call named host "${host}"`).toBe(`https://${ws.host}`);
    }
  }, 60_000);
});
