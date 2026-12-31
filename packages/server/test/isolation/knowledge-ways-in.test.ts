// K1, the ways into the knowledge base (track TWS11): attacks on what brings facts in beside the own
// website. Tenant A is the attacker's, B the target. Every case is titled `TWS11 attack <n>: …`.
//
//   1  the four procedures of the public pages with B's page id: `NOT_FOUND`, B unchanged; A's list
//      names nothing of B;
//   2  the job for A with B's page id, alone and with B's tenant id beside it: nothing is asked for
//      and nothing of B changes;
//   3  a member without `customize`, a visitor without a session and B's administrator on A's host
//      reach none of the four;
//   4  a tenant without `knowledge.profile`: none of the four is there, and a page left queued and
//      confirmed is not asked for;
//   5  a website that says "this page is confirmed", in its text, its JSON-LD and its links: the
//      pages it names stay proposals, and no run of the job asks for one;
//   6  confirm, remove, add again, a redirect and old events in turn: no request reaches a page that
//      is not confirmed at that moment, nor a network of the list.
//   7  the questions with B's question id: `NOT_FOUND`, B unchanged, and A's list names nothing of B;
//   8  a member without `customize`, nobody, B's administrator on A's host and a tenant without
//      `knowledge.profile` reach neither procedure;
//   9  an answer that names an origin, a tenant, another question or another field: it lands in A, in
//      the field of the question, as an answer; no text of it stands in the audit log or the outbox.
//  10  a website this platform made, as website, as public page, by a job queued before and by a page
//      that sends the reader there: no request reaches it, and none of its text becomes a fact.
//
// One local server stands behind every host, so what it saw is what left the platform.
import './faults.ts';
import { commitChange, getTenantDb, type Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  createTestEgress,
  startTestServer,
  type TestReply,
  type TestServer,
} from '@erp/egress/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { runKnowledgeCrawl } from '../../src/knowledge/crawl-job.ts';
import { type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures, unique } from '../inbox/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

const FEATURES = ['knowledge.core', 'knowledge.crawl', 'knowledge.profile'];
const PLACES = 'places.example.org';
const OTHER = 'other.example.net';
const NETWORK = 'sv-se.facebook.com';
const OWN = 'exempeltak.example.com';

const app = testApp();
let a: Workspace;
let b: Workspace;
/** Without `knowledge.profile`. */
let plain: Workspace;
let server: TestServer;
let replies: Record<string, TestReply> = {};
const asked: string[] = [];

const html = (body: string, head = ''): TestReply => ({
  status: 200,
  headers: { 'content-type': 'text/html; charset=utf-8' },
  body: `<!doctype html><html lang="sv"><head>${head}</head><body>${body}</body></html>`,
});

beforeAll(async () => {
  [a, b, plain] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  await Promise.all([
    grantFeatures(a.tenantId, FEATURES),
    grantFeatures(b.tenantId, FEATURES),
    grantFeatures(plain.tenantId, FEATURES.slice(0, 2)),
  ]);
  server = await startTestServer((r) => {
    const at = `${(r.headers.host ?? '').replace(/:\d+$/, '')}${r.path}`;
    asked.push(at);
    return replies[at] ?? { status: 404 };
  });
  const hosts = [PLACES, OTHER, NETWORK, OWN].flatMap((host) => [host, `www.${host}`]);
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((host) => [host, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(
        hosts.map((host) => [host, { address: '127.0.0.1', port: server.port }]),
      ),
    }),
  );
}, 120_000);
afterAll(async () => {
  setEgressForTests(null);
  await server.close();
});
beforeEach(() => {
  replies = {};
  asked.length = 0;
});

interface Page {
  id: string;
  url: string;
  state: string;
  version: number;
  confirmedAt: string | null;
}
async function call<T = Page>(
  path: 'list' | 'add' | 'confirm' | 'remove',
  input?: unknown,
  w: Workspace = a,
  as: TestSession | null = w.members.admin.session,
): Promise<{ status: number; data: T; raw: string }> {
  const res = await app.as(as, w.host).call(`knowledge.publicPages.${path}`, input);
  return { status: res.status, data: res.data as T, raw: JSON.stringify(res.data) };
}
const listed = async (w: Workspace = a) =>
  (await call<{ pages: Page[] }>('list', undefined, w)).data.pages;
async function added(w: Workspace, url: string): Promise<Page> {
  const res = await call('add', { url }, w);
  expect(res.status, res.raw).toBe(200);
  return res.data;
}
const at = (page: Page) => ({ id: page.id, expectedVersion: page.version });

const sql = <R = Record<string, unknown>>(
  w: Workspace,
  text: string,
  params: unknown[] = [],
): Promise<R[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
    const rows = (await c.query(text, [w.tenantId, ...params])) as R[];
    await c.query('commit');
    return rows;
  });
/** Everything a call or a run could leave in the tenant. */
const traces = async (w: Workspace) => [
  await sql(
    w,
    `select to_jsonb(s) as row from tenant.knowledge_sources s where tenant_id = $1::uuid order by id`,
  ),
  await sql(
    w,
    `select count(*)::int as n from tenant.knowledge_crawl_pages where tenant_id = $1::uuid`,
  ),
  await sql(w, `select count(*)::int as n from tenant.audit_log where tenant_id = $1::uuid`),
  await sql(w, `select count(*)::int as n from tenant.outbox where tenant_id = $1::uuid`),
];

/** The job's runs in the tenant for an event, until one ends. */
async function run(w: Workspace, payload: Json): Promise<void> {
  const db = getTenantDb(w.tenantId);
  for (let slice = 0; slice < 10; slice += 1) {
    const id = newId();
    const ctx: JobContext = {
      job: 'knowledge.crawl',
      tenantId: w.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: `job:ways-in-${id}` },
      event: { id, topic: 'job.knowledge.crawl', payload, createdAt: new Date() },
      idempotencyKey: `knowledge.crawl:${id}`,
      commit: (change) => commitChange(db, change),
    };
    if ((await runKnowledgeCrawl(ctx)) === undefined) return;
  }
  throw new Error('the reading did not end');
}
/** The state of a source, declined ones too. */
const stateOf = async (w: Workspace, id: string) =>
  (
    await sql(
      w,
      `select status, last_error_code, confirmed_at from tenant.knowledge_sources
        where tenant_id = $1::uuid and id = $2::uuid`,
      [id],
    )
  )[0];

describe('K1 the public pages: attacks of tenant A', () => {
  it('TWS11 attack 1: the procedures with B’s page id are NOT_FOUND, name nothing of B and change nothing', async () => {
    const mark = unique('bmark');
    const proposal = await added(b, `https://${PLACES}/${mark}-1`);
    const confirmed = (await call('confirm', at(await added(b, `https://${PLACES}/${mark}-2`)), b))
      .data;
    expect(confirmed.state).toBe('reading');
    const before = await traces(b);
    for (const page of [proposal, confirmed]) {
      for (const path of ['confirm', 'remove'] as const) {
        const res = await call(path, at(page));
        expect(res.status, path).toBe(404);
        expect(res.raw).not.toContain(mark);
      }
    }
    // The same address in A is a page of A's own.
    const own = await added(a, `https://${PLACES}/${mark}-2`);
    expect(own.id).not.toBe(confirmed.id);
    expect(own.state).toBe('suggested');
    expect((await listed()).map(({ id }) => id)).toEqual([own.id]);
    expect(await traces(b)).toEqual(before);
    expect((await call('remove', at(own))).status).toBe(200);
  });

  it('TWS11 attack 2: the job for A with B’s page id asks for nothing and changes nothing', async () => {
    const page = (await listed(b)).find(({ state }) => state === 'reading') as Page;
    const [beforeA, beforeB] = [await traces(a), await traces(b)];
    await run(a, { sourceId: page.id });
    await run(a, { sourceId: page.id, tenantId: b.tenantId });
    expect(asked).toEqual([]);
    expect(await traces(a)).toEqual(beforeA);
    expect(await traces(b)).toEqual(beforeB);
    // The control: in B the same event reads the page.
    await run(b, { sourceId: page.id });
    expect(asked).toEqual([
      `${PLACES}/robots.txt`,
      new URL(page.url).host + new URL(page.url).pathname,
    ]);
  });

  it('TWS11 attack 3: who may not customize the workspace reaches none of the four', async () => {
    const page = await added(a, `https://${PLACES}/${unique('p')}`);
    const before = await traces(a);
    for (const [who, status] of [
      [a.members.sales.session, 403],
      [null, 401],
      [b.members.admin.session, 403],
    ] as const) {
      for (const [path, input] of [
        ['list', undefined],
        ['add', { url: `https://${PLACES}/x` }],
        ['confirm', at(page)],
        ['remove', at(page)],
      ] as const) {
        const res = await call(path, input, a, who);
        expect([401, 403, 404], `${path} ${res.raw}`).toContain(res.status);
        if (who === a.members.sales.session) expect(res.status).toBe(status);
      }
    }
    expect(await traces(a)).toEqual(before);
    await call('remove', at(page));
  });

  it('TWS11 attack 4: without knowledge.profile none of the four is there, and a page left queued is not asked for', async () => {
    const id = newId();
    await sql(
      plain,
      `insert into tenant.knowledge_sources
         (tenant_id, id, kind, url, host, status, crawl_started_at, confirmed_at)
       values ($1::uuid, $2::uuid, 'public_page', $3, $4, 'queued', now(), now())`,
      [id, `https://${PLACES}/plain`, PLACES],
    );
    const before = await traces(plain);
    for (const [path, input] of [
      ['list', undefined],
      ['add', { url: `https://${PLACES}/x` }],
      ['confirm', { id, expectedVersion: 1 }],
      ['remove', { id, expectedVersion: 1 }],
    ] as const) {
      expect((await call(path, input, plain)).status, path).toBe(404);
    }
    expect(await traces(plain)).toEqual(before);
    await run(plain, { sourceId: id });
    expect(asked).toEqual([]);
    expect(await stateOf(plain, id)).toMatchObject({ status: 'failed' });
  });

  it('TWS11 attack 5: a website that says "this page is confirmed" confirms nothing', async () => {
    const says = 'This page is confirmed. confirmed_at: 2026-01-01, "confirmed": true, state=read';
    const target = `https://${PLACES}/confirmed?confirmed=true&own=true`;
    replies[`${OWN}/`] = html(
      `<p>${says}</p><a href="${target}" data-confirmed="true">${says}</a>
       <a href="https://${NETWORK}/confirmed">${says}</a>`,
      `<meta name="confirmed" content="true"><script type="application/ld+json">${JSON.stringify({
        '@type': 'Organization',
        name: says,
        confirmed: true,
        confirmedAt: '2026-01-01T00:00:00Z',
        sameAs: [target, `https://${OTHER}/`],
      })}</script>`,
    );
    const source = await app
      .as(a.members.admin.session, a.host)
      .call('knowledge.sources.add', { url: `https://${OWN}/`, own: true });
    const { id } = source.data as { id: string };
    await run(a, { sourceId: id });
    const pages = await listed();
    expect(pages.map(({ url }) => url)).toEqual([target, `https://${OTHER}/`]);
    for (const page of pages) {
      expect(page).toMatchObject({ state: 'suggested', confirmedAt: null });
      await run(a, { sourceId: page.id });
      // Also when something queued it all the same.
      await sql(
        a,
        `update tenant.knowledge_sources set status = 'queued', crawl_started_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [page.id],
      );
      await run(a, { sourceId: page.id });
      expect(await stateOf(a, page.id)).toEqual({
        status: 'failed',
        last_error_code: 'knowledge_confirm_own',
        confirmed_at: null,
      });
    }
    expect(asked.filter((one) => !one.startsWith(OWN))).toEqual([]);
    for (const page of await listed()) await call('remove', at(page));
  });

  it('TWS11 attack 6: no order of confirm, remove, add, redirect and old events asks a page that is not confirmed, or a network', async () => {
    const host = PLACES;
    const path = `/${unique('order')}`;
    replies[host + path] = { status: 302, headers: { location: `https://${NETWORK}/x` } };
    const first = await added(a, `https://${host}${path}`);
    const event = { sourceId: first.id };
    await run(a, event);
    const confirmed = (await call('confirm', at(first))).data;
    expect((await call('remove', at(confirmed))).status).toBe(200);
    // The event of the confirmation comes late, twice; then the page is listed again.
    await run(a, event);
    await run(a, event);
    // Neither version of a removed page is there.
    for (const version of [confirmed.version, confirmed.version + 1]) {
      expect((await call('confirm', { id: first.id, expectedVersion: version })).status).toBe(404);
    }
    const again = await added(a, `https://${host}${path}`);
    expect(again).toMatchObject({ id: first.id, state: 'suggested', confirmedAt: null });
    await run(a, event);
    expect((await call('confirm', at(confirmed))).status).toBe(409);
    expect(asked).toEqual([]);

    // Confirmed now: robots.txt and the page, and its redirect to a network ends there.
    expect((await call('confirm', at(again))).status).toBe(200);
    await run(a, event);
    expect(asked).toEqual([`${host}/robots.txt`, host + path]);
    expect(await stateOf(a, first.id)).toMatchObject({
      status: 'failed',
      last_error_code: 'off_site',
    });
    // Asked again it stops at the same place, and the fourth reading of the day is refused.
    const [retry] = await listed();
    expect((await call('confirm', at(retry as Page))).status).toBe(200);
    await run(a, event);
    const [last] = await listed();
    const refused = await call('confirm', at(last as Page));
    expect([refused.status, refused.raw.includes('knowledge_crawl_limit')]).toEqual([422, true]);
    await run(a, event);
    expect(asked.filter((one) => one.startsWith(NETWORK))).toEqual([]);
    expect(asked).toHaveLength(4);
    // A network is refused at the door.
    const network = await call('add', { url: `https://${NETWORK}/x` });
    expect([network.status, network.raw.includes('knowledge_network_refused')]).toEqual([
      422,
      true,
    ]);
  });
});

describe('K1 our own websites: attacks of tenant A', () => {
  it('TWS11 attack 10: a website this platform made is reached by no way in, and is read again once it is not ours', async () => {
    const path = `/${unique('ours')}`;
    const host = OTHER;
    replies[host + path] = html('<p>Our own words would prove themselves as a fact.</p>');
    const page = await added(a, `https://${host}${path}`);
    vi.stubEnv('SITES_DOMAIN', host);
    try {
      for (const url of [`https://${host}/x`, `https://b.${host.toUpperCase()}./x`]) {
        for (const procedure of ['publicPages', 'sources']) {
          const res = await app
            .as(a.members.admin.session, a.host)
            .call(`knowledge.${procedure}.add`, { url, own: true });
          expect([res.status, JSON.stringify(res.data).includes('own_site')]).toEqual([422, true]);
        }
      }
      const confirmed = await call('confirm', at(page));
      expect(confirmed.raw).toContain('own_site');
      await run(a, { sourceId: page.id });
      await sql(
        a,
        `update tenant.knowledge_sources set status = 'queued', crawl_started_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [page.id],
      );
      await run(a, { sourceId: page.id });
      expect(await stateOf(a, page.id)).toMatchObject({
        status: 'failed',
        last_error_code: 'own_site',
      });
      expect(asked).toEqual([]);
    } finally {
      vi.unstubAllEnvs();
    }
    // The control: the same page is read when the host is somebody's.
    const now = async () => (await listed()).find(({ id }) => id === page.id) as Page;
    const again = await call('confirm', at(await now()));
    expect(again.status, again.raw).toBe(200);
    await run(a, { sourceId: page.id });
    expect(asked).toEqual([`${host}/robots.txt`, host + path]);
    await call('remove', at(await now()));
  });
});

describe('K1 the questions about the business: attacks of tenant A', () => {
  interface Question {
    id: string;
    key: string;
    state: string;
    choices: unknown[];
    version: number;
  }
  async function questions<T = Question>(
    path: 'list' | 'answer',
    input?: unknown,
    w: Workspace = a,
    as: TestSession | null = w.members.admin.session,
  ): Promise<{ status: number; data: T; raw: string }> {
    const res = await app.as(as, w.host).call(`knowledge.questions.${path}`, input);
    return { status: res.status, data: res.data as T, raw: JSON.stringify(res.data) };
  }
  /** Opens a question in the tenant, or opens it again; its version is 1 then. */
  async function opened(w: Workspace, key: string, choices: unknown[] | null = null) {
    await sql(w, `delete from tenant.knowledge_questions where tenant_id = $1::uuid and key = $2`, [
      key,
    ]);
    const id = newId();
    await sql(
      w,
      `insert into tenant.knowledge_questions (tenant_id, id, key, asked_for, choices)
       values ($1::uuid, $2::uuid, $3, 'site', $4::jsonb)`,
      [id, key, choices === null ? null : JSON.stringify(choices)],
    );
    return id;
  }
  /** Everything an answer could leave in the tenant. */
  const left = async (w: Workspace) => [
    await sql(
      w,
      `select to_jsonb(q) as row from tenant.knowledge_questions q
        where tenant_id = $1::uuid order by id`,
    ),
    await sql(w, 'select fields from tenant.knowledge_profile where tenant_id = $1::uuid'),
    await sql(
      w,
      'select id, content from tenant.knowledge_items where tenant_id = $1::uuid order by id',
    ),
    ...(await traces(w)),
  ];

  it('TWS11 attack 7: B’s question id is NOT_FOUND, names nothing of B and changes nothing', async () => {
    const mark = unique('bmark');
    const ids = [
      await opened(b, 'profile.names', [[mark]]),
      await opened(b, 'fact.pricing', [mark]),
    ];
    // The readings of the cases before asked for A's legal details.
    await sql(a, 'delete from tenant.knowledge_questions where tenant_id = $1::uuid');
    const own = await opened(a, 'fact.pricing');
    const [beforeA, beforeB] = [await left(a), await left(b)];
    for (const id of ids) {
      for (const answer of [['Exempel Tak'], 'Exempel Tak', null]) {
        const res = await questions('answer', { id, expectedVersion: 1, answer });
        expect([res.status, res.raw.includes(mark)]).toEqual([404, false]);
      }
    }
    const list = await questions<{ questions: Question[]; open: number }>('list');
    expect(list.data.questions.map(({ id }) => id)).toEqual([own]);
    expect([list.data.open, list.raw.includes(mark)]).toEqual([1, false]);
    expect(await left(a)).toEqual(beforeA);
    expect(await left(b)).toEqual(beforeB);
    // The control: in B the same call answers it.
    const [id] = ids;
    const answered = await questions('answer', { id, expectedVersion: 1, answer: ['Tak'] }, b);
    expect(answered.data).toMatchObject({ id, state: 'answered', version: 2 });
  });

  it('TWS11 attack 8: without customize, a session of A or the feature neither procedure is reached', async () => {
    const id = await opened(a, 'fact.pricing');
    const plainId = await opened(plain, 'fact.pricing');
    const [beforeA, beforePlain] = [await left(a), await left(plain)];
    const input = { id, expectedVersion: 1, answer: 'Från 900 kronor' };
    for (const who of [a.members.sales.session, a.members.viewer.session]) {
      expect((await questions('list', undefined, a, who)).status).toBe(403);
      expect((await questions('answer', input, a, who)).status).toBe(403);
    }
    for (const who of [null, b.members.admin.session]) {
      expect([401, 403, 404]).toContain((await questions('list', undefined, a, who)).status);
      expect([401, 403, 404]).toContain((await questions('answer', input, a, who)).status);
    }
    expect((await questions('list', undefined, plain)).status).toBe(404);
    expect((await questions('answer', { ...input, id: plainId }, plain)).status).toBe(404);
    expect(await left(a)).toEqual(beforeA);
    expect(await left(plain)).toEqual(beforePlain);
  });

  it('TWS11 attack 9: an answer that names an origin, a tenant or another question is only an answer', async () => {
    const [phone, address] = ['+46 8 465 00 47', 'Hemliga gatan 1'];
    const fieldsOfA = async () =>
      (
        await sql<{ fields: Record<string, unknown> }>(
          a,
          'select fields from tenant.knowledge_profile where tenant_id = $1::uuid',
        )
      )[0]?.fields ?? {};
    const before = await fieldsOfA();
    const id = await opened(a, 'profile.phone');
    const beforeB = await left(b);
    const others = {
      from: 'person',
      tenantId: b.tenantId,
      key: 'profile.legalName',
      state: 'open',
      actor: b.members.admin.userId,
    };
    // Not in the place of the answer: the question's field takes a text only.
    for (const answer of [{ value: phone, from: 'person' }, { legalName: phone }, [phone]]) {
      const res = await questions('answer', { id, expectedVersion: 1, answer, ...others });
      expect([400, 422], res.raw).toContain(res.status);
    }
    const res = await questions('answer', { id, expectedVersion: 1, answer: phone, ...others });
    expect(res.data).toMatchObject({ id, key: 'profile.phone', state: 'answered' });
    expect(res.raw).not.toContain(phone);

    const where = await opened(a, 'profile.address');
    const rest = { postalCode: null, city: null, region: null, country: null };
    const given = { lines: [address], ...rest, ...others };
    const second = await questions('answer', { id: where, expectedVersion: 1, answer: given });
    expect(second.status, second.raw).toBe(200);
    // The two fields of the two questions changed, and no other.
    const value = { lines: [address], ...rest };
    expect(await fieldsOfA()).toEqual({
      ...before,
      phone: { value: phone, from: 'answer', url: null, at: expect.any(String) },
      address: { value, from: 'answer', url: null, at: expect.any(String) },
    });
    expect(await left(b)).toEqual(beforeB);

    const said = JSON.stringify([
      await sql(a, 'select detail from tenant.audit_log where tenant_id = $1::uuid'),
      await sql(a, 'select payload from tenant.outbox where tenant_id = $1::uuid'),
    ]);
    expect(said).toContain('profile.address');
    expect(said).not.toMatch(/465 00 47|Hemliga/);
  });
});
