// The job `screens.share.send` (step TAS5S07r) on a real workspace, through the queue: who gets a
// mail and what is in it, every way a share ends without one, and that a copy holds only what the
// sender may export at that moment. `sales` shares and exports what they read unless a case gives
// them another role. The crash points are in `crash.test.ts`.
import { platformApi, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { jobByName } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { addOrganizationMember } from '../../src/auth/index.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { notificationText } from '../../src/notifications/text.ts';
import { defineScreensShareSend, type SendDeps, shareSendRun } from '../../src/share/send.ts';
import { revokeShare, SCREENS_SHARE_SEND_JOB } from '../../src/share/store.ts';
import { suppress } from '../email/tenant-support.ts';
import { inTenant, type PrintWorkspace } from '../print/support.ts';
import { reportEnv, setFeatures } from '../reports/support.ts';
import {
  ago,
  closeSend,
  deal,
  dealScreen,
  dropQueued,
  endLeases,
  holdRoles,
  logOf,
  mailEnv,
  moveToNewUnit,
  onTrialWithout,
  outsider,
  overdueFor,
  Provider,
  publishBranchLabel,
  publishPlainExport,
  queueAgain,
  ROLES,
  readOnlyWith,
  rendererThat,
  rowOf,
  runContext,
  runQueue,
  sendWorkspace,
  setRecipient,
  setShare,
  setStage,
  settleJobs,
  shareCopy,
  shareLink,
  statesOf,
  status,
  toldOf,
  trialOver,
  wholeScreen,
} from './send-support.ts';
import { auditOf, endMembership, eventsOf, personActor } from './support.ts';

/** Seams: `asked` runs before each read of the sender's rights; how often `tenant_runtime` was. */
const seam = vi.hoisted(() => ({
  asked: null as null | (() => void | Promise<void>),
  runtimes: 0,
}));
vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  return {
    ...real,
    recipientAccess: async (...args: Parameters<typeof real.recipientAccess>) => {
      await seam.asked?.();
      return real.recipientAccess(...args);
    },
  };
});
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        tenant_runtime: (tenantId: string) => {
          seam.runtimes += 1;
          return api.tenant_runtime(tenantId);
        },
      };
    },
  };
});

const NOT_SENT = 'screens.share.not_sent';
const RIGHTS_CHANGED = 'screens.share.rights_changed';
const EXPORT_LINE =
  'Records that the sender may not export are not in this copy, and no figure counts them.';

const stubEnv = reportEnv();
const provider = new Provider();
let ws: PrintWorkspace;
let sender: string;
let since = 0;
let cut: SendDeps['cut'] = wholeScreen;
let marks = 0;
/** The start of the names of one case's deals. */
const newMark = () => `Mk${since}x${++marks}`;

// Everything printed while the cases run, for the case that looks for what must not be there.
const printed: string[] = [];

beforeAll(async () => {
  stubEnv();
  mailEnv();
  await provider.open();
  ws = await sendWorkspace();
  sender = ws.members.sales.userId;
  resetJobs();
  defineScreensShareSend({ cut: (...args) => cut(...args) });
  await settleJobs(ws);
}, 240_000);
beforeEach(() => {
  stubEnv();
  mailEnv();
  cut = wholeScreen;
  since = Date.now();
  for (const method of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      printed.push(args.map((a) => (a instanceof Error ? a.stack : JSON.stringify(a))).join(' '));
    });
  }
});
afterEach(() => {
  seam.asked = null;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await provider.close();
  await closeSend(ws);
}, 60_000);

const inbox = (address: string) => readFakeInboxSince(address, since);
const pdfs = () => readFakePdfs().filter((pdf) => Date.parse(pdf.at) >= since);
/** The one PDF made in this case. */
const onlyPdf = (): string => {
  const made = pdfs();
  expect(made).toHaveLength(1);
  return made[0]?.html ?? '';
};
/** Nobody of the share got a mail, and it ended as `end` with the owner told by `kind`. */
async function endedUnsent(
  id: string,
  end: { state: string; code: string },
  kind: string | null = NOT_SENT,
): Promise<void> {
  const row = await rowOf(ws, id);
  expect(row).toMatchObject({ ...end, note: null, sentAt: expect.any(String) });
  expect(new Set(row.recipients.map((r) => r.state))).toEqual(new Set(['cancelled']));
  for (const { address } of row.recipients) expect(await inbox(address)).toEqual([]);
  expect(await logOf(ws, id)).toEqual([]);
  const notSent = row.recipients.length;
  expect(await toldOf(ws, id)).toEqual(
    kind === null
      ? []
      : [{ kind, user_id: row.ownerId, subject: { shareId: id, sent: 0, notSent } }],
  );
  const finished = (await auditOf(ws.tenantId, id)).filter(
    (a) => a.action === 'screen.share_finished',
  );
  expect(finished.map((a) => a.detail)).toEqual([{ shareId: id, ...end, sent: 0, notSent }]);
}
/** Loads the sender's rights through the shared caches of this process, as a request does. */
const warmCaches = (userId = sender) => recipientAccess(ws.db, ws.tenantId, userId, 'warm');

describe('the send job', () => {
  it('is defined once, on queue bulk and of the feature assistant.share', () => {
    const job = jobByName(SCREENS_SHARE_SEND_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'assistant.share' });
    defineScreensShareSend({ cut: wholeScreen });
    expect(jobByName(SCREENS_SHARE_SEND_JOB)).toBe(job);
  });

  it('mails a link to a member and to an outsider, who is told that they cannot open it', async () => {
    const member = ws.members.viewer.email;
    const guest = outsider();
    const id = await shareLink(ws, [member.toUpperCase(), guest], { note: 'Look at March.' });
    expect(await runQueue(ws)).toEqual(['done']);
    const [toMember] = await inbox(member);
    const [toGuest] = await inbox(guest);
    for (const mail of [toMember, toGuest]) {
      expect(mail?.text).toContain(`https://${ws.host}/shared/${id}`);
      expect(mail?.text).toContain('> Look at March.');
      expect(mail?.subject).toContain('"Quarter"');
      expect(mail?.subject).toContain(ws.members.sales.email);
      expect(mail?.attachments).toEqual([]);
      expect(mail?.tenantId).toBe(ws.tenantId);
    }
    expect(toMember?.text).not.toContain('Only people who can sign in');
    expect(toGuest?.text).toContain('Only people who can sign in');
    expect((await logOf(ws, id)).map((m) => [m.audience, m.status, m.kind])).toEqual([
      ['member', 'sent', 'screen_share'],
      ['external', 'sent', 'screen_share'],
    ]);
    const row = await rowOf(ws, id);
    expect(row).toMatchObject({ state: 'done', code: null, note: null });
    expect(Date.parse(row.sentAt ?? '')).toBeGreaterThanOrEqual(since);
    expect(row.recipients.map((r) => r.messageId)).toEqual((await logOf(ws, id)).map((m) => m.id));
    expect(row.recipients[0]).toMatchObject({ state: 'sent', audience: 'member', tries: 1 });
    expect(row.recipients[0]).not.toHaveProperty('leaseId');
    expect(await toldOf(ws, id)).toEqual([]);
    expect(pdfs()).toEqual([]);
  });

  it.each([
    { what: 'holds a web address', name: 'Support https://evil.test/a' },
    { what: 'shows nothing', name: '\u200b\u2060' },
  ])('names a sender whose name $what by their e-mail address', async ({ name: typed }) => {
    const rename = (name: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update auth."user" set name = $2 where id = $1::uuid', [sender, name]),
      );
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string }>('select name from auth."user" where id = $1::uuid', [sender]),
    );
    const before = row?.name ?? '';
    const guest = outsider();
    await rename(typed);
    try {
      await shareLink(ws, [guest]);
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await rename(before);
    }
    const [mail] = await inbox(guest);
    const { email } = ws.members.sales;
    expect(mail?.subject).toBe(`${email} shared "Quarter" with you`);
    expect(mail?.text).toContain(`${email} shared a screen of the workspace`);
    expect(`${mail?.subject}${mail?.text}`).not.toContain('evil.test');
  });

  it('mails five addresses once each', async () => {
    const guests = Array.from({ length: 5 }, (_, i) => outsider(`g${i}`));
    const id = await shareLink(ws, guests);
    expect(await runQueue(ws)).toEqual(['done']);
    for (const guest of guests) expect(await inbox(guest)).toHaveLength(1);
    expect(await statesOf(ws, id)).toEqual(['sent', 'sent', 'sent', 'sent', 'sent']);
    expect((await logOf(ws, id)).map((m) => m.recipient)).toEqual(guests);
  });

  it('mails a copy as one PDF with the values of now, no link in the mail', async () => {
    const mark = newMark();
    await deal(ws, mark, 'before', 'won', 123400);
    const guests = [outsider(), ws.members.viewer.email];
    const id = await shareCopy(ws, mark, guests);
    await deal(ws, mark, 'after', 'lead', 100000);
    expect(await runQueue(ws)).toEqual(['done']);
    const html = onlyPdf();
    expect(html).toContain('Quarter');
    expect(html).toContain(`${mark} before`);
    expect(html).toContain(`${mark} after`);
    expect(html).toContain('€2,234.00');
    expect(html).not.toContain(EXPORT_LINE);
    for (const guest of guests) {
      const [mail, ...more] = await inbox(guest);
      expect(more).toEqual([]);
      expect(mail?.attachments).toEqual(['shared-screen.pdf']);
      expect(mail?.text).toContain('may export, as it was when the PDF was made');
      expect(mail?.text).not.toContain('parts of the screen');
      expect(mail?.text).not.toContain('/shared/');
      expect(mail?.text).not.toContain(mark);
    }
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
  });

  it('cuts the stored screen with the rights of the sender and says in the mail what is gone', async () => {
    const mark = newMark();
    await deal(ws, mark, 'one');
    const guest = outsider();
    const seen: unknown[] = [];
    cut = async (access, features, screen) => {
      seen.push(access.config.heldRoleIds, features.includes('records.csv'), screen);
      return { ...(await wholeScreen(access, features, screen)), removed: 2 };
    };
    const id = await shareCopy(ws, mark, [guest]);
    const { screen } = await rowOf(ws, id);
    await runQueue(ws);
    expect(seen).toEqual([[ROLES.plain], true, screen]);
    expect((await inbox(guest))[0]?.text).toContain('2 parts of the screen are not in it.');
    const kept = JSON.stringify([await auditOf(ws.tenantId, id), await eventsOf(ws.tenantId, id)]);
    expect(kept).not.toMatch(/missing|removed/);
  });

  it('is written in the language of the share', async () => {
    const guest = outsider();
    await shareLink(ws, [guest], { lang: 'ar', title: null });
    await runQueue(ws);
    const [mail] = await inbox(guest);
    expect(mail?.html).toMatch(/<html[^>]*dir="rtl"/);
    expect(mail?.subject).toContain('Shared screen');
  });

  it('ends without a word when the sender has left', async () => {
    const id = await shareLink(ws, [outsider()], { note: 'secret' }, ws.members.limited.userId);
    await endMembership(ws.tenantId, ws.members.limited.userId);
    expect(await runQueue(ws)).toEqual(['done']);
    await endedUnsent(id, { state: 'failed', code: 'member_missing' }, null);
  });

  it('sends nothing of a share taken back before the run', async () => {
    const id = await shareLink(ws, [outsider(), outsider()], { note: 'secret' });
    await revokeShare(ws.db, personActor(sender), sender, id);
    expect(await runQueue(ws)).toEqual(['done']);
    await endedUnsent(id, { state: 'done', code: 'revoked' });
  });

  it('sends nothing of an expired share', async () => {
    const id = await shareLink(ws, [outsider()], { note: 'secret' });
    await setShare(ws, id, 'expires_at = $3::timestamptz', [ago(1000)]);
    expect(await runQueue(ws)).toEqual(['done']);
    await endedUnsent(id, { state: 'done', code: 'expired' });
  });

  it('sends no copy from a workspace that may not export any more, and still a link', async () => {
    const copy = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    const guest = outsider();
    await shareLink(ws, [guest]);
    await setFeatures(ws.tenantId, { 'records.csv': false });
    try {
      expect(await runQueue(ws)).toEqual(['done', 'done']);
    } finally {
      await setFeatures(ws.tenantId, { 'records.csv': true });
    }
    await endedUnsent(copy, { state: 'failed', code: 'no_export' });
    expect(pdfs()).toEqual([]);
    expect(await inbox(guest)).toHaveLength(1);
  });

  it('ends a copy rights_changed after a role change, whatever the shared caches hold', async () => {
    const copy = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' });
    const guest = outsider();
    await shareLink(ws, [guest]);
    await warmCaches();
    await holdRoles(ws, sender, [ROLES.plain, ROLES.hiding]);
    try {
      // The shared caches still answer the roles of before.
      expect((await warmCaches())?.access.config.heldRoleIds).toEqual([ROLES.plain]);
      expect(await runQueue(ws)).toEqual(['done', 'done']);
    } finally {
      await holdRoles(ws, sender, [ROLES.plain]);
    }
    await endedUnsent(copy, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
    expect(pdfs()).toEqual([]);
    expect(await inbox(guest)).toHaveLength(1);
  });

  it('ends a copy rights_changed after an attribute change, whatever the shared caches hold', async () => {
    const copy = await shareCopy(ws, newMark(), [outsider()]);
    const before = (await warmCaches())?.access.attributesHash;
    await moveToNewUnit(ws, sender);
    expect((await warmCaches())?.access.attributesHash).toBe(before);
    expect(await runQueue(ws)).toEqual(['done']);
    await endedUnsent(copy, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
  });

  it('ends a copy rights_changed after a label was published, and claims no lost right', async () => {
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    // Past the shared caches, which may still answer what an earlier case changed.
    const rights = async () =>
      (
        await recipientAccess(ws.db, ws.tenantId, sender, newId(), null, {
          roles: createRoleCache(),
          attributes: createAttributeCache(),
        })
      )?.access;
    const before = await rights();
    await publishBranchLabel(ws, 'Office');
    try {
      expect(await runQueue(ws)).toEqual(['done']);
      const after = await rights();
      // Only the version of the set-up moved: the sender holds what they held.
      expect(after?.config.heldRoleIds).toEqual(before?.config.heldRoleIds);
      expect(after?.attributesHash).toBe(before?.attributesHash);
      expect(after?.configVersion).toBe((before?.configVersion ?? 0) + 1);
    } finally {
      await publishPlainExport(ws);
    }
    await endedUnsent(id, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
    expect(pdfs()).toEqual([]);
    const [told] = await toldOf(ws, id);
    expect(notificationText(`${told?.kind}.body`)).toMatch(/^Your rights or the set-up of the/);
    for (const part of ['title', 'body']) {
      expect(notificationText(`${told?.kind}.${part}`), part).not.toMatch(
        /you may|your access|lost|taken away/i,
      );
    }
  });

  it('stops at the next run when the rights change after two of four were sent', async () => {
    const guests = Array.from({ length: 4 }, () => outsider());
    const id = await shareCopy(ws, newMark(), guests);
    for (const n of [1, 2]) await setRecipient(ws, id, n, { state: 'sent' });
    await moveToNewUnit(ws, sender);
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'rights_changed', note: null });
    expect(await statesOf(ws, id)).toEqual(['sent', 'sent', 'cancelled', 'cancelled']);
    for (const guest of guests) expect(await inbox(guest)).toEqual([]);
    expect(await toldOf(ws, id)).toEqual([
      { kind: RIGHTS_CHANGED, user_id: sender, subject: { shareId: id, sent: 2, notSent: 2 } },
    ]);
  });

  it('ends a copy of which nothing is left', async () => {
    cut = async () => ({ screen: null, removed: 3, typeIds: [] });
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    expect(await runQueue(ws)).toEqual(['done']);
    await endedUnsent(id, { state: 'failed', code: 'nothing_left' });
    expect(pdfs()).toEqual([]);
  });

  it('ends a copy at once that is too large or has no renderer', async () => {
    const large = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await shareSendRun(runContext(ws, large), { cut: wholeScreen, copyMs: 0 });
    await endedUnsent(large, { state: 'failed', code: 'too_large' });
    // Its queued run finds it ended.
    expect(await runQueue(ws)).toEqual(['done']);
    vi.stubEnv('PDF_RENDERER_URL', 'ftp://nowhere');
    const missing = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    expect(await runQueue(ws)).toEqual(['done']);
    await endedUnsent(missing, { state: 'failed', code: 'renderer_missing' });
  });

  it('tries a copy again whose renderer fails, and ends it on the last attempt', async () => {
    // Nothing listens there.
    vi.stubEnv('PDF_RENDERER_URL', 'http://127.0.0.1:1');
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await expect(shareSendRun(runContext(ws, id), { cut: wholeScreen })).rejects.toThrow(
      'screen copy: renderer_failed',
    );
    expect(await statesOf(ws, id)).toEqual(['queued']);
    expect(await runQueue(ws)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    await endedUnsent(id, { state: 'failed', code: 'renderer_failed' });
  });

  it('ends a copy that cannot be cut on the last attempt', async () => {
    const tries: number[] = [];
    cut = async () => {
      tries.push(1);
      throw new Error('no cut');
    };
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await runQueue(ws);
    expect(tries).toHaveLength(5);
    await endedUnsent(id, { state: 'failed', code: 'copy_failed' });
  });

  it('ends no copy because the database of the workspace was busy, also on the last attempt', async () => {
    const mark = newMark();
    await deal(ws, mark, 'busy');
    const guest = outsider();
    const id = await shareCopy(ws, mark, [guest]);
    const busy = async () => {
      throw new TenantBusyError(1);
    };
    const last = runContext(ws, id, { attempt: 5, lastAttempt: true });
    await expect(shareSendRun(last, { cut: busy })).rejects.toBeInstanceOf(TenantBusyError);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', code: null, sentAt: null });
    expect(await statesOf(ws, id)).toEqual(['queued']);
    expect(await toldOf(ws, id)).toEqual([]);
    // The runner comes back after the wait.
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await statesOf(ws, id)).toEqual(['sent']);
    expect(await inbox(guest)).toHaveLength(1);
  });

  it('ends a link of a workspace without a host, and nothing is mailed', async () => {
    const metadata = (value: string | null) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update auth.organization set metadata = $2 where id = $1::uuid', [
          ws.tenantId,
          value,
        ]),
      );
    const id = await shareLink(ws, [outsider()], { note: 'secret' });
    await metadata(null);
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await metadata(JSON.stringify({ host: ws.host }));
    }
    await endedUnsent(id, { state: 'failed', code: 'no_host' });
  });

  it('goes on after a 422 on the first of three', async () => {
    provider.use();
    provider.override = (res, request) => {
      provider.override = null;
      status(422)(res, request);
    };
    const guests = [outsider('a'), outsider('b'), outsider('c')];
    const id = await shareLink(ws, guests);
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await statesOf(ws, id)).toEqual(['failed', 'sent', 'sent']);
    expect(provider.addresses()).toEqual(guests.slice(1));
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null, note: null });
    expect(await toldOf(ws, id)).toEqual([
      { kind: NOT_SENT, user_id: sender, subject: { shareId: id, sent: 2, notSent: 1 } },
    ]);
  });

  it('goes on after the repeat of a mail whose log row is failed', async () => {
    provider.use();
    provider.override = status(422);
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    await runQueue(ws);
    // As a run left it that died between the log's row and its own record.
    const { messageId = '' } = (await rowOf(ws, id)).recipients[0] ?? {};
    await setShare(ws, id, "state = 'queued', code = null, sent_at = null");
    await setRecipient(ws, id, 1, { state: 'sending', messageId, leaseUntil: ago(1) });
    await setRecipient(ws, id, 2, { state: 'queued' });
    provider.use();
    await setLogGone(id, 2);
    await queueAgain(ws, id);
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await statesOf(ws, id)).toEqual(['failed', 'sent']);
    expect(provider.arrived.map((r) => r.to)).toEqual([guests[1]]);
  });

  it('keeps what the mail path refused as the end of that address', async () => {
    const guests = [outsider('a'), outsider('b')];
    await suppress(ws.tenantId, guests[0] as string);
    const id = await shareLink(ws, guests);
    await runQueue(ws);
    expect(await statesOf(ws, id)).toEqual(['suppressed', 'sent']);
    expect(await inbox(guests[0] as string)).toEqual([]);
    expect((await toldOf(ws, id)).map((n) => n.kind)).toEqual([NOT_SENT]);
  });

  it('sends no further mail once the share is taken back between two addresses', async () => {
    provider.use();
    const guests = [outsider('a'), outsider('b'), outsider('c')];
    const id = await shareLink(ws, guests, { note: 'secret' });
    provider.override = (res, request) => {
      provider.override = null;
      void revokeShare(ws.db, personActor(sender), sender, id).then(() =>
        provider.keeping(res, request),
      );
    };
    expect(await runQueue(ws)).toEqual(['done']);
    expect(provider.addresses()).toEqual([guests[0]]);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: 'revoked', note: null });
    expect(await statesOf(ws, id)).toEqual(['sent', 'cancelled', 'cancelled']);
    expect(await toldOf(ws, id)).toEqual([
      { kind: NOT_SENT, user_id: sender, subject: { shareId: id, sent: 1, notSent: 2 } },
    ]);
  });

  it('never sends again to one at `sending` once the rights changed: waits, then asks the log', async () => {
    const id = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' });
    const claimed = { state: 'sending', claimedAt: ago(1000), tries: 1 } as const;
    const leaseUntil = new Date(Date.now() + 30_000).toISOString();
    await setRecipient(ws, id, 1, { ...claimed, leaseId: 'other', leaseUntil });
    await moveToNewUnit(ws, sender);
    // By hand: a run the queue continues in 30 seconds would end up among those of a later case.
    const waits = await shareSendRun(runContext(ws, id), { cut });
    expect(waits).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(waits?.again.afterSeconds).toBeGreaterThan(20);
    expect(waits?.again.afterSeconds).toBeLessThanOrEqual(30);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', note: 'secret' });
    expect(await statesOf(ws, id)).toEqual(['sending', 'queued']);
    await setRecipient(ws, id, 1, { leaseUntil: ago(1) });
    expect(await runQueue(ws)).toEqual(['done']);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'rights_changed', note: null });
    expect(await statesOf(ws, id)).toEqual(['unconfirmed', 'cancelled']);
    expect(await logOf(ws, id)).toEqual([]);
    expect((await toldOf(ws, id)).map((n) => n.kind)).toEqual([RIGHTS_CHANGED]);
  });

  it('is skipped while the feature is off, and stays unsent when it comes back', async () => {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    await setFeatures(ws.tenantId, { 'assistant.share': false });
    try {
      expect(await runQueue(ws)).toEqual(['skipped']);
    } finally {
      await setFeatures(ws.tenantId, { 'assistant.share': true });
    }
    expect(await runQueue(ws)).toEqual([]);
    expect(await inbox(guest)).toEqual([]);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', sentAt: null });
  });

  it('does nothing for a share that has ended, one without mails and an unknown one', async () => {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    await runQueue(ws);
    const ended = await rowOf(ws, id);
    const ready = await shareLink(ws, []);
    await queueAgain(ws, id);
    await queueAgain(ws, ready);
    await queueAgain(ws, 'no id');
    await queueAgain(ws, ws.tenantId);
    expect(await runQueue(ws)).toEqual(['done', 'done', 'done', 'done']);
    expect(await rowOf(ws, id)).toEqual(ended);
    expect((await rowOf(ws, ready)).state).toBe('ready');
    expect(await inbox(guest)).toHaveLength(1);
  });

  it('claims nothing more once its signal is aborted', async () => {
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    await shareSendRun(runContext(ws, id, { signal: AbortSignal.abort() }), { cut });
    expect(await statesOf(ws, id)).toEqual(['queued', 'queued']);
    provider.use();
    const stop = new AbortController();
    provider.override = (res, request) => {
      provider.keeping(res, request);
      res.once('close', () => stop.abort());
    };
    // The answer arrives before the abort or is cut off by it; either way the second waits.
    await shareSendRun(runContext(ws, id, { signal: stop.signal }), { cut }).catch(() => {});
    expect(provider.addresses()).toEqual([guests[0]]);
    expect((await statesOf(ws, id))[1]).toBe('queued');
    await setShare(ws, id, "state = 'done'");
    expect(await runQueue(ws)).toEqual(['done']);
  });

  it('leaves the next address to another run with less than 5 seconds left', async () => {
    provider.use();
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    const now = Date.now;
    let ahead = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now() + ahead);
    provider.override = (res, request) => {
      ahead = 15_500;
      provider.keeping(res, request);
    };
    expect(await shareSendRun(runContext(ws, id), { cut })).toEqual({ again: { afterSeconds: 1 } });
    expect(await statesOf(ws, id)).toEqual(['sent', 'queued']);
    vi.mocked(Date.now).mockRestore();
    provider.override = null;
    expect(await runQueue(ws)).toEqual(['done']);
    expect(provider.addresses()).toEqual(guests);
  });

  it('writes no address, title, note or screen into the audit log, an event or a log line', async () => {
    const mark = newMark();
    await deal(ws, mark, 'quiet');
    const guests = [outsider('quiet'), outsider('quiet')];
    const texts = { title: `Title ${mark}`, note: `Note ${mark}` };
    const id = await shareCopy(ws, mark, guests, texts);
    await runQueue(ws);
    const audit = (await auditOf(ws.tenantId, id)).filter((a) => a.action !== 'screen.share');
    const claimed = { shareId: id, audience: 'external' };
    const sent = { shareId: id, status: 'sent' };
    expect(audit.map((a) => [a.action, a.detail])).toEqual([
      ['screen.share_claimed', { ...claimed, n: 1 }],
      ['screen.share_sent', { ...sent, n: 1 }],
      ['screen.share_claimed', { ...claimed, n: 2 }],
      ['screen.share_sent', { ...sent, n: 2 }],
      ['screen.share_finished', { shareId: id, state: 'done', code: null, sent: 2, notSent: 0 }],
    ]);
    for (const { payload } of await eventsOf(ws.tenantId, id)) {
      expect(payload).toEqual({ shareId: id });
    }
    const written = `${JSON.stringify(audit)}\n${printed.join('\n')}`;
    for (const secret of [mark, '@mail.test', 'secret']) expect(written).not.toContain(secret);
  });

  // ---------- the right to export ----------

  /** The sender holds `roleId` for the time of `work`. */
  async function as(roleId: string, work: () => Promise<void>): Promise<void> {
    await holdRoles(ws, sender, [roleId]);
    try {
      await work();
    } finally {
      await holdRoles(ws, sender, [ROLES.plain]);
    }
  }

  it('puts only the deals the sender may export into rows and figures, and says so', async () => {
    const mark = newMark();
    await deal(ws, mark, 'a won', 'won', 110000);
    await deal(ws, mark, 'b lead', 'lead', 220000);
    await deal(ws, mark, 'c won', 'won', 330000);
    const guest = outsider();
    await as(ROLES.won, async () => {
      const id = await shareCopy(ws, mark, [guest]);
      expect(await runQueue(ws)).toEqual(['done']);
      expect(await statesOf(ws, id)).toEqual(['sent']);
    });
    const html = onlyPdf();
    expect(html).toContain(`${mark} a won`);
    expect(html).toContain(`${mark} c won`);
    expect(html).toContain('€4,400.00');
    expect(html).toContain(EXPORT_LINE);
    for (const not of [`${mark} b lead`, '2,200.00', '6,600.00']) expect(html).not.toContain(not);
    // Nothing counts as missing: the mail does not speak of parts.
    expect((await inbox(guest))[0]?.text).not.toContain('parts of the screen');
  });

  it('makes no copy for a sender who may export nothing of the types of the screen', async () => {
    const mark = newMark();
    await deal(ws, mark, 'unexported');
    await as(ROLES.none, async () => {
      const id = await shareCopy(ws, mark, [outsider()], { note: 'secret' });
      expect(await runQueue(ws)).toEqual(['done']);
      await endedUnsent(id, { state: 'failed', code: 'no_export' });
    });
    expect(pdfs()).toEqual([]);
  });

  it('sends the link of that same sender', async () => {
    const guest = outsider();
    const mark = newMark();
    await as(ROLES.none, async () => {
      const id = await shareLink(ws, [guest], { screen: dealScreen(mark) });
      expect(await runQueue(ws)).toEqual(['done']);
      expect((await inbox(guest))[0]?.text).toContain(`/shared/${id}`);
    });
  });

  it('ends rights_changed when a published role takes the right to export away', async () => {
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await warmCaches();
    await publishPlainExport(ws, { allow: false });
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await publishPlainExport(ws);
    }
    await endedUnsent(id, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
    expect(pdfs()).toEqual([]);
  });

  it('ends rights_changed when another role takes the right to export away', async () => {
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await warmCaches();
    await as(ROLES.none, async () => {
      expect(await runQueue(ws)).toEqual(['done']);
    });
    await endedUnsent(id, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
    expect(pdfs()).toEqual([]);
  });

  it('leaves out a deal that may not be exported any more when the PDF is made', async () => {
    const mark = newMark();
    await deal(ws, mark, 'stays won');
    const lost = await deal(ws, mark, 'was won');
    await as(ROLES.won, async () => {
      const id = await shareCopy(ws, mark, [outsider()]);
      await setStage(ws, lost, 'lead');
      await runQueue(ws);
      expect(await statesOf(ws, id)).toEqual(['sent']);
    });
    const html = onlyPdf();
    expect(html).toContain(`${mark} stays won`);
    expect(html).not.toContain(`${mark} was won`);
  });

  it('shows an amount the sender never sees neither in the PDF nor in the mail', async () => {
    const mark = newMark();
    await deal(ws, mark, 'hidden sum', 'won', 987654);
    const guest = outsider();
    await as(ROLES.hiding, async () => {
      const id = await shareCopy(ws, mark, [guest]);
      await runQueue(ws);
      expect(await statesOf(ws, id)).toEqual(['sent']);
    });
    const [mail] = await inbox(guest);
    const html = onlyPdf();
    expect(html).toContain(`${mark} hidden sum`);
    for (const amount of ['987654', '9876.54', '9,876', '9.9K']) {
      expect(html).not.toContain(amount);
      expect(`${mail?.subject}${mail?.html}${mail?.text}`).not.toContain(amount);
    }
  });

  it('mails a screen that names no record type, whatever the sender may export', async () => {
    const guest = outsider();
    await as(ROLES.none, async () => {
      const root = { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Only words' } } };
      const screen = { format: 1, title: '', root };
      const id = await shareCopy(ws, newMark(), [guest], { screen });
      await runQueue(ws);
      expect(await statesOf(ws, id)).toEqual(['sent']);
    });
    expect(onlyPdf()).toContain('Only words');
  });

  it('asks the platform for nothing while the row of a share that ends is locked', async () => {
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await moveToNewUnit(ws, sender);
    const ctx = runContext(ws, id);
    let commits = 0;
    let during = 0;
    const commit: typeof ctx.commit = async (change) => {
      commits += 1;
      const before = seam.runtimes;
      try {
        return await ctx.commit(change);
      } finally {
        during += seam.runtimes - before;
      }
    };
    const before = seam.runtimes;
    await shareSendRun({ ...ctx, commit }, { cut });
    await endedUnsent(id, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
    // The count sees the calls before the commit.
    expect(seam.runtimes).toBeGreaterThan(before);
    expect([commits, during]).toEqual([1, 0]);
    expect(await runQueue(ws)).toEqual(['done']);
  });
});

describe('asked again before each mail', () => {
  // The cases above use up most of what one person may share in a day.
  beforeAll(async () => {
    await dropQueued(ws);
    await inTenant(ws.tenantId, 'delete from tenant.shared_screens where tenant_id = $1::uuid', [
      ws.tenantId,
    ]);
  });
  // The queued jobs of shares a case ran by hand.
  afterEach(() => dropQueued(ws));

  const FEATURE_OFF = { state: 'failed', code: 'feature_off' };
  const NOT_OPEN = { state: 'failed', code: 'account_not_open' };
  const rawFeatures = async () => (await platformApi().tenant_runtime(ws.tenantId))?.features ?? [];
  /** Runs `change` at the provider when the first mail comes, before it is answered. */
  function atFirstMail(change: () => Promise<unknown>): void {
    provider.use();
    provider.override = (res, request) => {
      provider.override = null;
      void change().then(
        () => provider.keeping(res, request),
        () => status(500)(res, request),
      );
    };
  }
  /** From now on the question number `n` of every `n` in `slow` takes `ms` (all without `slow`). */
  function slowQuestions(ms: number, slow?: number[]): void {
    const now = Date.now;
    let ahead = 0;
    let asked = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now() + ahead);
    seam.asked = () => {
      asked += 1;
      if (!slow || slow.includes(asked)) ahead += ms;
    };
  }

  it.each(['link', 'copy'] as const)('sends no %s once assistant.screens is off', async (kind) => {
    const guests = [outsider(), outsider()];
    const id =
      kind === 'link'
        ? await shareLink(ws, guests, { note: 'secret' })
        : await shareCopy(ws, newMark(), guests, { note: 'secret' });
    const cuts = vi.fn(wholeScreen);
    cut = cuts;
    await setFeatures(ws.tenantId, { 'assistant.screens': false });
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await setFeatures(ws.tenantId, { 'assistant.screens': true });
    }
    await endedUnsent(id, FEATURE_OFF);
    expect(cuts).not.toHaveBeenCalled();
    expect(pdfs()).toEqual([]);
  });

  /** Takes features away by the bill alone: the row of the tenant still has them. */
  const TAKEN = [["a trial's offer", onTrialWithout]] as const;

  it.each(TAKEN)('sends nothing when %s takes assistant.share away', async (_name, without) => {
    const link = await shareLink(ws, [outsider()], { note: 'secret' });
    const copy = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await without(ws, ['assistant.share'], async () => {
      expect(await rawFeatures()).toContain('assistant.share');
      expect(await runQueue(ws)).toEqual(['done', 'done']);
    });
    await endedUnsent(link, FEATURE_OFF);
    await endedUnsent(copy, FEATURE_OFF);
    expect(pdfs()).toEqual([]);
  });

  it.each(TAKEN)(
    'sends no copy, and still a link, when %s takes the export away',
    async (_name, without) => {
      const EXPORTS = ['records.csv', 'reports.export'];
      await setFeatures(ws.tenantId, { 'reports.export': true });
      try {
        const copy = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
        const guest = outsider();
        await shareLink(ws, [guest]);
        await without(ws, EXPORTS, async () => {
          expect(await rawFeatures()).toEqual(expect.arrayContaining(EXPORTS));
          expect(await runQueue(ws)).toEqual(['done', 'done']);
        });
        await endedUnsent(copy, { state: 'failed', code: 'no_export' });
        expect(await inbox(guest)).toHaveLength(1);
      } finally {
        await setFeatures(ws.tenantId, { 'reports.export': false });
      }
      expect(pdfs()).toEqual([]);
    },
  );

  it.each(TAKEN)('cuts the screen by the features %s leaves', async (_name, without) => {
    await setFeatures(ws.tenantId, { 'reports.export': true });
    const seen: (readonly string[])[] = [];
    cut = async (access, features, screen) => {
      seen.push(features);
      return wholeScreen(access, features, screen);
    };
    try {
      const id = await shareCopy(ws, newMark(), [outsider()]);
      // One of the two features of an export is enough, so the copy still goes out.
      await without(ws, ['records.csv'], async () => {
        expect(await rawFeatures()).toContain('records.csv');
        expect(await runQueue(ws)).toEqual(['done']);
      });
      expect(await statesOf(ws, id)).toEqual(['sent']);
    } finally {
      await setFeatures(ws.tenantId, { 'reports.export': false });
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('reports.export');
    expect(seen[0]).not.toContain('records.csv');
  });

  // docs/DECISIONS.md: an account that does not pay mails nothing (`packages/jobs/src/account.ts`).
  it.each([
    ['keeps every feature', null],
    ['keeps none of sharing', []],
  ])('sends nothing from a read-only workspace that %s', async (_name, kept) => {
    const link = await shareLink(ws, [outsider()], { note: 'secret' });
    const copy = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    await readOnlyWith(ws, kept, async () => {
      expect((await platformApi().billing_state(ws.tenantId)).stage).toBe('restricted');
      expect(await rawFeatures()).toContain('assistant.share');
      expect(await runQueue(ws)).toEqual(['done', 'done']);
    });
    await endedUnsent(link, NOT_OPEN);
    await endedUnsent(copy, NOT_OPEN);
    expect(pdfs()).toEqual([]);
    // Nothing is left that would go out once the bill is paid.
    expect(await runQueue(ws)).toEqual([]);
  });

  it.each([
    ['that is shut', 'shut', (work: () => Promise<void>) => overdueFor(ws, 40, work)],
    ['whose trial has ended', 'restricted', (work: () => Promise<void>) => trialOver(ws, work)],
  ] as const)('sends nothing from a workspace %s', async (_name, stage, during) => {
    const link = await shareLink(ws, [outsider()], { note: 'secret' });
    const copy = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' });
    await during(async () => {
      expect((await platformApi().billing_state(ws.tenantId)).stage).toBe(stage);
      expect(await rawFeatures()).toContain('assistant.share');
      expect(await runQueue(ws)).toEqual(['done', 'done']);
    });
    await endedUnsent(link, NOT_OPEN);
    await endedUnsent(copy, NOT_OPEN);
    expect(pdfs()).toEqual([]);
    expect(await runQueue(ws)).toEqual([]);
  });

  it('waits for a mail under way when the account closes, and never calls it "not sent"', async () => {
    provider.use();
    const id = await shareLink(ws, [outsider('a'), outsider('b')], { note: 'secret' });
    // A run of another process has begun the first one and has not come back.
    const at = ago(5_000);
    await setRecipient(ws, id, 1, {
      state: 'sending',
      audience: 'external',
      messageId: newId(),
      leaseId: newId(),
      leaseUntil: ago(-55_000),
      claimedAt: at,
      tries: 1,
      at,
    });
    await overdueFor(ws, 40, async () => {
      const waits = await shareSendRun(runContext(ws, id), { cut });
      expect(waits).toEqual({ again: { afterSeconds: expect.any(Number) } });
      const { afterSeconds } = (waits as { again: { afterSeconds: number } }).again;
      expect(afterSeconds).toBeGreaterThan(40);
      expect(afterSeconds).toBeLessThanOrEqual(55);
      expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', code: null, note: 'secret' });
      expect(await statesOf(ws, id)).toEqual(['sending', 'queued']);
      expect(await toldOf(ws, id)).toEqual([]);

      await endLeases(ws, id);
      expect(await shareSendRun(runContext(ws, id), { cut })).toBeUndefined();
    });
    expect(provider.arrived).toEqual([]);
    expect(await rowOf(ws, id)).toMatchObject({ ...NOT_OPEN, note: null });
    expect(await statesOf(ws, id)).toEqual(['unconfirmed', 'cancelled']);
    expect(await toldOf(ws, id)).toEqual([
      { kind: NOT_SENT, user_id: sender, subject: { shareId: id, sent: 0, notSent: 2 } },
    ]);
  });

  it('stops between two addresses when the workspace becomes read-only', async () => {
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    let paid = () => {};
    const unpaid = new Promise<void>((resolve) => {
      paid = resolve;
    });
    let over: Promise<void> = Promise.resolve();
    atFirstMail(
      () =>
        new Promise<void>((ready, fail) => {
          over = readOnlyWith(ws, null, async () => {
            ready();
            await unpaid;
          });
          over.catch(fail);
        }),
    );
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      paid();
      await over;
    }
    expect(provider.arrived.map((r) => r.to)).toEqual([guests[0]]);
    expect(await rowOf(ws, id)).toMatchObject(NOT_OPEN);
    expect(await statesOf(ws, id)).toEqual(['sent', 'cancelled']);
  });

  it('sends nothing when the sender is removed while the PDF is made', async () => {
    const { userId } = ws.mover;
    await holdRoles(ws, userId, [ROLES.plain]);
    const id = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' }, userId);
    const renderer = await rendererThat(() => endMembership(ws.tenantId, userId));
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await renderer.close();
      await addOrganizationMember(ws.tenantId, userId);
    }
    expect(renderer.made()).toBe(1);
    await endedUnsent(id, { state: 'failed', code: 'member_missing' }, null);
  });

  it('sends nothing when the role of the sender changes while the PDF is made', async () => {
    const id = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' });
    const renderer = await rendererThat(() => holdRoles(ws, sender, [ROLES.plain, ROLES.hiding]));
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await renderer.close();
      await holdRoles(ws, sender, [ROLES.plain]);
    }
    expect(renderer.made()).toBe(1);
    await endedUnsent(id, { state: 'rights_changed', code: 'rights_changed' }, RIGHTS_CHANGED);
  });

  it('stops a copy between two addresses when an attribute of the sender changes', async () => {
    const guests = [outsider('a'), outsider('b'), outsider('c')];
    const id = await shareCopy(ws, newMark(), guests, { note: 'secret' });
    atFirstMail(() => moveToNewUnit(ws, sender));
    expect(await runQueue(ws)).toEqual(['done']);
    expect(provider.arrived.map((r) => r.to)).toEqual([guests[0]]);
    expect(await rowOf(ws, id)).toMatchObject({
      state: 'rights_changed',
      code: 'rights_changed',
      note: null,
    });
    expect(await statesOf(ws, id)).toEqual(['sent', 'cancelled', 'cancelled']);
    expect(await toldOf(ws, id)).toEqual([
      { kind: RIGHTS_CHANGED, user_id: sender, subject: { shareId: id, sent: 1, notSent: 2 } },
    ]);
    expect(pdfs()).toHaveLength(1);
  });

  it('stops a link between two addresses when its sender is removed', async () => {
    const { userId } = ws.mover;
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests, { note: 'secret' }, userId);
    atFirstMail(() => endMembership(ws.tenantId, userId));
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await addOrganizationMember(ws.tenantId, userId);
    }
    expect(provider.arrived.map((r) => r.to)).toEqual([guests[0]]);
    expect(await rowOf(ws, id)).toMatchObject({
      state: 'failed',
      code: 'member_missing',
      note: null,
    });
    expect(await statesOf(ws, id)).toEqual(['sent', 'cancelled']);
    expect(await toldOf(ws, id)).toEqual([]);
  });

  it('mails every address and makes one PDF when nothing changed', async () => {
    const mark = newMark();
    await deal(ws, mark, 'same');
    const guests = [outsider('a'), outsider('b'), outsider('c')];
    const id = await shareCopy(ws, mark, guests);
    let asked = 0;
    seam.asked = () => {
      asked += 1;
    };
    expect(await runQueue(ws)).toEqual(['done']);
    // At the start and before each of the three.
    expect(asked).toBe(4);
    expect(await statesOf(ws, id)).toEqual(['sent', 'sent', 'sent']);
    for (const guest of guests) expect(await inbox(guest)).toHaveLength(1);
    expect(onlyPdf()).toContain(`${mark} same`);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
  });

  it('ends a share done whose mails are all out, whatever changed since', async () => {
    const id = await shareCopy(ws, newMark(), [outsider(), outsider()]);
    for (const n of [1, 2]) await setRecipient(ws, id, n, { state: 'sent' });
    await holdRoles(ws, sender, [ROLES.none]);
    await setFeatures(ws.tenantId, { 'assistant.screens': false });
    try {
      expect(await runQueue(ws)).toEqual(['done']);
    } finally {
      await setFeatures(ws.tenantId, { 'assistant.screens': true });
      await holdRoles(ws, sender, [ROLES.plain]);
    }
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
    expect(await statesOf(ws, id)).toEqual(['sent', 'sent']);
    expect(await toldOf(ws, id)).toEqual([]);
  });

  it('fails a run whose question is slow every time, five times and no more', async () => {
    const id = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' });
    // Eight seconds at the start and eight before the first address leave less than five.
    slowQuestions(8_000);
    expect(await runQueue(ws)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    // Nothing comes again, now or later: no run answered `again`.
    expect(await runQueue(ws)).toEqual([]);
    vi.mocked(Date.now).mockRestore();
    expect(pdfs()).toHaveLength(5);
    await endedUnsent(id, { state: 'failed', code: 'too_slow' });
  });

  it('says too_slow, not too_large, when the question at the start took the time of the PDF', async () => {
    const id = await shareCopy(ws, newMark(), [outsider()], { note: 'secret' });
    slowQuestions(14_000);
    await expect(shareSendRun(runContext(ws, id), { cut })).rejects.toMatchObject({
      code: 'too_slow',
    });
    expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', code: null });
    const last = runContext(ws, id, { attempt: 5, lastAttempt: true });
    await expect(shareSendRun(last, { cut })).rejects.toMatchObject({ code: 'too_slow' });
    vi.mocked(Date.now).mockRestore();
    expect(pdfs()).toEqual([]);
    await endedUnsent(id, { state: 'failed', code: 'too_slow' });
  });

  it('comes again when the question is slow after the first of two addresses', async () => {
    provider.use();
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    // The third question: the start, the first address, the second.
    slowQuestions(15_500, [3]);
    expect(await shareSendRun(runContext(ws, id), { cut })).toEqual({ again: { afterSeconds: 1 } });
    expect(await statesOf(ws, id)).toEqual(['sent', 'queued']);
    vi.mocked(Date.now).mockRestore();
    seam.asked = null;
    expect(await runQueue(ws)).toEqual(['done']);
    expect(provider.arrived.map((r) => r.to)).toEqual(guests);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
    expect(await toldOf(ws, id)).toEqual([]);
  });

  it('throws an error of the question on, and ends the share check_failed on the last attempt', async () => {
    const id = await shareCopy(ws, newMark(), [outsider(), outsider()], { note: 'secret' });
    const lost = new Error('connection lost');
    let asked = 0;
    // The start is answered, the question before the first address is not.
    seam.asked = () => {
      asked += 1;
      if (asked % 2 === 0) throw lost;
    };
    await expect(shareSendRun(runContext(ws, id), { cut })).rejects.toBe(lost);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', code: null, note: 'secret' });
    expect(await statesOf(ws, id)).toEqual(['queued', 'queued']);
    expect(await toldOf(ws, id)).toEqual([]);
    expect(await runQueue(ws)).toEqual(['failed', 'failed', 'failed', 'failed', 'failed']);
    await endedUnsent(id, { state: 'failed', code: 'check_failed' });
  });

  it('ends check_failed too when the question at the start fails, but not for a busy database', async () => {
    const id = await shareLink(ws, [outsider()], { note: 'secret' });
    const last = () => runContext(ws, id, { attempt: 5, lastAttempt: true });
    let error: Error = new TenantBusyError(1);
    seam.asked = () => {
      throw error;
    };
    await expect(shareSendRun(last(), { cut })).rejects.toBe(error);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'queued', code: null });
    expect(await toldOf(ws, id)).toEqual([]);
    error = new Error('connection lost');
    await expect(shareSendRun(last(), { cut })).rejects.toBe(error);
    await endedUnsent(id, { state: 'failed', code: 'check_failed' });
  });

  it('ends done on the last attempt when the question fails and every mail is out', async () => {
    const id = await shareLink(ws, [outsider()]);
    await setRecipient(ws, id, 1, { state: 'sent' });
    const lost = new Error('connection lost');
    seam.asked = () => {
      throw lost;
    };
    const last = runContext(ws, id, { attempt: 5, lastAttempt: true });
    await expect(shareSendRun(last, { cut })).rejects.toBe(lost);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
    expect(await toldOf(ws, id)).toEqual([]);
  });
});

/** Removes the log's row of recipient `n`, as if its mail had never been tried. */
async function setLogGone(id: string, n: number): Promise<void> {
  await inTenant(
    ws.tenantId,
    'delete from tenant.email_messages where tenant_id = $1::uuid and idempotency_key = $2',
    [ws.tenantId, `screen-share:${id}:${n}`],
  );
}
