// T07AS13: the whole notification path on the server, every part running together (docs/design/
// part-07.md 2.3 to 2.11, 4.1; Q7.4, Q7.7, Q7.8, Q7.11 to Q7.14). Members signed in to the app
// (`testApp`) register a device with `push.subscribe`, ask for a test notification and read,
// mark and archive their inbox; the server's jobs run through `runJobsUntilIdle`, the email
// reaches the fake inbox (FAKE_INBOX_DIR) and the push the fake push service (FAKE_PUSH_DIR, a
// VAPID pair of `tools/push/keys.mjs`, `setPushLookup` answering a public address).
//   1. Instant path: one email in the member's language with the inbox link and the settings
//      link, one push without body with the VAPID header, both states `sent`, nothing more on a
//      second run.
//   2. Inbox: the title built for the reader, read and unread by ids and by all, archive.
//   3. About a record: the deal's label and ids for a member who may read it, the neutral title
//      and null ids for one who may not, in `list` and in the email.
//   4. Digest: the member's email set to `digest` by `prefsSet`, one summary with both titles at
//      the member's hour from a run of `notifications.digest`, none more the same local day.
//   5. A push service answering `gone` deletes the subscription; a removed member gets no email
//      and no push; `notifications.cleanup` removes their rows and notifications older than 180
//      days and keeps the others.
//   6. Off switches: no email without `notifications.email`; without VAPID `prefsGet` says push
//      is off and `push.subscribe` answers `push_off`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { generateVapidKeys } from '../../../../tools/push/keys.mjs';
import { readFakeInbox, type StoredEmail } from '../../src/adapters/email.ts';
import { readFakePushes, setPushLookup } from '../../src/adapters/push.ts';
import { registerServerJobs } from '../../src/index.ts';
import { NOTIFICATIONS_CLEANUP_JOB } from '../../src/jobs/notifications-cleanup.ts';
import { localTime, NOTIFICATIONS_DIGEST_JOB } from '../../src/jobs/notifications-digest.ts';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import { commitNotify, NOTIFICATIONS_DELIVER_JOB } from '../../src/notifications/notify.ts';
import { notificationText } from '../../src/notifications/text.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { ALL_FEATURES, inChange, rowsOf, stopPushServices, stubPushServices } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/**
 * Every host resolves to a public address: the `gone` case runs without the fake push folder, so
 * the adapter's lookup seam is off and the real lookup runs (as in `deliver.test.ts`).
 */
vi.mock('node:dns', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:dns')>();
  const lookup = async () => [{ address: '142.250.74.10', family: 4 }];
  const promises = { ...actual.promises, lookup };
  return { ...actual, default: { ...actual, promises }, promises };
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-e2e-'));
delete process.env.RESEND_API_KEY;
const PUSH_DIR = mkdtempSync(join(tmpdir(), 'push-e2e-'));
const keys = generateVapidKeys();
const saved = {
  dir: process.env.FAKE_PUSH_DIR,
  pub: process.env.VAPID_PUBLIC_KEY,
  priv: process.env.VAPID_PRIVATE_KEY,
  sub: process.env.VAPID_SUBJECT,
};
const restore = (name: string, value: string | undefined) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
const vapidOn = () => {
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:push@example.test';
};

/**
 * A kind with author text, mailed at once: its title holds `{record}`, so the label of the deal
 * shows for a reader who may read it (`system.test`'s own title holds no placeholder).
 */
const ABOUT = defineNotificationKind({
  key: 'e2etest.about',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});

/** A role of the tenant without any rule on deals: its members may not read one. */
const NO_DEAL_ROLE = '0190f300-0000-7000-8000-000000013001';
const noDealRole = {
  id: NO_DEAL_ROLE,
  kind: 'role',
  key: 'x_no_deal',
  rev: 1,
  body: { name: { en: 'No deals' }, grants: {}, rules: {} },
} as unknown as ConfigObject;

interface Item {
  id: string;
  kind: string;
  readAt: string | null;
  title: string;
  body: string | null;
  typeId: string | null;
  recordId: string | null;
  link: string | null;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
  unread: number;
}
interface Refusal {
  code: string;
  data?: { issues?: { path: unknown; code: string }[] };
}
interface StateRow {
  email_state: string;
  push_state: string;
}

const seedActor = { userId: null, staffId: null, requestId: 'end-to-end-test' };
const TEST_TITLE = notificationText('system.test.title', 'en');
const NEUTRAL_TITLE = notificationText('system.test.title.noRecord', 'en');
let app = testApp();
let ws: Workspace;
/** The member who may read every deal (role admin), and the one who may read none. */
let reader: Member;
let noDeal: Member;
let deal: { id: string; name: string };
/** The device `reader` registered in the instant path, and its notification. */
const device = `https://fcm.googleapis.com/fcm/send/e2e-${newId()}`;
let instantId = '';

const call = <T = unknown>(m: Member, path: string, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call(path, input));
const ok = async <T = unknown>(m: Member, path: string, input?: unknown): Promise<T> => {
  const res = await call<T>(m, path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const unread = async (m: Member) =>
  (await ok<{ inbox?: { unread: number } }>(m, 'me.get')).inbox?.unread;

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const outcomes = (ran: RanJob[], job: string) =>
  ran.filter((r) => r.job === job).map((r) => r.outcome);
/** Queues `job` for the tenant, as its schedule or the outbox would. */
const enqueue = (job: string, payload: Record<string, string> = {}) =>
  inChange(ws.tenantId, (tx) => enqueueJob(tx, job, payload));

const stateOf = async (id: string): Promise<StateRow | undefined> =>
  (
    await rowsOf<StateRow>(
      ws.tenantId,
      'select email_state, push_state from tenant.notifications where id = $1::uuid',
      [id],
    )
  )[0];
/** The messages of `email` that link to notification `id` in the inbox. */
const mailOf = async (email: string, id: string): Promise<StoredEmail[]> =>
  (await readFakeInbox(email)).filter((m) => m.text.includes(`/inbox?n=${id}`));
/** The ids of `userId`'s notifications, newest first. */
const idsOf = async (userId: string): Promise<string[]> =>
  (
    await rowsOf<{ id: string }>(
      ws.tenantId,
      `select id::text as id from tenant.notifications where user_id = $1::uuid
        order by created_at desc, id desc`,
      [userId],
    )
  ).map((r) => r.id);
const subscriptionsOf = (userId: string) =>
  rowsOf<{ endpoint: string; failures: number }>(
    ws.tenantId,
    `select endpoint, failures from tenant.push_subscriptions where user_id = $1::uuid
      order by endpoint`,
    [userId],
  );

/** Switches features of the tenant on or off by its override row. */
async function setFeatures(keys: readonly string[], on: boolean): Promise<void> {
  const value = Object.fromEntries(keys.map((k) => [k, on]));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [ws.tenantId, JSON.stringify(value)],
    );
  });
}

/** One notification of `kind` for `userIds`, written with `commitNotify` as the system. */
async function notifyAbout(
  kind: string,
  userIds: string[],
  extra: { recordId?: string; title?: string } = {},
): Promise<string[]> {
  const made = await commitNotify(ws.db, seedActor, {
    kind,
    userIds,
    actorUserId: null,
    ...(extra.recordId ? { typeId: DEAL, recordId: extra.recordId } : {}),
    ...(extra.title ? { text: { title: { en: extra.title } } } : {}),
  });
  expect(made.created).toBe(userIds.length);
  return made.ids;
}

/**
 * A time zone in which the local hour is now between 1 and 21, so that the digest hour set to
 * it is reached now and the local date does not change between two runs of one test.
 */
function zoneAwayFromMidnight(now: Date): { timeZone: string; hour: number } {
  for (const timeZone of ['UTC', 'Asia/Tokyo', 'America/New_York']) {
    const { hour } = localTime(now, timeZone);
    if (hour >= 1 && hour <= 21) return { timeZone, hour };
  }
  throw new Error('no time zone away from midnight');
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  process.env.FAKE_PUSH_DIR = PUSH_DIR;
  vapidOn();
  setPushLookup(async () => [{ address: '142.250.74.10', family: 4 }]);
  ws = await crmWorkspace();
  await setFeatures(ALL_FEATURES, true);
  await commitVersion(ws.db, seedActor, {
    source: 'upgrade',
    expectedVersion: 1,
    pins: [ws.pin],
    doc: { schemaVersion: 1, objects: [noDealRole] },
  });
  reader = ws.members.admin;
  noDeal = ws.members.limited;
  await setUserRoles(ws.db, seedActor, noDeal.userId, [NO_DEAL_ROLE]);
  const name = `E2E deal ${newId().slice(-6)}`;
  const created = await ok<{ id: string }>(reader, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: name, [STAGE]: 'lead' },
  });
  deal = { id: created.id, name };
  // The setup's pending jobs (the record's events) run before the cases count runs.
  await run();
}, 120_000);

afterEach(() => {
  process.env.FAKE_PUSH_DIR = PUSH_DIR;
  vapidOn();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  setPushLookup(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
  restore('FAKE_PUSH_DIR', saved.dir);
  restore('VAPID_PUBLIC_KEY', saved.pub);
  restore('VAPID_PRIVATE_KEY', saved.priv);
  restore('VAPID_SUBJECT', saved.sub);
}, 30_000);

describe('the notification path, end to end', () => {
  it('1. instant path: push.subscribe, notifications.test, one email in the member language with the inbox and settings links, one push without body, both sent, nothing more on a second run', async () => {
    await ok(reader, 'push.subscribe', { endpoint: device, userAgent: 'end-to-end test' });
    expect(await subscriptionsOf(reader.userId)).toEqual([{ endpoint: device, failures: 0 }]);
    await ok(reader, 'notifications.prefsSet', { locale: 'fr' });
    const mailBefore = (await readFakeInbox(reader.email)).length;

    await ok(reader, 'notifications.test');
    expect(await unread(reader)).toBe(1);
    const [id] = await idsOf(reader.userId);
    instantId = id as string;
    expect(await stateOf(instantId)).toEqual({ email_state: 'queued', push_state: 'queued' });

    expect(outcomes(await run(), NOTIFICATIONS_DELIVER_JOB)).toEqual(['done']);
    expect(await stateOf(instantId)).toEqual({ email_state: 'sent', push_state: 'sent' });

    // Exactly one email for the member, in their language, with the two links.
    const mail = (await readFakeInbox(reader.email)).slice(mailBefore);
    expect(mail).toHaveLength(1);
    const [message] = mail;
    expect(message?.subject).toBe(TEST_TITLE);
    expect(message?.html).toContain('lang="fr"');
    expect(message?.text).toContain(`https://${ws.host}/inbox?n=${instantId}`);
    expect(message?.html).toContain(`https://${ws.host}/settings/notifications`);

    // Exactly one push for the device: the VAPID header, a TTL, and nothing else (no body).
    const pushes = await readFakePushes(device);
    expect(pushes).toHaveLength(1);
    const [push] = pushes;
    expect(Object.keys(push ?? {}).sort()).toEqual(['endpoint', 'headers', 'id', 'sentAt']);
    expect(push?.headers.Authorization).toMatch(/^vapid t=.+, k=.+$/);
    expect(push?.headers.Authorization).toContain(`k=${keys.publicKey}`);
    expect(push?.headers.TTL).toBe('86400');
    expect(JSON.stringify(push)).not.toContain(keys.privateKey);
    expect((await subscriptionsOf(reader.userId))[0]?.failures).toBe(0);

    // A second run, idle and then for the same notification again, sends nothing more.
    expect(outcomes(await run(), NOTIFICATIONS_DELIVER_JOB)).toEqual([]);
    await enqueue(NOTIFICATIONS_DELIVER_JOB, { notificationId: instantId });
    expect(outcomes(await run(), NOTIFICATIONS_DELIVER_JOB)).toEqual(['done']);
    expect((await readFakeInbox(reader.email)).slice(mailBefore)).toHaveLength(1);
    expect(await readFakePushes(device)).toHaveLength(1);
    expect(await stateOf(instantId)).toEqual({ email_state: 'sent', push_state: 'sent' });
  }, 90_000);

  it('2. inbox: list shows the title built for the reader; markRead by ids and by all; archive removes it from list', async () => {
    const page = await ok<Page>(reader, 'notifications.list', {});
    expect(page.unread).toBe(1);
    expect(page.items.map((i) => i.id)).toEqual([instantId]);
    expect(page.items[0]).toMatchObject({
      kind: 'system.test',
      readAt: null,
      title: TEST_TITLE,
      body: notificationText('system.test.body', 'en'),
      typeId: null,
      recordId: null,
      link: null,
    });

    expect(await ok(reader, 'notifications.markRead', { ids: [instantId], read: true })).toEqual({
      changed: 1,
    });
    expect(await unread(reader)).toBe(0);
    expect((await ok<Page>(reader, 'notifications.list', {})).items[0]?.readAt).not.toBeNull();
    expect(await ok(reader, 'notifications.markRead', { all: true, read: false })).toEqual({
      changed: 1,
    });
    expect(await unread(reader)).toBe(1);
    expect(
      (await ok<Page>(reader, 'notifications.list', { filter: 'unread' })).items.map((i) => i.id),
    ).toEqual([instantId]);
    expect(await ok(reader, 'notifications.markRead', { all: true, read: true })).toEqual({
      changed: 1,
    });
    expect(await unread(reader)).toBe(0);
    expect((await ok<Page>(reader, 'notifications.list', { filter: 'unread' })).items).toEqual([]);

    expect(await ok(reader, 'notifications.archive', { ids: [instantId] })).toEqual({
      changed: 1,
    });
    const after = await ok<Page>(reader, 'notifications.list', {});
    expect(after.items.map((i) => i.id)).not.toContain(instantId);
    expect(after.unread).toBe(0);
  }, 60_000);

  it("3. about a record: the deal's label and ids for a member who may read it; the neutral title and null ids for one who may not, in list and in the email", async () => {
    const labelled = `{record} needs a look`;
    const [aboutReader, aboutNoDeal] = await notifyAbout(
      ABOUT.key,
      [reader.userId, noDeal.userId],
      { recordId: deal.id, title: labelled },
    );
    const [testReader, testNoDeal] = await notifyAbout(
      'system.test',
      [reader.userId, noDeal.userId],
      { recordId: deal.id },
    );
    expect(outcomes(await run(), NOTIFICATIONS_DELIVER_JOB)).toEqual([
      'done',
      'done',
      'done',
      'done',
    ]);

    const readerPage = await ok<Page>(reader, 'notifications.list', {});
    const readerItem = (id: string | undefined) => readerPage.items.find((i) => i.id === id);
    expect(readerItem(aboutReader)).toMatchObject({
      title: `${deal.name} needs a look`,
      typeId: DEAL,
      recordId: deal.id,
      link: null,
    });
    expect(readerItem(testReader)).toMatchObject({
      title: TEST_TITLE,
      typeId: DEAL,
      recordId: deal.id,
      link: null,
    });

    const noDealPage = await ok<Page>(noDeal, 'notifications.list', {});
    const noDealItem = (id: string | undefined) => noDealPage.items.find((i) => i.id === id);
    for (const id of [aboutNoDeal, testNoDeal]) {
      expect(noDealItem(id)).toMatchObject({
        title: NEUTRAL_TITLE,
        typeId: null,
        recordId: null,
        link: null,
      });
    }
    expect(JSON.stringify(noDealPage)).not.toContain(deal.name);
    expect(JSON.stringify(noDealPage)).not.toContain(deal.id);

    // The emails: the label for the reader, the neutral title (no label, no id) for the other.
    const [toReader] = await mailOf(reader.email, aboutReader as string);
    expect(toReader?.subject).toBe(`${deal.name} needs a look`);
    expect(await mailOf(reader.email, testReader as string)).toHaveLength(1);
    for (const id of [aboutNoDeal, testNoDeal]) {
      const mail = await mailOf(noDeal.email, id as string);
      expect(mail).toHaveLength(1);
      expect(mail[0]?.subject).toBe(NEUTRAL_TITLE);
      for (const part of [mail[0]?.subject, mail[0]?.text, mail[0]?.html]) {
        expect(part).not.toContain(deal.name);
        expect(part).not.toContain(deal.id);
      }
    }
  }, 60_000);

  it("4. digest: email set to digest by prefsSet, two notifications, one summary with both titles at the member's hour, none more the same local day", async () => {
    const member = ws.members.viewer;
    const { timeZone, hour } = zoneAwayFromMidnight(new Date());
    await ok(member, 'notifications.prefsSet', {
      kinds: [
        { key: 'system.test', email: 'digest' },
        { key: ABOUT.key, email: 'digest' },
      ],
      digestHour: hour,
      timeZone,
    });
    const prefs = await ok<{
      kinds: { key: string; email: string }[];
      digestHour: number;
      timeZone: string;
    }>(member, 'notifications.prefsGet');
    expect(prefs.kinds.find((k) => k.key === 'system.test')?.email).toBe('digest');
    expect(prefs).toMatchObject({ digestHour: hour, timeZone });

    const mailBefore = (await readFakeInbox(member.email)).length;
    const second = `Digest item ${newId().slice(-8)}`;
    await ok(member, 'notifications.test');
    const [authored] = await notifyAbout(ABOUT.key, [member.userId], { title: second });
    const ids = await idsOf(member.userId);
    expect(ids).toHaveLength(2);
    // The deliver runs mail nothing: both wait for the summary.
    await run();
    for (const id of ids) expect((await stateOf(id))?.email_state).toBe('digest');
    expect((await readFakeInbox(member.email)).slice(mailBefore)).toEqual([]);

    await enqueue(NOTIFICATIONS_DIGEST_JOB);
    expect(outcomes(await run(), NOTIFICATIONS_DIGEST_JOB)).toEqual(['done']);
    const mail = (await readFakeInbox(member.email)).slice(mailBefore);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.text).toContain(TEST_TITLE);
    expect(mail[0]?.text).toContain(second);
    for (const id of ids) expect((await stateOf(id))?.email_state).toBe('sent');
    expect(authored).toBeDefined();

    // Another run the same local day sends nothing, even with a new notification waiting.
    await ok(member, 'notifications.test');
    await run();
    await enqueue(NOTIFICATIONS_DIGEST_JOB);
    expect(outcomes(await run(), NOTIFICATIONS_DIGEST_JOB)).toEqual(['done']);
    expect((await readFakeInbox(member.email)).slice(mailBefore)).toHaveLength(1);
  }, 90_000);

  it('5. a push service answering gone deletes the subscription; a removed member gets no email and no push; notifications.cleanup removes their rows and notifications older than 180 days and keeps the others', async () => {
    // The push service answers 410 for one device and 201 for the other.
    const member = ws.members.sales;
    const kept = `https://fcm.googleapis.com/fcm/send/e2e-kept-${newId()}`;
    const gone = `https://fcm.googleapis.com/fcm/send/e2e-gone-${newId()}`;
    await ok(member, 'push.subscribe', { endpoint: kept });
    await ok(member, 'push.subscribe', { endpoint: gone });
    await ok(member, 'notifications.test');
    const [pushedId] = await idsOf(member.userId);
    delete process.env.FAKE_PUSH_DIR;
    const calls: string[] = [];
    stubPushServices(({ url }) => {
      calls.push(url);
      return url.includes('-gone-') ? 410 : 201;
    });
    try {
      expect(outcomes(await run(), NOTIFICATIONS_DELIVER_JOB)).toEqual(['done']);
    } finally {
      stopPushServices();
      process.env.FAKE_PUSH_DIR = PUSH_DIR;
    }
    expect(calls.sort()).toEqual([kept, gone].sort());
    expect(await stateOf(pushedId as string)).toEqual({ email_state: 'sent', push_state: 'sent' });
    expect(await subscriptionsOf(member.userId)).toEqual([{ endpoint: kept, failures: 0 }]);

    // A member removed from the workspace before the run: no email, no push.
    const removed = ws.mover;
    const removedDevice = `https://fcm.googleapis.com/fcm/send/e2e-removed-${newId()}`;
    await ok(removed, 'push.subscribe', { endpoint: removedDevice });
    await ok(removed, 'notifications.prefsSet', { digestHour: 9 });
    await ok(removed, 'notifications.test');
    const [removedId] = await idsOf(removed.userId);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        removed.userId,
      ]),
    );
    expect(outcomes(await run(), NOTIFICATIONS_DELIVER_JOB)).toEqual(['done']);
    expect(await stateOf(removedId as string)).toEqual({
      email_state: 'skipped',
      push_state: 'skipped',
    });
    expect(await mailOf(removed.email, removedId as string)).toEqual([]);
    expect(await readFakePushes(removedDevice)).toEqual([]);

    // An old notification of a member: 181 days old.
    const [old] = await notifyAbout(ABOUT.key, [reader.userId], { title: 'Old news' });
    await run();
    await withConn('admin', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.notifications set created_at = now() - interval '181 days'
          where id = $1::uuid`,
        [old],
      );
      await c.query('commit');
    });
    const readerBefore = await idsOf(reader.userId);
    expect(readerBefore).toContain(old);
    const memberBefore = await idsOf(member.userId);
    const removedRows = async () => ({
      notifications: (await idsOf(removed.userId)).length,
      subscriptions: (await subscriptionsOf(removed.userId)).length,
      users: (
        await rowsOf(
          ws.tenantId,
          'select 1 from tenant.notification_users where user_id = $1::uuid',
          [removed.userId],
        )
      ).length,
    });
    expect(await removedRows()).toEqual({ notifications: 1, subscriptions: 1, users: 1 });

    await enqueue(NOTIFICATIONS_CLEANUP_JOB);
    expect(outcomes(await run(), NOTIFICATIONS_CLEANUP_JOB)).toEqual(['done']);
    expect(await removedRows()).toEqual({ notifications: 0, subscriptions: 0, users: 0 });
    expect(await idsOf(reader.userId)).toEqual(readerBefore.filter((id) => id !== old));
    expect(await idsOf(member.userId)).toEqual(memberBefore);
    expect(await subscriptionsOf(member.userId)).toEqual([{ endpoint: kept, failures: 0 }]);
    expect((await subscriptionsOf(reader.userId)).map((s) => s.endpoint)).toEqual([device]);
  }, 90_000);

  it('6. off switches: without notifications.email no email; without VAPID prefsGet says push is off and push.subscribe answers push_off', async () => {
    await setFeatures(['notifications.email'], false);
    try {
      // A new app: the request path keeps the tenant's features for 30 seconds.
      app = testApp();
      const mailBefore = (await readFakeInbox(reader.email)).length;
      await ok(reader, 'notifications.test');
      const [id] = await idsOf(reader.userId);
      await run();
      expect(['none', 'skipped']).toContain((await stateOf(id as string))?.email_state);
      expect((await readFakeInbox(reader.email)).slice(mailBefore)).toEqual([]);
      expect(
        (await ok<{ emailEnabled: boolean }>(reader, 'notifications.prefsGet')).emailEnabled,
      ).toBe(false);
    } finally {
      await setFeatures(['notifications.email'], true);
      app = testApp();
    }

    const on = await ok<{ push: { enabled: boolean; publicKey: string | null } }>(
      reader,
      'notifications.prefsGet',
    );
    expect(on.push).toEqual({ enabled: true, publicKey: keys.publicKey });
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    const off = await ok<{ push: { enabled: boolean; publicKey: string | null } }>(
      reader,
      'notifications.prefsGet',
    );
    expect(off.push).toEqual({ enabled: false, publicKey: null });
    const fresh = `https://fcm.googleapis.com/fcm/send/e2e-off-${newId()}`;
    const refused = await call<Refusal>(reader, 'push.subscribe', { endpoint: fresh });
    expect(refused.status).toBe(422);
    expect(refused.data.code).toBe('VALIDATION');
    expect(refused.data.data?.issues).toEqual([{ path: '', code: 'push_off' }]);
    expect((await subscriptionsOf(reader.userId)).map((s) => s.endpoint)).toEqual([device]);
  }, 60_000);
});
