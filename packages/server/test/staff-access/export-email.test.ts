// The email to a tenant's admins about a staff export (T12HS13; autobuild/SPEC.md Q12.96): the outbox handler
// `tenant.exported` mails `tenantAdmins`, each in the language of their notification settings, once per event,
// and names the workspace, the time and where to read more: no file, no link, nobody of the staff. A closed or
// gone tenant gets none, and the one of a closed tenant waits in the real queue until it is opened again. Who
// writes the event: packages/server-admin/test/lifecycle/export-notice.test.ts.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, processOutbox, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { rebuildPointers } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { tenantExported } from '../../src/export-notice.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { writeUserSettings } from '../../src/notifications/prefs.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff, supportStaffMember } from '../support/staff-member.ts';

const actor = { userId: null, staffId: null, requestId: 'export-email-test' };
const EXPORTED_AT = '2026-12-30T08:15:42.000Z';

describe('the email about a staff export', () => {
  let ws: Workspace;
  let staffId = '';
  let staffEmail = '';

  const change = (topic: string, apply: (tx: TenantWriteTx) => Promise<void>) =>
    commitChange(ws.db, {
      // By the staff member who asked, as the end of an export writes it.
      actor: { userId: null, staffId, requestId: newId() },
      action: topic,
      object: { kind: 'tenant', id: ws.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply,
      audit: () => ({}),
      events: () => [{ topic, payload: { operationId: newId(), exportedAt: EXPORTED_AT } }],
    });

  beforeAll(async () => {
    ws = await crmWorkspace();
    staffId = await supportStaffMember();
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query('select email from staff."user" where id = $1::uuid', [staffId]),
    );
    staffEmail = String(row?.email);
    expect(staffEmail).toContain('@');
    // Two admins: the "mover" beside the one of the workspace, who reads German.
    await setUserRoles(ws.db, actor, ws.mover.userId, [ROLE_IDS.viewer, ROLE_IDS.admin]);
    await change('test.language', (tx) => writeUserSettings(tx, ws.mover.userId, { locale: 'de' }));
    return removeSupportStaff;
  }, 120_000);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    resetJobs();
    await closeJobsHarness();
  });

  const inboxes = () =>
    Promise.all(
      [ws.members.admin, ws.mover, ws.members.sales, ws.members.viewer].map((m) =>
        readFakeInbox(m.email),
      ),
    );
  const counts = async () => (await inboxes()).map((inbox) => inbox.length);
  const exported = () => change('tenant.exported', async () => {});
  const drain = () => processOutbox({ handlers: outboxHandlers, tenantId: ws.tenantId });
  const event = (payload: unknown = { operationId: newId(), exportedAt: EXPORTED_AT }) => ({
    id: newId(),
    tenantId: ws.tenantId,
    topic: 'tenant.exported',
    payload: payload as never,
    attempts: 0,
  });
  const setStatus = (status: 'active' | 'closed') =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenants set status = $2, closed_at = case when $2 = 'closed' then now() end
          where id = $1::uuid`,
        [ws.tenantId, status],
      ),
    );

  /** The mail provider answers `status(to)` and the error `name`; the addresses it accepted a message for. */
  const provider = (status: (to: string) => number, name?: string): string[] => {
    const accepted: string[] = [];
    vi.stubEnv('RESEND_API_KEY', 'test-key-not-real');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const to = String([JSON.parse(String(init.body)).to].flat()[0]);
        const answer = status(to);
        if (answer === 200) accepted.push(to);
        return new Response(JSON.stringify({ name }), { status: answer });
      }),
    );
    return accepted;
  };
  const auditLog = (on: boolean) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, features)
         values ($1::uuid, jsonb_build_object('audit.log', $2::boolean))
         on conflict (tenant_id) do update
           set features = platform.tenant_overrides.features || excluded.features`,
        [ws.tenantId, on],
      ),
    );

  it('goes to the two admins and no member, each in their language, without the file or the staff', async () => {
    await auditLog(true);
    const before = await counts();
    await exported();
    expect((await drain()).failed).toBe(0);
    const after = await inboxes();
    expect(after.map((inbox, i) => inbox.length - (before[i] ?? 0))).toEqual([1, 1, 0, 0]);

    const [name] = await withConn('migrator', 'platform', (c) =>
      c.query('select name from platform.tenants where id = $1::uuid', [ws.tenantId]),
    );
    const [english, german] = [after[0]?.at(-1), after[1]?.at(-1)];
    expect(english?.html).toMatch(/<html[^>]*lang="en"/);
    expect(german?.html).toMatch(/<html[^>]*lang="de"/);
    for (const mail of [english, german]) {
      expect(mail?.subject).toContain(String(name?.name));
      expect(mail?.text).toContain('2026-12-30 08:15 UTC');
      expect(mail?.text).toContain('audit log');
      const all = `${mail?.subject}\n${mail?.html}\n${mail?.text}`;
      expect(all).not.toMatch(/href=|https?:\/\/(?!www\.w3\.org)|\.tar\.gz|exports\//);
      expect(all).not.toContain(staffEmail);
      expect(all).not.toContain(staffId);
    }
  });

  it('is sent once: a second delivery of the event sends nothing', async () => {
    const one = event();
    const before = await counts();
    await tenantExported(one);
    const once = await counts();
    expect(once.map((n, i) => n - (before[i] ?? 0))).toEqual([1, 1, 0, 0]);
    await tenantExported(one);
    expect(await counts()).toEqual(once);
  });

  it('that cannot be sent is tried again', async () => {
    const one = event();
    const before = await counts();
    const blocker = join(await mkdtemp(join(tmpdir(), 'export-email-')), 'file');
    await writeFile(blocker, 'x');
    vi.stubEnv('FAKE_INBOX_DIR', blocker);
    await expect(tenantExported(one)).rejects.toThrow(/2 of 2 emails failed/);
    vi.unstubAllEnvs();
    await tenantExported(one);
    expect((await counts()).map((n, i) => n - (before[i] ?? 0))).toEqual([1, 1, 0, 0]);
  });

  it('names the audit log only where the workspace has it', async () => {
    await auditLog(false);
    try {
      await tenantExported(event());
    } finally {
      await auditLog(true);
    }
    const text = (await readFakeInbox(ws.members.admin.email)).at(-1)?.text;
    expect(text).toContain('2026-12-30 08:15 UTC');
    expect(text).not.toContain('audit log');
  });

  it('that reached one of the two goes to the other alone when the event repeats', async () => {
    const one = event();
    // The first of the two, so that a failure is seen to hold nobody up.
    let broken = ws.members.admin.email;
    const sent = provider((to) => (to === broken ? 500 : 200));
    await expect(tenantExported(one)).rejects.toThrow(/1 of 2 emails failed/);
    expect(sent).toEqual([ws.mover.email]);
    broken = '';
    await tenantExported(one);
    const calls = vi
      .mocked(fetch)
      .mock.calls.map(
        ([, init]) => new Headers((init as RequestInit).headers).get('idempotency-key') ?? '',
      );
    const keys = calls.slice(0, 2);
    // One key for each person, the same in the repeat: the provider sends nobody a second one.
    expect(new Set(keys).size).toBe(2);
    expect(calls.slice(2)).toEqual(keys);
  });

  it('refused for one address goes to the other, and the event ends', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sent = provider((to) => (to === ws.mover.email ? 422 : 200));
    await tenantExported(event());
    expect(sent).toEqual([ws.members.admin.email]);
    expect(warned).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warned.mock.calls)).toContain('provider_422');
    expect(JSON.stringify(warned.mock.calls)).not.toContain('@');
  });

  it('whose key the provider holds with another text is over; one under way is tried again', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    provider(() => 409, 'invalid_idempotent_request');
    await tenantExported(event());
    expect(warned).toHaveBeenCalledTimes(2);
    for (const name of ['concurrent_idempotent_requests', undefined]) {
      provider(() => 409, name);
      await expect(tenantExported(event())).rejects.toThrow(/2 of 2 emails failed/);
    }
  });

  it('refused for every admin is a failure: nobody of the workspace was told', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const status of [400, 422]) {
      provider(() => status);
      await expect(tenantExported(event())).rejects.toThrow(/none of 2 admins was told/);
    }
    expect(warned).toHaveBeenCalledTimes(4);
  });

  it('has a clean name in its subject, and counts as an email of the workspace', async () => {
    const platform = (sql: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(sql, params));
    const counted = async () =>
      Number(
        (
          await platform(
            `select coalesce(sum(value), 0)::int as n from platform.usage_daily
              where tenant_id = $1::uuid and metric = 'emails_sent'`,
            [ws.tenantId],
          )
        )[0]?.n,
      );
    const rename = (name: unknown) =>
      platform('update platform.tenants set name = $2 where id = $1::uuid', [ws.tenantId, name]);
    const [was] = await platform('select name from platform.tenants where id = $1::uuid', [
      ws.tenantId,
    ]);
    const before = await counted();
    await rename('Ac\r\nme "<x>"');
    try {
      await tenantExported(event());
    } finally {
      await rename(was?.name);
    }
    expect((await readFakeInbox(ws.members.admin.email)).at(-1)?.subject).toBe(
      'The data of Ac me x was exported by our staff',
    );
    expect(await counted()).toBe(before + 2);
  });

  it('refused because of our own key or sender is a failure, not an end', async () => {
    for (const status of [401, 403]) {
      provider(() => status);
      await expect(tenantExported(event())).rejects.toThrow(/2 of 2 emails failed/);
    }
  });

  it('waits in the queue while the workspace is closed, and is sent when it is opened again', async () => {
    registerServerJobs();
    const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    await run();
    const before = await counts();
    await setStatus('closed');
    try {
      await exported();
      await run();
      expect(await counts()).toEqual(before);
    } finally {
      await setStatus('active');
    }
    await rebuildPointers({ tenantId: ws.tenantId });
    await run();
    const after = (await counts()).map((n, i) => n - (before[i] ?? 0));
    expect(after).toEqual([1, 1, 0, 0]);
    await rebuildPointers({ tenantId: ws.tenantId });
    await run();
    expect((await counts()).map((n, i) => n - (before[i] ?? 0))).toEqual(after);
  }, 60_000);

  it('is not sent by the handler for a closed or an unknown tenant', async () => {
    const before = await counts();
    await setStatus('closed');
    try {
      await tenantExported(event());
    } finally {
      await setStatus('active');
    }
    await tenantExported({ ...event(), tenantId: newId() });
    expect(await counts()).toEqual(before);
  });

  it('refuses an event without a time, so the outbox keeps it', async () => {
    for (const payload of [null, {}, { exportedAt: 5 }, { exportedAt: 'soon' }]) {
      await expect(tenantExported(event(payload))).rejects.toThrow(/no time/);
    }
  });
});
