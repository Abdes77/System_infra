// T07AS08: the daily summary, `notifications.digest` (docs/design/part-07.md 2.11, 4.1), run
// through `digestRun` with its clock `now`. A user is due once their local hour, in their own
// time zone, reaches their digest hour, and once per local date: across the date line too, after
// two runs one after the other and two runs at once. A summary lists the 50 newest items in the
// recipient's language and counts the rest as "and n more"; someone no longer a member gets no
// mail and their rows end `skipped`. One run takes at most 50 due users and asks for `again` only
// when more are due. The mail counts as the tenant's `emails_sent`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { addressHash } from '../../src/email/hash.ts';
import { digestRun, NOTIFICATIONS_DIGEST_JOB } from '../../src/jobs/notifications-digest.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import { commitNotify } from '../../src/notifications/notify.ts';
import { seedTenant } from '../../src/testing.ts';
import { setHosting } from '../hosting/support.ts';
import { ALL_FEATURES, inChange, rowsOf } from './support.ts';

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

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-digest-'));
delete process.env.RESEND_API_KEY;

/** A kind summarized once a day, with author text. */
const DAILY = defineNotificationKind({
  key: 'digesttest.daily',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'digest', push: false },
  titleKey: 'system.test.title',
  authorText: true,
});

const seedActor = { userId: null, staffId: null, requestId: 'digest-test' };

interface Tenant {
  tenantId: string;
  host: string;
  owner: { userId: string; email: string };
  other: { userId: string; email: string };
}
let t: Tenant;

/** A tenant with an owner and a second member, every notification feature on. */
async function digestTenant(): Promise<Tenant> {
  const name = `dgt${newId().replaceAll('-', '').slice(-10)}`;
  const ownerEmail = `owner.${name}@example.test`;
  const otherEmail = `other.${name}@example.test`;
  const seeded = await seedTenant({
    subdomain: name,
    plan: 'standard',
    users: [ownerEmail, otherEmail],
  });
  await withConn('migrator', 'platform', async (c) => {
    for (const key of ALL_FEATURES) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update set features = excluded.features`,
      [seeded.tenantId, JSON.stringify(Object.fromEntries(ALL_FEATURES.map((k) => [k, true])))],
    );
  });
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    owner: { userId: seeded.users[ownerEmail] as string, email: ownerEmail },
    other: { userId: seeded.users[otherEmail] as string, email: otherEmail },
  };
}

/** The context of one run of the job, as the runner gives it; its commits through commitChange. */
function runContext(): JobContext {
  const db = getTenantDb(t.tenantId);
  return {
    job: NOTIFICATIONS_DIGEST_JOB,
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${NOTIFICATIONS_DIGEST_JOB}:${t.tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

const run = (now: string) => digestRun(runContext(), { now: new Date(now) });

/** One `DAILY` notification for each of `userIds`, with the author title `title`. */
async function daily(userIds: string[], title: Record<string, string>): Promise<string[]> {
  const made = await commitNotify(getTenantDb(t.tenantId), seedActor, {
    kind: DAILY.key,
    userIds,
    actorUserId: null,
    text: { title },
  });
  expect(made.created).toBe(userIds.length);
  return made.ids;
}

/** Sets the digest settings of `userIds` (the columns left out take their defaults). */
async function settings(
  userIds: string[],
  s: { hour?: number; zone?: string; locale?: string; lastOn?: string },
): Promise<void> {
  await inChange(t.tenantId, (tx) =>
    tx.query(
      `insert into tenant.notification_users
         (tenant_id, user_id, digest_hour, time_zone, locale, last_digest_on)
       select $1::uuid, u, $3, $4, $5, $6::date from unnest($2::uuid[]) as u
       on conflict (tenant_id, user_id) do update
         set digest_hour = excluded.digest_hour, time_zone = excluded.time_zone,
             locale = excluded.locale, last_digest_on = excluded.last_digest_on`,
      [tx.tenantId, userIds, s.hour ?? 7, s.zone ?? 'UTC', s.locale ?? null, s.lastOn ?? null],
    ),
  );
}

/** The summaries `email` received that list notification `id`. */
const mailOf = async (email: string, id: string) =>
  (await readFakeInbox(email)).filter((m) => m.text.includes(`/inbox?n=${id}`));

const statesOf = async (ids: string[]): Promise<string[]> =>
  (
    await rowsOf<{ email_state: string }>(
      t.tenantId,
      'select email_state from tenant.notifications where id = any($1::uuid[]) order by id',
      [ids],
    )
  ).map((r) => r.email_state);

const lastDigestOn = async (userId: string): Promise<string | null> =>
  (
    await rowsOf<{ d: string | null }>(
      t.tenantId,
      `select to_char(last_digest_on, 'YYYY-MM-DD') as d from tenant.notification_users
        where user_id = $1::uuid`,
      [userId],
    )
  )[0]?.d ?? null;

const auditCount = async (action: string, userId: string): Promise<number> =>
  (
    await rowsOf(
      t.tenantId,
      'select 1 from tenant.audit_log where action = $1 and object_id = $2',
      [action, userId],
    )
  ).length;

const sentToday = async (): Promise<number> => {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select value from platform.usage_daily
        where tenant_id = $1 and metric = 'emails_sent' and day = $2`,
      [t.tenantId, day],
    ),
  );
  return Number(rows[0]?.value ?? 0);
};

beforeAll(async () => {
  t = await digestTenant();
}, 120_000);

// Every case starts with no notification and no settings row, so only its own users are due.
beforeEach(async () => {
  await withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query('delete from tenant.notifications where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('delete from tenant.notification_users where tenant_id = $1::uuid', [t.tenantId]);
    await c.query('commit');
  });
});

describe('notifications.digest: when a user is due', () => {
  it('Europe/Paris with hour 9 (winter, UTC+1): not due at 07:59 UTC, due at 08:00 UTC; the rows end sent', async () => {
    await settings([t.owner.userId], { hour: 9, zone: 'Europe/Paris' });
    const [id] = (await daily([t.owner.userId], { en: 'Paris item' })) as [string];
    expect(await run('2026-01-15T07:59:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, id)).toEqual([]);
    expect(await statesOf([id])).toEqual(['digest']);
    expect(await lastDigestOn(t.owner.userId)).toBeNull();

    expect(await run('2026-01-15T08:00:00Z')).toBeUndefined();
    const mail = await mailOf(t.owner.email, id);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.text).toContain('Paris item');
    expect(mail[0]?.text).toContain(`https://${t.host}/inbox?n=${id}`);
    expect(mail[0]?.html).toContain(`https://${t.host}/settings/notifications`);
    expect(await statesOf([id])).toEqual(['sent']);
    expect(await lastDigestOn(t.owner.userId)).toBe('2026-01-15');
    // The audit rows hold counts only.
    const audit = await rowsOf<{ action: string; detail: unknown; object_kind: string }>(
      t.tenantId,
      `select action, detail, object_kind from tenant.audit_log
        where action like 'notification.digest_%' and object_id = $1 order by at, action`,
      [t.owner.userId],
    );
    expect(audit).toEqual([
      {
        action: 'notification.digest_claimed',
        detail: { claimed: 1 },
        object_kind: 'notification',
      },
      {
        action: 'notification.digest_sent',
        detail: { sent: 1, listed: 1 },
        object_kind: 'notification',
      },
    ]);
  }, 60_000);

  it('Pacific/Auckland across the date line: due on its own local date while UTC is still the day before, once per local date', async () => {
    await settings([t.owner.userId], { hour: 7, zone: 'Pacific/Auckland', lastOn: '2026-02-01' });
    const [first] = (await daily([t.owner.userId], { en: 'Auckland one' })) as [string];
    // 19:00 UTC on 1 February is 08:00 on 2 February in Auckland (NZDT, UTC+13).
    expect(await run('2026-02-01T19:00:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, first)).toHaveLength(1);
    expect(await lastDigestOn(t.owner.userId)).toBe('2026-02-02');

    const [second] = (await daily([t.owner.userId], { en: 'Auckland two' })) as [string];
    // 10:00 UTC on 2 February is 23:00 the same local date: nothing more.
    expect(await run('2026-02-02T10:00:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, second)).toEqual([]);
    expect(await statesOf([second])).toEqual(['digest']);
    // 18:00 UTC on 2 February is 07:00 on 3 February: the next summary.
    expect(await run('2026-02-02T18:00:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, second)).toHaveLength(1);
    expect(await lastDigestOn(t.owner.userId)).toBe('2026-02-03');
  }, 60_000);

  it('a run missed at the hour is caught up later the same local day', async () => {
    await settings([t.owner.userId], { hour: 7 });
    const [id] = (await daily([t.owner.userId], { en: 'Caught up' })) as [string];
    expect(await run('2026-02-20T15:30:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, id)).toHaveLength(1);
  }, 60_000);
});

describe('notifications.digest: never two summaries for one user and local date', () => {
  it('two runs one after the other send once; an item that arrives between them waits for the next day', async () => {
    const [id] = (await daily([t.owner.userId], { en: 'Twice one' })) as [string];
    expect(await run('2026-03-10T12:00:00Z')).toBeUndefined();
    const [later] = (await daily([t.owner.userId], { en: 'Twice two' })) as [string];
    expect(await run('2026-03-10T13:00:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, id)).toHaveLength(1);
    expect(await mailOf(t.owner.email, later)).toEqual([]);
    expect(await statesOf([later])).toEqual(['digest']);
    expect(await run('2026-03-11T12:00:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, later)).toHaveLength(1);
    expect(await mailOf(t.owner.email, id)).toHaveLength(1);
  }, 60_000);

  it('two runs at once send once, and one claim is recorded', async () => {
    const [id] = (await daily([t.owner.userId], { en: 'At once' })) as [string];
    const claimedBefore = await auditCount('notification.digest_claimed', t.owner.userId);
    const results = await Promise.all([
      run('2026-03-20T12:00:00Z'),
      run('2026-03-20T12:00:00Z'),
      run('2026-03-20T12:00:01Z'),
    ]);
    expect(results).toEqual([undefined, undefined, undefined]);
    expect(await mailOf(t.owner.email, id)).toHaveLength(1);
    expect(await auditCount('notification.digest_claimed', t.owner.userId)).toBe(claimedBefore + 1);
    expect(await statesOf([id])).toEqual(['sent']);
  }, 60_000);
});

describe('notifications.digest: what a summary holds', () => {
  it('55 items list the 50 newest and "and 5 more"; every row of the summary ends sent', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 55; i++) {
      ids.push(...(await daily([t.owner.userId], { en: `Numbered item #${i}#` })));
    }
    expect(await run('2026-04-02T12:00:00Z')).toBeUndefined();
    const [mail, ...others] = await mailOf(t.owner.email, ids[54] as string);
    expect(others).toEqual([]);
    const text = mail?.text ?? '';
    for (let i = 0; i < 55; i++) {
      const listed = text.includes(`/inbox?n=${ids[i]}`);
      expect(listed, `item ${i}`).toBe(i >= 5);
      expect(text.includes(`Numbered item #${i}#`), `title ${i}`).toBe(i >= 5);
    }
    expect(text).toContain('and 5 more');
    // Newest first.
    expect(text.indexOf('Numbered item #54#')).toBeLessThan(text.indexOf('Numbered item #5#'));
    expect(mail?.subject).toBe('Your notifications: 55 new');
    expect(new Set(await statesOf(ids))).toEqual(new Set(['sent']));
  }, 120_000);

  it("the recipient's language: the item titles of their locale, the page in their language", async () => {
    await settings([t.owner.userId], { locale: 'fr' });
    const [id] = (await daily([t.owner.userId], { en: 'Hello there', fr: 'Bonjour à vous' })) as [
      string,
    ];
    expect(await run('2026-04-05T12:00:00Z')).toBeUndefined();
    const [mail] = await mailOf(t.owner.email, id);
    expect(mail?.text).toContain('Bonjour à vous');
    expect(mail?.text).not.toContain('Hello there');
    expect(mail?.html).toContain('lang="fr"');
    // The fixed texts come from the email catalog (English when the language has none).
    expect(mail?.text).toContain('New since your last summary: 1.');
  }, 60_000);

  it('a removed member gets no mail; their rows end skipped and the date is claimed', async () => {
    const [id] = (await daily([t.other.userId], { en: 'For a former member' })) as [string];
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        t.tenantId,
        t.other.userId,
      ]),
    );
    expect(await run('2026-04-08T12:00:00Z')).toBeUndefined();
    expect(await mailOf(t.other.email, id)).toEqual([]);
    expect(await statesOf([id])).toEqual(['skipped']);
    expect(await lastDigestOn(t.other.userId)).toBe('2026-04-08');
  }, 60_000);

  it("the usage row counts the mail as the tenant's emails_sent", async () => {
    const before = await sentToday();
    const [id] = (await daily([t.owner.userId], { en: 'Counted' })) as [string];
    expect(await run('2026-04-11T12:00:00Z')).toBeUndefined();
    expect(await mailOf(t.owner.email, id)).toHaveLength(1);
    expect(await sentToday()).toBe(before + 1);
  }, 60_000);

  it("goes as the tenant's mail; a suppressed recipient gets no mail, is not counted and their rows end skipped", async () => {
    // T07A merge review: the summary is tenant mail (design part 9, 2.23), with its log row,
    // the tenant tag and the tenant's suppression list.
    const [id] = (await daily([t.owner.userId], { en: 'Tenant mail' })) as [string];
    expect(await run('2026-04-12T12:00:00Z')).toBeUndefined();
    const [message] = await mailOf(t.owner.email, id);
    expect(message?.tenantId).toBe(t.tenantId);
    const logged = await rowsOf<Record<string, unknown>>(
      t.tenantId,
      `select kind, audience, recipient, status from tenant.email_messages
        where tenant_id = $1::uuid and idempotency_key = $2`,
      [t.tenantId, `${NOTIFICATIONS_DIGEST_JOB}:${t.owner.userId}:2026-04-12`],
    );
    expect(logged).toEqual([
      { kind: 'notification.digest', audience: 'member', recipient: t.owner.email, status: 'sent' },
    ]);

    const hash = addressHash(t.tenantId, t.owner.email);
    await inChange(t.tenantId, (tx) =>
      tx.query(
        `insert into tenant.email_suppressions (tenant_id, address_hash, reason)
         values ($1::uuid, $2, 'manual')`,
        [tx.tenantId, hash],
      ),
    );
    try {
      const before = await sentToday();
      const [refused] = (await daily([t.owner.userId], { en: 'Suppressed' })) as [string];
      expect(await run('2026-04-13T12:00:00Z')).toBeUndefined();
      expect(await mailOf(t.owner.email, refused)).toEqual([]);
      expect(await statesOf([refused])).toEqual(['skipped']);
      expect(await sentToday()).toBe(before);
    } finally {
      await inChange(t.tenantId, (tx) =>
        tx.query(
          'delete from tenant.email_suppressions where tenant_id = $1::uuid and address_hash = $2',
          [tx.tenantId, hash],
        ),
      );
    }
  }, 60_000);
});

describe('notifications.digest: how many users a run takes', () => {
  it('60 users not due and 1 due: one mail, and the run ends without again', async () => {
    const notDue = Array.from({ length: 60 }, () => newId());
    await settings(notDue, { hour: 23 });
    await settings([t.owner.userId], { hour: 0 });
    const ids = await daily([...notDue, t.owner.userId], { en: 'One of many' });
    expect(await run('2026-05-01T12:00:00Z')).toBeUndefined();
    const ownId = (
      await rowsOf<{ id: string }>(
        t.tenantId,
        'select id::text as id from tenant.notifications where user_id = $1::uuid',
        [t.owner.userId],
      )
    )[0]?.id as string;
    expect(await mailOf(t.owner.email, ownId)).toHaveLength(1);
    const states = await statesOf(ids);
    expect(states.filter((s) => s === 'sent')).toHaveLength(1);
    expect(states.filter((s) => s === 'digest')).toHaveLength(60);
  }, 120_000);

  it('60 due users take two runs: 50 in the first, which asks for again, and 10 in the second', async () => {
    const users = Array.from({ length: 60 }, () => newId());
    await daily(users, { en: 'Many users' });
    const claimed = async () =>
      (
        await rowsOf(
          t.tenantId,
          `select 1 from tenant.notification_users where last_digest_on = '2026-05-04'::date`,
        )
      ).length;
    expect(await run('2026-05-04T12:00:00Z')).toEqual({ again: { afterSeconds: 1 } });
    expect(await claimed()).toBe(50);
    expect(await run('2026-05-04T12:00:02Z')).toBeUndefined();
    expect(await claimed()).toBe(60);
    // None of them is a member: every row ends skipped.
    const states = await rowsOf<{ email_state: string }>(
      t.tenantId,
      'select email_state from tenant.notifications where user_id = any($1::uuid[])',
      [users],
    );
    expect(states.map((s) => s.email_state)).toEqual(Array(60).fill('skipped'));
  }, 120_000);
});

describe('notifications.digest: beside a move of the workspace', () => {
  it('a workspace that moves while the summary is sent: nothing is given up, and the next one lists it', async () => {
    await settings([t.owner.userId], { hour: 9 });
    const [id] = (await daily([t.owner.userId], { en: 'Moving item' })) as [string];
    const db = getTenantDb(t.tenantId);
    let commits = 0;
    const ctx: JobContext = {
      ...runContext(),
      commit: async (change) => {
        commits += 1;
        // The window opens after the claim, and ends right before the result would be stored.
        if (commits > 1) await setHosting(t.tenantId, null);
        const done = await commitChange(db, change);
        if (commits === 1) await setHosting(t.tenantId, 'read_only');
        return done;
      },
    };
    try {
      const error = await digestRun(ctx, { now: new Date('2026-06-15T10:00:00Z') }).then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(hostingRefusal(error)).not.toBeNull();
    } finally {
      await setHosting(t.tenantId, null);
    }
    expect(await statesOf([id])).toEqual(['digest']);
    // The day is claimed: no second summary of it.
    const sent = (await mailOf(t.owner.email, id)).length;
    await run('2026-06-15T11:00:00Z');
    expect(await mailOf(t.owner.email, id)).toHaveLength(sent);
    await run('2026-06-16T10:00:00Z');
    expect(await mailOf(t.owner.email, id)).toHaveLength(sent + 1);
    expect(await statesOf([id])).toEqual(['sent']);
  });
});
