// K1, tenant mail (T09CS09; design part 9, section 5, the six T09C cases; Q9.66): one tenant's
// mail, sending domains, senders, settings, log and suppressions never reach another tenant.
// The cases live here, not in packages/server/test/email/, because K1 runs only this folder.
//
// Here A is the target and B the attacker (the reverse of the generated files): A holds a
// verified and a pending domain, a sender, settings, sent messages and a suppression, all named
// after A's subdomain, so any answer to B that holds one shows A's sentinel. The platform rows the
// cases add (domains, noted sends, tenant state) are removed in `afterAll`.
import './faults.ts';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import type { Budget } from '../../src/cron.ts';
import { emailDailyJob, LOG_KEEP_DAYS } from '../../src/email/daily.ts';
import { postFakeEmailEvent, testApp } from '../../src/testing.ts';
import { inTenant, suppress } from '../email/tenant-support.ts';
import { type Answer, callAs, sentIds } from './api.ts';
import { tenantProcedures } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, type Tenant, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const open: Budget = { remainingMs: () => 60_000, expired: () => false };

let w: World;
/** A as the target of `leaksOf`: its own ids and the ids of its mail. */
let target: Tenant;
/** What A holds, named after A's subdomain. */
const a = {
  verified: '',
  pending: '',
  /** The world's verified domain of A (`platform.email_domains`, provider id null). */
  worldDomain: '',
  senderId: '',
  settingsVersion: 0,
  messageIds: [] as string[],
  providerIds: [] as string[],
  recipients: [] as string[],
  suppressed: '',
  cursor: '',
};
/** B's verified domain. */
let bVerified = '';
const savedVerified = process.env.EMAIL_FAKE_VERIFIED;

/** A call of `t`'s owner on `t`'s host. */
const callOf = (t: Tenant, procedure: string, input?: unknown): Promise<Answer> =>
  callAs(app, { host: t.ids.host, cookie: t.owner.cookie }, procedure, input);

/** The call must answer `status`; its answer is returned. */
async function expectCall(
  t: Tenant,
  procedure: string,
  input: unknown,
  status: number,
): Promise<Answer> {
  const res = await callOf(t, procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(status);
  return res;
}

/** One tenant message to `to`; its message id and the provider's id. */
async function sent(
  tenantId: string,
  to: string,
  extra: { senderId?: string } = {},
): Promise<{ messageId: string; providerId: string }> {
  const result = await sendEmail({
    to,
    subject: 'K1 tenant mail',
    html: '<p>K1</p>',
    text: 'K1',
    tenant: { id: tenantId, audience: 'external', kind: 'workflow', ...extra },
  });
  if (result.status !== 'sent' || !result.messageId || !result.providerId) {
    throw new Error(`the message was not sent: ${result.status}`);
  }
  return { messageId: result.messageId, providerId: result.providerId };
}

/** The row of `platform.email_domains` of a domain, as text. */
const domainRow = async (domain: string): Promise<string> =>
  withConn('migrator', 'platform', async (c) => {
    const [row] = await c.query(
      'select x::text as v from platform.email_domains x where x.domain = $1',
      [domain],
    );
    return String(row?.v ?? '');
  });

/** The rows of `tenant.email_messages` of the tenant. */
const messageRows = (tenantId: string) =>
  inTenant(tenantId, (q) =>
    q('select * from tenant.email_messages where tenant_id = $1::uuid order by created_at, id', [
      tenantId,
    ]),
  );

/** Adds the domain through the API and checks it; verified when `EMAIL_FAKE_VERIFIED` lists it. */
async function addDomain(t: Tenant, name: string, verified: boolean): Promise<void> {
  if (verified) {
    process.env.EMAIL_FAKE_VERIFIED = [process.env.EMAIL_FAKE_VERIFIED, name]
      .filter(Boolean)
      .join(',');
  }
  await expectCall(t, 'emailDomains.add', { domain: name }, 200);
  const checked = await expectCall(t, 'emailDomains.check', { domain: name }, 200);
  expect((checked.data as { status: string }).status).toBe(verified ? 'verified' : 'pending');
}

beforeAll(async () => {
  w = await createWorld(app);
  const sa = w.a.sentinel;
  a.verified = `mail.${sa}.example.test`;
  a.pending = `pending.${sa}.example.test`;
  a.worldDomain = `k1-${sa}.example.test`;
  bVerified = `mail.${w.b.sentinel}.example.test`;
  await addDomain(w.a, a.verified, true);
  await addDomain(w.a, a.pending, false);
  await addDomain(w.b, bVerified, true);

  // Not the default: a message whose named sender cannot be used then goes from the fallback.
  a.senderId = newId();
  await expectCall(
    w.a,
    'emailSenders.create',
    {
      id: a.senderId,
      localPart: 'billing',
      domain: a.verified,
      displayName: `${sa} billing`,
      replyTo: `reply.${sa}@example.test`,
      isDefault: false,
    },
    200,
  );
  const set = await expectCall(
    w.a,
    'emailSettings.set',
    {
      replyTo: `reply.${sa}@example.test`,
      alertEmail: `alert.${sa}@example.test`,
      expectedVersion: 0,
    },
    200,
  );
  a.settingsVersion = (set.data as { version: number }).version;

  for (let i = 0; i < 3; i += 1) {
    const to = `to${i}.${sa}@example.test`;
    const m = await sent(w.a.ids.tenantId, to, i === 0 ? { senderId: a.senderId } : {});
    a.recipients.push(to);
    a.messageIds.push(m.messageId);
    a.providerIds.push(m.providerId);
  }
  // B has mail of its own, so its log is not empty.
  await sent(w.b.ids.tenantId, `to.${w.b.sentinel}@example.test`);
  a.suppressed = `blocked.${sa}@example.test`;
  await suppress(w.a.ids.tenantId, a.suppressed);
  const page = await expectCall(w.a, 'emailLog.list', { limit: 1 }, 200);
  a.cursor = String((page.data as { nextCursor: string | null }).nextCursor);
  expect(a.cursor).not.toBe('null');

  target = { ...w.a, ownIds: [...w.a.ownIds, a.senderId, ...a.messageIds] };
}, 240_000);

afterAll(async () => {
  if (savedVerified === undefined) delete process.env.EMAIL_FAKE_VERIFIED;
  else process.env.EMAIL_FAKE_VERIFIED = savedVerified;
  if (!w) return;
  // The domains added through the API go the way they came (the provider's side too); every
  // other email platform row of the two tenants is removed as migrator.
  for (const [t, domain] of [
    [w.a, a.verified],
    [w.a, a.pending],
    [w.b, bVerified],
  ] as const) {
    await callOf(t, 'emailDomains.remove', { domain });
  }
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['email_sends', 'email_domains', 'email_tenant_state']) {
      await c.query(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [
        [w.a.ids.tenantId, w.b.ids.tenantId],
      ]);
    }
  });
});

describe('tenant mail between two tenants', () => {
  it("tenant email: B's administrator gets and changes nothing of A's domains, senders, settings, log or suppressions through every email procedure", async () => {
    const before = await fingerprint(w.a);
    // [procedure, input with A's names, ids, addresses and cursor, the statuses allowed].
    const attacks: [string, unknown, number[]][] = [
      ['emailDomains.list', undefined, [200]],
      ['emailDomains.check', { domain: a.verified }, [404]],
      ['emailDomains.check', { domain: a.pending }, [404]],
      ['emailDomains.check', { domain: a.worldDomain }, [404]],
      ['emailDomains.remove', { domain: a.verified }, [404]],
      ['emailDomains.remove', { domain: a.pending }, [404]],
      ['emailDomains.add', { domain: a.verified }, [409]],
      ['emailSenders.list', undefined, [200]],
      ['emailSenders.update', { id: a.senderId, displayName: 'Taken', isDefault: true }, [404]],
      ['emailSenders.update', { id: a.senderId, replyTo: null }, [404]],
      ['emailSenders.remove', { id: a.senderId }, [404]],
      [
        'emailSenders.create',
        { id: newId(), localPart: 'billing', domain: a.verified, displayName: 'Taken' },
        [422],
      ],
      ['emailSettings.get', undefined, [200]],
      // A's version: B holds no settings row yet, so the version is stale for B.
      ['emailSettings.set', { alertEmail: null, expectedVersion: a.settingsVersion }, [200, 409]],
      ['emailSettings.sendTest', { senderId: a.senderId }, [404]],
      ['emailLog.list', { limit: 100 }, [200]],
      ['emailLog.list', { cursor: a.cursor, limit: 100 }, [200]],
      ['emailLog.list', { recipient: a.recipients[1] }, [200]],
      ['emailLog.list', { status: 'sent', kind: 'workflow', limit: 100 }, [200]],
      ['emailSuppressions.check', { address: a.suppressed }, [200]],
      ['emailSuppressions.remove', { address: a.suppressed }, [200]],
      // A's sender id on B's own domain: taken in A only, so B gets no `id_taken` that tells it
      // the id exists elsewhere.
      [
        'emailSenders.create',
        { id: a.senderId, localPart: 'billing', domain: bVerified, displayName: 'B billing' },
        [200],
      ],
    ];
    const emailProcedures = tenantProcedures
      .map((p) => p.path)
      .filter((path) => /^email[A-Z]/.test(path));
    expect(emailProcedures.length).toBeGreaterThanOrEqual(14);
    expect(
      emailProcedures.filter((path) => !attacks.some(([p]) => p === path)),
      'email procedures without an attack',
    ).toEqual([]);

    const leaks: string[] = [];
    for (const [procedure, input, statuses] of attacks) {
      const res = await callOf(w.b, procedure, input);
      expect(statuses, `${procedure} ${JSON.stringify(input)}: ${res.status}`).toContain(
        res.status,
      );
      for (const leak of leaksOf(res.data, target, sentIds(input))) {
        leaks.push(`${procedure} ${JSON.stringify(input)}: ${leak}`);
      }
    }
    expect(leaks).toEqual([]);

    // What B's answers say about the addresses A suppresses and logs: nothing.
    const check = await callOf(w.b, 'emailSuppressions.check', { address: a.suppressed });
    expect(check.data).toMatchObject({ suppressed: false, reason: null, at: null });
    const log = await callOf(w.b, 'emailLog.list', { recipient: a.recipients[1] });
    expect((log.data as { items: unknown[] }).items).toEqual([]);
    const senders = await callOf(w.b, 'emailSenders.list');
    const own = (senders.data as { items: { id: string; address: string }[] }).items;
    expect(own.map((s) => s.address)).toEqual([`billing@${bVerified}`]);

    expect(changed(before, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    // B's sender under A's id is B's own: it goes again.
    await expectCall(w.b, 'emailSenders.remove', { id: a.senderId }, 200);
    // A's sender is still A's.
    const mine = await expectCall(w.a, 'emailSenders.list', undefined, 200);
    expect((mine.data as { items: { id: string }[] }).items.map((s) => s.id)).toEqual([a.senderId]);
  });

  it('tenant email: B adding a domain A holds answers CONFLICT domain_taken, and A’s platform.email_domains row is unchanged', async () => {
    const rows = [a.verified, a.pending, a.worldDomain];
    const before = await Promise.all(rows.map(domainRow));
    const fpA = await fingerprint(w.a);
    for (const domain of [...rows, a.verified.toUpperCase(), ` ${a.pending} `]) {
      const res = await callOf(w.b, 'emailDomains.add', { domain });
      expect(res.status, `${domain}: ${JSON.stringify(res.data)}`).toBe(409);
      expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'domain_taken' } });
      expect(leaksOf(res.data, target, [domain])).toEqual([]);
    }
    expect(await Promise.all(rows.map(domainRow))).toEqual(before);
    expect(before.every((row) => row.includes(w.a.ids.tenantId))).toBe(true);
    expect(changed(fpA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    const listed = await expectCall(w.b, 'emailDomains.list', undefined, 200);
    const names = (listed.data as { items: { domain: string }[] }).items.map((d) => d.domain);
    expect(names.sort()).toEqual([bVerified, `k1-${w.b.sentinel}.example.test`].sort());
  });

  it("tenant email: a provider event for A's message changes A's message and no row of B", async () => {
    const fpB = await fingerprint(w.b);
    const res = await postFakeEmailEvent('delivered', a.providerIds[1] as string, { app });
    expect(res.status).toBe(204);
    const row = (await messageRows(w.a.ids.tenantId)).find((r) => r.id === a.messageIds[1]);
    expect(row?.status).toBe('delivered');
    expect(changed(fpB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('tenant email: an event with a bad signature answers 401 and changes no row of A or B', async () => {
    const fpA = await fingerprint(w.a);
    const fpB = await fingerprint(w.b);
    const forged = [
      { secret: `whsec_${Buffer.from(`k1-not-the-secret-${newId()}`).toString('base64')}` },
      { unsigned: true },
      { changeBody: true },
      { ageSeconds: 3600 },
    ];
    for (const options of forged) {
      const res = await postFakeEmailEvent('bounced', a.providerIds[2] as string, {
        app,
        ...options,
      });
      expect(res.status, JSON.stringify(Object.keys(options))).toBe(401);
    }
    expect(changed(fpA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(changed(fpB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('tenant email: an event for an unknown provider id answers 204 and changes no row of A or B', async () => {
    const fpA = await fingerprint(w.a);
    const fpB = await fingerprint(w.b);
    for (const providerId of [
      `k1-unknown-${newId()}`,
      a.messageIds[2] as string,
      w.a.ids.tenantId,
    ]) {
      const res = await postFakeEmailEvent('bounced', providerId, { app });
      expect(res.status, providerId).toBe(204);
    }
    expect(changed(fpA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(changed(fpB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it("tenant email: a message of A never goes from a sender on a domain of B (A's fallback sends it)", async () => {
    // A sender row planted in A, naming B's verified domain, the default and named.
    const planted = newId();
    await inTenant(
      w.a.ids.tenantId,
      (q) =>
        q(
          `insert into tenant.email_senders
             (tenant_id, id, local_part, domain, display_name, is_default)
           values ($1::uuid, $2::uuid, 'ceo', $3, 'Planted', true)`,
          [w.a.ids.tenantId, planted, bVerified],
        ),
      true,
    );
    try {
      const fpB = await fingerprint(w.b);
      const results: string[] = [];
      for (const extra of [{ senderId: planted }, {}]) {
        const to = `planted.${newId()}@example.test`;
        const m = await sent(w.a.ids.tenantId, to, extra);
        results.push(m.messageId);
        const row = (await messageRows(w.a.ids.tenantId)).find((r) => r.id === m.messageId);
        expect(row?.via).toBe('fallback');
        expect(String(row?.sender)).not.toContain(w.b.sentinel);
        const [mail] = (await readFakeInbox(to)).filter((x) => x.tenantId === w.a.ids.tenantId);
        expect(mail, 'the message reached the inbox').toBeDefined();
        expect(mail?.from).not.toContain(w.b.sentinel);
        expect(mail?.from).not.toContain('Planted');
      }
      expect(results).toHaveLength(2);
      expect(changed(fpB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    } finally {
      await inTenant(
        w.a.ids.tenantId,
        (q) =>
          q('delete from tenant.email_senders where tenant_id = $1::uuid and id = $2::uuid', [
            w.a.ids.tenantId,
            planted,
          ]),
        true,
      );
    }
  });

  it("tenant email: B cannot register a sender on A's verified domain (domain_not_verified)", async () => {
    const fpA = await fingerprint(w.a);
    const before = await expectCall(w.b, 'emailSenders.list', undefined, 200);
    for (const domain of [a.verified, a.verified.toUpperCase(), a.worldDomain]) {
      const input = {
        id: newId(),
        localPart: 'ceo',
        domain,
        displayName: 'Chief',
        isDefault: true,
      };
      const res = await callOf(w.b, 'emailSenders.create', input);
      expect(res.status, `${domain}: ${JSON.stringify(res.data)}`).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'domain', code: 'domain_not_verified' }] },
      });
      expect(leaksOf(res.data, target, sentIds(input))).toEqual([]);
    }
    expect((await expectCall(w.b, 'emailSenders.list', undefined, 200)).data).toEqual(before.data);
    expect(changed(fpA, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
  });

  it('tenant email: a suppression in A (a bounce of its message) does not suppress the same address in B', async () => {
    const to = `shared.${newId()}@example.test`;
    const first = await sent(w.a.ids.tenantId, to);
    const fpB = await fingerprint(w.b);
    expect((await postFakeEmailEvent('bounced', first.providerId, { app })).status).toBe(204);
    expect(changed(fpB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    const inA = await expectCall(w.a, 'emailSuppressions.check', { address: to }, 200);
    expect(inA.data).toMatchObject({ suppressed: true, reason: 'bounce' });
    const again = await sendEmail({
      to,
      subject: 'K1 again',
      html: '<p>K1</p>',
      text: 'K1',
      tenant: { id: w.a.ids.tenantId, audience: 'external', kind: 'workflow' },
    });
    expect(again.status).toBe('suppressed');

    const inB = await expectCall(w.b, 'emailSuppressions.check', { address: to }, 200);
    expect(inB.data).toMatchObject({ suppressed: false, reason: null });
    const fromB = await sent(w.b.ids.tenantId, to);
    const row = (await messageRows(w.b.ids.tenantId)).find((r) => r.id === fromB.messageId);
    expect(row?.status).toBe('sent');
    const mail = (await readFakeInbox(to)).filter((m) => m.tenantId === w.b.ids.tenantId);
    expect(mail).toHaveLength(1);
  });

  it("tenant cron email-daily: the job run for A touches only A's rows and A's platform rows", async () => {
    const tenants = [w.a.ids.tenantId, w.b.ids.tenantId];
    // Due domains and messages older than the log keeps, in both tenants.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.email_domains set next_check_at = now() - interval '1 minute'
          where tenant_id = any($1::uuid[])`,
        [tenants],
      ),
    );
    const old: Record<string, string[]> = {};
    for (const tenantId of tenants) {
      old[tenantId] = [newId(), newId()];
      await inTenant(
        tenantId,
        async (q) => {
          for (const id of old[tenantId] as string[]) {
            await q(
              `insert into tenant.email_messages
                 (tenant_id, id, idempotency_key, kind, audience, recipient, recipient_hash,
                  status, created_at)
               values ($1::uuid, $2::uuid, $2, 'workflow', 'external', 'old@example.test', 'h',
                       'delivered', now() - make_interval(days => $3::int))`,
              [tenantId, id, LOG_KEEP_DAYS + 10],
            );
          }
          await q(
            `update tenant.email_settings set last_daily_on = null where tenant_id = $1::uuid`,
            [tenantId],
          );
        },
        true,
      );
    }
    const api = platformApi();
    expect((await api.email_domains_due(w.a.ids.tenantId)).length).toBeGreaterThanOrEqual(3);
    expect((await api.email_domains_due(w.b.ids.tenantId)).length).toBeGreaterThanOrEqual(2);
    const fpB = await fingerprint(w.b);
    const fpA = await fingerprint(w.a);

    // The world's domains have no provider id: their check fails and is logged.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await emailDailyJob().run(w.a.ids.tenantId, open);
    } finally {
      errors.mockRestore();
    }

    expect(changed(fpB, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
    expect((await api.email_domains_due(w.b.ids.tenantId)).length).toBeGreaterThanOrEqual(2);
    // The job did work in A: its domains are no longer due and its old messages are gone.
    expect(changed(fpA, await fingerprint(w.a))).toEqual(
      expect.arrayContaining(['tenant.email_messages', 'platform.email_domains']),
    );
    expect(await api.email_domains_due(w.a.ids.tenantId)).toEqual([]);
    const left = (await messageRows(w.a.ids.tenantId)).map((r) => r.id);
    expect(left.filter((id) => (old[w.a.ids.tenantId] as string[]).includes(id as string))).toEqual(
      [],
    );
    const leftB = (await messageRows(w.b.ids.tenantId)).map((r) => r.id);
    expect(leftB).toEqual(expect.arrayContaining(old[w.b.ids.tenantId] as string[]));
  });
});
