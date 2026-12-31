// The platform home of the tests (TAB1S05), where no story tells it: who may start and with what,
// each refusal of a create, calls at the same moment, what the events and audit rows hold, the times
// that are stored, and a stored test read and written (`row.ts`).
import { authDb, platformApiIn, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { TestInput, TestState } from '@erp/experiments';
import {
  type By,
  columnsOf,
  defineTestKind,
  type ExperimentError,
  type GateTest,
  isOpen,
  openTestOf,
  TEST_COLUMNS,
  type TestRow,
  testRowOf,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import {
  standIns,
  standInUses,
  useStandInKinds,
} from '../../../server/test/experiments/stand-in-kinds.ts';
import {
  createPlatformTest,
  readPlatformTest,
  replacePlatformDraft,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from '../../src/experiments/index.ts';
import { deleteTests } from './platform-home.ts';
import { goal, testInput, version } from './stories/input.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The gate a case put in the place of a real one, for what the home does with its answer or meanwhile. */
const gates = vi.hoisted(() => ({
  opened: {} as Partial<
    Pick<typeof import('../../../server/src/experiments/gates.ts'), 'startGate' | 'stageGate'>
  >,
}));
vi.mock('../../../server/src/experiments/gates.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../server/src/experiments/gates.ts')>();
  const { opened } = gates;
  const { startGate, stageGate } = real;
  return {
    ...real,
    startGate: (...args: Parameters<typeof startGate>) => (opened.startGate ?? startGate)(...args),
    stageGate: (...args: Parameters<typeof stageGate>) => (opened.stageGate ?? stageGate)(...args),
  };
});

const db = authDb('admin');
const KIND = standIns().platform.key;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const staffId = newId();
const STAFF = { origin: 'staff', staffId } satisfies By;
const AI: By = { origin: 'ai' };
const KIND_ITSELF: By = { origin: 'kind' };
const WATCH: By = { origin: 'watch' };
const STOPPED = { outcome: 'stopped', code: 'by_hand' } as const;
const THREE = {
  versions: [version('first'), version('second'), version('third')],
  shares: { a: 5000, b: 2000, c: 3000 },
};
const past = (ms: number) => new Date(Date.now() - ms);

const made: string[] = [];
let undoKinds: () => void;
beforeAll(() => {
  undoKinds = useStandInKinds();
});
afterEach(() => {
  gates.opened.startGate = undefined;
  gates.opened.stageGate = undefined;
});
afterAll(async () => {
  undoKinds();
  await deleteTests(made);
});
const openGate = (gate: typeof gates.opened) => Object.assign(gates.opened, gate);

async function create(over: Partial<TestInput> = {}, by: By = STAFF, kind = KIND): Promise<string> {
  const { testId } = await db.transaction((tx) =>
    createPlatformTest(tx, testInput(kind, over), by),
  );
  made.push(testId);
  return testId;
}
const start = (id: string, rev = 1, now?: Date, by: By = STAFF) =>
  db.transaction((tx) => startPlatformTest(tx, id, by, { codes: [], rev }, now));
const shares = (
  id: string,
  next: Parameters<typeof setPlatformShares>[2],
  now?: Date,
  by: By = STAFF,
) => db.transaction((tx) => setPlatformShares(tx, id, next, by, now));
const stop = (id: string, now?: Date, by: By = STAFF) =>
  db.transaction((tx) => stopPlatformTest(tx, id, STOPPED, by, now));
async function read(id: string): Promise<TestRow> {
  const row = await readPlatformTest(db, id);
  expect(row).not.toBeNull();
  return row as TestRow;
}
async function running(over: Partial<TestInput> = {}, now?: Date): Promise<string> {
  const id = await create(over);
  await start(id, 1, now);
  return id;
}

interface EventRow extends Record<string, unknown> {
  event: string;
  detail: Record<string, unknown>;
  origin: string;
  staff_id: string | null;
  at: Date;
}
const events = (id: string) =>
  db.query<EventRow>(
    'select * from platform.experiment_events where test_id = $1::uuid order by id',
    [id],
  );
interface AuditRow extends Record<string, unknown> {
  staff_id: string | null;
  action: string;
  detail: Record<string, unknown>;
}
const audits = (id: string) =>
  db.query<AuditRow>('select * from platform.staff_audit where target = $1 order by id', [
    `experiment:${id}`,
  ]);

/** The refusal `call` ends with. */
async function refusal(call: Promise<unknown>): Promise<ExperimentError> {
  const [result] = await Promise.allSettled([call]);
  if (result.status === 'fulfilled') throw new Error('no refusal');
  expect(result.reason).toMatchObject({ name: 'ExperimentError' });
  return result.reason as ExperimentError;
}
const code = async (call: Promise<unknown>) => (await refusal(call)).code;

describe('create', () => {
  const tries = (input: TestInput, by: By = STAFF) =>
    refusal(db.transaction((tx) => createPlatformTest(tx, input, by)));

  it('refuses a kind nobody registered, and one of a tenant', async () => {
    expect((await tries(testInput('nobody'))).code).toBe('unknown_kind');
    expect((await tries(testInput(standIns().tenant.key))).code).toBe('wrong_home');
  });

  it('refuses a test with a problem and names each', async () => {
    const wrong = await tries(testInput(KIND, { name: '', shares: { a: 4000, b: 6000 } }));
    expect(wrong.code).toBe('invalid');
    expect(wrong.issues).toEqual([
      { path: 'name', code: 'length' },
      { path: 'shares.b', code: 'above_a' },
    ]);
  });

  it('refuses text the database would refuse or change', async () => {
    const half = 'half \ud83d';
    const wrong = await tries(
      testInput(KIND, {
        key: 'nul \u0000',
        subject: half,
        name: 'nul \u0000',
        versions: [
          { ref: 'first', content: { deep: [{ 'nul \u0000': 1 }] } },
          { ref: half, content: ['fine: \\u0000 \u{1F600}'] },
        ],
        goals: [goal('booked \u0000')],
      }),
    );
    expect(wrong.code).toBe('invalid');
    expect(wrong.issues).toEqual(
      ['key', 'subject', 'name', 'versions[0].content', 'versions[1].ref', 'goals[0]'].map(
        (path) => ({ path, code: 'characters' }),
      ),
    );
  });

  it('refuses content nested too deep to be written, and stores what is at the limit', async () => {
    const nested = (depth: number) => {
      let content: TestInput['versions'][number]['content'] = 1;
      for (let i = 0; i < depth; i += 1) content = i % 2 ? [content] : { in: content };
      return { versions: [version('first'), { ref: 'second', content }] };
    };
    // 3,000 levels are well under 16 KB, so the size does not refuse them.
    for (const depth of [101, 3000]) {
      expect(await tries(testInput(KIND, nested(depth)))).toMatchObject({
        code: 'invalid',
        issues: [{ path: 'versions[1].content', code: 'depth' }],
      });
    }
    const id = await create(nested(100));
    await start(id);
    expect((await read(id)).versions[1]).toMatchObject(nested(100).versions[1] ?? {});
  });

  it('is not for the watch', async () => {
    const wrong = await tries(testInput(KIND), WATCH);
    expect(wrong).toMatchObject({ code: 'invalid', issues: [{ path: 'origin', code: 'watch' }] });
  });

  it('keeps who wrote it down, also after somebody else replaced it', async () => {
    for (const [by, staff] of [
      [STAFF, staffId],
      [AI, null],
      [KIND_ITSELF, null],
    ] as const) {
      const key = newId();
      const id = await create({ key }, by);
      const answer = await db.transaction((tx) =>
        replacePlatformDraft(tx, id, 1, testInput(KIND, { key: 'another' }), {
          origin: 'staff',
          staffId: newId(),
        }),
      );
      expect(answer).toEqual({ rev: 2 });
      expect(await read(id)).toMatchObject({ key, origin: by.origin, staffId: staff, rev: 2 });
    }
  });

  it('keeps of a goal only the fields a goal has, whatever else it holds', async () => {
    const extra: Record<string, unknown> = { ...goal('booked_14d'), note: 'nul \u0000', big: 1n };
    extra.itself = extra;
    const goals = [extra as unknown as TestInput['goals'][number]];
    expect((await read(await create({ goals }))).goals).toEqual([goal('booked_14d')]);
  });
});

describe('start', () => {
  it.each([
    ['staff', STAFF],
    ['the AI', AI],
    ['a kind', KIND_ITSELF],
  ] as const)('by %s needs the rev that was seen', async (_who, by) => {
    const id = await create({}, by);
    const wrong = await refusal(db.transaction((tx) => startPlatformTest(tx, id, by)));
    expect(wrong).toMatchObject({ code: 'invalid', issues: [{ path: 'rev', code: 'required' }] });
    const noRev = { codes: [] } as unknown as { codes: string[]; rev: number };
    expect(await code(db.transaction((tx) => startPlatformTest(tx, id, by, noRev)))).toBe(
      'invalid',
    );
    expect(await code(start(id, 2, undefined, by))).toBe('changed_since');
    expect(await read(id)).toMatchObject({ state: 'draft', rev: 1 });
    expect(await events(id)).toHaveLength(1);

    await start(id, 1, undefined, by);
    expect(await read(id)).toMatchObject({ state: 'running', rev: 2 });
    expect((await events(id))[1]).toMatchObject({
      event: 'started',
      origin: by.origin,
      staff_id: by.origin === 'staff' ? staffId : null,
    });
  });

  it('asks the gate in its own transaction and stores what the gate answers', async () => {
    const id = await create();
    const asked: unknown[] = [];
    const before = await read(id);
    await db.transaction(async (tx) => {
      openGate({
        startGate: async (test, run) => {
          const [row] = await tx.query('select pg_current_xact_id_if_assigned() as tx');
          asked.push({ test, by: run.by, confirm: run.confirm, assigned: row?.tx !== null });
          // Seen by the reads of the gate alone: nobody else sees a row that is not committed.
          const kind = `gate_${id.replaceAll('-', '')}`;
          const scope = `kind:${kind}`;
          await tx.query(
            `insert into platform.experiment_switches (scope, off, reason, set_by)
             values ($1, true, 'a case of store.test', $2::uuid)`,
            [scope, staffId],
          );
          const { read } = run;
          expect(
            read.scope === 'platform' && (await read.platform.experiment_off(kind, null)),
          ).toBe(true);
          expect(await platformApiIn(db).experiment_off(kind, null)).toBe(false);
          await tx.query('delete from platform.experiment_switches where scope = $1', [scope]);
          return { ok: true, limitsRev: 7, waived: ['price.floor', 'price.top'] };
        },
      });
      await startPlatformTest(tx, id, STAFF, { codes: [], rev: 1 });
    });
    const { versions, stages, goals } = before;
    const question: GateTest = {
      id,
      scope: 'platform',
      kind: KIND,
      subject: before.subject,
      origin: 'staff',
      delivery: 'drawn',
      watchedBy: 'engine',
      versions,
      stages,
      goals,
      minDays: 14,
      maxDays: 60,
      rev: 1,
    };
    // The row is locked by then, so the transaction has its number.
    expect(asked).toEqual([
      { test: question, by: STAFF, confirm: { codes: [], rev: 1 }, assigned: true },
    ]);
    expect(await read(id)).toMatchObject({ limitsRev: 7, waived: ['price.floor', 'price.top'] });
    expect((await events(id))[1]?.detail).toEqual({ rev: 2, stage: 1, limitsRev: 7, waived: 2 });
  });

  it('hands on the refusal of a gate with its detail', async () => {
    const id = await create();
    const no = { ok: false, code: 'limits_missing', detail: { codes: ['price.floor'] } } as const;
    openGate({ startGate: async () => no });
    expect(await refusal(start(id))).toMatchObject({ code: no.code, detail: no.detail });
    expect(await read(id)).toMatchObject({ state: 'draft', rev: 1 });
  });

  it('follows a kind that changed since the draft was written', async () => {
    const key = 'store_test.changing';
    const kind = { ...standIns().platform, key };
    defineTestKind(kind);
    try {
      const id = await create({}, STAFF, key);
      removeTestKindForTests(key);
      expect(await code(start(id))).toBe('unknown_kind');
      defineTestKind({ ...kind, watchedBy: 'kind' });
      await start(id);
      expect(await read(id)).toMatchObject({ state: 'running', watchedBy: 'kind' });
    } finally {
      removeTestKindForTests(key);
    }
  });

  it('leaves the transaction of its caller usable after subject_busy', async () => {
    const subject = newId();
    const first = await running({ subject });
    const second = await create({ subject });
    await db.transaction(async (tx) => {
      const confirm = { codes: [], rev: 1 };
      expect(await code(startPlatformTest(tx, second, STAFF, confirm))).toBe('subject_busy');
      await stopPlatformTest(tx, first, STOPPED, STAFF);
      await startPlatformTest(tx, second, STAFF, confirm);
    });
    expect(await read(first)).toMatchObject({ state: 'ended', rev: 3 });
    expect(await read(second)).toMatchObject({ state: 'running', rev: 2 });
    expect((await events(second)).map((e) => e.event)).toEqual(['created', 'started']);
  });
});

describe('a start whose snapshot is older than the start of another test of the subject', () => {
  it('is refused by the index', async () => {
    const subject = newId();
    const first = await create({ subject });
    const second = await create({ subject });
    // The real gate locks rows of the list, which that old snapshot may not hold either.
    openGate({ startGate: async () => ({ ok: true }) });
    const late = db.transaction(async (tx) => {
      await tx.query('set transaction isolation level repeatable read');
      await readPlatformTest(tx, second);
      await start(first);
      await startPlatformTest(tx, second, STAFF, { codes: [], rev: 1 });
    });
    expect(await code(late)).toBe('subject_busy');
    expect(await read(second)).toMatchObject({ state: 'draft', rev: 1 });
  });
});

describe('shares', () => {
  it('that the test has already are answered with their stage and write nothing', async () => {
    const id = await running();
    expect(await shares(id, { a: 8000, b: 2000 }, undefined, AI)).toEqual({ stage: 2 });
    const before = [await read(id), await events(id), await audits(id)];
    let asked = 0;
    openGate({
      stageGate: async () => {
        asked += 1;
        return { ok: true };
      },
    });
    expect(await shares(id, { b: 2000, a: 8000 }, undefined, AI)).toEqual({ stage: 2 });
    expect([await read(id), await events(id), await audits(id)]).toEqual(before);
    expect(asked).toBe(0);
    // Those of an older stage are a new one.
    expect(await shares(id, { a: 9000, b: 1000 })).toEqual({ stage: 3 });
    expect(asked).toBe(1);
  });

  it('refused by the gate make no stage', async () => {
    const id = await running();
    openGate({
      stageGate: async (test, next, by) => ({
        ok: false,
        code: 'share_limit',
        detail: { rev: test.rev, b: next.b ?? 0, origin: by.origin },
      }),
    });
    expect(await refusal(shares(id, { a: 8000, b: 2000 }))).toMatchObject({
      code: 'share_limit',
      detail: { rev: 2, b: 2000, origin: 'staff' },
    });
    expect((await read(id)).stages).toHaveLength(1);
  });

  it('give the part of a dropped version to a', async () => {
    const id = await running(THREE);
    const wrong = await refusal(shares(id, { a: 6000, b: 0, c: 4000 }));
    expect(wrong).toMatchObject({
      code: 'invalid',
      issues: [{ path: 'shares.a', code: 'dropped_part' }],
    });
    expect((await read(id)).rev).toBe(2);
    expect(await shares(id, { a: 7000, b: 0, c: 3000 })).toEqual({ stage: 2 });
    expect((await read(id)).versions[1]).toMatchObject({ dropCode: 'shares' });
    expect((await events(id))[2]?.detail).toEqual({
      rev: 3,
      stage: 2,
      shares: { a: 7000, b: 0, c: 3000 },
      dropped: ['b'],
    });
  });

  it('may begin later for a version that had none yet', async () => {
    const id = await running({ ...THREE, shares: { a: 9000, b: 1000, c: 0 } });
    expect(await shares(id, { a: 8000, b: 2000, c: 0 })).toEqual({ stage: 2 });
    expect((await read(id)).versions[2]?.droppedAt).toBeNull();
    expect(await shares(id, { a: 7000, b: 2000, c: 1000 })).toEqual({ stage: 3 });
  });

  it('above a are for a test whose winner is watched', async () => {
    const id = await running();
    const most = { a: 1000, b: 9000 };
    expect(await code(shares(id, most))).toBe('invalid');
    await db.query(`update platform.experiments set state = 'watching' where id = $1::uuid`, [id]);
    expect(await shares(id, most)).toEqual({ stage: 2 });
    await stop(id);
    expect((await events(id)).at(-1)?.detail).toMatchObject({ from: 'watching' });
  });
});

describe('stop', () => {
  it('takes a code, not a text', async () => {
    const id = await running();
    for (const wrong of ['', 'By hand', 'a'.repeat(81)]) {
      const why = { outcome: 'stopped', code: wrong } as const;
      const refused = await refusal(db.transaction((tx) => stopPlatformTest(tx, id, why, STAFF)));
      expect(refused).toMatchObject({ code: 'invalid', issues: [{ path: 'code' }] });
    }
    expect((await read(id)).state).toBe('running');
  });
});

describe('the rev a caller saw', () => {
  const seen = (id: string, next: Parameters<typeof setPlatformShares>[2], rev?: number) =>
    db.transaction((tx) => setPlatformShares(tx, id, next, STAFF, undefined, rev));
  const stopSeen = (id: string, rev?: number) =>
    db.transaction((tx) => stopPlatformTest(tx, id, STOPPED, STAFF, undefined, rev));

  it('keeps an older decision from standing last', async () => {
    const id = await running();
    // Two callers saw rev 2; staff were first and set less.
    expect(await seen(id, { a: 8000, b: 2000 }, 2)).toEqual({ stage: 2 });
    const before = [await read(id), await events(id), await audits(id)];
    for (const rev of [2, 4, 0, Number.NaN]) {
      expect(await code(seen(id, { a: 6000, b: 4000 }, rev)), `shares ${rev}`).toBe(
        'changed_since',
      );
      // Also for the shares it has: the caller believes in another test than there is.
      expect(await code(seen(id, { a: 8000, b: 2000 }, rev)), `same ${rev}`).toBe('changed_since');
      expect(await code(stopSeen(id, rev)), `stop ${rev}`).toBe('changed_since');
    }
    expect([await read(id), await events(id), await audits(id)]).toEqual(before);
    expect(await seen(id, { a: 8000, b: 2000 }, 3)).toEqual({ stage: 2 });
    expect(await seen(id, { a: 6000, b: 4000 }, 3)).toEqual({ stage: 3 });
    await stopSeen(id, 4);
    expect(await read(id)).toMatchObject({ state: 'ended', rev: 5 });
    expect(await code(stopSeen(id, 4))).toBe('wrong_state');
    expect(await code(seen(id, { a: 8000, b: 2000 }, 4))).toBe('wrong_state');
  });

  it('is not asked of a caller who names none', async () => {
    const id = await running();
    expect(await seen(id, { a: 8000, b: 2000 })).toEqual({ stage: 2 });
    expect(await seen(id, { a: 6000, b: 4000 })).toEqual({ stage: 3 });
    await stopSeen(id);
    expect((await read(id)).state).toBe('ended');
  });
});

describe('at the same moment', () => {
  /** Waits until a statement of another transaction waits for a lock on the table of tests. */
  async function somebodyWaits(): Promise<void> {
    await expect
      .poll(
        async () => {
          const [row] = await db.query<{ n: number }>(
            `select count(*)::int as n from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock'
              and query like '%platform.experiments%'`,
          );
          return row?.n ?? 0;
        },
        { timeout: 20_000 },
      )
      .toBeGreaterThan(0);
  }

  it('a replace waits for a start and is refused', async () => {
    const id = await create();
    let replace: Promise<unknown> | undefined;
    openGate({
      startGate: async () => {
        replace = db.transaction((tx) =>
          replacePlatformDraft(tx, id, 1, testInput(KIND, { name: 'Too late' }), STAFF),
        );
        replace.catch(() => {});
        await somebodyWaits();
        return { ok: true };
      },
    });
    await start(id);
    expect(await code(replace as Promise<unknown>)).toBe('wrong_state');
    expect(await read(id)).toMatchObject({ state: 'running', rev: 2, name: 'A test of a story' });
  });

  it('the later of two starts of a subject is refused and its transaction still commits', async () => {
    const subject = newId();
    const first = await create({ subject });
    const second = await create({ subject });
    let later: Promise<unknown> | undefined;
    await db.transaction(async (tx) => {
      await startPlatformTest(tx, first, STAFF, { codes: [], rev: 1 });
      later = db.transaction(async (other) => {
        const call = startPlatformTest(other, second, STAFF, { codes: [], rev: 1 });
        expect(await code(call)).toBe('subject_busy');
        await replacePlatformDraft(other, second, 1, testInput(KIND, { name: 'Later' }), STAFF);
      });
      later.catch(() => {});
      await somebodyWaits();
    });
    await later;
    expect(await read(first)).toMatchObject({ state: 'running', rev: 2 });
    expect(await read(second)).toMatchObject({ state: 'draft', rev: 2, name: 'Later' });
  });

  it('a second stage and a stop wait for a stage, and all three stand', async () => {
    const id = await running();
    const waiting: Promise<unknown>[] = [];
    openGate({
      stageGate: async () => {
        if (waiting.length === 0) {
          waiting.push(shares(id, { a: 7000, b: 3000 }));
          await somebodyWaits();
        }
        return { ok: true };
      },
    });
    expect(await shares(id, { a: 8000, b: 2000 })).toEqual({ stage: 2 });
    expect(await waiting[0]).toEqual({ stage: 3 });

    let stopped: Promise<unknown> | undefined;
    openGate({
      stageGate: async () => {
        stopped = stop(id);
        await somebodyWaits();
        return { ok: true };
      },
    });
    expect(await shares(id, { a: 6000, b: 4000 })).toEqual({ stage: 4 });
    await stopped;
    const test = await read(id);
    expect(test).toMatchObject({ state: 'ended', rev: 6 });
    expect(test.stages.map((s) => s.no)).toEqual([1, 2, 3, 4]);
  });

  it('a stage and a stop that name the rev they saw are refused after they waited', async () => {
    const id = await running();
    const late: Promise<unknown>[] = [];
    openGate({
      stageGate: async () => {
        late.push(
          db.transaction((tx) =>
            setPlatformShares(tx, id, { a: 6000, b: 4000 }, KIND_ITSELF, undefined, 2),
          ),
          db.transaction((tx) => stopPlatformTest(tx, id, STOPPED, KIND_ITSELF, undefined, 2)),
        );
        for (const call of late) call.catch(() => {});
        await somebodyWaits();
        return { ok: true };
      },
    });
    expect(await shares(id, { a: 8000, b: 2000 })).toEqual({ stage: 2 });
    for (const call of late) expect(await code(call)).toBe('changed_since');
    expect(await read(id)).toMatchObject({ state: 'running', rev: 3 });
  });

  it('a row that moved on without the lock is not written', async () => {
    const id = await create();
    openGate({
      startGate: async () => {
        await db.transaction((tx) =>
          replacePlatformDraft(tx, id, 1, testInput(KIND, { name: 'In between' }), STAFF),
        );
        return { ok: true };
      },
    });
    const withoutLock = (tx: SqlRunner): SqlRunner => ({
      query: (text, params) => tx.query(text.replace('for update', ''), params),
    });
    const call = db.transaction((tx) =>
      startPlatformTest(withoutLock(tx), id, STAFF, { codes: [], rev: 1 }),
    );
    expect(await code(call)).toBe('changed_since');
    expect(await read(id)).toMatchObject({ state: 'draft', rev: 2, name: 'In between' });
    expect((await events(id)).map((e) => e.event)).toEqual(['created', 'replaced']);
  });

  it('a move goes with the transaction of its caller', async () => {
    const id = await create({}, AI);
    const lost = db.transaction(async (tx) => {
      await startPlatformTest(tx, id, AI, { codes: [], rev: 1 });
      await setPlatformShares(tx, id, { a: 8000, b: 2000 }, AI);
      await stopPlatformTest(tx, id, STOPPED, AI);
      throw new Error('the caller failed');
    });
    await expect(lost).rejects.toThrow('the caller failed');
    expect(await read(id)).toMatchObject({ state: 'draft', rev: 1 });
    expect(await events(id)).toHaveLength(1);
    expect(await audits(id)).toHaveLength(1);
  });
});

describe('an unknown test', () => {
  it.each([
    ['an id of no test', newId()],
    ['no id at all', 'not-an-id'],
  ])('%s is not_found, and the transaction goes on', async (_what, id) => {
    await db.transaction(async (tx) => {
      const moves = [
        () => replacePlatformDraft(tx, id, 1, testInput(KIND), STAFF),
        () => startPlatformTest(tx, id, STAFF, { codes: [], rev: 1 }),
        () => setPlatformShares(tx, id, { a: 8000, b: 2000 }, STAFF),
        () => stopPlatformTest(tx, id, STOPPED, STAFF),
      ];
      for (const move of moves) expect(await code(move())).toBe('not_found');
      expect(await readPlatformTest(tx, id)).toBeNull();
    });
  });
});

describe('what is written beside a move', () => {
  /** Every move once. The watch writes no test down. */
  async function everyMove(by: By, over: Partial<TestInput> = {}): Promise<string> {
    const id = await create(over, by.origin === 'watch' ? KIND_ITSELF : by);
    await db.transaction((tx) => replacePlatformDraft(tx, id, 1, testInput(KIND, over), by));
    await start(id, 2, undefined, by);
    await shares(id, { a: 8000, b: 2000 }, undefined, by);
    await stop(id, undefined, by);
    return id;
  }
  const PROCEDURES = ['create', 'replace', 'start', 'setShares', 'stop'].map(
    (name) => `experiments.${name}`,
  );

  it.each([
    ['the AI', AI, PROCEDURES],
    ['the watch', WATCH, PROCEDURES.slice(1)],
  ])('is an audit row for each move of %s', async (_who, by, actions) => {
    const id = await everyMove(by);
    const rows = await audits(id);
    expect(rows.map((r) => r.action)).toEqual(actions);
    for (const row of rows) {
      expect(row.staff_id).toBeNull();
      expect(row.detail).toMatchObject({ source: 'auto', origin: by.origin });
    }
    expect(rows.at(-1)?.detail).toMatchObject({ rev: 5, outcome: 'stopped', code: 'by_hand' });
    expect((await events(id)).slice(1).map((e) => e.origin)).toEqual(Array(4).fill(by.origin));
  });

  it.each([
    ['staff, whose procedure writes it', STAFF],
    ['a kind', KIND_ITSELF],
  ])('is no audit row for %s', async (_who, by) => {
    const id = await everyMove(by);
    expect(await audits(id)).toEqual([]);
    expect(await events(id)).toHaveLength(5);
  });

  it('holds nothing of what is tested', async () => {
    const mark = `mark${newId()}`;
    const old = { ref: `${mark} ref`, content: { [mark]: mark } };
    standInUses(`${mark} subject`, old);
    const id = await everyMove(AI, {
      key: `${mark} key`,
      subject: `${mark} subject`,
      name: `${mark} name`,
      versions: [old, { ref: `${mark} other`, content: mark }],
      goals: [goal(`${mark} goal`)],
    });
    expect(JSON.stringify(await read(id))).toContain(mark);
    const rows = [...(await events(id)), ...(await audits(id))];
    expect(rows).toHaveLength(10);
    expect(JSON.stringify(rows)).not.toContain(mark);
  });
});

describe('the time a move is given', () => {
  it('is every time it stores', async () => {
    const id = await create(THREE);
    const [started, grown, ended] = [past(3 * DAY), past(2 * DAY), past(DAY)];
    await start(id, 1, started);
    const first = await read(id);
    expect(first).toMatchObject({
      startedAt: started.toISOString(),
      intakeUntil: new Date(started.getTime() + 60 * DAY).toISOString(),
      updatedAt: started.toISOString(),
    });
    expect(first.stages.map((s) => s.from)).toEqual([started.toISOString()]);

    await shares(id, { a: 7000, b: 0, c: 3000 }, grown);
    const second = await read(id);
    expect(second.updatedAt).toBe(grown.toISOString());
    expect(second.stages.map((s) => s.from)).toEqual([started, grown].map((d) => d.toISOString()));
    expect(second.versions.map((v) => v.droppedAt)).toEqual([null, grown.toISOString(), null]);

    await stop(id, ended);
    const third = await read(id);
    expect(third).toMatchObject({
      endedAt: ended.toISOString(),
      updatedAt: ended.toISOString(),
      startedAt: first.startedAt,
      intakeUntil: first.intakeUntil,
      createdAt: first.createdAt,
    });
    expect((await events(id)).slice(1).map((e) => e.at)).toEqual([started, grown, ended]);
  });
});

describe('row.ts', () => {
  /** A stored test with a value in every field. */
  const full = (): TestRow => ({
    id: newId(),
    key: newId(),
    kind: KIND,
    subject: newId(),
    name: 'Words "in" quotes \\ and {braces}',
    delivery: 'outside',
    watchedBy: 'kind',
    state: 'ended',
    versions: [
      { key: 'a', ...version('first'), droppedAt: null, dropCode: null },
      { key: 'b', ...version('second'), droppedAt: past(DAY).toISOString(), dropCode: 'shares' },
    ],
    stages: [{ no: 1, from: past(2 * DAY).toISOString(), shares: { a: 9000, b: 1000 } }],
    goals: [goal('booked_14d')],
    forecast: { days: 12.5, worth: true },
    minDays: 2,
    maxDays: 9,
    limitsRev: 3,
    waived: ['price.floor', 'with "quotes", and a comma'],
    waivedBy: newId(),
    waivedRev: 4,
    winner: 'b',
    outcome: 'returned',
    outcomeCode: 'worse',
    origin: 'staff',
    staffId: newId(),
    startedAt: past(2 * DAY).toISOString(),
    intakeUntil: past(DAY).toISOString(),
    watchFrom: past(9 * HOUR).toISOString(),
    watchedUntil: past(8 * HOUR).toISOString(),
    endedAt: past(7 * HOUR).toISOString(),
    rev: 11,
    createdAt: past(3 * DAY).toISOString(),
    updatedAt: past(6 * HOUR).toISOString(),
    returnWanted: 'floor',
  });
  const EMPTY: Partial<TestRow> = {
    key: null,
    state: 'draft',
    forecast: null,
    limitsRev: null,
    waived: [],
    waivedBy: null,
    waivedRev: null,
    winner: null,
    outcome: null,
    outcomeCode: null,
    staffId: null,
    startedAt: null,
    intakeUntil: null,
    watchFrom: null,
    watchedUntil: null,
    endedAt: null,
    returnWanted: null,
  };

  it.each([
    ['with every field', {}],
    ['with every field empty that can be', EMPTY],
  ])('a test %s is read as it was written', async (_what, over) => {
    const test = { ...full(), ...over };
    made.push(test.id);
    const { names, marks, params } = columnsOf(test);
    expect(names).toEqual(TEST_COLUMNS.split(', '));
    const [row] = await db.query(
      `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})
       returning ${TEST_COLUMNS}`,
      params,
    );
    expect(testRowOf(row ?? {})).toEqual(test);
    expect(await readPlatformTest(db, test.id)).toEqual(test);
  });

  it('knows every column of both tables', async () => {
    const rows = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
        where table_schema = 'platform' and table_name = 'experiments'`,
    );
    expect(TEST_COLUMNS.split(', ').sort()).toEqual(rows.map((r) => r.column_name).sort());
  });

  it('writes only the fields it is given, after the parameters in use', () => {
    expect(columnsOf({ rev: 3, winner: null, forecast: null, goals: [] }, 2)).toEqual({
      names: ['goals', 'forecast', 'winner', 'rev'],
      marks: ['$3::text::jsonb', '$4::text::jsonb', '$5::text', '$6::int'],
      params: ['[]', null, null, 3],
    });
  });

  it('makes an OpenTest of an open test only', () => {
    const states: TestState[] = ['draft', 'running', 'waits', 'watching', 'ended'];
    expect(states.filter(isOpen)).toEqual(['running', 'waits', 'watching']);
    const test = full();
    for (const state of states) {
      const answer = openTestOf({ ...test, state }, 'tenant');
      if (!isOpen(state)) expect(answer).toBeNull();
      else {
        expect(answer).toEqual({
          id: test.id,
          scope: 'tenant',
          kind: test.kind,
          subject: test.subject,
          state,
          delivery: 'outside',
          watchedBy: 'kind',
          versions: test.versions,
          stages: test.stages,
          winner: 'b',
          intakeUntil: test.intakeUntil,
          watchedUntil: test.watchedUntil,
          limitsRev: 3,
          returnWanted: 'floor',
          rev: 11,
          waived: test.waived,
        });
      }
    }
  });
});
