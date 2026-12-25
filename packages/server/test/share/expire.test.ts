// The daily job `screens.share.expire` (step TAS5S08r) at a given `now`: shares past their end go
// with their openings, addresses and notes go 30 days after sending, a share whose sending never
// ended is closed; beside a send job that works at the same moment, in slices, for a tenant whose
// feature is off, and with counts only in what it writes down.
import type { Json } from '@erp/db';
import { AUDIT_LOG_SOURCE, commitChange, getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName, jobEvent, registeredSchedules } from '@erp/jobs';
import { resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  registerScreensShareExpireJob,
  SCREENS_SHARE_EXPIRE_JOB,
  sharesExpireRun,
} from '../../src/jobs/screens-share-expire.ts';
import { shareSendRun } from '../../src/share/send.ts';
import {
  createShare,
  type NewShare,
  noteOpen,
  openableShare,
  publicState,
  readShare,
  SHARES_CLOSE_SLICE,
  SHARES_EXPIRE_SLICE,
  type ShareRecipient,
  shareMailKey,
} from '../../src/share/store.ts';
import { grantFeatures, inTenant, type PrintWorkspace } from '../print/support.ts';
import { reportEnv } from '../reports/support.ts';
import {
  closeSend,
  mailEnv,
  outsider,
  Provider,
  rowOf,
  runContext,
  sendWorkspace,
  shareLink,
  statesOf,
  type Told,
  toldOf,
  wholeScreen,
} from './send-support.ts';
import { newCopy, newShare, opensOf, personActor, shareTenant } from './support.ts';

/** Seam: runs once before the send job takes the recipient with this number. */
const seam = vi.hoisted(() => ({ before: null as null | { n: number; run: () => Promise<void> } }));
vi.mock('../../src/share/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/share/store.ts')>();
  return {
    ...real,
    takeRecipient: async (...args: Parameters<typeof real.takeRecipient>) => {
      const { before } = seam;
      if (before && before.n === args[2].n) {
        seam.before = null;
        await before.run();
      }
      return real.takeRecipient(...args);
    },
  };
});

const SECOND = 1000;
const HOUR = 3600 * SECOND;
const DAY = 24 * HOUR;
/** The moment of the runs, but for those beside a send job, whose clock is the real one. */
const NOW = new Date('2031-05-20T10:00:00.000Z');
const back = (ms: number, from = NOW) => new Date(from.getTime() - ms);
const AGAIN = { again: { afterSeconds: 1 } };

type Tenant = Awaited<ReturnType<typeof shareTenant>>;
const actor = { userId: null, staffId: null, requestId: 'share-expire-test' };

/** The context of one scheduled run: it has no event. */
function expireContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: SCREENS_SHARE_EXPIRE_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor,
    idempotencyKey: `${SCREENS_SHARE_EXPIRE_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}
const expire = (t: { tenantId: string }, now = NOW) =>
  sharesExpireRun(expireContext(t.tenantId), { now });

/** A share of the tenant's first member, made `ms` before `NOW`. */
const made = async (t: Tenant, ms: number, over: Partial<NewShare> = {}, kind = newShare) =>
  (await createShare(t.db, personActor(t.members[0]), kind(over), { now: back(ms) })).id;
const set = (t: { tenantId: string }, id: string, columns: string, params: unknown[] = []) =>
  inTenant(
    t.tenantId,
    `update tenant.shared_screens set ${columns} where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, id, ...params],
  );
const setRecipients = (t: { tenantId: string }, id: string, recipients: ShareRecipient[]) =>
  set(t, id, 'recipients = $3::jsonb', [JSON.stringify(recipients)]);
/** The share as its send job left it, `ms` before `NOW`. */
const sentAt = (t: Tenant, id: string, ms: number) =>
  set(t, id, `state = 'done', sent_at = $3::timestamptz`, [back(ms).toISOString()]);
const shareOf = async (t: Tenant, id: string) => {
  const share = await readShare(t.db, id);
  if (!share) throw new Error('no share');
  return share;
};
const gone = async (t: Tenant, id: string) => (await readShare(t.db, id)) === null;

/** What the job's own runs wrote down: the audit rows and the events, oldest first. */
async function written(t: { tenantId: string }) {
  const audit = await inTenant<{ object_id: string; actor: string | null; detail: Json }>(
    t.tenantId,
    `select object_id, actor_user_id::text as actor, detail from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and action = 'screen.share_expired' order by at, id`,
    [t.tenantId],
  );
  const events = await inTenant<{ payload: Json }>(
    t.tenantId,
    `select payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and topic = 'screen.share_expired' order by id`,
    [t.tenantId],
  );
  return { audit, events: events.map((e) => e.payload) };
}
const countsOf = async (t: { tenantId: string }) => (await written(t)).audit.map((a) => a.detail);
const told = (t: { tenantId: string }) =>
  inTenant<Told>(
    t.tenantId,
    `select kind, user_id::text as user_id, subject from tenant.notifications
      where tenant_id = $1::uuid order by created_at`,
    [t.tenantId],
  );
const mayShare = (t: { tenantId: string }) =>
  grantFeatures(t.tenantId, ['assistant.share', 'assistant.screens', 'notifications.inbox']);

/**
 * Holds a transaction of `tenantId` open while `work` runs; `blocked` resolves once a session waits
 * for it, `behind` once one waits for a session that does.
 */
async function holding(
  tenantId: string,
  hold: { sql: string; params: unknown[]; end: 'commit' | 'rollback' },
  work: (o: { blocked: () => Promise<void>; behind: () => Promise<void> }) => Promise<void>,
): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    const until = async (sql: string) => {
      for (let i = 0; i < 400; i += 1) {
        if ((await c.query(sql)).length > 0) return;
        await new Promise((done) => setTimeout(done, 25));
      }
      throw new Error('nobody waits');
    };
    const waiting = `select pid from pg_locks
      where not granted and pg_backend_pid() = any(pg_blocking_pids(pid))`;
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await c.query(hold.sql, hold.params);
      await work({
        blocked: () => until(waiting),
        behind: () =>
          until(`select 1 from pg_locks l where not l.granted
                    and pg_blocking_pids(l.pid) && array(${waiting})`),
      });
    } finally {
      await c.query(hold.end);
    }
  });
}

const stubEnv = reportEnv();
beforeEach(() => {
  stubEnv();
  mailEnv();
  seam.before = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('screens.share.expire', () => {
  it('removes a share a second past its end with its openings, and leaves one that ends now', async () => {
    const t = await shareTenant(2);
    const viewer = t.members[1] as string;
    const link = await made(t, 90 * DAY + SECOND);
    const copy = await made(t, 30 * DAY + SECOND, {}, newCopy);
    const takenBack = await made(t, 90 * DAY + SECOND);
    await set(t, takenBack, 'revoked_at = created_at');
    const lastLink = await made(t, 90 * DAY);
    const lastCopy = await made(t, 30 * DAY, {}, newCopy);
    await sentAt(t, lastCopy, 30 * DAY);
    for (const id of [link, lastLink]) {
      expect(await noteOpen(t.db, actor, id, viewer, { now: back(DAY) })).toBe(true);
    }

    expect(await expire(t)).toBeUndefined();
    for (const id of [link, copy, takenBack]) expect(await gone(t, id)).toBe(true);
    expect(await opensOf(t.tenantId, link)).toEqual([]);
    for (const id of [lastLink, lastCopy]) expect(await gone(t, id)).toBe(false);
    expect(await opensOf(t.tenantId, lastLink)).toHaveLength(1);
    expect((await shareOf(t, lastCopy)).recipients).toHaveLength(1);
    expect(await countsOf(t)).toEqual([{ removed: 3, emptied: 0, closed: 0 }]);
  });

  it('empties addresses and note a second after 30 days from sending, not from creating', async () => {
    const t = await shareTenant();
    const mailed = { note: 'For you', addresses: ['one@mail.test'] };
    const old = await made(t, 31 * DAY, mailed);
    await sentAt(t, old, 30 * DAY + SECOND);
    const young = await made(t, 31 * DAY, mailed);
    await sentAt(t, young, 30 * DAY);
    // Without a time of sending the time of creating counts.
    const unsent = await made(t, 30 * DAY + SECOND, mailed);
    await set(t, unsent, `state = 'done'`);
    const unsentYoung = await made(t, 30 * DAY, mailed);
    await set(t, unsentYoung, `state = 'done'`);

    expect(await expire(t)).toBeUndefined();
    for (const id of [old, unsent]) {
      expect(await shareOf(t, id)).toMatchObject({ recipients: [], note: null, state: 'done' });
    }
    for (const id of [young, unsentYoung]) {
      const share = await shareOf(t, id);
      expect(share.note).toBe('For you');
      expect(share.recipients.map((r) => r.address)).toEqual(['one@mail.test']);
    }
    expect(await countsOf(t)).toEqual([{ removed: 0, emptied: 2, closed: 0 }]);
  });

  it('leaves a link of 31 days that opens as before and lists no address', async () => {
    const t = await shareTenant();
    const id = await made(t, 31 * DAY, { addresses: ['one@mail.test', 'two@mail.test'] });
    await sentAt(t, id, 31 * DAY);
    const before = await openableShare(t.db, id, { now: NOW });
    expect(before?.recipients).toHaveLength(2);
    await expire(t);
    const after = await openableShare(t.db, id, { now: NOW });
    expect(after).toEqual({ ...before, recipients: [], note: null });
    expect(after && publicState(after, { now: NOW })).toEqual({ state: 'open', recipients: [] });
  });

  it('closes a share queued for a second more than a day, tells the sender, and leaves a younger one', async () => {
    const t = await shareTenant();
    await mayShare(t);
    const over = { note: 'For you', addresses: ['one@mail.test', 'two@mail.test'] };
    const stuck = await made(t, DAY + SECOND, over);
    const young = await made(t, DAY, over);
    expect(await expire(t)).toBeUndefined();

    const at = NOW.toISOString();
    const share = await shareOf(t, stuck);
    expect(share).toMatchObject({ state: 'failed', code: 'timeout', note: null, sentAt: at });
    expect(share.recipients).toEqual([
      { n: 1, address: 'one@mail.test', state: 'cancelled', at },
      { n: 2, address: 'two@mail.test', state: 'cancelled', at },
    ]);
    expect(publicState(share, { now: NOW }).state).toBe('not_sent');
    expect(await shareOf(t, young)).toMatchObject({ state: 'queued', note: 'For you' });
    expect(await told(t)).toEqual([
      {
        kind: 'screens.share.not_sent',
        user_id: t.members[0],
        subject: { shareId: stuck, sent: 0, notSent: 2 },
      },
    ]);
    expect(await countsOf(t)).toEqual([{ removed: 0, emptied: 0, closed: 1 }]);
  });

  it('settles a recipient whose run died as the message log knows its mail', async () => {
    const t = await shareTenant();
    await mayShare(t);
    const addresses = [1, 2, 3, 4].map((n) => `guest${n}@mail.test`);
    const id = await made(t, 2 * DAY, { addresses });
    await setRecipients(
      t,
      id,
      addresses.map((address, i) => ({
        n: i + 1,
        address,
        state: 'sending',
        audience: 'external',
        claimedAt: back(2 * DAY).toISOString(),
        leaseId: newId(),
        leaseUntil: back(2 * DAY - 60 * SECOND).toISOString(),
        tries: 1,
      })),
    );
    // 1 was delivered, 2 bounced later, 3 never left, 4 has no row.
    for (const [i, status] of ['delivered', 'bounced', 'suppressed'].entries()) {
      await inTenant(
        t.tenantId,
        `insert into tenant.email_messages
           (tenant_id, id, kind, audience, recipient, recipient_hash, status, idempotency_key)
         values ($1::uuid, $2::uuid, 'screen_share', 'external', $3, $4, $5, $6)`,
        [t.tenantId, newId(), addresses[i], String(i).repeat(64), status, shareMailKey(id, i + 1)],
      );
    }
    await expire(t);
    const share = await shareOf(t, id);
    expect(share.recipients.map((r) => r.state)).toEqual([
      'sent',
      'sent',
      'suppressed',
      'unconfirmed',
    ]);
    for (const r of share.recipients) expect(r).not.toHaveProperty('leaseUntil');
    expect((await told(t)).map((n) => n.subject)).toEqual([{ shareId: id, sent: 2, notSent: 2 }]);
  });

  it('leaves a share while a lease ended less than an hour ago', async () => {
    const t = await shareTenant();
    const claimed = async (leaseEnd: Date) => {
      const id = await made(t, 2 * DAY, { addresses: ['one@mail.test', 'two@mail.test'] });
      const [first, second] = (await shareOf(t, id)).recipients as [ShareRecipient, ShareRecipient];
      const leaseUntil = leaseEnd.toISOString();
      const lease = { state: 'sending' as const, leaseId: newId(), leaseUntil };
      await setRecipients(t, id, [{ ...first, ...lease }, second]);
      return id;
    };
    const running = await claimed(back(-60 * SECOND));
    const resting = await claimed(back(HOUR - SECOND));
    const dead = await claimed(back(HOUR));
    const before = [await shareOf(t, running), await shareOf(t, resting)];
    await expire(t);
    expect([await shareOf(t, running), await shareOf(t, resting)]).toEqual(before);
    const closed = await shareOf(t, dead);
    expect(closed.state).toBe('failed');
    expect(closed.recipients.map((r) => r.state)).toEqual(['unconfirmed', 'cancelled']);
  });

  it('sees a claim that was made while it waited for the row', async () => {
    const t = await shareTenant();
    const id = await made(t, 2 * DAY, { addresses: ['one@mail.test'] });
    const [first] = (await shareOf(t, id)).recipients as [ShareRecipient];
    const leaseUntil = back(-60 * SECOND).toISOString();
    const claim = [{ ...first, state: 'sending', leaseId: newId(), leaseUntil }];
    let run: Promise<unknown> = Promise.resolve();
    await holding(
      t.tenantId,
      {
        sql: `update tenant.shared_screens set recipients = $3::jsonb
               where tenant_id = $1::uuid and id = $2::uuid`,
        params: [t.tenantId, id, JSON.stringify(claim)],
        end: 'commit',
      },
      async ({ blocked }) => {
        run = expire(t);
        await blocked();
      },
    );
    expect(await run).toBeUndefined();
    expect(await shareOf(t, id)).toMatchObject({ state: 'queued', recipients: claim });
    // Nothing was changed, so nothing is written down.
    expect(await written(t)).toEqual({ audit: [], events: [] });
  });

  it('closes a share queued for more than 30 days without its addresses', async () => {
    const t = await shareTenant();
    await mayShare(t);
    const id = await made(t, 30 * DAY + SECOND, { note: 'For you', addresses: ['one@mail.test'] });
    await expire(t);
    expect(await shareOf(t, id)).toMatchObject({
      state: 'failed',
      code: 'timeout',
      note: null,
      recipients: [],
    });
    expect((await told(t)).map((n) => n.subject)).toEqual([{ shareId: id, sent: 0, notSent: 1 }]);
    expect(await countsOf(t)).toEqual([{ removed: 0, emptied: 1, closed: 1 }]);
  });

  it('takes an opening with the share that was being written while the share went', async () => {
    const t = await shareTenant(2);
    const viewer = t.members[1] as string;
    const id = await made(t, 90 * DAY + SECOND);
    const opened = back(2 * SECOND);
    let opening: Promise<boolean> = Promise.resolve(false);
    let run: Promise<unknown> = Promise.resolve();
    // The same opening, not committed: `noteOpen` waits for it with the share in its hands.
    await holding(
      t.tenantId,
      {
        sql: `insert into tenant.shared_screen_opens (tenant_id, share_id, user_id, opened_on)
              values ($1::uuid, $2::uuid, $3::uuid, $4::date)`,
        params: [t.tenantId, id, viewer, opened.toISOString().slice(0, 10)],
        end: 'rollback',
      },
      async ({ blocked, behind }) => {
        opening = noteOpen(t.db, actor, id, viewer, { now: opened });
        await blocked();
        run = expire(t);
        await Promise.race([run, behind()]);
      },
    );
    expect(await opening).toBe(true);
    await run;
    expect(await gone(t, id)).toBe(true);
    expect(await opensOf(t.tenantId, id)).toEqual([]);
  });

  it('changes at most 1,000 shares a run: 1,001 take two', async () => {
    const t = await shareTenant();
    await inTenant(
      t.tenantId,
      `insert into tenant.shared_screens
         (tenant_id, id, owner_id, kind, screen, lang, state, command_id, created_at, expires_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'link', '{}'::jsonb, 'en', 'ready',
              gen_random_uuid(), $3::timestamptz - interval '91 days',
              $3::timestamptz - interval '1 day'
         from generate_series(1, $4::int)`,
      [t.tenantId, t.members[0], NOW.toISOString(), SHARES_EXPIRE_SLICE - 1],
    );
    // The last two of the slice's order are of another rule.
    const mailed = { addresses: ['one@mail.test'] };
    for (let i = 0; i < 2; i += 1) await sentAt(t, await made(t, 40 * DAY, mailed), 35 * DAY);
    expect(await expire(t)).toEqual(AGAIN);
    expect(await expire(t)).toBeUndefined();
    expect(await countsOf(t)).toEqual([
      { removed: 999, emptied: 1, closed: 0 },
      { removed: 0, emptied: 1, closed: 0 },
    ]);
  }, 60_000);

  it('closes at most 100 shares a run and comes back for the rest', async () => {
    const t = await shareTenant();
    await mayShare(t);
    await inTenant(
      t.tenantId,
      `insert into tenant.shared_screens
         (tenant_id, id, owner_id, kind, screen, lang, state, recipients, command_id, created_at,
          expires_at)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'link', '{}'::jsonb, 'en', 'queued',
              '[{"n": 1, "address": "one@mail.test", "state": "queued"}]'::jsonb,
              gen_random_uuid(), $3::timestamptz - interval '2 days',
              $3::timestamptz + interval '88 days'
         from generate_series(1, $4::int)`,
      [t.tenantId, t.members[0], NOW.toISOString(), SHARES_CLOSE_SLICE + 1],
    );
    expect(await expire(t)).toEqual(AGAIN);
    expect(await expire(t)).toBeUndefined();
    expect(await countsOf(t)).toEqual([
      { removed: 0, emptied: 0, closed: 100 },
      { removed: 0, emptied: 0, closed: 1 },
    ]);
    expect(await told(t)).toHaveLength(101);
  }, 60_000);

  it("leaves another tenant's shares, writes counts only, and changes nothing the second time", async () => {
    const t = await shareTenant();
    const other = await shareTenant();
    const secret = {
      title: 'SecretTitle',
      note: 'SecretNote',
      addresses: ['secret.person@mail.test'],
    };
    const dueIn = async (tenant: Tenant) => {
      const ended = await made(tenant, 91 * DAY, secret);
      const old = await made(tenant, 40 * DAY, secret);
      await sentAt(tenant, old, 40 * DAY);
      return [ended, old, await made(tenant, 2 * DAY, secret)];
    };
    const mine = await dueIn(t);
    const theirs = await dueIn(other);
    const before = await Promise.all(theirs.map((id) => shareOf(other, id)));

    expect(await expire(t)).toBeUndefined();
    expect(await Promise.all(theirs.map((id) => shareOf(other, id)))).toEqual(before);
    const counts = { removed: 1, emptied: 1, closed: 1 };
    const once = {
      audit: [{ object_id: t.tenantId, actor: null, detail: counts }],
      events: [counts],
    };
    expect(await written(t)).toEqual(once);
    expect(await written(other)).toEqual({ audit: [], events: [] });
    const everything = await inTenant<{ row: string }>(
      t.tenantId,
      `select to_jsonb(a)::text as row from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid
       union all
       select to_jsonb(o)::text from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    expect(everything.length).toBeGreaterThan(3);
    expect(everything.map((r) => r.row).join('\n')).not.toMatch(/secret/i);

    const left = await Promise.all(mine.slice(1).map((id) => shareOf(t, id)));
    expect(await expire(t)).toBeUndefined();
    expect(await Promise.all(mine.slice(1).map((id) => shareOf(t, id)))).toEqual(left);
    expect(await written(t)).toEqual(once);
  });

  it('is a daily job of `core`: it runs for a tenant without `assistant.share` and tells nobody', async () => {
    resetJobs();
    registerScreensShareExpireJob();
    expect(jobByName(SCREENS_SHARE_EXPIRE_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(registeredSchedules()).toMatchObject([
      { name: SCREENS_SHARE_EXPIRE_JOB, everySeconds: 86400 },
    ]);
    const t = await shareTenant();
    await grantFeatures(t.tenantId, ['notifications.inbox']);
    // The queue's run has the real clock.
    const today = (ms: number) => NOW.getTime() - Date.now() + ms;
    const ended = await made(t, today(91 * DAY));
    const stuck = await made(t, today(2 * DAY), { addresses: ['one@mail.test'] });
    await commitChange(t.db, {
      actor,
      action: 'share.expire_test',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [jobEvent(SCREENS_SHARE_EXPIRE_JOB, {})],
    });
    const runs = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(runs.filter((r) => r.job === SCREENS_SHARE_EXPIRE_JOB)).toMatchObject([
      { outcome: 'done' },
    ]);
    expect(await gone(t, ended)).toBe(true);
    expect(await shareOf(t, stuck)).toMatchObject({ state: 'failed', code: 'timeout' });
    expect(await told(t)).toEqual([]);
  });
});

describe('screens.share.expire beside the send job', () => {
  const provider = new Provider();
  let ws: PrintWorkspace;
  beforeAll(async () => {
    stubEnv();
    mailEnv();
    await provider.open();
    ws = await sendWorkspace();
  }, 240_000);
  beforeEach(() => provider.use());
  afterAll(async () => {
    await provider.close();
    await closeSend(ws);
  }, 60_000);

  /** A share of two addresses that has waited for two days: due to be closed. */
  async function waiting() {
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    await set(ws, id, 'created_at = $3::timestamptz', [back(2 * DAY, new Date()).toISOString()]);
    return { id, guests };
  }
  const send = (id: string) => shareSendRun(runContext(ws, id), { cut: wholeScreen });
  const expireNow = async () => {
    await expire(ws, new Date());
  };

  it.each([
    { n: 1, states: ['cancelled', 'cancelled'], sent: 0 },
    { n: 2, states: ['sent', 'cancelled'], sent: 1 },
  ])(
    'takes recipient $n away before its claim: nothing goes to it',
    async ({ n, states, sent }) => {
      const { id, guests } = await waiting();
      seam.before = { n, run: expireNow };
      expect(await send(id)).toBeUndefined();
      expect(provider.addresses()).toEqual(guests.slice(0, sent));
      expect(await rowOf(ws, id)).toMatchObject({ state: 'failed', code: 'timeout' });
      expect(await statesOf(ws, id)).toEqual(states);
      expect((await toldOf(ws, id)).map((t) => t.subject)).toEqual([
        { shareId: id, sent, notSent: 2 - sent },
      ]);
    },
  );

  it('leaves a share whose mail is on its way; the send job ends it', async () => {
    const { id, guests } = await waiting();
    let during: string | undefined;
    provider.override = (res, request) => {
      provider.override = null;
      void expireNow().then(async () => {
        during = (await rowOf(ws, id)).state;
        provider.keeping(res, request);
      });
    };
    expect(await send(id)).toBeUndefined();
    expect(during).toBe('queued');
    expect(provider.addresses()).toEqual([...guests].sort());
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
    expect(await statesOf(ws, id)).toEqual(['sent', 'sent']);
    expect(await toldOf(ws, id)).toEqual([]);
  });

  it('started at the same moment, sends nothing twice and leaves no recipient waiting', async () => {
    for (let round = 0; round < 8; round += 1) {
      const { id, guests } = await waiting();
      const wait = new Promise((done) => setTimeout(done, round * 15));
      await Promise.all([send(id), wait.then(expireNow)]);
      const share = await rowOf(ws, id);
      expect(['done', 'failed']).toContain(share.state);
      for (const [i, r] of share.recipients.entries()) {
        const mails = provider.arrived.filter((a) => a.to === guests[i]).length;
        expect(mails, `round ${round}, address ${i + 1}`).toBe(r.state === 'sent' ? 1 : 0);
        expect(['sent', 'cancelled']).toContain(r.state);
      }
    }
  }, 60_000);
});
