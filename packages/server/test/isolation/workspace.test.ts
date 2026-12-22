// K1, case 11 of design part 19 (section 5): the staff workspace's address (2.36). The client
// deployment never resolves `WORKSPACE_HOST`; the workspace deployment (`createApp`'s option
// `workspace`) serves that one hostname as an alias of tenant A, answers 404 on any other host,
// answers 404 on every route for a tenant without `staff` (B, and A once its `staff` is off), and
// takes only sessions issued on the workspace host: a session of A's own host or of B is refused,
// while one issued there reads A's records. Tenants A and B are CRM workspaces with a member per
// role; only A holds `staff`.
import './faults.ts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.ts';
import { routes } from '../../src/routes/index.ts';
import { signInAs, type TestApp, type TestSession, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import {
  handoffTicket,
  handoffUsed,
  sessionRows,
  workspaceHostname,
} from '../workspace/support.ts';
import { type Answer, callAs } from './api.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

afterEach(() => vi.unstubAllEnvs());

interface Row {
  id: string;
  values: Record<string, unknown>;
}

let a: Workspace;
let b: Workspace;
/** The workspace hostname of A's workspace deployment. */
let work: string;
/** The workspace deployment of A. */
let workApp: TestApp;
/** A's admin, signed in on the workspace host through the workspace deployment. */
let onWork: TestSession;
/** A deal of A and one of B, each with a name of its own. */
const dealNames = { a: unique('wsdeal-a-'), b: unique('wsdeal-b-') };
let dealOfB = '';

/** What a refusal must not carry of B: its subdomain, ids and record values. */
const traceOfB = (): string[] => [
  b.host.split('.')[0] as string,
  b.tenantId,
  dealOfB,
  dealNames.b,
  ...Object.values(b.members).map((m) => m.userId),
];

/** The pieces of B found in an answer's text. */
const leaks = (text: string): string[] => traceOfB().filter((x) => x !== '' && text.includes(x));

/** A GET on `host` through an app's fetch, with a cookie when given; its status and body text. */
async function getAs(
  app: Pick<TestApp, 'fetch'>,
  host: string,
  path: string,
  cookie?: string,
): Promise<{ status: number; text: string }> {
  const res = await app.fetch(
    new Request(`https://${host}${path}`, {
      headers: { origin: `https://${host}`, ...(cookie ? { cookie } : {}) },
      redirect: 'manual',
    }),
  );
  return { status: res.status, text: await res.text() };
}

const listDeals = (app: TestApp, host: string, cookie?: string | null): Promise<Answer> =>
  callAs(app, { host, cookie: cookie ?? null }, 'records.list', { typeId: DEAL, limit: 200 });

const dealNamesOf = (answer: Answer): string[] =>
  ((answer.data as { rows?: Row[] }).rows ?? []).map((r) => String(r.values[NAME] ?? ''));

beforeAll(async () => {
  // One after the other: both seed the CRM template.
  a = await crmWorkspace();
  b = await crmWorkspace();
  await overrideFeatures(a.tenantId, { staff: true });
  const client = testApp();
  const [ofA, ofB] = await Promise.all([
    callAs(client, { host: a.host, cookie: a.members.admin.session.cookie }, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: dealNames.a, [STAGE]: 'lead' },
    }),
    callAs(client, { host: b.host, cookie: b.members.admin.session.cookie }, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: dealNames.b, [STAGE]: 'lead' },
    }),
  ]);
  for (const c of [ofA, ofB]) expect(c.status, JSON.stringify(c.data)).toBe(200);
  dealOfB = (ofB.data as { id: string }).id;
  work = workspaceHostname();
  workApp = testApp({ routes, workspace: { host: work, tenantHost: a.host } });
  onWork = await signInAs(a.members.admin.email, work, workApp);
}, 120_000);

afterAll(async () => {
  // A's `staff` is switched off by the last case; leave the tenant as it was made.
  if (a) await overrideFeatures(a.tenantId, { staff: true });
});

describe('part 19 case 11: the client deployment', () => {
  it('part 19 case 11: the client entry and createApp without the option answer 404 at WORKSPACE_HOST', async () => {
    vi.stubEnv('WORKSPACE_HOST', work);
    vi.stubEnv('WORKSPACE_TENANT_HOST', a.host);
    // The client server's entry builds its app at import: imported afresh after the stub.
    vi.resetModules();
    const entry = await import('../../../../apps/client/server/index.ts');
    const fromEntry = { fetch: async (r: Request) => entry.app.fetch(r) } as TestApp;
    const plain = testApp({ routes });
    for (const [name, app] of [
      ['client entry', fromEntry],
      ['createApp({ routes })', plain],
    ] as const) {
      for (const procedure of ['branding.get', 'me.get']) {
        const answer = await callAs(app, { host: work }, procedure);
        expect(answer.status, `${name} ${procedure}`).toBe(404);
      }
      // A's own session cookie does not make the name known either.
      const signedIn = await listDeals(app, work, a.members.admin.session.cookie);
      expect(signedIn.status, `${name} records.list`).toBe(404);
      const session = await getAs(app, work, '/api/auth/get-session');
      expect(session.status, `${name} get-session`).toBe(404);
    }
    // The same app serves A on A's own host: the 404 is the name's, not a broken app.
    expect((await callAs(fromEntry, { host: a.host }, 'branding.get')).status).toBe(200);
    expect(() => createApp({ routes })).not.toThrow();
  });
});

describe('part 19 case 11: the workspace deployment', () => {
  it('part 19 case 11: any other host answers 404 on rpc, auth, manifest and health, with nothing of B', async () => {
    const hosts = [a.host, b.host, APP_HOST, workspaceHostname()];
    for (const host of hosts) {
      const answers: { what: string; status: number; text: string }[] = [];
      for (const procedure of ['branding.get', 'me.get']) {
        const r = await callAs(workApp, { host }, procedure);
        answers.push({ what: procedure, status: r.status, text: JSON.stringify(r.data) });
      }
      // With the session of each tenant's admin, on its own host as on the others.
      for (const [who, cookie] of [
        ['A', a.members.admin.session.cookie],
        ['B', b.members.admin.session.cookie],
      ] as const) {
        const r = await listDeals(workApp, host, cookie);
        answers.push({
          what: `records.list as ${who}`,
          status: r.status,
          text: JSON.stringify(r.data),
        });
      }
      for (const path of ['/api/auth/get-session', '/api/manifest.webmanifest', '/api/health']) {
        answers.push({ what: path, ...(await getAs(workApp, host, path)) });
      }
      const signedIn = await getAs(
        workApp,
        host,
        '/api/auth/get-session',
        b.members.admin.session.cookie,
      );
      answers.push({ what: 'get-session as B', ...signedIn });
      for (const x of answers) {
        expect(x.status, `${host} ${x.what}`).toBe(404);
        expect(leaks(x.text), `${host} ${x.what}`).toEqual([]);
      }
    }
  });

  it('part 19 case 11: the workspace host serves A and nothing of B', async () => {
    const branding = await callAs(workApp, { host: work }, 'branding.get');
    expect(branding.status).toBe(200);
    expect(leaks(JSON.stringify(branding.data))).toEqual([]);
    const manifest = await getAs(workApp, work, '/api/manifest.webmanifest');
    expect(manifest.status).toBe(200);
    expect(leaks(manifest.text)).toEqual([]);
    const listed = await listDeals(workApp, work, onWork.cookie);
    expect(listed.status).toBe(200);
    expect(dealNamesOf(listed)).toContain(dealNames.a);
    expect(leaks(JSON.stringify(listed.data))).toEqual([]);
  });
});

describe('part 19 case 11: sessions on the workspace host', () => {
  it("part 19 case 11: a session issued on A's own host is refused with 401 on me.get and records.list", async () => {
    const own = a.members.admin.session.cookie;
    expect((await callAs(workApp, { host: work, cookie: own }, 'me.get')).status).toBe(401);
    const listed = await listDeals(workApp, work, own);
    expect(listed.status).toBe(401);
    expect(dealNamesOf(listed)).toEqual([]);
    // The same cookie is a session on A's own host: the refusal is the host's.
    expect((await listDeals(testApp(), a.host, own)).status).toBe(200);
  });

  it('part 19 case 11: a session of B is refused with 401 on me.get and records.list', async () => {
    for (const role of ['admin', 'viewer'] as const) {
      const cookie = b.members[role].session.cookie;
      const me = await callAs(workApp, { host: work, cookie }, 'me.get');
      expect(me.status, role).toBe(401);
      const listed = await listDeals(workApp, work, cookie);
      expect(listed.status, role).toBe(401);
      expect(leaks(JSON.stringify([me.data, listed.data])), role).toEqual([]);
    }
  });

  it("part 19 case 11: a session issued on the workspace host reads A's records there", async () => {
    expect(await sessionRows(onWork.userId)).toContainEqual({ tenant: a.tenantId, host: work });
    const me = await callAs(workApp, { host: work, cookie: onWork.cookie }, 'me.get');
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ tenant: { id: a.tenantId } });
    const listed = await listDeals(workApp, work, onWork.cookie);
    expect(listed.status).toBe(200);
    expect(dealNamesOf(listed)).toContain(dealNames.a);
    expect(dealNamesOf(listed)).not.toContain(dealNames.b);
  });
});

describe('part 19 case 11: a tenant without staff', () => {
  /** The status of every route kind on `host`: rpc public and tenant, auth, hand-off, manifest. */
  async function everyRoute(
    app: TestApp,
    host: string,
    who: Workspace,
  ): Promise<{ what: string; status: number; text: string }[]> {
    const cookie = who.members.admin.session.cookie;
    const token = await handoffTicket('self', who.members.admin.userId, who.tenantId);
    const out: { what: string; status: number; text: string }[] = [];
    const rpc = async (what: string, answer: Promise<Answer>) => {
      const r = await answer;
      out.push({ what, status: r.status, text: JSON.stringify(r.data) });
    };
    await rpc('branding.get', callAs(app, { host }, 'branding.get'));
    await rpc('me.get', callAs(app, { host, cookie }, 'me.get'));
    await rpc('records.list', listDeals(app, host, cookie));
    out.push({ what: 'get-session', ...(await getAs(app, host, '/api/auth/get-session', cookie)) });
    const send = await app.fetch(
      new Request(`https://${host}/api/auth/email-otp/send-verification-otp`, {
        method: 'POST',
        headers: { origin: `https://${host}`, 'content-type': 'application/json' },
        body: JSON.stringify({ email: who.members.admin.email, type: 'sign-in' }),
      }),
    );
    out.push({ what: 'send-verification-otp', status: send.status, text: await send.text() });
    out.push({
      what: 'handoff/redeem',
      ...(await getAs(app, host, `/api/handoff/redeem?token=${token}`)),
    });
    expect(await handoffUsed(token)).toBe(false);
    out.push({ what: 'manifest', ...(await getAs(app, host, '/api/manifest.webmanifest')) });
    return out;
  }

  it("part 19 case 11: a workspace of B's host answers 404 on every route", async () => {
    const host = workspaceHostname();
    const app = testApp({ routes, workspace: { host, tenantHost: b.host } });
    for (const x of await everyRoute(app, host, b)) {
      expect(x.status, x.what).toBe(404);
      expect(leaks(x.text), x.what).toEqual([]);
    }
  });

  it("part 19 case 11: A's workspace answers 404 on every route once staff is off and 30 s passed", async () => {
    let now = 5_000_000;
    const host = workspaceHostname();
    const app = testApp({ routes, workspace: { host, tenantHost: a.host }, now: () => now });
    const session = await signInAs(a.members.admin.email, host, app);
    expect((await listDeals(app, host, session.cookie)).status).toBe(200);
    await overrideFeatures(a.tenantId, { staff: false });
    now += 31_000;
    const refused = await everyRoute(app, host, a);
    for (const x of refused) expect(x.status, x.what).toBe(404);
    expect((await listDeals(app, host, session.cookie)).status).toBe(404);
  });
});
