// The one writer of the modes and of the staff's lists (TAB3S03c), where no story tells it: what is
// refused leaves nothing, what a save looks at, and what happens when a save, a mode, a start and a
// return come at the same moment. In a database of its own, because the mode of a family is one row
// for the whole platform. What is in use and what it costs stand in rows of that database, so that a
// kind reads the platform as a real one does, over the connection it is given.
import { setTimeout as sleep } from 'node:timers/promises';
import { type AuthDb, authDb, platformApi, platformApiIn, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import type { LimitSpec, Mode } from '@erp/experiment-rules';
import {
  type By,
  columnsOf,
  defineTestKind,
  ExperimentError,
  policyOf,
  type Reader,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { policySeamForTests } from '../../../server/src/experiments/policy.ts';
import { platformRow } from '../../../server/test/experiments/platform-tests.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import {
  limitHistory,
  listKinds,
  policyIn,
  saveLimits,
  setMode,
} from '../../src/experiments/index.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

const STAFF_ID = newId();
const STAFF: By = { origin: 'staff', staffId: STAFF_ID };
const REASON = 'agreed with finance';
const FLOOR: LimitSpec = {
  code: 'floor',
  kind: 'never',
  act: 'charge',
  fact: 'price',
  op: 'at_least',
  value: { staff: true, type: 'number', min: 0, max: 100_000, suggested: 500 },
};
const WORDS: LimitSpec = {
  code: 'words',
  kind: 'never',
  act: 'charge',
  fact: 'word',
  op: 'none_of',
  value: { staff: true, type: 'list' },
};
const EACH: LimitSpec = {
  code: 'each',
  kind: 'most',
  act: 'charge',
  fact: 'price',
  op: 'at_most',
  value: { staff: true, type: 'number', per: 'currency', suggested: 900 },
};

let scratch: ScratchPlatform;
let db: AuthDb;
/** The owner of the tables, who may delete the row of a kind. */
let owner: AuthDb;
const kinds: string[] = [];

beforeAll(() => {
  scratch = createScratchPlatform('s03c');
  db = scratch.admin;
  owner = authDb('migrator', scratch.env);
}, SCRATCH_TIMEOUT_MS);
afterAll(() => scratch?.drop(), SCRATCH_TIMEOUT_MS);
beforeEach(async () => {
  // Each case begins without any row of a family.
  await owner.query(`delete from platform.experiment_kinds where kind like 'family:%'`);
});
afterEach(() => {
  for (const kind of kinds.splice(0)) removeTestKindForTests(kind);
});

const apiOf = (read: Reader) => {
  if (read.scope !== 'platform') throw new Error('a kind of the platform reads the platform');
  return read.platform;
};
const useKey = (kind: string, subject: string) => `use:${kind}:${subject}`;
/** Puts `ref` into use. */
const use = (conn: SqlRunner, kind: string, subject: string, ref: string) =>
  platformApiIn(conn).job_cursor_set(useKey(kind, subject), ref);
/** A ref and what it costs, which `facts` reads from the platform. */
async function priced(price: number): Promise<string> {
  const ref = `ref.${newId()}`;
  await platformApiIn(db).job_cursor_set(`price:${ref}`, String(price));
  return ref;
}

/** A kind that watches itself, so that its own limits are its whole list. */
function define(over: Partial<TestKind> = {}): string {
  const key = over.key ?? `policy_in.${newId().replaceAll('-', '')}`;
  defineTestKind({
    ...standIns().platform,
    watchedBy: 'kind',
    acts: ['charge'],
    limits: [FLOOR],
    current: async (read, subject) => {
      const ref = await apiOf(read).job_cursor_get(useKey(key, subject));
      return ref === null ? null : { ref, content: { words: ref } };
    },
    facts: async (read, { ref }) => ({
      price: Number(await apiOf(read).job_cursor_get(`price:${ref}`)),
      word: 'fair',
      currency: 'EUR',
    }),
    subjects: async () => ['s'],
    ...over,
    key,
  });
  kinds.push(key);
  return key;
}

type SaveInput = Parameters<typeof saveLimits>[1];
const inputOf = (
  kind: string,
  values: SaveInput['values'],
  expectedRev: number,
  reason = REASON,
): SaveInput => ({ kind, values, expectedRev, reason });
const save = (...of: Parameters<typeof inputOf>) =>
  db.transaction((tx) => saveLimits(tx, inputOf(...of), STAFF));
const mode = (target: string, to: Mode, expectedRev: number, by: By = STAFF) =>
  db.transaction((tx) => setMode(tx, { target, mode: to, expectedRev }, by));

/** All that is stored of a kind or a family. */
const storedOf = async (kind: string) => ({
  row: await db.query('select * from platform.experiment_kinds where kind = $1', [kind]),
  history: await db.query(
    'select * from platform.experiment_limit_history where kind = $1 order by limits_rev',
    [kind],
  ),
});
const revOf = async (kind: string) => Number((await storedOf(kind)).row[0]?.rev ?? 0);

/**
 * The refusal of `work`, whose transaction is committed all the same: what it wrote before it refused
 * would be there afterwards.
 */
async function refusal(work: (tx: SqlRunner) => Promise<unknown>): Promise<ExperimentError> {
  const error = await db.transaction((tx) =>
    work(tx).then(
      () => null,
      (thrown: unknown) => thrown,
    ),
  );
  expect(error).toBeInstanceOf(ExperimentError);
  return error as ExperimentError;
}

/** Writes a test down as it is, past every gate. */
async function placed(over: Partial<TestRow>): Promise<string> {
  const row = platformRow({ subject: 's', watchedBy: 'kind', ...over });
  const { names, marks, params } = columnsOf(row);
  await db.query(
    `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})`,
    params,
  );
  return row.id;
}
const versionsOf = (...refs: string[]): TestRow['versions'] =>
  refs.map((ref, i) => ({
    key: (['a', 'b', 'c', 'd'] as const)[i] as 'a',
    ref,
    content: { words: ref },
    droppedAt: null,
    dropCode: null,
  }));
const ENDED = `state = 'ended', outcome = 'returned', ended_at = now()`;
const end = (conn: SqlRunner, id: string) =>
  conn.query(`update platform.experiments set ${ENDED} where id = $1::uuid`, [id]);

const gate = () => {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
};
/** Waits until so many transactions of the admin role wait for a lock; another role does not see it. */
const waiting = (count: number) =>
  pollUntil(
    async () =>
      Number(
        (
          await db.query(
            `select count(*)::int as n from pg_stat_activity
              where datname = current_database() and wait_event_type = 'Lock'`,
          )
        )[0]?.n,
      ) >= count,
  );

describe('two at once', () => {
  it.each([
    ['without a row', false],
    ['with a row', true],
  ])(
    'two saves of the same revision, %s: one is saved, the other hears changed_since',
    async (_, hasRow) => {
      const kind = define();
      if (hasRow) await save(kind, { floor: 100 }, 0);
      const rev = hasRow ? 1 : 0;
      const ended = await Promise.allSettled([
        save(kind, { floor: 200 }, rev),
        save(kind, { floor: 300 }, rev),
      ]);
      expect(ended.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
      const lost = ended.find((one) => one.status === 'rejected');
      expect(lost?.reason).toMatchObject({ code: 'changed_since' });
      const { row, history } = await storedOf(kind);
      expect(row[0]).toMatchObject({ rev: rev + 1, limits_rev: rev + 1 });
      expect(history).toHaveLength(rev + 1);
      expect(history.at(-1)?.limits).toEqual(row[0]?.limits);
    },
  );

  it('staff read rev 0, then a lock makes the row: the first save and the first mode work', async () => {
    const [saved, moded] = [define(), define()];
    for (const kind of [saved, moded]) {
      await db.transaction((tx) => policyIn(tx, kind, 'share'));
      expect((await storedOf(kind)).row).toMatchObject([{ rev: 0, mode: null, limits_rev: 0 }]);
    }
    expect((await listKinds(db)).map(({ own }) => own.rev)).toEqual([0, 0]);
    expect(await save(saved, { floor: 100 }, 0)).toMatchObject({ rev: 1, limitsRev: 1 });
    expect(await mode(moded, 'ai_applies', 0)).toEqual({ rev: 1 });
    // The lock made the row of the family too.
    expect(await mode('family:text', 'staff_first', 0)).toEqual({ rev: 1 });
  });

  it.each([
    ['a save', (kind: string) => save(kind, { floor: 600 }, 1)],
    ['a mode of the kind', (kind: string) => mode(kind, 'staff_first', 1)],
    ['a mode of the family', () => mode('family:text', 'staff_first', 0)],
  ])('%s waits for a transaction that read with policyIn', async (_, change) => {
    const kind = define();
    await save(kind, { floor: 500 }, 0);
    // The row of the family is there: whoever makes it holds off the others until he is done.
    await db.transaction((tx) => policyIn(tx, kind, 'share'));
    const [read, hold] = [gate(), gate()];
    const log: string[] = [];
    const start = db.transaction(async (tx) => {
      const before = await policyIn(tx, kind, 'share');
      read.open();
      await hold.opened;
      expect(await policyIn(tx, kind, 'share')).toEqual(before);
      log.push('start');
    });
    await read.opened;
    // Two starts do not wait for each other.
    await db.transaction((tx) => policyIn(tx, kind, 'share'));
    const changed = change(kind).then(() => log.push('change'));
    await waiting(1);
    expect(log).toEqual([]);
    hold.open();
    await Promise.all([start, changed]);
    expect(log).toEqual(['start', 'change']);
  });

  it('two families and a followed kind, wanted in opposite orders: no deadlock', async () => {
    // By key the follower comes last and its leader first; the families lie between them.
    const leader = define({ key: 'a.policy_in.leader', family: 'price' });
    const follower = define({ key: 'z.policy_in.follower', family: 'offer', follows: leader });
    const other = define({ key: 'b.policy_in.other', family: 'offer' });
    const revs = new Map<string, number>();
    const change = async (target: string, to: Mode) => {
      const expectedRev = revs.get(target) ?? 0;
      revs.set(target, (await mode(target, to, expectedRev)).rev);
    };
    for (let round = 0; round < 40; round += 1) {
      const to: Mode = round % 2 ? 'ai_applies' : 'staff_first';
      const work = [
        () => db.transaction((tx) => policyIn(tx, follower, 'update')),
        () => change('family:price', to),
        () => change('family:offer', to),
        () => db.transaction((tx) => policyIn(tx, other, 'share')),
      ];
      const asked = round % 4 < 2 ? work : work.reverse();
      await Promise.all(asked.map((one) => one()));
    }
    expect(await revOf('family:price')).toBe(40);
    expect(await revOf('family:offer')).toBe(40);
  });

  it('a kind and the one it follows, both without any row: each is made at its turn, no deadlock', async () => {
    for (let round = 0; round < 40; round += 1) {
      const leader = define({ key: `z.policy_in.${round}`, family: 'plan' });
      const follower = define({ key: `m.policy_in.${round}`, follows: leader });
      await owner.query(`delete from platform.experiment_kinds where kind = 'family:plan'`);
      const both = round % 2 ? [leader, follower] : [follower, leader];
      const modes = await Promise.all(
        both.map((kind) => db.transaction((tx) => policyIn(tx, kind, 'share'))),
      );
      expect(modes.map((one) => one.mode)).toEqual(['staff_first', 'staff_first']);
    }
  });

  it('the first mode of a family and policyIn of a kind without a row, 100 times: seen, or it waits', {
    timeout: 60_000,
  }, async () => {
    const seen = { seen: 0, waits: 0 };
    const familyIn = async (tx: SqlRunner) =>
      (
        await tx.query(
          `select mode, rev from platform.experiment_kinds where kind = 'family:offer'`,
        )
      )[0];
    // Who comes first is chance: it goes on after the 100 rounds until both orders came, 1,000 at most.
    let round = 0;
    for (; round < 100 || (!(seen.seen && seen.waits) && round < 1_000); round += 1) {
      const kind = define({ family: 'offer' });
      await owner.query(`delete from platform.experiment_kinds where kind = 'family:offer'`);
      const log: string[] = [];
      const start = () =>
        db.transaction(async (tx) => {
          await policyIn(tx, kind, 'share');
          const first = await familyIn(tx);
          await tx.query('select pg_sleep(0.002)');
          // Nothing moved while the transaction was open.
          expect(await familyIn(tx)).toEqual(first);
          log.push('start');
          return first;
        });
      const change = () => mode('family:offer', 'ai_applies', 0).then(() => log.push('mode'));
      // The second one comes 0 to 3 ms after the first, so that each order meets each moment.
      const later = <T>(work: () => Promise<T>) => sleep(Math.floor(round / 2) % 4).then(work);
      const both = round % 2 ? [start(), later(change)] : [later(start), change()];
      const [row] = await Promise.all(both);
      if ((row as { rev: number }).rev === 0) {
        expect(log).toEqual(['start', 'mode']);
        seen.waits += 1;
      } else {
        expect(row).toEqual({ mode: 'ai_applies', rev: 1 });
        seen.seen += 1;
      }
      expect(await familyIn(db)).toEqual({ mode: 'ai_applies', rev: 1 });
    }
    expect(seen.seen + seen.waits).toBe(round);
    expect(seen.waits).toBeGreaterThan(0);
    expect(seen.seen).toBeGreaterThan(0);
  });

  it('eight saves of kinds that read the platform: the pool of 4 is enough', {
    timeout: 20_000,
  }, async () => {
    // In the shared database, whose pool a kind would take a second connection from.
    const shared = authDb('admin');
    const ref = `ref.${newId()}`;
    const asked = new Set<string>();
    const eight = Array.from({ length: 8 }, () => {
      const kind = define({
        limits: [FLOOR, EACH],
        currencies: async (read) => {
          await apiOf(read).job_cursor_get('any');
          return ['EUR'];
        },
        facts: async (read) => {
          asked.add(kind);
          return { price: Number(await apiOf(read).job_cursor_get(ref)), currency: 'EUR' };
        },
      });
      return kind;
    });
    const names = [ref, ...eight.map((kind) => useKey(kind, 's'))];
    try {
      await platformApiIn(shared).job_cursor_set(ref, '700');
      for (const kind of eight) await use(shared, kind, 's', ref);
      const saves = await Promise.all(
        eight.map((kind) =>
          shared.transaction((tx) =>
            saveLimits(tx, inputOf(kind, { floor: 600, 'each:EUR': 800 }, 0), STAFF),
          ),
        ),
      );
      expect(saves).toEqual(
        Array(8).fill({ rev: 1, limitsRev: 1, complete: true, openTests: 'checked' }),
      );
      expect(asked.size).toBe(8);
    } finally {
      await withConn('migrator', 'platform', async (c) => {
        for (const table of ['experiment_kinds', 'experiment_limit_history']) {
          await c.query(`delete from platform.${table} where kind = any($1::text[])`, [eight]);
        }
        await c.query('delete from platform.job_cursors where name = any($1::text[])', [names]);
      });
    }
  });
});

describe('a refusal', () => {
  it('leaves row, revision and history as they are, also when its transaction is committed', async () => {
    const ref = await priced(550);
    const kind = define({ limits: [FLOOR, WORDS] });
    await use(db, kind, 's', ref);
    await save(kind, { floor: 500, words: ['foul'] }, 0);
    const id = await placed({ kind, versions: versionsOf(ref, await priced(560)) });
    const before = await storedOf(kind);
    const long = Array.from({ length: 40 }, (_, i) => `${i}`.padEnd(500, 'x'));
    const wrong: [string, SaveInput, unknown][] = [
      ['an unknown code', inputOf(kind, { none: 1 }, 1), { path: 'none', code: 'unknown_code' }],
      ['a wrong type', inputOf(kind, { floor: '1' }, 1), { path: 'floor', code: 'wrong_type' }],
      ['below the bound', inputOf(kind, { floor: -1 }, 1), { path: 'floor', code: 'below_min' }],
      ['a short reason', inputOf(kind, {}, 1, ' ok '), { path: 'reason', code: 'length' }],
      ['a long one', inputOf(kind, {}, 1, 'x'.repeat(501)), { path: 'reason', code: 'length' }],
      [
        'a text no database stores',
        inputOf(kind, { words: ['a\u0000b'] }, 1),
        { path: 'words', code: 'characters' },
      ],
      ['a list too large', inputOf(kind, { words: long }, 1), { path: 'values', code: 'size' }],
    ];
    for (const [what, input, issue] of wrong) {
      const error = await refusal((tx) => saveLimits(tx, input, STAFF));
      expect(error, what).toMatchObject({ code: 'invalid', issues: [issue] });
      expect(await storedOf(kind), what).toEqual(before);
    }
    const other: [string, SaveInput, Partial<ExperimentError>][] = [
      ['an old rev', inputOf(kind, {}, 0), { code: 'changed_since' }],
      ['a rev to come', inputOf(kind, {}, 2), { code: 'changed_since' }],
      [
        'a value removed in a test',
        inputOf(kind, { floor: null }, 1),
        { code: 'in_test', issues: [{ path: 'floor', code: 'in_test' }] },
      ],
      [
        'a value something in use breaks',
        inputOf(kind, { floor: 551 }, 1),
        { code: 'in_use_breaks', detail: [{ subject: 's', ref, code: 'floor' }] },
      ],
      ['no such kind', inputOf('policy_in.none', {}, 0), { code: 'unknown_kind' }],
      ['a family has no list', inputOf('family:text', {}, 0), { code: 'unknown_kind' }],
    ];
    for (const [what, input, expected] of other) {
      const error = await refusal((tx) => saveLimits(tx, input, STAFF));
      expect(error, what).toMatchObject(expected);
      expect(await storedOf(kind), what).toEqual(before);
    }
    for (const [target, expectedRev, code] of [
      [kind, 0, 'changed_since'],
      ['policy_in.none', 0, 'unknown_kind'],
      ['family:none', 0, 'unknown_kind'],
      ['family:text', 1, 'changed_since'],
    ] as const) {
      const input = { target, mode: 'ai_applies', expectedRev } as const;
      expect((await refusal((tx) => setMode(tx, input, STAFF))).code, target).toBe(code);
      expect(await storedOf(kind)).toEqual(before);
    }
    expect((await storedOf('family:text')).row[0]?.mode ?? null).toBeNull();
    await end(db, id);
    await save(kind, { floor: null }, 1);
  });

  it('the AI, a kind and the watch neither save nor set', async () => {
    const kind = define();
    for (const origin of ['ai', 'kind', 'watch'] as const) {
      const by: By = { origin };
      const saving = await refusal((tx) => saveLimits(tx, inputOf(kind, { floor: 1 }, 0), by));
      expect(saving.code, origin).toBe('staff_only');
      for (const target of [kind, 'family:text']) {
        const input = { target, mode: 'ai_applies', expectedRev: 0 } as const;
        expect((await refusal((tx) => setMode(tx, input, by))).code, origin).toBe('staff_only');
      }
    }
    expect(await storedOf(kind)).toEqual({ row: [], history: [] });
    expect(await storedOf('family:text')).toEqual({ row: [], history: [] });
  });
});

describe('saveLimits', () => {
  it('takes a part: a value sets, null removes, the rest stays; it also confirms alone', async () => {
    const kind = define({ limits: [FLOOR, WORDS] });
    const valuesOf = async () => (await storedOf(kind)).row[0]?.limits;
    expect(await save(kind, {}, 0)).toMatchObject({ rev: 1, limitsRev: 1, complete: false });
    expect((await storedOf(kind)).row[0]).toMatchObject({ confirmed_by: STAFF_ID });
    expect((await save(kind, { floor: 500 }, 1)).complete).toBe(false);
    expect((await save(kind, { words: ['foul'] }, 2)).complete).toBe(true);
    expect(await valuesOf()).toEqual({ floor: 500, words: ['foul'] });
    expect((await save(kind, { floor: null }, 3)).complete).toBe(false);
    expect(await valuesOf()).toEqual({ words: ['foul'] });
    expect(await save(kind, {}, 4)).toMatchObject({ rev: 5, limitsRev: 5 });
    expect(await valuesOf()).toEqual({ words: ['foul'] });
  });

  it('null for a value that is not stored removes nothing, also while a test is open', async () => {
    const kind = define({ limits: [FLOOR, WORDS] });
    const [ref, next] = [await priced(550), await priced(560)];
    await save(kind, { words: [] }, 0);
    await placed({ kind, versions: versionsOf(ref, next) });
    // A code the kind no longer has can be named too.
    expect(await save(kind, { floor: null, gone: null }, 1)).toMatchObject({ rev: 2 });
    expect((await storedOf(kind)).row[0]?.limits).toEqual({ words: [] });
    expect(
      (await refusal((tx) => saveLimits(tx, inputOf(kind, { words: null }, 2), STAFF))).code,
    ).toBe('in_test');
  });

  it('looks at each subject the kind names, of an open test and of an apply that stands', async () => {
    const cheap = await priced(100);
    const dear = await priced(900);
    const kind = define({ subjects: async () => ['named', 'nothing in use'] });
    for (const subject of ['named', 'tested', 'applied', 'undone', 'unknown']) {
      await use(db, kind, subject, cheap);
    }
    await placed({ kind, subject: 'tested', versions: versionsOf(dear, cheap) });
    const applied = (subject: string, undone: boolean) =>
      db.query(
        `insert into platform.experiment_applies
           (id, kind, subject, version, before, after, by, staff_id, reason,
            undone_at, undone_by, undone_staff_id, undo_code)
         values ($1::uuid, $2, $3, 'ref', '{}', '{}', 'staff', $4::uuid, 'by hand',
                 case when $5::bool then now() end, case when $5::bool then 'staff' end,
                 case when $5::bool then $4::uuid end, case when $5::bool then 'by_staff' end)`,
        [newId(), kind, subject, STAFF_ID, undone],
      );
    await applied('applied', false);
    await applied('applied', true);
    await applied('undone', true);
    const error = await refusal((tx) => saveLimits(tx, inputOf(kind, { floor: 500 }, 0), STAFF));
    const breaks = error.detail as { subject: string; ref: string; code: string }[];
    expect(breaks.map(({ subject }) => subject).sort()).toEqual(['applied', 'named', 'tested']);
    // Each once, though a version of a test and what is in use may be the same.
    for (const one of breaks) expect(one).toMatchObject({ ref: cheap, code: 'floor' });
  });

  it('asks every act of the kind but those of the engine, and facts that throw break', async () => {
    const asked: string[] = [];
    const kind = define({
      acts: ['charge', 'test.stage', 'send'],
      limits: [FLOOR, { ...FLOOR, code: 'send_floor', act: 'send', op: 'below' }],
      facts: async (_read, { ref }, act) => {
        asked.push(act);
        if (ref === 'throws') throw new Error('the code of the kind fails');
        return { price: 700 };
      },
    });
    await use(db, kind, 's', 'known');
    await save(kind, { floor: 600 }, 0);
    expect(asked).toEqual(['charge', 'send']);
    const second = await refusal((tx) =>
      saveLimits(tx, inputOf(kind, { send_floor: 700 }, 1), STAFF),
    );
    expect(second.detail).toEqual([{ subject: 's', ref: 'known', code: 'send_floor' }]);
    await use(db, kind, 's', 'throws');
    const thrown = await refusal((tx) => saveLimits(tx, inputOf(kind, {}, 1), STAFF));
    expect(thrown).toMatchObject({
      code: 'in_use_breaks',
      detail: [{ subject: 's', ref: 'throws', code: 'floor' }],
    });
  });

  it('a floor above the old version is refused while the winner is watched, not after', async () => {
    const [old, winner] = [await priced(500), await priced(900)];
    const kind = define();
    await use(db, kind, 's', winner);
    const id = await placed({
      ...{ kind, state: 'watching', winner: 'b' },
      versions: versionsOf(old, winner),
    });
    const error = await refusal((tx) => saveLimits(tx, inputOf(kind, { floor: 600 }, 0), STAFF));
    expect(error.detail).toEqual([{ subject: 's', ref: old, code: 'floor' }]);
    await end(db, id);
    await save(kind, { floor: 600 }, 0);
  });

  it('a floor above the old version at once with the undo of the winner: always refused', async () => {
    const [old, winner] = [await priced(500), await priced(900)];
    for (let round = 0; round < 20; round += 1) {
      const kind = define();
      await use(db, kind, 's', winner);
      const id = await placed({
        ...{ kind, state: 'watching', winner: 'b' },
        versions: versionsOf(old, winner),
      });
      const undo = () =>
        db.transaction(async (tx) => {
          await tx.query('select 1 from platform.experiments where id = $1::uuid for update', [id]);
          // Every second one takes no lock on the list: a return that does not ask it is seen too.
          if (round % 4 < 2) await policyIn(tx, kind, 'share');
          await use(tx, kind, 's', old);
          await end(tx, id);
        });
      const saving = () =>
        save(kind, { floor: 600 }, 0).then(
          () => 'saved',
          (error: ExperimentError) => error.code,
        );
      const both = round % 2 ? [saving(), undo()] : [undo(), saving()];
      expect((await Promise.all(both))[round % 2 ? 0 : 1], `round ${round}`).toBe('in_use_breaks');
      expect((await storedOf(kind)).history).toEqual([]);
    }
  });

  it('of a kind of the tenants nothing is asked, and an open test is one of the index', async () => {
    const never = async () => {
      throw new Error('nobody knows the tenant here');
    };
    const kind = define({ scope: 'tenant', current: never, facts: never, subjects: never });
    expect(await save(kind, { floor: 500 }, 0)).toEqual({
      ...{ rev: 1, limitsRev: 1, complete: true },
      openTests: 'checked_later',
    });
    const testId = newId();
    await db.query(
      `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
       values ($1::uuid, $2::uuid, $3, 'draft', 1)`,
      [newId(), testId, kind],
    );
    const setState = (state: string, outcome: string | null) =>
      db.query(
        `update platform.experiment_index set state = $2, outcome = $3 where test_id = $1::uuid`,
        [testId, state, outcome],
      );
    let rev = 1;
    for (const state of ['running', 'waits', 'watching']) {
      await setState(state, null);
      const removing = inputOf(kind, { floor: null }, rev);
      expect((await refusal((tx) => saveLimits(tx, removing, STAFF))).code, state).toBe('in_test');
      const more = await save(kind, { floor: 500 + rev }, rev);
      expect(more.openTests).toBe('checked_later');
      rev = more.rev;
    }
    await setState('ended', 'stopped');
    expect(await save(kind, { floor: null }, rev)).toMatchObject({ complete: false });
  });
});

describe('setMode', () => {
  it('of a family takes away the modes of its kinds, registered or not, and of no other', async () => {
    const own = define({ family: 'automation' });
    const withoutRow = define({ family: 'automation' });
    const text = define();
    // An automation another process knows, and a row whose family nobody can say.
    const unknown = 'automation:policy_in.elsewhere';
    const nobody = 'policy_in.nobody';
    for (const kind of [own, text]) await mode(kind, 'ai_applies', 0);
    for (const kind of [unknown, nobody]) {
      await db.query(
        `insert into platform.experiment_kinds (kind, mode, rev) values ($1, 'ai_applies', 4)`,
        [kind],
      );
    }
    expect(await mode('family:automation', 'staff_first', 0)).toEqual({ rev: 1 });
    const modes = async (kind: string) =>
      (await storedOf(kind)).row.map(({ mode: stored, rev }) => [stored, rev]);
    expect(await modes(own)).toEqual([[null, 2]]);
    expect(await modes(unknown)).toEqual([[null, 5]]);
    expect(await modes(withoutRow)).toEqual([]);
    expect(await modes(text)).toEqual([['ai_applies', 1]]);
    expect(await modes(nobody)).toEqual([['ai_applies', 4]]);
    // A row without a mode is left as it is.
    await mode('family:automation', 'ai_applies', 1);
    expect(await modes(own)).toEqual([[null, 2]]);
  });

  it('of a kind that another one follows works before the kind is registered', async () => {
    const leader = 'policy_in.to_come';
    expect((await refusal((tx) => setMode(tx, target(leader), STAFF))).code).toBe('unknown_kind');
    const kind = define({ follows: leader });
    await save(kind, { floor: 1 }, 0);
    await mode(leader, 'ai_applies', 0);
    expect((await db.transaction((tx) => policyIn(tx, kind, 'share'))).mode).toBe('ai_applies');
    await mode(leader, 'staff_first', 1);
    expect((await db.transaction((tx) => policyIn(tx, kind, 'share'))).mode).toBe('staff_first');
  });
  const target = (of: string) => ({ target: of, mode: 'ai_applies', expectedRev: 0 }) as const;
});

describe('what is read', () => {
  it('policyIn answers what policyOf answers', async () => {
    const leader = define({ family: 'price' });
    const list = [
      leader,
      define({ follows: leader }),
      define({ follows: 'policy_in.not_registered' }),
      define({ family: 'automation' }),
      define({ limits: [EACH], currencies: async () => ['EUR', 'SEK'] }),
      define({ watchedBy: 'engine' }),
      define(),
    ];
    const api = platformApi('admin', scratch.env);
    const undo = policySeamForTests({
      policy: (kind) => api.experiment_policy(kind),
      off: (kind, tenantId) => api.experiment_off(kind, tenantId),
    });
    const compare = async () => {
      const modes: Mode[] = [];
      for (const kind of [...list, 'policy_in.unknown']) {
        const inside = await db.transaction((tx) => policyIn(tx, kind, 'share'));
        expect(await policyOf(kind, { fresh: true })).toMatchObject(inside);
        modes.push(inside.mode);
      }
      return modes;
    };
    try {
      expect(new Set(await compare())).toEqual(new Set(['staff_first']));
      for (const kind of list.filter((one) => one !== list[4])) await save(kind, { floor: 5 }, 0);
      await save(list[4] as string, { 'each:EUR': 5, 'each:SEK': 5 }, 0);
      await mode(leader, 'ai_applies', 1);
      await mode('family:text', 'ai_applies', 0);
      const [ai, staff] = ['ai_applies', 'staff_first'];
      expect(await compare()).toEqual([ai, ai, staff, ai, ai, staff, ai, staff]);
    } finally {
      undo();
    }
  });

  it('listKinds shows each registered kind with what staff may change', async () => {
    const leader = define({ family: 'price', limits: [FLOOR, WORDS, EACH] });
    const kind = define({
      follows: leader,
      family: 'offer',
      watchedBy: 'engine',
      limits: [FLOOR, EACH],
      currencies: async () => ['EUR', 'SEK'],
    });
    await save(kind, { floor: 700, 'each:EUR': 800 }, 0);
    await mode(leader, 'ai_applies', 0);
    await mode('family:price', 'staff_first', 0);
    await mode(leader, 'ai_applies', 2);
    await mode(kind, 'ai_applies', 1);
    const byFamily = { family: 'price', stored: 'staff_first', rev: 1 };
    expect(await listKinds(db)).toEqual([
      {
        ...{ kind: leader, family: 'price', scope: 'platform', mode: 'staff_first' },
        ...{ watchedBy: 'kind', own: { stored: 'ai_applies', rev: 3 }, follows: null, byFamily },
        ...{ limitsRev: 0, values: {}, complete: false },
        missing: ['floor', 'words', 'each'],
        // No currency is in use, so no code of `each` could be saved.
        suggested: { floor: 500 },
      },
      {
        ...{ kind, family: 'offer', scope: 'platform', mode: 'staff_first' },
        ...{ watchedBy: 'engine', own: { stored: 'ai_applies', rev: 2 } },
        follows: { kind: leader, stored: 'ai_applies', rev: 3 },
        byFamily,
        ...{ limitsRev: 1, values: { floor: 700, 'each:EUR': 800 }, complete: false },
        missing: ['each:SEK', 'test_share_most', 'tests_at_once_most'],
        suggested: {
          ...{ floor: 500, 'each:EUR': 900, 'each:SEK': 900 },
          ...{ test_share_most: 2_000, tests_at_once_most: 3 },
        },
      },
    ]);
    const { suggested } = (await listKinds(db))[1] as { suggested: SaveInput['values'] };
    expect(await save(kind, suggested, 2)).toMatchObject({ complete: true });
    expect((await listKinds(db))[1]).toMatchObject({ mode: 'ai_applies', missing: [] });
  });

  it('limitHistory answers the lists newest first, page by page, with who and why', async () => {
    const [kind, other] = [define(), define()];
    const before = Date.now();
    for (let rev = 0; rev < 5; rev += 1) await save(kind, { floor: rev }, rev, `  number ${rev} `);
    await save(other, { floor: 9 }, 0);
    const first = await limitHistory(db, kind, { limit: 2 });
    expect(first).toEqual(
      [4, 3].map((n) => ({
        limitsRev: n + 1,
        limits: { floor: n },
        by: STAFF_ID,
        reason: `number ${n}`,
        at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/),
      })),
    );
    expect(Date.parse(first[0]?.at ?? '')).toBeGreaterThanOrEqual(before - 1_000);
    const rest = await limitHistory(db, kind, { before: 4, limit: 50 });
    expect(rest.map(({ limitsRev }) => limitsRev)).toEqual([3, 2, 1]);
    expect(await limitHistory(db, kind, { before: 1, limit: 50 })).toEqual([]);
  });
});
