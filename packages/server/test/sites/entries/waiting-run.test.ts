// One waiting run of `sites.entries.tell` stands for all (track TWS8, step S07t): however many leads
// came, one run waits for the moment somebody can be told again, and the others end without reading
// what it will read. And nothing is lost by it: a lead that comes while it is at work, runs in two
// processes, a run that is killed or fails for good, a moment that gets earlier, a workspace that was
// closed, runs of an older build. The figures for staff are those of the last change. Time is turned in the
// database (`pass`), never waited for. Workspaces of this file only.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { cancelJob, enqueueJob, rebuildPointers } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { cleanSiteEntries } from '../../../src/sites/entries/clean-job.ts';
import { discardEntry } from '../../../src/sites/entries/decide.ts';
import { entryHooks } from '../../../src/sites/entries/job.ts';
import {
  STUCK_METRIC,
  TELL_EVERY_MS,
  TELL_EVERY_OVER_MS,
  tellEntries,
  tellHooks,
  WAITING_METRIC,
} from '../../../src/sites/entries/tell.ts';
import { ROLE_IDS } from '../../procedures/support.ts';
import { inChange } from '../seams-support.ts';
import { rowsOf } from '../store-support.ts';
import { setFeatures, setOverdue, setTenantStatus, tenantSql } from '../support.ts';
import { EntryRunner } from './entry-runner.ts';
import { erase, jobContext, plant } from './erase-support.ts';
import { actor, leadStore, send, someone, until, waitingFor, work } from './lead-support.ts';
import { hourOfLeads, openRuns, pass, type RunCost, waitingRuns } from './tell-support.ts';
import {
  alter,
  type EntriesWorkspace,
  entriesWorkspace,
  LEAD,
  LEAD_FIELDS,
  setLimits,
} from './workspace-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
const made: string[] = [];
const runners: EntryRunner[] = [];
beforeAll(() => {
  resetJobs();
  registerServerJobs();
});
afterAll(async () => {
  for (const runner of runners) await runner.kill();
  resetJobs();
  await closeJobsHarness();
  for (const tenantId of made) await purgeTenant(tenantId);
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, 30_000);

let it1: EntriesWorkspace;
beforeEach(async () => {
  it1 = await entriesWorkspace();
  made.push(it1.ws.tenantId);
}, 60_000);
afterEach(() => {
  delete tellHooks.at;
  delete entryHooks.at;
  vi.restoreAllMocks();
});

const side = () => it1.side;
const JOB = 'sites.entries.tell';
const start = async (): Promise<EntryRunner> => {
  const runner = await EntryRunner.start();
  runners.push(runner);
  return runner;
};
const queue = (payload: { [key: string]: string } = {}) =>
  inChange(side().t, (tx) => enqueueJob(tx, JOB, payload));
/** A lead that has just been made, with the run its end queues. */
const lead = async (recordId = newId()): Promise<string> => {
  const [entryId] = await plant(side(), [{ state: 'done', recordId }]);
  await queue({ entryId: entryId as string });
  return entryId as string;
};
const leads = async (n: number) => {
  for (let i = 0; i < n; i += 1) await lead();
};
/** A lead in the record store, with who is responsible for it. */
const record = async (userId: string | null) => {
  const who = someone();
  const row = await (await leadStore(side())).create(LEAD, {
    id: newId(),
    values: {
      [LEAD_FIELDS.name]: who.name,
      [LEAD_FIELDS.email]: who.email,
      ...(userId === null ? {} : { [LEAD_FIELDS.assignee]: userId }),
    },
  });
  return { id: row.id, version: row.version };
};
/** Who was told of how many, in the order it was. */
const told = async (): Promise<[string, number][]> =>
  (
    await rowsOf<{ user: string; count: number }>(
      side().t,
      `select user_id::text as user, (subject->>'count')::int as count from tenant.notifications
        where tenant_id = $1::uuid and kind = 'sites.entry_new' order by created_at, id`,
      [it1.ws.tenantId],
    )
  ).map(({ user, count }) => [user, count]);
const counts = async () => (await told()).map(([, count]) => count);
const untold = async (): Promise<number> =>
  (
    await rowsOf<{ n: number }>(
      side().t,
      `select count(*)::int as n from tenant.site_entries
        where tenant_id = $1::uuid and state = 'done' and told_at is null`,
      [it1.ws.tenantId],
    )
  )[0]?.n as number;
/** The minutes until the one run that waits, rounded up. */
const minutes = async (): Promise<number> => {
  const [run, ...more] = await waitingRuns(side());
  expect(more).toEqual([]);
  return Math.ceil(((run?.at.getTime() ?? 0) - Date.now()) / 60_000);
};
const LATER = TELL_EVERY_MS + 1_000;
/** Everything was read `ms` earlier than the run that waits says; nothing else of it changes. */
const readAgo = (ms: number) =>
  tenantSql(side().t, 'migrator', [
    ...['tenant.outbox', 'tenant.outbox_v2'].map((table): [string, unknown[]] => [
      `update ${table}
          set payload = jsonb_set(payload, '{read}', to_jsonb((payload->>'read')::int8 - $2::int8))
        where tenant_id = $1::uuid and topic = 'job.${JOB}' and processed_at is null
          and payload ? 'read'`,
      [it1.ws.tenantId, ms],
    ]),
  ]);

/** Somebody was told of one lead just now, and `n` others wait for the next moment. */
async function waitWith(n: number): Promise<void> {
  await lead();
  await work(side());
  expect(await counts()).toEqual([1]);
  await leads(n);
  await work(side());
  expect(await counts()).toEqual([1]);
  expect(await waitingRuns(side())).toHaveLength(1);
}

describe('however many leads came', { timeout: 60_000 }, () => {
  it('one run waits, and tells of all of them when its time has come', async () => {
    await waitWith(20);
    // Every other run is done.
    expect(await openRuns(side())).toHaveLength(1);
    expect(await minutes()).toBe(5);
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1, 20]);
    expect([await untold(), await openRuns(side())]).toEqual([0, []]);
  });

  it('the runs that read everything are three for two notices and one in five minutes, and no lead costs more than the one before', async () => {
    // Over its limit all the time, on a day nobody else writes on.
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 0 });
    const day = (n: number) =>
      Date.parse(`${new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)}T10:00:00Z`);
    const most = (runs: RunCost[], what: 'statements' | 'rows') =>
      Math.max(...runs.filter(({ readAll }) => !readAll).map((run) => run[what]));
    const few = await hourOfLeads(side(), { leads: 50, from: day(10) });
    const many = await hourOfLeads(side(), { leads: 200, from: day(20) });
    // The first lead, the second, the run that waited; and between them the first lead five minutes
    // after the last reading: the 2nd, 7th, 12th.. of 50, the 2nd, 20th, 38th.. of 200.
    for (const [hour, n, readings] of [
      [few, 50, 3 + 9],
      [many, 200, 3 + 11],
    ] as const) {
      expect(hour.runs).toHaveLength(n + 1);
      expect(hour).toMatchObject({ notices: 2, waited: 1 });
      expect(hour.runs.filter(({ readAll }) => readAll)).toHaveLength(readings);
    }
    for (const what of ['statements', 'rows'] as const) {
      expect(most(many.runs, what)).toBe(most(few.runs, what));
    }
    const rows = (runs: RunCost[]) => runs.reduce((sum, run) => sum + run.rows, 0);
    const alone = (runs: RunCost[]) => runs.filter(({ readAll }) => !readAll);
    // A lead is as cheap as with 50, and a reading gets each lead there is once.
    const each = rows(alone(few.runs)) / alone(few.runs).length;
    expect(rows(alone(many.runs))).toBeLessThanOrEqual(each * alone(many.runs).length);
    for (const run of many.runs) expect(run.rows).toBeLessThanOrEqual(200 + 20);
  }, 120_000);
});

describe('nothing is lost by it', { timeout: 60_000 }, () => {
  it.each(['read', 'told', 'end'] as const)(
    'a lead that comes while the waiting run is at work (%s)',
    async (seam) => {
      await waitWith(3);
      await pass(side(), LATER);
      let other: Promise<void> | undefined;
      tellHooks.at = async (at) => {
        if (at !== seam || other) return;
        const [entryId] = await plant(side(), [{ state: 'done', recordId: newId() }]);
        other = tellEntries(jobContext(side(), JOB, { entryId: entryId as string }));
        // In the middle of the telling it has to wait for its end.
        if (seam !== 'told') return other;
        const lock = `site-entries.tell:${it1.ws.tenantId}`;
        await until('the other run', async () => (await waitingFor(side(), lock)) === 1);
      };
      await work(side());
      expect(other).toBeDefined();
      await other;
      // Told with the others, or the next waiting run has it.
      expect(await waitingRuns(side())).toHaveLength(seam === 'read' ? 0 : 1);
      await pass(side(), LATER);
      await work(side());
      expect(await counts()).toEqual(seam === 'read' ? [1, 4] : [1, 3, 1]);
      expect(await untold()).toBe(0);
    },
  );

  it('two processes at once: one run waits, and everybody is told once of each', async () => {
    const other = await start();
    await leads(15);
    await Promise.all([other.run(side()), work(side())]);
    await leads(15);
    await Promise.all([other.run(side()), work(side())]);
    expect(await waitingRuns(side())).toHaveLength(1);
    await pass(side(), LATER);
    await Promise.all([other.run(side()), work(side())]);
    await pass(side(), LATER);
    await work(side());
    expect((await counts()).reduce((sum, count) => sum + count, 0)).toBe(30);
    expect([await untold(), await openRuns(side())]).toEqual([0, []]);
  });

  it('two runs that read the same at the same moment leave one that waits', async () => {
    await lead();
    await work(side());
    await plant(side(), [
      { state: 'done', recordId: newId() },
      { state: 'done', recordId: newId() },
    ]);
    let here = 0;
    let go = (): void => {};
    const both = new Promise<void>((resolve) => {
      go = resolve;
    });
    tellHooks.at = async (at) => {
      if (at !== 'read') return;
      here += 1;
      if (here === 2) go();
      await both;
    };
    const run = () => tellEntries(jobContext(side(), JOB, {}));
    await Promise.all([run(), run()]);
    expect(here).toBe(2);
    expect(await waitingRuns(side())).toHaveLength(1);
  });

  it('a run that read before another one never moves the moment of that one back', async () => {
    const { sales } = it1.ws.members;
    const [mine, theirs] = [await record(null), await record(sales.userId)];
    // The administrator was told three minutes before the other person.
    await lead(mine.id);
    await work(side());
    await pass(side(), 3 * 60_000);
    await lead(theirs.id);
    await work(side());
    await plant(side(), [{ state: 'done', recordId: theirs.id }]);
    let met = false;
    tellHooks.at = async (at) => {
      if (at !== 'read' || met) return;
      met = true;
      const [entryId] = await plant(side(), [{ state: 'done', recordId: mine.id }]);
      await tellEntries(jobContext(side(), JOB, { entryId: entryId as string }));
      expect(await minutes()).toBe(2);
    };
    await tellEntries(jobContext(side(), JOB, {}));
    expect(met).toBe(true);
    expect(await minutes()).toBe(2);
  });

  it.each(['read', 'told', 'end'] as const)(
    'the waiting run is killed (%s), and comes again',
    async (seam) => {
      await waitWith(3);
      await pass(side(), LATER);
      await (await start()).dieAt(side(), seam);
      expect(await counts()).toEqual(seam === 'end' ? [1, 3] : [1]);
      await rebuildPointers({ tenantId: it1.ws.tenantId });
      await work(side());
      expect(await counts()).toEqual([1, 3]);
      expect([await untold(), await openRuns(side())]).toEqual([0, []]);
    },
  );

  it('while the killed one does not come again the next lead has all told', async () => {
    await waitWith(3);
    await pass(side(), LATER);
    await (await start()).dieAt(side(), 'read');
    await lead();
    await work(side());
    expect(await counts()).toEqual([1, 4]);
  });

  it('its job fails for good: another run comes in five minutes, then every hour', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await waitWith(3);
    await pass(side(), LATER);
    tellHooks.at = (at) => {
      if (at === 'read') throw new Error('broken');
    };
    await work(side());
    expect(await minutes()).toBe(5);
    await pass(side(), LATER);
    await work(side());
    expect(await minutes()).toBe(60);
    expect(await counts()).toEqual([1]);
    delete tellHooks.at;
    await pass(side(), TELL_EVERY_OVER_MS + 1_000);
    await work(side());
    expect(await counts()).toEqual([1, 3]);
    expect([await untold(), await waitingRuns(side())]).toEqual([0, []]);
  });

  it('the day over its limit is still told when its run failed for good, also beside one that waits', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await waitWith(2);
    const day = new Date().toISOString().slice(0, 10);
    tellHooks.at = (at) => {
      if (at === 'figures') throw new Error('broken');
    };
    await queue({ over: day });
    await work(side());
    delete tellHooks.at;
    expect((await waitingRuns(side())).map(({ payload }) => payload.over)).toEqual([day]);
    // A run that takes its place keeps what it has to tell.
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 100 });
    await leads(1);
    await work(side());
    expect((await waitingRuns(side())).map(({ payload }) => payload.over)).toEqual([day]);
    await pass(side(), LATER);
    await work(side());
    const over = await rowsOf(
      side().t,
      `select 1 from tenant.notifications
        where tenant_id = $1::uuid and kind = 'sites.entries_over'`,
      [it1.ws.tenantId],
    );
    expect(over).toHaveLength(1);
    expect(await counts()).toEqual([1, 3]);
  });

  it('the waiting run does all there is to do, also when it comes before its time', async () => {
    await waitWith(3);
    const [run] = await waitingRuns(side());
    const { id, at, payload } = run as NonNullable<typeof run>;
    const ctx = jobContext(side(), JOB, payload as { [key: string]: string });
    // The clock of the database was set back by a second after it was sent.
    await tellEntries(
      { ...ctx, event: { ...(ctx.event as NonNullable<typeof ctx.event>), id } },
      { now: new Date(at.getTime() - 1_000) },
    );
    // It ends after this, as the runner has it, and another one has to be there.
    await inChange(side().t, (tx) => cancelJob(tx, id));
    expect(await waitingRuns(side())).toHaveLength(1);
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1, 3]);
  });

  it('a closed workspace, opened again: the next lead has all told', async () => {
    await waitWith(3);
    await setTenantStatus(it1.ws.tenantId, 'closed');
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1]);
    await setTenantStatus(it1.ws.tenantId, 'active');
    await lead();
    await work(side());
    expect(await counts()).toEqual([1, 4]);
  });

  it('a workspace that does not pay, and one whose websites were off and are on again', async () => {
    await waitWith(3);
    await setOverdue(it1.ws.tenantId, 16);
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1, 3]);
    await leads(2);
    await work(side());
    await setFeatures(it1.ws.tenantId, { 'sites.core': false, 'sites.forms': false });
    await pass(side(), LATER);
    await work(side());
    await setFeatures(it1.ws.tenantId, { 'sites.core': true, 'sites.forms': true });
    await lead();
    await work(side());
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1, 3, 2, 1]);
    expect(await untold()).toBe(0);
  });

  it('the runs an older build left waiting end quietly, before its time and at the same moment', async () => {
    await waitWith(3);
    let readAll = 0;
    tellHooks.at = (at) => {
      if (at === 'read') readAll += 1;
    };
    for (let i = 0; i < 10; i += 1) await queue();
    await work(side());
    expect(readAll).toBe(0);
    expect(await openRuns(side())).toHaveLength(1);
    for (let i = 0; i < 10; i += 1) await queue();
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1, 3]);
    expect(readAll).toBe(1);
    expect(await openRuns(side())).toEqual([]);
  });
});

describe('when somebody can be told earlier than the waiting run comes', {
  timeout: 60_000,
}, () => {
  it('the limit was raised: the next lead has them told after five minutes, not after the hour', async () => {
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 0 });
    await waitWith(3);
    const hour = await minutes();
    // Not past the day's end: this test may run in its last hour.
    const left = Math.ceil((86_400_000 - (Date.now() % 86_400_000)) / 60_000);
    expect(hour).toBeGreaterThanOrEqual(Math.min(59, left));
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 100 });
    await lead();
    await work(side());
    expect(await minutes()).toBeLessThanOrEqual(5);
    await pass(side(), LATER);
    await work(side());
    expect(await counts()).toEqual([1, 4]);
  });

  it('a lead for a person who was told nothing yet is told at once, and one run waits for the rest', async () => {
    const { sales } = it1.ws.members;
    await waitWith(3);
    const theirs = await record(sales.userId);
    await lead(theirs.id);
    await work(side());
    const admin = it1.people.admin.userId;
    expect(await told()).toEqual([
      [admin, 1],
      [sales.userId, 1],
    ]);
    expect(await minutes()).toBe(5);
    // The second one waits for that person's own time, and is no reason to read everything twice.
    await lead(theirs.id);
    await work(side());
    let readAll = 0;
    tellHooks.at = (at) => {
      if (at === 'read') readAll += 1;
    };
    for (let i = 0; i < 5; i += 1) await lead(theirs.id);
    await work(side());
    expect(readAll).toBe(0);
    expect(await waitingRuns(side())).toHaveLength(1);
    await pass(side(), LATER);
    await work(side());
    expect((await told()).slice(2).sort()).toEqual(
      [
        [admin, 3],
        [sales.userId, 6],
      ].sort(),
    );
  });

  it('a lead that was given to somebody else is told to that person when the waiting run comes', async () => {
    const { sales } = it1.ws.members;
    const given = await record(null);
    await waitWith(1);
    await lead(given.id);
    await work(side());
    await (await leadStore(side())).update(LEAD, given.id, {
      expectedVersion: given.version,
      values: { [LEAD_FIELDS.assignee]: sales.userId },
    });
    await pass(side(), LATER);
    await work(side());
    expect(
      (await told())
        .slice(1)
        .map(([user]) => user)
        .sort(),
    ).toEqual([it1.people.admin.userId, sales.userId].sort());
  });

  it('on a day over its limit the person it was given to is told after five minutes, not after the hour', async () => {
    const { sales } = it1.ws.members;
    await setLimits(it1.ws.tenantId, { 'sites.entries_day': 0 });
    const given = await record(null);
    await waitWith(1);
    await lead(given.id);
    await work(side());
    await (await leadStore(side())).update(LEAD, given.id, {
      expectedVersion: given.version,
      values: { [LEAD_FIELDS.assignee]: sales.userId },
    });
    const admin = it1.people.admin.userId;
    await lead();
    await work(side());
    expect(await told()).toEqual([[admin, 1]]);
    // Everything was read five minutes ago.
    await readAgo(LATER);
    await lead();
    await work(side());
    expect(await told()).toEqual([
      [admin, 1],
      [sales.userId, 1],
    ]);
    // And once, until the next five minutes are over.
    let readAll = 0;
    tellHooks.at = (at) => {
      if (at === 'read') readAll += 1;
    };
    await leads(5);
    await work(side());
    expect(readAll).toBe(0);
    expect(await waitingRuns(side())).toHaveLength(1);
  });

  it('an administrator others waited with is none any more: the next lead has them told at once', async () => {
    const { sales } = it1.ws.members;
    await lead();
    await work(side());
    // From now on two share every lead, and one of them was told just now.
    await setUserRoles(it1.ws.db, actor, sales.userId, [ROLE_IDS.admin]);
    await leads(3);
    await work(side());
    expect(await counts()).toEqual([1]);
    await setUserRoles(it1.ws.db, actor, it1.people.admin.userId, [ROLE_IDS.viewer]);
    await lead();
    await work(side());
    expect(await told()).toEqual([
      [it1.people.admin.userId, 1],
      [sales.userId, 4],
    ]);
  });

  it('the daily run leans on no other', async () => {
    await waitWith(3);
    let readAll = 0;
    tellHooks.at = (at) => {
      if (at === 'read') readAll += 1;
    };
    await tellEntries(jobContext(side(), JOB));
    expect(readAll).toBe(1);
    expect(await waitingRuns(side())).toHaveLength(1);
  });
});

describe('the figures for staff', { timeout: 60_000 }, () => {
  const figures = async (): Promise<number[]> => {
    const all = await platformApi().usage_now(it1.ws.tenantId);
    return [WAITING_METRIC, STUCK_METRIC].map((metric) =>
      Number(all.find((one) => one.metric === metric)?.latest ?? 0),
    );
  };

  it('of two runs that measure at once the later reading stays', async () => {
    const ids = await plant(side(), [{ suspect: true }, { suspect: true }]);
    let second: Promise<void> | undefined;
    tellHooks.at = async (at) => {
      if (at !== 'figures' || second) return;
      await discardEntry(side().db, actor, ids[0] as string);
      second = tellEntries(jobContext(side(), JOB, {}));
      const lock = `site-entries.figures:${it1.ws.tenantId}`;
      // It waits for this one, or it has written already.
      await Promise.race([
        second,
        until('the second run', async () => (await waitingFor(side(), lock)) === 1),
      ]);
    };
    await tellEntries(jobContext(side(), JOB, {}));
    await second;
    expect(await figures()).toEqual([1, 0]);
  });

  it('a run that lost its lock with its connection fails, so that it comes again', async () => {
    await plant(side(), [{ suspect: true }]);
    tellHooks.at = async (at) => {
      if (at !== 'figures') return;
      await withConn('migrator', side().t.target, async (c) => {
        const ended = await c.query(
          `select pg_terminate_backend(l.pid) from pg_locks l
            where l.locktype = 'advisory' and l.granted and l.objsubid = 1
              and l.database = (select oid from pg_database where datname = current_database())
              and ((l.classid::int8 << 32) | l.objid::int8) = hashtextextended($1, 0)`,
          [`site-entries.figures:${it1.ws.tenantId}`],
        );
        expect(ended).toHaveLength(1);
      });
    };
    await expect(tellEntries(jobContext(side(), JOB, {}))).rejects.toThrow();
    delete tellHooks.at;
    await tellEntries(jobContext(side(), JOB, {}));
    expect(await figures()).toEqual([1, 0]);
  });

  it('are right after every way an entry stops waiting', async () => {
    const stuck = async (over: Parameters<typeof plant>[1][number] = {}) => {
      const [id] = await plant(side(), [over]);
      await alter(side(), id as string, { code: 'job_failed' });
      await queue();
      await work(side());
      expect(await figures()).toEqual([1, 1]);
      return id as string;
    };
    const none = async () => {
      await work(side());
      expect(await figures()).toEqual([0, 0]);
    };
    // Its lead was deleted: with the lead, and when the entry is tried again after that.
    const store = await leadStore(side());
    const gone = await record(null);
    await stuck({ recordId: gone.id, makes: true });
    await store.remove(LEAD, gone.id, { expectedVersion: gone.version });
    await none();
    const late = await stuck({ recordId: gone.id, makes: true });
    await inChange(side().t, (tx) => enqueueJob(tx, 'sites.entry', { entryId: late }));
    await none();
    // The person is erased.
    const who = someone();
    const person = await store.create(LEAD, {
      id: newId(),
      values: { [LEAD_FIELDS.name]: who.name, [LEAD_FIELDS.email]: who.email },
    });
    await stuck({ person: { email: who.email } });
    await erase(side(), person.id);
    await none();
    // It is over.
    const suspect = await send(side(), { suspect: true });
    await work(side());
    expect(await figures()).toEqual([1, 0]);
    await tenantSql(side().t, 'migrator', [
      [
        `update tenant.site_entries set created_at = created_at - interval '40 days'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [it1.ws.tenantId, suspect],
      ],
    ]);
    await cleanSiteEntries(jobContext(side(), 'sites.entries.clean'));
    await none();
  });
});
