// Helpers of the company sign-on tests that go through the routes (oidc-flow, saml-flow,
// sso-takeover): the stand-in identity provider `https://idp.test` behind the real gate for outgoing
// calls, the rows of a workspace, and the browser's side of a sign-in.
import { readFileSync } from 'node:fs';
import { withConn } from '@erp/db/testing';
import type { EgressRequest } from '@erp/egress';
import { createTestEgress } from '@erp/egress/testing';
import { expect } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import type { SsoConnection } from '../../src/sso/connections.ts';
import { OIDC_CALLBACK_PATH } from '../../src/sso/oidc.ts';
import { SAML_ACS_PATH } from '../../src/sso/saml.ts';
import { readSsoState, SSO_SAML_COOKIE, SSO_STATE_COOKIE } from '../../src/sso/state.ts';
import type { testApp } from '../../src/testing.ts';

export const IDP = 'https://idp.test';
export type Tenant = { tenantId: string; host: string };
type App = Pick<ReturnType<typeof testApp>, 'fetch'>;

// ---------- the identity provider ----------

/** A certificate or key of the test gate: `cert`, `key`. */
export const pem = (name: string) =>
  readFileSync(new URL(`../../../egress/src/testing/${name}.pem`, import.meta.url), 'utf8');

/**
 * The stand-in, served as `IDP`. `egress` is a gate that reaches it (give it to
 * `setEgressForTests`); `resolve` adds names that lead to it.
 */
export async function startProvider(resolve: Record<string, string[]> = {}) {
  const mock = await startIdpMock({
    port: 0,
    tls: { cert: pem('cert'), key: pem('key') },
    publicBase: IDP,
  });
  const names = { 'idp.test': ['93.184.216.34'], ...resolve };
  const egress = createTestEgress({
    resolve: names,
    connect: Object.fromEntries(Object.keys(names).map((name) => [name, mock.connectTarget])),
  });
  /** A request of the test itself: the browser, the control routes. */
  const ask = (method: EgressRequest['method'], url: string, body?: unknown) =>
    egress.request(
      {
        method,
        url,
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { hosts: ['idp.test'] },
    );
  /** The same, answered 200 with JSON. */
  const askJson = async (method: EgressRequest['method'], url: string, body?: unknown) => {
    const res = await ask(method, url, body);
    const text = new TextDecoder().decode(res.body);
    expect(res.status, text).toBe(200);
    return JSON.parse(text) as Record<string, string>;
  };
  return { egress, ask, askJson, close: () => mock.close() };
}
export type Provider = Awaited<ReturnType<typeof startProvider>>;

/** Where the provider sends the browser back to for a connection: every connection has its own address. */
export const oidcCallbackOf = (host: string, connection: Pick<SsoConnection, 'id'>): string =>
  `https://${host}${OIDC_CALLBACK_PATH}/${connection.id}`;

/**
 * What a client is registered with before its connection is saved (the stand-in wants an address):
 * one no connection has, and which the product answers 404.
 */
export const noCallbackYet = (host: string): string => `https://${host}${OIDC_CALLBACK_PATH}`;

/**
 * Registers `redirectUris` for a client of the stand-in's issuer `issuer`, in place of those it had:
 * a connection's address is known once it is saved, so a test registers the client, saves the
 * connection and then tells the stand-in its address, as an administrator does at the vendor.
 */
export async function registerClient(
  provider: Pick<Provider, 'askJson'>,
  client: { clientId: string; clientSecret: string },
  redirectUris: readonly string[],
  issuer = 'acme',
): Promise<void> {
  const { clientId, clientSecret } = client;
  await provider.askJson('POST', `${IDP}/control/oidc-client`, {
    issuer,
    clientId,
    clientSecret,
    redirectUris,
  });
}

// ---------- the workspace ----------

/** SQL on the tenant database for one workspace; `$1` is its id. */
export const rows = <T extends Record<string, unknown>>(
  t: Tenant,
  text: string,
  params: unknown[] = [],
) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query(text, [t.tenantId, ...params]);
    await c.query('commit');
    return found as unknown as T[];
  });
/** SQL on the platform database. */
export const sql = <T extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', async (c) => (await c.query(text, params)) as unknown as T[]);

/** Makes `domain` a verified one of the workspace. */
export const verifyDomain = (t: Tenant, domain: string) =>
  rows(
    t,
    `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
     values ($1::uuid, $2, 'token', now())`,
    [domain],
  );

export const userOf = async (email: string) =>
  (
    await sql<{ id: string; name: string; email_verified: boolean }>(
      'select id::text, name, email_verified from auth."user" where email = $1',
      [email],
    )
  )[0];

// ---------- the browser ----------

/** `name=value` of a `Set-Cookie` line, as a `Cookie` header sends it back. */
export const pair = (setCookie: string) => setCookie.split(';')[0] ?? '';
export const setCookieOf = (res: Response, name: string) =>
  res.headers.getSetCookie().filter((c) => pair(c).split('=')[0]?.endsWith(name));
export const sessionCookie = (res: Response) => pair(setCookieOf(res, 'session_token')[0] ?? '');
export const location = (res: Response) => res.headers.get('location') ?? '';

export const getFrom = (
  app: App,
  host: string,
  path: string,
  headers: Record<string, string> = {},
) => app.fetch(new Request(`https://${host}${path}`, { headers, redirect: 'manual' }));

/** Starts at the workspace: the provider's address and the cookie `name`. */
async function begin(app: App, t: Tenant, connection: SsoConnection, name: string, to?: string) {
  const query = new URLSearchParams({ connection: connection.id });
  if (to !== undefined) query.set('next', to);
  const res = await getFrom(app, t.host, `/api/sso/start?${query}`);
  expect(res.status).toBe(302);
  const [setCookie = ''] = setCookieOf(res, name);
  return { res, url: new URL(location(res)), setCookie, cookie: pair(setCookie) };
}
export const startOidc = (app: App, t: Tenant, connection: SsoConnection, to?: string) =>
  begin(app, t, connection, SSO_STATE_COOKIE, to);
/** As `startOidc`, with what the cookie holds. */
export async function startSaml(app: App, t: Tenant, connection: SsoConnection, to?: string) {
  const begun = await begin(app, t, connection, SSO_SAML_COOKIE, to);
  const state = readSsoState(begun.cookie, t.host, 'saml');
  if (!state?.requestId) throw new Error('no state');
  return { ...begun, state };
}

/** Signs in at the OpenID Connect provider: the path of the callback it sends the browser to. */
export async function authorizeOidc(provider: Provider, url: URL): Promise<string> {
  const res = await provider.ask('GET', url.href);
  expect(res.status, new TextDecoder().decode(res.body)).toBe(302);
  const back = new URL(res.headers.location ?? '');
  return `${back.pathname}${back.search}`;
}

export type Form = Record<string, string>;
/** `who` signs in at the SAML provider `acme`: the form its page posts to the ACS of `t`. */
export async function authorizeSaml(
  provider: Provider,
  who: object,
  url: URL,
  t: Tenant,
): Promise<Form> {
  await provider.askJson('POST', `${IDP}/control/next`, { provider: 'saml:acme', ...who });
  const { acsUrl, ...form } = await provider.askJson('GET', url.href);
  expect(acsUrl).toBe(`https://${t.host}${SAML_ACS_PATH}`);
  expect(Object.keys(form).sort()).toEqual(['RelayState', 'SAMLResponse']);
  return form;
}
/** The provider's page posts its form: with the provider's origin. */
export const postAcs = (
  app: App,
  t: Pick<Tenant, 'host'>,
  form: Form | string,
  cookie = '',
  origin: string | null = IDP,
  headers: Record<string, string> = {},
) =>
  app.fetch(
    new Request(`https://${t.host}${SAML_ACS_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(cookie ? { cookie } : {}),
        ...(origin === null ? {} : { origin }),
        ...headers,
      },
      body: typeof form === 'string' ? form : new URLSearchParams(form).toString(),
      redirect: 'manual',
    }),
  );

/** The confirm page sends the mailed code. */
export const postConfirm = (
  app: App,
  t: Pick<Tenant, 'host'>,
  body: unknown,
  origin = `https://${t.host}`,
) =>
  app.fetch(
    new Request(`https://${t.host}/api/sso/confirm`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify(body),
    }),
  );
