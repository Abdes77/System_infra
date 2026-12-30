// TS10BS22: the window in which a type changes its home (docs/design/part-33.md 2.10): no save is lost,
// readers notice nothing, and whatever goes wrong leaves the type `ready`. On the target `moved`
// (support.ts). The writers are the store's own calls beside the window; a stop is a commit that
// throws, and every later one of that run with it.
import { commitChange, type OutboxEvent, type TenantDb, TransactionTimeoutError } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkSlice,
  countSlice,
  keepReady,
  type MoveContext,
  type RecordRow,
  type RecordTypeDef,
  RecordTypeMovingError,
  resetStaleWindow,
  runWindow,
  startCheck,
  type WindowOptions,
  type WindowResult,
} from '../../src/index.ts';
import {
  TYPE_MOVE_COUNTS_FRESH_MS,
  TYPE_MOVE_STALE_MS,
  TYPE_MOVE_WINDOW_ROOM_MS,
  TYPE_MOVE_WINDOW_ROWS,
} from '../../src/move/constants.ts';
import { write } from './sql-support.ts';
import {
  asMigrator,
  cleanUpAfterAll,
  contextOf,
  copyWhole,
  expectSame,
  flushCommits,
  jsonType,
  Killed,
  named,
  newTenant,
  notesOf,
  placementOf,
  planTable,
  runPhase,
  runStage,
  SHARED,
  seed,
  storeOf,
  tracesOf,
  untilReady,
  vals,
} from './support.ts';

cleanUpAfterAll();
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------- helpers ----------

interface Ready {
  db: TenantDb;
  type: RecordTypeDef;
  table: string;
  ctx: MoveContext;
  ids: string[];
}
const itemType = () => jsonType('item', [['name', 'text']]);

/** A type of `n` records that is `ready` and counted. */
async function ready(n: number): Promise<Ready> {
  const db = await newTenant();
  const type = itemType();
  const ids = (await seed(db, type, named(type, n, 'name'))).map((r) => r.id).sort();
  const table = await planTable(db, type);
  const ctx = contextOf(db, type);
  await copyWhole(ctx);
  for (const stage of [startCheck, checkSlice]) await runStage(ctx, stage);
  await untilReady(ctx);
  await runStage(ctx, countSlice);
  return { db, type, table, ctx, ids };
}
const idAt = (at: Ready, i: number) => at.ids[i] as string;
const stateOf = async (at: Ready) => (await placementOf(at.db, at.type)).state;
/** The names of the changes of the move that wrote something, from the window on. */
const changesOf = async (at: Ready) => {
  const names = (await tracesOf(at.db, at.type)).audit.map((a) => a.action.split('.')[1]);
  return names.slice(names.indexOf('openWindow'));
};

/** A run with time enough. */
const ROOM: WindowOptions = { remainingMs: () => 20_000 };

/** Runs a window; what it waits for is done as the jobs do it, until it is opened. At most 60 s. */
async function untilOpened(
  at: Ready,
  ctx = at.ctx,
  opts: WindowOptions = ROOM,
): Promise<WindowResult> {
  const end = Date.now() + 60_000;
  for (;;) {
    const result = await runWindow(ctx, opts);
    if (result.outcome !== 'not_ready') return result;
    if (Date.now() > end) throw new Error(`no window: ${result.reason}`);
    if (result.reason === 'notes') await runStage(at.ctx, keepReady);
    else if (result.reason === 'counts') await runStage(at.ctx, countSlice);
    else if (result.reason === 'vacuum') await vacuumed(at);
    else if (result.reason !== 'fence') throw new Error(`no window: ${result.reason}`);
  }
}
async function vacuumed(at: Ready): Promise<void> {
  await flushCommits(at.db);
  expect((await runPhase(at.db)).failed).toEqual([]);
}

/** Commits as `ctx` does, with something before and after each change; the action without its kind. */
const around =
  (
    db: TenantDb,
    before: (name: string) => unknown,
    after: (name: string) => unknown = () => {},
  ): MoveContext['commit'] =>
  async (change) => {
    const name = change.action.split('.')[1] as string;
    await before(name);
    try {
      return await commitChange(db, change);
    } finally {
      await after(name);
    }
  };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Saves the record at `i` with a new name. */
async function save(at: Ready, i: number, name = 'saved'): Promise<RecordRow> {
  const store = storeOf(at.db, [at.type]);
  const row = await store.get(at.type.id, idAt(at, i));
  return store.update(at.type.id, idAt(at, i), {
    expectedVersion: row?.version as number,
    values: vals(at.type, { name }),
  });
}

/** While `run` runs, the generated table gives the record another version whatever is written. */
async function spoiled(at: Ready, id: string, run: () => Promise<void>): Promise<void> {
  const fn = `tenant."spoil_${at.table.slice(5, 25)}"`;
  await asMigrator(at.db, async (c) => {
    await c.query(`create function ${fn}() returns trigger language plpgsql as
      $f$ begin new.version := 77; return new; end $f$`);
    await c.query(`create trigger spoil before insert or update on tenant."${at.table}"
      for each row when (new.id = '${id}') execute function ${fn}()`);
  });
  try {
    await run();
  } finally {
    await asMigrator(at.db, (c) => c.query(`drop function ${fn}() cascade`));
  }
}

const LOCK_KEY = `hashtextextended('erp.records:' || $1::uuid::text, 0)`;

// ---------- saves ----------

interface Save {
  began: number;
  ended: number;
  refused: boolean;
}
/** Twelve people who save without a pause, each some records of their own, until `stop`. */
function writers(at: Ready) {
  const store = storeOf(at.db, [at.type]);
  /** The last answer of the store for each record; null for a removed one. */
  const last = new Map<string, RecordRow | null>();
  const saves: Save[] = [];
  let running = true;
  const one = async (n: number) => {
    const own = at.ids.filter((_, i) => i % 12 === n).slice(0, 20);
    for (let i = 0; running; i += 1) {
      const began = performance.now();
      const values = vals(at.type, { name: `writer ${n}, save ${i}` });
      const id = own[i % own.length] as string;
      try {
        if (i % 7 === 3) {
          const made = await store.create(at.type.id, { values });
          last.set(made.id, made);
          own.push(made.id);
        } else {
          const known = last.get(id) ?? (await store.get(at.type.id, id));
          const expectedVersion = (known as RecordRow).version;
          if (i % 11 === 5) {
            await store.remove(at.type.id, id, { expectedVersion });
            last.set(id, null);
            own.splice(i % own.length, 1);
          } else {
            last.set(id, await store.update(at.type.id, id, { expectedVersion, values }));
          }
        }
        saves.push({ began, ended: performance.now(), refused: false });
      } catch (error) {
        if (!(error instanceof RecordTypeMovingError)) throw error;
        saves.push({ began, ended: performance.now(), refused: true });
        await sleep(5);
      }
    }
  };
  const all = Promise.all(Array.from({ length: 12 }, (_, n) => one(n)));
  // Awaited in `stop`; a failure before it is no unhandled one.
  all.catch(() => {});
  return {
    last,
    saves,
    stop: async () => {
      running = false;
      await all;
    },
  };
}

describe('saves', () => {
  it('no save is lost: after moved every record equals the last answer of the store', async () => {
    const at = await ready(1_000);
    const people = writers(at);
    let result: WindowResult;
    let before: number;
    try {
      await sleep(2_000);
      before = people.saves.length;
      result = await untilOpened(at);
      await sleep(1_000);
    } finally {
      await people.stop();
    }
    expect(result.outcome).toBe('moved');
    expect(before).toBeGreaterThan(100);
    expect(people.saves.slice(before).some((s) => s.refused)).toBe(true);
    // Saves went on in the new table.
    expect(people.saves.at(-1)?.refused).toBe(false);

    const store = storeOf(at.db, [at.type]);
    for (const [id, answer] of people.last) expect(await store.get(at.type.id, id)).toEqual(answer);
    const made = [...people.last.keys()].filter((id) => !at.ids.includes(id));
    const removed = [...people.last.values()].filter((r) => r === null).length;
    const { groups } = await store.totals({ typeId: at.type.id, measures: [{ fn: 'count' }] });
    expect(groups[0]?.values[0]).toBe(at.ids.length + made.length - removed);
    // Those nobody touched are there as they were.
    const untouched = at.ids.filter((id) => !people.last.has(id));
    expect(untouched.length).toBeGreaterThan(0);
    for (let i = 0; i < untouched.length; i += 100) {
      const rows = await store.getMany(at.type.id, untouched.slice(i, i + 100));
      expect(rows.map((r) => r.version)).toEqual(untouched.slice(i, i + 100).map(() => 1));
    }
  }, 180_000);

  it('saves are refused only between the two changes', async () => {
    const at = await ready(600);
    const seen: Record<string, number> = {};
    const commit = around(
      at.db,
      async (name) => {
        seen[`${name} begins`] = performance.now();
        if (name === 'windowCheck') await sleep(200);
      },
      (name) => {
        seen[`${name} ended`] = performance.now();
      },
    );
    const people = writers(at);
    try {
      await sleep(300);
      const result = await untilOpened(at, { ...at.ctx, commit });
      expect(result.outcome).toBe('moved');
      await sleep(500);
    } finally {
      await people.stop();
    }
    const refused = people.saves.filter((s) => s.refused);
    expect(refused.length).toBeGreaterThan(0);
    for (const s of refused) {
      expect(s.ended).toBeGreaterThan(seen['openWindow begins'] as number);
      expect(s.began).toBeLessThan(seen['moved ended'] as number);
    }
    // And between the two not one gets through.
    const inside = people.saves.filter(
      (s) =>
        s.began > (seen['openWindow ended'] as number) &&
        s.ended < (seen['moved begins'] as number),
    );
    expect(inside.length).toBeGreaterThan(0);
    expect(inside.filter((s) => !s.refused)).toEqual([]);
    expect(
      people.saves.filter((s) => s.began > (seen['moved ended'] as number)).length,
    ).toBeGreaterThan(0);
  }, 120_000);

  it('a bulk write before the window delays it and does not fail the move', async () => {
    const at = await ready(100);
    await runStage(at.ctx, keepReady);
    await seed(at.db, at.type, named(at.type, TYPE_MOVE_WINDOW_ROWS + 1_000, 'name'));
    const before = await placementOf(at.db, at.type);
    expect(await runWindow(at.ctx, ROOM)).toMatchObject({ outcome: 'not_ready', reason: 'notes' });
    expect(await placementOf(at.db, at.type)).toEqual(before);
    await save(at, 0);
    expect((await untilOpened(at)).outcome).toBe('moved');
    expect(await placementOf(at.db, at.type)).toMatchObject({
      failed_windows: 0,
      last_error: null,
    });
    await expectSame(at.db, at.type, at.table, 6_100);
  }, 180_000);
});

// ---------- readers ----------

it('readers during the switch never miss a record or see one twice', async () => {
  const at = await ready(400);
  for (let i = 0; i < 20; i += 1) await save(at, i, `changed ${i}`);
  const store = storeOf(at.db, [at.type]);
  let running = true;
  const states = new Set<string>();
  const walk = async () => {
    for (let last = false; !last; ) {
      last = !running;
      const ids: string[] = [];
      let cursor: string | undefined;
      do {
        const page = await store.list({ typeId: at.type.id, limit: 50, cursor });
        ids.push(...page.rows.map((r) => r.id));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      expect(ids).toHaveLength(400);
      expect(ids.sort()).toEqual(at.ids);
    }
  };
  const count = async () => {
    for (let last = false; !last; ) {
      last = !running;
      const { groups } = await store.totals({ typeId: at.type.id, measures: [{ fn: 'count' }] });
      expect(groups[0]?.values[0]).toBe(400);
      const row = await store.get(at.type.id, idAt(at, 7));
      expect(row).toMatchObject({ version: 2, values: vals(at.type, { name: 'changed 7' }) });
      states.add(await at.db.read(async (tx) => tx.storage.types[at.type.id]?.state ?? 'none'));
    }
  };
  // Each step takes a little longer, so that many readers begin and end in between.
  const commit = around(at.db, () => sleep(150));
  const window = untilOpened(at, { ...at.ctx, commit }).finally(() => {
    running = false;
  });
  await Promise.all([window, walk(), walk(), walk(), count(), count()]);
  expect((await window).outcome).toBe('moved');
  expect([...states].sort()).toEqual(['moved', 'ready', 'switching']);
}, 120_000);

// ---------- a window that is abandoned ----------

describe('an abandoned window', () => {
  it('a difference that stays abandons the window and saves work again', async () => {
    const at = await ready(5);
    await save(at, 3);
    const before = await placementOf(at.db, at.type);
    const lines = vi.spyOn(console, 'log').mockImplementation(() => {});
    await spoiled(at, idAt(at, 3), async () => {
      const result = await untilOpened(at);
      expect(result).toMatchObject({ outcome: 'abandoned', reason: 'difference' });
      expect(result.windowMs).toBeGreaterThan(0);
    });
    const after = await placementOf(at.db, at.type);
    // The confirmation was given after `ready_at`, so it is good for the next try.
    expect(after).toMatchObject({
      state: 'ready',
      failed_windows: 1,
      last_error: null,
      ready_at: before.ready_at,
      progress: { verifiedSeq: before.progress.verifiedSeq },
    });
    expect(await changesOf(at)).toEqual([
      'openWindow',
      'windowCopy',
      'windowRepair',
      'windowRepair',
      'windowRepair',
      'abandonWindow',
    ]);
    const line = lines.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith('typemove.'));
    expect(line).toMatch(/^typemove\.window_abandoned \{/);
    expect(JSON.parse(line?.slice('typemove.window_abandoned '.length) as string)).toMatchObject({
      tenantId: at.db.tenantId,
      typeId: at.type.id,
      reason: 'difference',
      failedWindows: 1,
      state: 'ready',
    });
    expect((await save(at, 3, 'again')).version).toBe(3);
    expect((await untilOpened(at)).outcome).toBe('moved');
    expect((await placementOf(at.db, at.type)).failed_windows).toBe(0);
    await expectSame(at.db, at.type, at.table, 5);
  }, 120_000);

  it('the third abandoned window fails the move', async () => {
    const at = await ready(5);
    await save(at, 3);
    await spoiled(at, idAt(at, 3), async () => {
      const outcomes: string[] = [];
      for (let i = 0; i < 3; i += 1) outcomes.push((await untilOpened(at)).outcome);
      expect(outcomes).toEqual(['abandoned', 'abandoned', 'failed']);
    });
    expect(await placementOf(at.db, at.type)).toMatchObject({
      state: 'failed',
      failed_windows: 3,
      last_error: { code: 'check_failed', recordId: idAt(at, 3) },
    });
    // The record is in `last_error` alone: members can read the audit rows and the events.
    expect(JSON.stringify(await tracesOf(at.db, at.type))).not.toContain(idAt(at, 3));
    expect((await save(at, 3, 'again')).version).toBe(3);
    expect(await runWindow(at.ctx, ROOM)).toMatchObject({ outcome: 'not_ready', reason: 'state' });
  }, 120_000);

  it('an error of the database abandons it, and its text is not in the log', async () => {
    const at = await ready(5);
    await save(at, 2);
    const lines = vi.spyOn(console, 'log').mockImplementation(() => {});
    const commit = around(at.db, (name) => {
      if (name === 'windowCheck') throw Object.assign(new Error('secret'), { code: '22P02' });
    });
    const result = await untilOpened(at, { ...at.ctx, commit });
    expect(result).toMatchObject({ outcome: 'abandoned', reason: 'error' });
    const text = lines.mock.calls.flat().join('\n');
    expect(text).toContain('"error":"22P02"');
    expect(text).not.toContain('secret');
    expect((await save(at, 2)).version).toBe(3);
  }, 60_000);

  it('a window that takes too long is abandoned', async () => {
    const at = await ready(5);
    await save(at, 1);
    // Its own six seconds, looked at between two statements of one change too.
    const slow = around(at.db, (name) => (name === 'windowCheck' ? sleep(6_000) : undefined));
    const long = await untilOpened(at, { ...at.ctx, commit: slow });
    expect(long).toMatchObject({ outcome: 'abandoned', reason: 'time' });
    expect(long.windowMs).toBeGreaterThanOrEqual(6_000);
    expect((await save(at, 1)).version).toBe(3);

    // The run ends sooner than that: a second before it is cut.
    for (const [name, outcome] of [
      ['windowCopy', 'abandoned'],
      ['moved', 'failed'],
    ] as const) {
      let left = 20_000;
      const commit = around(at.db, (n) => {
        if (n === name) left = 1_000;
      });
      const result = await untilOpened(at, { ...at.ctx, commit }, { remainingMs: () => left });
      expect(result).toMatchObject({ outcome, reason: 'time' });
      expect((await save(at, 1)).version).toBeGreaterThan(3);
    }
    expect(await placementOf(at.db, at.type)).toMatchObject({
      state: 'failed',
      failed_windows: 3,
      last_error: { code: 'window_timeout' },
    });
  }, 120_000);

  it('a statement that the limits of the database end is a matter of time, not of a difference', async () => {
    const limits = { TENANT_STATEMENT_TIMEOUT_MS: '57014', TENANT_TX_LIMIT_MS: null };
    for (const [limit, sqlState] of Object.entries(limits)) {
      const at = await ready(3);
      await save(at, 1);
      await asMigrator(at.db, (c) =>
        c.query(
          'update tenant.record_type_placements set failed_windows = 2 where type_id = $1::uuid',
          [at.type.id],
        ),
      );
      let ended: unknown;
      const commit: MoveContext['commit'] = async (change) => {
        if (change.action !== 'recordTypeMoves.windowCheck') return commitChange(at.db, change);
        vi.stubEnv(limit, '300');
        try {
          return await commitChange(at.db, {
            ...change,
            apply: async (tx) => {
              await tx.query('select pg_sleep(2)');
              return change.apply(tx);
            },
          });
        } catch (error) {
          ended = error;
          throw error;
        } finally {
          vi.unstubAllEnvs();
        }
      };
      const result = await untilOpened(at, { ...at.ctx, commit });
      if (sqlState) expect(ended, limit).toMatchObject({ code: sqlState });
      else expect(ended, limit).toBeInstanceOf(TransactionTimeoutError);
      expect(result, limit).toMatchObject({ outcome: 'failed', reason: 'time' });
      expect((await placementOf(at.db, at.type)).last_error).toEqual({ code: 'window_timeout' });
    }
  }, 60_000);
});

// ---------- a run that dies, and two runs ----------

describe('stops and other runs', () => {
  it('killed after the first change, the next run puts the type back within the stale time', async () => {
    const at = await ready(5);
    const later = (ms: number, startedAt: string) =>
      contextOf(at.db, at.type, { now: () => new Date(Date.parse(startedAt) + ms) });
    const kills: string[] = [];
    // Before and after each change of the window, one kill per window; the last one ends `moved`.
    for (let stop = 1; (await stateOf(at)) !== 'moved'; stop += 1) {
      if (stop > 40) throw new Error('the window does not end');
      await save(at, stop % 5, `before ${stop}`);
      await asMigrator(at.db, (c) =>
        c.query(
          'update tenant.record_type_placements set failed_windows = 0 where type_id = $1::uuid',
          [at.type.id],
        ),
      );
      let met = 0;
      let dead = false;
      const meet = (name: string) => {
        if (!dead && ++met !== stop) return;
        if (!dead) kills.push(`${name} ${met % 2 === 1 ? 'before' : 'after'}`);
        dead = true;
        throw new Killed();
      };
      const events: OutboxEvent[] = [
        { topic: 'typeMoveTest.next', payload: { stop }, availableAt: new Date('2030-01-01') },
      ];
      const commit = around(at.db, meet, async (name) => {
        // A difference behind the back of the window: it is found and repaired once.
        if (name === 'windowCopy') {
          await asMigrator(at.db, (c) =>
            c.query(`update tenant."${at.table}" set version = 99 where id = $1::uuid`, [
              idAt(at, stop % 5),
            ]),
          );
        }
        meet(name);
      });
      const ctx = { ...at.ctx, commit };
      // What the window waits for does not count as a step.
      const opened = async (): Promise<unknown> => {
        for (;;) {
          const result = await runWindow(ctx, { ...ROOM, events });
          if (result.outcome !== 'not_ready') return result;
          met = 0;
          await vacuumed(at);
        }
      };
      await expect(opened()).rejects.toBeInstanceOf(Killed);

      const left = await placementOf(at.db, at.type);
      const queued = await asMigrator(at.db, (c) =>
        c.query(
          `select o.id from (select * from tenant.outbox union all select * from tenant.outbox_v2) o
            where o.topic = 'typeMoveTest.next' and o.payload->>'stop' = $1::text`,
          [String(stop)],
        ),
      );
      if (left.state === 'ready') {
        expect(queued).toHaveLength(0);
        continue;
      }
      // The switch and the event for the next run are one change.
      expect(queued).toHaveLength(1);
      if (left.state === 'moved') continue;
      expect(left.state).toBe('switching');
      await expect(save(at, 0)).rejects.toBeInstanceOf(RecordTypeMovingError);
      const started = left.switch_started_at as string;
      expect(await resetStaleWindow(later(TYPE_MOVE_STALE_MS - 1, started))).toBe(false);
      expect(await stateOf(at)).toBe('switching');
      expect(await resetStaleWindow(later(TYPE_MOVE_STALE_MS + 1, started))).toBe(true);
      expect(await placementOf(at.db, at.type)).toMatchObject({
        state: 'ready',
        failed_windows: 1,
        ready_at: left.ready_at,
      });
      expect(await resetStaleWindow(later(TYPE_MOVE_STALE_MS + 1, started))).toBe(false);
      await save(at, 0);
    }
    expect(kills).toEqual(
      [
        'openWindow',
        'windowNotes',
        'windowCopy',
        'windowCheck',
        'windowRepair',
        'windowCheck',
        'moved',
      ].flatMap((n) => [`${n} before`, `${n} after`]),
    );
    await expectSame(at.db, at.type, at.table, 5);
  }, 180_000);

  it('the third window left by a run that died fails the move', async () => {
    const at = await ready(3);
    for (const state of ['ready', 'ready', 'failed']) {
      const commit = around(at.db, (name) => {
        if (name !== 'openWindow') throw new Killed();
      });
      await expect(untilOpened(at, { ...at.ctx, commit })).rejects.toBeInstanceOf(Killed);
      const now = () => new Date(Date.now() + TYPE_MOVE_STALE_MS + 5_000);
      expect(await resetStaleWindow({ ...at.ctx, now })).toBe(true);
      expect(await stateOf(at)).toBe(state);
    }
    expect((await placementOf(at.db, at.type)).last_error).toEqual({ code: 'window_timeout' });
  }, 60_000);

  it('a window put back cannot end as moved', async () => {
    const at = await ready(5);
    await save(at, 1);
    const now = () => new Date(Date.now() + TYPE_MOVE_STALE_MS + 5_000);
    const putBack = async () => {
      expect(await resetStaleWindow({ ...at.ctx, now })).toBe(true);
      await save(at, 4, 'in between');
    };
    for (const step of ['windowCopy', 'moved']) {
      const commit = around(at.db, (name) => (name === step ? putBack() : undefined));
      const result = await untilOpened(at, { ...at.ctx, commit });
      expect(result, step).toMatchObject({ outcome: 'abandoned', reason: 'state' });
      // Counted once, by the run that put it back.
      expect(await placementOf(at.db, at.type), step).toMatchObject({
        state: 'ready',
        failed_windows: step === 'moved' ? 2 : 1,
        moved_at: null,
      });
    }

    // Put back and opened anew by another run: that window is not this one's either.
    await asMigrator(at.db, (c) =>
      c.query('update tenant.record_type_placements set failed_windows = 0 where type_id = $1', [
        at.type.id,
      ]),
    );
    const commit = around(at.db, async (name) => {
      if (name !== 'moved') return;
      await putBack();
      await asMigrator(at.db, (c) =>
        c.query(
          `update tenant.record_type_placements
              set state = 'switching', switch_started_at = clock_timestamp() where type_id = $1`,
          [at.type.id],
        ),
      );
    });
    const result = await untilOpened(at, { ...at.ctx, commit });
    expect(result).toMatchObject({ outcome: 'abandoned', reason: 'state' });
    expect(await placementOf(at.db, at.type)).toMatchObject({
      state: 'switching',
      failed_windows: 1,
      moved_at: null,
    });
    expect(await resetStaleWindow({ ...at.ctx, now })).toBe(true);
    expect((await untilOpened(at)).outcome).toBe('moved');
    await expectSame(at.db, at.type, at.table, 5);
  }, 120_000);

  it('a last change whose answer was lost has moved the type all the same', async () => {
    const at = await ready(3);
    const commit = around(
      at.db,
      () => {},
      (name) => {
        if (name === 'moved') throw new Error('connection lost');
      },
    );
    expect(await untilOpened(at, { ...at.ctx, commit })).toMatchObject({ outcome: 'moved' });
    expect(await placementOf(at.db, at.type)).toMatchObject({ state: 'moved', failed_windows: 0 });
  }, 60_000);

  it('two windows at once: one moves, one does nothing', async () => {
    const at = await ready(50);
    for (let i = 0; i < 10; i += 1) await save(at, i);
    let results: WindowResult[] = [];
    // Two fences can keep each other from the lock for their whole two seconds.
    for (let tries = 0; tries < 20 && (await stateOf(at)) !== 'moved'; tries += 1) {
      results = await Promise.all([runWindow(at.ctx, ROOM), runWindow(at.ctx, ROOM)]);
      if (results.every((r) => r.reason === 'vacuum')) await vacuumed(at);
    }
    expect(results.map((r) => r.outcome).sort()).toEqual(['moved', 'not_ready']);
    expect(results.find((r) => r.outcome === 'not_ready')?.windowMs).toBe(0);
    expect(await changesOf(at)).toEqual(['openWindow', 'windowCopy', 'moved']);
    expect(await placementOf(at.db, at.type)).toMatchObject({ state: 'moved', failed_windows: 0 });
    await expectSame(at.db, at.type, at.table, 50);
  }, 120_000);
});

// ---------- before the window ----------

describe('before the window', () => {
  it('a fence that is not granted in time is no failed window', async () => {
    const at = await ready(3);
    // Until nothing but the fence is in the way.
    const before = await placementOf(at.db, at.type);
    const held = async (lock: string, setUp = () => {}): Promise<WindowResult> => {
      for (;;) {
        const result = await asMigrator(at.db, async (c) => {
          await c.query('begin');
          await c.query(`select ${lock}(${LOCK_KEY})`, [at.db.tenantId]);
          setUp();
          try {
            return await runWindow(at.ctx, ROOM);
          } finally {
            vi.unstubAllEnvs();
            await c.query('rollback');
          }
        });
        if (result.reason !== 'vacuum') return result;
        await vacuumed(at);
      }
    };
    // A save that goes on for long holds the lock shared.
    const none = { outcome: 'not_ready', reason: 'fence', windowMs: 0, longestLockWaitMs: 0 };
    expect(await held('pg_advisory_xact_lock_shared')).toEqual(none);
    expect(await placementOf(at.db, at.type)).toEqual(before);
    // The swap of a restore holds it alone: the window waits before its own change begins.
    const short = () => vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '700');
    expect(await held('pg_advisory_xact_lock', short)).toEqual(none);
    expect(await placementOf(at.db, at.type)).toEqual(before);
    expect((await untilOpened(at)).outcome).toBe('moved');
  }, 120_000);

  it('a switch that commits too late in the run goes back at once and is no failed window', async () => {
    const at = await ready(3);
    await save(at, 1);
    let left = 20_000;
    const commit = around(
      at.db,
      () => {},
      (name) => {
        if (name === 'openWindow') left = 2_999;
      },
    );
    let result: WindowResult;
    do {
      left = 20_000;
      result = await runWindow({ ...at.ctx, commit }, { remainingMs: () => left });
      if (result.reason === 'vacuum') await vacuumed(at);
    } while (result.reason === 'vacuum');
    expect(result).toMatchObject({ outcome: 'not_ready', reason: 'time' });
    expect(await placementOf(at.db, at.type)).toMatchObject({
      state: 'ready',
      failed_windows: 0,
      last_error: null,
    });
    expect(await changesOf(at)).toEqual(['openWindow', 'closeWindow']);
    expect((await save(at, 1)).version).toBe(3);
  }, 60_000);

  it('no window opens without its room or without fresh counts', async () => {
    const at = await ready(3);
    const before = await placementOf(at.db, at.type);
    const commit = vi.fn();
    const ctx = { ...at.ctx, commit };
    const short = { remainingMs: () => TYPE_MOVE_WINDOW_ROOM_MS - 1 };
    expect(await runWindow(ctx, short)).toMatchObject({ outcome: 'not_ready', reason: 'time' });
    const counted = Date.parse(before.progress.countedAt as string);
    const old = () => new Date(counted + TYPE_MOVE_COUNTS_FRESH_MS + 1);
    const counts = { outcome: 'not_ready', reason: 'counts' };
    expect(await runWindow({ ...ctx, now: old }, ROOM)).toMatchObject(counts);
    // No fence was asked for: no save waited.
    expect(commit).not.toHaveBeenCalled();
    expect(await placementOf(at.db, at.type)).toEqual(before);

    // Another run begins to count anew after the look.
    let result: WindowResult;
    do {
      const anew = around(at.db, () =>
        asMigrator(at.db, (c) =>
          c.query(
            `update tenant.record_type_placements set progress = progress - 'countedAt' where type_id = $1`,
            [at.type.id],
          ),
        ),
      );
      result = await runWindow({ ...at.ctx, commit: anew }, ROOM);
      if (result.reason === 'vacuum') await vacuumed(at);
    } while (result.reason === 'vacuum');
    expect(result).toMatchObject(counts);
    expect(await placementOf(at.db, at.type)).toMatchObject({ state: 'ready', failed_windows: 0 });
    expect(await changesOf(at)).not.toContain('openWindow');
  }, 60_000);

  it('a type whose table needs a vacuum gets no window, and that is seen before the fence', async () => {
    const at = await ready(300);
    await asMigrator(at.db, (c) => c.query(`update tenant."${at.table}" set version = version`));
    const before = await placementOf(at.db, at.type);
    const commit = vi.fn();
    expect(await runWindow({ ...at.ctx, commit }, ROOM)).toEqual({
      outcome: 'not_ready',
      reason: 'vacuum',
      windowMs: 0,
      longestLockWaitMs: 0,
    });
    expect(commit).not.toHaveBeenCalled();
    expect(await placementOf(at.db, at.type)).toEqual(before);
    // The phase vacuums the table of a `ready` type, and the window opens.
    expect((await untilOpened(at)).outcome).toBe('moved');
  }, 120_000);
});

// ---------- what a window takes and tells ----------

it('the window and the longest lock wait are measured', async () => {
  const at = await ready(20);
  await save(at, 2);
  await asMigrator(at.db, (c) =>
    c.query(
      `update tenant.record_type_placements
          set failed_windows = 2, last_error = '{"code":"window_waiting"}' where type_id = $1`,
      [at.type.id],
    ),
  );
  const lines = vi.spyOn(console, 'log').mockImplementation(() => {});
  // A save holds the lock for a while; the window itself takes 100 ms longer.
  const commit = around(at.db, async (name) => {
    if (name === 'windowCheck') await sleep(100);
    if (name !== 'openWindow') return;
    const holds = new Promise<void>((held, failed) => {
      write(at.db, async (tx) => {
        await tx.query('select 1');
        held();
        await sleep(400);
      }).catch(failed);
    });
    await holds;
  });
  const result = await untilOpened(at, { ...at.ctx, commit });
  expect(result.outcome).toBe('moved');
  expect(result.reason).toBeUndefined();
  expect(result.longestLockWaitMs).toBeGreaterThan(150);
  expect(result.longestLockWaitMs).toBeLessThan(1_000);
  expect(result.windowMs).toBeGreaterThanOrEqual(100);
  expect(result.windowMs).toBeLessThan(6_000);

  const after = await placementOf(at.db, at.type);
  expect(after).toMatchObject({ state: 'moved', failed_windows: 0, last_error: null });
  expect(after.moved_at).not.toBeNull();
  expect(after.progress.lockWaitMs).toBe(result.longestLockWaitMs);
  // Kept by the last change itself, so without the time of its commit.
  expect(after.progress.windowMs).toBeGreaterThanOrEqual(100);
  expect(after.progress.windowMs).toBeLessThanOrEqual(result.windowMs);
  const line = lines.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith('typemove.'));
  expect(line).toBe(
    `typemove.moved ${JSON.stringify({
      tenantId: at.db.tenantId,
      typeId: at.type.id,
      windowMs: result.windowMs,
      longestLockWaitMs: result.longestLockWaitMs,
      rows: 20,
    })}`,
  );
  const { audit } = await tracesOf(at.db, at.type);
  expect(audit.at(-1)).toMatchObject({
    action: 'recordTypeMoves.moved',
    detail: { typeId: at.type.id, state: 'moved', noted: 1 },
  });
}, 60_000);

it('the window reads no record that was not noted', async () => {
  const at = await ready(200);
  await save(at, 5);
  await save(at, 77);
  const [made] = await seed(at.db, at.type, named(at.type, 1, 'name'), [newId()]);
  await write(at.db, (tx) =>
    tx.query(
      'delete from tenant.records_v2 where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid',
      [tx.tenantId, at.type.id, idAt(at, 9)],
    ),
  );
  const noted = new Set((await notesOf(at.db, at.type)).map((n) => n.id));
  expect(noted).toEqual(new Set([idAt(at, 5), idAt(at, 77), idAt(at, 9), made?.id]));
  // The catch-up believes that it copied them all: `copiedSeq` is a hint, and the window asks
  // `verifiedSeq`.
  await asMigrator(at.db, (c) =>
    c.query(
      `update tenant.record_type_placements p
          set progress = p.progress || jsonb_build_object('copiedSeq',
                (select max(d.seq)::text from tenant.record_type_move_dirty d where d.type_id = p.type_id))
        where p.type_id = $1::uuid`,
      [at.type.id],
    ),
  );

  const statements: { text: string; params: unknown[] }[] = [];
  const recorded = <T extends { query: unknown }>(tx: T): T => ({
    ...tx,
    query: (text: string, params: unknown[] = []) => {
      statements.push({ text, params });
      return (tx.query as (t: string, p: unknown[]) => unknown)(text, params);
    },
  });
  const ctx: MoveContext = {
    ...at.ctx,
    db: { ...at.db, read: (fn) => at.db.read((tx) => fn(recorded(tx))) },
    commit: (change) =>
      commitChange(at.db, { ...change, apply: (tx) => change.apply(recorded(tx)) }),
  };
  expect((await untilOpened(at, ctx)).outcome).toBe('moved');
  const onRecords = statements.filter(
    (s) => s.text.includes(at.table) || new RegExp(`\\b${SHARED}\\b`).test(s.text),
  );
  // The copy, the delete of the one that is gone, and the comparison.
  expect(onRecords.length).toBeGreaterThanOrEqual(3);
  for (const { text, params } of onRecords) {
    expect(text).toMatch(/unnest\(\$\d::uuid\[\]\)/);
    const lists = params.filter(Array.isArray).map((l) => l as string[]);
    const ids = lists.find((l) => l.some((id) => noted.has(id)));
    expect(ids?.every((id) => noted.has(id))).toBe(true);
  }
  // And every statement on rows of the tenant names it.
  for (const { text, params } of statements.filter((s) => /\btenant\."?r/.test(s.text))) {
    expect(text).toContain('tenant_id = $1::uuid');
    expect(params[0]).toBe(at.db.tenantId);
  }
  await expectSame(at.db, at.type, at.table, 200);
}, 60_000);
