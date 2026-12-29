// T02AS12: the invitation email is the job `auth.invitation.email` on the event
// `invitation.create`. `members.invite` answers before any mail exists; the job mails once, with
// the texts of `invitationMessage` and a link on the tenant's stored host; cancelled, expired,
// unknown and foreign invitations send nothing; a host that is missing or resolves elsewhere is
// the failure `no_host`; the scheme and port of the link follow `APP_DOMAIN`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb, type Json, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { openQueue } from '@erp/db/queue';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/email.ts';
import { inviteMember } from '../../src/auth/index.ts';
import { invitationMessage } from '../../src/emails/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { INVITATION_EMAIL_JOB, sendInvitationEmail } from '../../src/jobs/invitation-email.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-invitation-'));
delete process.env.RESEND_API_KEY;

const APP_DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
const tenants: string[] = [];
let ws: Workspace;
const app = testApp();

/** A tenant with only its owner, signed in; invitations go through the library directly. */
interface Bare {
  tenantId: string;
  host: string;
  ownerEmail: string;
  invite(email: string): Promise<string>;
}
async function bare(): Promise<Bare> {
  const ownerEmail = `${unique('own')}@example.test`;
  const seeded = await seedTenant({
    subdomain: unique('inv'),
    plan: 'standard',
    users: [ownerEmail],
  });
  tenants.push(seeded.tenantId);
  const owner = await signInAs(ownerEmail, seeded.host);
  const headers = new Headers({ cookie: owner.cookie, host: seeded.host });
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    ownerEmail,
    invite: async (email) => (await inviteMember(headers, seeded.tenantId, email, [])).id,
  };
}

const run = (...ids: string[]) => runJobsUntilIdle({ tenantIds: ids });
const ofJob = (ran: RanJob[]) => ran.filter((r) => r.job === INVITATION_EMAIL_JOB);

/** Writes the event `invitation.create` with `payload` into tenant `tenantId`. */
const writeInvitationEvent = (tenantId: string, payload: { [key: string]: Json }) =>
  commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'invitationtest.write',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => writeEvent(tx, { topic: 'invitation.create', payload }),
    audit: () => ({}),
    events: () => [{ topic: 'invitationtest.noise', payload: {} }],
  });

const setMetadata = (tenantId: string, metadata: unknown) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth.organization set metadata = $2 where id = $1::uuid', [
      tenantId,
      metadata === null ? null : JSON.stringify(metadata),
    ]),
  );

async function failureCodes(tenantId: string): Promise<string[]> {
  const queue = await openQueue();
  try {
    const { rows } = await queue.failures.list({ tenantId });
    return rows.filter((r) => r.job === INVITATION_EMAIL_JOB).map((r) => r.code);
  } finally {
    await queue.close({ timeoutMs: 1000 });
  }
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  tenants.push(ws.tenantId);
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  resetJobs();
}, 30_000);

describe('auth.invitation.email', () => {
  it('members.invite answers before any mail; the job mails once with the texts of invitationMessage and a link on the stored host', async () => {
    const email = `${unique('guest')}@example.test`;
    const as = app.as(ws.members.admin.session, ws.host);
    const res = await answer<{ id: string }>(as.call('members.invite', { email, roleIds: [] }));
    expect(res.status).toBe(200);
    expect(await readFakeInbox(email)).toEqual([]);

    const ran = ofJob(await run(ws.tenantId));
    expect(ran.map((r) => r.outcome)).toEqual(['done']);
    const box = await readFakeInbox(email);
    expect(box).toHaveLength(1);
    const expected = await invitationMessage(email, {
      inviter: ws.members.admin.email,
      organization: (
        await withConn('migrator', 'platform', (c) =>
          c.query('select name from auth.organization where id = $1::uuid', [ws.tenantId]),
        )
      )[0]?.name as string,
      link: `https://${ws.host}/accept-invitation?id=${res.data.id}`,
    });
    expect(box[0]).toMatchObject({
      to: email,
      subject: expected.subject,
      html: expected.html,
      text: expected.text,
    });
    expect(APP_DOMAIN).not.toContain(':');
    expect(box[0]?.text).toContain(`https://${ws.host}/accept-invitation?id=${res.data.id}`);

    // A second run mails nothing; a rerun of the handler after a crash neither (same key).
    expect(ofJob(await run(ws.tenantId))).toEqual([]);
    const event = (
      await withConn('admin', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        const rows = await c.query(
          `select id::text, created_at from tenant.outbox
            where topic = 'invitation.create' and payload->>'id' = $1`,
          [res.data.id],
        );
        await c.query('rollback');
        return rows;
      })
    )[0] as { id: string; created_at: Date };
    const ctx = {
      job: INVITATION_EMAIL_JOB,
      tenantId: ws.tenantId,
      event: {
        id: event.id,
        topic: 'invitation.create',
        payload: { id: res.data.id, email },
        createdAt: event.created_at,
      },
      idempotencyKey: `${INVITATION_EMAIL_JOB}:${event.id}`,
    } as unknown as JobContext;
    await sendInvitationEmail(ctx);
    expect(await readFakeInbox(email)).toHaveLength(1);
  }, 60_000);

  it('a cancelled invitation sends nothing', async () => {
    const email = `${unique('cancel')}@example.test`;
    const as = app.as(ws.members.admin.session, ws.host);
    const res = await answer<{ id: string }>(as.call('members.invite', { email, roleIds: [] }));
    expect(res.status).toBe(200);
    const revoked = await as.call('members.revokeInvitation', { invitationId: res.data.id });
    expect(revoked.status).toBe(200);
    expect(ofJob(await run(ws.tenantId)).map((r) => r.outcome)).toEqual(['done']);
    expect(await readFakeInbox(email)).toEqual([]);
  }, 60_000);

  it('an expired invitation sends nothing', async () => {
    const email = `${unique('expired')}@example.test`;
    const as = app.as(ws.members.admin.session, ws.host);
    const res = await answer<{ id: string }>(as.call('members.invite', { email, roleIds: [] }));
    expect(res.status).toBe(200);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update auth.invitation set expires_at = now() - interval '1 minute' where id = $1::uuid`,
        [res.data.id],
      ),
    );
    expect(ofJob(await run(ws.tenantId)).map((r) => r.outcome)).toEqual(['done']);
    expect(await readFakeInbox(email)).toEqual([]);
  }, 60_000);

  it('an unknown invitation and an invitation of another tenant send nothing', async () => {
    const other = await bare();
    const foreignEmail = `${unique('foreign')}@example.test`;
    const foreignId = await other.invite(foreignEmail);
    await writeInvitationEvent(ws.tenantId, { id: newId(), email: 'nobody@example.test' });
    await writeInvitationEvent(ws.tenantId, { id: foreignId, email: foreignEmail });
    await writeInvitationEvent(ws.tenantId, { id: 'not-an-id' });
    expect(ofJob(await run(ws.tenantId)).map((r) => r.outcome)).toEqual(['done', 'done', 'done']);
    expect(await readFakeInbox(foreignEmail)).toEqual([]);
    expect(await readFakeInbox('nobody@example.test')).toEqual([]);
    // The foreign invitation is mailed by its own tenant's job only.
    expect(ofJob(await run(other.tenantId)).map((r) => r.outcome)).toEqual(['done']);
    expect(await readFakeInbox(foreignEmail)).toHaveLength(1);
  }, 90_000);

  it('no stored host, and a stored host of another tenant, fail with no_host and send nothing', async () => {
    const t = await bare();
    const other = await bare();
    await setMetadata(t.tenantId, null);
    const first = `${unique('nohost')}@example.test`;
    await t.invite(first);
    const ranFirst = ofJob(await run(t.tenantId));
    expect(ranFirst.length).toBeGreaterThan(1);
    expect(ranFirst.every((r) => r.outcome === 'failed')).toBe(true);
    expect(await readFakeInbox(first)).toEqual([]);
    expect(await failureCodes(t.tenantId)).toEqual(['no_host']);

    await setMetadata(t.tenantId, { host: other.host });
    const second = `${unique('elsewhere')}@example.test`;
    await t.invite(second);
    const ranSecond = ofJob(await run(t.tenantId));
    expect(ranSecond.every((r) => r.outcome === 'failed')).toBe(true);
    expect(await readFakeInbox(second)).toEqual([]);
    expect(await failureCodes(t.tenantId)).toEqual(['no_host', 'no_host']);
    // Neither the address nor the host is in a failure.
    const queue = await openQueue();
    try {
      const { rows } = await queue.failures.list({ tenantId: t.tenantId });
      const text = JSON.stringify(rows);
      expect(text).not.toContain(first);
      expect(text).not.toContain(second);
      expect(text).not.toContain(other.host);
    } finally {
      await queue.close({ timeoutMs: 1000 });
    }
  }, 90_000);

  it('a stored host that is more than a bare hostname (a port, a final dot, a path, a user) fails with no_host and sends nothing', async () => {
    // `resolveTenant` drops a port and a final dot before it looks a name up: without the check
    // of the job, `<host>:8443` would be confirmed as the tenant's host and mailed with the port.
    const t = await bare();
    const stored = [`${t.host}:8443`, `${t.host}.`, `${t.host}/x`, `someone@${t.host}`];
    const invited: string[] = [];
    for (const host of stored) {
      await setMetadata(t.tenantId, { host });
      const email = `${unique('shape')}@example.test`;
      invited.push(email);
      await t.invite(email);
      const ran = ofJob(await run(t.tenantId));
      expect(ran.length, host).toBeGreaterThan(1);
      expect(
        ran.every((r) => r.outcome === 'failed'),
        host,
      ).toBe(true);
      expect(await readFakeInbox(email), host).toEqual([]);
    }
    expect(await failureCodes(t.tenantId)).toEqual(stored.map(() => 'no_host'));

    // Control: the bare hostname of the same tenant is mailed.
    await setMetadata(t.tenantId, { host: t.host });
    const email = `${unique('shapeok')}@example.test`;
    const id = await t.invite(email);
    expect(ofJob(await run(t.tenantId)).map((r) => r.outcome)).toEqual(['done']);
    const box = await readFakeInbox(email);
    expect(box).toHaveLength(1);
    expect(box[0]?.text).toContain(`https://${t.host}/accept-invitation?id=${id}`);
    for (const address of invited) expect(await readFakeInbox(address)).toEqual([]);
  }, 120_000);

  it('a send that fails leaves the address in no failure and no log line, and every attempt carries the same idempotency key', async () => {
    const t = await bare();
    const email = `${unique('unsent')}@example.test`;
    const id = await t.invite(email);
    // The provider is down in two ways: the call throws with the address in its text, then it
    // answers 500 with the address in its body.
    let calls = 0;
    const fetchMock = vi.fn(async (_url: unknown, _init?: RequestInit) => {
      calls++;
      if (calls % 2 === 1) throw new Error(`connect failed while mailing ${email}`);
      return new Response(JSON.stringify({ message: `cannot deliver to ${email}` }), {
        status: 500,
      });
    });
    const logged: string[] = [];
    const spies = (['error', 'warn', 'log', 'info'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    process.env.RESEND_API_KEY = 'test-key-not-real';
    let ran: RanJob[];
    try {
      ran = ofJob(await run(t.tenantId));
    } finally {
      delete process.env.RESEND_API_KEY;
      vi.unstubAllGlobals();
      for (const spy of spies) spy.mockRestore();
    }
    expect(ran.length).toBeGreaterThan(1);
    expect(ran.every((r) => r.outcome === 'failed')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(ran.length);
    // Control: the provider was really asked to mail this address, each time under the one key
    // of the event, so an attempt that did reach the provider is not mailed again by the next.
    const keys = new Set<string | null>();
    for (const [, init] of fetchMock.mock.calls) {
      expect(String(init?.body)).toContain(email);
      expect(String(init?.body)).toContain(`/accept-invitation?id=${id}`);
      keys.add(new Headers(init?.headers).get('idempotency-key'));
    }
    // Tenant mail (T09C) gives the provider the job's key under the tenant's id.
    expect([...keys]).toEqual([`${t.tenantId}:${INVITATION_EMAIL_JOB}:${ran[0]?.ref}`]);

    expect(logged.some((line) => line.startsWith('job.failed '))).toBe(true);
    expect(logged.join('\n')).not.toContain(email);
    const queue = await openQueue();
    try {
      const { rows } = await queue.failures.list({ tenantId: t.tenantId });
      expect(rows.filter((r) => r.job === INVITATION_EMAIL_JOB)).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toContain(email);
    } finally {
      await queue.close({ timeoutMs: 1000 });
    }
    expect(await readFakeInbox(email)).toEqual([]);
  }, 90_000);

  it('the link is http://<host>:<port> for APP_DOMAIN=localhost:3000', async () => {
    const t = await bare();
    const localHost = `${unique('loc')}.localhost`;
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
         values ($1, $2::uuid, 'custom', 'active', now())`,
        [localHost, t.tenantId],
      ),
    );
    await setMetadata(t.tenantId, { host: localHost });
    const email = `${unique('local')}@example.test`;
    const id = await t.invite(email);
    const saved = process.env.APP_DOMAIN;
    process.env.APP_DOMAIN = 'localhost:3000';
    try {
      expect(ofJob(await run(t.tenantId)).map((r) => r.outcome)).toEqual(['done']);
    } finally {
      process.env.APP_DOMAIN = saved;
    }
    const box = await readFakeInbox(email);
    expect(box).toHaveLength(1);
    expect(box[0]?.text).toContain(`http://${localHost}:3000/accept-invitation?id=${id}`);
    expect(box[0]?.html).toContain(`http://${localHost}:3000/accept-invitation?id=${id}`);
  }, 60_000);
});

describe('sendEmail with an idempotency key', () => {
  it('writes one file per key in the fake inbox', async () => {
    const to = `${unique('key')}@example.test`;
    // Platform mail (T09C: every send chooses); the key now rides in the message.
    const message = { to, subject: 'Once', html: '<b>x</b>', text: 'x', platform: true as const };
    await sendEmail({ ...message, idempotencyKey: `k:${to}` });
    await sendEmail({ ...message, idempotencyKey: `k:${to}` });
    expect(await readFakeInbox(to)).toHaveLength(1);
    await sendEmail({ ...message, idempotencyKey: `k2:${to}` });
    await sendEmail(message);
    expect(await readFakeInbox(to)).toHaveLength(3);
  });
});
