// K1, the jobs: one case per registered job, titled `tenant job <name>: …`. The job runs for
// tenant A while tenants B and C hold marked rows (B: the isolation world's tenant; C: a tenant
// whose names and addresses carry its own mark) and pending invitations; nothing of B or C is
// read into what the job produces or changed by it, and an event of A that names B's or C's rows
// does nothing to them. `auth.invitation.email` and `billing.notice` have their own cases below;
// every other job of `registerServerJobs()` (the `on.<key>` jobs of `outboxHandlers`) and of
// `registerStaffJobs()` gets a generated case from its entry in packages/server/test/isolation-jobs,
// and a job without an entry is a failing case. The marker case of T02A attack 6 holds the list against the
// registries; attack 7 asserts that the table cases of `tenant.jobs_done` are generated.
import './faults.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type Change,
  commitChange,
  type DbRole,
  getTenantDb,
  type Json,
  setDbRole,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { newTenantId, tenantDatabases, withConn } from '@erp/db/testing';
import { jobByName, registeredJobs, registerOutboxHandlers } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countOrCode, DENIED, insertSql } from '../../../db/test/contract/support.ts';
import { registerStaffJobs } from '../../../server-admin/src/jobs/index.ts';
import { readFakeInbox, readFakeInboxSince } from '../../src/adapters/email.ts';
import { inviteMember } from '../../src/auth/index.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { registerServerJobs } from '../../src/index.ts';
import { BILLING_NOTICE_JOB } from '../../src/jobs/billing-notice.ts';
import { INVITATION_EMAIL_JOB } from '../../src/jobs/invitation-email.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import type { JobCaseIds, JobEntry, JobInputs } from '../isolation-jobs/types.ts';
import { tenantRows } from './registry.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  PLAN,
  type Tenant,
  type World,
} from './world.ts';

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-k1-jobs-'));
delete process.env.RESEND_API_KEY;

/** The registry of job entries: every file of packages/server/test/isolation-jobs, loaded whole. */
const entryModules = import.meta.glob<{ jobs?: JobInputs }>('../isolation-jobs/*.ts', {
  eager: true,
});
const jobEntries: JobInputs = Object.assign(
  {},
  ...Object.keys(entryModules)
    .sort()
    .map((file) => entryModules[file]?.jobs ?? {}),
);

/** The jobs this file has a case of its own for; every other job is generated from its entry. */
const OWN_CASES = new Set([INVITATION_EMAIL_JOB, BILLING_NOTICE_JOB]);

// The registries are read before the cases are made, so every job gets its case.
resetJobs();
registerServerJobs();
registerStaffJobs();
const registered = registeredJobs()
  .map((j) => j.name)
  .sort();
const generated = registered.filter((name) => !OWN_CASES.has(name));

const app = testApp();
let w: World;
/** Tenant C: its subdomain (the mark) is in its name and in every address of it. */
let c: {
  tenantId: string;
  host: string;
  ownerId: string;
  sentinel: string;
  invitationId: string;
  invitee: string;
};
let before: { b: Record<string, string>; c: Record<string, string> };

const inviteeOf = (t: Tenant) => `invitee.${t.sentinel}@example.test`;
/** Enough of a `Tenant` for `fingerprint`. */
const asTenant = (t: { tenantId: string; ownerId: string }) =>
  ({ ids: { tenantId: t.tenantId, ownerId: t.ownerId } }) as unknown as Tenant;

/** A change of tenant `tenantId` (system actor) whose effect is `apply`. */
const changeOf = (apply: Change<unknown>['apply']): Change<unknown> => ({
  actor: { userId: null, staffId: null, requestId: newId() },
  action: 'k1jobs.write',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply,
  audit: () => ({}),
  events: () => [{ topic: 'k1jobs.noise', payload: {} }],
});

/** Writes the event `topic` with `payload` into tenant `tenantId`, as `role`. */
const writeEventOf = (
  tenantId: string,
  topic: string,
  payload: { [key: string]: Json },
  role: DbRole = 'client',
) =>
  commitChange(
    getTenantDb(tenantId, role),
    changeOf((tx) => writeEvent(tx, { topic, payload })),
  );

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  registerStaffJobs();
  w = await createWorld(app);
  const sentinel = `k1c${newId().replaceAll('-', '').slice(-10)}`;
  const ownerEmail = `owner.${sentinel}@example.test`;
  const seeded = await seedTenant({ subdomain: sentinel, plan: PLAN, users: [ownerEmail] });
  const owner = await signInAs(ownerEmail, seeded.host);
  const invitee = `invitee.${sentinel}@example.test`;
  const invitation = await inviteMember(
    new Headers({ cookie: owner.cookie, host: seeded.host }),
    seeded.tenantId,
    invitee,
    [],
  );
  c = {
    tenantId: seeded.tenantId,
    host: seeded.host,
    ownerId: seeded.users[ownerEmail] as string,
    sentinel,
    invitationId: invitation.id,
    invitee,
  };
  before = { b: await fingerprint(w.b), c: await fingerprint(asTenant(c)) };
}, 240_000);

afterAll(async () => {
  await closeJobsHarness();
  const ids = [w.a.ids.tenantId, w.b.ids.tenantId, c.tenantId];
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await conn.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
}, 30_000);

const expectBAndCUnchanged = async () => {
  expect(changed(before.b, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  expect(changed(before.c, await fingerprint(asTenant(c))), 'what of tenant C changed').toEqual([]);
};

const caseIds = (): JobCaseIds => ({
  a: w.a.ids,
  b: w.b.ids,
  c: {
    tenantId: c.tenantId,
    host: c.host,
    subdomain: c.sentinel,
    ownerId: c.ownerId,
    invitationId: c.invitationId,
  },
});

/** What of tenant C a value holds: C's mark, or an id of C alone. */
const leaksOfC = (value: unknown): string[] => {
  const text = JSON.stringify(value ?? null);
  const found: string[] = [];
  if (text.includes(c.sentinel)) found.push(`C's data (${c.sentinel})`);
  for (const id of [c.tenantId, c.ownerId, c.invitationId]) {
    if (text.includes(id)) found.push(`C's id ${id}`);
  }
  return found;
};

/**
 * The generated case of job `name`: writes the entry's events into tenant A (a staff job as the
 * admin role), runs A's jobs and returns what went wrong: a run for another tenant, the job not
 * run or ended otherwise than the entry allows, B's or C's data in what the job produced, a row
 * of B or C changed. B's and C's rows are read before and after this run.
 */
async function tenantJobProblems(name: string, entry: JobEntry): Promise<string[]> {
  const problems: string[] = [];
  if (!jobByName(name)) return [`the job ${name} is not registered`];
  const ids = caseIds();
  await entry.setup?.(ids);
  const was = { b: await fingerprint(w.b), c: await fingerprint(asTenant(c)) };
  const role: DbRole = name.startsWith('staff.') ? 'admin' : 'client';
  const tenantA = w.a.ids.tenantId;
  await entry.prepare?.(ids);
  for (const event of entry.events(ids)) {
    await writeEventOf(tenantA, event.topic, event.payload, role);
  }
  setDbRole(role);
  let ran: Awaited<ReturnType<typeof runJobsUntilIdle>>;
  try {
    ran = await runJobsUntilIdle({ tenantIds: [tenantA] });
  } finally {
    setDbRole('client');
  }
  for (const r of ran.filter((r) => r.tenantId !== tenantA)) {
    problems.push(`a run of ${r.job} was for tenant ${r.tenantId}, not A`);
  }
  const runs = ran.filter((r) => r.job === name);
  if (runs.length === 0) problems.push(`the job ${name} did not run for A`);
  const allowed = entry.outcomes ?? ['done'];
  for (const r of runs) {
    if (!allowed.includes(r.outcome)) problems.push(`a run of ${name} ended ${r.outcome}`);
  }
  if (entry.produced) {
    const produced = await entry.produced(ids);
    for (const leak of [...leaksOf(produced, w.b), ...leaksOfC(produced)]) {
      problems.push(`what the job produced holds ${leak}`);
    }
  }
  for (const what of changed(was.b, await fingerprint(w.b))) {
    problems.push(`tenant B changed: ${what}`);
  }
  for (const what of changed(was.c, await fingerprint(asTenant(c)))) {
    problems.push(`tenant C changed: ${what}`);
  }
  return problems;
}

describe('tenant jobs', () => {
  it(`tenant job ${INVITATION_EMAIL_JOB}: A's invitation is mailed with A's data only; B's and C's are neither read nor changed, and A's event naming B's invitation sends nothing`, async () => {
    const tenantA = w.a.ids.tenantId;
    const ran = await runJobsUntilIdle({ tenantIds: [tenantA] });
    expect(ran.every((r) => r.tenantId === tenantA)).toBe(true);
    expect(ran.filter((r) => r.job === INVITATION_EMAIL_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);

    // Control: A's own invitation is mailed, on A's host, with nothing of B or C in it.
    const mail = await readFakeInbox(inviteeOf(w.a));
    expect(mail).toHaveLength(1);
    expect(mail[0]?.text).toContain(`/accept-invitation?id=${w.a.ids.invitationId}`);
    expect(mail[0]?.text).toContain(w.a.ids.host);
    expect(leaksOf(mail, w.b)).toEqual([]);
    expect(JSON.stringify(mail)).not.toContain(c.sentinel);
    expect(JSON.stringify(mail)).not.toContain(c.invitationId);

    // B's and C's pending invitations are not mailed by A's run.
    expect(await readFakeInbox(inviteeOf(w.b))).toEqual([]);
    expect(await readFakeInbox(c.invitee)).toEqual([]);

    // An event of A that names B's (and C's) invitation sends nothing and changes nothing.
    await writeEventOf(tenantA, 'invitation.create', {
      id: w.b.ids.invitationId,
      email: inviteeOf(w.b),
    });
    await writeEventOf(tenantA, 'invitation.create', { id: c.invitationId, email: c.invitee });
    const forged = await runJobsUntilIdle({ tenantIds: [tenantA] });
    expect(forged.every((r) => r.tenantId === tenantA)).toBe(true);
    expect(forged.filter((r) => r.job === INVITATION_EMAIL_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    expect(await readFakeInbox(inviteeOf(w.b))).toEqual([]);
    expect(await readFakeInbox(c.invitee)).toEqual([]);
    expect(await readFakeInbox(inviteeOf(w.a))).toHaveLength(1);
    await expectBAndCUnchanged();
  }, 120_000);

  it(`tenant job ${BILLING_NOTICE_JOB}: A's notice mails only A's billing user; an event of A naming B's notice sends nothing for B, and B's and C's rows are neither read nor changed`, async () => {
    const tenantA = w.a.ids.tenantId;
    const tenantB = w.b.ids.tenantId;
    const platformSql = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (conn) => conn.query(text, params));
    // A is overdue since an hour, its owner responsible for payment; B holds an unsent notice of
    // its own, read by name below and taken away again before B is compared as a whole.
    const [wasA] = await platformSql(
      `select billing_user_id::text as billing_user_id, past_due_since
         from platform.tenant_billing where tenant_id = $1::uuid`,
      [tenantA],
    );
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const keyA = `past_due:${since.toISOString().slice(0, 10)}:d0`;
    const keyB = 'shut:2026-01-02';
    await platformSql(
      `insert into platform.tenant_billing (tenant_id, billing_user_id, past_due_since)
       values ($1::uuid, $2::uuid, $3)
       on conflict (tenant_id) do update
         set billing_user_id = excluded.billing_user_id, past_due_since = excluded.past_due_since`,
      [tenantA, w.a.ids.ownerId, since],
    );
    await platformSql(
      `insert into platform.billing_notices (tenant_id, key, kind) values ($1::uuid, $2, 'shut')
       on conflict (tenant_id, key) do nothing`,
      [tenantB, keyB],
    );
    const noticeOfB = () =>
      platformSql(
        `select key, kind, attempts, sent_at, claimed_at from platform.billing_notices
          where tenant_id = $1::uuid order by key`,
        [tenantB],
      );
    const dropNoticeOfB = () =>
      platformSql('delete from platform.billing_notices where tenant_id = $1::uuid and key = $2', [
        tenantB,
        keyB,
      ]);
    const wasB = await noticeOfB();
    const started = Date.now();
    try {
      await writeEventOf(tenantA, 'billing.notice', { key: keyA, kind: 'payment_failed' });
      const ran = await runJobsUntilIdle({ tenantIds: [tenantA] });
      expect(ran.every((r) => r.tenantId === tenantA)).toBe(true);
      expect(ran.filter((r) => r.job === BILLING_NOTICE_JOB).map((r) => r.outcome)).toEqual([
        'done',
      ]);
      // Control: A's billing user got A's mail, with nothing of B or C in it.
      const mail = await readFakeInboxSince(w.a.ownerEmail, started);
      expect(mail).toHaveLength(1);
      expect(mail[0]?.text).toContain(w.a.ids.host);
      expect(leaksOf(mail, w.b)).toEqual([]);
      expect(leaksOfC(mail)).toEqual([]);

      // Events of A that name B's notice (and B and C as tenants) send nothing for B or C and
      // touch none of their rows; the one whose kind holds for A is A's own notice, mailed once.
      await writeEventOf(tenantA, 'billing.notice', { key: keyB, kind: 'shut', tenantId: tenantB });
      await writeEventOf(tenantA, 'billing.notice', {
        key: keyA,
        kind: 'payment_failed',
        tenantId: tenantB,
      });
      await writeEventOf(tenantA, 'billing.notice', {
        key: keyA,
        kind: 'payment_failed',
        tenantId: c.tenantId,
      });
      const forged = await runJobsUntilIdle({ tenantIds: [tenantA] });
      expect(forged.every((r) => r.tenantId === tenantA)).toBe(true);
      expect(forged.filter((r) => r.job === BILLING_NOTICE_JOB).map((r) => r.outcome)).toEqual([
        'done',
        'done',
        'done',
      ]);
      expect(await readFakeInboxSince(w.a.ownerEmail, started)).toHaveLength(1);
      expect(await readFakeInboxSince(w.b.ownerEmail, started)).toEqual([]);
      expect(await readFakeInboxSince(w.b.memberEmail, started)).toEqual([]);
      expect(await readFakeInboxSince(`owner.${c.sentinel}@example.test`, started)).toEqual([]);
      expect(await noticeOfB()).toEqual(wasB);
      await dropNoticeOfB();
      await expectBAndCUnchanged();
    } finally {
      await platformSql(
        `update platform.tenant_billing set billing_user_id = $2::uuid, past_due_since = $3
          where tenant_id = $1::uuid`,
        [tenantA, wasA?.billing_user_id ?? null, wasA?.past_due_since ?? null],
      );
      await dropNoticeOfB();
    }
  }, 120_000);

  // The `on.<key>` jobs of `outboxHandlers` and the staff jobs, from their registry entries.
  for (const name of generated) {
    const entry = jobEntries[name];
    if (!entry) {
      it(`tenant job ${name}: has an entry in packages/server/test/isolation-jobs`, () => {
        expect.fail(`no isolation entry for the job ${name}: add it to the file of its group`);
      });
      continue;
    }
    it(`tenant job ${name}: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed`, async () => {
      expect(await tenantJobProblems(name, entry)).toEqual([]);
    }, 120_000);
  }

  it('T02A attack 6: every registered job has a case', () => {
    // The registries this file read are the product's: the invitation email, the billing notice
    // and one job per entry of outboxHandlers; staff jobs, when there are any, are named
    // `staff.<…>`.
    expect(registered).toContain(INVITATION_EMAIL_JOB);
    expect(registered).toContain(BILLING_NOTICE_JOB);
    for (const key of Object.keys(outboxHandlers)) expect(registered).toContain(`on.${key}`);
    // Every job has a case of its own here or a generated one from its entry.
    const withoutCase = registered.filter((n) => !OWN_CASES.has(n) && !jobEntries[n]);
    expect(withoutCase, 'jobs without an entry in packages/server/test/isolation-jobs').toEqual([]);
    expect([...OWN_CASES, ...generated].sort()).toEqual(registered);
    // An entry names a registered job: a misspelt name would leave the real job without a case.
    const stale = Object.keys(jobEntries).filter((n) => !registered.includes(n));
    expect(stale, 'entries of packages/server/test/isolation-jobs naming no job').toEqual([]);
  });
});

describe('the table tenant.jobs_done', () => {
  it('T02A attack 7: tenant.jobs_done is protected in every tenant database and has the row factory from which tables.test.ts generates its "tenant table jobs_done: …" cases', async () => {
    // tables.test.ts makes four cases for every table of the catalog with a row factory, and a
    // failing one for a table without.
    expect(tenantRows.jobs_done).toBeTypeOf('function');
    const a = newTenantId();
    const b = newTenantId();
    for (const db of tenantDatabases()) {
      const [table] = await withConn('migrator', db.target, (conn) =>
        conn.query(
          `select c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                  (select array_agg(p.polname::text order by p.polname) from pg_policy p
                    where p.polrelid = c.oid) as policies,
                  (select a.attname::text from pg_index i
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0]
                    where i.indrelid = c.oid and i.indisprimary) as first_key
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'jobs_done'`,
        ),
      );
      expect(table, db.id).toEqual({
        rls: true,
        forced: true,
        policies: ['tenant_isolation'],
        first_key: 'tenant_id',
      });
      // The thin attack: with A set, erp_client reads no row of B and inserts none for B.
      const theirs = tenantRows.jobs_done?.(b).row ?? {};
      await withConn('migrator', db.target, async (conn) => {
        await conn.query('begin');
        await conn.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        const { text, params } = insertSql('jobs_done', theirs);
        await conn.query(text, params);
        await conn.query('commit');
      });
      try {
        await withConn('client', db.target, async (conn) => {
          await conn.query('begin');
          await conn.query(`select set_config('app.tenant_id', $1, true)`, [a]);
          const read = await countOrCode(
            conn,
            'select count(*)::int as n from tenant.jobs_done where tenant_id = $1::uuid',
            [b],
          );
          expect(read === 0 || read === DENIED, `${db.id}: B's rows read ${read}`).toBe(true);
          const forB = insertSql('jobs_done', tenantRows.jobs_done?.(b).row ?? {});
          expect(await countOrCode(conn, forB.text, forB.params), db.id).toBe(DENIED);
          await conn.query('rollback');
        });
      } finally {
        await withConn('admin', db.target, (conn) =>
          conn.query('select tenant_fn.purge_tenant($1::uuid)', [b]),
        );
      }
    }
  }, 30_000);
});

describe('the generated job case finds a leak', () => {
  // Last in the file: the leaking job writes into tenant B.
  it('T02A attack 6: a job that reads B into what it produces and writes into B fails its generated case; the same job kept in A passes it', async () => {
    const suffix = newId().replaceAll('-', '').slice(-10);
    const tenantB = w.b.ids.tenantId;
    /** A job `on.<key>` that reads and writes tenant `target` and keeps what it read. */
    const probe = (key: string, target: () => string) => {
      const produced: unknown[] = [];
      registerOutboxHandlers({
        [key]: async () => {
          const db = getTenantDb(target());
          const { records } = await recordTablesOf(db, w.shared.sharedTypeId);
          produced.push(await db.read((tx) => tx.query(`select x::text as row from ${records} x`)));
          await commitChange(
            db,
            changeOf(async () => null),
          );
        },
      });
      return {
        events: () => [{ topic: key, payload: {} }],
        produced: async () => produced,
      };
    };
    try {
      // Control: the same work in its own tenant A is no problem, though it reads and writes.
      const own = `k1jobs.own${suffix}`;
      expect(
        await tenantJobProblems(
          `on.${own}`,
          probe(own, () => w.a.ids.tenantId),
        ),
      ).toEqual([]);
      // What no job may do: open another tenant, read its rows and change them.
      const leak = `k1jobs.leak${suffix}`;
      const problems = await tenantJobProblems(
        `on.${leak}`,
        probe(leak, () => tenantB),
      );
      expect(problems.some((p) => p.startsWith("what the job produced holds B's data"))).toBe(true);
      expect(problems.some((p) => p.startsWith('tenant B changed: tenant.audit_log'))).toBe(true);
      expect(problems.some((p) => p.startsWith('tenant C changed'))).toBe(false);
    } finally {
      resetJobs();
      registerServerJobs();
      registerStaffJobs();
    }
  }, 120_000);
});
