// The host a session was created on (docs/design/part-01.md 2.7 and 4.4, item 1.10; tenancy.md
// §6): `auth.session.host` holds the normalised hostname `resolveTenant` compares (lower case, no
// port, no trailing dot), set by the sign-in library's `session.create.before` hook from the
// request, by the hand-off redemption from the redeeming host, and null for a server call without
// a request. The client cannot set it: not through the sign-in body, not through
// `auth_session_update`.
import { createTestTenant, withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { AUTH_BASE_PATH, authRouter, createAuth } from '../../src/auth/index.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { codeBox, cookieOf, sql, unique } from './support.ts';

const appHost = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;

/** The host and tenant of the sessions of a user, oldest first. */
const sessionsOf = async (userId: string) =>
  (
    await sql(
      `select host, coalesce(tenant_id::text, '') as tenant from auth.session
        where user_id = $1::uuid order by created_at, id`,
      [userId],
    )
  ).map((r) => ({ host: r.host as string | null, tenant: String(r.tenant) }));

/** A POST to a sign-in route at `url` (any letter case and port), as a browser there sends it. */
function postAt(url: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { origin: new URL(url).origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const box = codeBox();
const auth = createAuth({ sendCode: box.sendCode });
const router = authRouter(auth);

/** Signs `email` in by code through the router on `base` (`https://HOST:port`). */
async function signInAt(base: string, email: string, extra: Record<string, unknown> = {}) {
  const send = await router.fetch(
    postAt(`${base}${AUTH_BASE_PATH}/email-otp/send-verification-otp`, {
      email,
      type: 'sign-in',
    }),
  );
  expect(send.status).toBe(200);
  const otp = box.codes.get(email) ?? '';
  const res = await router.fetch(
    postAt(`${base}${AUTH_BASE_PATH}/sign-in/email-otp`, { email, otp, ...extra }),
  );
  expect(res.status).toBe(200);
  const { user } = (await res.json()) as { user: { id: string } };
  return { userId: user.id, cookie: cookieOf(res) };
}

let tenant: Awaited<ReturnType<typeof createTestTenant>>;
beforeAll(async () => {
  tenant = await createTestTenant();
});

describe('a session records the normalised host it was created on', () => {
  it('a sign-in on the tenant host stores that host', async () => {
    const email = `${unique('host')}@example.test`;
    const { userId } = await signInAs(email, tenant.host);
    expect(await sessionsOf(userId)).toEqual([{ host: tenant.host, tenant: tenant.tenantId }]);
  });

  it('a request with a port and upper case stores the host lower case, without the port', async () => {
    const email = `${unique('port')}@example.test`;
    const { userId } = await signInAt(`https://${tenant.host.toUpperCase()}:8443`, email);
    expect(await sessionsOf(userId)).toEqual([{ host: tenant.host, tenant: tenant.tenantId }]);
  });

  it('a trailing dot is dropped', async () => {
    const email = `${unique('dot')}@example.test`;
    const { userId } = await signInAt(`https://${tenant.host}.:8443`, email);
    expect(await sessionsOf(userId)).toEqual([{ host: tenant.host, tenant: tenant.tenantId }]);
  });

  it('a sign-in on app.<domain> stores that host and no tenant', async () => {
    const email = `${unique('app')}@example.test`;
    const { userId } = await signInAs(email, appHost);
    expect(await sessionsOf(userId)).toEqual([{ host: appHost, tenant: '' }]);
  });

  it('a server call with a host header stores it normalised; one without a request stores null', async () => {
    const withHeader = `${unique('hdr')}@example.test`;
    await auth.api.sendVerificationOTP({ body: { email: withHeader, type: 'sign-in' } });
    const signedIn = (await auth.api.signInEmailOTP({
      body: { email: withHeader, otp: box.codes.get(withHeader) ?? '' },
      headers: { host: `${tenant.host.toUpperCase()}.:3000` },
    })) as { user: { id: string } };
    expect(await sessionsOf(signedIn.user.id)).toEqual([
      { host: tenant.host, tenant: tenant.tenantId },
    ]);

    const bare = `${unique('bare')}@example.test`;
    await auth.api.sendVerificationOTP({ body: { email: bare, type: 'sign-in' } });
    const server = (await auth.api.signInEmailOTP({
      body: { email: bare, otp: box.codes.get(bare) ?? '' },
    })) as { user: { id: string } };
    expect(await sessionsOf(server.user.id)).toEqual([{ host: null, tenant: '' }]);
  });
});

describe('the client cannot set the host', () => {
  it('a host or tenant in the sign-in body is ignored', async () => {
    const other = await createTestTenant();
    const email = `${unique('body')}@example.test`;
    const { userId } = await signInAt(`https://${tenant.host}`, email, {
      host: other.host,
      tenantId: other.tenantId,
    });
    expect(await sessionsOf(userId)).toEqual([{ host: tenant.host, tenant: tenant.tenantId }]);
  });

  it('auth_session_update refuses a patch naming host, and the host stays', async () => {
    const email = `${unique('patch')}@example.test`;
    const { userId } = await signInAs(email, tenant.host);
    const [row] = await sql('select token from auth.session where user_id = $1::uuid', [userId]);
    const refused = await withConn('client', 'platform', (c) =>
      c
        .query('select * from platform_api.auth_session_update($1, $2::jsonb)', [
          row?.token,
          JSON.stringify({ host: 'evil.example.test' }),
        ])
        .then(
          () => 'ok',
          (e: { code?: string; message?: string; detail?: string }) =>
            `${e.code}:${e.message}:${e.detail}`,
        ),
    );
    expect(refused).toBe('P0001:AUTH_COLUMN_NOT_WRITABLE:host');
    expect(await sessionsOf(userId)).toEqual([{ host: tenant.host, tenant: tenant.tenantId }]);
  });
});

describe('a hand-off session records the redeeming host', () => {
  it('normalised, when the redeem request came with a port and upper case', async () => {
    const email = `${unique('handoff')}@example.test`;
    const seeded = await seedTenant({ subdomain: unique('hs'), plan: 'standard', users: [email] });
    const app = testApp();
    const onApp = await signInAs(email, appHost);
    const res = await app.as(onApp, appHost).call('tenants.handoff', { tenantId: seeded.tenantId });
    expect(res.status).toBe(200);
    const url = new URL(
      JSON.stringify(res.data).match(
        /https:\/\/[^"\\]+\/api\/handoff\/redeem\?token=[0-9a-f]{64}/,
      )?.[0] ?? '',
    );
    const redeemed = await app
      .as(null, `${seeded.host.toUpperCase()}:8443`)
      .get(`${url.pathname}${url.search}`);
    expect(redeemed.status).toBe(302);
    const userId = seeded.users[email] as string;
    expect(await sessionsOf(userId)).toEqual([
      { host: appHost, tenant: '' },
      { host: seeded.host, tenant: seeded.tenantId },
    ]);
  });
});
