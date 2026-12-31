// Helpers of the network allow-list tests (T12FS03 to T12FS06): a tenant's policy row, addresses
// inside and outside a range, and requests that say where they come from. Always in this order:
// grant `signin.network`, sign everybody in (`signInAs` sends no address, so a tenant with a row
// refuses it), then `setNetworkPolicy`.
import { randomInt } from 'node:crypto';
import { withConn } from '@erp/db/testing';
import { AUTH_BASE_PATH } from '../../src/auth/index.ts';
import { forgetNetworkPolicy } from '../../src/network-policy.ts';

/** Runs statements on the tenant's own database as the migrator, inside its transaction. */
async function inTenant(tenantId: string, sql: string, params: unknown[] = []) {
  const [found] = await withConn('migrator', 'platform', (c) =>
    c.query('select database_id from platform.tenants where id = $1::uuid', [tenantId]),
  );
  return withConn('migrator', `tenant:${found?.database_id ?? 'main'}` as never, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });
}

/** Inserts or replaces the tenant's policy row, without telling this process. */
export async function writeNetworkPolicy(tenantId: string, cidrs: string[]): Promise<void> {
  await inTenant(
    tenantId,
    `insert into tenant.network_policy (tenant_id, cidrs) values ($1::uuid, $2::text[])
     on conflict (tenant_id) do update
       set cidrs = excluded.cidrs, version = tenant.network_policy.version + 1, updated_at = now()`,
    [tenantId, cidrs],
  );
}

/** Inserts or replaces the tenant's policy row and forgets what this process had cached. */
export async function setNetworkPolicy(tenantId: string, cidrs: string[]): Promise<void> {
  await writeNetworkPolicy(tenantId, cidrs);
  forgetNetworkPolicy(tenantId);
}

/** The ranges stored for the tenant, or null without a row. */
export async function storedNetworkPolicy(tenantId: string): Promise<string[] | null> {
  const rows = await inTenant(
    tenantId,
    'select cidrs from tenant.network_policy where tenant_id = $1::uuid',
    [tenantId],
  );
  return (rows[0]?.cidrs as string[] | undefined) ?? null;
}

export interface TestNetwork {
  /** A `/24` of `198.19.0.0/16`. */
  range: string;
  /** An address in it. */
  inside: string;
  /** An address of another `/24`. */
  outside: string;
}

/** The 256 `/24`s of `198.19.0.0/16` in an order of this process's own, and the next one's place. */
const nets = Array.from({ length: 256 }, (_, i) => ({ i, at: randomInt(2 ** 40) }))
  .sort((x, y) => x.at - y.at)
  .map(({ i }) => i);
let taken = 0;
const nextNet = () => nets[taken++ % nets.length] as number;

/**
 * A random network and an address in and out of it: the sign-in limits count per address and are
 * kept between runs, so no two cases may share one. 128 networks in a row have nothing in common,
 * their `outside` addresses included: a case may hold one list against another (drawn each by
 * itself, two were the same one time in 256, and the address a case expected to be refused was in
 * the list).
 */
export function randomNetwork(): TestNetwork {
  const [home, away] = [nextNet(), nextNet()];
  const host = () => 1 + randomInt(254);
  return {
    range: `198.19.${home}.0/24`,
    inside: `198.19.${home}.${host()}`,
    outside: `198.19.${away}.${host()}`,
  };
}

type App = { fetch(request: Request): Response | Promise<Response> };
type Session = { cookie: string } | null;

interface Sent {
  /** The `x-forwarded-for` header; null sends none. */
  from: string | null;
  session?: Session;
  headers?: Record<string, string>;
}

function headersOf(host: string, sent: Sent): Record<string, string> {
  return {
    origin: `https://${host}`,
    ...(sent.session ? { cookie: sent.session.cookie } : {}),
    ...(sent.from === null ? {} : { 'x-forwarded-for': sent.from }),
    ...sent.headers,
  };
}

/** A GET of any path of the app. */
export function getFrom(app: App, host: string, path: string, sent: Sent): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request(`https://${host}${path}`, { headers: headersOf(host, sent), redirect: 'manual' }),
    ),
  );
}

function postFrom(app: App, host: string, path: string, body: unknown, sent: Sent) {
  return Promise.resolve(
    app.fetch(
      new Request(`https://${host}${path}`, {
        method: 'POST',
        headers: { ...headersOf(host, sent), 'content-type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'manual',
      }),
    ),
  );
}

export interface NetworkAnswer {
  status: number;
  /** The error code of either body shape, when there is one. */
  code: string | undefined;
  data: unknown;
  response: Response;
}

async function answerOf(response: Response): Promise<NetworkAnswer> {
  const text = await response.clone().text();
  let body: unknown;
  try {
    body = text === '' ? undefined : JSON.parse(text);
  } catch {
    body = text;
  }
  const data = (body as { json?: unknown } | undefined | null)?.json ?? body;
  const code = (data as { code?: string } | undefined | null)?.code;
  return { status: response.status, code, data, response };
}

/** Calls a procedure by its dotted name. */
export async function callFrom(
  app: App,
  host: string,
  procedure: string,
  sent: Sent,
  input?: unknown,
): Promise<NetworkAnswer> {
  const path = `/api/rpc/${procedure.split('.').join('/')}`;
  return answerOf(await postFrom(app, host, path, { json: input }, sent));
}

/** A request to a sign-in route, `'<METHOD> <path>'` as the allow-list names it. */
export async function authFrom(
  app: App,
  host: string,
  route: string,
  sent: Sent,
  body: unknown = {},
): Promise<NetworkAnswer> {
  const [method, path] = route.split(' ') as [string, string];
  const url = `${AUTH_BASE_PATH}${path}`;
  return answerOf(
    method === 'GET'
      ? await getFrom(app, host, url, sent)
      : await postFrom(app, host, url, body, sent),
  );
}

/** Asks for a sign-in code: without a cookie or an address it is neither counted nor checked. */
export async function askForCode(app: App, host: string, email: string): Promise<void> {
  const sent = await authFrom(
    app,
    host,
    'POST /email-otp/send-verification-otp',
    { from: null },
    { email, type: 'sign-in' },
  );
  if (sent.status !== 200) throw new Error(`askForCode: answered ${sent.status}`);
}

/** Signs in with an emailed code. */
export const signInFrom = (
  app: App,
  host: string,
  email: string,
  otp: string,
  sent: Sent,
): Promise<NetworkAnswer> => authFrom(app, host, 'POST /sign-in/email-otp', sent, { email, otp });
