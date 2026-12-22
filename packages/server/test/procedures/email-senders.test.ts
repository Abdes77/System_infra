// `emailSenders.*` and `emailSettings.*` through the tenant API (T09CS16, design part 9, 2.25 and
// 4.4): the sender rules (a verified domain of the tenant, one address once, one default, update
// and remove), the settings with their version, the counts of `get` against planted
// `email_messages` rows, and the test message (ten an hour per caller, from the verified default
// sender into the fake inbox). The provider is the fake.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { testApp } from '../../src/testing.ts';
import { inTenant, setLimits } from '../email/tenant-support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

interface SenderOut {
  id: string;
  address: string;
  displayName: string;
  replyTo: string | null;
  isDefault: boolean;
  domainStatus: string;
}
interface SettingsOut {
  replyTo: string | null;
  alertEmail: string | null;
  paused: { at: string; reason: string } | null;
  today: { external: number; limit: number };
  held30d: number;
  limited30d: number;
  version: number;
}

const app = testApp();
let a: Workspace;
let b: Workspace;
let plain: Workspace;
/** The verified and the pending domain of A, and a verified domain of B. */
let verified: string;
let pending: string;
let theirs: string;

const grantFeature = async (tenantId: string): Promise<void> => {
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
};

const admin = (w: Workspace) => app.as(w.members.admin.session, w.host);
const call = <T>(w: Workspace, procedure: string, input?: unknown) =>
  answer<T>(admin(w).call(procedure, input));
const issue = (path: string, code: string) => ({ data: { issues: [{ path, code }] } });
const domain = (label = 'mail') => `${unique(label)}.example.test`;

const create = (w: Workspace, input: Record<string, unknown>) =>
  call<{ id: string }>(w, 'emailSenders.create', {
    id: newId(),
    displayName: 'Invoices',
    ...input,
  });
/** The tenant mail the fake inbox holds for an address (sign-in codes are platform mail). */
const tenantMail = async (w: Workspace, to: string) =>
  (await readFakeInbox(to)).filter((m) => m.tenantId === w.tenantId);
const senders = async (w: Workspace) =>
  (await call<{ items: SenderOut[] }>(w, 'emailSenders.list')).data.items;
const settings = async (w: Workspace) => (await call<SettingsOut>(w, 'emailSettings.get')).data;

/** Adds a domain to the workspace and checks it; it is verified when `EMAIL_FAKE_VERIFIED` lists it. */
async function addDomain(w: Workspace, name: string, isVerified: boolean): Promise<void> {
  if (isVerified) {
    vi.stubEnv(
      'EMAIL_FAKE_VERIFIED',
      [process.env.EMAIL_FAKE_VERIFIED, name].filter(Boolean).join(','),
    );
  }
  expect((await call(w, 'emailDomains.add', { domain: name })).status).toBe(200);
  const checked = await call<{ status: string }>(w, 'emailDomains.check', { domain: name });
  expect(checked.data.status).toBe(isVerified ? 'verified' : 'pending');
}

const savedEnv = {
  key: process.env.RESEND_API_KEY,
  verified: process.env.EMAIL_FAKE_VERIFIED,
  inbox: process.env.FAKE_INBOX_DIR,
  from: process.env.EMAIL_FROM,
  fallback: process.env.FALLBACK_EMAIL_DOMAIN,
};

/** Plants a message row of the tenant. */
const plant = (
  w: Workspace,
  row: {
    status: string;
    audience?: string;
    ageDays?: number;
    ageHours?: number;
    kind?: string;
    ref?: string;
  },
) =>
  inTenant(
    w.tenantId,
    (q) =>
      q(
        `insert into tenant.email_messages
           (tenant_id, id, idempotency_key, kind, audience, ref_kind, ref_id, recipient,
            recipient_hash, status, created_at)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, 'planted@example.test', 'h', $8,
                 now() - make_interval(days => $9::int, hours => $10::int))`,
        [
          w.tenantId,
          newId(),
          newId(),
          row.kind ?? 'planted',
          row.audience ?? 'external',
          row.ref ? 'user' : null,
          row.ref ?? null,
          row.status,
          row.ageDays ?? 0,
          row.ageHours ?? 0,
        ],
      ),
    true,
  );

beforeAll(async () => {
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('EMAIL_FROM', 'Platform <platform@example.test>');
  vi.stubEnv('FALLBACK_EMAIL_DOMAIN', undefined);
  vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-senders-')));
  a = await crmWorkspace();
  b = await crmWorkspace();
  plain = await crmWorkspace(await seedPlan(['core', 'builder']));
  for (const w of [a, b]) await grantFeature(w.tenantId);
  verified = domain('verified');
  pending = domain('pending');
  theirs = domain('theirs');
  await addDomain(a, verified, true);
  await addDomain(a, pending, false);
  await addDomain(b, theirs, true);
}, 240_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  for (const [name, value] of [
    ['RESEND_API_KEY', savedEnv.key],
    ['EMAIL_FAKE_VERIFIED', savedEnv.verified],
    ['FAKE_INBOX_DIR', savedEnv.inbox],
    ['EMAIL_FROM', savedEnv.from],
    ['FALLBACK_EMAIL_DOMAIN', savedEnv.fallback],
  ] as const) {
    vi.stubEnv(name, value);
  }
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.email_domains where tenant_id = any($1::uuid[])', [
      [a, b, plain].filter(Boolean).map((w) => w.tenantId),
    ]),
  );
});

describe('who may use the procedures', () => {
  const calls = [
    ['emailSenders.list', undefined],
    [
      'emailSenders.create',
      { id: newId(), localPart: 'x', domain: 'a.example.test', displayName: 'X' },
    ],
    ['emailSenders.update', { id: newId(), displayName: 'X' }],
    ['emailSenders.remove', { id: newId() }],
    ['emailSettings.get', undefined],
    ['emailSettings.set', { expectedVersion: 0 }],
    ['emailSettings.sendTest', {}],
  ] as const;

  it('answers NOT_FOUND for a tenant without the feature, like an unknown path', async () => {
    for (const [path, input] of calls)
      expect((await call(plain, path, input)).status, path).toBe(404);
  });

  it('needs the grant customize: a viewer is refused', async () => {
    const viewer = app.as(a.members.viewer.session, a.host);
    for (const [path, input] of calls)
      expect((await viewer.call(path, input)).status, path).toBe(403);
    expect(await senders(a)).toEqual([]);
  });

  it('needs a session', async () => {
    expect((await app.as(null, a.host).call('emailSenders.list')).status).toBe(401);
    expect((await app.as(null, a.host).call('emailSettings.get')).status).toBe(401);
  });
});

describe('senders', () => {
  it('refuses a domain that is pending, unknown or another tenant’s: domain_not_verified', async () => {
    for (const name of [pending, domain('unknown'), theirs, 'not a domain']) {
      const r = await create(a, { localPart: 'sales', domain: name });
      expect(r.status, name).toBe(422);
      expect(r.data, name).toMatchObject(issue('domain', 'domain_not_verified'));
    }
    expect(await senders(a)).toEqual([]);
    expect(await senders(b)).toEqual([]);
  });

  it('refuses a bad local part, display name, reply address and id', async () => {
    const bad: [Record<string, unknown>, string, string][] = [
      [{ localPart: 'Bad Name' }, 'localPart', 'invalid_local_part'],
      [{ localPart: '' }, 'localPart', 'invalid_local_part'],
      [{ displayName: '  ' }, 'displayName', 'invalid_display_name'],
      [{ displayName: 'x'.repeat(81) }, 'displayName', 'invalid_display_name'],
      // A line break of any kind (T09CS13): CR LF, U+0085 NEXT LINE, the Unicode separators.
      [{ displayName: 'Acme\r\nBcc: x@evil.test' }, 'displayName', 'invalid_display_name'],
      [{ displayName: 'Acme\u0085Bcc' }, 'displayName', 'invalid_display_name'],
      [{ displayName: 'Acme\u2028Bcc' }, 'displayName', 'invalid_display_name'],
      [{ displayName: 'Acme\u2029Bcc' }, 'displayName', 'invalid_display_name'],
      [{ replyTo: 'r@acme.test\u0085' }, 'replyTo', 'invalid_address'],
      [{ replyTo: 'not an address' }, 'replyTo', 'invalid_address'],
      [{ id: 'nope' }, 'id', 'invalid_id'],
    ];
    for (const [patch, path, code] of bad) {
      const r = await create(a, { localPart: 'ok', domain: verified, ...patch });
      expect(r.status, code).toBe(422);
      expect(r.data, code).toMatchObject(issue(path, code));
    }
    expect(await senders(a)).toEqual([]);
  });

  it('creates a sender, lists it with its domain status, and refuses its address a second time', async () => {
    const id = newId();
    const made = await create(a, {
      id,
      localPart: 'Invoices',
      domain: verified.toUpperCase(),
      displayName: ' Acme Invoices ',
      replyTo: 'billing@example.test',
    });
    expect(made).toEqual({ status: 200, data: { id } });
    expect(await senders(a)).toEqual([
      {
        id,
        address: `invoices@${verified}`,
        displayName: 'Acme Invoices',
        replyTo: 'billing@example.test',
        isDefault: false,
        domainStatus: 'verified',
      },
    ]);
    // The same id and address again: the same answer, no second row.
    expect(await create(a, { id, localPart: 'invoices', domain: verified })).toEqual(made);
    expect(await senders(a)).toHaveLength(1);
    // Another id on the address, or the id on another address.
    const taken = await create(a, { localPart: 'invoices', domain: verified });
    expect(taken.status).toBe(409);
    expect(taken.data).toMatchObject({ data: { reason: 'address_taken' } });
    const idTaken = await create(a, { id, localPart: 'other', domain: verified });
    expect(idTaken.status).toBe(422);
    expect(idTaken.data).toMatchObject(issue('id', 'id_taken'));
    // Another tenant holds the same local part on its own domain without a clash.
    expect((await create(b, { localPart: 'invoices', domain: theirs })).status).toBe(200);
    expect((await call(a, 'emailSenders.remove', { id })).status).toBe(200);
    for (const s of await senders(b)) {
      expect((await call(b, 'emailSenders.remove', { id: s.id })).status).toBe(200);
    }
  });

  it('keeps one default: a second isDefault create clears the first', async () => {
    const first = (await create(a, { localPart: 'first', domain: verified, isDefault: true })).data
      .id;
    const second = (await create(a, { localPart: 'second', domain: verified, isDefault: true }))
      .data.id;
    const rows = await senders(a);
    expect(rows.filter((s) => s.isDefault).map((s) => s.id)).toEqual([second]);
    // Update moves the default back.
    expect(await call(a, 'emailSenders.update', { id: first, isDefault: true })).toEqual({
      status: 200,
      data: { ok: true },
    });
    expect((await senders(a)).filter((s) => s.isDefault).map((s) => s.id)).toEqual([first]);
    for (const id of [first, second]) await call(a, 'emailSenders.remove', { id });
  });

  it('keeps one default when several isDefault creates and updates run at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        create(a, { localPart: `race${i}`, domain: verified, isDefault: true }),
      ),
    );
    expect(answers.map((r) => r.status)).toEqual(Array(6).fill(200));
    const ids = answers.map((r) => r.data.id);
    expect((await senders(a)).filter((s) => s.isDefault)).toHaveLength(1);
    const updates = await Promise.all(
      ids.map((id) => call(a, 'emailSenders.update', { id, isDefault: true })),
    );
    expect(updates.map((r) => r.status)).toEqual(Array(6).fill(200));
    expect((await senders(a)).filter((s) => s.isDefault)).toHaveLength(1);
    for (const id of ids) await call(a, 'emailSenders.remove', { id });
  });

  it('updates the name and the reply address, and clears the reply address with null', async () => {
    const id = (
      await create(a, { localPart: 'upd', domain: verified, replyTo: 'old@example.test' })
    ).data.id;
    expect(
      (
        await call(a, 'emailSenders.update', {
          id,
          displayName: 'New name',
          replyTo: 'new@example.test',
        })
      ).status,
    ).toBe(200);
    expect((await senders(a))[0]).toMatchObject({
      displayName: 'New name',
      replyTo: 'new@example.test',
    });
    expect((await call(a, 'emailSenders.update', { id, replyTo: null })).status).toBe(200);
    expect((await senders(a))[0]).toMatchObject({ displayName: 'New name', replyTo: null });
    const bad = await call(a, 'emailSenders.update', { id, replyTo: 'nope' });
    expect(bad.status).toBe(422);
    expect(bad.data).toMatchObject(issue('replyTo', 'invalid_address'));
    expect((await call(a, 'emailSenders.remove', { id })).status).toBe(200);
    expect(await senders(a)).toEqual([]);
  });

  it('answers NOT_FOUND for a sender the tenant does not hold', async () => {
    const mine = (await create(b, { localPart: 'mine', domain: theirs })).data.id;
    for (const id of [newId(), mine, 'not-an-id']) {
      expect((await call(a, 'emailSenders.update', { id, displayName: 'X' })).status, id).toBe(404);
      expect((await call(a, 'emailSenders.remove', { id })).status, id).toBe(404);
    }
    expect(await senders(b)).toHaveLength(1);
    expect((await call(b, 'emailSenders.remove', { id: mine })).status).toBe(200);
  });

  it('writes an audit row per change', async () => {
    const id = (await create(a, { localPart: 'audited', domain: verified })).data.id;
    await call(a, 'emailSenders.update', { id, displayName: 'Audited' });
    await call(a, 'emailSenders.remove', { id });
    const actions = await inTenant(a.tenantId, (q) =>
      q(
        `select action from tenant.audit_log where tenant_id = $1::uuid and object_id = $2
          order by at, id`,
        [a.tenantId, id],
      ),
    );
    expect(actions.map((r) => r.action)).toEqual([
      'email_sender.create',
      'email_sender.update',
      'email_sender.remove',
    ]);
  });

  it('shows a sender whose domain fell back to pending or failed with that status', async () => {
    const id = (await create(a, { localPart: 'later', domain: verified })).data.id;
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.email_domains set status = 'failed' where domain = $1`, [verified]),
    );
    expect((await senders(a)).find((s) => s.id === id)?.domainStatus).toBe('failed');
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.email_domains set status = 'verified' where domain = $1`, [
        verified,
      ]),
    );
    expect((await call(a, 'emailSenders.remove', { id })).status).toBe(200);
  });
});

describe('settings', () => {
  it('starts at version 0, sets with the expected version and refuses a stale one', async () => {
    const first = await settings(b);
    expect(first).toMatchObject({ replyTo: null, alertEmail: null, paused: null, version: 0 });

    const set = (w: Workspace, input: Record<string, unknown>) =>
      call<{ version: number }>(w, 'emailSettings.set', input);
    // No row yet: only 0 is right.
    const early = await set(b, { replyTo: 'x@example.test', expectedVersion: 1 });
    expect(early.status).toBe(409);
    expect(early.data).toMatchObject({ data: { reason: 'stale_version' } });

    expect(await set(b, { replyTo: ' reply@example.test ', expectedVersion: 0 })).toEqual({
      status: 200,
      data: { version: 1 },
    });
    expect(await set(b, { alertEmail: 'alerts@example.test', expectedVersion: 1 })).toEqual({
      status: 200,
      data: { version: 2 },
    });
    // A member left out stays; a stale version changes nothing.
    expect(await settings(b)).toMatchObject({
      replyTo: 'reply@example.test',
      alertEmail: 'alerts@example.test',
      version: 2,
    });
    const stale = await set(b, { replyTo: 'late@example.test', expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.data).toMatchObject({ data: { reason: 'stale_version' } });
    expect((await settings(b)).replyTo).toBe('reply@example.test');
    // Null clears.
    expect(await set(b, { replyTo: null, expectedVersion: 2 })).toEqual({
      status: 200,
      data: { version: 3 },
    });
    expect(await settings(b)).toMatchObject({ replyTo: null, alertEmail: 'alerts@example.test' });
  });

  it('checks addresses like the tenant path and changes nothing on a refusal', async () => {
    for (const [member, value] of [
      ['replyTo', 'not an address'],
      ['alertEmail', 'a@b@example.test'],
      ['replyTo', ''],
      ['alertEmail', '<x@example.test>'],
    ] as const) {
      const r = await call(a, 'emailSettings.set', { [member]: value, expectedVersion: 0 });
      expect(r.status, `${member} ${value}`).toBe(422);
      expect(r.data).toMatchObject(issue(member, 'invalid_address'));
    }
    expect((await settings(a)).version).toBe(0);
    const audit = await inTenant(a.tenantId, (q) =>
      q(
        `select 1 from tenant.audit_log where tenant_id = $1::uuid and action = 'email_settings.set'`,
        [a.tenantId],
      ),
    );
    expect(audit).toEqual([]);
  });

  it('writes one audit row per set', async () => {
    const rows = await inTenant(b.tenantId, (q) =>
      q(
        `select detail from tenant.audit_log
          where tenant_id = $1::uuid and action = 'email_settings.set' order by at, id`,
        [b.tenantId],
      ),
    );
    expect(rows).toHaveLength(3);
  });
});

describe('get: counts against the rows of email_messages', () => {
  it('counts today’s external messages, and the held and limited ones of 30 days', async () => {
    const w = await crmWorkspace();
    await grantFeature(w.tenantId);
    await setLimits(w.tenantId, { 'email.perDay': 7 });
    const before = await settings(w);
    expect(before).toMatchObject({ today: { external: 0, limit: 7 }, held30d: 0, limited30d: 0 });
    for (const row of [
      { status: 'sent' },
      { status: 'delivered' },
      { status: 'bounced' },
      // Not counted today: member mail, a failed or refused row, and yesterday's sends.
      { status: 'sent', audience: 'member' },
      { status: 'failed' },
      { status: 'held' },
      { status: 'sent', ageDays: 2 },
      // Held and limited: inside and outside the 30 days.
      { status: 'held', ageDays: 3 },
      { status: 'held', ageDays: 29 },
      { status: 'held', ageDays: 31 },
      { status: 'limited' },
      { status: 'limited', ageDays: 10 },
      { status: 'limited', ageDays: 45 },
      { status: 'suppressed' },
    ]) {
      await plant(w, row);
    }
    expect(await settings(w)).toMatchObject({
      today: { external: 3, limit: 7 },
      held30d: 3,
      limited30d: 2,
      paused: null,
    });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.email_tenant_state (tenant_id, paused_at, paused_reason)
         values ($1::uuid, now(), 'staff')
         on conflict (tenant_id) do update set paused_at = now(), paused_reason = 'staff'`,
        [w.tenantId],
      ),
    );
    const paused = await settings(w);
    expect(paused.paused).toMatchObject({ reason: 'staff' });
    expect(new Date(paused.paused?.at ?? '').getTime()).toBeGreaterThan(Date.now() - 60_000);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.email_tenant_state where tenant_id = $1::uuid', [w.tenantId]),
    );
  });

  it('shows nothing of another tenant', async () => {
    await plant(b, { status: 'held' });
    expect((await settings(a)).held30d).toBe(0);
  });
});

describe('sendTest', () => {
  const sendTest = (w: Workspace, input: Record<string, unknown> = {}, who = w.members.admin) =>
    answer<{ status: string; messageId: string; providerId: string | null }>(
      app.as(who.session, w.host).call('emailSettings.sendTest', input),
    );

  it('sends the test message to the caller from the verified default sender', async () => {
    const id = (
      await create(a, {
        localPart: 'invoices',
        domain: verified,
        displayName: 'Acme Invoices',
        replyTo: 'billing@example.test',
        isDefault: true,
      })
    ).data.id;
    const r = await sendTest(a);
    expect(r.status).toBe(200);
    expect(r.data.status).toBe('sent');
    const mail = (await tenantMail(a, a.members.admin.email))[0];
    expect(mail?.from).toBe(`"Acme Invoices" <invoices@${verified}>`);
    expect(mail?.replyTo).toBe('billing@example.test');
    expect(mail?.subject).toContain('Test message');
    // The row: tenant mail of kind email.test for the member, referring to the caller.
    const rows = await inTenant(a.tenantId, (q) =>
      q(
        `select kind, audience, ref_kind, ref_id, sender, via, status from tenant.email_messages
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, r.data.messageId],
      ),
    );
    expect(rows).toEqual([
      {
        kind: 'email.test',
        audience: 'member',
        ref_kind: 'user',
        ref_id: a.members.admin.userId,
        sender: `invoices@${verified}`,
        via: 'own',
        status: 'sent',
      },
    ]);
    // Nobody else got it.
    expect(await tenantMail(a, a.members.sales.email)).toEqual([]);
    await call(a, 'emailSenders.remove', { id });
  });

  it('sends from the sender named by senderId, and NOT_FOUND for one the tenant does not hold', async () => {
    const first = (
      await create(a, {
        localPart: 'default',
        domain: verified,
        displayName: 'Default',
        isDefault: true,
      })
    ).data.id;
    const named = (await create(a, { localPart: 'named', domain: verified, displayName: 'Named' }))
      .data.id;
    const other = (await create(b, { localPart: 'theirs', domain: theirs })).data.id;
    const before = (await tenantMail(a, a.members.admin.email)).length;
    expect((await sendTest(a, { senderId: named })).status).toBe(200);
    const inbox = await tenantMail(a, a.members.admin.email);
    expect(inbox).toHaveLength(before + 1);
    expect(inbox.at(-1)?.from).toBe(`"Named" <named@${verified}>`);
    for (const senderId of [other, newId(), 'nope']) {
      expect((await sendTest(a, { senderId })).status, senderId).toBe(404);
    }
    expect(await tenantMail(a, a.members.admin.email)).toHaveLength(before + 1);
    for (const id of [first, named]) await call(a, 'emailSenders.remove', { id });
    await call(b, 'emailSenders.remove', { id: other });
  });

  it('goes from the fallback sender when no sender is verified', async () => {
    const r = await sendTest(b);
    expect(r.status).toBe(200);
    const mail = (await readFakeInbox(b.members.admin.email)).find(
      (m) => m.tenantId === b.tenantId,
    );
    expect(mail?.from).toMatch(/ via /);
  });

  it('is refused for the 11th test of an hour by one caller, not for another', async () => {
    const w = await crmWorkspace();
    await grantFeature(w.tenantId);
    for (let i = 0; i < 10; i++) expect((await sendTest(w)).status, `test ${i + 1}`).toBe(200);
    const over = await sendTest(w);
    expect(over.status).toBe(422);
    expect(over.data).toMatchObject(issue('senderId', 'rate_limited'));
    expect(await tenantMail(w, w.members.admin.email)).toHaveLength(10);
    await inTenant(
      w.tenantId,
      (q) =>
        q(
          `update tenant.email_messages set created_at = now() - interval '2 hours'
            where tenant_id = $1::uuid and kind = 'email.test' and ref_id = $2`,
          [w.tenantId, w.members.admin.userId],
        ),
      true,
    );
    expect((await sendTest(w)).status).toBe(200);
  }, 60_000);

  it('counts the caller’s own rows of kind email.test within the hour, refused ones included', async () => {
    const w = await crmWorkspace();
    await grantFeature(w.tenantId);
    const mine = w.members.admin.userId;
    for (let i = 0; i < 10; i++) {
      // Another caller's tests, the caller's other mail and a test of two hours ago: not counted.
      await plant(w, { status: 'sent', audience: 'member', kind: 'email.test', ref: newId() });
      await plant(w, { status: 'sent', audience: 'member', kind: 'other', ref: mine });
      await plant(w, {
        status: 'sent',
        audience: 'member',
        kind: 'email.test',
        ref: mine,
        ageHours: 2,
      });
    }
    expect((await sendTest(w)).status).toBe(200);
    for (let i = 0; i < 9; i++) {
      await plant(w, {
        status: i % 2 ? 'suppressed' : 'sent',
        audience: 'member',
        kind: 'email.test',
        ref: mine,
      });
    }
    const over = await sendTest(w);
    expect(over.status).toBe(422);
    expect(over.data).toMatchObject(issue('senderId', 'rate_limited'));
  });
});
