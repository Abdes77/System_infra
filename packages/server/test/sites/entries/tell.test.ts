// Who hears of what strangers send (track TWS8, step S04n; autobuild/SPEC.md Q45.806, Q45.808): what
// became a lead, once to the person responsible for it or to the administrators; what waits and a day
// over its limit, once a day to the administrators; the figures for staff. And what a notification
// holds of it: numbers and ids, whatever a stranger typed, in the row, the mail, the digest and the
// push; the words only in the open page of who may decide at that moment. Workspaces of this file only.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, restoreProcessEnv } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateVapidKeys } from '../../../../../tools/push/keys.mjs';
import { setPushLookup } from '../../../src/adapters/push.ts';
import { runAction } from '../../../src/assistant/index.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { localTime, NOTIFICATIONS_DIGEST_JOB } from '../../../src/jobs/notifications-digest.ts';
import { notify } from '../../../src/notifications/notify.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import {
  STUCK_METRIC,
  TELL_EVERY_MS,
  TELL_EVERY_OVER_MS,
  tellEntries,
  WAITING_METRIC,
} from '../../../src/sites/entries/tell.ts';
import { testApp } from '../../../src/testing.ts';
import { contextOf } from '../../assistant/support.ts';
import { ROLE_IDS } from '../../procedures/support.ts';
import { inChange } from '../seams-support.ts';
import { rowsOf } from '../store-support.ts';
import { platformSql, setFeatures, tenantSql } from '../support.ts';
import { EntryRunner } from './entry-runner.ts';
import { erase, jobContext, plant } from './erase-support.ts';
import {
  actor,
  entriesOf,
  entryOf,
  leadStore,
  send,
  sendAs,
  someone,
  work,
} from './lead-support.ts';
import { waitingRuns } from './tell-support.ts';
import {
  alter,
  type Caller,
  caller,
  type EntriesWorkspace,
  entriesWorkspace,
  given,
  LEAD,
  LEAD_FIELDS,
  setLimits,
  UNASSIGNED,
} from './workspace-support.ts';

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

const MAILS = mkdtempSync(join(tmpdir(), 'inbox-entries-'));
const PUSHES = mkdtempSync(join(tmpdir(), 'push-entries-'));
const made: string[] = [];
/** Reads the roles of its callers at each request. */
const freshApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }) });
beforeAll(() => {
  resetJobs();
  registerServerJobs();
  const keys = generateVapidKeys();
  Object.assign(process.env, {
    FAKE_INBOX_DIR: MAILS,
    FAKE_PUSH_DIR: PUSHES,
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: 'mailto:push@example.test',
  });
  delete process.env.RESEND_API_KEY;
  setPushLookup(async () => [{ address: '142.250.74.10', family: 4 }]);
});
afterAll(async () => {
  setPushLookup(null);
  resetJobs();
  await closeJobsHarness();
  for (const tenantId of made) await purgeTenant(tenantId);
}, 30_000);

// A workspace for each case: what is told depends on what was told before.
let it1: EntriesWorkspace;
let app: ReturnType<typeof testApp>;
let as: Caller;
beforeEach(async () => {
  it1 = await entriesWorkspace();
  made.push(it1.ws.tenantId);
  app = freshApp();
  as = caller(() => app, it1.ws);
}, 60_000);

const side = () => it1.side;
const tell = (now?: Date, payload: { [key: string]: string } = {}) =>
  tellEntries(jobContext(side(), 'sites.entries.tell', payload), now ? { now } : {});
const later = (ms: number) => new Date(Date.now() + ms);
const DAY = 86_400_000;
const today = (at = new Date()) => at.toISOString().slice(0, 10);

type Notice = {
  kind: string;
  user: string;
  subject: Record<string, number>;
  typeId: string | null;
  recordId: string | null;
  key: string | null;
};
/** The seconds from `now` until the one run that waits; null: none waits. */
const waitAfter = async (now: Date): Promise<number | null> => {
  const [run, ...more] = await waitingRuns(side(), now);
  expect(more).toEqual([]);
  return run ? Math.ceil((run.at.getTime() - now.getTime()) / 1000) : null;
};
const notices = (kind?: string): Promise<Notice[]> =>
  rowsOf<Notice>(
    side().t,
    `select kind, user_id::text as user, subject, type_id::text as "typeId",
            record_id::text as "recordId", dedupe_key as key
       from tenant.notifications
      where tenant_id = $1::uuid and kind like 'sites.%' and ($2::text is null or kind = $2)
      order by created_at, id`,
    [it1.ws.tenantId, kind ?? null],
  );
const NEW = 'sites.entry_new';
const WAITING = 'sites.entries_waiting';
const OVER = 'sites.entries_over';
/** A lead somebody is responsible for. */
const assigned = async (userId: string, who = someone()) => {
  const lead = await (await leadStore(side())).create(LEAD, {
    id: newId(),
    values: {
      [LEAD_FIELDS.name]: who.name,
      [LEAD_FIELDS.email]: who.email,
      [LEAD_FIELDS.assignee]: userId,
    },
  });
  return { who, recordId: lead.id };
};

describe('what became a lead', () => {
  it('is told once to the person responsible, also when it was doubtful first', async () => {
    const sales = it1.ws.members.sales;
    const { who, recordId } = await assigned(sales.userId);
    const id = await send(side(), { person: who, suspect: true });
    await work(side());
    expect(await notices(NEW)).toEqual([]);
    const accepted = await as(it1.people.admin, 'sites.entries.accept', { entryId: id });
    expect(accepted.status).toBe(200);
    await work(side());
    const told = [
      { kind: NEW, user: sales.userId, subject: { count: 1 }, typeId: LEAD, recordId, key: null },
    ];
    expect(await notices(NEW)).toEqual(told);
    const told_at = async () =>
      (await entriesOf(side())).map((e) => (e as unknown as { told_at: Date }).told_at);
    const at = await told_at();
    expect(at).toEqual([expect.any(Date)]);
    // However often the job runs, also after the five minutes.
    await tell();
    await tell(later(TELL_EVERY_MS * 2));
    expect(await notices(NEW)).toEqual(told);
    expect(await told_at()).toEqual(at);
  });

  it('without one, or with one who cannot read the lead, the administrators', async () => {
    const { admin, blind } = it1.people;
    await send(side());
    await work(side());
    expect((await notices(NEW)).map(({ user }) => user)).toEqual([admin.userId]);
    const { who } = await assigned(blind.userId);
    await send(side(), { person: who });
    await work(side());
    await tell(later(TELL_EVERY_MS + 1_000));
    expect((await notices(NEW)).map(({ user }) => user)).toEqual([admin.userId, admin.userId]);
  });

  it('the responsible person also when the first administrator does not see who that is', async () => {
    const { admin, viewer, blind } = it1.people;
    await setUserRoles(it1.ws.db, actor, admin.userId, [UNASSIGNED.id]);
    await setUserRoles(it1.ws.db, actor, blind.userId, [ROLE_IDS.admin]);
    const { who } = await assigned(viewer.userId);
    await send(side(), { person: who });
    await work(side());
    expect((await notices(NEW)).map(({ user }) => user)).toEqual([viewer.userId]);
  });

  it('a hundred within five minutes: one notice now, and one afterwards with their number', async () => {
    await send(side());
    await work(side());
    expect((await notices(NEW)).map(({ subject }) => subject)).toEqual([{ count: 1 }]);
    for (let i = 0; i < 99; i += 1) await sendAs(side(), someone());
    await work(side());
    expect(await notices(NEW)).toHaveLength(1);
    await tell();
    const early = await waitAfter(new Date());
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThanOrEqual(TELL_EVERY_MS / 1000);
    await tell(later(TELL_EVERY_MS - 60_000));
    expect(await notices(NEW)).toHaveLength(1);
    await tell(later(TELL_EVERY_MS + 1_000));
    expect(await waitAfter(later(TELL_EVERY_MS + 1_000))).toBeNull();
    expect((await notices(NEW)).map(({ subject }) => subject)).toEqual([
      { count: 1 },
      { count: 99 },
    ]);
    expect((await notices()).every(({ kind }) => kind === NEW)).toBe(true);
  }, 90_000);

  it('two people who share entries are both told of all, and nobody waits for ever', async () => {
    const { admin } = it1.people;
    const sales = it1.ws.members.sales;
    // A second administrator, who is responsible for some leads too.
    await setUserRoles(it1.ws.db, actor, sales.userId, [ROLE_IDS.admin]);
    const { who } = await assigned(sales.userId);
    await send(side(), { person: who });
    await work(side());
    await send(side());
    await work(side());
    // The entry for both waits for the one who was just told.
    expect((await notices(NEW)).map(({ user }) => user)).toEqual([sales.userId]);
    await send(side(), { person: who });
    await work(side());
    await tell(later(TELL_EVERY_MS + 1_000));
    const second = (await notices(NEW)).slice(1).map(({ user, subject }) => [user, subject.count]);
    expect(Object.fromEntries(second)).toEqual({ [sales.userId]: 2, [admin.userId]: 1 });
  });
});

describe('on a day over its limit', () => {
  // A day nobody else of this file writes on, in the middle of it, so that no hour here ends it.
  const TEN = Date.parse(`${today(later(10 * DAY))}T10:00:00.000Z`);
  const MINUTE = 60_000;
  const at = (minutes: number) => new Date(TEN + minutes * MINUTE);
  const MIDNIGHT = 14 * 60;
  const came = async (n: number, minutes: number, recordId = newId()) =>
    plant(
      side(),
      Array.from({ length: n }, () => ({
        state: 'done' as const,
        recordId,
        at: at(minutes).toISOString(),
      })),
    );
  /** One run at that minute; a notice it writes is of that minute too. What is waited for after it. */
  const tellAt = async (minutes: number): Promise<number | null> => {
    const before = (await notices()).length;
    await tell(at(minutes));
    if ((await notices()).length > before) {
      await tenantSql(side().t, 'migrator', [
        [
          `update tenant.notifications set created_at = $2::timestamptz
            where tenant_id = $1::uuid and created_at < $3::timestamptz`,
          [it1.ws.tenantId, at(minutes).toISOString(), at(-60 * 24).toISOString()],
        ],
      ]);
    }
    return waitAfter(at(minutes));
  };
  const counts = async (userId = it1.people.admin.userId) =>
    (await notices(NEW)).filter(({ user }) => user === userId).map(({ subject }) => subject.count);

  it('a hundred more: one notice an hour with their number; the next day five minutes again', async () => {
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 3 });
    await came(3, 0);
    // At the limit and not over it: a normal day.
    expect(await tellAt(1)).toBeNull();
    expect(await counts()).toEqual([3]);
    await came(1, 2);
    // Over it now: the notice just before counts for the hour too.
    expect(await tellAt(2)).toBe(59 * 60);
    expect(await tellAt(7)).toBe(54 * 60);
    await came(99, 30);
    expect(await tellAt(60)).toBe(60);
    expect(await counts()).toEqual([3]);
    expect(await tellAt(61)).toBeNull();
    expect(await counts()).toEqual([3, 100]);

    await came(2, MIDNIGHT - 10);
    expect(await tellAt(MIDNIGHT - 10)).toBeNull();
    await came(1, MIDNIGHT - 9);
    // Not past the day's end.
    expect(await tellAt(MIDNIGHT - 8)).toBe(8 * 60);
    expect(await tellAt(MIDNIGHT)).toBeNull();
    await came(2, MIDNIGHT + 1);
    expect(await tellAt(MIDNIGHT + 1)).toBe(4 * 60);
    expect(await tellAt(MIDNIGHT + 5)).toBeNull();
    expect(await counts()).toEqual([3, 100, 2, 1, 2]);
  }, 60_000);

  it('just before midnight the five minutes are kept all the same', async () => {
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 0 });
    await came(1, MIDNIGHT - 2);
    expect(await tellAt(MIDNIGHT - 2)).toBeNull();
    await came(1, MIDNIGHT - 1);
    expect(await tellAt(MIDNIGHT - 1)).toBe(4 * 60);
  });

  it('it stays over when its entries are discarded, and a booking does not make it so', async () => {
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 2 });
    const ids = await came(3, 0);
    await tellAt(0);
    await tell(at(0), { over: today(at(0)) });
    await tenantSql(side().t, 'migrator', [
      [
        'delete from tenant.site_entries where tenant_id = $1::uuid and id = any($2::uuid[])',
        [it1.ws.tenantId, ids.slice(0, 2)],
      ],
    ]);
    await came(1, 1);
    expect(await tellAt(6)).toBe(54 * 60);

    // Another day, with three entries of which one is of a form.
    const next = 24 * 60;
    for (const kind of ['form', 'booking', 'booking'] as const) {
      await plant(side(), [{ kind, state: 'done', recordId: newId(), at: at(next).toISOString() }]);
    }
    expect(await tellAt(next)).toBeNull();
    await came(1, next + 1);
    expect(await tellAt(next + 1)).toBe(4 * 60);
  }, 30_000);

  it('who shares entries waits for nobody longer than the hour', async () => {
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 0 });
    const { admin } = it1.people;
    const sales = it1.ws.members.sales;
    await setUserRoles(it1.ws.db, actor, sales.userId, [ROLE_IDS.admin]);
    const { recordId } = await assigned(sales.userId);
    await came(1, 0);
    await tellAt(0);
    // One for both, at once after they were told; then, all the time, more for one of them alone.
    await came(1, 1);
    for (const minute of [10, 30, 50]) {
      await came(1, minute, recordId);
      expect(await tellAt(minute)).toBe((60 - minute) * 60);
    }
    expect(await tellAt(60)).toBeNull();
    expect(await counts(admin.userId)).toEqual([1, 1]);
    expect(await counts(sales.userId)).toEqual([1, 4]);

    // One was told before the other: the entry for both waits for the later one.
    await came(1, 90, recordId);
    await tellAt(120);
    await came(1, 121);
    expect(await tellAt(121)).toBe(59 * 60);
    expect(await tellAt(180)).toBeNull();
    expect(await counts(admin.userId)).toEqual([1, 1, 1]);

    // With nothing in common each is told when the own hour is over, the first one first.
    const own = (await assigned(admin.userId)).recordId;
    await came(1, 300, own);
    await tellAt(300);
    await came(1, 330, recordId);
    await tellAt(330);
    await came(1, 331, own);
    await came(1, 331, recordId);
    expect(await tellAt(331)).toBe(29 * 60);
    expect(await tellAt(360)).toBe(30 * 60);
    expect(await counts(admin.userId)).toEqual([1, 1, 1, 1, 1]);
    expect(await tellAt(390)).toBeNull();
  }, 30_000);

  it('two processes at once: one notice, and the hour holds for both', async () => {
    // Always over, so that no midnight ends the day here.
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 0 });
    const other = await EntryRunner.start();
    try {
      const both = async () => {
        await inChange(side().t, (tx) => enqueueJob(tx, 'sites.entries.tell', {}));
        await inChange(side().t, (tx) => enqueueJob(tx, 'sites.entries.tell', {}));
        await Promise.all([other.run(side()), work(side())]);
      };
      const now = new Date().toISOString();
      const done = (n: number) =>
        plant(
          side(),
          Array.from({ length: n }, () => ({ state: 'done' as const, recordId: newId(), at: now })),
        );
      await done(40);
      await both();
      expect(await counts()).toEqual([40]);
      await done(60);
      await both();
      await tell(later(TELL_EVERY_MS + 60_000));
      expect(await counts()).toEqual([40]);
      // And runs at the very same moment, each over a connection of its own.
      const late = new Date(Date.now() + TELL_EVERY_OVER_MS + 1_000);
      await Promise.all([tell(late), tell(late), tell(late)]);
      expect(await counts()).toEqual([40, 60]);
    } finally {
      await other.kill();
    }
  }, 60_000);
});

describe('what waits', () => {
  it.each([
    ['before its lead was looked for', 'a'],
    ['when its lead was there', 'c'],
  ] as const)(
    'one whose job failed for good %s: counted, and it can be accepted',
    async (_when, where) => {
      const id = await send(side());
      entryHooks.at = async (seam) => {
        if (seam === where) throw new Error('broken');
      };
      try {
        await work(side());
        const entry = await entryOf(side(), id);
        expect(entry).toMatchObject({ state: 'received', error_code: 'job_failed' });
        // The lead that is there is not lost sight of.
        expect(entry.record_id === null).toBe(where === 'a');
        expect((await notices(WAITING)).map(({ subject }) => subject)).toEqual([
          { count: 1, suspect: 0, unbound: 0, refused: 0 },
        ]);
        // It fails once more: the code is there, and nothing is said a second time.
        await given(as(it1.people.admin, 'sites.entries.accept', { entryId: id }));
        await work(side());
        expect((await entryOf(side(), id)).error_code).toBe('job_failed');
      } finally {
        delete entryHooks.at;
      }
      const answer = await given(
        as<{ queued: boolean }>(it1.people.admin, 'sites.entries.accept', { entryId: id }),
      );
      expect(answer).toEqual({ queued: true });
      await work(side());
      expect(await entryOf(side(), id)).toMatchObject({ state: 'done', error_code: null });
      const figures = (await platformApi().usage_now(it1.ws.tenantId))
        .filter(({ metric }) => metric === STUCK_METRIC)
        .map(({ latest }) => latest);
      expect(figures).toEqual([0]);
    },
    30_000,
  );

  it('a hundred doubtful ones in a day are one notice, one more the next day another', async () => {
    const { admin } = it1.people;
    for (let i = 0; i < 100; i += 1) await send(side(), { suspect: true });
    await work(side());
    const first = (await notices()).map(({ kind, user, key }) => ({ kind, user, key }));
    expect(first).toEqual([{ kind: WAITING, user: admin.userId, key: `${WAITING}:${today()}` }]);
    await tell();
    expect(await notices()).toHaveLength(1);
    await send(side(), { suspect: true });
    await tell(later(DAY));
    const all = await notices();
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({
      key: `${WAITING}:${today(later(DAY))}`,
      subject: { count: 101, suspect: 101, unbound: 0, refused: 0 },
      typeId: null,
      recordId: null,
    });
  }, 90_000);

  it('counts what waits with any code, the search that did not finish too, and nothing else', async () => {
    const ids = await plant(side(), [
      { suspect: true },
      {},
      {},
      {},
      {},
      { state: 'held', kind: 'booking' },
      { state: 'failed' },
      { state: 'done' },
    ]);
    for (const [i, code] of [
      [1, 'no_binding'],
      [2, 'lead_refused'],
      [3, 'lead_search'],
    ] as const) {
      await alter(side(), ids[i] as string, { code });
    }
    await tell();
    expect((await notices(WAITING))[0]?.subject).toEqual({
      count: 4,
      suspect: 1,
      unbound: 1,
      refused: 1,
    });
    const figures = async () =>
      Object.fromEntries(
        (await platformApi().usage_now(it1.ws.tenantId))
          .filter(({ metric }) => metric.startsWith('site_entries'))
          .map(({ metric, latest }) => [metric, latest]),
      );
    expect(await figures()).toEqual({ [WAITING_METRIC]: 4, [STUCK_METRIC]: 3 });
    // Decided, they are gone from the figures too: with a zero, which ends the alarm of staff.
    for (const id of ids.slice(0, 4)) {
      await as(it1.people.admin, 'sites.entries.discard', { entryId: id });
    }
    await work(side());
    expect(await figures()).toEqual({ [WAITING_METRIC]: 0, [STUCK_METRIC]: 0 });
  });

  it('a workspace where nothing waits gets no notice and no figure', async () => {
    await tell();
    await tell(later(DAY));
    expect(await notices()).toEqual([]);
    const metrics = (await platformApi().usage_now(it1.ws.tenantId)).map(({ metric }) => metric);
    expect(metrics.filter((metric) => metric.startsWith('site_entries'))).toEqual([]);
  });

  it('the day over its limit is told once, beside the notice of the morning', async () => {
    await send(side(), { suspect: true });
    await work(side());
    await send(side());
    await work(side());
    await tell(undefined, { over: today() });
    await tell(undefined, { over: today() });
    expect(await notices(OVER)).toMatchObject([
      { user: it1.people.admin.userId, subject: { count: 2 }, key: `${OVER}:${today()}` },
    ]);
    for (const over of ['2026-02-30', 'today', '']) await tell(undefined, { over });
    expect(await notices(OVER)).toHaveLength(1);
  });
});

describe('the words of a stranger', () => {
  const MARK = 'ZQX';
  const word = (n: string) => `${MARK}${n}`;
  const marked = () => ({
    person: {
      name: word('name'),
      email: `${word('mail').toLowerCase()}@customer.example.test`,
      phone: '+46702999001',
    },
    answers: [
      { label: 'Message', kind: 'message' as const, value: word('message') },
      { label: 'Where', kind: 'text' as const, value: word('text') },
    ],
    visitorId: null,
    landingUrl: `https://www.example.test/${word('landing')}`,
  });
  const has = (text: string) => /zqx|46702999001/i.test(text);
  const files = (dir: string) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'));
  interface Item {
    kind: string;
    title: string;
    body: string | null;
  }
  const open = async (member = it1.people.admin): Promise<Item[]> =>
    (await given(as<{ items: Item[] }>(member, 'notifications.list', {}))).items;
  const waitingBody = async (member = it1.people.admin) =>
    (await open(member)).find(({ kind }) => kind === WAITING)?.body ?? '';

  it('leave by no mail, digest or push and stand in no row; the open page has them', async () => {
    const { admin } = it1.people;
    await given(
      as(admin, 'push.subscribe', {
        endpoint: `https://fcm.googleapis.com/fcm/send/entries-${newId()}`,
        userAgent: 'test',
      }),
    );
    const now = new Date();
    const zone = ['UTC', 'Asia/Tokyo', 'America/New_York'].find((timeZone) => {
      const { hour } = localTime(now, timeZone);
      return hour >= 1 && hour <= 21;
    }) as string;
    const kinds = [NEW, WAITING, OVER].map((key) => ({
      key,
      push: true,
      ...(key === WAITING ? {} : { email: 'instant' }),
    }));
    await given(
      as(admin, 'notifications.prefsSet', {
        kinds,
        digestHour: localTime(now, zone).hour,
        timeZone: zone,
      }),
    );
    await send(side(), marked());
    await send(side(), { ...marked(), suspect: true });
    await work(side());
    await tell(undefined, { over: today() });
    await inChange(side().t, (tx) => enqueueJob(tx, NOTIFICATIONS_DIGEST_JOB, {}));
    await work(side());

    const rows = await rowsOf<{ row: unknown; email: string; push: string; kind: string }>(
      side().t,
      `select to_jsonb(n) as row, n.kind, n.email_state as email, n.push_state as push
         from tenant.notifications n where tenant_id = $1::uuid`,
      [it1.ws.tenantId],
    );
    expect(rows.map(({ kind }) => kind).sort()).toEqual([OVER, WAITING, NEW].sort());
    expect(rows.map(({ email, push }) => [email, push])).toEqual(rows.map(() => ['sent', 'sent']));
    const mails = files(MAILS).filter((mail) => /enquir|Your notifications/i.test(mail));
    const mine = mails.filter((mail) => mail.includes(admin.email));
    expect(mine).toHaveLength(3);
    expect(files(PUSHES).length).toBeGreaterThanOrEqual(3);
    for (const text of [JSON.stringify(rows), ...mails, ...files(PUSHES)]) {
      expect(has(text)).toBe(false);
    }
    const body = await waitingBody();
    for (const part of [
      word('name'),
      word('mail').toLowerCase(),
      word('message'),
      '+46702999001',
    ]) {
      expect(body).toContain(part);
    }
    expect(body).toContain('sites.entries.accept');
    // Only the message is quoted of the answers, and never where the visitor came from.
    expect(body).not.toContain(word('text'));
    expect(body).not.toContain(word('landing'));
  }, 60_000);

  it('are for who may decide now: not without the grant, not after it was taken, not without the feature', async () => {
    const { admin } = it1.people;
    await send(side(), { ...marked(), suspect: true });
    await work(side());
    expect(has(await waitingBody())).toBe(true);
    await setFeatures(it1.ws.tenantId, { 'sites.forms': false });
    app = freshApp();
    expect(has(await waitingBody())).toBe(false);
    await setFeatures(it1.ws.tenantId, { 'sites.forms': true });
    await setUserRoles(it1.ws.db, actor, admin.userId, [ROLE_IDS.viewer]);
    app = freshApp();
    const body = await waitingBody();
    expect(body).not.toBe('');
    expect(has(body)).toBe(false);
  });

  it('follow the rights of the reader: no hidden e-mail, nothing where no lead may be read', async () => {
    const { hider, blind } = it1.people;
    await send(side(), { ...marked(), suspect: true });
    for (const member of [hider, blind]) {
      await inChange(side().t, (tx) =>
        notify(tx, { kind: WAITING, userIds: [member.userId], subject: { count: 1 } }),
      );
    }
    const seen = await waitingBody(hider);
    expect(seen).toContain(word('name'));
    expect(seen).not.toContain('@customer.example.test');
    const none = await waitingBody(blind);
    expect(none).not.toBe('');
    expect(has(none)).toBe(false);
  });

  it('are gone with the entry: after a discard and after an erasure', async () => {
    const one = await send(side(), { ...marked(), suspect: true });
    await work(side());
    await given(as(it1.people.admin, 'sites.entries.discard', { entryId: one }));
    expect(has(await waitingBody())).toBe(false);
    const given2 = marked();
    await send(side(), { ...given2, suspect: true });
    expect(has(await waitingBody())).toBe(true);
    const lead = await (await leadStore(side())).create(LEAD, {
      id: newId(),
      values: { [LEAD_FIELDS.name]: 'Bea', [LEAD_FIELDS.email]: given2.person.email },
    });
    await erase(side(), lead.id);
    expect(has(await waitingBody())).toBe(false);
  });

  it('stand there cut and as text, whatever they are', async () => {
    const nasty = '<img src=x onerror=alert(1)>\r\n\u2028second\u0000\u202E line\u200B{count}';
    const say = (value: string) => [{ label: 'Message', kind: 'message' as const, value }];
    await send(side(), { suspect: true, answers: say('old '.repeat(100)) });
    await send(side(), { suspect: true, answers: say('x'.repeat(10_000)) });
    const id = await send(side(), { suspect: true, answers: say('plain') });
    // Past the checks of the form: a row may come from anywhere.
    const entry = await entryOf(side(), id);
    await alter(side(), id, {
      answers: {
        ...(entry.answers as object),
        items: say(nasty.replaceAll('\u0000', '')),
      } as never,
    });
    await send(side(), { suspect: true, answers: say('the newest') });
    await work(side());
    const body = await waitingBody();
    expect(body).toContain('<img src=x onerror=alert(1)> second line{count}');
    expect(body).not.toMatch(/[\u202A-\u202E\u2066-\u2069\u200B\u2028\r]/);
    expect(body).toContain(`${'x'.repeat(299)}…`);
    expect(body).not.toContain('x'.repeat(300));
    expect(body).not.toContain('old old');
    expect(body).toContain('and 1 more');
    expect(body.length).toBeLessThan(2_500);
  });

  it('are asked for once a page, and the assistant takes the page as outside text', async () => {
    await send(side(), { ...marked(), suspect: true });
    await work(side());
    await tell(later(DAY));
    const items = (await open()).filter(({ kind }) => kind === WAITING);
    expect(items).toHaveLength(2);
    expect(items[0]?.body?.length).toBe(items[1]?.body?.length);
    const t = await contextOf(it1.people.admin.session, it1.ws.host);
    const read = await runAction(t, 'notifications.list', {}, 'none');
    expect(read).toMatchObject({ ok: true, grounds: 'overflow' });
  });
});

describe('another workspace', () => {
  it('hears nothing and has no figure', async () => {
    const other = await entriesWorkspace();
    made.push(other.ws.tenantId);
    await send(side(), { suspect: true });
    await work(side());
    await tell(undefined, { over: today() });
    const theirs = await rowsOf(
      other.side.t,
      `select 1 from tenant.notifications where tenant_id = $1::uuid and kind like 'sites.%'`,
      [other.ws.tenantId],
    );
    expect(theirs).toEqual([]);
    const figures = await platformSql(
      `select 1 from platform.usage_daily
        where tenant_id = $1::uuid and metric like 'site_entries%'`,
      [other.ws.tenantId],
    );
    expect(figures).toEqual([]);
  }, 60_000);
});
