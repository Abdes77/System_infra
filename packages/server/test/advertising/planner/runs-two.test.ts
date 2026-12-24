// The store of the planner's runs with more than one worker, and with a worker that is killed
// (TADAS10a; autobuild/SPEC.md Q41.1423): who gets a run, what a worker that lost its lease can
// still write, two that open at once, and a stop before and after every commit of a whole run.
import { type Actor, getTenantDb, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import {
  type Also,
  countAsk,
  endRun,
  type Held,
  lastRun,
  openRun,
  type RunRow,
  storeStage,
  takeRun,
  waitRun,
  wakeRun,
} from '../../../src/advertising/planner/runs.ts';
import { patchPlannerState, readPlannerState } from '../../../src/advertising/planner/state.ts';

const at = (seconds: number) =>
  new Date(Date.parse('2026-12-10T08:00:00Z') + seconds * 1_000).toISOString();
const actor: Actor = { userId: null, staffId: null, requestId: 'planner-two-test' };

const newDb = async () => getTenantDb((await createTestTenant()).tenantId);
const open = (db: TenantDb, now = at(0), causeMark: string | null = null) =>
  openRun(db, actor, { cause: 'start', causeMark, stage: 'gather', now });
async function taken(db: TenantDb, now: string): Promise<Held & { run: RunRow }> {
  const got = await takeRun(db, actor, { now });
  if (got === null) throw new Error('the run was not given');
  return { run: got.run, runId: got.run.id, leaseId: got.leaseId };
}
const store = (db: TenantDb, held: Held, stage: string, now: string) =>
  storeStage(db, actor, { ...held, stage, work: { by: stage }, now });

describe('two workers', () => {
  it('twenty take one run: one gets it', async () => {
    const db = await newDb();
    await open(db);
    const takes = Array.from({ length: 20 }, () => takeRun(db, actor, { now: at(1) }));
    const given = (await Promise.all(takes)).filter((got) => got !== null);
    expect(given).toHaveLength(1);
    expect(await lastRun(db)).toMatchObject({ attempt: 1, leaseId: given[0]?.leaseId });
  });

  it('a worker that comes back after another stored overwrites nothing', async () => {
    const db = await newDb();
    await open(db);
    const first = await taken(db, at(0));
    const second = await taken(db, at(60));
    expect(await store(db, first, 'mine', at(61))).toBe('lost');
    expect(await store(db, second, 'theirs', at(62))).toBe('stored');
    const stored = await lastRun(db);
    expect(await store(db, first, 'mine', at(63))).toBe('lost');
    const ended = { status: 'done', error: null, summary: {}, now: at(64) } as const;
    expect(await endRun(db, actor, { ...first, ...ended })).toBe('lost');
    expect(await countAsk(db, actor, { ...first, most: 9, now: at(65) })).toBe(false);
    expect(await lastRun(db)).toEqual(stored);
  });

  it('a worker that stores while another takes its run over: one of them, never both', async () => {
    for (let i = 0; i < 5; i++) {
      const db = await newDb();
      await open(db);
      const first = await taken(db, at(0));
      const [stored, second] = await Promise.all([
        store(db, first, 'texts', at(60)),
        taken(db, at(60)),
      ]);
      const run = (await lastRun(db)) as RunRow;
      expect(run.leaseId).toBe(second.leaseId);
      expect(run).toMatchObject(
        stored === 'stored' ? { stage: 'texts', attempt: 1 } : { stage: 'gather', attempt: 2 },
      );
      expect(second.run).toEqual(run);
    }
  });

  it('several open at once: one run, and `also` of each', async () => {
    const db = await newDb();
    const seen: [string, boolean][] = [];
    const opens = [1, 2, 3, 4].map((n) =>
      openRun(db, actor, {
        ...{ cause: 'start', causeMark: newId(), stage: 'gather', now: at(n) },
        also: async (tx, run, opened) => {
          await patchPlannerState(tx, (old) => ({ pending: [...old.pending, n] }), at(n));
          seen.push([run.id, opened]);
        },
      }),
    );
    const answers = await Promise.all(opens);
    expect(new Set(answers.map((a) => a.run.id)).size).toBe(1);
    expect(answers.filter((a) => a.opened)).toHaveLength(1);
    expect(seen.map(([id]) => id)).toEqual(answers.map((a) => a.run.id));
    expect(seen.filter(([, opened]) => opened)).toHaveLength(1);
    expect([...(await readPlannerState(db)).pending].sort()).toEqual([1, 2, 3, 4]);
  });

  it('one opens while another ends the run: the ended one is not written', async () => {
    const db = await newDb();
    await open(db);
    const held = await taken(db, at(0));
    const end = { ...held, status: 'done', error: null, summary: {}, now: at(1) } as const;
    const [ended, next] = await Promise.all([endRun(db, actor, end), open(db, at(1))]);
    expect(ended).toBe('stored');
    expect(next.opened).toBe(next.run.id !== held.runId);
    expect(await lastRun(db)).toMatchObject({
      id: next.run.id,
      status: next.opened ? 'open' : 'done',
    });
  });

  it('two entries end one wait: one of them', async () => {
    const db = await newDb();
    await open(db);
    const held = await taken(db, at(0));
    await waitRun(db, actor, { ...held, waitingFor: 'rates', until: null, now: at(1) });
    const marks = [newId(), newId()];
    const wake = (mark: string) => wakeRun(db, actor, { waitingFor: 'rates', mark, now: at(2) });
    const woke = await Promise.all(marks.map(wake));
    expect([...woke].sort()).toEqual([false, true]);
    expect((await lastRun(db))?.wokenBy).toBe(marks[woke.indexOf(true)]);
  });

  it('requests counted at once stay at the most', async () => {
    const db = await newDb();
    await open(db);
    const held = await taken(db, at(0));
    const asks = Array.from({ length: 6 }, () =>
      countAsk(db, actor, { ...held, most: 3, now: at(1) }),
    );
    expect((await Promise.all(asks)).filter(Boolean)).toHaveLength(3);
    expect((await lastRun(db))?.asks).toBe(3);
  });
});

class Killed extends Error {}

/**
 * A worker that is killed at its commit number `kill`: `before` throws when the audit row is
 * written, after every other write of the change; `after` throws once the change is committed.
 */
function killable(kill: number, when: 'before' | 'after') {
  let commits = 0;
  return async <T>(change: (actor: Actor) => Promise<T>): Promise<T> => {
    const now = ++commits === kill;
    const dying: Actor = {
      ...{ userId: null, staffId: null },
      get requestId(): string {
        if (now && when === 'before') throw new Killed();
        return 'planner-two-test';
      },
    };
    const result = await change(dying);
    if (now && when === 'after') throw new Killed();
    return result;
  };
}

/** Commits of the run below: open, two times take, ask and store, then take and end. */
const COMMITS = 9;
const REQUESTS = 2;
const kills = Array.from({ length: COMMITS }, (_, i) => i + 1).flatMap((kill) => [
  { kill, when: 'before' as const },
  { kill, when: 'after' as const },
]);

describe('a kill at every commit', () => {
  const answersOf = (work: JsonObject) => Number(work.answers ?? 0);

  /** Works on the cause `mark` until its entry is gone, one slice after another from `now` on. */
  async function work(
    db: TenantDb,
    mark: string,
    commit: ReturnType<typeof killable>,
    clock: { now: number },
  ): Promise<void> {
    while ((await readPlannerState(db)).pending.length > 0) {
      const now = at(++clock.now);
      await commit((a) => openRun(db, a, { cause: 'start', causeMark: mark, stage: 'ask', now }));
      for (;;) {
        const got = await commit((a) => takeRun(db, a, { now: at(++clock.now) }));
        if (got === null) throw new Error('the run was not given');
        const held = { runId: got.run.id, leaseId: got.leaseId, now: at(++clock.now) };
        const answers = answersOf(got.run.work);
        const remember =
          (ended: boolean): Also =>
          async (tx, run) => {
            const last = { answers: answersOf(run.work) };
            await patchPlannerState(tx, () => ({ last, ...(ended ? { pending: [] } : {}) }), now);
          };
        if (answers === REQUESTS) {
          const end = { status: 'done', error: null, summary: { answers } } as const;
          await commit((a) => endRun(db, a, { ...held, ...end, also: remember(true) }));
          return;
        }
        expect(await commit((a) => countAsk(db, a, { ...held, most: 9 }))).toBe(true);
        const next = { stage: 'ask', work: { answers: answers + 1 }, also: remember(false) };
        await commit((a) => storeStage(db, a, { ...held, ...next }));
      }
    }
  }

  /** The run and what outlives it say the same, whatever was cut off. */
  async function agree(db: TenantDb): Promise<RunRow | null> {
    const [run, state] = [await lastRun(db), await readPlannerState(db)];
    expect(state.pending).toHaveLength(run === null || run.status === 'open' ? 1 : 0);
    const answers = answersOf(run?.work ?? {});
    expect(answersOf(state.last)).toBe(answers);
    expect((run?.asks ?? 0) - answers).toBeGreaterThanOrEqual(0);
    expect((run?.asks ?? 0) - answers).toBeLessThanOrEqual(1);
    return run;
  }

  it.each(kills)('killed $when commit $kill, the run goes on', async ({ kill, when }) => {
    const db = await newDb();
    const mark = newId();
    // The entry of the cause, as TADAS10c puts it there.
    await openRun(db, actor, {
      ...{ cause: 'other', causeMark: null, stage: 'x', now: at(0) },
      also: async (tx) => {
        await patchPlannerState(tx, () => ({ pending: [{ id: mark }] }), at(0));
      },
    });
    const other = await taken(db, at(0));
    await endRun(db, actor, { ...other, status: 'done', error: null, summary: {}, now: at(0) });

    const clock = { now: 0 };
    await expect(work(db, mark, killable(kill, when), clock)).rejects.toBeInstanceOf(Killed);
    const cut = await lastRun(db);
    if (cut?.id !== other.runId) await agree(db);

    // Another worker, once the lease of the killed one ran out.
    clock.now += 61;
    await work(db, mark, killable(0, 'before'), clock);
    const run = await agree(db);
    expect(run).toMatchObject({ status: 'done', causeMark: mark, work: { answers: REQUESTS } });
    const [count] = await db.read((tx) =>
      tx.query('select count(*)::int as n from tenant.ads_briefs where tenant_id = $1', [
        tx.tenantId,
      ]),
    );
    expect(count).toEqual({ n: 2 });
  });
});
