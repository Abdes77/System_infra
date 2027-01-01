// The job `sites.entries.resume` (track TWS8, step S03): what waits is queued again, in pages, in one
// walk that ends also when the first of them are refused for good; a run out of time hands the rest
// on; and what it leaves alone. Tenants of this file only.
import {
  AUDIT_LOG_SOURCE,
  type Change,
  commitChange,
  type Json,
  OUTBOX_SOURCE,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import {
  RESUME_PAGE,
  registerSiteEntryJobs,
  resumeEntries,
  SITES_RESUME_JOB,
} from '../../../src/sites/entries/job.ts';
import { personKeys } from '../../../src/sites/entries/keys.ts';
import { inChange } from '../seams-support.ts';
import { EntryRunner } from './entry-runner.ts';
import {
  actor,
  changed,
  entriesOf,
  type LeadSide,
  leadSide,
  leadsOf,
  republish,
  SHARED_PASSES,
  someone,
  until,
  work,
} from './lead-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const made: string[] = [];
const runners: EntryRunner[] = [];
const own = async (opts: { bound?: boolean } = {}): Promise<LeadSide> => {
  const side = await leadSide(opts);
  made.push(side.t.tenantId);
  return side;
};
beforeEach(() => {
  resetJobs();
  registerServerJobs();
});
afterAll(async () => {
  for (const runner of runners) await runner.kill();
  resetJobs();
  await closeJobsHarness();
  for (const tenantId of made) await purgeTenant(tenantId);
});

interface Waiting {
  phone?: boolean;
  /** Minutes since it came; the walk goes from the oldest on. */
  minutes: number;
  code?: string;
  suspect?: boolean;
}
/** Entries whose job is lost: the rows alone, as `storeEntry` writes them, without an event. */
async function waitingEntries(side: LeadSide, given: Waiting[]): Promise<string[]> {
  const rows = given.map(({ phone = true, minutes, code = null, suspect = false }) => {
    const who = someone();
    const person = { name: who.name, email: who.email, phone: phone ? who.phone : null };
    return {
      id: newId(),
      command: newId(),
      answers: { person, items: [] },
      keys: personKeys(side.t.tenantId, person),
      minutes,
      code,
      suspect,
    };
  });
  await inChange(side.t, (tx) =>
    tx.query(
      `insert into tenant.site_entries
         (tenant_id, id, site_id, version_id, page_key, section_id, kind, command_id, answers,
          state, suspect, person_keys, consent, error_code, created_at)
       select $1::uuid, r.id, $2::uuid, $3::uuid, 'home', 'contact', 'form', r.command, r.answers,
              'received', r.suspect, array(select jsonb_array_elements_text(r.keys)), 'unknown',
              r.code, now() - r.minutes * interval '1 minute'
         from jsonb_to_recordset($4::jsonb)
           as r(id uuid, command uuid, answers jsonb, keys jsonb, minutes float8, code text,
                suspect boolean)`,
      [side.t.tenantId, side.site.siteId, side.site.versionId, JSON.stringify(rows)],
    ),
  );
  return rows.map((row) => row.id);
}
const resume = (side: LeadSide, payload: Json = {}): Promise<void> =>
  inChange(side.t, async (tx) => {
    await writeEvent(tx, {
      topic: `job.${SITES_RESUME_JOB}`,
      payload: payload as { [key: string]: Json },
    });
  });
/** What the walks queued: the sizes of their pages, in the order of the walk. */
const pagesOf = async ({ db }: LeadSide): Promise<number[]> => {
  const rows = await db.read((tx) =>
    tx.query<{ n: number }>(
      `select (a.detail->>'entries')::int as n from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'site.entries.resume' order by a.id`,
      [tx.tenantId],
    ),
  );
  return rows.map((row) => row.n);
};

it('runs daily, when something is published and when a setting changes', () => {
  expect(jobByName(SITES_RESUME_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
  expect(registeredSchedules().filter((s) => s.name === SITES_RESUME_JOB)).toHaveLength(1);
});

it('1,000 that wait, the first 300 refused for good: all others are worked off in one walk', async () => {
  // What else reacts to a record has no part in this and would take most of the time.
  resetJobs();
  registerSiteEntryJobs();
  const side = await own();
  // The type takes nobody without a number any more.
  await republish(side, (objects) =>
    changed(objects, side.ids.phone, { body: { required: true } }),
  );
  await work(side);
  const before = (await pagesOf(side)).length;
  const ids = await waitingEntries(
    side,
    Array.from({ length: 1000 }, (_, i) => ({
      phone: i >= 300,
      minutes: 2000 - i,
      ...(i < 300 ? { code: 'lead_refused' } : {}),
    })),
  );
  const [refused, others] = [ids.slice(0, 300), ids.slice(300)];
  // A second process takes its share of what the walk queued, once it has ended.
  const helper = await EntryRunner.start({ alone: true });
  runners.push(helper);
  const walk = async (pages: number) => {
    const done = (await pagesOf(side)).length + pages;
    await resume(side);
    const here = work(side, SHARED_PASSES);
    await until('the last page', async () => (await pagesOf(side)).length >= done, 30_000);
    return [...(await helper.run(side)), ...(await here)];
  };
  const runs = await walk(5);
  expect(runs).toHaveLength(1000);
  expect(runs.filter((run) => run.outcome !== 'done')).toEqual([]);
  expect((await pagesOf(side)).slice(before)).toEqual([200, 200, 200, 200, 200]);
  const now = new Map((await entriesOf(side)).map((e) => [e.id, e]));
  expect(others.filter((id) => now.get(id)?.state !== 'done')).toEqual([]);
  expect(refused.filter((id) => now.get(id)?.error_code !== 'lead_refused')).toEqual([]);
  expect(await leadsOf(side)).toHaveLength(700);
  // The next walk has those alone, and ends too.
  expect(await walk(2)).toHaveLength(300);
  expect((await pagesOf(side)).slice(before + 5)).toEqual([200, 100]);
  expect(await leadsOf(side)).toHaveLength(700);
}, 600_000);

describe('a walk', { timeout: 120_000 }, () => {
  /** The context of one run, as the runner gives it, for a run with another time limit. */
  const context = (side: LeadSide): JobContext => ({
    job: SITES_RESUME_JOB,
    tenantId: side.t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: side.db,
    actor,
    idempotencyKey: `${SITES_RESUME_JOB}:${side.t.tenantId}:test`,
    commit: ((change: Change<unknown>) => commitChange(side.db, change)) as JobContext['commit'],
  });

  it('whose time is used up hands the rest on, once', async () => {
    const side = await own({ bound: false });
    const before = (await pagesOf(side)).length;
    const ids = await waitingEntries(
      side,
      Array.from({ length: RESUME_PAGE + 30 }, (_, i) => ({ minutes: 1000 - i })),
    );
    await resumeEntries(context(side), { limitMs: 0 });
    expect((await pagesOf(side)).slice(before)).toEqual([RESUME_PAGE]);
    const handed = await side.db.read((tx) =>
      tx.query<{ payload: { after?: { id: string } } }>(
        `select o.payload from ${OUTBOX_SOURCE} o
          where o.tenant_id = $1::uuid and o.topic = $2 and o.processed_at is null`,
        [tx.tenantId, `job.${SITES_RESUME_JOB}`],
      ),
    );
    expect(handed.map((event) => event.payload.after?.id)).toEqual([ids[RESUME_PAGE - 1]]);
    expect(await work(side)).toHaveLength(RESUME_PAGE + 30);
    expect((await pagesOf(side)).slice(before)).toEqual([RESUME_PAGE, 30]);
    const now = await entriesOf(side);
    expect(now.filter((e) => e.error_code !== 'no_binding')).toEqual([]);
  });

  it('leaves alone what is young without a code, suspect, or ended', async () => {
    const side = await own();
    const [old, young, coded, suspect] = (await waitingEntries(side, [
      { minutes: 11 },
      { minutes: 1 },
      { minutes: 1, code: 'no_binding' },
      { minutes: 100, suspect: true, code: 'no_binding' },
    ])) as [string, string, string, string];
    await resume(side);
    expect(await work(side)).toHaveLength(2);
    const state = new Map((await entriesOf(side)).map((e) => [e.id, e.state]));
    expect([old, young, coded, suspect].map((id) => state.get(id))).toEqual([
      'done',
      'received',
      'done',
      'received',
    ]);
    await resume(side);
    expect(await work(side)).toEqual([]);
  });

  it('takes a place to go on from only when it is one', async () => {
    const side = await own();
    await waitingEntries(side, [{ minutes: 30 }]);
    for (const after of [7, { at: "'; drop", id: 'x' }, { at: '2026-01-01 00:00:00+00' }]) {
      await resume(side, { after });
    }
    const runs = await work(side);
    expect(runs.length).toBeGreaterThan(0);
    expect(runs.every((run) => run.outcome === 'done')).toBe(true);
    expect((await entriesOf(side)).map((e) => e.state)).toEqual(['done']);
  });
});
