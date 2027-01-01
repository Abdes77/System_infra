// Attacks on what is given out and on what staff reach, by somebody who did not build it (TAB3S14b): each tries
// to get a version given that is out, wanted back, unchecked, switched off or past a limit, to write a hard limit
// or decide a test without the right to, or to keep staff from hearing of it. `TAB3 attack <n>` are those of the
// step, and those found while reading the code stand under one of the numbers. Every case runs in both homes
// where both have it, on real rows, real totals and the real steps of the ticks (into-use-homes.ts).
import {
  authDb,
  commitChange,
  getTenantDb,
  platformApi,
  type SqlRunner,
  setDbRole,
  withTickReach,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import type { Facts } from '@erp/experiment-rules';
import { drawArm, type Json, pageArm, type VersionKey } from '@erp/experiments';
import {
  type Arm,
  armFor,
  defineTestKind,
  measureTenantSlice,
  openTenantTests,
  openTestOf,
  openTests,
  reportTouch,
  type TestKind,
  tenantArmFor,
  tenantArmsFor,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeTestKindForTests, testKind } from '../../../server/src/experiments/kinds.ts';
import { openSeamForTests } from '../../../server/src/experiments/open.ts';
import { tenantTick } from '../../../server/src/experiments/tenant-tick.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import { jobContext } from '../../../server/test/experiments/job-context.ts';
import { asTenantOwner } from '../../../server/test/experiments/planted-tests.ts';
import {
  forgetPricedKinds,
  saveList,
  touchesOf,
} from '../../../server/test/experiments/priced-kinds.ts';
import { AI, forgetStands, mode, STAFF } from '../../../server/test/experiments/tenant-things.ts';
import { B_WINS, B_WORSE_SINCE } from '../../../server/test/experiments/watched-figures.ts';
import { EXPERIMENT_ALERT_STATEMENTS } from '../../src/experiments/alerts.ts';
import { figuresMissingRule } from '../../src/experiments/figures.ts';
import { closeTenantTests, measurePlatformSlice } from '../../src/experiments/index.ts';
import { upkeepStep } from '../../src/experiments/steps/upkeep.ts';
import { experimentsPart } from '../../src/experiments/tick.ts';
import { setStaffTenantAccessForTests } from '../../src/tenant-access.ts';
import { FLOOR, thing as gated, gateKind, platformSide, removeKinds } from './gate-sides.ts';
import {
  clockAsItIs,
  codeOf,
  DAY,
  FULL_LIST,
  forgetHomes,
  gate,
  HOUR,
  type Home,
  type Kind,
  NAMES,
  newProcess,
  type One,
  platformHome,
  tenantHome,
} from './into-use-homes.ts';
import { auditOf, staffMember } from './staff-tools.ts';
import { testInput } from './stories/input.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
vi.setConfig({ testTimeout: 60_000 });

const db = authDb('admin');
const platformSql = <R extends Record<string, unknown>>(text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

beforeEach(() => {
  // Only this role may write the things in use, and the staff server and the ticks run with it.
  setDbRole('admin');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  clockAsItIs();
  setStaffTenantAccessForTests(null);
  Object.assign(dbFaults, {
    move: null,
    dead: false,
    change: null,
    touch: null,
    note: null,
    stage: null,
    unreadable: false,
  });
  vi.restoreAllMocks();
});
const switched: string[] = [];
afterAll(async () => {
  setDbRole('client');
  await forgetStands();
  await forgetHomes();
  await forgetPricedKinds();
  await removeKinds();
  await platformSql('delete from platform.experiment_switches where scope = any($1::text[])', [
    switched,
  ]);
});

/** The lines this process wrote about failures. */
const said = () => vi.mocked(console.error).mock.calls.map(([line]) => String(line));
type TenantHome = Home & { tenantId: string };
const isTenant = (home: Home): home is TenantHome => 'tenantId' in home;
/** The home of a case; a tenant of its own, which has the feature. */
async function homeOf(name: (typeof NAMES)[number]): Promise<Home> {
  if (name === 'platform') return platformHome(said);
  const home = await tenantHome();
  await grantTenantFeature(home.tenantId, 'experiments.core');
  return home;
}

/** `new` won by its figures and the AI put it into use. */
async function won(home: Home, kind: Kind, over: Parameters<Home['run']>[1] = {}): Promise<One> {
  const one = await home.run(kind, over);
  await one.figures(B_WINS);
  await one.apply(AI);
  return one;
}

/** Staff switch the tests of a kind off, or on again. */
async function turn(kind: Kind, off: boolean): Promise<void> {
  switched.push(`kind:${kind.key}`);
  await platformSql(
    `insert into platform.experiment_switches (scope, off, reason, set_by)
     values ($1, $2, 'a case says so', gen_random_uuid())
     on conflict (scope) do update set off = excluded.off`,
    [`kind:${kind.key}`, off],
  );
}

/** Changes the row past every rule, as time or a lost tick would. */
const plant = (home: Home, one: One, set: string, value: unknown) =>
  isTenant(home)
    ? asTenantOwner(
        home,
        `update tenant.experiments set ${set} = $3 where tenant_id = $1::uuid and id = $2::uuid`,
        [home.tenantId, one.id, value],
      )
    : platformSql(`update platform.experiments set ${set} = $2 where id = $1::uuid`, [
        one.id,
        value,
      ]);

interface Ask {
  unit?: string | null;
  act?: string;
  fresh?: boolean;
  /** The stage a caller of a tenant kept beside the unit: without it the unit is drawn anew. The platform keeps a row. */
  stage?: number;
}
/** Which version does the act, by what this process knows. */
const ask = (
  home: Home,
  one: One,
  { unit = null, act = 'use', fresh, stage }: Ask = {},
): Promise<Arm> => {
  const about = { kind: one.kind.key, subject: one.subject, unit, act };
  return isTenant(home)
    ? tenantArmFor(getTenantDb(home.tenantId, 'admin'), {
        ...{ tenantId: home.tenantId, ...about },
        ...(stage === undefined ? {} : { stage }),
      })
    : armFor({ ...about, ...(fresh === undefined ? {} : { fresh }) });
};
/** The same for a process that has read nothing yet. */
const askNew = (home: Home, one: One, more: Ask = {}, now = new Date()): Promise<Arm> => {
  newProcess(now);
  return ask(home, one, more);
};
const pageOf = (home: TenantHome, one: One) =>
  tenantArmsFor(getTenantDb(home.tenantId, 'admin'), {
    ...{ tenantId: home.tenantId, kind: one.kind.key, subject: one.subject },
  });

/** Somebody nobody noted, whose draw in the newest stage is `version`. */
async function unitOf(one: One, version: VersionKey): Promise<string> {
  const test = await one.row();
  for (;;) {
    const unit = `visitor:${newId()}`;
    if (drawArm(test, unit).version === version) return unit;
  }
}

/** What a unit of `a`, one of `b` and somebody without a unit get from the server; in a tenant a page says the same. */
async function everybody(home: Home, one: One, now = new Date()): Promise<string[]> {
  const units = [await unitOf(one, 'a'), await unitOf(one, 'b'), null];
  const given: string[] = [];
  newProcess(now);
  for (const unit of units) {
    const { version, counts } = await ask(home, one, { unit });
    given.push(`${version}/${counts}`);
  }
  if (isTenant(home)) {
    newProcess(now);
    const answer = await pageOf(home, one);
    const drawn = units.map((unit) => pageArm(answer, unit === null ? null : { unit }, now));
    expect(drawn.map(({ version, counts }) => `${version}/${counts}`)).toEqual(given);
  }
  return given;
}
const later = (ms: number, from = new Date()) => new Date(from.getTime() + ms);

/** All that an answer says of the test and the version: compared as a whole, no two states can stand in one. */
type Whole = Pick<Arm, 'testId' | 'version' | 'ref' | 'counts' | 'why'>;
const wholeOf = ({ testId, version, ref, counts, why }: Arm): Whole => ({
  ...{ testId, version, ref, counts, why },
});
const says = (
  testId: string | null,
  version: Whole['version'],
  ref: string | null,
  counts: VersionKey | null,
  why: Whole['why'],
): Whole => ({ testId, version, ref, counts, why });
/** An ask with its answer and how long it took. */
async function timed(call: Promise<Arm>): Promise<{ whole: Whole; ms: number }> {
  const begun = performance.now();
  const whole = wholeOf(await call);
  return { whole, ms: performance.now() - begun };
}
/** What an act with money gets that ran out of its 1.5 seconds: nothing. */
const LATE = says(null, 'none', null, null, 'paused');
/** Each answer is one of `allowed`; one that says nothing must have used up its time, and not all may have. */
function onlySay(asks: readonly { whole: Whole; ms: number }[], allowed: readonly Whole[]): void {
  const isLate = ({ whole, ms }: (typeof asks)[number]) => whole.version === 'none' && ms >= 1_400;
  const inTime = asks.filter((one) => !isLate(one));
  expect(inTime.length).toBeGreaterThan(0);
  for (const { whole } of asks.filter(isLate)) expect(whole).toEqual(LATE);
  for (const { whole } of inTime) expect(allowed).toContainEqual(whole);
}

// ---- 51

/** A list that stops the old version, which costs 600, and not the winner, which costs 900. */
const STOPS_OLD = { ...FULL_LIST, price_floor: 700 };

it.each(NAMES)(
  'TAB3 attack 51: a list that stops the old version and not the winner: nothing before the recheck, the winner for all after it, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    kind.facts.set('old', { price: 600 });
    const one = await won(home, kind);
    expect(await everybody(home, one)).toEqual(['a/a', 'b/b', 'b/null']);
    await saveList(kind.key, STOPS_OLD);
    // Nobody has checked the winner against this list: it may not stand in.
    expect(await everybody(home, one)).toEqual(['none/null', 'none/null', 'none/null']);
    await home.tick();
    expect(await everybody(home, one)).toEqual(['b/a', 'b/b', 'b/null']);
    // Every refusal of `a` is counted for staff.
    expect((await touchesOf(kind.key)).map(({ version }) => version)).toEqual(['a']);
  },
);

it.each(NAMES)(
  'TAB3 attack 51: a winner that is wanted back, unchecked, switched off, out or refused itself never stands in, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    kind.facts.set('old', { price: 600 });
    await saveList(kind.key, STOPS_OLD);
    const NOTHING = ['none', 'none', 'none'];
    const versions = async (one: One, now?: Date) =>
      (await everybody(home, one, now)).map((said) => said.split('/')[0]);
    const watched = () => won(home, kind);

    const wanted = await watched();
    expect(await versions(wanted)).toEqual(['b', 'b', 'b']);
    await wanted.wantBack();
    expect(await versions(wanted)).toEqual(NOTHING);

    const late = await watched();
    const until = Date.parse((await late.row()).watchedUntil as string);
    expect(await versions(late, new Date(until - 1))).toEqual(['b', 'b', 'b']);
    expect(await versions(late, new Date(until))).toEqual(NOTHING);

    const old = await watched();
    await plant(home, old, 'limits_rev', 0);
    expect(await versions(old)).toEqual(NOTHING);

    const out = await watched();
    const { versions: all } = await out.row();
    const dropped = { droppedAt: new Date().toISOString(), dropCode: 'price_floor' };
    await plant(
      home,
      out,
      'versions',
      JSON.stringify(all.map((v) => (v.key === 'b' ? { ...v, ...dropped } : v))),
    );
    expect(await versions(out)).toEqual(NOTHING);

    const off = await watched();
    await turn(kind, true);
    expect(await versions(off)).toEqual(NOTHING);
    await turn(kind, false);

    // Refused for this very act alone: a discount only this caller has. The winner is asked for itself.
    kind.facts.set('new', { discount: 80 });
    expect(await versions(off)).toEqual(NOTHING);
    kind.facts.delete('new');
    expect(await versions(off)).toEqual(['b', 'b', 'b']);

    // What nobody knows of the winner refuses it too.
    kind.facts.set('new', 'throws');
    expect(await versions(off)).toEqual(NOTHING);
  },
);

it('TAB3 attack 51: a page drawn just before the confirmation of the watch ends gives a challenger no longer than the server', async () => {
  const home = (await homeOf('tenant')) as TenantHome;
  const kind = await home.kind();
  for (const one of [await home.run(kind), await won(home, kind)]) {
    const until = Date.parse((await one.row()).watchedUntil as string);
    const unit = await unitOf(one, 'b');
    const before = new Date(until - 4_000);
    newProcess(before);
    const answer = await pageOf(home, one);
    for (const [at, version, counts] of [
      [before, 'b', 'b'],
      [new Date(until - 1), 'b', 'b'],
      [new Date(until), 'a', null],
      [new Date(until + 5_000), 'a', null],
    ] as const) {
      expect(pageArm(answer, { unit }, at)).toMatchObject({ version, counts });
      expect(await askNew(home, one, { unit }, at)).toMatchObject({ version, counts });
    }
    // Once it is over the page is told `a` for the usual 10 seconds, not asked again at once.
    newProcess(new Date(until));
    const paused = await pageOf(home, one);
    expect(paused).toMatchObject({ stages: [], current: 'a' });
    expect(Date.parse(paused.validUntil)).toBe(until + 10_000);
  }
});

// ---- 52

/** A kind whose facts stop at `meanwhile` once, between what an ask has read and its answer. */
async function slowKind(home: Home) {
  const hook: { meanwhile: (() => Promise<unknown>) | null } = { meanwhile: null };
  const kind = await home.kind({
    facts: async (_read, { content }) => {
      const { meanwhile } = hook;
      hook.meanwhile = null;
      await meanwhile?.();
      return content as Facts;
    },
  });
  return { kind, hook };
}

/** When a move commits, seen from an ask that is under way. */
type Moment = 'before the test is read' | 'between the test and the unit' | 'after both';

/**
 * Asks while `move` stands right before its commit, and lets it commit at `moment`: every read of the ask comes
 * wholly before the commit or wholly after it. Null: the ask ran out of its time and says nothing about the order.
 */
async function askAround(
  home: Home,
  { kind, hook }: Awaited<ReturnType<typeof slowKind>>,
  one: One,
  what: 'apply' | 'undo' | 'finish',
  move: () => Promise<unknown>,
  moment: Moment,
  more: Ask,
): Promise<Whole | null> {
  const middle = gate();
  const real = kind.real[what] as (...given: unknown[]) => Promise<unknown>;
  kind.over[what] = (async (...given: unknown[]) => {
    const answer = await real(...given);
    await middle.pass(given[0] as SqlRunner);
    return answer;
  }) as never;
  newProcess(new Date());
  const moving = move();
  await middle.pid;
  kind.over = {};
  let hasCommitted = false;
  const commit = async () => {
    middle.open();
    await moving;
    hasCommitted = true;
  };
  if (moment === 'before the test is read') {
    // The first read of the open tests waits for the commit, and then is the real one.
    const undo = openSeamForTests({
      platform: async () => {
        undo();
        await commit();
        return [...(await openTests({ fresh: true }))];
      },
      tenant: async (own) => {
        undo();
        await commit();
        return [...(await openTenantTests(own, { fresh: true }))];
      },
    });
  } else if (moment === 'between the test and the unit') {
    dbFaults.note = async (...given) => {
      dbFaults.note = null;
      await commit();
      return platformApi().experiment_unit_note(...given);
    };
  } else hook.meanwhile = commit;
  const { whole, ms } = await timed(ask(home, one, { fresh: true, ...more }));
  // The move came at the moment it was meant for, not after the answer.
  expect(hasCommitted || ms >= 1_000).toBe(true);
  middle.open();
  await moving;
  if (ms < 1_000) return whole;
  dbFaults.note = null;
  hook.meanwhile = null;
  return null;
}

it.each(NAMES)(
  'TAB3 attack 52: an apply, a return and an end that commit in the middle of an ask: the state before or the state after, never a mixture, %s',
  async (name) => {
    const home = await homeOf(name);
    const slow = await slowKind(home);
    const { kind } = slow;
    const orders = [
      'before the test is read',
      // A tenant draws by itself, so there no read lies between the two.
      ...(name === 'platform' ? (['between the test and the unit'] as const) : []),
      'after both',
    ] as const;
    /** The unit is a known one, as in the product: noted on the platform, with its stage in a tenant. */
    const known = async (one: One, version: VersionKey): Promise<Ask> => {
      const more = { unit: await unitOf(one, version), stage: 2 };
      expect(await askNew(home, one, more)).toMatchObject({ version, counts: version });
      return more;
    };
    const about: Record<
      'apply' | 'undo' | 'finish',
      (moment: Moment) => Promise<[One, () => Promise<unknown>, Ask, Whole]>
    > = {
      // Somebody without a unit gets what is in use: of all callers he alone sees an apply at once.
      apply: async (moment) => {
        const one = await home.run(kind);
        await one.figures(B_WINS);
        const is =
          moment === 'after both'
            ? says(one.id, 'a', 'old', null, 'not_taking_part')
            : says(one.id, 'b', 'new', null, 'not_taking_part');
        return [one, () => one.apply(AI), {}, is];
      },
      undo: async (moment) => {
        const one = await won(home, kind);
        const [apply] = await one.applies();
        const is = {
          'before the test is read': says(null, 'a', 'old', null, 'no_test'),
          // The version as it was when the test was read; the test is over, so nobody is counted in it.
          'between the test and the unit': says(one.id, 'b', 'new', null, 'not_taking_part'),
          'after both': says(one.id, 'b', 'new', 'b', 'drawn'),
        }[moment];
        return [one, () => one.undo(apply?.id as string, STAFF), await known(one, 'b'), is];
      },
      finish: async (moment) => {
        const one = await won(home, kind);
        const is = {
          'before the test is read': says(null, 'a', 'new', null, 'no_test'),
          'between the test and the unit': says(one.id, 'b', 'new', null, 'not_taking_part'),
          'after both': says(one.id, 'a', 'old', 'a', 'drawn'),
        }[moment];
        return [one, () => one.stop(STAFF, 'applied'), await known(one, 'a'), is];
      },
    };
    for (const what of ['apply', 'undo', 'finish'] as const) {
      for (const moment of orders) {
        // Nobody without a unit is noted.
        if (what === 'apply' && moment === 'between the test and the unit') continue;
        let whole: Whole | null = null;
        for (let tries = 0; whole === null && tries < 5; tries += 1) {
          const [one, move, more, is] = await about[what](moment);
          whole = await askAround(home, slow, one, what, move, moment, more);
          if (whole !== null) expect(whole, `${what}, ${moment}`).toEqual(is);
          // Whoever asks after the commit gets the state after it alone.
          const after = {
            apply: says(one.id, 'b', 'new', null, 'not_taking_part'),
            undo: says(null, 'a', 'old', null, 'no_test'),
            finish: says(null, 'a', 'new', null, 'no_test'),
          }[what];
          for (const asks of [more, {}]) {
            expect(wholeOf(await askNew(home, one, { ...asks, fresh: true }))).toEqual(after);
          }
        }
        expect(whole, `${what}, ${moment}: no ask was in time`).not.toBeNull();
      }
    }
  },
);

it.each(NAMES)(
  'TAB3 attack 52: who had `b` before the apply keeps it, by his row or by the stage that his caller hands over, %s',
  async (name) => {
    const home = await homeOf(name);
    const one = await home.run(await home.kind());
    await one.figures(B_WINS);
    // Units that the new stage would draw into `a`: one in ten.
    const units: string[] = [];
    const { id, stages } = await one.row();
    const next = [...stages, { no: 2, from: '', shares: { a: 1_000, b: 9_000, c: 0 } }];
    while (units.length < 5) {
      const unit = await unitOf(one, 'b');
      if (drawArm({ id, stages: next }, unit).version === 'a') units.push(unit);
    }
    const kept = says(id, 'b', 'new', 'b', 'drawn');
    for (const unit of units) {
      expect(wholeOf(await askNew(home, one, { unit, stage: 1 }))).toEqual(kept);
    }
    await one.apply(AI);
    for (const unit of units) {
      expect(wholeOf(await askNew(home, one, { unit, stage: 1 }))).toEqual(kept);
      // In a tenant nobody but the caller knows the unit: without its stage it is a new one, and counts as such.
      expect(wholeOf(await askNew(home, one, { unit }))).toEqual(
        name === 'platform' ? kept : says(id, 'a', 'old', 'a', 'drawn'),
      );
    }
  },
);

it.each(NAMES)(
  'TAB3 attack 52: after `finish` a process gives the old version for 10 seconds at most, and nothing of it to an act with money, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await won(home, kind);
    const unit = await unitOf(one, 'a');
    const begun = new Date();
    newProcess(begun);
    expect(await ask(home, one, { unit })).toMatchObject({ ref: 'old' });
    await one.stop(STAFF, 'applied');
    if (name === 'platform') {
      expect(await ask(home, one, { unit, fresh: true })).toMatchObject({ ref: 'new' });
    }
    expect(await askNew(home, one, { unit }, later(10_001, begun))).toMatchObject({
      testId: null,
      ref: 'new',
    });
  },
);

/** The winner came into use so many days ago, and its stage began then. */
async function watchedFor(home: Home, one: One, days: number): Promise<void> {
  const { stages } = await one.row();
  const at = later(-days * DAY).toISOString();
  const first = later(-(days + 5) * DAY).toISOString();
  const moved = stages.map((s, i) => ({ ...s, from: i === stages.length - 1 ? at : first }));
  await plant(home, one, 'stages', JSON.stringify(moved));
  await plant(home, one, 'watch_from', at);
}

it.each(NAMES)(
  'TAB3 attack 52: a hand that put the old version back while the winner was watched: the end of the watch does not close it, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const [back, other, kept] = [
      await won(home, kind),
      await won(home, kind),
      await won(home, kind),
    ] as const;
    await back.put('old');
    await other.put('by hand');
    for (const one of [back, other, kept]) await watchedFor(home, one, 15);
    expect(await home.tick()).toEqual([]);
    for (const [one, ref] of [
      [back, 'old'],
      [other, 'by hand'],
    ] as const) {
      expect(await one.row()).toMatchObject({
        ...{ state: 'ended', outcome: 'stopped', outcomeCode: 'undo_blocked' },
      });
      // What the hand put there stays and is open, and the record stands: staff may still undo it.
      expect(await one.inUse()).toBe(ref);
      expect(
        kind.calls.filter(({ subject }) => subject === one.subject).map((c) => c.what),
      ).toEqual(['apply']);
      expect(await one.applies()).toMatchObject([{ isUndone: false, isRefused: true }]);
      expect(await alertsOf(home, one)).toEqual(['experiment_undo_blocked']);
      expect(await askNew(home, one, { fresh: true })).toMatchObject({ testId: null, ref });
    }
    expect(await kept.row()).toMatchObject({ outcome: 'applied', outcomeCode: 'watched' });
    expect(await kept.inUse()).toBe('new');
    // Told once, whoever looks again.
    if (isTenant(home)) {
      await home.tick(later(HOUR));
      const told = (await touchesOf(kind.key)).filter(({ code }) => code === 'engine.undo_blocked');
      expect(told.map(({ n }) => n)).toEqual([1, 1]);
    }
  },
);

// ---- 53

it.each(NAMES)(
  'TAB3 attack 53: a return is wanted while the switch is off, nothing can be read, or the kind is not known, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await won(home, kind);
    const unit = await unitOf(one, 'b');
    newProcess(new Date());
    const drawn = isTenant(home) ? await pageOf(home, one) : null;
    await one.wantBack();
    expect(await everybody(home, one)).toEqual(['a/null', 'a/null', 'a/null']);
    await turn(kind, true);
    expect(await everybody(home, one)).toEqual(['a/null', 'a/null', 'a/null']);
    await turn(kind, false);

    // A process that has read the test before, and then nothing more: the old version, never the winner.
    const begun = new Date();
    newProcess(begun);
    expect((await ask(home, one, { unit })).version).toBe('a');
    dbFaults.unreadable = 'fails';
    expect((await ask(home, one, { unit })).version).toBe('a');
    expect((await askNew(home, one, { unit })).version).not.toBe('b');
    if (!isTenant(home)) {
      expect(await askNew(home, one, { unit, fresh: true })).toMatchObject({
        ...{ version: 'none', counts: null },
      });
    }
    dbFaults.unreadable = false;

    // A page drawn before the return was wanted keeps the winner for its 10 seconds, and not a moment longer.
    if (drawn) {
      const over = Date.parse(drawn.validUntil);
      expect(pageArm(drawn, { unit }, new Date(over)).version).toBe('b');
      expect(pageArm(drawn, { unit }, new Date(over + 1))).toMatchObject({
        ...{ version: 'a', counts: null },
      });
    }

    // Nobody here can say what a version of an unknown kind may do: nothing of it is given.
    const known = testKind(kind.key) as TestKind;
    removeTestKindForTests(kind.key);
    try {
      expect(await askNew(home, one, { unit })).toMatchObject({ version: 'none', ref: null });
      if (isTenant(home)) expect(await pageOf(home, one)).toMatchObject({ allowed: [] });
    } finally {
      defineTestKind(known);
    }
    expect((await askNew(home, one, { unit })).version).toBe('a');
  },
);

// ---- 54

it('TAB3 attack 54: a tenant that lost the feature, before the tick closes its test: a version in use, uncounted, and none once a return is wanted', async () => {
  const home = await tenantHome();
  const kind = await home.kind();
  const [one, wanted, running] = [
    await won(home, kind),
    await won(home, kind),
    await home.run(kind),
  ];
  await wanted.wantBack();
  for (const [test, server, page] of [
    [one, 'b', 'a'],
    [wanted, 'a', 'a'],
    [running, 'a', 'a'],
  ] as const) {
    for (const unit of [await unitOf(test, 'a'), await unitOf(test, 'b'), null]) {
      expect(await askNew(home, test, { unit })).toMatchObject({ version: server, counts: null });
      const answer = await pageOf(home, test);
      expect(answer).toMatchObject({ stages: [], current: 'a', newUnitsUntil: null });
      expect(pageArm(answer, unit === null ? null : { unit }, new Date())).toMatchObject({
        ...{ version: page, counts: null },
      });
    }
  }
  // Also here the winner passes its own limits only.
  kind.facts.set('new', { discount: 80 });
  expect((await askNew(home, one)).version).toBe('a');
  kind.facts.delete('new');
  // The tick closes them all, and from then on both ways say the same.
  await withTickReach(() => closeTenantTests(home.tenantId, new Date()));
  for (const test of [one, wanted, running]) {
    expect(await test.inUse()).toBe('old');
    expect(await askNew(home, test)).toMatchObject({ testId: null, ref: 'old' });
    expect((await pageOf(home, test)).allowed).toMatchObject([{ version: 'a', ref: 'old' }]);
  }
});

// ---- 55

it('TAB3 attack 55: callers of `fresh` at once with a touch, an apply and a save: nobody gets what was read before he asked', async () => {
  const home = await homeOf('platform');
  const kind = await home.kind();
  const many = (one: One, unit: string | null) =>
    Array.from({ length: 6 }, () => timed(ask(home, one, { unit, fresh: true })));
  /** A visitor of `b` who has his row, so that no apply that comes first draws him anew. */
  const visitorOf = async (one: One) => {
    const unit = await unitOf(one, 'b');
    onlySay(await Promise.all(many(one, unit)), [has(one)]);
    return unit;
  };
  const has = ({ id }: One) => says(id, 'b', 'new', 'b', 'drawn');
  newProcess(new Date());
  clockAsItIs();
  for (let round = 0; round < 8; round += 1) {
    const one = await home.run(kind);
    const ofB = await visitorOf(one);
    await one.figures(B_WINS);
    // Asks before, asks while it commits, and asks begun after the commit was heard: those see it, all of them.
    const before = many(one, ofB);
    const nobodys = many(one, null);
    const applying = one.apply(AI);
    const meanwhile = many(one, ofB);
    await applying;
    const applied = says(one.id, 'b', 'new', null, 'not_taking_part');
    onlySay(await Promise.all(many(one, null)), [applied]);
    onlySay(await Promise.all([...before, ...meanwhile]), [has(one)]);
    const running = says(one.id, 'a', 'old', null, 'not_taking_part');
    onlySay(await Promise.all(nobodys), [running, applied]);

    // A `never` limit refuses the winner: the return is wanted.
    const touching = platformApi().experiment_touch(
      ...([kind.key, one.id, 'b', 'price_floor', true, null] as const),
    );
    const beside = many(one, ofB);
    await touching;
    const returning = says(one.id, 'a', 'old', null, 'returning');
    onlySay(await Promise.all(many(one, ofB)), [returning]);
    onlySay(await Promise.all(beside), [has(one), returning]);
  }
  // A save of the list: from its commit on nobody gets a version that it did not check.
  const one = await home.run(kind);
  const ofB = await visitorOf(one);
  const saving = saveList(kind.key, { ...FULL_LIST, price_floor: 600 });
  const beside = many(one, ofB);
  await saving;
  const unchecked = says(one.id, 'a', 'old', null, 'paused');
  onlySay(await Promise.all(many(one, ofB)), [unchecked]);
  onlySay(await Promise.all(beside), [has(one), unchecked]);
});

it('TAB3 attack 55: a read that fails or hangs gives nothing to all who wait for it, in their time, and to nobody after it', async () => {
  const home = await homeOf('platform');
  const kind = await home.kind();
  const one = await home.run(kind);
  const unit = await unitOf(one, 'b');
  newProcess(new Date());
  clockAsItIs();
  const many = () =>
    Promise.all([1, 2, 3, 4].map(() => timed(ask(home, one, { unit, fresh: true }))));
  const has = [says(one.id, 'b', 'new', 'b', 'drawn')];
  onlySay(await many(), has);
  for (const how of ['fails', 'hangs'] as const) {
    dbFaults.unreadable = how;
    const begun = performance.now();
    for (const { whole } of await many()) expect(whole).toEqual(LATE);
    expect(performance.now() - begun).toBeLessThan(3_000);
    dbFaults.unreadable = false;
    onlySay(await many(), has);
  }
});

// ---- 56

/** Units of a test that all wait for their first result, `n` of each version. */
async function plantDue(home: Home, one: One, n: number): Promise<void> {
  const [column, value] = isTenant(home) ? ['tenant_id, ', '$1::uuid, '] : ['', ''];
  const text = `insert into ${home.name}.experiment_units
       (${column}test_id, unit, version, stage, share, counted, seen_at, due_at)
     select ${value}$2::uuid, $3::text || v || i, v, 1, 3000, true, now() - interval '2 days', now() - interval '1 day'
       from unnest(array['a', 'b', 'c']) v, generate_series(1, $4::int) i
      where $1::uuid is null or $1::uuid is not null`;
  const params = [one.id, `due:${newId()}:`, n];
  if (isTenant(home)) await asTenantOwner(home, text, [home.tenantId, ...params]);
  else await platformSql(text, [null, ...params]);
}

/** What a call may be refused with when another one was first. */
const LOST = ['changed_since', 'wrong_state', 'version_dropped', 'done'];

it.each(NAMES)(
  'TAB3 attack 56: a slice, handed-in totals and a kept verdict at once with a touch, a drop and a recheck, 50 times in changing orders, %s',
  { timeout: 240_000 },
  async (name) => {
    const home = await homeOf(name);
    const measured = await home.kind({
      measure: async (_read, _goal, units) => new Map(units.map(({ unit }) => [unit, 1])),
    });
    const handed = await home.kind();
    const actor = { userId: null, staffId: null, requestId: 'given-out' };
    const slice = (one: One) =>
      isTenant(home)
        ? measureTenantSlice(
            getTenantDb(home.tenantId, 'admin'),
            commitChange,
            actor,
            one.id,
            new Date(),
          )
        : measurePlatformSlice(one.id, new Date());
    const touch = async (one: One) =>
      reportTouch(
        isTenant(home)
          ? { scope: 'tenant', db: getTenantDb(home.tenantId, 'admin') }
          : { scope: 'platform' },
        {
          kind: one.kind.key,
          test: openTestOf(await one.row(), home.name),
          key: 'c',
          answer: { ok: false, code: 'price_floor', kind: 'never' },
        },
        new Date(),
      );
    for (let round = 0; round < 50; round += 1) {
      const kind = round % 2 === 0 ? measured : handed;
      const one = await home.run(kind);
      if (kind === measured) await plantDue(home, one, 40);
      else await one.figures(B_WINS);
      // The list is a newer one, so the tick has every test of the kind to check again.
      await plant(home, one, 'limits_rev', 0);
      const calls = [
        () => (kind === measured ? slice(one) : one.figures(B_WINS)),
        // What it did depends on who came first: a drop, an apply or nothing.
        async () => void (await home.lookAt(one)),
        () => touch(one),
        () => one.shares({ a: 7000, b: 3000, c: 0 }, STAFF),
        () => home.tick(),
      ];
      const turn = round % calls.length;
      const ordered = [...calls.slice(turn), ...calls.slice(0, turn)];
      if (round % 4 > 1) ordered.reverse();
      const all = Promise.all(ordered.map((call) => codeOf(call())));
      const ends = await Promise.race([
        all,
        new Promise<'hangs'>((done) => setTimeout(done, 15_000, 'hangs').unref()),
      ]);
      expect(ends, `round ${round}`).not.toBe('hangs');
      const codes = (ends as unknown[]).filter((end) => typeof end === 'string');
      for (const code of codes) {
        expect([...LOST, 'counted', 'dropped', 'return_wanted']).toContain(code);
      }
      // Whoever came first: `c` is out, and one more tick leaves the test decided and checked.
      expect((await one.row()).versions[2]?.droppedAt).not.toBeNull();
      await home.tick();
      expect(await one.row()).toMatchObject({ returnWanted: null });
      if (one.kind === handed) expect((await one.row()).state).toBe('watching');
      await one.stop(STAFF);
    }
    expect(said().filter((line) => /40P01|deadlock/i.test(line))).toEqual([]);
  },
);

it.each(NAMES)(
  'TAB3 attack 56: a whole tick in which a kind uses up its time to measure while a return, a drop, a verdict and the confirmation fall due, %s',
  { timeout: 90_000 },
  async (name) => {
    const home = await homeOf(name);
    const silent = await home.kind({ measure: () => new Promise(() => {}) });
    const kind = await home.kind();
    const waiting = await home.run(silent);
    await plantDue(home, waiting, 3);
    const back = await won(home, kind);
    await back.wantBack();
    const wins = await home.run(kind);
    await wins.figures(B_WINS);
    const plain = await home.run(kind);
    const own = await home.kind();
    const checked = await home.run(own);
    own.facts.set('third', { price: 100 });
    await saveList(own.key, FULL_LIST);
    // The confirmation of each is nearly over.
    const soon = later(60_000).toISOString();
    const tests = [waiting, wins, plain, checked];
    for (const one of tests) await plant(home, one, 'watched_until', soon);

    const now = new Date();
    const begun = performance.now();
    if (isTenant(home)) {
      const { ctx } = jobContext(home.tenantId, { signal: AbortSignal.timeout(20_000) });
      const handle = getTenantDb(home.tenantId, 'admin');
      await tenantTick(
        { ...ctx, db: handle, commit: (change) => commitChange(handle, change) },
        { now },
      );
    } else {
      // What the cron route leaves the part: 12 seconds.
      await experimentsPart().run({
        ...{ now, left: () => 12_000 - (performance.now() - begun) },
        ...{ cursorPrefix: `tab3s14a_given_${silent.key}`, tenantIds: [] },
        kinds: [silent.key, kind.key, own.key],
      });
    }
    // The job has 20 seconds, the route 12.
    expect(performance.now() - begun).toBeLessThan(isTenant(home) ? 20_000 : 12_000);
    expect(await back.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
    expect(await wins.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect((await checked.row()).versions[2]).toMatchObject({ dropCode: 'price_floor' });
    // Nobody starves: also the test whose results never come is confirmed, and decided by what is there.
    for (const one of tests) {
      expect(Date.parse((await one.row()).watchedUntil as string)).toBeGreaterThan(
        now.getTime() + HOUR / 2,
      );
    }
  },
);

// ---- 57

/** In the subject of each test of a case: nobody of the staff may read it in a refusal. */
const MARK = `mark${newId().replaceAll('-', '').slice(-12)}`;

it('TAB3 attack 57: amounts that changed between the two calls of a confirmation start nothing', async () => {
  const side = platformSide();
  const kind = gateKind('platform', { confirmsMissing: true, limits: [FLOOR] });
  const staff = staffMember('owner');
  try {
    const testId = await side.create(
      testInput(kind.key, {
        subject: MARK,
        versions: [gated('old'), gated('new')],
        shares: { a: 5_000, b: 5_000 },
      }),
    );
    const start = async (more: object = {}) => {
      const { rev } = await side.read(testId);
      return staff.call('start', { testId, rev, ...more });
    };
    type Shown = {
      data: { data: { reason: string; codes: string[]; rev: number; amounts: Json } };
    };
    const shownOf = (answer: unknown) => (answer as Shown).data.data;
    const first = await start();
    expect(shownOf(first)).toMatchObject({ reason: 'limits_missing' });
    const { codes, rev, amounts } = shownOf(first);
    kind.facts.set('new', { price: 400 });
    const second = await start({ confirm: { codes, rev, amounts } });
    expect(second.status).toBe(409);
    expect((await side.read(testId)).state).toBe('draft');
    const shown = shownOf(second);
    expect(shown.amounts).not.toEqual(amounts);
    // Of two at once with the right amounts one starts it.
    const both = await Promise.all(
      [1, 2].map(() => start({ confirm: { ...shown, reason: undefined } })),
    );
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await side.read(testId)).toMatchObject({ state: 'running', waivedBy: staff.staffId });
    for (const answer of [first, second, ...both]) {
      expect(JSON.stringify(answer.data)).not.toContain(MARK);
    }
  } finally {
    await side.close();
  }
});

it.each(NAMES)(
  'TAB3 attack 57: a decision at once with the watch that applies by the stored figures: one of them, and staff hear which, %s',
  async (name) => {
    const home = await homeOf(name);
    const staff = staffMember('owner');
    const at = isTenant(home) ? { tenantId: home.tenantId } : {};
    // The first four one after the other, so that each order is proven each time; then both at once.
    for (let round = 0; round < 12; round += 1) {
      const kind = await home.kind();
      const one = await home.run(kind);
      await one.figures(B_WINS);
      const { rev } = await one.row();
      const use = round % 2 === 0 ? 'keep' : 'b';
      const decide = () =>
        staff.call('decide', { ...at, testId: one.id, use, rev, reason: 'as we agreed' });
      const isStaffFirst = round % 4 < 2;
      const first = isStaffFirst ? decide() : home.tick();
      if (round < 4) await first;
      const second = isStaffFirst ? home.tick() : decide();
      const answer = (await Promise.all([first, second]))[isStaffFirst ? 0 : 1];
      const { status, data } = answer as { status: number; data: Record<string, unknown> };
      const row = await one.row();
      const applies = await one.applies();
      if (status === 200) {
        expect(row.state).toBe(use === 'keep' ? 'ended' : 'watching');
        expect(applies.map(({ by }) => by)).toEqual(use === 'keep' ? [] : ['staff']);
      } else {
        expect([status, (data.data as { reason: string }).reason]).toEqual([409, 'changed_since']);
        expect(row.state).toBe('watching');
        expect(applies.map(({ by }) => by)).toEqual(['ai']);
      }
      if (round < 4) expect(status).toBe(isStaffFirst ? 200 : 409);
      expect(await one.inUse()).toBe(row.state === 'watching' ? 'new' : 'old');
    }
  },
);

it('TAB3 attack 57: a save of the limits at once with an apply never leaves a version in use that the list stops', async () => {
  const home = await homeOf('platform');
  const staff = staffMember('owner');
  for (let round = 0; round < 10; round += 1) {
    const kind = await home.kind();
    kind.facts.set('new', { price: 600 });
    const one = await home.run(kind);
    await one.figures(B_WINS);
    const [{ rev: expectedRev } = { rev: 0 }] = await platformSql<{ rev: number }>(
      'select rev from platform.experiment_kinds where kind = $1',
      [kind.key],
    );
    const save = () =>
      staff.call('limits.save', {
        ...{ kind: kind.key, values: { price_floor: 700 }, expectedRev, reason: 'a new floor' },
      });
    const apply = () => codeOf(one.apply(round % 4 < 2 ? AI : STAFF));
    // The first two one after the other, so that each order is proven each time; then both at once.
    const isSaveFirst = round % 2 === 0;
    const early = isSaveFirst ? save() : apply();
    if (round < 2) await early;
    const late = isSaveFirst ? apply() : save();
    const [first, second] = await Promise.all([early, late]);
    const saved = (isSaveFirst ? first : second) as Awaited<ReturnType<typeof save>>;
    const applied = isSaveFirst ? second : first;
    const isSaved = saved.status === 200;
    const isIn = (await one.inUse()) === 'new';
    if (round < 2) expect(isSaved).toBe(isSaveFirst);
    expect(isSaved).toBe(!isIn);
    if (isSaved) expect(applied).toBe('price_floor');
    else {
      expect(saved.data).toMatchObject({
        data: { reason: 'in_use_breaks', breaks: [{ ref: 'new', code: 'price_floor' }] },
      });
    }
  }
});

it('TAB3 attack 57: no refusal about a tenant’s test names its subject or content, and nothing of it is read or moved without the row of the request', async () => {
  const home = (await homeOf('tenant')) as TenantHome;
  const { tenantId } = home;
  const kind = await home.kind();
  const run = (subject: string) => home.run(kind, { subject: `${MARK} ${subject}` });
  const [running, watched, other] = [await run('one'), await run('two'), await run('three')];
  await watched.figures(B_WINS);
  const applyId = await watched.apply(AI);
  await other.stop(STAFF);
  kind.facts.set('third', { price: 100 });
  const reason = 'a case says so';
  const asked = (one: One, rev: number): [string, Record<string, unknown>][] => {
    const about = { tenantId, testId: one.id };
    return [
      ['start', { ...about, rev }],
      ['setShares', { ...about, rev, shares: { a: 5000, b: 5000 } }],
      ['setShares', { ...about, rev, shares: { a: 5000, b: 4000, c: 500 } }],
      ['decide', { ...about, rev: rev + 7, use: 'b', reason }],
      ['decide', { ...about, rev, use: 'd', reason }],
      ['decide', { ...about, rev, use: 'c', reason }],
    ];
  };
  const staff = staffMember('owner');
  const refused: string[] = [];
  for (const one of [running, watched, other]) {
    const { rev } = await one.row();
    for (const [procedure, input] of asked(one, rev)) {
      const { status, data } = await staff.call(procedure, input);
      if (status === 200) continue;
      refused.push(JSON.stringify(data));
      expect(status, procedure).toBeLessThan(500);
    }
  }
  expect(refused.length).toBeGreaterThan(12);
  for (const text of refused) {
    for (const word of [MARK, '"words"', 'content', '"new"', '"old"', '"third"']) {
      expect(text).not.toContain(word);
    }
  }

  // Without the row in the tenant's log: an error of the server, no word of a test, and nothing moved.
  const before = [await running.row(), await watched.row(), await watched.applies()];
  const { rev } = await running.row();
  const blind = staffMember('owner');
  setStaffTenantAccessForTests({
    write() {
      throw new Error('the log cannot be written');
    },
  });
  const about = { tenantId, testId: running.id };
  for (const [procedure, input] of [
    ['list', { tenantId }],
    ['get', about],
    ['events', about],
    ['report', about],
    ['forecast', about],
    ['applies.list', { tenantId }],
    ['setShares', { ...about, rev, shares: { a: 5000, b: 2500, c: 2500 } }],
    ['stop', { ...about, rev, reason }],
    ['decide', { ...about, rev, use: 'keep', reason }],
    ['undo', { tenantId, applyId, reason }],
  ] as const) {
    const { status, data } = await blind.call(procedure, input);
    expect(status, procedure).toBe(500);
    expect(JSON.stringify(data)).not.toContain(MARK);
  }
  setStaffTenantAccessForTests(null);
  expect([await running.row(), await watched.row(), await watched.applies()]).toEqual(before);
  expect(await auditOf(tenantId, blind.staffId)).toEqual({ staff: [], tenant: [] });

  // And in its order: the row of the request, the record of the look, then the move.
  expect((await blind.call('stop', { ...about, rev, reason })).status).toBe(200);
  expect((await blind.call('undo', { tenantId, applyId, reason })).status).toBe(200);
  const { tenant } = await auditOf(tenantId, blind.staffId);
  expect(tenant[0]).toBe('staff_access.tests_write');
  expect(tenant.indexOf('experiments.staff_read')).toBeLessThan(
    tenant.indexOf('experiments.returned'),
  );
});

// ---- 58

/** The alerts that are open about this test at `now`, by what their rules read; each at most once. */
async function alertsOf(home: Home, one: One, now = new Date()): Promise<string[]> {
  const ctx = { now, tenantIds: isTenant(home) ? [home.tenantId] : [] };
  const found: string[] = [];
  for (const [code, statement] of Object.entries(EXPERIMENT_ALERT_STATEMENTS)) {
    const { text, values } = statement(ctx);
    const rows = await db.query<{ id: string }>(text, values);
    found.push(...rows.filter(({ id }) => id === one.id).map(() => code));
  }
  const missing = await figuresMissingRule.evaluate({ now });
  found.push(
    ...missing.filter(({ key }) => key.endsWith(one.id)).map(() => 'experiment_figures_missing'),
  );
  return found;
}

it.each(NAMES)(
  'TAB3 attack 58: the alerts along the whole way of a test: each at its moment, once, and gone with its reason, %s',
  async (name) => {
    const home = await homeOf(name);
    const inTenant = isTenant(home);
    const kind = await home.kind();
    await mode(kind.key, 'staff_first');
    const one = await home.run(kind);
    const now = () => alertsOf(home, one);
    expect(await now()).toEqual([]);
    await one.figures(B_WINS);
    expect(await home.tick()).toEqual([]);
    expect(await now()).toEqual(['experiment_waits']);
    await home.tick();
    expect(await now()).toEqual(['experiment_waits']);
    await one.apply(STAFF);
    // Of a winner of staff the platform tells nobody; the index row of a tenant does not say whose it is.
    const watched = inTenant ? ['experiment_applied'] : [];
    expect(await now()).toEqual(watched);

    await one.figures([...B_WINS, ...B_WORSE_SINCE]);
    await home.tick();
    await home.tick();
    expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: null });
    expect(await now()).toEqual([...watched, 'experiment_worse']);

    // A limit refuses the old version, and then the winner itself.
    kind.facts.set('old', { discount: 80 });
    expect((await askNew(home, one, { unit: await unitOf(one, 'a') })).version).toBe('b');
    expect(await now()).toEqual([...watched, 'experiment_worse', 'experiment_none_allowed']);
    kind.facts.delete('old');
    kind.facts.set('new', { price: 100 });
    expect((await askNew(home, one)).version).toBe('a');
    kind.facts.delete('new');
    expect(await one.row()).toMatchObject({ returnWanted: 'price_floor' });
    await home.tick();
    expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: 'price_floor' });
    expect(await now()).toEqual(['experiment_returned', 'experiment_none_allowed']);
    // An hour without a refusal, and seven days.
    expect(await alertsOf(home, one, later(HOUR + 60_000))).toEqual(['experiment_returned']);
    expect(await alertsOf(home, one, later(8 * DAY))).toEqual([]);

    // A winner of the AI, until its watch ends.
    await mode(kind.key, 'ai_applies');
    const next = await home.run(kind);
    await next.figures(B_WINS);
    await home.tick();
    expect(await alertsOf(home, next)).toEqual(['experiment_applied']);
    // The platform's own watch is silent; a tenant's is seen in the health of that tenant (TAB3-F3).
    const silent = later(61 * 60_000);
    expect(await alertsOf(home, next, silent)).toEqual([
      'experiment_applied',
      ...(inTenant ? [] : ['experiment_watch_silent']),
    ]);
    await home.tick(silent);
    expect(await alertsOf(home, next, silent)).toEqual(['experiment_applied']);
    await watchedFor(home, next, 15);
    await home.tick();
    expect(await next.row()).toMatchObject({ outcome: 'applied' });
    expect(await alertsOf(home, next)).toEqual([]);
  },
);

it('TAB3 attack 58: results that never came are told beside the others, and no more once the test is over', async () => {
  const home = await homeOf('platform');
  const kind = await home.kind({ measure: async () => new Map() });
  await mode(kind.key, 'staff_first');
  const one = await home.run(kind);
  await one.plantFigures(B_WINS);
  await one.plantFigures([
    { goal: 'chosen_1d:missing', stage: 1, version: 'a', n: 30, sum: 0, squares: 0, hits: 0 },
  ]);
  expect(await alertsOf(home, one)).toEqual(['experiment_figures_missing']);
  await one.stop(STAFF);
  expect(await alertsOf(home, one)).toEqual([]);
});

it('TAB3 attack 58: staff hear of a winner that a closing could not take back, also when the count failed right after it', async () => {
  const home = await tenantHome();
  const { tenantId } = home;
  const kind = await home.kind();
  const one = await won(home, kind);
  await one.put('by hand');
  dbFaults.touch = () => Promise.reject(new Error('the platform is away'));
  await expect(withTickReach(() => closeTenantTests(tenantId, new Date()))).rejects.toThrow();
  dbFaults.touch = null;
  expect(await one.row()).toMatchObject({ state: 'ended', outcomeCode: 'undo_blocked' });
  expect(await alertsOf(home, one)).toEqual([]);
  // The job of the tenant does not run any more; the pass of the next day tells it, once.
  const pass = (now: Date) =>
    withTickReach(() =>
      upkeepStep.run({
        ...{ now, left: () => 60_000, tenantIds: [tenantId], kinds: [] },
        cursorPrefix: `tab3s14a_upkeep_${tenantId}`,
      }),
    );
  for (const now of [later(23 * HOUR), later(47 * HOUR)]) {
    await pass(now);
    expect(await alertsOf(home, one)).toEqual(['experiment_undo_blocked']);
  }
  expect((await touchesOf(kind.key)).map(({ version, code, n }) => [version, code, n])).toEqual([
    ['b', 'engine.undo_blocked', 1],
  ]);
});
