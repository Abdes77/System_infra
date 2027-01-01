// `emailDomains.*` through the tenant API (T09CS07, design part 9, 4.4): the feature
// `email.domains` (off: NOT_FOUND, like an unknown path), the grant `customize` (a viewer gets
// FORBIDDEN), and each answer the procedures give: the item, `VALIDATION` with its code on path
// `domain`, `CONFLICT` `domain_taken`, `NOT_FOUND` for a domain the tenant does not hold. The
// provider is the fake (no RESEND_API_KEY) except where a provider error is wanted.
import { contract, type ProcedureMeta } from '@erp/api-contract';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { appDomain } from '../../src/domain.ts';
import { addressHash } from '../../src/email/hash.ts';
import { testApp } from '../../src/testing.ts';
import { inTenant, setLimits, suppress } from '../email/tenant-support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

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
  vi.stubEnv('RESEND_API_KEY', undefined);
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
    vi.stubEnv(name, value);
  }
  vi.stubEnv('RESEND_API_KEY', undefined);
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

    vi.stubEnv('EMAIL_FAKE_VERIFIED', name);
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
    vi.stubEnv('RESEND_API_KEY', 're_test_not_a_real_key');
    const name = domain();
    const r = await add(a, name);
    expect(r.status).toBe(422);
    expect(r.data).toMatchObject(issue('provider_error'));
    expect(asked).toEqual(['https://api.resend.com/domains']);
    vi.stubEnv('RESEND_API_KEY', undefined);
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

// `emailLog.list` and `emailSuppressions.*` (T09CS08).
interface LogItem {
  id: string;
  createdAt: string;
  kind: string;
  audience: string;
  recipient: string;
  sender: string | null;
  via: string | null;
  status: string;
  statusAt: string;
  errorCode: string | null;
  ref: { kind: string | null; id: string | null } | null;
}
interface LogPage {
  items: LogItem[];
  nextCursor: string | null;
}
const logList = (w: Workspace, input?: unknown) => call<LogPage>(w, 'emailLog.list', input ?? {});

interface Seed {
  id: string;
  recipient: string;
  status?: string;
  kind?: string;
  /** The time, as SQL text, e.g. `'2030-01-01 00:00:00.000123+00'`. */
  at: string;
  refKind?: string;
}

/** Writes message rows of the workspace with the given times. */
async function seedLog(w: Workspace, rows: Seed[]): Promise<void> {
  await inTenant(
    w.tenantId,
    async (q) => {
      for (const r of rows) {
        await q(
          `insert into tenant.email_messages
             (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash, status,
              created_at, status_at, ref_kind, ref_id, sender, via, error_code)
           values ($1::uuid, $2::uuid, $3, $4, 'external', $5, $6, $7, $8::timestamptz,
                   $8::timestamptz, $9, $10, 'hello@own.example.test', 'own', $11)`,
          [
            w.tenantId,
            r.id,
            `key-${r.id}`,
            r.kind ?? 'workflow',
            r.recipient,
            addressHash(w.tenantId, r.recipient),
            r.status ?? 'delivered',
            r.at,
            r.refKind ?? null,
            r.refKind ? 'deal-7' : null,
            r.status === 'failed' ? 'provider_500' : null,
          ],
        );
      }
    },
    true,
  );
}

/** Ids that sort in a known order: `00000000-0000-4000-8000-0000000000NN`. */
const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('emailLog and emailSuppressions: who may use them', () => {
  it('answer NOT_FOUND without the feature and FORBIDDEN without the grant', async () => {
    const viewer = app.as(a.members.viewer.session, a.host);
    for (const [path, input] of [
      ['emailLog.list', {}],
      ['emailSuppressions.check', { address: 'x@example.test' }],
      ['emailSuppressions.remove', { address: 'x@example.test' }],
    ] as const) {
      expect((await call(plain, path, input)).status, path).toBe(404);
      expect((await viewer.call(path, input)).status, path).toBe(403);
    }
    expect((await app.as(null, a.host).call('emailLog.list', {})).status).toBe(401);
  });
});

describe('emailLog.list', () => {
  it("lists newest first with every member, filters, and never another tenant's rows", async () => {
    const w = await crmWorkspace();
    await grant(w.tenantId);
    const other = await crmWorkspace();
    await grant(other.tenantId);
    await seedLog(w, [
      {
        id: uid(1),
        recipient: 'Ann@Example.test',
        at: '2030-01-01 10:00:00+00',
        kind: 'invitation',
      },
      { id: uid(2), recipient: 'bob@example.test', at: '2030-01-01 11:00:00+00', status: 'failed' },
      { id: uid(3), recipient: 'ann@example.test', at: '2030-01-01 12:00:00+00', refKind: 'deal' },
      { id: uid(4), recipient: 'cy@example.test', at: '2030-01-01 13:00:00+00', status: 'bounced' },
    ]);
    await seedLog(other, [
      { id: uid(9), recipient: 'ann@example.test', at: '2030-01-02 00:00:00+00' },
    ]);

    const all = (await logList(w)).data;
    expect(all.nextCursor).toBeNull();
    expect(all.items.map((i) => i.id)).toEqual([uid(4), uid(3), uid(2), uid(1)]);
    expect(all.items[1]).toEqual({
      id: uid(3),
      createdAt: '2030-01-01T12:00:00.000Z',
      kind: 'workflow',
      audience: 'external',
      recipient: 'ann@example.test',
      sender: 'hello@own.example.test',
      via: 'own',
      status: 'delivered',
      statusAt: '2030-01-01T12:00:00.000Z',
      errorCode: null,
      ref: { kind: 'deal', id: 'deal-7' },
    });
    expect(all.items[2]).toMatchObject({ status: 'failed', errorCode: 'provider_500', ref: null });

    const ids = async (input: unknown) => (await logList(w, input)).data.items.map((i) => i.id);
    expect(await ids({ status: 'failed' })).toEqual([uid(2)]);
    expect(await ids({ kind: 'invitation' })).toEqual([uid(1)]);
    expect(await ids({ status: 'delivered', kind: 'workflow' })).toEqual([uid(3)]);
    // The recipient is exact: the fingerprint ignores case and outer spaces, not part of a name.
    expect(await ids({ recipient: ' ANN@example.test ' })).toEqual([uid(3), uid(1)]);
    expect(await ids({ recipient: 'ann@example' })).toEqual([]);
    expect(await ids({ recipient: 'nobody@example.test' })).toEqual([]);
    expect((await logList(other)).data.items.map((i) => i.id)).toEqual([uid(9)]);
  });

  it('pages to the end without a repeat, ties by id and microseconds kept', async () => {
    const w = await crmWorkspace();
    await grant(w.tenantId);
    // Two rows share one instant, three differ by single microseconds, one is older.
    await seedLog(w, [
      { id: uid(1), recipient: 'a@example.test', at: '2030-02-01 10:00:00.000001+00' },
      { id: uid(2), recipient: 'a@example.test', at: '2030-02-01 10:00:00.000002+00' },
      { id: uid(3), recipient: 'a@example.test', at: '2030-02-01 10:00:00.000003+00' },
      { id: uid(5), recipient: 'a@example.test', at: '2030-02-01 10:00:00.000003+00' },
      { id: uid(4), recipient: 'a@example.test', at: '2030-02-01 10:00:00.000003+00' },
      { id: uid(6), recipient: 'a@example.test', at: '2030-02-01 09:00:00+00' },
    ]);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = (await logList(w, { limit: 2, ...(cursor ? { cursor } : {}) })).data;
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual([uid(3), uid(4), uid(5), uid(2), uid(1), uid(6)]);
    expect(new Set(seen).size).toBe(seen.length);
    // The last page reports no cursor even when it is exactly full.
    expect((await logList(w, { limit: 6 })).data.nextCursor).toBeNull();
  });

  it('defaults to 50 rows and takes at most 100', async () => {
    const w = await crmWorkspace();
    await grant(w.tenantId);
    await inTenant(
      w.tenantId,
      (q) =>
        q(
          `insert into tenant.email_messages
             (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash, status)
           select $1::uuid, gen_random_uuid(), 'k' || n, 'workflow', 'external', 'x@example.test',
                  'h', 'sent'
             from generate_series(1, 120) n`,
          [w.tenantId],
        ),
      true,
    );
    expect((await logList(w)).data.items).toHaveLength(50);
    expect((await logList(w, { limit: 100 })).data.items).toHaveLength(100);
    for (const limit of [0, 101, 1.5]) {
      expect((await logList(w, { limit })).status, String(limit)).toBe(400);
    }
    expect((await logList(w, { status: 'nonsense' })).status).toBe(400);
  });

  it('refuses a malformed cursor with invalid_cursor on the path cursor', async () => {
    const forged = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
    for (const cursor of [
      'x',
      '!!!',
      forged('nope'),
      forged([1, 2]),
      forged(['2030-01-01', uid(1)]),
      forged(['2030-01-01T00:00:00.000000Z', 'not-a-uuid']),
    ]) {
      const r = await logList(a, { cursor });
      expect(r.status, cursor).toBe(422);
      expect(r.data, cursor).toMatchObject({
        data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] },
      });
    }
  });
});

describe('emailSuppressions', () => {
  const who = (label: string) => `${label}-${unique('s')}@example.test`;
  const auditRows = (w: Workspace, hash: string) =>
    inTenant(w.tenantId, async (q) => ({
      audit: await q(
        `select action, object_kind, object_id, detail::text as detail
           from tenant.audit_log where tenant_id = $1::uuid and object_id = $2`,
        [w.tenantId, hash],
      ),
      events: await q(
        `select topic, payload::text as payload from tenant.outbox
          where tenant_id = $1::uuid and topic = 'email_suppression.remove'`,
        [w.tenantId],
      ),
    }));

  it('checks, removes and checks again; the audit row holds the fingerprint, no address', async () => {
    const w = await crmWorkspace();
    await grant(w.tenantId);
    const address = who('blocked');
    const hash = addressHash(w.tenantId, address);
    const check = (input: string) =>
      call<{ suppressed: boolean; reason: string | null; at: string | null }>(
        w,
        'emailSuppressions.check',
        { address: input },
      );
    expect((await check(address)).data).toEqual({ suppressed: false, reason: null, at: null });

    await suppress(w.tenantId, address);
    const found = (await check(`  ${address.toUpperCase()} `)).data;
    expect(found).toMatchObject({ suppressed: true, reason: 'manual' });
    expect(Date.parse(found.at ?? '')).not.toBeNaN();

    const removed = await call(w, 'emailSuppressions.remove', { address: ` ${address} ` });
    expect(removed).toEqual({ status: 200, data: { ok: true } });
    expect((await check(address)).data).toEqual({ suppressed: false, reason: null, at: null });

    const { audit, events } = await auditRows(w, hash);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: 'email_suppression.remove', object_id: hash });
    const written = JSON.stringify([audit, events]).toLowerCase();
    expect(written).not.toContain(address.toLowerCase());
    expect(written).not.toContain('@');
    expect(events).toHaveLength(1);

    // Nothing left to lift: ok false and no new audit row.
    expect((await call(w, 'emailSuppressions.remove', { address })).data).toEqual({ ok: false });
    expect((await auditRows(w, hash)).audit).toHaveLength(1);
  });

  it('lifts a suppression once when two removes arrive together (review)', async () => {
    const w = await crmWorkspace();
    await grant(w.tenantId);
    const address = who('twice');
    const hash = addressHash(w.tenantId, address);
    await suppress(w.tenantId, address);
    const answers = await Promise.all([
      call<{ ok: boolean }>(w, 'emailSuppressions.remove', { address }),
      call<{ ok: boolean }>(w, 'emailSuppressions.remove', { address }),
    ]);
    expect(answers.map((a) => a.data.ok).sort()).toEqual([false, true]);
    const { audit, events } = await auditRows(w, hash);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.detail).toContain('"removed": 1');
    expect(events).toHaveLength(1);
  });

  it('keeps suppressions apart per workspace', async () => {
    const w = await crmWorkspace();
    await grant(w.tenantId);
    const address = who('shared');
    await suppress(a.tenantId, address);
    const mine = await call<{ suppressed: boolean }>(w, 'emailSuppressions.check', { address });
    expect(mine.data.suppressed).toBe(false);
    expect((await call(w, 'emailSuppressions.remove', { address })).data).toEqual({ ok: false });
    const theirs = await call<{ suppressed: boolean }>(a, 'emailSuppressions.check', { address });
    expect(theirs.data.suppressed).toBe(true);
  });

  it('refuses a text that is no single address with invalid_address on the path address', async () => {
    for (const address of [
      '',
      '   ',
      'no-at-sign',
      'a@b@c',
      'two words@example.test',
      '<a@b.test>',
    ]) {
      for (const path of ['emailSuppressions.check', 'emailSuppressions.remove']) {
        const r = await call(a, path, { address });
        expect(r.status, `${path} ${address}`).toBe(422);
        expect(r.data).toMatchObject({
          data: { issues: [{ path: 'address', code: 'invalid_address' }] },
        });
      }
    }
  });
});

describe('every email procedure names the feature and the grant (T09CS13)', () => {
  it('the five email groups: feature email.domains, scope tenant, grant customize', () => {
    const groups = Object.entries(contract).filter(([name]) => name.startsWith('email'));
    expect(groups.map(([name]) => name).sort()).toEqual([
      'emailDomains',
      'emailLog',
      'emailSenders',
      'emailSettings',
      'emailSuppressions',
    ]);
    const metas = groups.flatMap(([group, procedures]) =>
      Object.entries(procedures as Record<string, { '~orpc': { meta: ProcedureMeta } }>).map(
        ([name, p]) => [`${group}.${name}`, p['~orpc'].meta] as const,
      ),
    );
    expect(metas).toHaveLength(14);
    // T01A's read-only stage: the five readers are `read`, every other procedure `change`.
    const reads = [
      'emailDomains.list',
      'emailLog.list',
      'emailSenders.list',
      'emailSettings.get',
      'emailSuppressions.check',
    ];
    for (const [path, meta] of metas) {
      expect(meta, path).toEqual({
        feature: 'email.domains',
        scope: 'tenant',
        grant: 'customize',
        effect: reads.includes(path) ? 'read' : 'change',
      });
    }
  });
});

describe('staff email procedures stay in the staff contract (T09CS13)', () => {
  it('the tenant contract has no emailOps group and no pause or resume but those of scheduled imports, webhook endpoints, the own subscription and websites', () => {
    expect(Object.keys(contract)).not.toContain('emailOps');
    const named = Object.entries(contract).flatMap(([group, procedures]) =>
      Object.keys(procedures as object)
        .filter((name) => ['pause', 'resume'].includes(name))
        .map((name) => `${group}.${name}`),
    );
    // `importSchedules` (docs/design/part-09.md 4.6) stops a workspace's own schedules, no e-mail;
    // `webhooks.resume` starts its own webhook endpoint again, no mail (T09ES04); `billing.resume` takes a
    // workspace's own cancellation back (TUI26S03): nothing of what staff do about its e-mail;
    // `sites.pause` and `sites.resume` take a workspace's own website off the net and put it back,
    // no mail (TWS1S09).
    expect(named.sort()).toEqual([
      'billing.resume',
      'importSchedules.pause',
      'importSchedules.resume',
      'sites.pause',
      'sites.resume',
      'webhooks.resume',
    ]);
    expect(contract.billing.resume['~orpc'].meta).toMatchObject({ feature: 'core' });
    expect(contract.webhooks.resume['~orpc'].meta).toMatchObject({ feature: 'webhooks.core' });
    expect(contract.sites.pause['~orpc'].meta).toMatchObject({ feature: 'sites.core' });
    expect(contract.sites.resume['~orpc'].meta).toMatchObject({ feature: 'sites.core' });
  });
});
