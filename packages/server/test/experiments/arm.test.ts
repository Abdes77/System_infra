// `armFor` (TAB3S06a), where no story tells it: when it draws and what it asks of the kind, a visitor
// who becomes a person, how old an answer may be, what is left when something fails or hangs, the
// switch, and how many statements one ask costs. The clock and some faults are seams; the rows are real.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import { checkFacts } from '@erp/experiment-rules';
import { drawArm, type OpenTest, type VersionKey } from '@erp/experiments';
import { type Arm, armFor, forgetOpenTests, type TestRow } from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tenantTakesPart } from '../../src/experiments/arm.ts';
import type { TestKind } from '../../src/experiments/kinds.ts';
import { openSeamForTests, openTests } from '../../src/experiments/open.ts';
import { policyOf, policySeamForTests } from '../../src/experiments/policy.ts';
import { dbFaults } from './faulty-db.ts';
import {
  changePlatformTest,
  deletePlatformTests,
  platformUnits,
  storedPlatformTest,
} from './platform-tests.ts';
import { forgetPricedKinds, priced, pricedKind, saveList, touchesOf } from './priced-kinds.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
vi.mock('@erp/experiment-rules', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/experiment-rules')>();
  return { ...real, checkFacts: vi.fn(real.checkFacts) };
});

const HOUR = 3_600_000;
const NOTE = 'experiment_unit_note';
const never = () => new Promise<never>(() => {});
const user = () => {
  const userId = newId();
  return { unit: `user:${userId}`, userId };
};
const switched: string[] = [];
const tenants: string[] = [];

/** The clock of the seam. */
let now = 0;
let undo: () => void;
/** The refs the kind was asked for the facts of. */
let asked: string[] = [];
/** Before the kind answers with the facts of this version. */
let beforeFacts: (ref: string) => Promise<void> | void = () => {};

beforeEach(() => {
  now = Date.now();
  asked = [];
  beforeFacts = () => {};
  vi.mocked(checkFacts).mockClear();
  undo = openSeamForTests({ clock: () => now });
});
afterEach(() => {
  undo();
  Object.assign(dbFaults, { touch: null, note: null, unreadable: false, asked: null });
});
afterAll(async () => {
  await deletePlatformTests();
  await forgetPricedKinds();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_switches where scope = any($1::text[])', [switched]),
  );
  for (const id of tenants) await purgeTenant(id);
});

type Known = Parameters<typeof priced>[number];
/** What is in use without a test. */
const NOW = { ref: 'now', content: { price: 1_000, discount: 0 } };

/** A kind with a complete list whose facts are the content of a version. */
async function makeKind(over: Partial<TestKind> = {}) {
  const kind = pricedKind('platform', {
    current: async () => NOW,
    facts: async (_read, { ref, content }) => {
      asked.push(ref);
      await beforeFacts(ref);
      return content as Record<string, number>;
    },
    ...over,
  });
  return { kind, limitsRev: await saveList(kind, { price_floor: 500, discount_most: 50 }) };
}

/** An open test of a kind of its own; `b` is as `known` says. This process has not read it yet. */
async function makeTest({
  known = {},
  kindOver,
  ...over
}: Partial<TestRow> & { known?: Known; kindOver?: Partial<TestKind> } = {}): Promise<OpenTest> {
  const test = await storedPlatformTest({
    ...(await makeKind(kindOver)),
    subject: 's',
    versions: priced({}, known),
    watchedUntil: new Date(now + HOUR).toISOString(),
    ...over,
  });
  forgetOpenTests();
  return test;
}
const WATCHED = {
  state: 'watching',
  winner: 'b',
  stages: [{ no: 1, from: new Date().toISOString(), shares: { a: 1_000, b: 9_000 } }],
} as const satisfies Partial<TestRow>;

/** A visitor nobody noted, whose draw is `version` in the newest stage. */
function visitorOf(test: OpenTest, version: VersionKey = 'b'): string {
  for (;;) {
    const unit = `visitor:${newId()}`;
    if (drawArm(test, unit).version === version) return unit;
  }
}
type Ask = Parameters<typeof armFor>[0];
const ask = (test: Pick<OpenTest, 'kind'>, unit: string | null, more: Partial<Ask> = {}) =>
  armFor({ kind: test.kind, subject: 's', unit, act: 'use', ...more });

const given = ({ version, counts, why }: Arm) => [version, counts, why];
const DRAWN = ['b', 'b', 'drawn'];
const OLD = ['a', null, 'paused'];
const NONE: Arm = {
  testId: null,
  version: 'none',
  ref: null,
  content: null,
  counts: null,
  why: 'paused',
};
const notes = () => (dbFaults.asked ?? []).filter((name) => name === NOTE);
const rowsOf = async (test: OpenTest) =>
  (await platformUnits(test.id)).map(({ unit, version, counted }) => ({ unit, version, counted }));

/** The answers of `asks`, which all come within 2 seconds of the real clock. */
async function inTime(...asks: (() => Promise<Arm>)[]): Promise<Arm[]> {
  const begun = performance.now();
  const answers = await Promise.all(asks.map((one) => one()));
  expect(performance.now() - begun).toBeLessThan(2_000);
  return answers;
}

describe('the draw, the check and the facts', () => {
  it('draws, notes and asks the kind nothing beyond what is in use before the rules reach the draw', async () => {
    const late = { watchedUntil: new Date(now - 1).toISOString() };
    const cases: [string, Partial<TestRow>, string][] = [
      ['returning', { ...WATCHED, returnWanted: 'price_floor' }, 'returning'],
      ['a silent watcher', late, 'paused'],
      ['nobody confirmed it yet', { watchedUntil: null }, 'paused'],
      ['another list', { limitsRev: 7 }, 'paused'],
      ['no list on the test', { limitsRev: null }, 'paused'],
    ];
    for (const [name, over, why] of cases) {
      const test = await makeTest(over);
      asked = [];
      dbFaults.asked = [];
      const answer = await ask(test, visitorOf(test));
      expect(given(answer), name).toEqual(['a', null, why]);
      expect(answer, name).toMatchObject({ testId: test.id, ref: 'ref-0' });
      expect(notes(), name).toEqual([]);
      expect(asked, name).toEqual(['ref-0']);
      expect(await rowsOf(test), name).toEqual([]);
    }
  });

  it('pauses a test that was never checked against a list, also while nobody has saved one', async () => {
    const kind = pricedKind('platform');
    const test = await makeTest({
      kind,
      limitsRev: null,
      waived: ['price_floor', 'discount_most'],
    });
    expect(given(await ask(test, visitorOf(test)))).toEqual(OLD);
    await changePlatformTest(test.id, { limitsRev: 0 });
    expect(given(await ask(test, visitorOf(test), { fresh: true }))).toEqual(DRAWN);
  });

  it('draws once and asks once for each version: only the drawn one, or that one and `a`', async () => {
    for (const [known, refs, answer] of [
      [{}, ['ref-1'], DRAWN],
      [{ discount: 80 }, ['ref-1', 'ref-0'], ['a', 'b', 'refused']],
    ] as const) {
      const test = await makeTest({ known });
      asked = [];
      dbFaults.asked = [];
      vi.mocked(checkFacts).mockClear();
      expect(given(await ask(test, visitorOf(test)))).toEqual(answer);
      expect(notes()).toHaveLength(1);
      expect(asked).toEqual(refs);
      expect(checkFacts).toHaveBeenCalledTimes(refs.length);
    }
  });

  it('hands the act and what the caller knows to the kind', async () => {
    const facts = vi.fn(async () => ({ price: 1_000, discount: 0 }));
    const test = await makeTest({ kindOver: { facts } });
    await ask(test, visitorOf(test), { facts: { seats: 3 } });
    expect(facts.mock.calls).toEqual([
      [
        expect.objectContaining({ scope: 'platform' }),
        expect.objectContaining({ ref: 'ref-1' }),
        'use',
        { seats: 3 },
      ],
    ]);
  });

  it('gives what is in use without a test, and nothing when nothing is', async () => {
    const { kind } = await makeKind();
    const inUse = { testId: null, version: 'a', ...NOW, counts: null, why: 'no_test' };
    expect(await ask({ kind }, 'visitor:x')).toEqual(inUse);
    expect(await ask({ kind }, null, { fresh: true })).toEqual(inUse);

    const { kind: empty } = await makeKind({ current: async () => null });
    expect(await ask({ kind: empty }, 'visitor:x')).toEqual({ ...NONE, why: 'no_test' });
    expect(await touchesOf(empty)).toEqual([]);
  });

  it('gives nothing when `a` is refused too, and reports the touch of each', async () => {
    const versions = priced({ price: 100 }, { discount: 80 });
    const test = await makeTest({ versions });
    const answer = await ask(test, visitorOf(test));
    expect(answer).toEqual({ ...NONE, testId: test.id, counts: 'b', why: 'none_allowed' });
    expect(await touchesOf(test.kind)).toMatchObject([
      { testId: test.id, version: 'a', code: 'price_floor', n: 1 },
      { testId: test.id, version: 'b', code: 'discount_most', n: 1 },
    ]);
  });

  it('gives the watched winner when an act breaks a limit for `a` alone, also with `fresh`', async () => {
    const kindOver: Partial<TestKind> = {
      // What the caller asks for costs less with the old version.
      facts: async (_read, { ref }, _act, asked) => ({
        price: ref === 'ref-0' && asked !== null ? 100 : 1_000,
        discount: 0,
      }),
    };
    const more = { facts: { seats: 3 } };
    for (const fresh of [false, true]) {
      const test = await makeTest({ ...WATCHED, kindOver });
      const unit = visitorOf(test, 'a');
      expect(given(await ask(test, unit, { fresh }))).toEqual(['a', 'a', 'drawn']);
      const instead = { version: 'b', ref: 'ref-1', counts: 'a', why: 'refused' };
      expect(await ask(test, unit, { fresh, ...more })).toMatchObject(instead);
      expect(await touchesOf(test.kind)).toMatchObject([
        { version: 'a', code: 'price_floor', n: 1 },
      ]);
      // The old version is what is in use while the test is going back, and nothing stands in for it.
      await changePlatformTest(test.id, { returnWanted: 'price_floor' });
      forgetOpenTests();
      expect(given(await ask(test, unit, { fresh, ...more }))).toEqual([
        'none',
        null,
        'none_allowed',
      ]);
    }
  });

  it('refuses an act the kind does not have, and a kind this process does not know', async () => {
    const test = await makeTest();
    expect(given(await ask(test, visitorOf(test), { act: 'other' }))).toEqual([
      'none',
      'b',
      'none_allowed',
    ]);
    expect(await touchesOf(test.kind)).toMatchObject([
      { version: 'a', code: 'unknown_act', n: 1 },
      { version: 'b', code: 'unknown_act', n: 1 },
    ]);
    expect((await ask({ kind: 'nobody.knows' }, 'visitor:x')).version).toBe('none');
    const ofTenant = pricedKind('tenant', { current: async () => NOW });
    expect((await ask({ kind: ofTenant }, 'visitor:x')).version).toBe('none');
  });

  it('gives the content of the stored version, also when a new stage would draw another', async () => {
    const test = await makeTest({ known: { price: 700 } });
    const unit = visitorOf(test);
    await ask(test, unit);
    const from = new Date().toISOString();
    const stages = [...test.stages, { no: 2, from, shares: { a: 10_000, b: 0 } }];
    await changePlatformTest(test.id, { stages });
    for (const fresh of [true, false]) {
      expect(await ask(test, unit, { fresh })).toEqual({
        testId: test.id,
        version: 'b',
        ref: 'ref-1',
        content: { price: 700, discount: 0 },
        counts: 'b',
        why: 'drawn',
      });
    }
  });

  it('refuses a mistake of the caller before anything is read', async () => {
    const test = await makeTest();
    dbFaults.asked = [];
    for (const [unit, more] of [
      ['', {}],
      ['somebody@example.com', {}],
      ['user:x', { before: 'visitor:x' }],
      ['user:x', { before: 'v@x', userId: newId() }],
    ] as const) {
      await expect(ask(test, unit, more)).rejects.toThrow(TypeError);
    }
    expect(dbFaults.asked).toEqual([]);
  });

  it('counts nobody of a company without the feature', async () => {
    const [has, hasNot] = [await createTestTenant(), await createTestTenant()];
    tenants.push(has.tenantId, hasNot.tenantId);
    await grantTenantFeature(has.tenantId, 'experiments.core');
    const test = await makeTest();
    const units = [visitorOf(test), visitorOf(test)] as const;
    expect(given(await ask(test, units[0], { tenantId: has.tenantId }))).toEqual(DRAWN);
    expect(given(await ask(test, units[1], { tenantId: hasNot.tenantId }))).toEqual([
      'a',
      null,
      'not_taking_part',
    ]);
    expect(await rowsOf(test)).toEqual([{ unit: units[0], version: 'b', counted: true }]);
  });

  it('answers a hundred asks at once for one unit alike, with one row', async () => {
    const test = await makeTest();
    const unit = visitorOf(test);
    const answers = await Promise.all(Array.from({ length: 100 }, () => ask(test, unit)));
    expect(new Set(answers.map((one) => given(one).join()))).toEqual(new Set([DRAWN.join()]));
    expect(await rowsOf(test)).toEqual([{ unit, version: 'b', counted: true }]);
  });

  it('costs no statement without a test, and one for a known unit', async () => {
    const { kind } = await makeKind();
    const test = await makeTest();
    const unit = visitorOf(test);
    await ask({ kind }, 'visitor:x');
    await ask(test, unit);
    dbFaults.asked = [];
    await ask({ kind }, 'visitor:x');
    expect(dbFaults.asked).toEqual([]);
    await ask(test, unit);
    expect(dbFaults.asked).toEqual([NOTE]);
  });
});

describe('a visitor who becomes a person', { timeout: 20_000 }, () => {
  /** One of the two rows counts, the person's, and both have the visitor's version. */
  async function isOnePerson(test: OpenTest, visitor: string, person: string) {
    const rows = await rowsOf(test);
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({ unit: visitor, version: 'b', counted: false });
    expect(rows).toContainEqual({ unit: person, version: 'b', counted: true });
  }
  /** A person who would be drawn into `a` alone. */
  function personOf(test: OpenTest) {
    for (;;) {
      const person = user();
      if (drawArm(test, person.unit).version === 'a') return person;
    }
  }

  it('keeps the version and counts once, noted before with the person’s id or without', async () => {
    for (const isKnown of [false, true]) {
      for (const fresh of [false, true]) {
        const test = await makeTest();
        const [visitor, { unit, userId }] = [visitorOf(test), personOf(test)];
        await ask(test, visitor, { fresh, ...(isKnown ? { userId } : {}) });
        expect(given(await ask(test, unit, { before: visitor, userId, fresh }))).toEqual(DRAWN);
        expect(given(await ask(test, unit, { fresh }))).toEqual(DRAWN);
        await isOnePerson(test, visitor, unit);
      }
    }
  });

  it('waits for the note of the visitor when both are asked at once in one process', async () => {
    for (const fresh of [false, true]) {
      const test = await makeTest();
      const [visitor, { unit, userId }] = [visitorOf(test), personOf(test)];
      const real = platformApi().experiment_unit_note;
      dbFaults.note = async (...args) => {
        if (args[1] === visitor) await new Promise((resolve) => setTimeout(resolve, 100));
        return real(...args);
      };
      const answers = await Promise.all([
        ask(test, visitor, { fresh, userId }),
        // Even when it has less to read than the visitor's ask.
        ask(test, unit, { before: visitor, userId }),
      ]);
      expect(answers.map(given)).toEqual([DRAWN, DRAWN]);
      await isOnePerson(test, visitor, unit);
      dbFaults.note = null;
    }
  });

  it('takes a note over that ended after the time limit, once it is there', async () => {
    const test = await makeTest();
    const [visitor, { unit, userId }] = [visitorOf(test), personOf(test)];
    const real = platformApi().experiment_unit_note;
    let end = () => {};
    const held = new Promise<void>((resolve) => {
      end = resolve;
    });
    dbFaults.note = async (...args) => {
      await held;
      return real(...args);
    };
    expect((await inTime(() => ask(test, visitor))).map(given)).toEqual([OLD]);
    // It is running still: the person waits for it, and nobody notes them past it.
    const asPerson = () => ask(test, unit, { before: visitor, userId });
    expect((await inTime(asPerson)).map(given)).toEqual([OLD]);
    expect(await rowsOf(test)).toEqual([]);
    end();
    expect(given(await asPerson())).toEqual(DRAWN);
    await isOnePerson(test, visitor, unit);
  });
});

describe('how old an answer may be', () => {
  it('sees a drop that another process reported at once with `fresh`, else after 10 seconds', async () => {
    const test = await makeTest();
    const unit = visitorOf(test);
    expect(given(await ask(test, unit))).toEqual(DRAWN);
    await platformApi().experiment_touch(test.kind, test.id, 'b', 'price_floor', true, null);
    now += 9_900;
    expect(given(await ask(test, unit))).toEqual(DRAWN);
    now += 200;
    expect(given(await ask(test, unit))).toEqual(['a', 'b', 'dropped']);

    const other = await makeTest();
    const one = visitorOf(other);
    expect(given(await ask(other, one))).toEqual(DRAWN);
    await platformApi().experiment_touch(other.kind, other.id, 'b', 'price_floor', true, null);
    expect(given(await ask(other, one, { fresh: true }))).toEqual(['a', 'b', 'dropped']);
  });

  it('gives a challenger by an answer of 9.9 seconds, not by one of 10.1', async () => {
    const test = await makeTest();
    const unit = visitorOf(test);
    await ask(test, unit);
    dbFaults.unreadable = 'fails';
    now += 9_900;
    expect(given(await ask(test, unit))).toEqual(DRAWN);
    now += 200;
    dbFaults.asked = [];
    expect(given(await ask(test, unit))).toEqual(OLD);
    expect(notes()).toEqual([]);
    dbFaults.unreadable = false;
    expect(given(await ask(test, unit))).toEqual(DRAWN);
  });

  it('looks at the time again after facts, a note or a report that took 11 seconds', async () => {
    for (const fresh of [false, true]) {
      const slow = await makeTest();
      beforeFacts = (ref) => {
        if (ref === 'ref-1') now += 11_000;
      };
      expect(given(await ask(slow, visitorOf(slow), { fresh }))).toEqual(OLD);
      beforeFacts = () => {};

      const test = await makeTest();
      const real = platformApi().experiment_unit_note;
      dbFaults.note = (...args) => {
        now += 11_000;
        return real(...args);
      };
      expect(given(await ask(test, visitorOf(test), { fresh }))).toEqual(OLD);
      dbFaults.note = null;

      const refused = await makeTest({ known: { discount: 80 } });
      dbFaults.touch = async () => {
        now += 11_000;
        return 'counted';
      };
      expect(given(await ask(refused, visitorOf(refused), { fresh }))).toEqual(OLD);
      dbFaults.touch = null;
    }
  });
});

describe('what fails or never answers', { timeout: 20_000 }, () => {
  it('answers in time when the database takes the question and never answers', async () => {
    const test = await makeTest();
    const unit = visitorOf(test);
    await ask(test, unit);
    now += 10_100;
    const { kind } = await makeKind();
    dbFaults.unreadable = 'hangs';
    dbFaults.asked = [];
    const answers = await inTime(
      () => ask(test, unit),
      () => ask(test, unit, { fresh: true }),
      // Nothing was read of this kind before; what is in use the kind says itself.
      () => ask({ kind }, unit),
      () => ask({ kind }, unit, { fresh: true }),
    );
    expect(answers[0]).toMatchObject({ testId: test.id, ref: 'ref-0' });
    expect(given(answers[0] as Arm)).toEqual(OLD);
    expect(answers[1]).toEqual(NONE);
    expect(answers[3]).toEqual(NONE);
    expect(answers[2]).toMatchObject({ version: 'a', ref: 'now', counts: null });
    expect(notes()).toEqual([]);
  });

  /** A company that takes part. */
  async function company(): Promise<string> {
    const { tenantId } = await createTestTenant();
    tenants.push(tenantId);
    await grantTenantFeature(tenantId, 'experiments.core');
    return tenantId;
  }
  /** Begins a read of everything an ask for the company needs, and none of them ever ends. */
  async function hangAll(test: OpenTest, tenantId: string): Promise<void> {
    dbFaults.unreadable = 'hangs';
    void openTests({ fresh: true });
    void policyOf(test.kind, { fresh: true });
    void tenantTakesPart(tenantId, { fresh: true });
    await new Promise((resolve) => setImmediate(resolve));
    await new Promise((resolve) => setImmediate(resolve));
    dbFaults.unreadable = false;
  }

  it('reads that hang once take nothing from the asks with `fresh` that come after them', async () => {
    const test = await makeTest();
    const tenantId = await company();
    const [known, one, two] = [visitorOf(test), visitorOf(test), visitorOf(test)];
    expect(given(await ask(test, known, { tenantId }))).toEqual(DRAWN);
    await hangAll(test, tenantId);
    // One read after the other hangs, and what is left is enough for the draw and the facts.
    const begun = performance.now();
    const answers = await Promise.all(
      [one, two].map((unit) => ask(test, unit, { tenantId, fresh: true })),
    );
    expect(performance.now() - begun).toBeLessThan(1_300);
    expect(answers.map(given)).toEqual([DRAWN, DRAWN]);
    // From then on nobody waits.
    const next = performance.now();
    expect(given(await ask(test, known, { tenantId, fresh: true }))).toEqual(DRAWN);
    expect(performance.now() - next).toBeLessThan(250);
  });

  it('never answers an ask with `fresh` by what was read before it, however late the new read is', async () => {
    const test = await makeTest();
    const tenantId = await company();
    const unit = visitorOf(test);
    expect(given(await ask(test, unit, { tenantId }))).toEqual(DRAWN);
    // A read that began before the drop ends after it, while asks wait.
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let begun = 0;
    let isLate = false;
    openSeamForTests({
      platform: async () => {
        begun += 1;
        if (isLate) return never();
        const list = (await platformApi().experiments_open()).map(({ goals: _, ...row }) => ({
          ...row,
          scope: 'platform' as const,
        }));
        if (begun === 2) await gate;
        return list;
      },
    });
    expect(given(await ask(test, unit, { tenantId }))).toEqual(DRAWN);
    const old = openTests({ fresh: true });
    await vi.waitFor(() => expect(begun).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await platformApi().experiment_touch(test.kind, test.id, 'b', 'price_floor', true, null);
    const waiting = ask(test, unit, { tenantId, fresh: true });
    release();
    const isDropped = (list: readonly OpenTest[]) =>
      list.find(({ id }) => id === test.id)?.versions[1]?.droppedAt !== null;
    expect(isDropped(await old)).toBe(false);
    expect(given(await waiting)).toEqual(['a', 'b', 'dropped']);

    // Late for good: nothing with `fresh`, the version in use without it, both in time.
    isLate = true;
    now += 10_100;
    for (const _ of [1, 2]) {
      const [none, again, inUse] = await inTime(
        () => ask(test, unit, { tenantId, fresh: true }),
        () => ask(test, unit, { tenantId, fresh: true }),
        () => ask(test, unit, { tenantId }),
      );
      expect([none, again]).toEqual([NONE, NONE]);
      expect(given(inUse as Arm)).toEqual(OLD);
    }
    isLate = false;
    const [back] = await inTime(() => ask(test, unit, { tenantId, fresh: true }));
    expect(given(back as Arm)).toEqual(['a', 'b', 'dropped']);
  });

  it('holds what is in use to the limits of the code when no list can be read, else gives nothing', async () => {
    const limits: TestKind['limits'] = [
      { code: 'size', kind: 'never', act: 'use', fact: 'size', op: 'below', value: { fixed: 5 } },
    ];
    const inUse = (size: number) => ({ current: async () => ({ ref: 'x', content: { size } }) });
    const [good, bad, away] = [
      await makeKind({ limits, ...inUse(1) }),
      await makeKind({ limits, ...inUse(9) }),
      await makeKind({
        current: async () => {
          throw new Error('away');
        },
      }),
    ];
    forgetOpenTests();
    dbFaults.unreadable = 'fails';
    expect(await ask(good, 'visitor:x')).toMatchObject({ version: 'a', ref: 'x', counts: null });
    expect((await ask(bad, 'visitor:x')).version).toBe('none');
    expect(await ask(away, 'visitor:x')).toEqual(NONE);
    for (const kind of [good, bad, away]) {
      expect(await ask(kind, 'visitor:x', { fresh: true })).toEqual(NONE);
    }
    dbFaults.unreadable = false;
    for (const fresh of [false, true]) {
      expect(await ask(away, 'visitor:x', { fresh })).toEqual(NONE);
    }
    expect(await touchesOf(away.kind)).toEqual([]);
  });

  it('gives the old version, and with `fresh` nothing, when the unit cannot be noted', async () => {
    const test = await makeTest(WATCHED);
    dbFaults.note = async () => {
      throw new Error('no note');
    };
    expect(given(await ask(test, visitorOf(test)))).toEqual(OLD);
    expect(await ask(test, visitorOf(test), { fresh: true })).toEqual(NONE);
    dbFaults.note = never;
    const [old, none] = await inTime(
      () => ask(test, visitorOf(test)),
      () => ask(test, visitorOf(test), { fresh: true }),
    );
    expect(given(old as Arm)).toEqual(OLD);
    expect(none).toEqual(NONE);
    expect(await touchesOf(test.kind)).toEqual([]);
  });

  it('takes facts that never come for a failed read, which is no touch', async () => {
    const test = await makeTest();
    beforeFacts = (ref) => (ref === 'ref-1' ? never() : undefined);
    const [old, none] = await inTime(
      () => ask(test, visitorOf(test)),
      () => ask(test, visitorOf(test), { fresh: true }),
    );
    expect(given(old as Arm)).toEqual(OLD);
    expect(none).toEqual(NONE);
    // The version in use has some time of its own, also when its facts are not there at once.
    beforeFacts = (ref) =>
      ref === 'ref-1' ? never() : new Promise((resolve) => setTimeout(resolve, 50));
    expect((await inTime(() => ask(test, visitorOf(test)))).map(given)).toEqual([OLD]);
    // Nobody can say that the version in use keeps its limits.
    beforeFacts = never;
    asked = [];
    for (const answer of await inTime(
      () => ask(test, visitorOf(test, 'a')),
      () => ask(test, null),
    )) {
      expect(answer).toEqual(NONE);
    }
    expect(asked, 'once for each ask').toEqual(['ref-0', 'ref-0']);
    expect(await touchesOf(test.kind)).toEqual([]);
  });

  it('refuses the act all the same when the touch cannot be reported, or never is', async () => {
    const test = await makeTest({ known: { price: 100 } });
    for (const touch of [() => Promise.reject(new Error('no count')), never]) {
      dbFaults.touch = touch;
      const [answer] = await inTime(() => ask(test, visitorOf(test)));
      expect(given(answer as Arm)).toEqual(['a', 'b', 'refused']);
    }
  });
});

describe('the switch', () => {
  let isAllOff = false;
  const isOff = (kind: string, tenantId: string | null) =>
    platformApi().experiment_off(kind, tenantId);
  /** `all` is never a row: it would switch off the files that run beside this one. */
  const offForAll = async (_kind: string, off: boolean) => {
    isAllOff = off;
  };
  async function offForKind(kind: string, off: boolean) {
    switched.push(`kind:${kind}`);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.experiment_switches (scope, off, reason, set_by)
         values ($1, $2, 'a test says so', $3::uuid)
         on conflict (scope) do update set off = excluded.off`,
        [`kind:${kind}`, off, newId()],
      ),
    );
  }

  it.each([
    ['all', offForAll],
    ['the kind', offForKind],
  ])(
    'switched off for %s nobody is drawn or given a challenger, from a test that is open',
    async (_, turn) => {
      policySeamForTests({ off: async (kind, tenant) => isAllOff || (await isOff(kind, tenant)) });
      for (const over of [{}, WATCHED]) {
        const test = await makeTest(over);
        const [known, later] = [visitorOf(test), visitorOf(test)];
        expect(given(await ask(test, known))).toEqual(DRAWN);
        await turn(test.kind, true);
        const off = ['a', null, 'off'];
        dbFaults.asked = [];
        for (const unit of [known, later, null]) {
          expect(given(await ask(test, unit, { fresh: true }))).toEqual(off);
        }
        now += 10_001;
        for (const unit of [known, later, null]) expect(given(await ask(test, unit))).toEqual(off);
        expect(notes()).toEqual([]);
        dbFaults.asked = null;
        expect(await rowsOf(test)).toEqual([{ unit: known, version: 'b', counted: true }]);
        await turn(test.kind, false);
        expect(given(await ask(test, known, { fresh: true }))).toEqual(DRAWN);
      }
    },
  );

  it('is seen after at most 10 seconds by a process that asked just before', async () => {
    const test = await makeTest();
    const unit = visitorOf(test);
    await ask(test, unit);
    await offForKind(test.kind, true);
    now += 9_900;
    expect(given(await ask(test, unit))).toEqual(DRAWN);
    now += 200;
    expect(given(await ask(test, unit))).toEqual(['a', null, 'off']);
  });

  it('gives no challenger while it alone cannot be read, once its last reading is 10 seconds old', async () => {
    let isAway = false;
    policySeamForTests({
      off: async (kind, tenant) => {
        if (isAway) throw new Error('away');
        return isOff(kind, tenant);
      },
    });
    for (const over of [{}, WATCHED]) {
      isAway = false;
      const test = await makeTest(over);
      const unit = visitorOf(test);
      expect(given(await ask(test, unit))).toEqual(DRAWN);
      isAway = true;
      now += 9_900;
      expect(given(await ask(test, unit))).toEqual(DRAWN);
      expect(await ask(test, unit, { fresh: true })).toEqual(NONE);
      now += 200;
      for (const one of [unit, visitorOf(test), null]) {
        expect(given(await ask(test, one))).toEqual(OLD);
      }
      expect(await rowsOf(test)).toHaveLength(1);
    }
  });
});

describe('a kind that watches itself', () => {
  it('gets its version in use, uncounted, and nothing when that breaks a limit', async () => {
    let price = 1_000;
    const test = await makeTest({
      watchedBy: 'kind',
      kindOver: {
        watchedBy: 'kind',
        current: async () => ({ ref: 'its own', content: { price, discount: 0 } }),
      },
    });
    for (const fresh of [false, true]) {
      expect(await ask(test, visitorOf(test), { fresh })).toMatchObject({
        testId: null,
        version: 'a',
        ref: 'its own',
        counts: null,
      });
    }
    price = 100;
    expect((await ask(test, visitorOf(test))).version).toBe('none');
    expect(await rowsOf(test)).toEqual([]);
    expect(await touchesOf(test.kind)).toMatchObject([{ version: 'a', code: 'price_floor', n: 1 }]);
  });

  it('is held to no value nobody set', async () => {
    const kind = pricedKind('platform', {
      watchedBy: 'kind',
      current: async () => ({ ref: 'its own', content: { price: 1, discount: 99 } }),
    });
    expect((await ask({ kind }, null)).version).toBe('a');
  });
});
