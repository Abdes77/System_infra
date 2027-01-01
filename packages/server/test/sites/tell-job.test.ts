// The job `sites.tell` (TWS12S02, packages/server/src/sites/tell-job.ts; autobuild/SPEC.md Q45.1202):
// each admin of the company gets one mail and one notice when staff stop a website and one of each when
// the stop ends, with the reason in words, however often the job runs, whichever send fails and in
// every stage of the bill; nobody else does. The stop is made through the store and the job is run by
// the real dispatcher and runner; the runs that come again and those that fail are called with the
// stored event.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTenantDb, type Json, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  restoreProcessEnv,
  type TestTenant,
} from '@erp/db/testing';
import { accountOf, type JobContext, jobByName, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { renderMany } from '../../src/notifications/render.ts';
import { changeSite, readSite, renameSite, stopSite } from '../../src/sites/index.ts';
import { SITE_TELL_JOB, tellOfSite } from '../../src/sites/tell-job.ts';
import { adminTenant, type BillingTenant } from '../billing/advance-support.ts';
import { grantFeatures } from '../inbox/support.ts';
import { emptySite, rowsOf, staff } from './store-support.ts';
import { platformSql, setOverdue, setTenantStatus } from './support.ts';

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

type Tenant = BillingTenant & Pick<TestTenant, 'target'>;
const made: string[] = [];
/** A company with two admins and a member who is none. */
async function company(prefix: string, centre = true): Promise<Tenant> {
  const t = await adminTenant(prefix, 2);
  made.push(t.tenantId);
  if (centre) {
    await grantFeatures(t.tenantId, [
      ...['notifications.inbox', 'notifications.email', 'notifications.push'],
    ]);
  }
  return { ...t, target: 'tenant' };
}

/** With the notification centre, and without it, which is how a company is made. */
let t: Tenant;
let plain: Tenant;
let other: Tenant;
let inbox: string;
const logged: string[] = [];

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  [t, plain, other] = await Promise.all([company('stl'), company('stp', false), company('sto')]);
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await platformSql('delete from platform.site_states where tenant_id = any($1::uuid[])', [made]);
}, 60_000);
beforeEach(async () => {
  inbox = await mkdtemp(join(tmpdir(), 'inbox-sites-tell-'));
  logged.length = 0;
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FAKE_INBOX_DIR', inbox);
  for (const name of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(
        args.map((arg) => (typeof arg === 'string' ? arg : JSON.stringify(arg))).join(' '),
      );
    });
  }
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(inbox, { recursive: true, force: true });
  // No log line holds an address or the company's own name of its site.
  expect(logged.join('\n')).not.toMatch(/@example\.test|Example Plumbing/);
});

const adminDb = (one: Tenant) => getTenantDb(one.tenantId, 'admin');
const stop = (one: Tenant, siteId: string, code = 'fraud') =>
  stopSite(adminDb(one), staff(), { siteId, code });
/** The end of a stop, as `staff.sites.endStop` writes it (packages/server-admin/src/sites/stop.ts). */
const endStop = (one: Tenant, siteId: string) =>
  changeSite(adminDb(one), staff(), siteId, {
    action: 'site.stop_end',
    apply: async (tx) => {
      await tx.query(
        `update tenant.sites set status = 'new', stopped_code = null, rev = rev + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, siteId],
      );
    },
    events: () => [
      { topic: 'site.state.changed', payload: { siteId } },
      { topic: 'site.stop_ended', payload: { siteId } },
    ],
  });

/** Runs what the events of the company started; how `sites.tell` ended. */
const settle = async (one: Tenant): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [one.tenantId] }))
    .filter((run) => run.job === SITE_TELL_JOB)
    .map((run) => run.outcome);

type Event = { id: string; topic: string; payload: Json; createdAt: Date };
/** The events about the site that admins are told of, oldest first. */
const eventsOf = (one: Tenant, siteId: string) =>
  rowsOf<Event>(
    one,
    `select o.id::text as id, o.topic, o.payload, o.created_at as "createdAt" from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.payload->>'siteId' = $2
        and o.topic in ('site.stopped', 'site.stop_ended') order by o.id`,
    [one.tenantId, siteId],
  );
/** One more run of the job for the event, as a worker that was killed after the last one makes it. */
const again = (one: Tenant, event: Event) =>
  tellOfSite({
    job: SITE_TELL_JOB,
    tenantId: one.tenantId,
    attempt: 2,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: getTenantDb(one.tenantId),
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    event,
    idempotencyKey: `${SITE_TELL_JOB}:${event.id}`,
    commit: async () => {
      throw new Error('sites.tell does not use the commit of the runner');
    },
  } satisfies JobContext);

interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}
const mails = async (): Promise<Mail[]> => {
  const names = (await readdir(inbox)).filter((name) => name.endsWith('.json')).sort();
  const read = await Promise.all(names.map((name) => readFile(join(inbox, name), 'utf8')));
  return read.map((text) => JSON.parse(text) as Mail);
};
const flat = (mail: Mail | undefined): string => (mail?.text ?? '').replace(/\s+/g, ' ');
const adminsOf = (one: Tenant) => one.emails.slice(0, 2).sort();
const noticesOf = (one: Tenant, siteId: string) =>
  rowsOf<{
    id: string;
    user_id: string;
    kind: string;
    subject: unknown;
    email_state: string;
    push_state: string;
  }>(
    one,
    `select id::text as id, user_id::text as user_id, kind, subject, email_state, push_state
       from tenant.notifications
      where tenant_id = $1::uuid and subject->>'siteId' = $2 order by kind, user_id`,
    [one.tenantId, siteId],
  );
/** One notice for each admin, silent, with nothing but ids and the code. */
const expected = (one: Tenant, kind: string, subject: object) =>
  one.userIds
    .slice(0, 2)
    .sort()
    .map((user_id) => ({
      ...{ id: expect.any(String), user_id, kind, subject },
      ...{ email_state: 'none', push_state: 'none' },
    }));

it('is one job on all three events, for every company in every stage of the bill', () => {
  const job = jobByName(SITE_TELL_JOB);
  expect(job).toMatchObject({ queue: 'interactive', feature: 'core' });
  expect(job && accountOf(job)).toBe('records');
  for (const topic of ['site.stopped', 'site.stop_ended', 'site.version.cleared']) {
    expect(
      subscribersOf(topic).map((one) => one.name),
      topic,
    ).toEqual([SITE_TELL_JOB]);
  }
});

describe('a version that staff cleared', () => {
  /** The clearing, as `staff.sites.clear` writes its events (packages/server-admin/src/sites/clear.ts). */
  const clear = (one: Tenant, siteId: string, versionId: string) =>
    changeSite(adminDb(one), staff(), siteId, {
      action: 'site.version.clear',
      apply: async () => {},
      events: () => [{ topic: 'site.version.cleared', payload: { siteId, versionId } }],
    });

  it.each([null, 15])(
    'each admin gets one mail and one notice, which name no finding (%s days overdue)',
    async (days) => {
      const one = days === null ? t : other;
      if (days !== null) await setOverdue(one.tenantId, days);
      const siteId = await emptySite(one);
      await clear(one, siteId, newId());
      expect(await settle(one)).toEqual(['done']);
      const sent = await mails();
      expect(sent.map((m) => m.to).sort()).toEqual(adminsOf(one));
      for (const mail of sent) {
        expect(mail.subject).toBe('A version of one of your websites may go on');
        expect(flat(mail)).toMatch(/Nothing has gone online by this/);
        expect(flat(mail)).toContain('Website: Example Plumbing.');
        expect(flat(mail)).not.toMatch(/The reason|suspicious|brand|link_|\{[a-z]+\}/);
      }
      expect(await noticesOf(one, siteId)).toEqual(expected(one, 'site.cleared', { siteId }));
      // Once more, as after a kill: nobody is told twice.
      const [event] = await rowsOf<Event>(
        one,
        `select o.id::text as id, o.topic, o.payload, o.created_at as "createdAt"
           from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = 'site.version.cleared'
            and o.payload->>'siteId' = $2`,
        [one.tenantId, siteId],
      );
      await again(one, event as Event);
      expect(await noticesOf(one, siteId)).toHaveLength(2);
      if (days !== null) await setOverdue(one.tenantId, null);
    },
  );
});

describe('a stop and its end', () => {
  it('each admin gets one mail and one notice for each, with the reason in words', async () => {
    const siteId = await emptySite(t);
    await stop(t, siteId);
    expect(await settle(t)).toEqual(['done']);
    const first = await mails();
    expect(first.map((m) => m.to).sort()).toEqual(adminsOf(t));
    const origin = `//${t.host}`;
    for (const mail of first) {
      expect(mail.subject).toBe('One of your websites was taken off the web');
      expect(flat(mail)).toMatch(/nobody in your workspace can put it online/);
      expect(flat(mail)).toMatch(/The reason: the website appears to deceive visitors/);
      expect(flat(mail)).toContain('Website: Example Plumbing.');
      // The platform's own name of the workspace, which `seedTenant` makes of its subdomain.
      expect(flat(mail)).toContain(`Workspace: Test ${t.host.split('.')[0]}.`);
      expect(flat(mail)).toContain(origin);
      expect(`${mail.subject}${mail.html}`).not.toMatch(/\{[a-z]+\}|site\.(stop|mail)|undefined/);
    }
    expect(await noticesOf(t, siteId)).toEqual(
      expected(t, 'site.stopped', { siteId, code: 'fraud' }),
    );

    await endStop(t, siteId);
    expect(await settle(t)).toEqual(['done']);
    const both = await mails();
    expect(both).toHaveLength(4);
    const second = both.filter((m) => m.subject === 'The stop of one of your websites has ended');
    expect(second.map((m) => m.to).sort()).toEqual(adminsOf(t));
    for (const mail of second) {
      expect(flat(mail)).toMatch(/still not online/);
      expect(flat(mail)).not.toMatch(/The reason/);
    }
    expect(await noticesOf(t, siteId)).toEqual([
      ...expected(t, 'site.stop_ended', { siteId }),
      ...expected(t, 'site.stopped', { siteId, code: 'fraud' }),
    ]);

    // Nothing else follows from a notice: no second mail and no push.
    expect(await settle(t)).toEqual([]);
    expect(await mails()).toHaveLength(4);
  });

  it('the notice tells the reason too, when it is read', async () => {
    const siteId = await emptySite(t);
    await stop(t, siteId, 'complaint');
    await settle(t);
    const notices = await noticesOf(t, siteId);
    const rows = notices.map(({ id, kind, subject }) => ({
      ...{ id, kind, subject, actorUserId: null, typeId: null, recordId: null, text: null },
    }));
    const read = await renderMany(rows, {} as never, 'en', t.tenantId);
    expect(read.map((r) => r.body)).toEqual(
      Array(2).fill(
        expect.stringMatching(
          /end the stop\. The reason: we received a complaint about the website/,
        ),
      ),
    );
  });

  it('a code without words of its own is told as another reason', async () => {
    const siteId = await emptySite(t);
    await stop(t, siteId, 'fake_bank');
    expect(await settle(t)).toEqual(['done']);
    for (const mail of await mails()) {
      expect(flat(mail)).toMatch(/none of the usual ones/);
      expect(flat(mail)).not.toContain('fake_bank');
    }
  });

  it('the stop was ended before the job came: both are told, each once', async () => {
    const siteId = await emptySite(t);
    await stop(t, siteId);
    await endStop(t, siteId);
    expect((await readSite(adminDb(t), siteId)).status).toBe('new');
    expect(await settle(t)).toEqual(['done', 'done']);
    const subjects = (await mails()).map((m) => `${m.to} ${m.subject}`);
    expect(new Set(subjects).size).toBe(4);
    expect(subjects).toHaveLength(4);
    expect(await noticesOf(t, siteId)).toHaveLength(4);
  });
});

describe('a run that comes again', () => {
  it('tells nobody twice and writes nothing', async () => {
    const siteId = await emptySite(t);
    await stop(t, siteId);
    await settle(t);
    await endStop(t, siteId);
    await settle(t);
    const notices = await noticesOf(t, siteId);
    const audit = () =>
      rowsOf<{ n: number }>(
        t,
        `select count(*)::int as n from tenant.audit_log_v2
          where tenant_id = $1::uuid and action = 'sites.tell'`,
        [t.tenantId],
      );
    const before = await audit();
    const events = await eventsOf(t, siteId);
    expect(events.map((e) => e.topic)).toEqual(['site.stopped', 'site.stop_ended']);
    for (const event of [...events, ...events]) await again(t, event);
    expect(await mails()).toHaveLength(4);
    expect(await noticesOf(t, siteId)).toEqual(notices);
    expect(await audit()).toEqual(before);
  });

  it('one send fails: the other admin has the mail, all have the notice, and the next run sends the rest', async () => {
    const siteId = await emptySite(t);
    const [bad, good] = adminsOf(t) as [string, string];
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    let fails = 1;
    const asked: { to: string; key: string | null; ok: boolean }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const to = String((JSON.parse(String(init.body)) as { to: string | string[] }).to);
        const ok = to !== bad || fails === 0;
        if (!ok) fails -= 1;
        asked.push({ to, key: new Headers(init.headers).get('idempotency-key'), ok });
        return new Response(JSON.stringify(ok ? { id: newId() } : { message: 'no' }), {
          status: ok ? 200 : 503,
        });
      }),
    );
    await stop(t, siteId);
    const [event] = (await eventsOf(t, siteId)) as [Event];
    await expect(again(t, event)).rejects.toThrow('sites.tell: 1 of 2 emails failed');
    expect(asked.map((a) => a.to).sort()).toEqual([bad, good]);
    expect(await noticesOf(t, siteId)).toHaveLength(2);
    // The runner comes to it now.
    expect(await settle(t)).toEqual(['done']);
    // The provider sends one mail for each key: one a person, whatever was asked twice.
    const keys = new Map(asked.filter((a) => a.ok).map((a) => [a.key, a.to]));
    expect([...keys.values()].sort()).toEqual([bad, good]);
    for (const [key, to] of keys) {
      expect(key).toBe(`site-notice:${event.id}:${t.userIds[t.emails.indexOf(to)]}`);
    }
    expect(await noticesOf(t, siteId)).toHaveLength(2);
  });

  it('the website got another name between two runs: who has the mail is done, the other one gets it', async () => {
    const siteId = await emptySite(t);
    const [bad, good] = adminsOf(t) as [string, string];
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    // As the provider: one mail for each key, and 409 for the key with another content.
    const sent = new Map<string, { to: string; body: string }>();
    const conflicts: string[] = [];
    let down = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = String(init.body);
        const to = String((JSON.parse(body) as { to: string | string[] }).to);
        const key = String(new Headers(init.headers).get('idempotency-key'));
        const had = sent.get(key);
        const say = (status: number, json: object) =>
          new Response(JSON.stringify(json), { status });
        if (had && had.body !== body) {
          conflicts.push(to);
          return say(409, { name: 'invalid_idempotent_request' });
        }
        if (to === bad && down) return say(503, { message: 'no' });
        sent.set(key, { to, body });
        return say(200, { id: newId() });
      }),
    );
    await stop(t, siteId);
    const [event] = (await eventsOf(t, siteId)) as [Event];
    await expect(again(t, event)).rejects.toThrow('sites.tell: 1 of 2 emails failed');
    await renameSite(adminDb(t), staff(), { siteId, name: 'Another Name' });
    down = false;
    expect(await settle(t)).toEqual(['done']);
    expect(conflicts).toEqual([good]);
    expect([...sent.values()].map((mail) => mail.to).sort()).toEqual([bad, good]);
  });
});

describe('every company, and nobody else', () => {
  it.each([
    ['restricted', 15],
    ['shut', 40],
  ] as const)('one that is %s is told as any other', async (_stage, days) => {
    const siteId = await emptySite(t);
    await setOverdue(t.tenantId, days);
    try {
      await stop(t, siteId);
      await endStop(t, siteId);
      expect(await settle(t)).toEqual(['done', 'done']);
      const sent = (await mails()).map((m) => m.to).sort();
      expect(sent).toEqual([...adminsOf(t), ...adminsOf(t)].sort());
      expect(await noticesOf(t, siteId)).toHaveLength(4);
    } finally {
      await setOverdue(t.tenantId, null);
    }
  });

  it('one without the notification centre gets the mail alone', async () => {
    const siteId = await emptySite(plain);
    await stop(plain, siteId);
    expect(await settle(plain)).toEqual(['done']);
    expect((await mails()).map((m) => m.to).sort()).toEqual(adminsOf(plain));
    expect(await noticesOf(plain, siteId)).toEqual([]);
  });

  it('no member who is no admin and no other company is told, also by an event about a site that is not its own', async () => {
    const theirs = await emptySite(other);
    const event = (payload: Json): Event => ({
      ...{ id: newId(), topic: 'site.stopped', payload, createdAt: new Date() },
    });
    for (const payload of [
      { siteId: theirs, code: 'fraud' },
      { siteId: theirs, code: 'fraud', tenantId: other.tenantId },
      { siteId: 'x', code: 'fraud' },
      { siteId: theirs },
      { siteId: theirs, code: 'It looks like a bank' },
      {},
      null,
    ]) {
      await again(t, event(payload));
    }
    expect(await mails()).toEqual([]);
    expect(await noticesOf(t, theirs)).toEqual([]);
    expect(await noticesOf(other, theirs)).toEqual([]);

    const siteId = await emptySite(t);
    await stop(t, siteId);
    await settle(t);
    const sent = (await mails()).map((m) => m.to);
    for (const email of [t.emails[2], ...other.emails]) expect(sent).not.toContain(email);
  });

  it('a company without an admin: a line that says so, with ids alone', async () => {
    const nobody = await createTestTenant();
    try {
      const siteId = await emptySite(nobody);
      await again(
        { ...nobody, emails: [], userIds: [], host: '', name: '' },
        {
          ...{ id: newId(), topic: 'site.stopped', payload: { siteId, code: 'fraud' } },
          createdAt: new Date(),
        },
      );
      const lines = logged.filter((line) => line.startsWith('sites.tell: nobody to tell'));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain(siteId);
    } finally {
      await purgeTenant(nobody.tenantId);
    }
  });

  it('one whose address in the app leads nowhere is told all the same', async () => {
    const closed = await company('stc', false);
    const siteId = await emptySite(closed);
    await stop(closed, siteId);
    const [event] = (await eventsOf(closed, siteId)) as [Event];
    await setTenantStatus(closed.tenantId, 'closed');
    // The runner passes a closed company by; this is the run that began before it closed.
    await again(closed, event);
    expect((await mails()).map((m) => m.to).sort()).toEqual(adminsOf(closed));
  });
});
