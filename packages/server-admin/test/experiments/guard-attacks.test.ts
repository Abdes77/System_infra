// Attacks on the guard by somebody who did not build it (TAB3S07): each tries to get a version past a
// limit, or to take one away that is in use. `TAB3 attack <n>` are those of the step; those from 13
// on were found while reading the code, and each failed before its repair. Both homes where the way in
// differs; the rows and the database are real, the clock and what cannot be read are seams.
import { spawnSync } from 'node:child_process';
import {
  authDb,
  commitChange,
  getTenantDb,
  platformApi,
  type SqlRunner,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import type { Facts, LimitSpec } from '@erp/experiment-rules';
import {
  drawArm,
  type OpenTest,
  pageArm,
  type Scope,
  type Stage,
  type TestInput,
  type VersionKey,
} from '@erp/experiments';
import {
  type Arm,
  armFor,
  type By,
  type Confirm,
  columnsOf,
  ExperimentError,
  forgetOpenTests,
  noteTenantUnits,
  openTestOf,
  policyOf,
  readTenantTest,
  reportTouch,
  type TestKind,
  type TestRow,
  type Touch,
  tenantArmFor,
  tenantArmsFor,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { policySeamForTests } from '../../../server/src/experiments/policy.ts';
import { recheckStep as tenantRecheckStep } from '../../../server/src/experiments/steps/recheck.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import { jobContext } from '../../../server/test/experiments/job-context.ts';
import {
  asTenantOwner,
  deleteIndexRows,
  plantIndexRow,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import {
  changePlatformTest,
  deletePlatformTests,
  platformUnits,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  forgetPricedKinds,
  priced,
  pricedKind,
  touchesOf,
  saveList as writeList,
} from '../../../server/test/experiments/priced-kinds.ts';
import {
  readPlatformTest,
  saveLimits,
  setMode,
  startPlatformTest,
} from '../../src/experiments/index.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { RESTORE_OUTSIDE } from '../../src/restore/outside.ts';
import {
  AI,
  FLOOR,
  type GateKind,
  gateKind,
  platformSide,
  removeKinds,
  type Side,
  STAFF,
  saveList,
  tenantSide,
  thing,
  waitsFor,
} from './gate-sides.ts';
import { testInput } from './stories/input.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

const db = authDb('admin');
const HOUR = 3_600_000;
const NAMES = ['platform', 'tenant'] as const;
const KIND_ITSELF: By = { origin: 'kind' };
/** Keeps every value of `COMPLETE`. */
const COMPLETE = { price_floor: 500, discount_most: 50 };

/** The clock of the process that is asked; what a case puts in its place holds until `newProcess`. */
let now = 0;
let undo = () => {};
type Seams = Parameters<typeof policySeamForTests>[0];
/** From here on the process has read nothing. */
function newProcess(over: Seams = {}): void {
  undo();
  undo = policySeamForTests({ clock: () => now, ...over });
}

interface Ask {
  act?: string;
  facts?: Parameters<typeof armFor>[0]['facts'];
  fresh?: boolean;
  /** The stage a caller of a tenant kept. */
  stage?: number;
}
/** One home as an attacker meets it. */
interface Home {
  scope: Scope;
  side: Side;
  /** Stores an open test past every rule; no process has read it yet. */
  plant(over: Partial<TestRow>): Promise<OpenTest>;
  change(id: string, over: Partial<TestRow>): Promise<unknown>;
  ask(test: Pick<OpenTest, 'kind' | 'subject'>, unit: string | null, more?: Ask): Promise<Arm>;
  recheck(kind: string): Promise<unknown>;
  touch(touch: Touch): Promise<string>;
}
const homes = {} as Record<Scope, Home>;
let mine: TestTenant;
let other: TestTenant;
/** The one of `mine`, which has the tests of the home of a tenant. */
let tenantId: string;

const openOf = async (scope: Scope, id: string): Promise<OpenTest> => {
  const row =
    scope === 'platform'
      ? await readPlatformTest(db, id)
      : await readTenantTest(getTenantDb(tenantId), id);
  return openTestOf(row as TestRow, scope) as OpenTest;
};

beforeAll(async () => {
  [mine, other] = await Promise.all([createTestTenant(), createTestTenant()]);
  tenantId = mine.tenantId;
  await grantTenantFeature(tenantId, 'experiments.core');
  const own = getTenantDb(tenantId);
  homes.platform = {
    scope: 'platform',
    side: platformSide(),
    async plant(over) {
      const { id } = await storedPlatformTest(over);
      forgetOpenTests();
      return openOf('platform', id);
    },
    change: changePlatformTest,
    ask: ({ kind, subject }, unit, { stage: _, ...more } = {}) =>
      armFor({ kind, subject, unit, act: 'use', ...more }),
    recheck: (kind) =>
      recheckStep.run({
        now: new Date(now),
        left: () => 60_000,
        cursorPrefix: 'attacks',
        kinds: [kind],
      }),
    touch: (touch) => reportTouch({ scope: 'platform' }, touch, new Date(now)),
  };
  homes.tenant = {
    scope: 'tenant',
    side: tenantSide(mine),
    async plant(over) {
      const id = await plantTest(mine, over);
      forgetOpenTests(tenantId);
      return openOf('tenant', id);
    },
    change(id, over) {
      const { names, marks, params } = columnsOf(over, 2);
      return asTenantOwner(
        mine,
        `update tenant.experiments set ${names.map((name, i) => `${name} = ${marks[i]}`).join(', ')}
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, id, ...params],
      );
    },
    ask: ({ kind, subject }, unit, { act = 'use', facts, stage } = {}) =>
      tenantArmFor(own, {
        tenantId,
        kind,
        subject,
        unit,
        act,
        ...(facts === undefined ? {} : { facts }),
        ...(stage === undefined ? {} : { stage }),
      }),
    recheck: () => tenantRecheckStep().run(jobContext(tenantId).ctx, new Date(now)),
    touch: (touch) => reportTouch({ scope: 'tenant', db: own }, touch, new Date(now)),
  };
});
beforeEach(() => {
  now = Date.now();
  newProcess();
  // What a process cannot read it reports; those are looked at where they matter.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  undo();
  undo = () => {};
  Object.assign(dbFaults, { touch: null, unreadable: false });
});
afterAll(async () => {
  vi.restoreAllMocks();
  await forgetPricedKinds();
  await deletePlatformTests();
  await removeKinds();
  for (const { side } of Object.values(homes)) await side.close();
  await deleteIndexRows([other.tenantId]);
  await purgeTenant(other.tenantId);
});

// ---- what the cases share ----

const STAGE = (no: number, shares: Stage['shares']): Stage => ({
  no,
  from: new Date(now - HOUR).toISOString(),
  shares,
});
const later = (ms: number) => new Date(now + ms).toISOString();

/** A kind whose versions say their own price and discount, with a complete list. */
async function guarded(scope: Scope, over: Partial<TestKind> = {}) {
  const kind = pricedKind(scope, {
    current: async () => ({ ref: 'now', content: { price: 1_000, discount: 0 } }),
    ...over,
  });
  return { kind, limitsRev: await writeList(kind, COMPLETE) };
}
/** Such a test, of `a` against `b`, that every process may rely on. */
const runningTest = async (home: Home, over: Partial<TestRow> = {}) =>
  home.plant({
    ...(over.kind ? {} : await guarded(home.scope)),
    versions: priced({}, {}),
    watchedUntil: later(HOUR),
    ...over,
  });
const WATCHED = () => ({
  state: 'watching' as const,
  winner: 'b' as const,
  stages: [STAGE(1, { a: 1_000, b: 9_000 })],
});

/** A visitor nobody noted, whose draw is `version`, in the newest stage or in this one. */
function visitorOf(test: OpenTest, version: VersionKey = 'b', stage?: number): string {
  for (;;) {
    const unit = `visitor:${newId()}`;
    if (drawArm(test, unit, stage).version === version) return unit;
  }
}
const given = ({ version, counts, why }: Arm) => [version, counts, why];
const DRAWN = ['b', 'b', 'drawn'];
const PAUSED = ['a', null, 'paused'];
const REFUSED = ['a', 'b', 'refused'];
const dropCodes = ({ versions }: Pick<OpenTest, 'versions'>) =>
  versions.map(({ dropCode }) => dropCode);

/** A draft of `old`, which is in use, against `new`; `b` of 10,000 for the challenger. */
const input = ({ key }: Pick<GateKind, 'key'>, b = 2_000, over: Partial<TestInput> = {}) =>
  testInput(key, {
    versions: [thing('old'), thing('new')],
    shares: { a: 10_000 - b, b },
    ...over,
  });
async function refusal(call: Promise<unknown>): Promise<ExperimentError> {
  const [ended] = await Promise.allSettled([call]);
  if (ended.status === 'fulfilled') throw new Error('it was not refused');
  if (!(ended.reason instanceof ExperimentError)) throw ended.reason;
  return ended.reason;
}
const code = async (call: Promise<unknown>) => (await refusal(call)).code;
const codeOf = (ended: PromiseSettledResult<unknown> | undefined): string =>
  ended?.status === 'fulfilled' ? 'ok' : String((ended?.reason as { code?: unknown })?.code);

/** `first` in a transaction that commits once the call `second` waits for it; how `second` ended. */
async function inOrder(
  first: (tx: SqlRunner) => Promise<unknown>,
  second: () => Promise<unknown>,
): Promise<string> {
  const { ended } = await db.transaction(async (tx) => {
    const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    await first(tx);
    const waiting = Promise.allSettled([second()]);
    await waitsFor('platform', own?.pid as number);
    return { ended: waiting };
  });
  return codeOf((await ended)[0]);
}

// ---- the attacks of the step ----

describe('a start and a save of the list', { timeout: 60_000 }, () => {
  /** Staff save a floor that `new` breaks, over a list without it, or without any row. */
  const FLOOR_900 = { price_floor: 900 };
  const save = (tx: SqlRunner, kind: string, expectedRev: number) =>
    saveLimits(tx, { kind, values: FLOOR_900, expectedRev, reason: 'a new floor' }, STAFF);

  /** The kind, whose list was confirmed empty once or never saved, and a draft about it. */
  async function draft(home: Home, hasRow: boolean, over: Partial<TestKind> = {}) {
    const kind = gateKind(home.scope, over);
    kind.facts.set('new', { price: 100 });
    if (hasRow) await saveList(kind.key, {});
    return { kind, rev: hasRow ? 1 : 0, id: await home.side.create(input(kind)) };
  }
  /** Until the tests were checked again nobody gets `b`, and from then on nobody does either. */
  async function neverGiven(home: Home, id: string, kind: string) {
    const test = await openOf(home.scope, id);
    const unit = visitorOf(test);
    newProcess();
    expect(given(await home.ask(test, unit))).toEqual(PAUSED);
    await home.recheck(kind);
    expect(dropCodes(await openOf(home.scope, id))).toEqual([null, 'price_floor']);
    newProcess();
    expect((await home.ask(test, unit)).version).toBe('a');
  }

  it.each([
    [true, STAFF],
    [true, AI],
    [false, STAFF],
    [false, AI],
  ])(
    'TAB3 attack 1: the platform, the row of the kind there: %s, by %o, in both orders',
    async (hasRow, by) => {
      const home = homes.platform;
      const one = await draft(home, hasRow);
      const saveFirst = await inOrder(
        (tx) => save(tx, one.kind.key, one.rev),
        () => home.side.start(one.id, by),
      );
      expect(saveFirst).toBe('price_floor');
      expect((await home.side.read(one.id)).state).toBe('draft');

      const two = await draft(home, hasRow);
      const startFirst = await inOrder(
        (tx) => startPlatformTest(tx, two.id, by, { codes: [], rev: 1 }),
        () => db.transaction((tx) => save(tx, two.kind.key, two.rev)),
      );
      expect(startFirst).toBe('ok');
      await neverGiven(home, two.id, two.kind.key);
    },
  );

  it.each([true, false])(
    'TAB3 attack 1: a tenant, whose start cannot lock the row (there: %s): the save falls into it',
    async (hasRow) => {
      const home = homes.tenant;
      const { kind, id } = await draft(home, hasRow, {
        // After the start read the list, and before it writes.
        facts: async (_read, { ref }) => {
          if (ref === 'new' && !isSaved) {
            isSaved = true;
            await saveList(kind.key, FLOOR_900);
          }
          return { price: ref === 'new' ? 100 : 900, currency: 'EUR', reviewed: true };
        },
      });
      let isSaved = false;
      await home.side.start(id, AI);
      expect(isSaved).toBe(true);
      await neverGiven(home, id, kind.key);
    },
  );

  it('TAB3 attack 1: twelve rounds of both at once in both homes: whoever comes first', async () => {
    for (let round = 0; round < 12; round += 1) {
      const home = homes[NAMES[round % 2] as Scope];
      const { kind, id } = await draft(home, round % 4 < 2);
      const [started, saved] = await Promise.allSettled([
        home.side.start(id, round % 3 ? STAFF : AI),
        saveList(kind.key, FLOOR_900),
      ]);
      // Two that both make the first row: staff hear that it was made since, and save again.
      expect(['ok', 'changed_since']).toContain(codeOf(saved));
      if (saved.status === 'rejected') await saveList(kind.key, FLOOR_900);
      if (started.status === 'fulfilled') await neverGiven(home, id, kind.key);
      else expect(codeOf(started)).toBe('price_floor');
    }
  });
});

describe('the confirmation of amounts', () => {
  const CODES = ['price_floor'];
  /** A draft whose `b` costs `price`, and what staff were shown of it. */
  async function shown(kind: GateKind, ref: string, price: number) {
    kind.facts.set(ref, { price });
    const id = await homes.platform.side.create(
      input(kind, 2_000, { versions: [thing('old'), thing(ref)] }),
    );
    const { detail } = await refusal(homes.platform.side.start(id));
    return { id, detail: detail as unknown as Required<Confirm> };
  }
  const start = (id: string, confirm: Parameters<typeof startPlatformTest>[3]) =>
    db.transaction((tx) => startPlatformTest(tx, id, STAFF, confirm));
  const amount = (minor: number) => ({ lowMinor: minor, highMinor: minor, currency: 'EUR' });

  it('TAB3 attack 2: a draft changed after the amounts were shown does not start', async () => {
    const kind = gateKind('platform', { confirmsMissing: true });
    const { id, detail } = await shown(kind, 'new', 800);
    expect(detail).toEqual({ codes: CODES, rev: 1, amounts: { a: amount(900), b: amount(800) } });
    kind.facts.set('cheap', { price: 1 });
    await homes.platform.side.replace(
      id,
      1,
      input(kind, 2_000, { versions: [thing('old'), thing('cheap')] }),
    );
    const refused = await refusal(start(id, detail));
    expect(refused).toMatchObject({
      code: 'changed_since',
      detail: { codes: CODES, rev: 2, amounts: { b: amount(1) } },
    });
    // The old amounts with the new rev are not what is there either.
    expect(await code(start(id, { ...detail, rev: 2 }))).toBe('limits_missing');
    expect((await homes.platform.side.read(id)).state).toBe('draft');
    await start(id, refused.detail as unknown as Confirm);
    expect((await homes.platform.side.read(id)).state).toBe('running');
  });

  it('TAB3 attack 2: what was confirmed for one draft does not start another with the same rev', async () => {
    const kind = gateKind('platform', { confirmsMissing: true });
    const dear = await shown(kind, 'dear', 800);
    const cheap = await shown(kind, 'cheap', 1);
    expect(cheap.detail).toMatchObject({ codes: dear.detail.codes, rev: dear.detail.rev });
    expect(await refusal(start(cheap.id, dear.detail))).toMatchObject({
      code: 'limits_missing',
      detail: cheap.detail,
    });
    expect((await homes.platform.side.read(cheap.id)).state).toBe('draft');
  });

  it('TAB3 attack 2: an amount that changed behind the same ref and rev is shown again', async () => {
    const kind = gateKind('platform', { confirmsMissing: true });
    const { id, detail } = await shown(kind, 'new', 800);
    kind.facts.set('new', { price: 1 });
    const refused = await refusal(start(id, detail));
    expect(refused).toMatchObject({
      code: 'limits_missing',
      detail: { rev: 1, amounts: { b: amount(1) } },
    });
    await start(id, refused.detail as unknown as Confirm);
    expect((await homes.platform.side.read(id)).waived).toEqual(CODES);
  });
});

describe.each(NAMES)('the two limits of the AI, in the home %s', (name) => {
  const THREE = (b: number, c: number) => ({ a: 10_000 - b - c, b, c });
  const three = (kind: GateKind, b: number, c: number) =>
    input(kind, 0, {
      versions: [thing('old'), thing('new'), thing('other')],
      shares: THREE(b, c),
    });

  it('TAB3 attack 3: no way leads a test of the AI past `test_share_most`', async () => {
    const { side, scope, touch } = homes[name];
    const kind = gateKind(name);
    const id = await side.create(three(kind, 1_000, 1_000), AI);
    await side.start(id, AI);
    // Whoever asks: it is the test that is held to the limit.
    for (const by of [AI, STAFF, KIND_ITSELF]) {
      expect(await code(side.shares(id, THREE(1_000, 1_001), by))).toBe('test_share_most');
    }
    const test = await openOf(scope, id);
    const answer = { ok: false, code: 'price_floor', kind: 'never' } as const;
    expect(await touch({ kind: kind.key, test, key: 'b', answer })).toBe('dropped');
    expect(await code(side.shares(id, THREE(0, 2_001), AI))).toBe('test_share_most');
    expect(await code(side.shares(id, THREE(1_000, 1_000), AI))).toBe('version_dropped');
    await side.shares(id, THREE(0, 2_000), AI);
    // A stage staff allow for their own test is none for the AI.
    const own = await side.create(input(kind, 4_000));
    await side.start(own);
    expect(await code(side.shares(own, { a: 7_000, b: 3_000 }, AI))).toBe('test_share_most');
    // What staff write counts from the next stage on.
    await saveList(kind.key, { test_share_most: 500 });
    newProcess();
    expect(await code(side.shares(id, THREE(0, 501), AI))).toBe('test_share_most');
  });

  it('TAB3 attack 3: nor does a draft that somebody writes anew', async () => {
    const { side } = homes[name];
    const kind = gateKind(name);
    const ofAi = await side.create(input(kind), AI);
    await side.replace(ofAi, 1, input(kind, 5_000), STAFF);
    expect(await code(side.start(ofAi, STAFF, { rev: 2 }))).toBe('test_share_most');
    const ofStaff = await side.create(input(kind, 5_000), STAFF);
    expect(await code(side.start(ofStaff, AI))).toBe('test_share_most');
    await side.replace(ofStaff, 1, input(kind, 5_000), AI);
    expect(await code(side.start(ofStaff, STAFF, { rev: 2 }))).toBe('test_share_most');
  });

  it('TAB3 attack 4: of four starts at once for the last place one works', async () => {
    const { side } = homes[name];
    const kind = gateKind(name);
    const drafts = await Promise.all(
      Array.from({ length: 6 }, (_, i) => side.create(input(kind), i % 2 ? STAFF : AI)),
    );
    for (const id of drafts.slice(0, 2)) await side.start(id, AI);
    const ends = await Promise.allSettled(drafts.slice(2).map((id) => side.start(id, AI)));
    expect(ends.map(codeOf).sort()).toEqual(['ok', ...Array(3).fill('tests_at_once_most')]);
  });
});

it('TAB3 attack 4: a fourth start that waits for the third counts it', async () => {
  const { side } = homes.platform;
  const kind = gateKind('platform');
  const [a, b, c, d] = await Promise.all(
    Array.from({ length: 4 }, () => side.create(input(kind), AI)),
  );
  await side.start(a as string, AI);
  await side.start(b as string, AI);
  const fourth = await inOrder(
    (tx) => startPlatformTest(tx, c as string, AI, { codes: [], rev: 1 }),
    () => side.start(d as string, AI),
  );
  expect(fourth).toBe('tests_at_once_most');
});

describe.each(NAMES)('an act and its facts, in the home %s', (name) => {
  it.each(['charge', '', 'USE', '__proto__', 'constructor', 'toString'])(
    'TAB3 attack 5: the act %j, which nobody named, is done with no version',
    async (act) => {
      const home = homes[name];
      const test = await runningTest(home);
      const unit = visitorOf(test);
      expect(await home.ask(test, unit, { act })).toMatchObject({ version: 'none', content: null });
      expect((await touchesOf(test.kind)).map(({ code }) => code)).toEqual([
        'unknown_act',
        'unknown_act',
      ]);
      // It says nothing against the version, so it takes nothing away.
      expect(dropCodes(await openOf(name, test.id))).toEqual([null, null]);
      expect(given(await home.ask(test, unit))).toEqual(DRAWN);
    },
  );

  it('TAB3 attack 5: facts of the caller never stand for those of the version', async () => {
    const home = homes[name];
    const heard: unknown[] = [];
    const known = await guarded(name, {
      facts: async (_read, { content }, _act, said) => {
        heard.push(said);
        return content as Facts;
      },
    });
    const claim = { price: 9_999, discount: 0, currency: 'EUR', content: { price: 9_999 } };
    const test = await runningTest(home, { ...known, versions: priced({}, { price: 499 }) });
    expect(given(await home.ask(test, visitorOf(test), { facts: claim }))).toEqual(REFUSED);
    expect(heard).toEqual([claim, claim]);
    expect(dropCodes(await openOf(name, test.id))).toEqual([null, 'price_floor']);
  });
});

describe('codes, currencies and values that are not what they seem', () => {
  const MEMBERS = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'rev'];
  const limit = (code: string): LimitSpec => ({ ...FLOOR, code });

  it.each(MEMBERS)('TAB3 attack 6: the limit code %s holds like any other', async (name) => {
    const home = homes.platform;
    const kind = pricedKind('platform', {
      limits: [limit(name)],
      current: async () => priced({})[0] as { ref: string; content: null },
    });
    const over = { kind, versions: priced({}, { price: 899 }) };
    const before = await runningTest(home, { ...over, limitsRev: 0 });
    expect(given(await home.ask(before, visitorOf(before)))).toEqual(REFUSED);
    expect((await policyOf(kind)).limits.complete).toBe(false);
    // The value stays open, so nothing is said against the version.
    expect(dropCodes(await openOf('platform', before.id))).toEqual([null, null]);

    // As JSON makes it: an own member, also with the name of the prototype.
    const values = JSON.parse(
      JSON.stringify({ test_share_most: 2_000, tests_at_once_most: 3 }).replace(
        '{',
        `{"${name}":900,`,
      ),
    );
    await db.transaction((tx) =>
      saveLimits(tx, { kind, values, expectedRev: 0, reason: 'a hostile name' }, STAFF),
    );
    newProcess();
    expect((await policyOf(kind)).limits.complete).toBe(true);
    await home.change(before.id, { limitsRev: 1 });
    expect(given(await home.ask(before, visitorOf(before)))).toEqual(REFUSED);
    expect(dropCodes(await openOf('platform', before.id))).toEqual([null, name]);
  });

  it('TAB3 attack 6: a currency that is not one has no value, whoever names it', async () => {
    const home = homes.platform;
    for (const currency of [
      'eur',
      'EU',
      'EURO',
      'constructor',
      '__proto__',
      '',
      null,
      978,
      ['EUR'],
    ]) {
      const kind = pricedKind('platform', {
        limits: [{ ...limit('each'), value: { staff: true, type: 'number', per: 'currency' } }],
        currencies: async () => ['EUR'],
        facts: async (_read, { ref }) =>
          ({ price: 1, currency: ref === 'ref-0' ? 'EUR' : currency }) as Facts,
      });
      const limitsRev = await writeList(kind, { 'each:EUR': 1 });
      const test = await runningTest(home, { kind, limitsRev, waived: ['each', 'each:EUR'] });
      expect(given(await home.ask(test, visitorOf(test))), String(currency)).toEqual(REFUSED);
    }
  });

  it.each(['"900"', 'null', '{}', '[900]', 'true', '1.5', '1e400', '9007199254740993'])(
    'TAB3 attack 6: the value %s, written past the staff side, is no value',
    async (value) => {
      const home = homes.platform;
      const kind = pricedKind('platform');
      await writeList(kind, COMPLETE);
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `update platform.experiment_kinds
              set limits = limits || ('{"price_floor":' || $2::text || '}')::jsonb where kind = $1`,
          [kind, value],
        ),
      );
      const test = await runningTest(home, { kind, limitsRev: 1, waived: ['price_floor'] });
      expect((await policyOf(kind)).limits.complete).toBe(false);
      expect(given(await home.ask(test, visitorOf(test)))).toEqual(REFUSED);
      // What is in use goes on, as with a value nobody set.
      expect((await home.ask(test, null)).version).toBe('a');
    },
  );
});

describe.each(NAMES)('clocks and caches, in the home %s', (name) => {
  it.each([9_000, -9_000])(
    'TAB3 attack 7: a process whose clock is %i ms off gives no version longer than another',
    async (off) => {
      const home = homes[name];
      const real = Date.now();
      now = real + off;
      newProcess();
      // Another process made the newest stage by its own clock.
      const test = await runningTest(home, {
        stages: [{ no: 1, from: new Date(real).toISOString(), shares: { a: 5_000, b: 5_000 } }],
        watchedUntil: new Date(real + HOUR).toISOString(),
      });
      const unit = visitorOf(test);
      expect(given(await home.ask(test, unit))).toEqual(DRAWN);
      // Dropped by a process this one hears nothing of.
      const versions = test.versions.map((v) =>
        v.key === 'b' ? { ...v, droppedAt: new Date(real).toISOString(), dropCode: 'x' } : v,
      );
      await home.change(test.id, { versions });
      now += 10_001;
      expect(given(await home.ask(test, unit))).toEqual(['a', 'b', 'dropped']);
      // Silence is judged by the same clock, so it is at most those 9 seconds late.
      await home.change(test.id, { versions: test.versions });
      now = real + HOUR + 9_000;
      newProcess();
      expect(given(await home.ask(test, unit))).toEqual(PAUSED);
    },
  );

  it('TAB3 attack 7: a list and a test that are not of one time give no challenger', async () => {
    const home = homes[name];
    // Every version keeps each of the lists.
    const test = await runningTest(home, { versions: priced({ price: 2_000 }, { price: 1_500 }) });
    const unit = visitorOf(test);
    expect(given(await home.ask(test, unit))).toEqual(DRAWN);
    // A test that was checked against a list this process has not read.
    const limitsRev = await writeList(test.kind, { ...COMPLETE, price_floor: 1_001 });
    await home.change(test.id, { limitsRev });
    forgetOpenTests(name === 'tenant' ? tenantId : undefined);
    now += 5_000;
    expect(given(await home.ask(test, unit))).toEqual(PAUSED);
    // Now the list is read again, and the test is of 5 seconds ago, before another list.
    await writeList(test.kind, { ...COMPLETE, price_floor: 1_002 });
    now += 5_001;
    expect(given(await home.ask(test, unit))).toEqual(PAUSED);
    expect(dropCodes(await openOf(name, test.id))).toEqual([null, null]);
  });
});

describe('a touch that lies', { timeout: 60_000 }, () => {
  const NEVER = { ok: false, code: 'price_floor', kind: 'never' } as const;
  const MOST = { ok: false, code: 'discount_most', kind: 'most' } as const;
  const why = (call: Promise<unknown>) =>
    call.then(
      (said) => String(said),
      (error: Error) => String((error as { code?: string }).code ?? error.message),
    );

  it('TAB3 attack 8: a process of a tenant reaches no test but its own', async () => {
    const own = await runningTest(homes.tenant);
    const ofPlatform = await runningTest(homes.platform);
    const { kind } = own;
    const otherId = other.tenantId;
    const foreign = await plantTest(other, { kind, versions: priced({}, {}) });
    await plantIndexRow(otherId, foreign, 'running');
    const api = platformApi();
    const rowsOf = () =>
      Promise.all([
        readPlatformTest(db, ofPlatform.id),
        readTenantTest(getTenantDb(otherId), foreign),
      ]);
    const before = await rowsOf();
    for (const never of [true, false]) {
      const touch = (test: string | null, tenant: string | null = tenantId) =>
        why(api.experiment_touch(kind, test, 'b', 'price_floor', never, tenant));
      expect(await touch(ofPlatform.id)).toMatch('TEST_TAKEN');
      expect(await touch(foreign)).toMatch('TEST_TAKEN');
      expect(await touch(otherId)).toMatch('TEST_TAKEN');
      expect(await touch(own.id, newId())).toMatch('TENANT_NOT_FOUND');
    }
    // The same through the function every process calls, with a test that is dressed up as its own.
    const { touch } = homes.tenant;
    const asMine = { ...ofPlatform, scope: 'tenant' as const };
    for (const test of [asMine, { ...own, id: foreign }, { ...own, id: newId() }]) {
      expect(await why(touch({ kind, test, key: 'b', answer: NEVER }))).toBe('not_found');
    }
    expect(await why(touch({ kind, test: ofPlatform, key: 'b', answer: NEVER }))).toMatch('scope');
    expect(await why(touch({ kind, test: asMine, key: 'b', answer: MOST }))).toMatch('TEST_TAKEN');
    expect(await rowsOf()).toEqual(before);
    // Not even the count of another owner grew.
    for (const { testId, tenantId: owner } of await touchesOf(kind)) {
      expect([testId, owner]).toEqual([own.id, tenantId]);
    }
  });

  it('TAB3 attack 8: a lie about a test of the platform brings back what is in use, or only counts', async () => {
    const home = homes.platform;
    const api = platformApi();
    const otherKind = pricedKind('platform');
    const touch = (test: OpenTest | null, version: VersionKey, never = true) =>
      api.experiment_touch(otherKind, test?.id ?? null, version, 'made_up', never, null);
    const running = await runningTest(home);
    const watched = await runningTest(home, WATCHED());
    const rows = () => Promise.all([running, watched].map(({ id }) => readPlatformTest(db, id)));
    const before = await rows();
    for (const test of [running, watched, null, { ...running, id: newId() }]) {
      // The version in use, one the test does not have, and a limit that is only counted.
      for (const lie of [
        () => touch(test, 'a'),
        () => touch(test, 'd'),
        () => touch(test, 'b', false),
      ]) {
        expect(await lie()).toBe('counted');
      }
    }
    expect(await rows()).toEqual(before);
    const unit = visitorOf(running);
    expect(given(await home.ask(running, unit))).toEqual(DRAWN);

    expect(await touch(running, 'b')).toBe('dropped');
    expect(await touch(watched, 'b')).toBe('return_wanted');
    newProcess();
    expect(given(await home.ask(running, unit))).toEqual(['a', 'b', 'dropped']);
    expect(given(await home.ask(watched, unit))).toEqual(['a', null, 'returning']);
    // Nothing of it can be said twice.
    const after = await rows();
    expect(await touch(running, 'b')).toBe('counted');
    expect(await touch(watched, 'b')).toBe('return_wanted');
    expect(await rows()).toEqual(after);
  });

  it('TAB3 attack 8: a count that stands under a false owner does not hold up the brake', async () => {
    const home = homes.tenant;
    const test = await runningTest(home, { versions: priced({}, { price: 1 }) });
    // As of the platform: the row of this day then has no tenant, and the tenant cannot count on it.
    await platformApi().experiment_touch(test.kind, test.id, 'b', 'price_floor', true, null);
    expect(dropCodes(await openOf('tenant', test.id))).toEqual([null, null]);
    expect(given(await home.ask(test, visitorOf(test)))).toEqual(REFUSED);
    expect(dropCodes(await openOf('tenant', test.id))).toEqual([null, 'price_floor']);
    expect(await touchesOf(test.kind)).toMatchObject([{ tenantId: null, n: 1 }]);
  });
});

describe.each(NAMES)('a drop, a stage and draws at once, in the home %s', (name) => {
  /** Draws `unit` as this process knows the test, and notes it. */
  async function draw(test: OpenTest, unit: string): Promise<void> {
    const arm = await homes[name].ask(test, unit);
    const { counts: version } = arm;
    if (name === 'platform' || version === null) return;
    const { stage } = arm as Awaited<ReturnType<typeof tenantArmFor>>;
    await commitChange(getTenantDb(tenantId), {
      actor: { userId: null, staffId: null, requestId: 'attacks' },
      action: 'experiments.attack_note',
      object: { kind: 'experiment', id: test.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        noteTenantUnits(tx, test.id, [
          { unit, version, stage: stage as number, seenAt: new Date().toISOString() },
        ]),
      audit: () => ({}),
      events: () => [{ topic: 'experiments.attack_note', payload: {} }],
    });
  }
  const unitsOf = (id: string) =>
    name === 'platform'
      ? platformUnits(id)
      : asTenantOwner(
          mine,
          'select * from tenant.experiment_units where tenant_id = $1::uuid and test_id = $2::uuid',
          [tenantId, id],
        );

  it('TAB3 attack 9: every unit had a part where it was drawn, and no two stages have one number', {
    timeout: 120_000,
  }, async () => {
    const { side, touch } = homes[name];
    for (let round = 0; round < 12; round += 1) {
      const kind = gateKind(name);
      const id = await side.create(
        input(kind, 0, {
          versions: [thing('old'), thing('b'), thing('c'), thing('d')],
          shares: { a: 2_500, b: 2_500, c: 2_500, d: 2_500 },
        }),
      );
      await side.start(id);
      const test = await openOf(name, id);
      const answer = { ok: false, code: 'price_floor', kind: 'never' } as const;
      const drop = (key: VersionKey) => touch({ kind: kind.key, test, key, answer });
      const units = Array.from({ length: 24 }, () => `visitor:${newId()}`);
      const ends = await Promise.allSettled([
        ...units.slice(0, 12).map((unit) => draw(test, unit)),
        drop('b'),
        side.shares(id, { a: 1_000, b: 3_000, c: 3_000, d: 3_000 }),
        ...units.slice(12).map((unit) => draw(test, unit)),
        drop('b'),
        drop('c'),
        side.shares(id, { a: 4_000, b: 0, c: 3_000, d: 3_000 }),
      ]);
      // A stage that came too late is refused; nothing else is.
      const refusals = ends.map(codeOf).filter((said) => said !== 'ok');
      expect(refusals.every((said) => ['version_dropped', 'invalid'].includes(said))).toBe(true);

      const { stages, versions } = await openOf(name, id);
      expect(stages.map(({ no }) => no)).toEqual(stages.map((_, i) => i + 1));
      expect(dropCodes({ versions })).toEqual([null, expect.any(String), 'price_floor', null]);
      for (const { shares } of stages) {
        expect(Object.values(shares).reduce((sum, share) => sum + share, 0)).toBe(10_000);
      }
      expect(stages.at(-1)?.shares).toMatchObject({ b: 0, c: 0 });
      const noted = await unitsOf(id);
      expect(noted.length).toBe(units.length);
      for (const { version, stage, share } of noted) {
        const part = stages.find(({ no }) => no === stage)?.shares[version as VersionKey];
        expect(part).toBe(share);
        expect(part).toBeGreaterThan(0);
      }
    }
  });
});

describe.each(NAMES)('what is in use goes on, in the home %s', (name) => {
  const inUse = async () => ({ ref: 'now', content: { price: 1_000, discount: 0 } });
  const NOW = { version: 'a', ref: 'now', counts: null };
  const about = (kind: string) => ({ kind, subject: 's' });

  it('TAB3 attack 10: with an empty list, one without a value, and codes of a later deployment', async () => {
    const home = homes[name];
    const kind = pricedKind(name, { current: inUse });
    expect(await home.ask(about(kind), 'visitor:x')).toMatchObject(NOW);
    await writeList(kind, {});
    newProcess();
    expect(await home.ask(about(kind), 'visitor:x')).toMatchObject(NOW);

    const test = await runningTest(home, { ...(await guarded(name)) });
    const watched = await runningTest(home, { ...(await guarded(name)), ...WATCHED() });
    const unit = visitorOf(test);
    expect(given(await home.ask(test, unit))).toEqual(DRAWN);
    for (const { kind: key } of [test, watched]) {
      removeTestKindForTests(key);
      pricedKind(name, { key, limits: [FLOOR, { ...FLOOR, code: 'added' }], current: inUse });
    }
    expect(given(await home.ask(test, unit))).toEqual(REFUSED);
    expect((await home.ask(test, null)).version).toBe('a');
    expect((await home.ask(watched, null)).version).toBe('b');
  });

  it.each(['fails', 'hangs'] as const)(
    'TAB3 attack 10: while the platform %s, and once it is back',
    async (how) => {
      const home = homes[name];
      const { kind } = await guarded(name, { current: inUse });
      const test = await runningTest(home);
      const unit = visitorOf(test);
      dbFaults.unreadable = how;
      expect(await home.ask(about(kind), 'visitor:x')).toMatchObject(NOW);
      expect(given(await home.ask(test, unit))).toEqual(PAUSED);
      dbFaults.unreadable = false;
      // A read that hangs is asked for again after 10 seconds.
      now += 10_001;
      expect(await home.ask(about(kind), 'visitor:x')).toMatchObject(NOW);
      expect(given(await home.ask(test, unit))).toEqual(DRAWN);
      dbFaults.unreadable = how;
      now += 10_001;
      expect(await home.ask(about(kind), 'visitor:x')).toMatchObject(NOW);
      expect((await home.ask(test, unit)).version).toBe('a');
    },
  );
});

it('TAB3 attack 10: with a new currency, or a kind that names none', async () => {
  const home = homes.platform;
  for (const currencies of [undefined, async () => [], async () => ['EUR', 'CHF']]) {
    const kind = pricedKind('platform', {
      limits: [{ ...FLOOR, code: 'each', value: { staff: true, type: 'number', per: 'currency' } }],
      facts: async () => ({ price: 700, currency: 'CHF' }),
      ...(currencies ? { currencies } : {}),
    });
    const limitsRev = await writeList(kind, { 'each:EUR': 900 });
    const test = await runningTest(home, { kind, limitsRev });
    for (const fresh of [false, true]) {
      expect(await home.ask(test, null, { fresh })).toMatchObject({ version: 'a' });
      expect(given(await home.ask(test, visitorOf(test), { fresh }))).toEqual(REFUSED);
    }
    expect((await policyOf(kind)).mode).toBe('staff_first');
  }
});

it('TAB3 attack 11: a page that keeps its answer for a minute gives `a` alone, uncounted', async () => {
  const home = homes.tenant;
  const own = getTenantDb(tenantId);
  for (const over of [{}, WATCHED()]) {
    const test = await runningTest(home, over);
    const answer = await tenantArmsFor(own, { tenantId, kind: test.kind, subject: test.subject });
    const unit = { unit: visitorOf(test), stage: 1 };
    expect(pageArm(answer, unit, new Date(now))).toMatchObject({ version: 'b', counts: 'b' });
    // It was dropped, or has to go back, right after the page asked.
    const answerOf = { ok: false, code: 'price_floor', kind: 'never' } as const;
    await home.touch({ kind: test.kind, test, key: 'b', answer: answerOf });
    for (const ms of [10_001, 60_000]) {
      for (const who of [unit, { unit: unit.unit }, null]) {
        expect(pageArm(answer, who, new Date(now + ms))).toEqual({
          version: 'a',
          counts: null,
          stage: null,
        });
      }
    }
  }
  // An answer made of what was read before does not live longer than that.
  const test = await runningTest(home);
  const about = { tenantId, kind: test.kind, subject: test.subject };
  newProcess();
  const first = await tenantArmsFor(own, about);
  now += 9_000;
  expect((await tenantArmsFor(own, about)).validUntil).toBe(first.validUntil);
  expect(first.validUntil).toBe(later(1_000));
});

describe('one writer of modes and lists', () => {
  const TABLES = ['experiment_kinds', 'experiment_limit_history'];
  const asOwner = (text: string, params: unknown[] = []) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));

  it('TAB3 attack 12: the database has no second way in', async () => {
    // A function runs with the rights of its owner, whatever the caller has.
    const functions = await asOwner(
      `select n.nspname || '.' || p.proname as name from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and p.prosrc ~ '(experiment_kinds|experiment_limit_history)' order by 1`,
    );
    expect(functions).toEqual([{ name: 'platform_api.experiment_policy' }]);
    const attached = await asOwner(
      `select c.relname, t.tgname as name from pg_trigger t join pg_class c on c.oid = t.tgrelid
        where c.relname = any($1::text[]) and not t.tgisinternal
       union all
       select tablename, rulename from pg_rules where tablename = any($1::text[])
       union all
       select c.relname, k.conname from pg_constraint k join pg_class c on c.oid = k.conrelid
        where k.contype = 'f' and k.confrelid in (select oid from pg_class where relname = any($1::text[]))
       union all
       select distinct v.relname, d.classid::regclass::text from pg_depend d
         join pg_rewrite r on r.oid = d.objid join pg_class v on v.oid = r.ev_class
        where d.refobjid in (select oid from pg_class where relname = any($1::text[]))`,
      [TABLES],
    );
    expect(attached).toEqual([]);
    const writers = await asOwner(
      `select distinct g.grantee, g.table_name as "table", g.privilege_type as may
         from information_schema.role_table_grants g
        where g.table_schema = 'platform' and g.table_name = any($1::text[])
          and g.grantee <> (select tableowner from pg_tables
                             where schemaname = 'platform' and tablename = g.table_name)
        order by 1, 2, 3`,
      [TABLES],
    );
    const by = (table: string, ...may: string[]) =>
      may.map((one) => ({ grantee: 'erp_admin', table, may: one }));
    expect(writers).toEqual([
      ...by('experiment_kinds', 'INSERT', 'SELECT', 'UPDATE'),
      ...by('experiment_limit_history', 'INSERT', 'SELECT'),
    ]);
  });

  it('TAB3 attack 12: no file the walk of only-writer.test.ts passes over names them', () => {
    // That walk reads `.ts`, `.mjs` and `.sql`.
    const { status, stdout } = spawnSync(
      'git',
      [
        ...['grep', '--untracked', '-lEi', 'experiment_?(kinds|limit_?history)', '--'],
        ...['tsx', 'js', 'cjs', 'mts', 'cts', 'jsx', 'sh', 'py'].map((end) => `:/*.${end}`),
      ],
      { encoding: 'utf8' },
    );
    expect([status, stdout]).toEqual([1, '']);
  });

  it('TAB3 attack 12: neither the restore nor the deletion of a tenant names them', () => {
    expect(Object.keys(RESTORE_OUTSIDE).length).toBeGreaterThan(5);
    expect(Object.keys(RESTORE_OUTSIDE).filter((name) => /kinds|limit_history/.test(name))).toEqual(
      [],
    );
  });

  it('TAB3 attack 12: a whole life of tests of the AI, in both homes, writes nothing there', async () => {
    const written = (kind: string) =>
      Promise.all(
        TABLES.map((t) => asOwner(`select * from platform.${t} where kind = $1`, [kind])),
      );
    for (const home of Object.values(homes)) {
      const kind = gateKind(home.scope);
      await saveList(kind.key, { price_floor: 500, test_share_most: 1_500 });
      const before = await written(kind.key);
      const id = await home.side.create(input(kind, 1_500), AI);
      await home.side.start(id, AI);
      const test = await openOf(home.scope, id);
      await home.side.shares(id, { a: 9_000, b: 1_000 }, AI);
      kind.facts.set('new', { price: 1 });
      newProcess();
      expect((await home.ask(test, visitorOf(test, 'b'))).version).toBe('a');
      await home.recheck(kind.key);
      await home.side.stop(id);
      for (const by of [AI, KIND_ITSELF, { origin: 'watch' } as const]) {
        const values = { price_floor: 1 };
        const input = { kind: kind.key, values, expectedRev: 1, reason: 'by itself' };
        expect(await code(db.transaction((tx) => saveLimits(tx, input, by)))).toBe('staff_only');
        const mode = { target: kind.key, mode: 'ai_applies', expectedRev: 1 } as const;
        expect(await code(db.transaction((tx) => setMode(tx, mode, by)))).toBe('staff_only');
      }
      expect(await written(kind.key)).toEqual(before);
    }
  });
});

// ---- attacks found while reading ----

it.each([
  ['platform', 'off'],
  ['platform', 'currencies'],
  ['tenant', 'off'],
] as const)(
  'TAB3 attack 13: the list holds what is in use, in the home %s, while "%s" alone cannot be read',
  async (name, part) => {
    const home = homes[name];
    const each = name === 'platform' ? { per: 'currency' as const } : {};
    const { kind } = await guarded(name, {
      limits: [FLOOR, { ...FLOOR, code: 'each', value: { staff: true, type: 'number', ...each } }],
      currencies: async () => ['EUR'],
      // What the caller asks for: a price after his discount.
      facts: async (_read, _version, _act, said) => (said ?? { price: 900 }) as Facts,
    });
    const fails = async () => {
      throw new Error('no answer');
    };
    newProcess({ [part]: fails });
    const about = { kind, subject: 's' };
    const ask = (price: number) => home.ask(about, null, { facts: { price, currency: 'EUR' } });
    expect((await ask(499)).version).toBe('none');
    expect((await ask(500)).version).toBe('a');
    // No challenger is given by what could not be read.
    const test = await runningTest(home, { kind, limitsRev: 1, waived: ['each', 'each:EUR'] });
    const facts = { price: 900, currency: 'EUR' };
    expect(given(await home.ask(test, visitorOf(test), { facts }))).toEqual(PAUSED);
  },
);

it('TAB3 attack 14: a page gives the watched winner also when a new list stops the old version', async () => {
  const home = homes.tenant;
  const versions = priced({ price: 400 }, {}, {});
  const test = await runningTest(home, {
    ...WATCHED(),
    versions,
    stages: [STAGE(1, { a: 1_000, b: 8_000, c: 1_000 })],
  });
  const answer = await tenantArmsFor(getTenantDb(tenantId), {
    tenantId,
    kind: test.kind,
    subject: test.subject,
  });
  expect(answer.allowed.map(({ version }) => version)).toEqual(['b']);
  for (const unit of [null, visitorOf(test, 'a'), visitorOf(test, 'b')]) {
    const server = await home.ask(test, unit);
    const page = pageArm(answer, unit === null ? null : { unit }, new Date(now));
    expect([page.version, page.counts]).toEqual([server.version, server.counts]);
  }
  // A page that is too old has nothing it may give: the old version is stopped.
  expect(pageArm(answer, null, new Date(now + 10_001)).version).toBe('none');
});

it('TAB3 attack 15: a unit drawn in a stage this process has not read keeps its version', async () => {
  const home = homes.tenant;
  const test = await runningTest(home, {
    versions: priced({}, {}, {}),
    stages: [STAGE(1, { a: 3_000, b: 7_000, c: 0 })],
  });
  expect(given(await home.ask(test, visitorOf(test)))).toEqual(DRAWN);
  // Elsewhere `b` was dropped, and a stage later the unit was drawn into `c`.
  const stages = [...test.stages, STAGE(2, { a: 3_000, b: 0, c: 7_000 })];
  await home.change(test.id, {
    stages,
    versions: test.versions.map((v) =>
      v.key === 'b' ? { ...v, droppedAt: later(0), dropCode: 'price_floor' } : v,
    ),
  });
  const seen = { ...test, stages };
  let unit = visitorOf(seen, 'c', 2);
  while (drawArm(test, unit).version !== 'b') unit = visitorOf(seen, 'c', 2);
  expect(await home.ask(test, unit, { stage: 2 })).toMatchObject({
    version: 'c',
    counts: 'c',
    stage: 2,
  });
});

it('TAB3 attack 16: what was read of the company longer than 10 seconds ago gives no challenger', async () => {
  const home = homes.tenant;
  let takes = 0;
  const kind = await guarded('tenant', {
    facts: async (_read, { content }) => {
      now += takes;
      return content as Facts;
    },
  });
  // The features are kept for the tenant: an ask about another kind has read them.
  await home.ask(await runningTest(home), 'visitor:x');
  now += 9_000;
  const test = await runningTest(home, kind);
  const about = { tenantId, kind: test.kind, subject: test.subject };
  expect((await tenantArmsFor(getTenantDb(tenantId), about)).validUntil).toBe(later(1_000));
  expect(given(await home.ask(test, visitorOf(test)))).toEqual(DRAWN);
  takes = 1_001;
  expect(given(await home.ask(test, visitorOf(test)))).toEqual(PAUSED);
});

// ---- found by the review ----

it('TAB3 attack 17: a list that stops what is in use in the act `use` is refused, also when the kind does not name that act', async () => {
  // Every version is given out, so `use` is an act of every kind; this one names only `charge`.
  const kind = gateKind('platform', {
    acts: ['charge'],
    subjects: async () => ['plan'],
    limits: [FLOOR, { ...FLOOR, code: 'charge_floor', act: 'charge' }],
  });
  // What is in use costs 900.
  const stopped = await refusal(saveList(kind.key, { price_floor: 950 }));
  expect([stopped.code, stopped.detail]).toEqual([
    'in_use_breaks',
    [{ subject: 'plan', ref: 'old', code: 'price_floor' }],
  ]);
  expect(await code(saveList(kind.key, { charge_floor: 950 }))).toBe('in_use_breaks');
  // So signup goes on: nothing was saved, and what is in use is given.
  const about = { kind: kind.key, subject: 'plan' };
  expect(given(await homes.platform.ask(about, null))).toEqual(['a', null, 'no_test']);
  await saveList(kind.key, { price_floor: 900, charge_floor: 900 });
  newProcess();
  expect(given(await homes.platform.ask(about, null))).toEqual(['a', null, 'no_test']);
});
