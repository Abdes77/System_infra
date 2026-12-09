// K1, notifications (docs/design/part-07.md 5, T07A). Cases 1, 2, 6 and 7 (T07AS05): the inbox
// procedures answer and change only the caller's own rows of the request's tenant, and the text of
// a notification is built for its reader, so a record the reader may not read, or whose label is
// hidden for the reader, puts no label in the title. Case 3: `people.list` is open to every
// member, so it must name the members of the request's tenant only: ids of users of A alone,
// sent on B's host, find nothing; a search on A's host for B's owner's name finds nothing; and no
// answer holds an email address. Each case has a control that shows the same call works in the
// tenant the users belong to, and B is unchanged after each. Case 8 (T07AS06): the workspace
// defaults need the grant `customize`; a member without it is refused and nothing changes.
// Cases 6 (email) and 10 (T07AS07): the email of `notifications.deliver` is built under the
// recipient's record store, so it names no record the recipient may not read; someone who is no
// longer a member is no recipient (`recipientAccess` null) and their email is `skipped`.
// Case 6 (digest, T07AS08): the daily summary of `notifications.digest` is built under the
// recipient's record store too, so it names no record the recipient may not read.
// Cases 1, 4 and 5 for `push.*` (T07AS18): B's member with A's endpoint changes nothing of A; a
// member cannot remove another member's device; an endpoint the server may not call (`http:`, a
// host off `PUSH_HOSTS`, a host resolving to a private address) is refused and stores nothing; a
// support session cannot register a device for the user it is looking at.
import './faults.ts';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { setPushLookup } from '../../src/adapters/push.ts';
import { createSupportSession } from '../../src/auth/index.ts';
import { registerServerJobs } from '../../src/index.ts';
import { digestRun } from '../../src/jobs/notifications-digest.ts';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import { commitNotify, NOTIFICATIONS_DELIVER_JOB } from '../../src/notifications/notify.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { type Answer, callAs, REFUSED } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
let w: World;
let before: Record<string, string>;

/** Gives a user a name in the sign-in library. */
const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );

beforeAll(async () => {
  w = await createWorld(app);
  await nameUser(w.a.ids.ownerId, `Ann ${w.a.sentinel} Owner`);
  await nameUser(w.a.ids.memberId, `Mia ${w.a.sentinel} Member`);
  await nameUser(w.b.ids.ownerId, `Quentin ${w.b.sentinel} Owner`);
  await nameUser(w.b.ids.memberId, `Rosa ${w.b.sentinel} Member`);
  clearPeopleCache();
  before = await fingerprint(w.b);
}, 180_000);

const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = () => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const peopleOf = (answer: Answer) =>
  (answer.data as { people: { id: string; name: string }[] }).people;
const expectNoEmail = (answer: Answer) => {
  expect(JSON.stringify(answer.data), 'an email address in the answer').not.toMatch(/@/);
};
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

describe('people across tenants', () => {
  it("T07A attack 3: people.list with ids of users of tenant A only, on B's host, returns nothing", async () => {
    const ids = [w.a.ids.ownerId, w.a.ids.memberId, w.a.ids.spareId];
    const refused = await callAs(app, asB(), 'people.list', { ids });
    expect(refused.status, JSON.stringify(refused.data)).toBe(200);
    expect(refused.data).toEqual({ people: [] });
    expectNoEmail(refused);
    // Control: the same ids on A's host name A's members.
    const control = await callAs(app, asA(), 'people.list', { ids });
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(peopleOf(control).map((p) => p.id)).toEqual(ids);
    expect(peopleOf(control)[0]).toEqual({
      id: w.a.ids.ownerId,
      name: `Ann ${w.a.sentinel} Owner`,
    });
    expectNoEmail(control);
    expect(leaksOf(control.data, w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it("T07A attack 3: on A's host, a search for B's owner's name finds nothing", async () => {
    const refused = await callAs(app, asA(), 'people.list', { query: w.b.sentinel });
    expect(refused.status, JSON.stringify(refused.data)).toBe(200);
    expect(refused.data).toEqual({ people: [] });
    const quentin = await callAs(app, asA(), 'people.list', { query: 'quentin' });
    expect(quentin.data).toEqual({ people: [] });
    const all = await callAs(app, asA(), 'people.list', { limit: 20 });
    expect(all.status).toBe(200);
    expect(leaksOf(all.data, w.b)).toEqual([]);
    expect(peopleOf(all).map((p) => p.id)).not.toContain(w.b.ids.ownerId);
    for (const answer of [refused, quentin, all]) expectNoEmail(answer);
    // Control: the same search on B's host finds B's owner.
    const control = await callAs(app, asB(), 'people.list', { query: 'quentin' });
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(control.data).toEqual({
      people: [{ id: w.b.ids.ownerId, name: `Quentin ${w.b.sentinel} Owner` }],
    });
    expectNoEmail(control);
    await expectBUnchanged();
  });

  it("T07A attack 3: the member of both tenants sees on A's host only A's members", async () => {
    const res = await callAs(
      app,
      { host: w.a.ids.host, cookie: w.dual.onA.cookie },
      'people.list',
      { ids: [w.b.ids.ownerId, w.b.ids.memberId, w.a.ids.memberId] },
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      people: [{ id: w.a.ids.memberId, name: `Mia ${w.a.sentinel} Member` }],
    });
    expectNoEmail(res);
    await expectBUnchanged();
  });
});

// ---------- T07AS05: the inbox procedures ----------

/** A kind whose title names the record, with a link of its own (part 8's notify step). */
const ABOUT_RECORD = defineNotificationKind({
  key: 'k1test.about_record',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'system.test.title',
  authorText: true,
  link: (n) => `/k1test/${n.id}`,
});
const seedActor = { userId: null, staffId: null, requestId: 'k1-notifications' };

interface Item {
  id: string;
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
const itemsOf = (answer: Answer) => (answer.data as Page).items;
interface PrefsAnswer {
  kinds: { key: string; inbox: boolean; email: string; push: boolean; locked: boolean }[];
}

/** A notification of `ABOUT_RECORD` about A's record, for `userId` of A. */
async function aboutARecord(userId: string): Promise<string> {
  const made = await commitNotify(w.a.db, seedActor, {
    kind: ABOUT_RECORD.key,
    userIds: [userId],
    actorUserId: null,
    typeId: w.a.ids.sharedTypeId,
    recordId: w.a.ids.recordId,
    text: { title: { en: '{record} changed' } },
  });
  expect(made.created).toBe(1);
  return made.ids[0] as string;
}

/** The push subscriptions of `endpoint` in a tenant, as stored. */
const pushRowsOf = (tenantId: string, endpoint: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const found = await c.query(
      `select id::text as id, user_id::text as user_id from tenant.push_subscriptions
        where endpoint_hash = $1 order by id`,
      [createHash('sha256').update(endpoint, 'utf8').digest('hex')],
    );
    await c.query('commit');
    return found as { id: string; user_id: string }[];
  });

/** A's notification row as stored. */
const rowOfA = async (id: string) => {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
    const found = await c.query(
      'select user_id::text as user_id, read_at, archived_at from tenant.notifications where id = $1::uuid',
      [id],
    );
    await c.query('commit');
    return found;
  });
  return rows[0];
};

describe('the inbox across tenants and users', () => {
  /** A's member (A2), whose roles hide the label field of the shared type. */
  let member: TestSession;
  /** A's spare user, whose roles read nothing of the shared type. */
  let spare: TestSession;

  beforeAll(async () => {
    // A role of A that reads the shared type with its label field hidden.
    const hiddenLabel = newId();
    const draft = await getDraft(w.a.db);
    const view = await applyDraftOps(w.a.db, seedActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        {
          op: 'add',
          object: {
            id: hiddenLabel,
            kind: 'role',
            key: 'x_hidden_label',
            body: {
              name: { en: 'Hidden label' },
              grants: {},
              rules: {
                [w.a.ids.sharedTypeId]: {
                  read: { allow: true },
                  fields: { [w.a.ids.nameFieldId]: 'hidden' },
                },
              },
            },
          },
        },
      ],
    });
    const versions = await listVersions(w.a.db);
    await publish(w.a.db, seedActor, {
      baseVersion: Math.max(...versions.map((v) => v.version)),
      expectedRev: view.rev,
    });
    await setUserRoles(w.a.db, seedActor, w.a.ids.memberId, [hiddenLabel]);
    // A's own role reads nothing.
    await setUserRoles(w.a.db, seedActor, w.a.ids.spareId, [w.a.ids.roleId]);
    member = await signInAs(`member.${w.a.sentinel}@example.test`, w.a.ids.host);
    spare = await signInAs(`spare.${w.a.sentinel}@example.test`, w.a.ids.host);
  }, 120_000);

  it("T07A attack 1: a member of B calls every notifications and push procedure with A's ids, and on A's host: nothing of A is returned or changed", async () => {
    // A's own choices, which B must neither see nor change.
    const aDefaults = await callAs(app, asA(), 'notifications.defaultsSet', {
      kinds: [{ key: 'system.test', email: 'off' }],
    });
    expect(aDefaults.status, JSON.stringify(aDefaults.data)).toBe(200);
    const aPrefs = await callAs(app, asA(), 'notifications.prefsSet', {
      kinds: [{ key: 'system.test', inbox: false }],
      digestHour: 21,
      timeZone: 'Asia/Tokyo',
    });
    expect(aPrefs.status, JSON.stringify(aPrefs.data)).toBe(200);
    const aBefore = await fingerprint(w.a);
    const aId = w.a.ids.notificationId;
    const aEndpoint = w.a.ids.pushEndpoint;
    const onB = [
      ['notifications.list', {}],
      ['notifications.list', { filter: 'unread' }],
      ['notifications.markRead', { ids: [aId], read: true }],
      ['notifications.markRead', { ids: [aId], read: false }],
      ['notifications.archive', { ids: [aId] }],
      ['notifications.test', undefined],
      ['notifications.prefsGet', undefined],
      ['notifications.prefsSet', { kinds: [{ key: 'system.test', email: 'digest' }] }],
      ['notifications.defaultsGet', undefined],
      ['notifications.defaultsSet', { kinds: [{ key: 'system.test', push: false }] }],
      ['push.subscribe', { endpoint: aEndpoint }],
      ['push.unsubscribe', { endpoint: aEndpoint }],
    ] as const;
    for (const [path, input] of onB) {
      const res = await callAs(app, asB(), path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
      expect(leaksOf(res.data, w.a, [aId, aEndpoint]), path).toEqual([]);
      if (path === 'notifications.markRead' || path === 'notifications.archive') {
        expect(res.data, path).toEqual({ changed: 0 });
      }
    }
    // B's own list holds B's notification and nothing of A.
    const bList = await callAs(app, asB(), 'notifications.list', { limit: 50 });
    const bIds = itemsOf(bList).map((i) => i.id);
    expect(bIds).toContain(w.b.ids.notificationId);
    expect(bIds).not.toContain(aId);
    // B's session on A's host: refused, nothing of A.
    const bOnA = { host: w.a.ids.host, cookie: w.b.owner.cookie };
    for (const [path, input] of onB) {
      const res = await callAs(app, bOnA, path, input);
      expect(REFUSED, `${path} on A's host: ${res.status}`).toContain(res.status);
      expect(leaksOf(res.data, w.a, [aId, aEndpoint]), path).toEqual([]);
    }
    expect(changed(aBefore, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    expect(await pushRowsOf(w.a.ids.tenantId, aEndpoint)).toEqual([
      { id: w.a.ids.pushSubscriptionId, user_id: w.a.ids.ownerId },
    ]);
    // B kept no row of the endpoint it subscribed and removed again.
    expect(await pushRowsOf(w.b.ids.tenantId, aEndpoint)).toEqual([]);
    expect(await rowOfA(aId)).toMatchObject({ read_at: null, archived_at: null });
    // B's answers hold B's settings, never A's: the kind defaults and B's own write.
    const bPrefs = await callAs(app, asB(), 'notifications.prefsGet');
    expect(bPrefs.data).toMatchObject({ digestHour: 7, timeZone: 'UTC' });
    expect((bPrefs.data as PrefsAnswer).kinds.find((k) => k.key === 'system.test')).toMatchObject({
      inbox: true,
      locked: false,
    });
    const bDefaults = await callAs(app, asB(), 'notifications.defaultsGet');
    expect(
      (bDefaults.data as PrefsAnswer).kinds.find((k) => k.key === 'system.test'),
    ).toMatchObject({ inbox: true, email: 'instant', push: false, locked: false });
    // Control: A's owner still has A's choices.
    const aGot = await callAs(app, asA(), 'notifications.prefsGet');
    expect(aGot.data).toMatchObject({ digestHour: 21, timeZone: 'Asia/Tokyo' });
    expect((aGot.data as PrefsAnswer).kinds.find((k) => k.key === 'system.test')).toMatchObject({
      inbox: false,
    });
    const aDef = await callAs(app, asA(), 'notifications.defaultsGet');
    expect((aDef.data as PrefsAnswer).kinds.find((k) => k.key === 'system.test')).toMatchObject({
      email: 'off',
      push: true,
    });
    // Control: A's owner sees A's notification, with A's record label.
    const control = await callAs(app, asA(), 'notifications.list', { limit: 50 });
    const own = itemsOf(control).find((i) => i.id === aId);
    expect(own).toMatchObject({ typeId: w.a.ids.sharedTypeId, recordId: w.a.ids.recordId });
    expect(leaksOf(control.data, w.b)).toEqual([]);
  });

  it("T07A attack 2: user A2 marks and archives A1's notifications: changed 0, A1's rows unchanged, A2's list never holds them", async () => {
    const a1 = w.a.ids.notificationId;
    const asA2 = { host: w.a.ids.host, cookie: member.cookie };
    for (const [path, input] of [
      ['notifications.markRead', { ids: [a1], read: true }],
      ['notifications.markRead', { ids: [a1], read: false }],
      ['notifications.archive', { ids: [a1] }],
    ] as const) {
      const res = await callAs(app, asA2, path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
      expect(res.data, path).toEqual({ changed: 0 });
    }
    // `all` of A2 changes only A2's rows.
    const all = await callAs(app, asA2, 'notifications.markRead', { all: true, read: true });
    expect(all.status).toBe(200);
    const row = await rowOfA(a1);
    expect(row).toMatchObject({ user_id: w.a.ids.ownerId, read_at: null, archived_at: null });
    for (const filter of ['all', 'unread'] as const) {
      const list = await callAs(app, asA2, 'notifications.list', { filter, limit: 50 });
      expect(list.status).toBe(200);
      expect(itemsOf(list).map((i) => i.id)).not.toContain(a1);
      expect(JSON.stringify(list.data)).not.toContain(a1);
    }
    // Control: A1 (the owner) still has it, unread.
    const control = await callAs(app, asA(), 'notifications.list', { filter: 'unread', limit: 50 });
    expect(itemsOf(control).map((i) => i.id)).toContain(a1);
  });

  it('T07A attack 6: a notification about a record the reader may not read has no label in the title and null typeId, recordId and link', async () => {
    const id = await aboutARecord(w.a.ids.spareId);
    const res = await callAs(
      app,
      { host: w.a.ids.host, cookie: spare.cookie },
      'notifications.list',
      {
        limit: 50,
      },
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const item = itemsOf(res).find((i) => i.id === id);
    expect(item).toMatchObject({
      title: 'This is a test notification',
      typeId: null,
      recordId: null,
      link: null,
    });
    const text = JSON.stringify(res.data);
    expect(text).not.toContain(`${w.a.sentinel} record`);
    expect(text).not.toContain(w.a.ids.recordId);
    // Control: the owner, who may read it, gets the label, the ids and the link.
    const ownerId = await aboutARecord(w.a.ids.ownerId);
    const control = await callAs(app, asA(), 'notifications.list', { limit: 50 });
    expect(itemsOf(control).find((i) => i.id === ownerId)).toEqual(
      expect.objectContaining({
        title: `${w.a.sentinel} record changed`,
        typeId: w.a.ids.sharedTypeId,
        recordId: w.a.ids.recordId,
        link: `/k1test/${ownerId}`,
      }),
    );
  });

  it("T07A attack 7: a notification whose record's label field is hidden for the reader has no label; the ids stay, the record being readable", async () => {
    const id = await aboutARecord(w.a.ids.memberId);
    const asA2 = { host: w.a.ids.host, cookie: member.cookie };
    // The member reads the record, without its name.
    const got = await callAs(app, asA2, 'records.get', {
      typeId: w.a.ids.sharedTypeId,
      id: w.a.ids.recordId,
    });
    expect(got.status, JSON.stringify(got.data)).toBe(200);
    expect(JSON.stringify(got.data)).not.toContain(`${w.a.sentinel} record`);
    const res = await callAs(app, asA2, 'notifications.list', { limit: 50 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const item = itemsOf(res).find((i) => i.id === id);
    expect(item).toMatchObject({
      title: 'This is a test notification',
      typeId: w.a.ids.sharedTypeId,
      recordId: w.a.ids.recordId,
      link: `/k1test/${id}`,
    });
    expect(JSON.stringify(res.data)).not.toContain(`${w.a.sentinel} record`);
  });

  it('T07A attack 8: a member without customize calls notifications.defaultsGet and defaultsSet: FORBIDDEN, nothing changed', async () => {
    const asA2 = { host: w.a.ids.host, cookie: member.cookie };
    const aBefore = await fingerprint(w.a);
    for (const [path, input] of [
      ['notifications.defaultsGet', undefined],
      [
        'notifications.defaultsSet',
        { kinds: [{ key: 'system.test', email: 'off', locked: true }] },
      ],
      ['notifications.defaultsSet', { kinds: [] }],
    ] as const) {
      const res = await callAs(app, asA2, path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(403);
      expect(res.data, path).toMatchObject({ code: 'FORBIDDEN' });
      expect(JSON.stringify(res.data), path).not.toContain('system.test');
    }
    expect(changed(aBefore, await fingerprint(w.a)), 'what of tenant A changed').toEqual([]);
    // The member's own preferences stay open to the member.
    const own = await callAs(app, asA2, 'notifications.prefsGet');
    expect(own.status, JSON.stringify(own.data)).toBe(200);
    // Control: A's owner, who holds customize, reads the defaults.
    const control = await callAs(app, asA(), 'notifications.defaultsGet');
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect((control.data as PrefsAnswer).kinds.map((k) => k.key)).toContain('system.test');
  });
});

// ---------- T07AS07: the notification email ----------

/** A kind that mails at once, whose author title names the record. */
const MAILED = defineNotificationKind({
  key: 'k1test.mailed',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'instant', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});

/** A notification of `MAILED` about A's record, for `userId` of A. */
async function mailedAboutA(userId: string): Promise<string> {
  const made = await commitNotify(w.a.db, seedActor, {
    kind: MAILED.key,
    userIds: [userId],
    actorUserId: null,
    typeId: w.a.ids.sharedTypeId,
    recordId: w.a.ids.recordId,
    text: { title: { en: '{record} changed' } },
  });
  expect(made.created).toBe(1);
  return made.ids[0] as string;
}

/** Runs A's jobs; every run of `notifications.deliver` must end `done`. */
async function runDeliveryOfA(): Promise<void> {
  const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  expect(ran.every((r) => r.tenantId === w.a.ids.tenantId)).toBe(true);
  const delivered = ran.filter((r) => r.job === NOTIFICATIONS_DELIVER_JOB);
  expect(delivered.length).toBeGreaterThan(0);
  expect(delivered.map((r) => r.outcome).filter((o) => o !== 'done')).toEqual([]);
}

/** The messages of `email` that hold the inbox link of notification `id`. */
const mailOf = async (email: string, id: string) =>
  (await readFakeInbox(email)).filter((m) => m.text.includes(`/inbox?n=${id}`));

const emailStateOfA = async (id: string) => {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
    const found = await c.query(
      'select email_state from tenant.notifications where id = $1::uuid',
      [id],
    );
    await c.query('commit');
    return found;
  });
  return rows[0]?.email_state;
};

/** A kind summarized once a day, whose author title names the record. */
const DIGESTED = defineNotificationKind({
  key: 'k1test.digested',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});

/** A notification of `DIGESTED` about A's record, for `userId` of A. */
async function digestedAboutA(userId: string): Promise<string> {
  const made = await commitNotify(w.a.db, seedActor, {
    kind: DIGESTED.key,
    userIds: [userId],
    actorUserId: null,
    typeId: w.a.ids.sharedTypeId,
    recordId: w.a.ids.recordId,
    text: { title: { en: '{record} changed' } },
  });
  expect(made.created).toBe(1);
  return made.ids[0] as string;
}

/** The context of a run of `notifications.digest` for tenant A, as the runner gives it. */
const digestContextOfA = (): JobContext => ({
  job: 'notifications.digest',
  tenantId: w.a.ids.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  db: w.a.db,
  actor: { userId: null, staffId: null, requestId: 'k1-notifications-digest' },
  idempotencyKey: `notifications.digest:${w.a.ids.tenantId}:k1`,
  commit: (change) => commitChange(w.a.db, change),
});

describe('the notification email across users', () => {
  const spareEmail = () => `spare.${w.a.sentinel}@example.test`;

  beforeAll(() => {
    process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-notifications-'));
    delete process.env.RESEND_API_KEY;
    registerServerJobs();
  });

  afterAll(async () => {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [w.a.ids.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [w.a.ids.tenantId]);
    });
  }, 30_000);

  it('T07A attack 6 (email): the email of a notification about a record the recipient may not read holds no label and no record id', async () => {
    // The spare user's role reads nothing of the shared type; the owner reads the record.
    const bBefore = await fingerprint(w.b);
    const id = await mailedAboutA(w.a.ids.spareId);
    const control = await mailedAboutA(w.a.ids.ownerId);
    await runDeliveryOfA();
    expect(await emailStateOfA(id)).toBe('sent');
    const mail = await mailOf(spareEmail(), id);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.subject).toBe('This is a test notification');
    const text = JSON.stringify(mail);
    expect(text).not.toContain(`${w.a.sentinel} record`);
    expect(text).not.toContain(w.a.ids.recordId);
    expect(text).not.toContain(w.a.ids.sharedTypeId);
    expect(leaksOf(mail, w.b)).toEqual([]);
    // Control: the owner's email names the record.
    const own = await mailOf(w.a.ownerEmail, control);
    expect(own).toHaveLength(1);
    expect(own[0]?.subject).toBe(`${w.a.sentinel} record changed`);
    expect(leaksOf(own, w.b)).toEqual([]);
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  }, 120_000);

  it('T07A attack 6 (digest): the digest of a notification about a record the recipient may not read holds no label and no record id', async () => {
    const bBefore = await fingerprint(w.b);
    const id = await digestedAboutA(w.a.ids.spareId);
    const control = await digestedAboutA(w.a.ids.ownerId);
    // Both are due at any hour of today: digest hour 0, in UTC, no summary yet.
    await commitChange(w.a.db, {
      actor: seedActor,
      action: 'k1test.digest_hour',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        tx.query(
          `insert into tenant.notification_users (tenant_id, user_id, digest_hour, time_zone)
           select $1::uuid, u, 0, 'UTC' from unnest($2::uuid[]) as u
           on conflict (tenant_id, user_id) do update
             set digest_hour = 0, time_zone = 'UTC', last_digest_on = null`,
          [tx.tenantId, [w.a.ids.spareId, w.a.ids.ownerId]],
        ),
      audit: () => ({}),
      events: () => [{ topic: 'k1test.noise', payload: {} }],
    });
    expect(await digestRun(digestContextOfA(), { now: new Date() })).toBeUndefined();
    expect(await emailStateOfA(id)).toBe('sent');
    const mail = await mailOf(spareEmail(), id);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.text).toContain('This is a test notification');
    const text = JSON.stringify(mail);
    expect(text).not.toContain(`${w.a.sentinel} record`);
    expect(text).not.toContain(w.a.ids.recordId);
    expect(text).not.toContain(w.a.ids.sharedTypeId);
    expect(leaksOf(mail, w.b)).toEqual([]);
    // Control: the owner's summary names the record.
    const own = await mailOf(w.a.ownerEmail, control);
    expect(own).toHaveLength(1);
    expect(own[0]?.text).toContain(`${w.a.sentinel} record changed`);
    expect(leaksOf(own, w.b)).toEqual([]);
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  }, 120_000);

  it('T07A attack 10: a removed member: recipientAccess is null and the email is skipped', async () => {
    const bBefore = await fingerprint(w.b);
    const id = await mailedAboutA(w.a.ids.spareId);
    const control = await mailedAboutA(w.a.ids.ownerId);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        w.a.ids.tenantId,
        w.a.ids.spareId,
      ]),
    );
    expect(
      await recipientAccess(w.a.db, w.a.ids.tenantId, w.a.ids.spareId, 'k1-notifications'),
    ).toBeNull();
    // A user of B is no recipient in A either.
    expect(
      await recipientAccess(w.a.db, w.a.ids.tenantId, w.b.ids.ownerId, 'k1-notifications'),
    ).toBeNull();
    await runDeliveryOfA();
    expect(await emailStateOfA(id)).toBe('skipped');
    expect(await mailOf(spareEmail(), id)).toEqual([]);
    // Control: the owner, still a member, is a recipient and gets the email.
    expect(
      await recipientAccess(w.a.db, w.a.ids.tenantId, w.a.ids.ownerId, 'k1-notifications'),
    ).not.toBeNull();
    expect(await emailStateOfA(control)).toBe('sent');
    expect(await mailOf(w.a.ownerEmail, control)).toHaveLength(1);
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  }, 120_000);
});

// ---------- T07AS18: push subscriptions ----------

describe('push subscriptions across users', () => {
  /** A fresh endpoint on `host`, a listed push service unless the case says otherwise. */
  const endpointOn = (host: string, scheme = 'https') =>
    `${scheme}://${host}/fcm/send/k1push-${newId()}`;
  const issuesOf = (answer: Answer) =>
    (answer.data as { data?: { issues?: unknown[] } }).data?.issues ?? [];

  it("T07A attack 4: push.unsubscribe with another user's endpoint: the row stays", async () => {
    const bBefore = await fingerprint(w.b);
    const member = await signInAs(`member.${w.a.sentinel}@example.test`, w.a.ids.host);
    const asA2 = { host: w.a.ids.host, cookie: member.cookie };
    const owners = { id: w.a.ids.pushSubscriptionId, user_id: w.a.ids.ownerId };
    const res = await callAs(app, asA2, 'push.unsubscribe', { endpoint: w.a.ids.pushEndpoint });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect(await pushRowsOf(w.a.ids.tenantId, w.a.ids.pushEndpoint)).toEqual([owners]);
    // Control: A2 removes a device of their own.
    const own = endpointOn('fcm.googleapis.com');
    expect((await callAs(app, asA2, 'push.subscribe', { endpoint: own })).status).toBe(200);
    expect(await pushRowsOf(w.a.ids.tenantId, own)).toHaveLength(1);
    expect((await callAs(app, asA2, 'push.unsubscribe', { endpoint: own })).status).toBe(200);
    expect(await pushRowsOf(w.a.ids.tenantId, own)).toEqual([]);
    expect(await pushRowsOf(w.a.ids.tenantId, w.a.ids.pushEndpoint)).toEqual([owners]);
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('T07A attack 5: push.subscribe with http:, a host off the list, or a host whose lookup answers a private address: VALIDATION, no row', async () => {
    const bBefore = await fingerprint(w.b);
    setPushLookup(async (host) =>
      host.startsWith('k1private.')
        ? [{ address: '10.0.0.7', family: 4 }]
        : [{ address: '142.250.74.10', family: 4 }],
    );
    try {
      for (const endpoint of [
        endpointOn('fcm.googleapis.com', 'http'),
        endpointOn('push.example.com'),
        endpointOn('localhost'),
        endpointOn(`${w.b.sentinel}.example.test`),
        endpointOn('k1private.push.apple.com'),
      ]) {
        const res = await callAs(app, asA(), 'push.subscribe', { endpoint });
        expect(res.status, `${endpoint}: ${JSON.stringify(res.data)}`).toBe(422);
        expect(issuesOf(res), endpoint).toEqual([{ path: 'endpoint', code: 'push_host' }]);
        expect(await pushRowsOf(w.a.ids.tenantId, endpoint), endpoint).toEqual([]);
      }
      // Control: a listed host with public addresses is stored.
      const allowed = endpointOn('k1public.push.apple.com');
      const ok = await callAs(app, asA(), 'push.subscribe', { endpoint: allowed });
      expect(ok.status, JSON.stringify(ok.data)).toBe(200);
      expect(await pushRowsOf(w.a.ids.tenantId, allowed)).toMatchObject([
        { user_id: w.a.ids.ownerId },
      ]);
    } finally {
      setPushLookup(async () => [{ address: '142.250.74.10', family: 4 }]);
    }
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  it('T07A attack 5 (support): a support session calls push.subscribe: FORBIDDEN, no row', async () => {
    const bBefore = await fingerprint(w.b);
    const support = await createSupportSession(w.a.ids.ownerId, w.a.ids.tenantId, newId(), newId());
    const asSupport = { host: w.a.ids.host, cookie: support.setCookie.split(';')[0] as string };
    const endpoint = endpointOn('fcm.googleapis.com');
    const res = await callAs(app, asSupport, 'push.subscribe', { endpoint });
    expect(res.status, JSON.stringify(res.data)).toBe(403);
    expect(await pushRowsOf(w.a.ids.tenantId, endpoint)).toEqual([]);
    // The world's device stays the owner's (a support session cannot move it either).
    const moved = await callAs(app, asSupport, 'push.subscribe', {
      endpoint: w.a.ids.pushEndpoint,
    });
    expect(moved.status).toBe(403);
    expect(await pushRowsOf(w.a.ids.tenantId, w.a.ids.pushEndpoint)).toEqual([
      { id: w.a.ids.pushSubscriptionId, user_id: w.a.ids.ownerId },
    ]);
    // Control: the same session is a working session of the owner otherwise.
    expect((await callAs(app, asSupport, 'me.get')).status).toBe(200);
    expect(changed(bBefore, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
