// Helpers of the passkey tests (signin-passkey.test.ts and the `passkey` rows of
// signin-takeover.test.ts): a client instance with the release's own built list (`BUILT_METHODS`,
// which holds `passkey` since T05S09) and `passkey,totp` switched on, a browser's cookie jar on the
// sign-in routes, and the software authenticator of ./webauthn-fake.ts bound to the platform's
// origin and relying party. Tenants get their features through an override and their policy as a
// row, as signin-handoff.test.ts does.
import { base32 } from '@better-auth/utils/base32';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { expect, vi } from 'vitest';
import { type AuthDeps, authRouter, createAuth, getSession } from '../../src/auth/index.ts';
import { passkeyRpId, platformOrigin } from '../../src/auth/instance.ts';
import { appHost, Jar, totpCodes } from './second-factor-support.ts';
import { get, post, sql, unique } from './support.ts';
import {
  type CeremonyOverrides,
  SoftwareAuthenticator,
  type SoftwareAuthenticatorOptions,
} from './webauthn-fake.ts';

export { appHost, Jar };

type Notice = { email: string; notice: string; tenantId: string | null };
type Code = { email: string; code: string; kind?: string };

/** The five passkey routes of design 4.4 (method and path below the base path). */
export const PASSKEY_ROUTES: readonly (readonly ['GET' | 'POST', string])[] = [
  ['GET', '/passkey/generate-register-options'],
  ['POST', '/passkey/verify-registration'],
  ['GET', '/passkey/generate-authenticate-options'],
  ['POST', '/passkey/verify-authentication'],
  ['POST', '/passkey/delete-passkey'],
];

/** The JSON body of an answer, or null (read from a clone, so the answer stays readable). */
export async function bodyOf(res: Response): Promise<Record<string, unknown> | null> {
  const text = await res.clone().text();
  return text ? (JSON.parse(text) as Record<string, unknown>) : null;
}

/**
 * A client instance with the release's built list and `passkey,totp` switched on, with codes and
 * notices kept. Stubs `SIGNIN_METHODS`: the caller's `afterEach` unstubs it.
 */
export function passkeySetup(deps: AuthDeps = {}) {
  vi.stubEnv('SIGNIN_METHODS', 'passkey,totp');
  const codes: Code[] = [];
  const notices: Notice[] = [];
  const auth = createAuth({
    sendCode: async (m) => void codes.push(m),
    sendNotice: async (m) => void notices.push(m),
    sendInvitation: async () => {},
    seatLimit: async () => 100,
    ...deps,
  });
  const router = authRouter(auth);
  const lastCode = (email: string) =>
    codes.filter((c) => c.email === email && (c.kind ?? 'sign-in') === 'sign-in').at(-1)?.code;

  /** A POST through the router as the browser of `jar` sends it on `host`. */
  const send = async (jar: Jar, path: string, body: unknown, host = appHost()) =>
    jar.take(await router.fetch(post(host, path, body, jar.header())));
  /** A GET through the router as the browser of `jar` sends it on `host`. */
  const fetchGet = async (jar: Jar, path: string, host = appHost()) =>
    jar.take(await router.fetch(get(host, path, jar.header())));

  /** The emailed code's sign-in on `host`. */
  const signInByCode = async (jar: Jar, email: string, host = appHost()) => {
    const sent = await send(
      jar,
      '/email-otp/send-verification-otp',
      { email, type: 'sign-in' },
      host,
    );
    expect(sent.status).toBe(200);
    return send(jar, '/sign-in/email-otp', { email, otp: lastCode(email) }, host);
  };

  /** A passkey on a software authenticator for the platform's origin and relying party. */
  const newKey = (options: Partial<SoftwareAuthenticatorOptions> = {}) =>
    new SoftwareAuthenticator({ origin: platformOrigin(), rpID: passkeyRpId(), ...options });

  /** The registration options of the jar's session. */
  const registerOptions = (jar: Jar, host = appHost()) =>
    fetchGet(jar, '/passkey/generate-register-options', host);

  /**
   * Registers `key` in the jar's session: the options, then the authenticator's answer (with
   * `overrides`). `verified` is null when the options were refused.
   */
  const register = async (
    jar: Jar,
    key: SoftwareAuthenticator,
    overrides: CeremonyOverrides = {},
    name = 'laptop',
  ) => {
    const options = await registerOptions(jar);
    if (options.status !== 200) return { options, verified: null };
    const verified = await send(jar, '/passkey/verify-registration', {
      response: key.register((await bodyOf(options)) as never, overrides),
      name,
    });
    return { options, verified };
  };

  /** Signs in with `key` (the authenticator answers with `overrides`) on `host`. */
  const signInWithPasskey = async (
    jar: Jar,
    key: SoftwareAuthenticator,
    overrides: CeremonyOverrides = {},
    host = appHost(),
  ) => {
    const start = await fetchGet(jar, '/passkey/generate-authenticate-options', host);
    expect(start.status).toBe(200);
    const response = key.authenticate((await start.json()) as never, overrides);
    return send(jar, '/passkey/verify-authentication', { response }, host);
  };

  /** Enables the authenticator in the jar's session and confirms it with a right code. */
  const enrol = async (jar: Jar) => {
    const enabled = await send(jar, '/two-factor/enable', {});
    expect(enabled.status).toBe(200);
    const body = (await enabled.json()) as { totpURI: string };
    const secret = base32.decode(
      new URL(body.totpURI).searchParams.get('secret') as string,
    ) as Uint8Array;
    const confirmed = await send(jar, '/two-factor/verify-totp', {
      code: (await totpCodes(secret)).right,
    });
    expect(confirmed.status).toBe(200);
    return secret;
  };

  /** A person who signed in by code, registered `key` and then has no session at all. */
  const personWithPasskey = async (prefix: string, key = newKey()) => {
    const email = `${unique(prefix)}@example.test`;
    const jar = new Jar();
    const signedIn = await signInByCode(jar, email);
    expect(signedIn.status).toBe(200);
    const userId = String(((await signedIn.json()) as { user: { id: string } }).user.id);
    const { verified } = await register(jar, key);
    expect(verified?.status).toBe(200);
    await sql('delete from auth.session where user_id = $1::uuid', [userId]);
    return { email, userId, key };
  };

  const sessionOf = (jar: Jar, host = appHost()) =>
    getSession(new Request(`https://${host}/`, { headers: { cookie: jar.header() } }), auth);

  return {
    auth,
    router,
    codes,
    notices,
    send,
    fetchGet,
    signInByCode,
    newKey,
    registerOptions,
    register,
    signInWithPasskey,
    enrol,
    personWithPasskey,
    sessionOf,
  };
}

/** The passkeys of a person as stored. */
export const passkeysOf = async (userId: string) =>
  (
    await sql(
      `select id::text as id, credential_id, counter::int as counter, name
         from auth.passkey where user_id = $1::uuid order by created_at, id`,
      [userId],
    )
  ).map((r) => ({
    id: String(r.id),
    credentialId: String(r.credential_id),
    counter: Number(r.counter),
    name: r.name as string | null,
  }));

/** The token, methods and sign-in time of each session of a person, oldest first. */
export const sessionsOf = async (userId: string) =>
  (await sql(
    `select token, methods, tenant_id::text as tenant_id, authenticated_at
       from auth.session where user_id = $1::uuid order by created_at, id`,
    [userId],
  )) as {
    token: string;
    methods: string[] | null;
    tenant_id: string | null;
    authenticated_at: Date | null;
  }[];

/** Feature keys on for the tenant through its override. */
export async function features(tenantId: string, keys: string[]): Promise<void> {
  const on = Object.fromEntries(keys.map((k) => [k, true]));
  await sql(
    `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update
       set features = platform.tenant_overrides.features || $2::jsonb`,
    [tenantId, JSON.stringify(on)],
  );
}

/** The tenant's policy row, written directly. */
export async function policyRow(
  tenantId: string,
  row: { methods: string[]; secondFactor?: 'optional' | 'required' },
): Promise<void> {
  const [found] = await sql('select database_id from platform.tenants where id = $1::uuid', [
    tenantId,
  ]);
  await withConn('migrator', `tenant:${found?.database_id ?? 'main'}` as never, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, $2::text[], $3, 720, 30, 2160)`,
      [tenantId, row.methods, row.secondFactor ?? 'optional'],
    );
    await c.query('commit');
  });
}

/** An active custom domain of the tenant. */
export async function customDomain(tenantId: string): Promise<string> {
  const hostname = `${unique('pk-custom')}.example.test`;
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       values ($1, $2::uuid, 'custom', 'active', now())`,
      [hostname, tenantId],
    ),
  );
  return hostname;
}

/** An open invitation of the tenant for `email`, written directly. */
export async function invitation(tenantId: string, inviterId: string, email: string) {
  const id = newId();
  await sql(
    `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
     values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '2 days', $4::uuid)`,
    [id, tenantId, email, inviterId],
  );
  return id;
}
