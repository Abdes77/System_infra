// `tenantArmFor` and `tenantArmsFor` (TAB3S06b), where no story tells them: that a page which draws by
// itself gives what the server would, for how long it may, a stage a unit kept, two tenants at once,
// the switches, and what a page reports. The clock, the switch `all` and some faults are seams; the
// rows are real. `pnpm test:split` runs it with the two tenants in two databases.
import { commitChange, getTenantDb, platformApi, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import {
  drawArm,
  type OpenTest,
  type PageAnswer,
  pageArm,
  type TestUnit,
  type VersionKey,
} from '@erp/experiments';
import {
  type Arm,
  columnsOf,
  forgetOpenTests,
  noteTenantUnits,
  openTenantTests,
  openTestOf,
  readTenantTest,
  reportTouch,
  type TestRow,
  tenantArmFor,
  tenantArmsFor,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TestKind } from '../../src/experiments/kinds.ts';
import { policySeamForTests } from '../../src/experiments/policy.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { dbFaults } from './faulty-db.ts';
import { jobContext } from './job-context.ts';
import { asTenantOwner, deleteIndexRows, plantTest, unitCounts } from './planted-tests.ts';
import { forgetPricedKinds, priced, pricedKind, saveList, touchesOf } from './priced-kinds.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

const HOUR = 3_600_000;
const never = () => new Promise<never>(() => {});

interface Tenant extends TestTenant {
  db: TenantDb;
}
const tenants: string[] = [];
async function newTenant(database = 'main', hasFeature = true): Promise<Tenant> {
  const made = await createTestTenant({ database });
  tenants.push(made.tenantId);
  if (hasFeature) await grantTenantFeature(made.tenantId, 'experiments.core');
  return { ...made, db: getTenantDb(made.tenantId) };
}
let A: Tenant;
let B: Tenant;

/** The clock of the seam. */
let now = 0;
let undo: () => void;
/** The switch `all` is never a row: it would switch off the files that run beside this one. */
let isAllOff = false;
/** Before the kind answers with the facts of this version. */
let beforeFacts: (ref: string) => Promise<void> | void = () => {};

beforeAll(async () => {
  A = await newTenant();
  B = await newTenant(tenantDatabases().at(-1)?.id);
});
beforeEach(() => {
  now = Date.now();
  isAllOff = false;
  beforeFacts = () => {};
  undo = policySeamForTests({
    clock: () => now,
    off: async (kind, tenantId) => isAllOff || (await platformApi().experiment_off(kind, tenantId)),
  });
});
afterEach(() => {
  undo();
  Object.assign(dbFaults, { touch: null, unreadable: false });
});
const switched: string[] = [];
afterAll(async () => {
  await forgetPricedKinds();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_switches where scope = any($1::text[])', [switched]),
  );
  await deleteIndexRows(tenants);
  for (const id of tenants) await purgeTenant(id);
});

/** What is in use without a test. */
const NOW = { ref: 'now', content: { price: 1_000, discount: 0 } };

/** A tenant's kind with a complete list whose facts are the content of a version. */
async function makeKind(over: Partial<TestKind> = {}) {
  const kind = pricedKind('tenant', {
    current: async () => NOW,
    facts: async (_read, { ref, content }) => {
      await beforeFacts(ref);
      return content as Record<string, number>;
    },
    ...over,
  });
  return { kind, limitsRev: await saveList(kind, { price_floor: 500, discount_most: 50 }) };
}

const at = (ms: number) => new Date(now + ms).toISOString();
const stage = (no: number, shares: OpenTest['stages'][number]['shares']) => ({
  no,
  from: at(-HOUR),
  shares,
});

/** An open test about `s`, by default of a kind of its own. This process has not read it yet. */
async function makeTest(t: Tenant, over: Partial<TestRow> = {}): Promise<OpenTest> {
  const id = await plantTest(t, {
    ...(over.kind ? {} : await makeKind()),
    subject: 's',
    versions: priced({}, {}),
    watchedUntil: at(HOUR),
    ...over,
  });
  forgetOpenTests(t.tenantId);
  return openTestOf((await readTenantTest(t.db, id)) as TestRow, 'tenant') as OpenTest;
}
const WATCHED = () =>
  ({
    state: 'watching',
    winner: 'b',
    stages: [stage(1, { a: 1_000, b: 9_000 })],
  }) as const satisfies Partial<TestRow>;

async function change(t: Tenant, id: string, over: Partial<TestRow>): Promise<void> {
  const { names, marks, params } = columnsOf(over, 2);
  await asTenantOwner(
    t,
    `update tenant.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
      where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, id, ...params],
  );
}

/** A visitor whose draw is `version`, in the newest stage or in this one. */
function visitorOf(test: OpenTest, version: VersionKey = 'b', no?: number): string {
  for (;;) {
    const unit = `visitor:${newId()}`;
    if (drawArm(test, unit, no).version === version) return unit;
  }
}
type About = Pick<OpenTest, 'kind'>;
const ask = (t: Tenant, { kind }: About, unit: string | null, no?: number) =>
  tenantArmFor(t.db, {
    tenantId: t.tenantId,
    kind,
    subject: 's',
    unit,
    act: 'use',
    ...(no === undefined ? {} : { stage: no }),
  });
const page = (t: Tenant, { kind }: About) =>
  tenantArmsFor(t.db, { tenantId: t.tenantId, kind, subject: 's' });

const given = ({ version, counts, why }: Arm) => [version, counts, why];
const DRAWN = ['b', 'b', 'drawn'];
const keysOf = ({ allowed }: PageAnswer) => allowed.map(({ version }) => version);
/** What a page gives, with the thing itself. */
function onPage(answer: PageAnswer, unit: TestUnit | null) {
  const { version, counts, stage: no } = pageArm(answer, unit, new Date(now));
  const found = answer.allowed.find((one) => one.version === version);
  return { version, counts, stage: no, ref: found?.ref ?? null, content: found?.content ?? null };
}
const asPage = ({ version, counts, stage: no, ref, content }: Awaited<ReturnType<typeof ask>>) => ({
  version,
  counts,
  stage: no,
  ref,
  content,
});

async function turn(scope: string, off: boolean, tenantId: string | null = null): Promise<void> {
  switched.push(scope);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
       values ($1, $2::uuid, $3, 'a test says so', $4::uuid)
       on conflict (scope) do update set off = excluded.off`,
      [scope, tenantId, off, newId()],
    ),
  );
}

describe('a page that draws by itself gives what the server would', { timeout: 60_000 }, () => {
  /** `b` has a part of stage 1 and, but for the state `dropped`, of stage 2; `c` of both. */
  const TWO = () => [
    stage(1, { a: 3_000, b: 4_000, c: 3_000 }),
    stage(2, { a: 2_000, b: 3_000, c: 5_000 }),
  ];
  const WINNER = () => ({
    state: 'watching' as const,
    winner: 'b' as const,
    stages: [stage(1, { a: 3_000, b: 4_000, c: 3_000 }), stage(2, { a: 1_000, b: 9_000 })],
  });
  const three = () => priced({}, { price: 700 }, { price: 800 });
  const dropped = () =>
    three().map((one) =>
      one.key === 'b' ? { ...one, droppedAt: at(-1_000), dropCode: 'price_floor' } : one,
    );
  /** Every pair `given:counted` there is. */
  const CASES: [string, () => Partial<TestRow>, string[]][] = [
    ['running', () => ({}), ['a:a', 'a:null', 'b:b', 'c:c']],
    ['waits', () => ({ state: 'waits', winner: 'b' }), ['a:a', 'a:null', 'b:b', 'c:c']],
    ['paused', () => ({ watchedUntil: at(-1) }), ['a:null']],
    ['returning', () => ({ ...WINNER(), returnWanted: 'price_floor' }), ['a:null']],
    ['off', () => ({}), ['a:null']],
    [
      'dropped',
      () => ({
        versions: dropped(),
        stages: [stage(1, { a: 3_000, b: 4_000, c: 3_000 }), stage(2, { a: 5_000, c: 5_000 })],
      }),
      ['a:a', 'a:b', 'a:null', 'c:c'],
    ],
    ['watching', WINNER, ['a:a', 'b:b', 'b:null', 'c:c']],
    ['intake over', () => ({ intakeUntil: at(-1) }), ['a:a', 'a:null', 'b:b', 'c:c']],
  ];

  it.each(CASES)('for 2,000 units: %s', async (name, over, pairs) => {
    const test = await makeTest(A, { versions: three(), stages: TWO(), ...over() });
    if (name === 'off') await turn(`kind:${test.kind}`, true);
    const answer = await page(A, test);
    expect(answer.testId).toBe(test.id);
    const seen = new Set<string>();
    // A stage of the test, none, one it does not have, and nobody.
    const stages = [undefined, 1, 2, 9];
    for (let i = 0; i < 2_000; i += 1) {
      const unit = i % 100 === 0 ? null : `visitor:${i}`;
      const no = stages[i % 4];
      const server = await ask(A, test, unit, no);
      expect(onPage(answer, unit === null ? null : { unit, stage: no })).toEqual(asPage(server));
      seen.add(`${server.version}:${server.counts}`);
    }
    expect([...seen].sort()).toEqual(pairs);
    expect(await unitCounts(A), 'neither notes a unit').not.toHaveProperty(test.id);
  });

  it('with a version a limit refuses, and when intake ends while the answer holds', async () => {
    const test = await makeTest(A, {
      versions: priced({}, { discount: 80 }, {}),
      stages: TWO(),
      intakeUntil: at(5_000),
    });
    const answer = await page(A, test);
    expect(keysOf(answer)).toEqual(['a', 'c']);
    for (const after of [0, 4_999, 5_000, 5_001]) {
      now = Date.parse(answer.validUntil) - 10_000 + after;
      for (const key of ['a', 'b', 'c'] as const) {
        for (const no of [undefined, 1]) {
          const unit = visitorOf(test, key, no);
          const server = await ask(A, test, unit, no);
          expect(onPage(answer, { unit, stage: no }), `${after} ${key} ${no}`).toEqual(
            asPage(server),
          );
          const isDrawn = no === 1 || after < 5_000;
          expect(server.counts).toBe(isDrawn ? key : null);
        }
      }
    }
  });

  it('names no name, goal, limit, code or figure of the test', async () => {
    const test = await makeTest(A, WATCHED());
    const answer = await page(A, test);
    expect(answer).toEqual({
      testId: test.id,
      allowed: test.versions.map(({ key, ref, content }) => ({ version: key, ref, content })),
      stages: test.stages,
      current: 'b',
      newUnitsUntil: '9999-01-01T00:00:00.000Z',
      validUntil: at(10_000),
    });
    const unit = visitorOf(test);
    expect(await ask(A, test, unit)).toEqual({
      testId: test.id,
      version: 'b',
      ref: 'ref-1',
      content: { price: 1_000, discount: 0 },
      counts: 'b',
      why: 'drawn',
      stage: 1,
      share: 9_000,
    });
  });

  it('gives what is in use without a test, and nothing when nothing is', async () => {
    const kind = await makeKind();
    const inUse = { version: 'a', ...NOW };
    const none = { testId: null, stages: [], current: 'a', newUnitsUntil: null };
    expect(await page(A, kind)).toEqual({ ...none, allowed: [inUse], validUntil: at(10_000) });
    expect(await ask(A, kind, 'visitor:x')).toMatchObject({ ...inUse, counts: null, stage: null });

    const empty = await makeKind({ current: async () => null });
    expect(await page(A, empty)).toMatchObject({ ...none, allowed: [] });
    expect((await ask(A, empty, 'visitor:x')).version).toBe('none');
    expect(await touchesOf(empty.kind)).toEqual([]);
    for (const other of ['nobody.knows', pricedKind('platform', { current: async () => NOW })]) {
      expect(await page(A, { kind: other })).toMatchObject({ ...none, allowed: [] });
      expect((await ask(A, { kind: other }, 'visitor:x')).version).toBe('none');
    }
  });

  it('leaves a kind that watches itself to itself', async () => {
    const own = await makeKind({ watchedBy: 'kind' });
    const test = await makeTest(A, { ...own, watchedBy: 'kind' });
    expect(await page(A, test)).toMatchObject({ testId: null, stages: [], allowed: [NOW] });
    expect(given(await ask(A, test, visitorOf(test)))).toEqual(['a', null, 'no_test']);
  });
});

describe('a stage the unit kept', () => {
  it('holds while its version has a part in the newest one, and while it has none any more', async () => {
    const test = await makeTest(A);
    const unit = visitorOf(test);
    const first = await ask(A, test, unit);
    expect(first).toMatchObject({ version: 'b', stage: 1, share: 5_000 });
    const older = { version: 'b', counts: 'b', why: 'drawn', stage: 1, share: 5_000 };
    for (const shares of [
      { a: 9_900, b: 100 },
      { a: 10_000, b: 0 },
    ]) {
      await change(A, test.id, { stages: [...test.stages, stage(2, shares)] });
      forgetOpenTests(A.tenantId);
      expect(await ask(A, test, unit, 1)).toMatchObject(older);
      expect(pageArm(await page(A, test), { unit, stage: 1 }, new Date(now))).toEqual({
        version: 'b',
        counts: 'b',
        stage: 1,
      });
    }
    // Nobody kept it: drawn anew.
    const anew = { version: 'a', counts: 'a', stage: 2, share: 10_000 };
    expect(await ask(A, test, unit)).toMatchObject(anew);
    expect(await ask(A, test, unit, 3), 'a stage the test does not have').toMatchObject(anew);
  });

  it('that this process does not know is read now, also while a read of the list hangs', async () => {
    const test = await makeTest(A);
    // The list kept here has the first stage only.
    expect(given(await ask(A, test, visitorOf(test)))).toEqual(DRAWN);
    const stages = [...test.stages, stage(2, { a: 2_000, b: 8_000 })];
    await change(A, test.id, { stages });
    const unit = visitorOf({ ...test, stages }, 'b', 2);
    void openTenantTests({ ...A.db, read: never }, { fresh: true });
    await new Promise((resolve) => setImmediate(resolve));
    const begun = performance.now();
    expect(await ask(A, test, unit, 2)).toMatchObject({ version: 'b', stage: 2, share: 8_000 });
    expect(performance.now() - begun).toBeLessThan(1_000);
  });

  it('is what the caller notes, and what is stored holds', async () => {
    const test = await makeTest(A);
    const [unit, late] = [visitorOf(test), visitorOf(test)];
    const { testId, counts, stage: no, share } = await ask(A, test, unit);
    expect(await unitCounts(A)).not.toHaveProperty(test.id);
    const note = (name: string, seen: number) =>
      commitChange(A.db, {
        actor: { userId: null, staffId: newId(), requestId: 'tenant-arm' },
        action: 'experiments.test_note',
        object: { kind: 'experiment', id: test.id },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) =>
          noteTenantUnits(tx, testId as string, [
            { unit: name, version: counts as VersionKey, stage: no as number, seenAt: at(seen) },
          ]),
        audit: () => ({}),
        events: () => [{ topic: 'experiments.test_note', payload: {} }],
      });
    expect((await note(unit, 0)).stored).toEqual([{ unit, version: 'b', stage: no, share }]);

    // The same condition as that of the ask.
    await change(A, test.id, { intakeUntil: at(-1) });
    forgetOpenTests(A.tenantId);
    expect((await ask(A, test, late)).counts).toBeNull();
    expect((await note(late, 0)).stored).toEqual([]);
    expect(await ask(A, test, unit, no as number)).toMatchObject({ version: 'b', counts: 'b' });
  });
});

describe('how old an answer may be', () => {
  it('holds for 10 seconds from the oldest read behind it, not from now', async () => {
    const test = await makeTest(A);
    const unit = { unit: visitorOf(test), stage: 1 };
    const { readAt } = await openTenantTests(A.db);
    now += 6_000;
    const answer = await page(A, test);
    expect(Date.parse(answer.validUntil)).toBe(Date.parse(readAt) + 10_000);
    now += 4_000;
    expect(pageArm(answer, unit, new Date(now)).version).toBe('b');
    now += 1;
    expect(pageArm(answer, unit, new Date(now))).toEqual({
      version: 'a',
      counts: null,
      stage: null,
    });
  });

  it('gives a version dropped meanwhile until then, and never after', async () => {
    const test = await makeTest(A);
    const unit = visitorOf(test);
    const answer = await page(A, test);
    await reportTouch(
      { scope: 'tenant', db: A.db },
      {
        kind: test.kind,
        test,
        key: 'b',
        answer: { ok: false, kind: 'never', code: 'price_floor' },
      },
      new Date(now),
    );
    now += 9_900;
    expect(pageArm(answer, { unit, stage: 1 }, new Date(now)).version).toBe('b');
    now += 101;
    expect(pageArm(answer, { unit, stage: 1 }, new Date(now))).toMatchObject({
      version: 'a',
      counts: null,
    });
    const next = await page(A, test);
    expect(keysOf(next)).toEqual(['a']);
    expect(onPage(next, { unit, stage: 1 })).toMatchObject({ version: 'a', counts: 'b', stage: 1 });
    expect(given(await ask(A, test, unit, 1))).toEqual(['a', 'b', 'dropped']);
  });

  it('gives `a` alone when the facts took longer than that', async () => {
    const test = await makeTest(A);
    beforeFacts = (ref) => {
      if (ref === 'ref-1') now += 11_000;
    };
    const answer = await page(A, test);
    expect(answer).toMatchObject({ stages: [], newUnitsUntil: null });
    expect(keysOf(answer)).toEqual(['a']);
  });
});

describe('two tenants with the same kind and subject', { timeout: 20_000 }, () => {
  async function both() {
    const kind = await makeKind();
    const [ofA, ofB] = [
      await makeTest(A, { ...kind, versions: priced({}, { price: 701 }) }),
      await makeTest(B, { ...kind, versions: priced({}, { price: 702 }) }),
    ];
    return { ofA, ofB, units: [visitorOf(ofA), visitorOf(ofB)] as const };
  }
  const isOf = (test: OpenTest, arm: Arm, answer: PageAnswer) => {
    const [, b] = test.versions;
    expect(arm).toMatchObject({ testId: test.id, version: 'b', content: b?.content });
    expect(answer.testId).toBe(test.id);
    expect(answer.allowed[1]).toEqual({ version: 'b', ref: b?.ref, content: b?.content });
  };

  it('each gets its own, also when both ask at once', async () => {
    const { ofA, ofB, units } = await both();
    for (let i = 0; i < 3; i += 1) {
      const [armA, armB, pageA, pageB] = await Promise.all([
        ask(A, ofA, units[0]),
        ask(B, ofB, units[1]),
        page(A, ofA),
        page(B, ofB),
      ]);
      isOf(ofA, armA, pageA);
      isOf(ofB, armB, pageB);
    }
  });

  it('while the database of one fails or hangs the other goes on', async () => {
    const { ofA, ofB, units } = await both();
    for (const read of [() => Promise.reject(new Error('away')), never]) {
      forgetOpenTests(A.tenantId);
      const away: Tenant = { ...A, db: { ...A.db, read } };
      const begun = performance.now();
      const [armA, pageA, armB, pageB] = await Promise.all([
        ask(away, ofA, units[0]),
        page(away, ofA),
        ask(B, ofB, units[1]),
        page(B, ofB),
      ]);
      expect(performance.now() - begun).toBeLessThan(2_000);
      expect(armA).toMatchObject({ testId: null, version: 'a', ...NOW, counts: null });
      expect(pageA).toMatchObject({ testId: null, allowed: [NOW], stages: [], validUntil: at(0) });
      isOf(ofB, armB, pageB);
      // Nothing of B was kept for A.
      forgetOpenTests(A.tenantId);
      isOf(ofA, await ask(A, ofA, units[0]), await page(A, ofA));
    }
  });

  it('refuses the id of one with the database of the other, and a bad name of a unit', async () => {
    const { ofB, units } = await both();
    const about = { tenantId: B.tenantId, kind: ofB.kind, subject: 's' };
    await expect(tenantArmFor(A.db, { ...about, unit: units[1], act: 'use' })).rejects.toThrow(
      TypeError,
    );
    await expect(tenantArmsFor(A.db, about)).rejects.toThrow(TypeError);
    for (const unit of ['', 'somebody@example.com']) {
      await expect(ask(B, ofB, unit)).rejects.toThrow(TypeError);
    }
  });
});

describe('the switches', () => {
  type Turn = (test: OpenTest, off: boolean) => Promise<void>;
  const CASES: [string, Turn, boolean][] = [
    [
      'all',
      async (_, off) => {
        isAllOff = off;
      },
      false,
    ],
    ['the kind', (test, off) => turn(`kind:${test.kind}`, off), false],
    ['the tenant', (_, off) => turn(`tenant:${A.tenantId}`, off, A.tenantId), true],
  ];

  it.each(CASES)(
    'an open test, then switched off for %s: `a` alone after 10 seconds at most',
    async (name, turnTo, isOfTenant) => {
      for (const over of [{}, WATCHED()]) {
        const kind = await makeKind();
        const test = await makeTest(A, { ...kind, ...over });
        // Of the same kind when the tenant is off; when the kind is, of another one.
        const other = await makeTest(B, isOfTenant ? kind : {});
        const [known, theirs] = [visitorOf(test), visitorOf(other)];
        const goesOn = async () => {
          expect(given(await ask(B, other, theirs, 1))).toEqual(DRAWN);
          expect(keysOf(await page(B, other))).toEqual(['a', 'b']);
        };
        expect(given(await ask(A, test, known))).toEqual(DRAWN);
        const before = await page(A, test);
        expect(keysOf(before)).toEqual(['a', 'b']);
        await goesOn();

        await turnTo(test, true);
        try {
          now += 10_001;
          for (const [unit, no] of [
            [known, 1],
            [visitorOf(test), undefined],
            [null, undefined],
          ] as const) {
            expect(given(await ask(A, test, unit, no))).toEqual(['a', null, 'off']);
            const old = unit === null ? null : { unit, stage: no };
            expect(onPage(before, old)).toMatchObject({ version: 'a', counts: null });
          }
          const off = await page(A, test);
          expect(off).toMatchObject({ stages: [], current: 'a', newUnitsUntil: null });
          expect(keysOf(off)).toEqual(['a']);
          if (name !== 'all') await goesOn();
        } finally {
          await turnTo(test, false);
        }
        now += 10_001;
        expect(given(await ask(A, test, known, 1))).toEqual(DRAWN);
        expect(keysOf(await page(A, test))).toEqual(['a', 'b']);
      }
    },
  );

  it('gives no challenger while the tenant’s own switch alone cannot be read', async () => {
    let isAway = false;
    policySeamForTests({
      off: async (kind, tenantId) => {
        if (isAway && tenantId !== null) throw new Error('away');
        return platformApi().experiment_off(kind, tenantId);
      },
    });
    const test = await makeTest(A, WATCHED());
    const unit = visitorOf(test);
    expect(given(await ask(A, test, unit))).toEqual(DRAWN);
    isAway = true;
    now += 9_900;
    expect(given(await ask(A, test, unit, 1))).toEqual(DRAWN);
    now += 200;
    expect(given(await ask(A, test, unit, 1))).toEqual(['a', null, 'paused']);
    const answer = await page(A, test);
    expect(keysOf(answer)).toEqual(['a']);
    expect(Date.parse(answer.validUntil)).toBeLessThan(now);
  });

  it('a tenant without the feature takes no part, and its pages give `a` alone', async () => {
    const without = await newTenant('main', false);
    for (const [over, inUse] of [
      [{}, 'a'],
      [WATCHED(), 'b'],
    ] as const) {
      const test = await makeTest(without, over);
      const answer = await page(without, test);
      expect(keysOf(answer)).toEqual(['a']);
      expect(answer.stages).toEqual([]);
      expect(given(await ask(without, test, visitorOf(test)))).toEqual([
        inUse,
        null,
        'not_taking_part',
      ]);
    }
  });
});

describe('what a page reports', { timeout: 20_000 }, () => {
  const count = async (test: OpenTest) =>
    (await touchesOf(test.kind)).map(({ version, code, n, tenantId }) => {
      expect(tenantId).toBe(A.tenantId);
      return `${version} ${code} ${n}`;
    });

  it('a refusal once in 10 seconds', async () => {
    const test = await makeTest(A, { versions: priced({}, { discount: 80 }, {}) });
    const asks = () => Promise.all(Array.from({ length: 5 }, () => page(A, test)));
    for (const answer of [...(await asks()), ...(await asks())]) {
      expect(keysOf(answer)).toEqual(['a', 'c']);
    }
    expect(await count(test)).toEqual(['b discount_most 1']);
    now += 10_001;
    await asks();
    expect(await count(test)).toEqual(['b discount_most 2']);
  });

  it('a "never" limit before the answer: the version is dropped', async () => {
    const test = await makeTest(A, { versions: priced({}, { price: 100 }, {}) });
    expect(keysOf(await page(A, test))).toEqual(['a', 'c']);
    const row = await readTenantTest(A.db, test.id);
    expect(row?.versions.map(({ dropCode }) => dropCode)).toEqual([null, 'price_floor', null]);
    expect(keysOf(await page(A, test))).toEqual(['a', 'c']);
    expect(await count(test)).toEqual(['b price_floor 1']);
  });

  it('again at once when the report failed, and answers in time when it never ends', async () => {
    const test = await makeTest(A, { versions: priced({}, { discount: 80 }) });
    dbFaults.touch = () => Promise.reject(new Error('no count'));
    expect(keysOf(await page(A, test))).toEqual(['a']);
    dbFaults.touch = null;
    expect(keysOf(await page(A, test))).toEqual(['a']);
    expect(await count(test)).toEqual(['b discount_most 1']);

    now += 10_001;
    dbFaults.touch = never;
    const begun = performance.now();
    expect(keysOf(await page(A, test))).toEqual(['a']);
    expect(performance.now() - begun).toBeLessThan(2_000);
  });

  it('nothing is allowed when `a` is refused itself, and staff are warned', async () => {
    const test = await makeTest(A, { versions: priced({ price: 100 }, {}) });
    const answer = await page(A, test);
    expect(answer.allowed).toEqual([]);
    expect(onPage(answer, { unit: visitorOf(test) })).toMatchObject({
      version: 'none',
      counts: 'b',
    });
    expect(await count(test)).toEqual(['a price_floor 1']);
  });

  it('nothing for facts that never come, which leave `a` alone', async () => {
    const test = await makeTest(A);
    beforeFacts = (ref) => (ref === 'ref-1' ? never() : undefined);
    const begun = performance.now();
    const answer = await page(A, test);
    expect(performance.now() - begun).toBeLessThan(2_000);
    expect(keysOf(answer)).toEqual(['a']);
    expect(answer.stages).toEqual([]);
    beforeFacts = never;
    expect((await page(A, test)).allowed).toEqual([]);
    expect(await count(test)).toEqual([]);
  });

  it('a winner in use that a limit refuses: `a`, and the test goes back', async () => {
    const test = await makeTest(A, { ...WATCHED(), versions: priced({}, { price: 100 }) });
    const answer = await page(A, test);
    expect(answer.current).toBe('b');
    expect(keysOf(answer)).toEqual(['a']);
    expect(onPage(answer, null)).toMatchObject({ version: 'a', counts: null });
    expect((await readTenantTest(A.db, test.id))?.returnWanted).toBe('price_floor');
    expect(await page(A, test)).toMatchObject({ stages: [], current: 'a' });
  });
});

describe('a new list stops the old version while the winner is watched', {
  timeout: 60_000,
}, () => {
  /** What the server gives, once it is seen that a page gives the same. */
  async function same(t: Tenant, test: OpenTest, unit: string | null, no?: number) {
    const server = await ask(t, test, unit, no);
    const answer = await page(t, test);
    expect(onPage(answer, unit === null ? null : { unit, stage: no })).toEqual(asPage(server));
    return [server.version, server.counts, server.stage];
  }
  /** `a` costs 400 and `b` 900, `c` is out; then staff ask for `floor` in place of 300. */
  async function stoppedBy(floor: number) {
    // The recheck looks at every open test of the tenant.
    const t = await newTenant();
    const kind = pricedKind('tenant');
    const limitsRev = await saveList(kind, { price_floor: 300, discount_most: 50 });
    const versions = priced({ price: 400 }, { price: 900 }, {}).map((one) =>
      one.key === 'c' ? { ...one, droppedAt: at(-1_000), dropCode: 'shares' } : one,
    );
    const stages = [
      stage(1, { a: 3_000, b: 4_000, c: 3_000 }),
      stage(2, { a: 1_000, b: 9_000, c: 0 }),
    ];
    const test = await makeTest(t, {
      ...{ kind, limitsRev, versions, stages, state: 'watching', winner: 'b' },
    });
    const units = {
      a: visitorOf(test, 'a'),
      b: visitorOf(test, 'b'),
      c: visitorOf(test, 'c', 1),
    };
    const everybody = async () => ({
      a: await same(t, test, units.a),
      b: await same(t, test, units.b),
      c: await same(t, test, units.c, 1),
      nobody: await same(t, test, null),
    });
    expect(await everybody()).toEqual({
      a: ['a', 'a', 2],
      b: ['b', 'b', 2],
      c: ['a', 'c', 1],
      nobody: ['b', null, null],
    });
    await saveList(kind, { price_floor: floor, discount_most: 50 });
    now += 10_001;
    const none = ['none', null, null];
    expect(await everybody(), 'nothing is checked against this list yet').toEqual({
      ...{ a: none, b: none, c: none, nobody: none },
    });
    await recheckStep().run(jobContext(t.tenantId).ctx, new Date(now));
    now += 10_001;
    return { t, test, everybody };
  }

  it('the winner is given to all, each counted where it was drawn', async () => {
    const { t, test, everybody } = await stoppedBy(500);
    expect(await everybody()).toEqual({
      a: ['b', 'a', 2],
      b: ['b', 'b', 2],
      c: ['b', 'c', 1],
      nobody: ['b', null, null],
    });
    const row = await readTenantTest(t.db, test.id);
    expect(row).toMatchObject({ state: 'watching', returnWanted: null });
    expect(row?.stages).toEqual(test.stages);
    // Staff are told of the old version, and nothing is said against the winner.
    const versions = (await touchesOf(test.kind)).map(({ version }) => version);
    expect(new Set(versions)).toEqual(new Set(['a']));
  });

  it('nothing is given when it stops both, and the winner goes back', async () => {
    const { t, test, everybody } = await stoppedBy(950);
    const none = ['none', null, null];
    expect(await everybody()).toEqual({ a: none, b: none, c: none, nobody: none });
    expect((await readTenantTest(t.db, test.id))?.returnWanted).toBe('price_floor');
  });
});
