// `platform_api.experiment_touch` (migration 4323) says in SQL what `touchEffect` of
// @erp/experiment-rules says, because the client role cannot run TypeScript on the platform. Every
// combination goes through both here, and what a drop leaves is a test that `checkTest` accepts.
// Then the same function beside the real moves of the staff side, at the same moment.
import { platformApi, type SqlRunner } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { type LimitAnswer, touchEffect } from '@erp/experiment-rules';
import { checkTest, type VersionKey } from '@erp/experiments';
import { columnsOf, TEST_COLUMNS, type TestRow, testRowOf } from '@erp/server/experiments';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { platformRow } from '../../../server/test/experiments/platform-tests.ts';
import { type PlatformHome, platformHome } from './platform-home.ts';
import { testInput, version } from './stories/input.ts';

type Refused = Extract<LimitAnswer, { ok: false }>['kind'];
/** Every kind of refusal; a new one does not compile until it stands here. */
const REFUSED = Object.keys({
  never: 0,
  most: 0,
  fact_missing: 0,
  limit_missing: 0,
} satisfies Record<Refused, 0>) as Refused[];

const KEYS: readonly VersionKey[] = ['a', 'b', 'c', 'd'];
const SHARES = { a: 4000, b: 2500, c: 2000, d: 1500 };
const CODE = 'floor';
const DROPPED_AT = '2026-01-01T10:00:00.000Z';
const EFFECTS = { count: 'counted', drop: 'dropped', return: 'return_wanted' } as const;

/** Every set of challengers. */
const SETS: VersionKey[][] = Array.from({ length: 8 }, (_, bits) =>
  (['b', 'c', 'd'] as const).filter((_key, i) => (bits >> i) % 2 === 1),
);

interface Case {
  row: TestRow;
  dropped: VersionKey[];
  key: VersionKey;
  never: boolean;
}

/** An open test in which the versions of `dropped` are out and `a` has their shares. */
function rowWith(
  state: 'running' | 'waits' | 'watching',
  watchedBy: TestRow['watchedBy'],
  winner: VersionKey | null,
  dropped: readonly VersionKey[],
): TestRow {
  const freed = dropped.reduce((sum, key) => sum + SHARES[key], 0);
  const shares = Object.fromEntries(
    KEYS.map((key) => [
      key,
      key === 'a' ? SHARES.a + freed : dropped.includes(key) ? 0 : SHARES[key],
    ]),
  );
  return platformRow({
    state,
    watchedBy,
    winner,
    versions: KEYS.map((key) => ({
      key,
      ...version(`ref-${key}`),
      droppedAt: dropped.includes(key) ? DROPPED_AT : null,
      dropCode: dropped.includes(key) ? 'shares' : null,
    })),
    stages: [{ no: 1, from: DROPPED_AT, shares }],
  });
}

const cases: Case[] = (['running', 'waits', 'watching'] as const).flatMap((state) =>
  (['engine', 'kind'] as const).flatMap((watchedBy) =>
    [null, ...KEYS].flatMap((winner) =>
      SETS.flatMap((dropped) =>
        KEYS.flatMap((key) =>
          [true, false].map((never) => ({
            row: rowWith(state, watchedBy, winner, dropped),
            dropped,
            key,
            never,
          })),
        ),
      ),
    ),
  ),
);

/** Stores every test, touches it and reads it again, in a transaction that is rolled back. */
async function touchAll(c: SqlRunner): Promise<{ effect: string; after: TestRow }[]> {
  for (const { row } of cases) {
    const { names, marks, params } = columnsOf(row);
    await c.query(
      `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})`,
      params,
    );
  }
  const effects = new Map<string, string>();
  for (const { row, key, never } of cases) {
    const [answer] = await c.query<{ effect: string }>(
      `select platform_api.experiment_touch(
         $1::text, $2::uuid, $3::text, $4::text, $5::bool, null) as effect`,
      [row.kind, row.id, key, CODE, never],
    );
    effects.set(row.id, answer?.effect ?? '');
  }
  const rows = await c.query(
    `select ${TEST_COLUMNS} from platform.experiments where id = any($1::uuid[])`,
    [[...effects.keys()]],
  );
  const after = new Map(rows.map((r) => [String(r.id), testRowOf(r)]));
  return cases.map(({ row }) => ({
    effect: effects.get(row.id) ?? '',
    after: after.get(row.id) as TestRow,
  }));
}

describe('experiment_touch and touchEffect', () => {
  it('say the same for every state, watcher, winner, version, set of dropped ones and `never`', {
    timeout: 60_000,
  }, async () => {
    const answers = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        return await touchAll(c);
      } finally {
        await c.query('rollback');
      }
    });
    const seen: Record<string, number> = {};
    cases.forEach(({ row, dropped, key, never }, i) => {
      const { effect, after } = answers[i] as (typeof answers)[number];
      const { state, watchedBy, winner } = row;
      const what = JSON.stringify({ state, watchedBy, winner, dropped, key, never });
      seen[effect] = (seen[effect] ?? 0) + 1;
      for (const kind of REFUSED.filter((k) => (k === 'never') === never)) {
        const rule = touchEffect(
          { state: state as 'running' | 'waits' | 'watching', watchedBy, winner, dropped },
          key,
          kind,
        );
        expect(effect, `${what} ${kind}`).toBe(EFFECTS[rule]);
      }

      const moved = { rev: row.rev + 1, updatedAt: after.updatedAt };
      if (effect === 'counted') {
        expect(after, what).toEqual(row);
      } else if (effect === 'return_wanted') {
        expect(after, what).toEqual({ ...row, ...moved, returnWanted: CODE });
      } else {
        const [old, last] = [row.stages[0]?.shares ?? {}, after.stages[1]];
        const from = last?.from ?? '';
        expect(after, what).toEqual({
          ...row,
          ...moved,
          versions: row.versions.map((v) =>
            v.key === key ? { ...v, droppedAt: from, dropCode: CODE } : v,
          ),
          stages: [
            ...row.stages,
            {
              no: 2,
              from,
              shares: { ...old, a: (old.a ?? 0) + (old[key] ?? 0), [key]: 0 },
            },
          ],
        });
        // `key` is a member of a draft's input and never null there.
        const { key: _, ...input } = after;
        expect(checkTest({ ...input, shares: last?.shares }), what).toEqual([]);
      }
    });
    // Each answer was really among them.
    expect(Object.keys(seen).sort()).toEqual(['counted', 'dropped', 'return_wanted']);
    expect(cases).toHaveLength(3 * 2 * 5 * 8 * 4 * 2);
  });
});

describe('a touch beside the moves of the staff side', () => {
  let home: PlatformHome;
  beforeAll(() => {
    home = platformHome();
  });
  const touched: string[] = [];
  afterAll(async () => {
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.experiment_touches where test_id = any($1::uuid[])', [touched]),
    );
    await home.close();
  });
  const running = async (subject?: string) => {
    const id = await home.create(
      testInput(home.kind, {
        ...(subject === undefined ? {} : { subject }),
        versions: ['first', 'second', 'third'].map(version),
        shares: { a: 6000, b: 2000, c: 2000 },
      }),
    );
    await home.start(id, 1, new Date());
    touched.push(id);
    return id;
  };
  const touch = (id: string, key: VersionKey = 'b') =>
    platformApi('client').experiment_touch(home.kind, id, key, CODE, true, null);
  const codeOf = (e: unknown) => String((e as { code?: unknown }).code ?? e);

  it('a dropped version gets no share again, and the test goes on with the others', async () => {
    const id = await running();
    expect(await touch(id)).toBe('dropped');
    const back = home.setShares(id, { a: 6000, b: 2000, c: 2000 }, new Date());
    expect(await back.catch(codeOf)).toBe('version_dropped');
    expect(await home.setShares(id, { a: 7000, b: 0, c: 3000 }, new Date())).toBe(3);
    await home.stop(id, { outcome: 'stopped', code: 'by_hand' }, new Date());
    expect(await touch(id, 'c')).toBe('counted');
    expect(await home.read(id)).toMatchObject({ state: 'ended', rev: 5 });
  });

  it('at once with a new stage, a stop and the start of another test of the same thing: one order or another, never a mix', async () => {
    for (let round = 0; round < 12; round += 1) {
      const id = await running();
      const { subject } = (await home.read(id)) as { subject: string };
      const next = await home.create(testInput(home.kind, { subject }));
      const [effect, , shares, stop, start] = await Promise.all([
        touch(id),
        touch(id),
        home.setShares(id, { a: 5000, b: 2500, c: 2500 }, new Date()).catch(codeOf),
        round % 2 === 0 ? home.stop(id, { outcome: 'stopped', code: 'by_hand' }, new Date()) : null,
        home.start(next, 1, new Date()).then(() => 'started', codeOf),
      ]);
      const what = JSON.stringify({ round, effect, shares, stop, start });
      expect(['started', 'subject_busy'], what).toContain(start);
      if (round % 2 === 1) expect(start, what).toBe('subject_busy');
      if (typeof shares === 'string') expect(['version_dropped', 'wrong_state']).toContain(shares);

      const test = await home.read(id);
      if (!test) throw new Error('no test');
      const { stages, versions } = test;
      expect(
        stages.map((s) => s.no),
        what,
      ).toEqual(stages.map((_, i) => i + 1));
      for (const { shares: parts } of stages) {
        expect(
          Object.values(parts).reduce((sum, part) => sum + part, 0),
          what,
        ).toBe(10_000);
      }
      const drops = (await home.events(id)).filter((e) => e.event === 'dropped');
      const isDropped = versions[1]?.droppedAt !== null;
      expect(drops, what).toHaveLength(isDropped ? 1 : 0);
      expect(stages.at(-1)?.shares.b === 0, what).toBe(isDropped);
      // Only a stop that came first keeps the version in, and then nobody is drawn any more.
      if (!isDropped) expect(test.state, what).toBe('ended');
    }
  });
});
