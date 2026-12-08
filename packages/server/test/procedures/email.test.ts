// `emailDomains.*` through the tenant API (T09CS07, design part 9, 4.4): the feature
// `email.domains` (off: NOT_FOUND, like an unknown path), the grant `customize` (a viewer gets
// FORBIDDEN), and each answer the procedures give: the item, `VALIDATION` with its code on path
// `domain`, `CONFLICT` `domain_taken`, `NOT_FOUND` for a domain the tenant does not hold. The
// provider is the fake (no RESEND_API_KEY) except where a provider error is wanted.
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { appDomain } from '../../src/domain.ts';
import { testApp } from '../../src/testing.ts';
import { setLimits } from '../email/tenant-support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

interface DomainOut {
  domain: string;
  status: 'pending' | 'verified' | 'failed';
  records: { type: string; name: string; value: string; status: string }[];
  dmarc: string | null;
  verifiedAt: string | null;
  checkedAt: string | null;
  failedSince: string | null;
}

const app = testApp();
let a: Workspace;
let b: Workspace;
/** A tenant that never gets the feature. */
let plain: Workspace;
/** A trial: limit `email.external` 0. */
let trial: Workspace;
/** A tenant that may hold one domain. */
let small: Workspace;

async function grant(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'email.domains',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"email.domains": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"email.domains": true}'::jsonb`,
      [tenantId],
    );
  });
}

const domain = (label = 'mail') => `${unique(label)}.example.test`;
const admin = (w: Workspace) => app.as(w.members.admin.session, w.host);
const call = <T>(w: Workspace, procedure: string, input?: unknown) =>
  answer<T>(admin(w).call(procedure, input));
const add = (w: Workspace, name: string) =>
  call<DomainOut>(w, 'emailDomains.add', { domain: name });
const check = (w: Workspace, name: string) =>
  call<DomainOut>(w, 'emailDomains.check', { domain: name });
const remove = (w: Workspace, name: string) => call(w, 'emailDomains.remove', { domain: name });
const list = async (w: Workspace) =>
  (await call<{ items: DomainOut[]; limit: number }>(w, 'emailDomains.list')).data;
const issue = (code: string) => ({ data: { issues: [{ path: 'domain', code }] } });

const savedEnv = { key: process.env.RESEND_API_KEY, verified: process.env.EMAIL_FAKE_VERIFIED };

beforeAll(async () => {
  delete process.env.RESEND_API_KEY;
  a = await crmWorkspace();
  b = await crmWorkspace();
  plain = await crmWorkspace(await seedPlan(['core', 'builder']));
  trial = await crmWorkspace();
  small = await crmWorkspace();
  for (const w of [a, b, trial, small]) await grant(w.tenantId);
  await setLimits(trial.tenantId, { 'email.external': 0 });
  await setLimits(small.tenantId, { 'email.domains_max': 1 });
}, 240_000);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const [name, value] of [
    ['RESEND_API_KEY', savedEnv.key],
    ['EMAIL_FAKE_VERIFIED', savedEnv.verified],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  delete process.env.RESEND_API_KEY;
});
afterAll(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.email_domains where tenant_id = any($1::uuid[])', [
      [a, b, plain, trial, small].filter(Boolean).map((w) => w.tenantId),
    ]),
  );
});

describe('who may use the procedures', () => {
  it('answers NOT_FOUND for a tenant without the feature, like an unknown path', async () => {
    const name = domain();
    for (const [path, input] of [
      ['emailDomains.list', undefined],
      ['emailDomains.add', { domain: name }],
      ['emailDomains.check', { domain: name }],
      ['emailDomains.remove', { domain: name }],
    ] as const) {
      expect((await call(plain, path, input)).status, path).toBe(404);
    }
  });

  it('needs the grant customize: a viewer is refused', async () => {
    const viewer = app.as(a.members.viewer.session, a.host);
    const name = domain();
    for (const [path, input] of [
      ['emailDomains.list', undefined],
      ['emailDomains.add', { domain: name }],
      ['emailDomains.check', { domain: name }],
      ['emailDomains.remove', { domain: name }],
    ] as const) {
      expect((await viewer.call(path, input)).status, path).toBe(403);
    }
    expect((await list(a)).items.map((d) => d.domain)).not.toContain(name);
  });

  it('needs a session', async () => {
    expect((await app.as(null, a.host).call('emailDomains.list')).status).toBe(401);
  });
});

describe('add, check, list, remove', () => {
  it('adds a pending domain with its records, verifies it, lists it and removes it', async () => {
    const name = domain();
    const added = await add(a, name);
    expect(added.status).toBe(200);
    expect(added.data).toMatchObject({
      domain: name,
      status: 'pending',
      dmarc: null,
      verifiedAt: null,
      checkedAt: null,
      failedSince: null,
    });
    expect(added.data.records.length).toBeGreaterThan(0);
    const listed = await list(a);
    expect(listed.items).toContainEqual(added.data);
    expect(listed.limit).toBe(5);

    const early = await check(a, name);
    expect(early.status).toBe(200);
    expect(early.data).toMatchObject({ domain: name, status: 'pending', dmarc: 'missing' });

    process.env.EMAIL_FAKE_VERIFIED = name;
    const done = await check(a, name);
    expect(done.data).toMatchObject({ domain: name, status: 'verified', dmarc: 'missing' });
    expect(done.data.verifiedAt).not.toBeNull();

    const removed = await remove(a, name);
    expect(removed).toEqual({ status: 200, data: { ok: true } });
    expect((await list(a)).items.map((d) => d.domain)).not.toContain(name);
  });

  it('answers NOT_FOUND for a domain the tenant does not hold', async () => {
    const theirs = domain();
    expect((await add(b, theirs)).status).toBe(200);
    for (const name of [theirs, domain(), 'not a domain']) {
      expect((await check(a, name)).status, name).toBe(404);
      expect((await remove(a, name)).status, name).toBe(404);
    }
    expect((await list(b)).items.map((d) => d.domain)).toContain(theirs);
    expect((await remove(b, theirs)).status).toBe(200);
  });
});

describe('each refusal', () => {
  it('invalid_domain', async () => {
    for (const name of ['', 'not a domain', 'localhost', 'a..example.test']) {
      const r = await add(a, name);
      expect(r.status, name).toBe(422);
      expect(r.data, name).toMatchObject(issue('invalid_domain'));
    }
  });

  it("reserved_domain: the platform's own domain and the names under it", async () => {
    for (const name of [appDomain(), `mail.${appDomain()}`, `MAIL.${appDomain()}.`]) {
      const r = await add(a, name);
      expect(r.status, name).toBe(422);
      expect(r.data, name).toMatchObject(issue('reserved_domain'));
    }
  });

  it('trial_no_domain', async () => {
    const r = await add(trial, domain());
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject(issue('trial_no_domain'));
    expect((await list(trial)).items).toEqual([]);
  });

  it('too_many_domains', async () => {
    expect((await add(small, domain())).status).toBe(200);
    const r = await add(small, domain());
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject(issue('too_many_domains'));
    expect((await list(small)).items).toHaveLength(1);
  });

  it('CONFLICT domain_taken', async () => {
    const name = domain();
    expect((await add(a, name)).status).toBe(200);
    for (const w of [b, a]) {
      const r = await add(w, name);
      expect(r.status).toBe(409);
      expect(r.data).toMatchObject({ data: { reason: 'domain_taken' } });
    }
    expect((await remove(a, name)).status).toBe(200);
  });

  it('provider_error: the provider refused, and nothing is kept', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const realFetch = globalThis.fetch;
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith('https://api.resend.com/')) return realFetch(input, init);
      asked.push(url);
      return new Response('{"message":"down"}', { status: 500 });
    });
    process.env.RESEND_API_KEY = 're_test_not_a_real_key';
    const name = domain();
    const r = await add(a, name);
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject(issue('provider_error'));
    expect(asked).toEqual(['https://api.resend.com/domains']);
    delete process.env.RESEND_API_KEY;
    expect((await list(a)).items.map((d) => d.domain)).not.toContain(name);
  });

  it('rate_limited: the 21st check of a domain within an hour', async () => {
    const name = domain();
    expect((await add(a, name)).status).toBe(200);
    for (let i = 0; i < 20; i++) expect((await check(a, name)).status).toBe(200);
    const r = await check(a, name);
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject(issue('rate_limited'));
    expect((await remove(a, name)).status).toBe(200);
  }, 60_000);
});
