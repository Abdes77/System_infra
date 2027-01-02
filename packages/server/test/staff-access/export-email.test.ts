// The email to a tenant's admins about a staff export (T12HS13; autobuild/SPEC.md Q12.96): the outbox handler
// `tenant.exported` mails `tenantAdmins`, each in the language of their notification settings, once per event,
// and names the workspace, the time and where to read more: no file, no link, nobody of the staff. A closed or
// gone tenant gets none. Who writes the event: packages/server-admin/test/lifecycle/export-notice.test.ts.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, processOutbox, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { tenantExported } from '../../src/export-notice.ts';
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

  afterEach(() => vi.unstubAllEnvs());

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

  it('goes to the two admins and no member, each in their language, without the file or the staff', async () => {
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

  it('is not sent for a closed or an unknown tenant, and the event ends', async () => {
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
