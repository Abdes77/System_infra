// The daily sweep of the personal layer (autobuild/SPEC.md Q47.9): who left is noted and after 30
// days forgotten, the parts clean up for the members, an error never counts as "gone", and a run
// killed anywhere is repeated without harm. Runs go through a real queue and the real runner, sent
// as a schedule sends them; the parts are the test's own (sweep-support.ts).
import { commitChange, TenantBusyError, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import {
  type JobContext,
  registeredSchedules,
  runJob,
  runSchedules,
  subscribersOf,
  syncSchedules,
} from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { PERSONAL_SWEEP_JOB, registerPersonalSweepJob } from '../../src/jobs/personal-sweep.ts';
import type { PersonalPartEntry, PersonalSweepInput } from '../../src/personal/parts.ts';
import { SWEEP_BUDGET_MS, sweepRun } from '../../src/personal/sweep.ts';
import { closeTenant, seedPlan } from '../request-path/support.ts';
import {
  addMembers,
  auditOf,
  daysAgo,
  didOf,
  dropQueue,
  emptyPart,
  eventsOf,
  feedOf,
  leaver,
  NOW,
  openQueue,
  runSweep,
  type SweepTenant,
  seedUsers,
  stateOf,
  sweepTenant,
  thingsPart,
  writeThings,
} from './sweep-support.ts';

const AT = NOW.toISOString();
const HOUR = 3_600_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let queue: Queue;
beforeAll(async () => {
  resetJobs();
  queue = (await openQueue()).queue;
}, 60_000);
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await dropQueue();
  resetJobs();
}, 30_000);

/** The log lines of a run, which are not printed. */
const quietly = () => {
  const spies = (['log', 'warn', 'error'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  );
  return () => spies.flatMap((spy) => spy.mock.calls);
};

/** The context of a run outside the queue, whose changes and reads the test counts. */
function contextOf(t: Pick<SweepTenant, 'tenantId' | 'db'>) {
  const seen = { commits: 0, statements: 0 };
  const db: TenantDb = {
    tenantId: t.tenantId,
    read: (fn) =>
      t.db.read((tx) =>
        fn({
          ...tx,
          query: (text, params) => {
            seen.statements += 1;
            return tx.query(text, params);
          },
        }),
      ),
  };
  const ctx: JobContext = {
    job: 'personal.sweep.test',
    tenantId: t.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `personal.sweep.test:${t.tenantId}`,
    commit: (change) => {
      seen.commits += 1;
      return commitChange(t.db, change);
    },
  };
  return { ctx, seen };
}

/** A part that notes for whom it was asked, and does what `sweep` does. */
function askedPart(key: PersonalPartEntry['key'] = 'pages', sweep?: PersonalPartEntry['sweep']) {
  const asked: string[] = [];
  const part = emptyPart(key, async (input) => {
    asked.push(input.who.userId);
    return sweep?.(input);
  });
  return { part, asked };
}

describe('who is no member any more', () => {
  it('sweep: a user who left is noted as gone, a member is not', async () => {
    const t = await sweepTenant();
    const gone = await leaver(t, { things: ['kept'] });
    await seedUsers(t, [t.member], { things: ['kept'] });
    const { part, asked } = askedPart();
    expect(await runSweep(t, { parts: [thingsPart(), part] })).toMatchObject({ outcome: 'done' });
    expect(await stateOf(t)).toEqual({
      [gone]: { goneSince: AT, sweptAt: AT, things: ['kept'] },
      [t.member]: { goneSince: null, sweptAt: AT, things: ['kept'] },
    });
    expect(asked).toEqual([t.member]);
  });

  it('sweep: a user who is back is no longer gone and is swept as a member', async () => {
    const t = await sweepTenant();
    await seedUsers(t, [t.member], { goneSince: daysAgo(45), things: ['kept', 'lost'] });
    expect((await runSweep(t, { parts: [thingsPart()] })).outcome).toBe('done');
    expect(await stateOf(t)).toEqual({
      [t.member]: { goneSince: null, sweptAt: AT, things: ['kept'] },
    });
  });

  it('sweep: gone for 29 days everything is kept, for 31 days everything goes, nobody else loses a row', async () => {
    const t = await sweepTenant();
    const since = daysAgo(29);
    const kept = await leaver(t, { goneSince: since, things: ['a', 'b', 'c'] });
    const gone = await leaver(t, { goneSince: daysAgo(31), things: ['a', 'b', 'c'] });
    await seedUsers(t, [t.member], { things: ['a'] });
    expect((await runSweep(t, { parts: [thingsPart()] })).outcome).toBe('done');
    const state = await stateOf(t);
    expect(state).toEqual({
      [kept]: { goneSince: since.toISOString(), sweptAt: AT, things: ['a', 'b', 'c'] },
      [t.member]: { goneSince: null, sweptAt: AT, things: ['a'] },
    });
    expect(state[gone]).toBeUndefined();
  });

  it('sweep: a user who is back between the mark and the deletion keeps everything', async () => {
    const t = await sweepTenant();
    await seedUsers(t, [t.member], { goneSince: daysAgo(31), things: ['a', 'b'] });
    // The first reading still finds nobody; by the second they are a member again.
    let readings = 0;
    const memberOf = async () => {
      readings += 1;
      return readings === 1 ? null : { back: true };
    };
    const ran = await runSweep(t, { parts: [thingsPart()], memberOf });
    expect(ran.outcome).toBe('done');
    expect(readings).toBe(2);
    expect(await stateOf(t)).toEqual({
      [t.member]: { goneSince: null, sweptAt: AT, things: ['a', 'b'] },
    });
  });
});

describe('an error is never "gone"', () => {
  it('sweep: a membership that cannot be read ends the run by a throw and nothing is written', async () => {
    const t = await sweepTenant();
    await leaver(t, { goneSince: daysAgo(31), things: ['a'] });
    await leaver(t, { things: ['b'] });
    const before = await stateOf(t);
    quietly();
    const memberOf = async () => {
      throw new Error('the sign-in store does not answer');
    };
    expect(await runSweep(t, { parts: [thingsPart()], memberOf })).toMatchObject({
      outcome: 'failed',
      commits: 0,
    });
    expect(await stateOf(t)).toEqual(before);
    // The same when only the second reading fails, right before the deletion.
    let readings = 0;
    const once = async () => {
      readings += 1;
      if (readings % 2 === 0) throw new Error('the sign-in store does not answer');
      return null;
    };
    const old = await sweepTenant();
    await leaver(old, { goneSince: daysAgo(31), things: ['a'] });
    const was = await stateOf(old);
    expect(await runSweep(old, { parts: [thingsPart()], memberOf: once })).toMatchObject({
      outcome: 'failed',
      commits: 0,
    });
    expect(await stateOf(old)).toEqual(was);
  });

  it('sweep: a tenant that is not active, or whose runtime cannot be read, is left as it is', async () => {
    const t = await sweepTenant();
    await leaver(t, { goneSince: daysAgo(31), things: ['a'] });
    const before = await stateOf(t);
    const unreadable = contextOf({ tenantId: 'no-tenant-id', db: t.db });
    await expect(sweepRun(unreadable.ctx, { now: NOW, parts: [thingsPart()] })).rejects.toThrow();
    await closeTenant(t.tenantId);
    // The runner skips a closed tenant itself; the run does not count on it.
    const closed = contextOf(t);
    expect(await sweepRun(closed.ctx, { now: NOW, parts: [thingsPart()] })).toBeUndefined();
    for (const { seen } of [unreadable, closed])
      expect(seen).toEqual({ commits: 0, statements: 0 });
    expect(await stateOf(t)).toEqual(before);
  });

  it('sweep: a member whose access cannot be read is passed, not stamped, and the run throws', async () => {
    const t = await sweepTenant();
    // `recipientAccess` finds no member for them, so its answer is null.
    const unread = await leaver(t, { goneSince: null, things: ['lost'] });
    await seedUsers(t, [t.member], { things: ['lost'] });
    quietly();
    const ran = await runSweep(t, { parts: [thingsPart()], memberOf: async () => ({}) });
    expect(ran.outcome).toBe('failed');
    expect(await stateOf(t)).toEqual({
      [unread]: { goneSince: null, sweptAt: null, things: ['lost'] },
      [t.member]: { goneSince: null, sweptAt: AT, things: [] },
    });
  });

  it('sweep: a user who is back is no longer gone, also when their access cannot be read', async () => {
    const t = await sweepTenant();
    const back = await leaver(t, { goneSince: daysAgo(45), things: ['a'] });
    quietly();
    const ran = await runSweep(t, { parts: [thingsPart()], memberOf: async () => ({}) });
    expect(ran).toMatchObject({ outcome: 'failed', commits: 1 });
    // They leave again: the 30 days begin anew, the old date does not have them forgotten.
    expect((await runSweep(t, { parts: [thingsPart()] })).outcome).toBe('done');
    expect(await stateOf(t)).toEqual({ [back]: { goneSince: AT, sweptAt: AT, things: ['a'] } });
  });
});

describe('the parts', () => {
  it('sweep: a part is given the access, the time and the commit of the run, and is asked with every feature off', async () => {
    // The plan has no key of the layer: the tenant lost it.
    const t = await sweepTenant({ plan: await seedPlan(['core']) });
    await seedUsers(t, [t.member], { things: ['kept', 'lost', 'lost', 'lost'] });
    const inputs: PersonalSweepInput[] = [];
    const { part, asked } = askedPart('share', async (input) => {
      inputs.push(input);
    });
    const started = Date.now();
    expect((await runSweep(t, { parts: [thingsPart(), part] })).outcome).toBe('done');
    expect(asked).toEqual([t.member]);
    expect(await stateOf(t)).toEqual({
      [t.member]: { goneSince: null, sweptAt: AT, things: ['kept'] },
    });
    const [input] = inputs;
    expect(input?.now).toEqual(NOW);
    expect(input?.db.tenantId).toBe(t.tenantId);
    expect(input?.access.access.configVersion).toBe(1);
    expect(input?.signal.aborted).toBe(false);
    expect(input?.until).toBeGreaterThanOrEqual(started + SWEEP_BUDGET_MS);
    expect(input?.until).toBeLessThanOrEqual(Date.now() + SWEEP_BUDGET_MS);
    expect(SWEEP_BUDGET_MS).toBe(12_000);
  });

  it('sweep: a part that throws for one user stops neither the others nor the other parts', async () => {
    const t = await sweepTenant();
    const [first, second, third] = await addMembers(t, 3);
    await seedUsers(t, [first, second, third] as string[], { things: ['lost'] });
    const { part, asked } = askedPart('layout', async ({ who }) => {
      if (who.userId === second) throw new TypeError(`cannot read the app of ${who.userId}`);
    });
    const lines = quietly();
    const ran = await runSweep(t, { parts: [part, thingsPart()] });
    expect(ran.outcome).toBe('failed');
    expect(asked).toEqual([first, second, third]);
    expect(await stateOf(t)).toEqual({
      [String(first)]: { goneSince: null, sweptAt: AT, things: [] },
      [String(second)]: { goneSince: null, sweptAt: null, things: [] },
      [String(third)]: { goneSince: null, sweptAt: AT, things: [] },
    });
    // What is thrown and logged says which part and what kind of error, and nobody's id.
    const said = JSON.stringify([lines(), String(ran.error), (ran.error as Error).stack]);
    expect(said).toContain('layout: TypeError');
    for (const id of [first, second, third]) expect(said).not.toContain(id);
    // The queue tries again: only who was left is asked for.
    asked.length = 0;
    await runSweep(t, { parts: [part, thingsPart()] });
    expect(asked).toEqual([second]);
  });

  it('sweep: a part that cannot forget one leaver stops neither the others nor the stamp', async () => {
    const t = await sweepTenant();
    const [first, broken, last] = Array.from({ length: 3 }, () => newId()).sort() as [
      string,
      string,
      string,
    ];
    await seedUsers(t, [first]);
    await seedUsers(t, [broken, last], { goneSince: daysAgo(31), things: ['a', 'b', 'c'] });
    const whole = thingsPart();
    const part = thingsPart(2, {
      forget: async (tx, who) => {
        const { read, deleted } = await whole.forget(tx, who);
        return { read, deleted: who.userId === broken ? deleted - 1 : deleted };
      },
    });
    const lines = quietly();
    const ran = await runSweep(t, { parts: [part] });
    expect(ran.outcome).toBe('failed');
    // Theirs is rolled back and not stamped, so the queue's next try takes it up; the rest is done.
    expect(await stateOf(t)).toEqual({
      [first]: { goneSince: AT, sweptAt: AT, things: [] },
      [broken]: { goneSince: daysAgo(31).toISOString(), sweptAt: null, things: ['a', 'b', 'c'] },
    });
    const said = JSON.stringify([lines(), String(ran.error), (ran.error as Error).stack]);
    expect(said).toContain('forget: Error');
    for (const id of [first, broken, last]) expect(said).not.toContain(id);
    expect((await runSweep(t, { parts: [whole] })).outcome).toBe('done');
    expect(Object.keys(await stateOf(t))).toEqual([first]);
  });

  it('sweep: a part that has more answers `again`: the user is not stamped and the next run goes on', async () => {
    const t = await sweepTenant();
    const [first, second, third] = (await addMembers(t, 3)) as [string, string, string];
    await seedUsers(t, [first, second, third]);
    let rest = 2;
    const { part, asked } = askedPart('fields', async ({ who }) => {
      if (who.userId !== second || rest === 0) return;
      rest -= 1;
      return { again: true };
    });
    const swept = async () =>
      Object.entries(await stateOf(t)).flatMap(([id, s]) => (s.sweptAt === null ? [] : [id]));
    expect((await runSweep(t, { parts: [part] })).outcome).toBe('again');
    expect(await swept()).toEqual([first]);
    // Nobody is finished in this one, and yet it goes on: the part wrote something.
    expect((await runSweep(t, { parts: [part] })).outcome).toBe('again');
    expect(await swept()).toEqual([first]);
    expect((await runSweep(t, { parts: [part] })).outcome).toBe('done');
    expect((await swept()).sort()).toEqual([first, second, third]);
    expect(asked).toEqual([first, second, second, second, third]);
  });
});

describe('the end of a run', () => {
  it('sweep: a tenant whose places are all taken is no failure: the runner lets the run wait its turn', async () => {
    const t = await sweepTenant();
    await seedUsers(t, [t.member]);
    let busy = true;
    const part = emptyPart('fields', async () => {
      if (busy) throw new TenantBusyError(1);
    });
    const lines = quietly();
    expect(await runSweep(t, { parts: [part] })).toMatchObject({ outcome: 'again', commits: 0 });
    expect(JSON.stringify(lines())).not.toContain('personal.sweep_failed');
    busy = false;
    expect((await runSweep(t, { parts: [part] })).outcome).toBe('done');
    expect((await stateOf(t))[t.member]?.sweptAt).toBe(AT);
  });

  it('sweep: when its time is over a run starts nothing new, stamps who is finished and goes on in the next', async () => {
    const t = await sweepTenant();
    const ids = await addMembers(t, 3);
    await seedUsers(t, ids);
    const { part, asked } = askedPart('fields', async ({ until }) => {
      await pause(Math.max(0, until - Date.now()) + 5);
    });
    expect((await runSweep(t, { parts: [part], budgetMs: 3000 })).outcome).toBe('again');
    expect(asked).toEqual(ids.slice(0, 1));
    const state = await stateOf(t);
    expect(ids.map((id) => state[id]?.sweptAt)).toEqual([AT, null, null]);
    expect((await runSweep(t, { parts: [emptyPart('fields')] })).outcome).toBe('done');
    const end = await stateOf(t);
    expect(ids.map((id) => end[id]?.sweptAt)).toEqual([AT, AT, AT]);
  });

  it('sweep: a part is not begun after the time, and its user is not taken for finished', async () => {
    const t = await sweepTenant();
    await seedUsers(t, [t.member]);
    const slow = emptyPart('fields', async ({ until }) => {
      await pause(Math.max(0, until - Date.now()) + 5);
    });
    const { part, asked } = askedPart('pages');
    quietly();
    expect((await runSweep(t, { parts: [slow, part], budgetMs: 3000 })).outcome).toBe('failed');
    expect(asked).toEqual([]);
    expect((await stateOf(t))[t.member]?.sweptAt).toBeNull();
  });

  it('sweep: a run that stamped nobody throws and never answers `again`', async () => {
    const t = await sweepTenant();
    const ids = await addMembers(t, 3);
    await seedUsers(t, ids);
    quietly();
    // Its time ran out over a failure, and before it began at all.
    const { part } = askedPart('fields', async ({ until }) => {
      await pause(Math.max(0, until - Date.now()) + 5);
      throw new Error('broken');
    });
    const ran = await runSweep(t, { parts: [part], budgetMs: 3000 });
    expect(ran).toMatchObject({ outcome: 'failed', commits: 0 });
    expect(await runSweep(t, { parts: [], budgetMs: 0 })).toMatchObject({
      outcome: 'failed',
      commits: 0,
    });
    // A failure for everybody, with time left.
    const broken = emptyPart('fields', async () => {
      throw new Error('broken');
    });
    expect(await runSweep(t, { parts: [broken] })).toMatchObject({ outcome: 'failed', commits: 0 });
    expect(Object.values(await stateOf(t)).map((s) => s.sweptAt)).toEqual([null, null, null]);
  });

  it('sweep: forgetting that outlasts the time stops between two batches and is taken up again', async () => {
    const t = await sweepTenant();
    const gone = await leaver(t, { goneSince: daysAgo(31), things: ['a', 'b', 'c', 'd'] });
    const whole = thingsPart(1);
    let slow = true;
    const part = thingsPart(1, {
      forget: async (tx, who) => {
        if (slow) await pause(3100);
        return whole.forget(tx, who);
      },
    });
    quietly();
    expect((await runSweep(t, { parts: [part], budgetMs: 3000 })).outcome).toBe('failed');
    expect((await stateOf(t))[gone]?.things).toHaveLength(3);
    slow = false;
    expect((await runSweep(t, { parts: [part] })).outcome).toBe('done');
    expect(await stateOf(t)).toEqual({});
  });

  it('sweep: 201 users take two runs, and exactly 200 take one', async () => {
    const [t, even] = [await sweepTenant(), await sweepTenant()];
    const ids = Array.from({ length: 201 }, () => newId());
    // Gone since yesterday: nothing is to be noted about them.
    await seedUsers(t, ids, { goneSince: daysAgo(1) });
    await seedUsers(even, ids.slice(1), { goneSince: daysAgo(1) });
    const left = async () =>
      Object.values(await stateOf(t)).filter((s) => s.sweptAt === null).length;
    const roomy = { parts: [], budgetMs: 60_000 };
    expect(await runSweep(t, roomy)).toMatchObject({ outcome: 'again', commits: 1 });
    expect(await left()).toBe(1);
    expect(await runSweep(t, roomy)).toMatchObject({ outcome: 'done', commits: 1 });
    expect(await left()).toBe(0);
    expect(await runSweep(even, roomy)).toMatchObject({ outcome: 'done', commits: 1 });
  }, 120_000);

  it('sweep: 201 users to forget take two runs: whoever was forgotten counts as finished', async () => {
    const t = await sweepTenant();
    const ids = Array.from({ length: 201 }, () => newId());
    await seedUsers(t, ids, { goneSince: daysAgo(31) });
    const roomy = { parts: [], budgetMs: 60_000 };
    // Nobody is left to stamp, and yet the next run has less to do: two changes for each, no more.
    expect(await runSweep(t, roomy)).toMatchObject({ outcome: 'again', commits: 400 });
    expect(Object.keys(await stateOf(t))).toHaveLength(1);
    expect(await runSweep(t, roomy)).toMatchObject({ outcome: 'done', commits: 2 });
    expect(await stateOf(t)).toEqual({});
  }, 120_000);

  it('sweep: 201 users of whom the first 200 fail: the last is swept in the same run, which then throws', async () => {
    const t = await sweepTenant();
    const ids = await addMembers(t, 201);
    // Half were never swept, half a week ago: the cursor passes both kinds.
    await seedUsers(t, ids.slice(0, 100));
    await seedUsers(t, ids.slice(100), { sweptAt: daysAgo(7) });
    const last = ids.at(-1) as string;
    const { part, asked } = askedPart('fields', async ({ who }) => {
      if (who.userId !== last) throw new Error('broken');
    });
    quietly();
    const ran = await runSweep(t, { parts: [part], budgetMs: 60_000 });
    expect(ran).toMatchObject({ outcome: 'failed', commits: 1 });
    expect(asked).toEqual(ids);
    const state = await stateOf(t);
    expect(ids.filter((id) => state[id]?.sweptAt === AT)).toEqual([last]);
  }, 120_000);

  it('sweep: no row, one statement and no write; whoever was swept in the last 20 hours is left out', async () => {
    const t = await sweepTenant();
    const none = contextOf(t);
    expect(await sweepRun(none.ctx, { now: NOW })).toBeUndefined();
    expect(none.seen).toEqual({ commits: 0, statements: 1 });
    const lately = await leaver(t, { sweptAt: later(-19 * HOUR) });
    expect(await sweepRun(none.ctx, { now: NOW })).toBeUndefined();
    expect(none.seen).toEqual({ commits: 0, statements: 2 });
    expect(await sweepRun(none.ctx, { now: later(2 * HOUR) })).toBeUndefined();
    expect((await stateOf(t))[lately]?.sweptAt).toBe(later(2 * HOUR).toISOString());
  });

  it('sweep: never swept comes first, then the oldest', async () => {
    const t = await sweepTenant();
    const ids = (await addMembers(t, 4)) as [string, string, string, string];
    await seedUsers(t, [ids[0]], { sweptAt: daysAgo(1) });
    await seedUsers(t, [ids[1]], { sweptAt: daysAgo(3) });
    await seedUsers(t, [ids[2]], { sweptAt: daysAgo(2) });
    await seedUsers(t, [ids[3]]);
    const { part, asked } = askedPart();
    await runSweep(t, { parts: [part] });
    expect(asked).toEqual([ids[3], ids[1], ids[2], ids[0]]);
  });
});

// A member whose reading alone takes the whole time must not keep the others from ever being swept.
describe('a user who runs out of time', () => {
  /** A part that takes the whole time of a run over the users of `slow`, and writes nothing. */
  function slowFor(slow: readonly string[]) {
    return askedPart('fields', async ({ who, until }) => {
      if (!slow.includes(who.userId)) return;
      await pause(Math.max(0, until - Date.now()) + 5);
      return { time: true };
    });
  }
  /** Their place in the walk behind whoever is due: one millisecond past the 20 hours. */
  const BEHIND = later(-20 * HOUR - 1).toISOString();
  const placesOf = async (t: SweepTenant, ids: readonly string[]) => {
    const state = await stateOf(t);
    return ids.map((id) => state[id]?.sweptAt ?? null);
  };
  const short = { budgetMs: 1500 };

  it('sweep time 1: the first of two always runs out of time: the second is swept in the next run, and the chain ends', async () => {
    const t = await sweepTenant();
    const [slow, other] = (await addMembers(t, 2)) as [string, string];
    await seedUsers(t, [slow, other], { sweptAt: daysAgo(3) });
    const { part, asked } = slowFor([slow]);
    const lines = quietly();
    const run = () => runSweep(t, { parts: [part], ...short });
    const reports = () => lines().filter(([line]) => line === 'personal.sweep_failed').length;

    expect(await run()).toMatchObject({ outcome: 'failed', commits: 1 });
    expect(await placesOf(t, [slow, other])).toEqual([BEHIND, daysAgo(3).toISOString()]);
    expect(await didOf(t)).toEqual(['stamp']);
    // Who is moved is still due: the second run comes to them after the other.
    expect((await run()).outcome).toBe('again');
    expect(asked).toEqual([slow, other, slow]);
    expect(await placesOf(t, [slow, other])).toEqual([BEHIND, AT]);
    // Nobody waits any more: a throw for the queue, no further `again`, and nothing written.
    expect(await run()).toMatchObject({ outcome: 'failed', commits: 0 });
    expect(asked).toEqual([slow, other, slow, slow]);
    expect(await placesOf(t, [slow, other])).toEqual([BEHIND, AT]);
    expect(reports()).toBe(0);
  });

  it('sweep time 2: alone in the workspace nothing is moved, and each run throws', async () => {
    const t = await sweepTenant();
    await seedUsers(t, [t.member], { sweptAt: daysAgo(3) });
    const { part, asked } = slowFor([t.member]);
    quietly();
    for (const n of [1, 2]) {
      const ran = await runSweep(t, { parts: [part], ...short });
      expect(ran).toMatchObject({ outcome: 'failed', commits: 0 });
      expect(String(ran.error)).toContain('were left unfinished');
      expect(asked).toHaveLength(n);
    }
    expect(await placesOf(t, [t.member])).toEqual([daysAgo(3).toISOString()]);
  });

  it('sweep time 3: the second of three is slow: the first is stamped, nobody is moved, the third is swept by the run after next', async () => {
    const t = await sweepTenant();
    const ids = (await addMembers(t, 3)) as [string, string, string];
    await seedUsers(t, ids);
    const { part, asked } = slowFor([ids[1]]);
    quietly();
    const run = () => runSweep(t, { parts: [part], ...short });
    expect(await run()).toMatchObject({ outcome: 'again', commits: 1 });
    expect(await placesOf(t, ids)).toEqual([AT, null, null]);
    expect(await run()).toMatchObject({ outcome: 'failed', commits: 1 });
    expect(await placesOf(t, ids)).toEqual([AT, BEHIND, null]);
    expect((await run()).outcome).toBe('again');
    expect(await placesOf(t, ids)).toEqual([AT, BEHIND, AT]);
    expect(asked).toEqual([ids[0], ids[1], ids[1], ids[2], ids[1]]);
  });

  it('sweep time 4: killed between the move and the throw, it is repeated without harm', async () => {
    const t = await sweepTenant();
    const [slow, other] = (await addMembers(t, 2)) as [string, string];
    await seedUsers(t, [slow, other]);
    const { part, asked } = slowFor([slow]);
    quietly();
    const killed = await runSweep(t, { parts: [part], killAfter: 1, ...short });
    expect(killed).toMatchObject({ outcome: 'failed', commits: 1 });
    expect(String(killed.error)).toContain('killed');
    expect((await runSweep(t, { parts: [part], ...short })).outcome).toBe('again');
    expect(asked).toEqual([slow, other, slow]);
    expect(await placesOf(t, [slow, other])).toEqual([BEHIND, AT]);
  });

  it('sweep time 5: two slow users take turns, and whoever waits behind them is swept', async () => {
    const t = await sweepTenant();
    const [one, two, other] = (await addMembers(t, 3)) as [string, string, string];
    await seedUsers(t, [one, two, other]);
    const { part, asked } = slowFor([one, two]);
    quietly();
    for (const outcome of ['failed', 'failed', 'again']) {
      expect((await runSweep(t, { parts: [part], ...short })).outcome).toBe(outcome);
    }
    expect(asked.slice(0, 3)).toEqual([one, two, other]);
    expect(await placesOf(t, [one, two, other])).toEqual([BEHIND, BEHIND, AT]);
  });

  it('sweep time 6: forgetting that runs out of time moves nobody', async () => {
    const t = await sweepTenant();
    const gone = await leaver(t, { goneSince: daysAgo(31), sweptAt: daysAgo(3), things: ['a'] });
    await seedUsers(t, [t.member], { sweptAt: daysAgo(2) });
    const whole = thingsPart(1);
    const part = thingsPart(1, {
      forget: async (tx, who) => {
        await pause(short.budgetMs);
        return whole.forget(tx, who);
      },
    });
    quietly();
    expect((await runSweep(t, { parts: [part], ...short })).outcome).toBe('failed');
    expect(await didOf(t)).toEqual(['forget']);
    expect(await placesOf(t, [gone, t.member])).toEqual([
      daysAgo(3).toISOString(),
      daysAgo(2).toISOString(),
    ]);
  });
});

describe('killed, and twice', () => {
  /** One user of each kind, with the changes one after another: 9 in all. */
  async function everyKind() {
    const t = await sweepTenant();
    const left = await leaver(t, { things: ['a'] });
    const gone = await leaver(t, { goneSince: daysAgo(31), things: ['a', 'b', 'c'] });
    const [back, stays] = (await addMembers(t, 2)) as [string, string];
    await seedUsers(t, [back], { goneSince: daysAgo(3), things: ['a'] });
    await seedUsers(t, [stays], { things: ['kept', 'lost', 'lost', 'lost'] });
    const names = { left, gone, back, stays };
    const end = async () => {
      const state = await stateOf(t);
      const named = Object.entries(names).map(([name, id]) => [name, state[id] ?? 'no row']);
      expect(Object.keys(state).every((id) => Object.values(names).includes(id))).toBe(true);
      return Object.fromEntries(named);
    };
    return { t, end };
  }
  const parts = [thingsPart(2)];
  const UNDISTURBED = {
    left: { goneSince: AT, sweptAt: AT, things: ['a'] },
    gone: 'no row',
    back: { goneSince: null, sweptAt: AT, things: ['a'] },
    stays: { goneSince: null, sweptAt: AT, things: ['kept'] },
  };
  // left: mark. gone: two batches, an empty one, the last. back: mark and an empty batch of its
  // part. stays: two batches. Then the stamp.
  const CHANGES = 10;

  it('sweep: undisturbed, one run makes every change, each with its row and event and no user', async () => {
    const { t, end } = await everyKind();
    expect(await runSweep(t, { parts })).toMatchObject({ outcome: 'done', commits: CHANGES });
    expect(await end()).toEqual(UNDISTURBED);
    const rows = await auditOf(t);
    expect((await didOf(t)).sort()).toEqual(
      [...Array(3).fill('delete'), ...Array(4).fill('forget'), 'mark', 'mark', 'stamp'].sort(),
    );
    const ids = Object.keys(await stateOf(t));
    for (const row of rows) {
      expect(row).toMatchObject({ object_kind: 'personal', object_id: 'sweep' });
      expect(row).toMatchObject({ actor_user_id: null, actor_staff_id: null });
      expect(Object.keys(row.detail as object)).toEqual(['did']);
      for (const id of ids) expect(JSON.stringify(row)).not.toContain(id);
    }
    expect(await eventsOf(t)).toEqual(rows.map(() => ({ topic: 'personal.swept', payload: {} })));
    expect(await feedOf(t)).toEqual([]);
  });

  it.each(Array.from({ length: CHANGES }, (_, i) => i + 1))(
    'sweep: killed after change %i and run again, it ends as an undisturbed run',
    async (killAfter) => {
      const { t, end } = await everyKind();
      quietly();
      const killed = await runSweep(t, { parts, killAfter });
      expect(killed).toMatchObject({ outcome: 'failed', commits: killAfter });
      const again = await runSweep(t, { parts });
      expect(again.outcome).toBe('done');
      expect(await end()).toEqual(UNDISTURBED);
    },
  );

  it('sweep: two runs at once, and three, end as one', async () => {
    for (const count of [2, 3]) {
      const { t, end } = await everyKind();
      const runs = Array.from({ length: count }, () => contextOf(t));
      await Promise.all(runs.map(({ ctx }) => sweepRun(ctx, { now: NOW, parts })));
      expect(await end()).toEqual(UNDISTURBED);
    }
  });
});

describe('the job personal.sweep', () => {
  beforeAll(() => registerServerJobs());
  afterAll(async () => {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.schedules where name = $1', [PERSONAL_SWEEP_JOB]),
    );
  });

  /** Makes the schedule due, runs it for `t` alone, then the jobs of the tenant that are queued. */
  async function scheduled(t: SweepTenant): Promise<{ outcomes: string[]; waiting: number }> {
    await syncSchedules(queue, { scheduleNames: [PERSONAL_SWEEP_JOB] });
    await withConn('dispatch', 'tenant', (c) =>
      c.query(
        `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
        [PERSONAL_SWEEP_JOB],
      ),
    );
    const only = { tenantIds: [t.tenantId], scheduleNames: [PERSONAL_SWEEP_JOB] };
    expect(await runSchedules(queue, only)).toMatchObject({ claimed: 1, sent: 1 });
    const outcomes: string[] = [];
    for (const job of await queue.fetch('bulk', { batchSize: 10, tenantIds: [t.tenantId] })) {
      expect(job.data).toMatchObject({ job: PERSONAL_SWEEP_JOB, ref: null });
      outcomes.push(await runJob(job, { queue }));
    }
    // A continuation would come up within its second.
    await pause(1500);
    const rest = await queue.fetch('bulk', { batchSize: 10, tenantIds: [t.tenantId] });
    return { outcomes, waiting: rest.length };
  }

  it('sweep: the job is defined once, on queue bulk with feature core, and scheduled daily', () => {
    registerPersonalSweepJob();
    const schedules = registeredSchedules().filter((s) => s.name === PERSONAL_SWEEP_JOB);
    expect(schedules).toHaveLength(1);
    expect(schedules[0]?.everySeconds).toBe(86_400);
    expect(schedules[0]?.job).toMatchObject({ queue: 'bulk', feature: 'core' });
    // Nothing starts it but its schedule: no topic of the product, only its own name's.
    expect(subscribersOf('personal.swept')).toEqual([]);
    expect(subscribersOf('personal.changed')).toEqual([]);
  });

  it('sweep: the job runs for a tenant without any feature of the layer', async () => {
    const t = await sweepTenant({ plan: await seedPlan(['core']) });
    const gone = await leaver(t, { goneSince: new Date(Date.now() - 31 * 24 * HOUR) });
    await writeThings(t, t.member, ['kept']);
    quietly();
    expect(await scheduled(t)).toEqual({ outcomes: ['done'], waiting: 0 });
    const state = await stateOf(t);
    expect(state[gone]).toBeUndefined();
    expect(state[t.member]).toMatchObject({ goneSince: null, sweptAt: expect.any(String) });
  });

  it('sweep: a tenant that is not set up ends after one run, `done`, unstamped, with nothing queued', async () => {
    const t = await sweepTenant({ setUp: false });
    await writeThings(t, t.member, ['kept']);
    const before = await stateOf(t);
    quietly();
    expect(await scheduled(t)).toEqual({ outcomes: ['done'], waiting: 0 });
    expect(await stateOf(t)).toEqual(before);
    expect(before[t.member]?.sweptAt).toBeNull();
    expect(await auditOf(t)).toEqual([]);
    // Nor does a part get to judge by an access that holds nothing.
    const { part, asked } = askedPart();
    expect(await runSweep(t, { parts: [part] })).toMatchObject({ outcome: 'done', commits: 0 });
    expect(asked).toEqual([]);
  });
});
