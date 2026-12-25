// `emailOps.*` of the staff API (T09CS11, design part 9, 4.4 "Staff"): the sending domains of every
// tenant with the tenant's name, the filter, the paging, the counts; pause and resume with their
// staff audit rows; a paused tenant's external mail is refused until it is resumed; `support` reads
// but cannot pause or resume; no answer carries a message or an address.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { sendEmail } from '@erp/server/adapters';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';
import { staffAuditRows } from './overrides/support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const staff = staffApp();
const RUN = newId().replaceAll('-', '').slice(-10);

interface DomainsAnswer {
  items: {
    domain: string;
    tenantId: string;
    tenantName: string;
    status: string;
    dmarc: string | null;
    createdAt: string;
    verifiedAt: string | null;
    checkedAt: string | null;
    failedSince: string | null;
  }[];
  nextCursor: string | null;
  total: number;
  byStatus: { pending: number; verified: number; failed: number };
}
interface PausedAnswer {
  items: { tenantId: string; tenantName: string; pausedAt: string; pausedReason: string }[];
}

let owner: StaffTestSession;
let support: StaffTestSession;
let a: { tenantId: string; subdomain: string };
let b: { tenantId: string; subdomain: string };
const tenants: string[] = [];

const call = (name: string, input: unknown, as = owner) => staff.call(name, input, as.cookie);
const domainsOf = async (input: unknown = {}, as = owner): Promise<DomainsAnswer> => {
  const res = await call('emailOps.domains', input, as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as DomainsAnswer;
};
const pausedList = async (as = owner): Promise<PausedAnswer['items']> => {
  const res = await call('emailOps.paused', {}, as);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as PausedAnswer).items;
};
/** Every page of the list, in order. */
async function allDomains(status?: string): Promise<DomainsAnswer['items']> {
  const out: DomainsAnswer['items'] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 200; page++) {
    const answer = await domainsOf({
      ...(status ? { status } : {}),
      ...(cursor ? { cursor } : {}),
    });
    out.push(...answer.items);
    if (!answer.nextCursor) return out;
    cursor = answer.nextCursor;
  }
  throw new Error('the domain list did not end');
}

async function tenant(label: string) {
  const subdomain = `eo${label}${RUN}`.toLowerCase();
  const t = await seedTenant({
    subdomain,
    plan: 'email-ops-test',
    users: [`owner-${subdomain}@example.test`],
  });
  tenants.push(t.tenantId);
  return { tenantId: t.tenantId, subdomain };
}

const domainName = (label: string) => `${label}-${RUN}.example.test`;

beforeAll(async () => {
  owner = await signInStaff('owner');
  support = await signInStaff('support');
  [a, b] = await Promise.all([tenant('a'), tenant('b')]);
  const api = platformApi('admin');
  await api.email_domain_add(a.tenantId, domainName('alpha'), 'fake');
  await api.email_domain_add(b.tenantId, domainName('beta'), 'fake');
  await api.email_domain_set(b.tenantId, domainName('beta'), {
    status: 'verified',
    verifiedAt: new Date('2026-01-02T03:04:05Z'),
    dmarc: 'reject',
  });
  await api.email_domain_add(b.tenantId, domainName('gamma'), 'fake');
  await api.email_domain_set(b.tenantId, domainName('gamma'), {
    status: 'failed',
    failedSince: new Date('2026-02-03T00:00:00Z'),
  });
}, 60_000);

afterAll(async () => {
  await withConn('migrator', 'platform', async (c) => {
    for (const id of tenants) {
      for (const table of ['email_sends', 'email_domains', 'email_tenant_state']) {
        await c.query(`delete from platform.${table} where tenant_id = $1::uuid`, [id]);
      }
    }
  });
  for (const id of tenants) await purgeTenant(id);
});

describe('emailOps.domains', () => {
  it('lists the domains of every tenant with the tenant name, ordered by domain', async () => {
    const mine = (await allDomains()).filter((d) => d.domain.endsWith(`-${RUN}.example.test`));
    expect(mine.map((d) => d.domain)).toEqual([
      domainName('alpha'),
      domainName('beta'),
      domainName('gamma'),
    ]);
    const [alpha, beta, gamma] = mine;
    expect(alpha).toMatchObject({
      tenantId: a.tenantId,
      tenantName: `Test ${a.subdomain}`,
      status: 'pending',
      dmarc: null,
      verifiedAt: null,
      failedSince: null,
    });
    expect(Number.isNaN(Date.parse(alpha?.createdAt ?? ''))).toBe(false);
    expect(beta).toMatchObject({
      tenantId: b.tenantId,
      tenantName: `Test ${b.subdomain}`,
      status: 'verified',
      dmarc: 'reject',
      verifiedAt: '2026-01-02T03:04:05.000Z',
    });
    expect(gamma).toMatchObject({ status: 'failed', failedSince: '2026-02-03T00:00:00.000Z' });
  });

  it('filters by status and counts by status', async () => {
    for (const status of ['pending', 'verified', 'failed'] as const) {
      const rows = await allDomains(status);
      expect(rows.every((d) => d.status === status)).toBe(true);
      expect(rows.some((d) => d.domain.endsWith(`-${RUN}.example.test`))).toBe(true);
    }
    expect((await allDomains('verified')).map((d) => d.domain)).toContain(domainName('beta'));
    expect((await allDomains('failed')).map((d) => d.domain)).not.toContain(domainName('beta'));

    // Other test files add and remove domains in this database meanwhile: the filtered answer is
    // compared with an unfiltered one only when the counts stood still around it.
    let all = await domainsOf();
    let verified = await domainsOf({ status: 'verified' });
    let after = await domainsOf();
    for (
      let i = 0;
      i < 20 && JSON.stringify(after.byStatus) !== JSON.stringify(all.byStatus);
      i++
    ) {
      all = after;
      verified = await domainsOf({ status: 'verified' });
      after = await domainsOf();
    }
    expect(after.byStatus).toEqual(all.byStatus);
    expect(all.total).toBe(all.byStatus.pending + all.byStatus.verified + all.byStatus.failed);
    expect(all.byStatus.pending).toBeGreaterThanOrEqual(1);
    expect(all.byStatus.verified).toBeGreaterThanOrEqual(1);
    expect(all.byStatus.failed).toBeGreaterThanOrEqual(1);
    expect(verified.total).toBe(verified.byStatus.verified);
    expect(verified.byStatus).toEqual(all.byStatus);
  });

  it('pages by cursor without a gap or a repeat', async () => {
    const extra = Array.from(
      { length: 60 },
      (_, i) => `page${String(i).padStart(2, '0')}-${RUN}.example.test`,
    );
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.email_domains (domain, tenant_id, provider)
         select unnest($1::text[]), $2::uuid, 'fake'`,
        [extra, a.tenantId],
      ),
    );
    const first = await domainsOf();
    expect(first.items.length).toBe(50);
    expect(first.nextCursor).not.toBeNull();
    const rows = await allDomains();
    const names = rows.map((d) => d.domain);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toEqual([...names].sort());
    expect(names.filter((n) => n.startsWith('page'))).toEqual(
      extra.filter((n) => names.includes(n)),
    );
    expect(
      names.filter((n) => n.startsWith('page') && n.endsWith(`-${RUN}.example.test`)).length,
    ).toBe(60);
    expect((await domainsOf()).total).toBeGreaterThanOrEqual(63);
  });

  it('refuses a malformed cursor and an unknown status', async () => {
    const bad = await call('emailOps.domains', { cursor: '***' });
    expect(bad.status).toBe(422);
    // Well-formed base64url of text no domain holds: a NUL byte, upper case, an over-long name.
    for (const text of ['\u0000', 'a\u0000b.example.test', 'UPPER.example.test', 'a'.repeat(254)]) {
      const cursor = Buffer.from(text, 'utf8').toString('base64url');
      const res = await call('emailOps.domains', { cursor });
      expect(res.status, JSON.stringify(text.slice(0, 20))).toBe(422);
      expect(JSON.stringify(res.data)).toContain('invalid_cursor');
    }
    // A cursor past the last domain is a valid, empty page.
    const past = await domainsOf({
      cursor: Buffer.from('zzzzzzzz.zz', 'utf8').toString('base64url'),
    });
    expect(past.nextCursor).toBeNull();
    const status = await call('emailOps.domains', { status: 'bogus' });
    expect(status.status).toBe(400);
  });

  it('support reads', async () => {
    expect((await call('emailOps.domains', {}, support)).status).toBe(200);
    expect((await call('emailOps.paused', {}, support)).status).toBe(200);
  });
});

describe('pause and resume', () => {
  const sendExternal = async (tenantId: string) => {
    vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-ops-')));
    vi.stubEnv('EMAIL_FROM', 'Platform <platform@example.test>');
    vi.stubEnv('RESEND_API_KEY', undefined);
    return sendEmail({
      to: `to-${newId()}@example.test`,
      subject: 'Hello',
      html: '<p>Hello</p>',
      text: 'Hello',
      tenant: { id: tenantId, audience: 'external', kind: 'workflow' },
    });
  };

  it('pauses a tenant, lists it, refuses its external mail, resumes it, with audit rows', async () => {
    expect((await sendExternal(a.tenantId)).status).toBe('sent');
    expect((await pausedList()).map((p) => p.tenantId)).not.toContain(a.tenantId);

    const paused = await call('emailOps.pause', { tenantId: a.tenantId, reason: 'spam report' });
    expect(paused.status, JSON.stringify(paused.data)).toBe(200);
    expect(paused.data).toEqual({ ok: true });
    const row = (await pausedList()).find((p) => p.tenantId === a.tenantId);
    expect(row).toMatchObject({
      tenantName: `Test ${a.subdomain}`,
      pausedReason: 'staff',
    });
    expect(Number.isNaN(Date.parse(row?.pausedAt ?? ''))).toBe(false);
    expect((await sendExternal(a.tenantId)).status).toBe('paused');

    // A second pause keeps the first.
    expect((await call('emailOps.pause', { tenantId: a.tenantId, reason: 'again' })).status).toBe(
      200,
    );
    expect((await pausedList()).find((p) => p.tenantId === a.tenantId)?.pausedAt).toBe(
      row?.pausedAt,
    );

    // A reason another staff member typed in the same browser: refused, nothing written.
    const others = { tenantId: a.tenantId, reason: 'typed by another', staffId: support.staffId };
    const refused = await call('emailOps.resume', others);
    expect([refused.status, JSON.stringify(refused.data)]).toEqual([
      409,
      expect.stringContaining('other_staff'),
    ]);
    expect((await pausedList()).map((p) => p.tenantId)).toContain(a.tenantId);

    const own = { tenantId: a.tenantId, reason: 'fixed', staffId: owner.staffId };
    const resumed = await call('emailOps.resume', own);
    expect(resumed.status, JSON.stringify(resumed.data)).toBe(200);
    expect((await pausedList()).map((p) => p.tenantId)).not.toContain(a.tenantId);
    expect((await sendExternal(a.tenantId)).status).toBe('sent');
    const [state] = await withConn('migrator', 'platform', (c) =>
      c.query(
        'select paused_at, resumed_at, resumed_by::text as resumed_by from platform.email_tenant_state where tenant_id = $1::uuid',
        [a.tenantId],
      ),
    );
    expect(state?.paused_at).toBeNull();
    expect(state?.resumed_at).not.toBeNull();
    expect(state?.resumed_by).toBe(owner.staffId);

    const audit = await staffAuditRows(owner.staffId, `tenant:${a.tenantId}`);
    expect(audit.map((r) => r.action)).toEqual([
      'emailOps.pause',
      'emailOps.pause',
      'emailOps.resume',
    ]);
    expect(JSON.stringify(audit[0]?.detail)).toContain('spam report');
    expect(JSON.stringify(audit[2]?.detail)).toContain('fixed');
  });

  it('keeps the whole reason in the audit row, however long', async () => {
    // The input summary of an audit row cuts a text at 200 characters; the reason may hold 500.
    const t = await tenant('r');
    const why = `${'long reason '.repeat(40)}end-of-pause`;
    const back = `${'resume reason '.repeat(34)}end-of-resume`;
    expect(why.length).toBeGreaterThan(200);
    expect(why.length).toBeLessThanOrEqual(500);
    expect(back.length).toBeLessThanOrEqual(500);
    expect(
      (await call('emailOps.pause', { tenantId: t.tenantId, reason: `  ${why} ` })).status,
    ).toBe(200);
    expect((await call('emailOps.resume', { tenantId: t.tenantId, reason: back })).status).toBe(
      200,
    );
    const audit = await staffAuditRows(owner.staffId, `tenant:${t.tenantId}`);
    expect(audit.map((r) => r.action)).toEqual(['emailOps.pause', 'emailOps.resume']);
    expect(JSON.parse(String(audit[0]?.detail)).reason).toBe(why);
    expect(JSON.parse(String(audit[1]?.detail)).reason).toBe(back);
  });

  it('pauses a tenant the system paused, and a resumed tenant can be paused again', async () => {
    await platformApi('admin').email_tenant_pause(b.tenantId, 'bounce_rate');
    expect((await pausedList()).find((p) => p.tenantId === b.tenantId)?.pausedReason).toBe(
      'bounce_rate',
    );
    expect(
      (await call('emailOps.resume', { tenantId: b.tenantId, reason: 'checked' })).status,
    ).toBe(200);
    expect((await sendExternal(b.tenantId)).status).toBe('sent');
    expect((await call('emailOps.pause', { tenantId: b.tenantId, reason: 'again' })).status).toBe(
      200,
    );
    expect((await sendExternal(b.tenantId)).status).toBe('paused');
    expect((await call('emailOps.resume', { tenantId: b.tenantId, reason: 'done' })).status).toBe(
      200,
    );
  });

  it('answers NOT_FOUND for an unknown tenant and VALIDATION for bad input, without an audit row', async () => {
    const ghost = newId();
    for (const name of ['emailOps.pause', 'emailOps.resume']) {
      const unknown = await call(name, { tenantId: ghost, reason: 'x' });
      expect(unknown.status, name).toBe(404);
      const badId = await call(name, { tenantId: 'nope', reason: 'x' });
      expect(badId.status, name).toBe(422);
      const empty = await call(name, { tenantId: a.tenantId, reason: '   ' });
      expect(empty.status, name).toBe(422);
      expect(JSON.stringify(empty.data)).toContain('required');
      const long = await call(name, { tenantId: a.tenantId, reason: 'x'.repeat(501) });
      expect(long.status, name).toBe(422);
    }
    expect(await staffAuditRows(owner.staffId, `tenant:${ghost}`)).toEqual([]);
    expect((await staffAuditRows(owner.staffId, `tenant:${a.tenantId}`)).length).toBe(3);
  });

  it('support cannot pause or resume, and leaves no state or audit row', async () => {
    for (const name of ['emailOps.pause', 'emailOps.resume']) {
      const res = await call(name, { tenantId: a.tenantId, reason: 'nope' }, support);
      expect(res.status, name).toBe(403);
    }
    expect((await pausedList()).map((p) => p.tenantId)).not.toContain(a.tenantId);
    expect(await staffAuditRows(support.staffId, `tenant:${a.tenantId}`)).toEqual([]);
  });

  it('reads leave no audit row and answer no message or address', async () => {
    await call('emailOps.pause', { tenantId: b.tenantId, reason: 'look' });
    const text = JSON.stringify([await domainsOf(), await pausedList()]);
    expect(text).not.toContain('@example.test');
    expect(text).not.toContain('Hello');
    await call('emailOps.resume', { tenantId: b.tenantId, reason: 'done' });
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select action from platform.staff_audit where staff_id = $1
            and action in ('emailOps.domains', 'emailOps.paused')`,
        [owner.staffId],
      ),
    );
    expect(rows).toEqual([]);
  });
});
