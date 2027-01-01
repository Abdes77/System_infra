// A signup in North America from start to first record, on real processes (docs/design/part-31.md
// 4.4, Q31.48; KPI KRG3): `pnpm dev:stack --regions` on free ports, driven over HTTP through the
// router with the address in `Host`. The workspace is made in the North American database and served
// by the North American process: the EU process, asked directly for the same address, answers 404,
// so an answer that came through the router came from the other one. An EU signup beside it shows
// the same the other way round. Where data is stored is read from the databases themselves.
// Prints one line `KRG3 {"signupMs":…,"provisionMs":…,"database":"na1"}`: the time from the first
// request to the stored company, and from "Pay" to the hand-off.
//
// A slow test: it runs with ERP_SLOW_TESTS=1 only. No browser project (docs/DECISIONS.md, TS7BS15).
import { request } from 'node:http';
import { type AddressInfo, createServer } from 'node:net';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { URL_CREDENTIALS } from '../../../packages/db/src/index.ts';
import { pollUntil } from '../../../packages/db/src/testing.ts';
import { readFakeInboxSince } from '../../../packages/server/src/adapters/index.ts';
import { tablesNaming } from '../../../packages/server/test/regions/support.ts';
import { LOCAL_DATABASE_SECRET_KEYS, localUrl } from '../../db/regions-target.mjs';
import { holdRegionsTarget } from '../../db/test/regions-lock.ts';
import { readTemplate, templatesDir } from '../../seed/templates.mjs';
import { LOCAL_REGIONS_SECRETS, REGIONS_INBOX_DIR, startRegionsStack } from '../regions-stack.mjs';

const START_MS = 180_000;
const FLOW_MS = 120_000;
const DATABASES = { platform: 'erp_reg_platform', eu: 'erp_reg_eu', na: 'erp_reg_na' } as const;
type Region = 'eu' | 'na';

/** Every line the stack and its processes wrote. */
const lines: string[] = [];
const connections: postgres.Sql[] = [];
/** The workspaces asked for, by subdomain; noted before the signup, so a failed run cleans up too. */
const asked: { region: Region; subdomain: string }[] = [];
let stack: Awaited<ReturnType<typeof startRegionsStack>>;
let platform: postgres.Sql;
let giveBack: (() => Promise<void>) | undefined;

/** Four free ports, held together so that they differ. */
async function freePorts() {
  const servers = Array.from({ length: 4 }, () => createServer());
  const ports = await Promise.all(
    servers.map(
      (s) =>
        new Promise<number>((done) =>
          s.listen(0, '127.0.0.1', () => done((s.address() as AddressInfo).port)),
        ),
    ),
  );
  await Promise.all(servers.map((s) => new Promise((done) => s.close(done))));
  const [regionRouter, stripeMock, clientApi, clientApiNa] = ports as [
    number,
    number,
    number,
    number,
  ];
  return { regionRouter, stripeMock, clientApi, clientApiNa };
}

/** A connection of `role` to a database of the target. */
function open(role: 'admin' | 'migrator', name: string): postgres.Sql {
  const sql = postgres(localUrl(role, name), { max: 1, onnotice: () => {} });
  connections.push(sql);
  return sql;
}

beforeAll(async () => {
  giveBack = await holdRegionsTarget();
  stack = await startRegionsStack({ ports: await freePorts(), log: (line) => lines.push(line) });
  platform = open('migrator', DATABASES.platform);
}, START_MS);

afterAll(async () => {
  try {
    await stack?.stop();
    // The workspaces of this run: closed, so no later sweep visits them, and their data removed.
    for (const { region, subdomain } of asked) {
      const [tenant] =
        await platform`update platform.tenants set status = 'closed', closed_at = now()
                                       where subdomain = ${subdomain} returning id::text as id`;
      if (!tenant) continue;
      const sql = open('migrator', DATABASES[region]);
      await sql`select tenant_fn.purge_tenant(${tenant.id}::uuid)`;
    }
  } finally {
    await Promise.all(connections.map((sql) => sql.end({ timeout: 5 })));
    await giveBack?.();
  }
}, START_MS);

afterEach(({ task }) => {
  vi.unstubAllEnvs();
  if (task.result?.state === 'fail') console.log(lines.join('\n'));
});

interface Answer {
  status: number;
  location: string | undefined;
  /** The cookies it sets, as a browser sends them back. */
  cookie: string;
  // biome-ignore lint/suspicious/noExplicitAny: the JSON of whichever route was asked
  json: any;
}

/** One request to the process at `base` for the address `host`: a GET without a body, else a POST. */
function ask(
  base: string,
  host: string,
  path: string,
  { body, cookie, bearer }: { body?: unknown; cookie?: string; bearer?: string } = {},
): Promise<Answer> {
  return new Promise((done, fail) => {
    const req = request(
      `${base}${path}`,
      {
        method: body === undefined ? 'GET' : 'POST',
        agent: false,
        headers: {
          host,
          origin: `http://${host}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
          ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        },
      },
      async (res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of res) chunks.push(chunk as Buffer);
        const text = Buffer.concat(chunks).toString('utf8');
        done({
          status: res.statusCode ?? 0,
          location: res.headers.location,
          cookie: (res.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; '),
          json: text.startsWith('{') ? JSON.parse(text) : null,
        });
      },
    );
    req.on('error', fail);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

/** A procedure asked of the process at `base`. */
const rpc = (base: string, host: string, name: string, input: unknown, cookie = '') =>
  ask(base, host, `/api/rpc/${name}`, { body: { json: input }, cookie });

/** The output of a procedure through the router. */
async function call(host: string, name: string, input: unknown, cookie = '') {
  const res = await rpc(stack.urls.router, host, name, input, cookie);
  expect(res.status, `${name}: ${JSON.stringify(res.json)}`).toBe(200);
  return res.json.json;
}

const unique = (prefix: string) =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

/** Signs a new person in on the platform's address by the mailed code; their session's cookie. */
async function signIn(app: string, email: string): Promise<string> {
  vi.stubEnv('FAKE_INBOX_DIR', REGIONS_INBOX_DIR);
  const since = Date.now();
  const sent = await ask(stack.urls.router, app, '/api/auth/email-otp/send-verification-otp', {
    body: { email, type: 'sign-in' },
  });
  expect(sent.status).toBe(200);
  const otp = await pollUntil(async () => {
    const mail = (await readFakeInboxSince(email, since)).at(-1);
    return `${mail?.subject ?? ''} ${mail?.text ?? ''}`.match(/\b(\d{6})\b/)?.[1];
  });
  const signedIn = await ask(stack.urls.router, app, '/api/auth/sign-in/email-otp', {
    body: { email, otp },
  });
  expect(signedIn.status).toBe(200);
  expect(signedIn.cookie).not.toBe('');
  return signedIn.cookie;
}

interface Workspace {
  region: Region;
  tenantId: string;
  /** Its address, with the port of the router. */
  host: string;
  /** The founder's session in the workspace. */
  cookie: string;
  provisionMs: number;
}

const COMPANY = readTemplate(join(templatesDir, 'crm')).doc.objects.find(
  (o: { kind: string; key: string }) => o.kind === 'record_type' && o.key === 'company',
).id as string;
const COMPANY_NAME = readTemplate(join(templatesDir, 'crm')).doc.objects.find(
  (o: { kind: string; key: string; body: { typeId?: string } }) =>
    o.kind === 'field' && o.key === 'name' && o.body.typeId === COMPANY,
).id as string;

/** The process that serves `region`, and the one that must not. */
const processesOf = (region: Region) =>
  region === 'na'
    ? { right: stack.urls.na, wrong: stack.urls.eu }
    : { right: stack.urls.eu, wrong: stack.urls.na };

/** The path of a hand-off the platform's address offers for the workspace `host`. */
function handoffPath(handoffUrl: string, host: string): string {
  const url = new URL(handoffUrl);
  expect(url.host).toBe(host);
  expect(url.pathname).toBe('/api/handoff/redeem');
  return `${url.pathname}${url.search}`;
}

/** From the first request to a session in the new workspace of `region`, all through the router. */
async function signUp(region: Region): Promise<Workspace> {
  const app = new URL(stack.urls.app).host;
  const email = `${unique('signup')}@signup.test`;
  const appCookie = await signIn(app, email);

  const { regions } = await call(app, 'signup/regions', {}, appCookie);
  expect(regions).toHaveLength(2);
  expect(regions).toContainEqual({ id: 'eu', default: true });
  expect(regions).toContainEqual({ id: 'na', default: false });

  const subdomain = unique('co');
  asked.push({ region, subdomain });
  const started = await call(
    app,
    'signup/start',
    {
      workspaceName: `Company ${subdomain}`,
      subdomain,
      seats: 2,
      // The EU signup leaves the choice out, as today's signup page does.
      ...(region === 'eu' ? {} : { region }),
    },
    appCookie,
  );
  const { signupId, checkoutUrl } = started as { signupId: string; checkoutUrl: string };
  expect((await call(app, 'signup/status', { signupId }, appCookie)).status).toBe('started');

  const paidAt = performance.now();
  const checkout = new URL(checkoutUrl).pathname;
  await fetch(`${stack.urls.stripe}${checkout}/pay`, { method: 'POST', redirect: 'manual' });
  const ready = await pollUntil(async () => {
    const status = await call(app, 'signup/status', { signupId }, appCookie);
    return status.status === 'provisioned' && status.handoffUrl ? status : null;
  }, 60_000);
  const provisionMs = Math.round(performance.now() - paidAt);

  const host = `${subdomain}.ws.${app.replace(/^app\./, '')}`;
  expect(ready.host).toBe(host.replace(/:\d+$/, ''));
  const path = handoffPath(ready.handoffUrl, host);
  // The process of the other region does not know the address and does not spend the token.
  const { wrong } = processesOf(region);
  expect((await ask(wrong, host, path)).status).toBe(404);
  const arrived = await ask(stack.urls.router, host, path);
  expect(arrived).toMatchObject({ status: 302, location: '/' });
  expect(arrived.cookie).not.toBe('');

  const me = await call(host, 'me/get', {}, arrived.cookie);
  expect(me.user.email).toBe(email);
  expect(me.tenant.subdomain).toBe(subdomain);
  const [tenant] = await platform`select id::text as id from platform.tenants
                                   where subdomain = ${subdomain}`;
  return { region, tenantId: String(tenant?.id), host, cookie: arrived.cookie, provisionMs };
}

/** Creates a company in the workspace through the router; its id. */
async function createCompany(w: Workspace): Promise<string> {
  const values = { [COMPANY_NAME]: 'First company' };
  const row = await call(w.host, 'records/create', { typeId: COMPANY, values }, w.cookie);
  const read = await call(w.host, 'records/get', { typeId: COMPANY, id: row.id }, w.cookie);
  expect(read.values[COMPANY_NAME]).toBe('First company');
  return row.id;
}

/** Whether the company is stored in `database`, as the workspace's own rows. */
async function holdsCompany(database: string, w: Workspace, id: string): Promise<boolean> {
  return open('migrator', database).begin(async (tx) => {
    await tx`select set_config('app.tenant_id', ${w.tenantId}, true)`;
    const rows = await tx`select 1 from tenant.records_v2 where id = ${id}`;
    return rows.length > 0;
  });
}

/** The workspace, its data and its address are in its region only. */
async function expectOnlyIn(w: Workspace, companyId: string): Promise<string> {
  const other = w.region === 'na' ? 'eu' : 'na';
  const [placed] = await platform`select region, database_id from platform.tenants
                                   where id = ${w.tenantId}`;
  expect(placed).toMatchObject({
    region: w.region,
    database_id: w.region === 'na' ? 'na1' : 'main',
  });
  expect(await holdsCompany(DATABASES[w.region], w, companyId)).toBe(true);
  expect(tablesNaming(DATABASES[w.region], w.tenantId)).toContain('tenant.records_v2');
  expect(tablesNaming(DATABASES[other], w.tenantId)).toEqual([]);

  const { right, wrong } = processesOf(w.region);
  const company = { typeId: COMPANY, id: companyId };
  expect((await rpc(right, w.host, 'records/get', company, w.cookie)).status).toBe(200);
  for (const [name, input] of [
    ['me/get', {}],
    ['records/get', company],
    ['records/create', { typeId: COMPANY, values: { [COMPANY_NAME]: 'Elsewhere' } }],
  ] as const) {
    expect((await rpc(wrong, w.host, name, input, w.cookie)).status, name).toBe(404);
  }
  // Refused by the region guard of that process: it knows the tenant and names it in its log.
  const refused = lines.filter((l) => l.startsWith(`client API ${other}: region.misrouted `));
  expect(refused.some((l) => l.includes(w.tenantId))).toBe(true);
  return placed?.database_id;
}

/** The active workspaces a sweep of `region` has still to visit; a finished one starts again. */
async function dueIn(region: Region): Promise<number> {
  const cursor = region === 'na' ? 'cron.sweep.na' : 'cron.sweep';
  const [row] = await platform`
    select count(*)::int as n from platform.tenants t
     where t.region = ${region} and t.status = 'active'
       and t.id::text > coalesce((select cursor from platform.job_cursors where name = ${cursor}), '')`;
  return row?.n;
}

describe('two regions behind one address', () => {
  it(
    'takes a signup in North America to its first record in the North American database',
    async () => {
      const startedAt = performance.now();
      const na = await signUp('na');
      const company = await createCompany(na);
      const signupMs = Math.round(performance.now() - startedAt);
      const database = await expectOnlyIn(na, company);

      const eu = await signUp('eu');
      await expectOnlyIn(eu, await createCompany(eu));

      // The scheduled call of each deployment, asked of the process itself. A workspace of the
      // other region would be counted, and fail: neither process reaches the other's database.
      // The two counts differ, so a process that walked the other region's workspaces is seen.
      if ((await dueIn('eu')) === (await dueIn('na'))) await signUp('na');
      const due = { eu: await dueIn('eu'), na: await dueIn('na') };
      expect(due.eu).toBeGreaterThan(0);
      expect(due.na).toBeGreaterThan(0);
      expect(due.na).not.toBe(due.eu);
      for (const region of ['eu', 'na'] as const) {
        const cron = await ask(processesOf(region).right, 'app.localhost', '/api/internal/cron', {
          bearer: LOCAL_REGIONS_SECRETS.CRON_SECRET,
        });
        expect(cron.status).toBe(200);
        expect(cron.json, region).toMatchObject({
          done: true,
          tenants: due[region],
          failures: 0,
          drain: { ran: true, failed: 0 },
        });
      }

      // Nothing the processes wrote holds a URL with a password, or one of the local secrets.
      const written = lines.join('\n');
      expect(written.match(URL_CREDENTIALS)).toBeNull();
      const keyRings = [LOCAL_REGIONS_SECRETS.TENANT_SECRETS_KEYS, LOCAL_DATABASE_SECRET_KEYS];
      for (const secret of [
        LOCAL_REGIONS_SECRETS.AUTH_SECRET,
        LOCAL_REGIONS_SECRETS.CRON_SECRET,
        // The key alone, without the id before it.
        ...keyRings.map((ring) => ring.slice(ring.indexOf(':') + 1)),
      ])
        expect(written).not.toContain(secret);

      // Not `console.log`: `pnpm test` leaves out what a passing test logs.
      const reading = { signupMs, provisionMs: na.provisionMs, database };
      process.stdout.write(`KRG3 ${JSON.stringify(reading)}\n`);
    },
    FLOW_MS,
  );
});
