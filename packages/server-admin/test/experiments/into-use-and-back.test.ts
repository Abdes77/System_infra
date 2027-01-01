// Attacks on the way of a version into use and back by somebody who did not build it (TAB3S14a): each tries
// to leave a bad version in use, to put one into use that nobody may, or to lose what was there before.
// `TAB3 attack <n>` are those of the step, and those found while reading the code stand under one of the
// numbers. Every case runs in both homes where both have it, on real rows, real totals and the real steps of
// the ticks (into-use-homes.ts).
import { platformApi, type SqlRunner, withTickReach } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { type By, defineTestKind, ExperimentError, type TestKind } from '@erp/server/experiments';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeTestKindForTests, testKind } from '../../../server/src/experiments/kinds.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import {
  forgetPricedKinds,
  saveList,
  touchesOf,
} from '../../../server/test/experiments/priced-kinds.ts';
import { chose, type Handed } from '../../../server/test/experiments/report-as-verdict.ts';
import {
  AI,
  forgetStands,
  KIND,
  mode,
  STAFF,
  WATCH,
} from '../../../server/test/experiments/tenant-things.ts';
import {
  B_WINS,
  B_WORSE_SINCE,
  IMPOSSIBLE,
  NOBODY_WINS,
} from '../../../server/test/experiments/watched-figures.ts';
import { closeTenantTests } from '../../src/experiments/index.ts';
import { money } from './figure-stories/home.ts';
import {
  codeOf,
  DAY,
  FULL_LIST,
  forgetHomes,
  gate,
  HOUR,
  type Home,
  hold,
  type Kind,
  NAMES,
  type One,
  platformHome,
  tenantHome,
  waitsFor,
} from './into-use-homes.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  Object.assign(dbFaults, {
    move: null,
    dead: false,
    change: null,
    touch: null,
    stage: null,
    unreadable: false,
  });
  vi.restoreAllMocks();
});
afterAll(async () => {
  await forgetStands();
  await forgetHomes();
  await forgetPricedKinds();
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_switches where scope = any($1::text[])', [switched]),
  );
});

/** What the engine refuses an apply of the watch with when figures or mode changed since its look. */
const ANEW = ['no_winner', 'leads_differ', 'staff_first'];
/** The lines the platform's tick wrote about failures. */
const said = () => vi.mocked(console.error).mock.calls.map(([line]) => String(line));
/** The home of a case: a tenant's job looks at every open test, so each case has a tenant of its own. */
const homeOf = async (name: (typeof NAMES)[number]): Promise<Home> =>
  name === 'platform' ? platformHome(said) : tenantHome();
/** The closing as the fleet's tick does it: by the reach of the database. */
const closing = (tenantId: string) => withTickReach(() => closeTenantTests(tenantId, new Date()));
const later = (ms: number, from = new Date()) => new Date(from.getTime() + ms);
const lockOf = (home: Home, one: One) =>
  'tenantId' in home ? { id: one.id, tenantId: home.tenantId as string } : { id: one.id };

/** `new` won by its figures and the AI put it into use. */
async function won(home: Home, kind: Kind, over: Parameters<Home['run']>[1] = {}): Promise<One> {
  const one = await home.run(kind, over);
  await one.figures(B_WINS);
  await one.apply(AI);
  return one;
}
const switched: string[] = [];
/** Staff switch the tests of a kind off, or on again. */
async function turn(kind: Kind, off: boolean): Promise<void> {
  switched.push(`kind:${kind.key}`);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_switches (scope, off, reason, set_by)
       values ($1, $2, 'a case says so', gen_random_uuid())
       on conflict (scope) do update set off = excluded.off`,
      [`kind:${kind.key}`, off],
    ),
  );
}
const standing = async (one: One) => (await one.applies()).filter(({ isUndone }) => !isUndone);
const names = async (one: One) => (await one.events()).map(({ event }) => event);

/** The state of the test, its records and what is in use say the same. `byHand`: what somebody put there since. */
async function agree(one: One, byHand?: string): Promise<void> {
  const [test, stands, inUse] = [await one.row(), await standing(one), await one.inUse()];
  const isIn = test.state === 'watching' || (test.state === 'ended' && test.outcome === 'applied');
  const refOf = (key: string | null) => test.versions.find((v) => v.key === key)?.ref;
  expect(stands.map(({ version }) => version)).toEqual(
    isIn || test.outcomeCode === 'undo_blocked' ? [test.winner] : [],
  );
  expect(inUse).toBe(byHand ?? refOf(isIn ? test.winner : 'a'));
}

// ---- 40

it.each(NAMES)(
  'TAB3 attack 40: a list saved between the verdict and the apply stops the winner, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    kind.facts.set('new', { price: 600 });
    const one = await home.run(kind);
    await one.figures(B_WINS);
    const { watchedUntil } = await one.row();
    home.before('apply', () => saveList(kind.key, { ...FULL_LIST, price_floor: 700 }));
    const told = await home.tick();
    expect(told).not.toEqual([]);
    expect(await one.row()).toMatchObject({ state: 'running', winner: null, watchedUntil });
    await agree(one);
    expect(await one.given()).toBe('a');
    // The next tick checks the list first: the winner is out, and nobody can put it into use.
    await home.tick();
    expect((await one.row()).versions[1]).toMatchObject({ dropCode: 'price_floor' });
    expect(await codeOf(one.apply(STAFF))).toBe('version_dropped');
    await agree(one);
  },
);

it.each(NAMES)(
  'TAB3 attack 40: neither does the mode that staff took back in between, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await home.run(kind);
    await one.figures(B_WINS);
    home.before('apply', () => mode(kind.key, 'staff_first'));
    await home.tick();
    expect(await one.row()).toMatchObject({ state: 'running', winner: null });
    await home.tick();
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    // Giving the mode back does not let anybody but staff decide about a winner that waits.
    await mode(kind.key, 'ai_applies');
    await home.tick();
    for (const by of [AI, WATCH, KIND]) expect(await codeOf(one.apply(by))).toBe('wrong_state');
    expect(await one.row()).toMatchObject({ state: 'waits' });
    await agree(one);
  },
);

// ---- 41

it.each(NAMES)(
  'TAB3 attack 41: a kind that watches itself applies in no mode, with no list and by no figures that forbid it, %s',
  async (name) => {
    const home = await homeOf(name);
    const itself = { watchedBy: 'kind' } as const;
    const kind = await home.kind(itself);
    const own = await home.run(kind, itself);
    await mode(kind.key, 'staff_first');
    expect(await codeOf(own.apply(KIND))).toBe('staff_first');
    await mode(kind.key, 'ai_applies');
    await saveList(kind.key, { price_floor: 500 });
    expect(await codeOf(own.apply(KIND))).toBe('staff_first');
    await saveList(kind.key, { price_floor: 500, discount_most: 50 });

    // `b` is shown worse: the figures name it as one to drop.
    await own.figures([chose('a', 200, 100), chose('b', 200, 20), chose('c', 200, 100)]);
    expect(await codeOf(own.apply(KIND))).toBe('no_winner');

    // An amount it may not decide by itself, and the server holds none.
    const paid = await home.run(kind, {
      ...itself,
      goals: [money('paid_1d', { baseline: 2_600, uncutBaseline: 5_600 })],
    });
    expect(await codeOf(paid.apply(KIND))).toBe('no_winner');

    // A test the engine watches: also a kind needs the engine's winner, and no other version than that.
    const engine = await home.kind();
    const none = await home.run(engine);
    expect(await codeOf(none.apply(KIND))).toBe('no_winner');
    const other = await home.run(engine);
    await other.figures(B_WINS);
    for (const by of [KIND, AI, WATCH])
      expect(await codeOf(other.apply(by, 'c'))).toBe('no_winner');
    for (const one of [own, paid, none, other]) {
      expect((await one.row()).state).toBe('running');
      await agree(one);
    }
  },
);

// ---- 42

it.each(NAMES)(
  'TAB3 attack 42: the undo of the older of two applies about one thing never takes the newer one away, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const first = await won(home, kind);
    await first.stop(STAFF, 'applied');
    const [older] = await first.applies();
    const { versions } = await first.row();
    // The second test starts from what the first one left, and wins with `third`.
    const again = [versions[1], versions[2], versions[0]].map((v, i) => ({
      ...(v as (typeof versions)[number]),
      ...{ key: 'abc'.charAt(i) as 'a' | 'b' | 'c', droppedAt: null, dropCode: null },
    }));
    const second = await home.run(kind, { subject: first.subject, versions: again });
    expect(await codeOf(first.undo(older?.id as string, STAFF))).toBe('in_test');
    await second.figures(B_WINS);
    const newer = await second.apply(AI);
    expect(await second.inUse()).toBe('third');
    for (const by of [STAFF, KIND]) {
      expect(await codeOf(first.undo(older?.id as string, by))).toBe('in_test');
    }
    await second.stop(STAFF, 'applied');
    expect(await first.undo(older?.id as string, STAFF)).toBe('changed_since');
    expect(await second.inUse()).toBe('third');
    // One after the other, the newest first, each gives back what it took.
    expect(await second.undo(newer, STAFF)).toBe('done');
    expect(await second.inUse()).toBe('new');
    expect(await first.undo(older?.id as string, STAFF)).toBe('done');
    expect(await first.inUse()).toBe('old');
  },
);

/** A kind for whose two subjects one and the same thing is in use. */
async function sharedKind(home: Home): Promise<{ kind: Kind; one: One; two: One }> {
  let shared = '';
  const plain = await home.kind();
  const known = testKind(plain.key) as TestKind;
  removeTestKindForTests(plain.key);
  defineTestKind({ ...known, current: (read, subject) => known.current(read, shared || subject) });
  const [one, two] = [await home.run(plain), await home.run(plain)];
  shared = one.subject;
  const { apply, undo } = plain.real;
  plain.over.apply = (tx, input) => apply(tx, { ...input, subject: shared });
  plain.over.undo = (tx, input) => undo(tx, { ...input, subject: shared });
  return { kind: plain, one, two };
}

it.each(NAMES)(
  'TAB3 attack 42: two subjects that are one thing in use: at once only one winner gets there, %s',
  async (name) => {
    const home = await homeOf(name);
    const { kind, one, two } = await sharedKind(home);
    const own = kind.over.apply as NonNullable<Kind['over']['apply']>;
    await one.figures(B_WINS);
    await two.figures(B_WINS);
    // Both compared what is in use with their version `a` before the first of them wrote.
    const both = gate();
    let come = 0;
    kind.over.apply = async (tx, input) => {
      come += 1;
      if (come === 1) await both.pass(tx);
      else both.open();
      return own(tx, input);
    };
    const ends = await Promise.all([codeOf(one.apply(AI)), codeOf(two.apply(AI))]);
    expect(ends.filter((end) => end === 'changed_since')).toHaveLength(1);
    const [lost, has] = ends[0] === 'changed_since' ? [one, two] : [two, one];
    expect(await has.row()).toMatchObject({ state: 'watching' });
    expect(await lost.applies()).toEqual([]);
    // The next tick ends the other test, because its version `a` is not in use any more.
    kind.over.apply = own;
    await home.tick();
    expect(await lost.row()).toMatchObject({ state: 'ended', outcomeCode: 'changed_since' });
    expect(await one.inUse()).toBe('new');
    const [apply] = await has.applies();
    expect(await has.undo(apply?.id as string, STAFF)).toBe('done');
    expect(await one.inUse()).toBe('old');
  },
);

it.each(NAMES)(
  'TAB3 attack 42: an old version that a newer list refuses comes back by an undo, and no act is done with it, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await home.run(kind);
    await one.stop(STAFF);
    const apply = await home.loose(one, 'new', STAFF);
    expect(await one.given()).toBe('a');
    kind.facts.set('old', { price: 600 });
    await saveList(kind.key, { ...FULL_LIST, price_floor: 700 });
    expect(await home.undoLoose(apply, STAFF)).toBe('done');
    expect(await one.inUse()).toBe('old');
    // What is in use is all there is: the act does not happen, and it is counted for the alert of staff.
    expect(await one.given()).toBe('none');
    expect(await touchesOf(kind.key)).toMatchObject([{ version: 'a', code: 'price_floor', n: 1 }]);
  },
);

// ---- 43

it.each(NAMES)(
  'TAB3 attack 43: a tick killed after each single write of an apply, a return and an end; then two at once, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    /** The process dies after each write in turn, and then two ticks run at once; `end`: how the test stands then. */
    const survives = async (one: One, end: Record<string, unknown>) => {
      const before = [await one.row(), await one.applies(), await names(one), await one.inUse()];
      let writes = 0;
      for (; ; writes += 1) {
        const { wrote } = await home.tickThatDies(writes);
        expect([await one.row(), await one.applies(), await names(one), await one.inUse()]).toEqual(
          before,
        );
        if (wrote < writes) break;
      }
      // The row of the test and the event at least.
      expect(writes).toBeGreaterThan(2);
      const told = await Promise.all([home.tick(), home.tick()]);
      expect(told.flat()).toEqual([]);
      expect(await one.row()).toMatchObject(end);
      await agree(one);
    };
    const one = await home.run(kind);
    await one.figures(B_WINS);
    await survives(one, { state: 'watching', winner: 'b' });
    expect(kind.calls.filter(({ what }) => what === 'apply').length).toBeGreaterThan(1);
    expect(await names(one)).toEqual(['applied']);
    await one.wantBack();
    await survives(one, { state: 'ended', outcome: 'returned', outcomeCode: 'price_floor' });
    expect(await names(one)).toEqual(['applied', 'returned']);

    const lasts = await won(home, kind);
    const { watchFrom } = await lasts.row();
    const past = new Date(Date.parse(watchFrom as string) - 15 * DAY).toISOString();
    await setWatchFrom(home, lasts, past);
    await survives(lasts, { state: 'ended', outcome: 'applied', outcomeCode: 'watched' });
    expect(await names(lasts)).toEqual(['applied', 'finished']);
  },
);

/** The winner came into use at `at`, and so did its stage; the one before it began five days earlier. */
async function setWatchFrom(home: Home, one: One, at: string): Promise<void> {
  const { stages } = await one.row();
  const first = new Date(Date.parse(at) - 5 * DAY).toISOString();
  const moved = stages.map((s, i) => ({ ...s, from: i === stages.length - 1 ? at : first }));
  await withConn('migrator', home.target, async (c) => {
    await c.query('begin');
    if ('tenantId' in home)
      await c.query(`select set_config('app.tenant_id', $1, true)`, [home.tenantId]);
    await c.query(
      `update ${home.name}.experiments set watch_from = $2::timestamptz, stages = $3::text::jsonb
        where id = $1::uuid`,
      [one.id, at, JSON.stringify(moved)],
    );
    await c.query('commit');
  });
}

// ---- 44

it.each(NAMES)(
  'TAB3 attack 44: staff change the thing, the mode, the list and decide in the middle of a return, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await won(home, kind);
    const [apply] = await one.applies();
    const middle = gate();
    kind.over.undo = async (tx, input) => {
      const answer = await kind.real.undo(tx, input);
      await middle.pass(tx);
      return answer;
    };
    await one.wantBack();
    const returning = home.tick();
    const pid = await middle.pid;
    kind.over = {};
    const { rev } = await one.row();
    // What needs the test or the thing waits for the return; the mode and the list are saved at once.
    const staff = [
      codeOf(one.stop(STAFF, 'applied')),
      codeOf(one.stop(STAFF)),
      codeOf(one.apply(STAFF, 'c')),
      codeOf(one.shares({ a: 5000, b: 5000, c: 0 }, STAFF)),
      codeOf(one.undo(apply?.id as string, STAFF, 'not wanted', { rev })),
    ];
    const byHand = one.put('by hand');
    await waitsFor(home.target, pid);
    await mode(kind.key, 'staff_first');
    await saveList(kind.key, { ...FULL_LIST, price_floor: 800 });
    middle.open();
    expect(await returning).toEqual([]);
    const [applied, stopped, other, shares, undone] = await Promise.all(staff);
    await byHand;
    expect([applied, stopped, other, shares]).toEqual(
      Array.from({ length: 4 }, () => 'wrong_state'),
    );
    expect(undone).toBe('done');
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned', rev: rev + 1 });
    expect((await names(one)).slice(-2)).toEqual(['applied', 'returned']);
    // The hand came last, and nothing of the test touches it any more.
    await home.tick();
    expect(await one.inUse()).toBe('by hand');
  },
);

it.each(NAMES)(
  'TAB3 attack 44: a change by hand without the lock, before the comparison, before the write and after it, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const three = await Promise.all([1, 2, 3].map(() => home.run(kind)));
    const [before, between, after] = three as [One, One, One];
    for (const one of three) await one.figures(B_WINS);
    const writing = { put: Promise.resolve() };
    kind.over.apply = async (tx, input) => {
      // The engine has compared, the kind has not written yet, and nothing holds the hand up.
      if (input.subject === between.subject) await between.put('by hand');
      const answer = await kind.real.apply(tx, input);
      if (input.subject === after.subject) {
        const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        writing.put = after.put('by hand');
        await waitsFor(home.target, own?.pid as number);
      }
      return answer;
    };
    await before.put('by hand');
    await home.tick();
    await writing.put;
    for (const one of [before, between]) {
      expect(await one.row()).toMatchObject({ state: 'ended', outcomeCode: 'changed_since' });
      expect(await one.applies()).toEqual([]);
    }
    expect(await after.row()).toMatchObject({ state: 'watching' });
    // It has to go back: the hand came after it, so that stays, and staff hear of it.
    await after.wantBack();
    await home.tick();
    expect(await after.row()).toMatchObject({ state: 'ended', outcomeCode: 'undo_blocked' });
    expect(await after.applies()).toMatchObject([{ isUndone: false, isRefused: true }]);
    for (const one of three) expect(await one.inUse()).toBe('by hand');
  },
);

it('TAB3 attack 44: whom staff do not see on the platform they are told of in a tenant: a winner that somebody was quicker than', async () => {
  const home = await homeOf('tenant');
  const kind = await home.kind();
  const [told, away] = [await home.run(kind), await home.run(kind)];
  for (const one of [told, away]) {
    await one.figures(B_WINS);
    await one.put('by hand');
  }
  // The platform takes the count of the first alone; the second is told by a later run, once.
  const real = platformApi().experiment_touch;
  dbFaults.touch = (...given) =>
    given[1] === away.id ? Promise.reject(new Error('the platform is away')) : real(...given);
  await home.tick();
  dbFaults.touch = null;
  for (const one of [told, away]) {
    expect(await one.row()).toMatchObject({ state: 'ended', outcomeCode: 'changed_since' });
  }
  const counted = async () =>
    (await touchesOf(kind.key)).map(({ testId, code, n }) => `${testId} ${code} ${n}`).sort();
  expect(await counted()).toEqual([`${told.id} engine.undo_blocked 1`]);
  const both = [told, away].map(({ id }) => `${id} engine.undo_blocked 1`).sort();
  // The job runs for a tenant that has an open test, or one that moved in the last hours.
  await home.run(kind);
  for (let i = 0; i < 2; i += 1) {
    await home.tick(later(HOUR));
    expect(await counted()).toEqual(both);
  }
});

// ---- 45

it.each(NAMES)(
  'TAB3 attack 45: a return wanted while testing is off, nothing can be read, the kind is unknown and its undo fails, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const back = { state: 'ended', outcome: 'returned', outcomeCode: 'price_floor' };

    // Testing is off, and neither the policy nor the switch can be read.
    const off = await won(home, kind);
    await off.wantBack();
    await turn(kind, true);
    dbFaults.unreadable = 'fails';
    await home.tick();
    dbFaults.unreadable = false;
    expect(await off.row()).toMatchObject(back);
    await agree(off);
    await turn(kind, false);

    // The process does not know the kind any more: it says so, nobody is confirmed, and `a` is given.
    const one = await won(home, kind);
    await one.wantBack();
    const { watchedUntil } = await one.row();
    const known = testKind(kind.key) as TestKind;
    removeTestKindForTests(kind.key);
    await home.tick();
    defineTestKind(known);
    expect(await one.row()).toMatchObject({ state: 'watching', watchedUntil });
    expect(await one.given()).toBe('a');

    // Its undo throws. Whatever it throws is said in every tick, also what reads like a lost race.
    for (const error of [
      new Error('the shop is closed'),
      ...['not_found', 'changed_since', 'wrong_state'].map((code) => new ExperimentError(code)),
    ]) {
      kind.over.undo = () => Promise.reject(error);
      expect(await home.tick(), `${error.message}`).not.toEqual([]);
      expect(await one.row()).toMatchObject({ state: 'watching', watchedUntil });
      expect(await one.inUse()).toBe('new');
      expect(await one.given()).toBe('a');
    }
    kind.over = {};
    await home.tick();
    expect(await one.row()).toMatchObject(back);
    await agree(one);
  },
);

it.each(NAMES)(
  'TAB3 attack 45: a kind whose apply or finish throws what reads like a lost race is heard, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await home.run(kind);
    await one.figures(B_WINS);
    const { watchedUntil } = await one.row();
    for (const code of ['not_found', 'wrong_state', ...ANEW]) {
      kind.over.apply = () => Promise.reject(new ExperimentError(code));
      expect(await home.tick(), code).not.toEqual([]);
      expect(await one.row()).toMatchObject({ state: 'running', watchedUntil });
    }
    kind.over = {};
    await home.tick();
    await setWatchFrom(home, one, later(-15 * DAY).toISOString());
    const watching = await one.row();
    for (const code of ['not_found', 'changed_since', 'wrong_state', ...ANEW]) {
      kind.over.finish = () => Promise.reject(new ExperimentError(code));
      expect(await home.tick(), code).not.toEqual([]);
      expect(await one.row()).toEqual(watching);
    }
    kind.over = {};
    await home.tick();
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'applied' });
  },
);

it.each(NAMES)(
  'TAB3 attack 45: a winner that turned worse and whose undo throws what reads like figures that changed is heard and not confirmed, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await won(home, kind);
    await one.figures([...B_WINS, ...B_WORSE_SINCE]);
    const { watchedUntil } = await one.row();
    for (const code of ANEW) {
      kind.over.undo = () => Promise.reject(new ExperimentError(code));
      expect(await home.tick(), code).not.toEqual([]);
      expect(await one.row(), code).toMatchObject({ state: 'watching', watchedUntil });
    }
    kind.over = {};
    await home.tick();
    expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: 'worse:0' });
    await agree(one);
  },
);

// ---- 46

it.each(NAMES)(
  'TAB3 attack 46: 14 days of which the switch was off for 10, and a clock that jumps back an hour, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const start = new Date();
    const one = await won(home, kind);
    const at = (days: number, ms = 0) => later(days * DAY + ms, start);
    await turn(kind, true);
    await home.tick(at(1));
    await home.tick(at(11));
    await turn(kind, false);
    await home.tick(at(11));
    // The clock of the next process is an hour behind; the notes stay in their order.
    await home.tick(at(11, -HOUR));
    for (const days of [14, 15, 23.9]) {
      await home.tick(at(days));
      expect(await one.row(), `${days} days`).toMatchObject({ state: 'watching', winner: 'b' });
    }
    await home.tick(at(24, HOUR));
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'applied' });
    expect(await names(one)).toEqual(['applied', 'off', 'on', 'finished']);
    await agree(one);
  },
);

it.each(NAMES)(
  'TAB3 attack 46: a stage begun by a clock that ran ahead does not speak for the winner that came after it, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    // The stage in which `b` won began an hour from now, says the process that wrote it.
    const shares = { a: 4000, b: 3000, c: 3000 };
    const one = await won(home, kind, {
      stages: [{ no: 1, from: later(HOUR).toISOString(), shares }],
    });
    await one.figures([...B_WINS, ...B_WORSE_SINCE]);
    await home.tick(later(2 * HOUR));
    expect(await one.row()).toMatchObject({
      state: 'ended',
      outcome: 'returned',
      outcomeCode: 'worse:0',
    });
    await agree(one);
  },
);

it.each(NAMES)(
  'TAB3 attack 46: nor does a drop between that stage and the winner, which begins at the same moment, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const from = later(HOUR).toISOString();
    const one = await won(home, kind, {
      stages: [
        { no: 1, from, shares: { a: 4000, b: 3000, c: 3000 } },
        { no: 2, from, shares: { a: 7000, b: 3000, c: 0 } },
      ],
    });
    // The figures that made `b` win came in the second stage, what it did since it is in use in the third.
    const since = B_WORSE_SINCE.map((row) => ({ ...row, stage: 3 }));
    await one.figures([...B_WINS.map((row) => ({ ...row, stage: 2 })), ...since]);
    await home.tick(later(2 * HOUR));
    expect(await one.row()).toMatchObject({
      state: 'ended',
      outcome: 'returned',
      outcomeCode: 'worse:0',
    });
    await agree(one);
  },
);

it('TAB3 attack 46: an account that is shut while the switch is off, one that cannot be read, and staff who decide meanwhile', async () => {
  const home = await homeOf('tenant');
  const kind = await home.kind();
  const start = new Date();
  const at = (days: number) => later(days * DAY, start);
  const [one, wanted] = [await won(home, kind), await won(home, kind)];
  const unpaid = (days: number | null) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since)
         values ($1::uuid, now() - $2::int * interval '1 day')
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [(home as { tenantId?: string }).tenantId, days],
      ),
    );
  // Nobody hears whether the account is open: nothing is decided or confirmed, and a wanted return goes first.
  await wanted.wantBack();
  const before = await one.row();
  dbFaults.stage = () => new Promise(() => {});
  expect(await home.tick()).not.toEqual([]);
  dbFaults.stage = () => Promise.reject(new Error('the platform is away'));
  expect(await home.tick()).not.toEqual([]);
  dbFaults.stage = null;
  expect(await one.row()).toEqual(before);
  expect(await wanted.row()).toMatchObject({ state: 'ended', outcome: 'returned' });

  // Shut from day 1 to 3, switched off by staff from day 2 to 5: four days in all.
  await unpaid(40);
  await home.tick(at(1));
  await turn(kind, true);
  await home.tick(at(2));
  await unpaid(null);
  await home.tick(at(3));
  await turn(kind, false);
  for (const days of [5, 17.9]) await home.tick(at(days));
  expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
  await home.tick(at(18.1));
  expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'applied' });
  expect(await names(one)).toEqual(['applied', 'off', 'on', 'finished']);

  // What staff put into use while the account is shut is watched by nobody: it holds for 3 hours, as everywhere.
  const theirs = await home.run(await home.kind());
  await unpaid(40);
  await theirs.apply(STAFF, 'b', { now: start });
  await home.tick(later(HOUR, start));
  expect(await theirs.given(later(2 * HOUR, start))).toBe('b');
  expect(await theirs.given(later(3 * HOUR + 1000, start))).toBe('a');
  await unpaid(null);
  await home.tick(later(4 * HOUR, start));
  expect(await theirs.given(later(4 * HOUR, start))).toBe('b');
  await agree(theirs);
});

// ---- 47

it('TAB3 attack 47: the job of a tenant is silent for a day, and comes back to totals of yesterday and a newer list', async () => {
  const home = await homeOf('tenant');
  const kind = await home.kind();
  const [worse, stopped, good] = [
    await won(home, kind),
    await won(home, kind),
    await won(home, kind),
  ];
  await worse.figures([...B_WINS, ...B_WORSE_SINCE]);
  expect(await worse.given()).toBe('b');
  for (const one of [worse, stopped, good])
    expect(await one.given(later(3 * HOUR + 1000))).toBe('a');
  // The list of the kind of all three is newer, and stops none of them.
  await saveList(kind.key, { ...FULL_LIST, price_floor: 600 });
  await stopped.wantBack();
  const back = later(DAY);
  expect(await home.tick(back)).toEqual([]);
  expect(await worse.row()).toMatchObject({
    state: 'ended',
    outcome: 'returned',
    outcomeCode: 'worse:0',
  });
  expect(await stopped.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
  expect(await good.row()).toMatchObject({ state: 'watching', limitsRev: 2 });
  expect(await good.given(back)).toBe('b');
  for (const one of [worse, stopped, good]) await agree(one);
});

it.each(NAMES)(
  'TAB3 attack 47: a winner does not end as `applied` before it was checked against the newest list, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    kind.facts.set('new', { price: 600 });
    const one = await won(home, kind);
    await setWatchFrom(home, one, later(-15 * DAY).toISOString());
    await saveList(kind.key, { ...FULL_LIST, price_floor: 700 });
    // A look that no check of the list came before: a kind asks for it after it handed in totals.
    await home.lookAt(one);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    // Nor in a tick whose check could not be made.
    kind.facts.set('new', 'throws');
    expect(await home.tick()).not.toEqual([]);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect(await one.given()).not.toBe('b');
    kind.facts.set('new', { price: 600 });
    await home.tick();
    expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: 'price_floor' });
    await agree(one);
  },
);

// ---- 48

const CHANGES: readonly [string, readonly Handed[]][] = [
  ['corrected', NOBODY_WINS],
  ['withdrawn', []],
  ['worse', [chose('a', 200, 100), chose('b', 200, 20), chose('c', 200, 100)]],
];
it.each(NAMES)(
  'TAB3 attack 48: totals corrected, withdrawn or made worse between the look and the apply, %s',
  async (name) => {
    for (const [what, rows] of CHANGES) {
      const home = await homeOf(name);
      const one = await home.run(await home.kind());
      await one.figures(B_WINS);
      home.before('apply', () => one.figures(rows));
      expect(await home.tick(), what).toEqual([]);
      expect(await one.row(), what).toMatchObject({ state: 'running', winner: null });
      await agree(one);
      await home.tick();
      const [, b] = (await one.row()).versions;
      expect(b?.dropCode, what).toBe(what === 'worse' ? 'worse:0' : null);
      await agree(one);
    }
  },
);

it.each(NAMES)(
  'TAB3 attack 48: totals handed in between the apply, the return, the end and their commit wait for it, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    /** `figures` come while the function of the kind has done its work and nothing is committed. */
    const meanwhile = async (
      what: 'apply' | 'undo' | 'finish',
      one: One,
      rows: readonly Handed[],
    ) => {
      const middle = gate();
      const real = kind.real[what] as (tx: SqlRunner, input: never) => Promise<never>;
      kind.over = {
        [what]: async (tx: SqlRunner, input: never) => {
          const answer = await real(tx, input);
          await middle.pass(tx);
          return answer;
        },
      };
      const ticking = home.tick();
      const pid = await middle.pid;
      const figures = codeOf(one.figures(rows));
      await waitsFor(home.target, pid);
      middle.open();
      expect(await ticking).toEqual([]);
      kind.over = {};
      return figures;
    };
    const one = await home.run(kind);
    await one.figures(B_WINS);
    await meanwhile('apply', one, NOBODY_WINS);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    // What the stage before says by now, also a unit of it that is measured late, sends nobody back.
    const lateAndBad = [chose('a', 200, 190), chose('b', 200, 1), chose('c', 200, 40)];
    await one.figures(lateAndBad);
    await home.tick();
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });

    await one.figures([...lateAndBad, ...B_WORSE_SINCE]);
    await meanwhile('undo', one, B_WINS);
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
    await agree(one);

    const last = await won(home, kind);
    await setWatchFrom(home, last, later(-15 * DAY).toISOString());
    await meanwhile('finish', last, [...B_WINS, ...B_WORSE_SINCE]);
    expect(await last.row()).toMatchObject({ state: 'ended', outcome: 'applied' });
    await agree(last);
  },
);

it.each(NAMES)(
  'TAB3 attack 48: an apply, a return and an end wait for a slice of results that holds the row, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await home.run(kind);
    await one.figures(B_WINS);
    const during = async () => {
      const slice = await hold(home, lockOf(home, one), 'for share');
      const before = await one.row();
      const ticking = home.tick();
      await waitsFor(home.target, slice.pid);
      expect(await one.row()).toEqual(before);
      await slice.free();
      expect(await ticking).toEqual([]);
    };
    await during();
    expect(await one.row()).toMatchObject({ state: 'watching' });
    await agree(one);
    await one.wantBack();
    await during();
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
    await agree(one);
  },
);

it.each(NAMES)(
  'TAB3 attack 48: figures the rules refuse from the second reading on confirm nobody, and end no watch, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const one = await won(home, kind);
    // A look that found nothing: from now on a verdict is worked out first, and kept when it may move the test.
    await home.tick();
    await one.figures([...B_WINS, ...B_WORSE_SINCE]);
    await setWatchFrom(home, one, later(-15 * DAY).toISOString());
    const before = await one.row();
    // Read first: `b` is worse. Read once more to be kept: more units have chosen than there are squares for.
    const refused = { ...chose('b', 300, 300, 2), squares: 1 };
    home.before('keep', () => one.plantFigures([refused]));
    await home.tick(later(HOUR));
    expect(await one.applies()).toMatchObject([{ isUndone: false }]);
    expect(await one.row()).toEqual(before);
    await agree(one);
  },
);

it.each(NAMES)(
  'TAB3 attack 48: figures that are refused, and others that never answer, stand beside a test that must go back, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const refused = await won(home, kind);
    const back = await won(home, kind);
    const wanted = await won(home, kind);
    await refused.plantFigures([chose('a', 200, 100, 2), IMPOSSIBLE(2)]);
    await back.figures([...B_WINS, ...B_WORSE_SINCE]);
    await wanted.wantBack();
    await wanted.plantFigures([IMPOSSIBLE(2)]);
    const before = await refused.row();
    // A slice that never ends holds the row of a test: its figures do not come.
    const silent = await won(home, await home.kind());
    await silent.figures([...B_WINS, ...B_WORSE_SINCE]);
    const slice = await hold(home, lockOf(home, silent), 'for update');
    const ticking = home.tick();
    await ticking;
    await slice.free();
    expect(await refused.row()).toEqual(before);
    expect(await back.row()).toMatchObject({
      state: 'ended',
      outcome: 'returned',
      outcomeCode: 'worse:0',
    });
    expect(await wanted.row()).toMatchObject({
      state: 'ended',
      outcome: 'returned',
      outcomeCode: 'price_floor',
    });
    expect(await silent.row()).toMatchObject({ state: 'watching' });
    await home.tick();
    expect(await silent.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
    for (const one of [refused, back, wanted, silent]) await agree(one);
  },
);

// ---- 49

it.each(NAMES)(
  'TAB3 attack 49: nobody confirms a test whose watch failed, whose return is open, whose winner is stopped, or whose row is held, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const good = await home.run(kind);
    const failed = await won(home, kind);
    await failed.plantFigures([IMPOSSIBLE(2)]);
    const open = await won(home, kind);
    await open.wantBack();
    kind.over.undo = () => Promise.reject(new Error('the shop is closed'));
    // It lost its facts after the list was checked, so only the apply finds out.
    const dear = await home.kind();
    const stopped = await home.run(dear);
    await stopped.figures(B_WINS);
    dear.facts.set('new', { price: 100 });
    const held = await home.run(kind);
    const bad = [failed, open, stopped, held];
    const before = await Promise.all(bad.map(async (one) => (await one.row()).watchedUntil));
    const slice = await hold(home, lockOf(home, held), 'for update');
    for (let i = 0; i < 2; i += 1) expect(await home.tick()).not.toEqual([]);
    await slice.free();
    expect(await Promise.all(bad.map(async (one) => (await one.row()).watchedUntil))).toEqual(
      before,
    );
    const lasts = { platform: HOUR, tenant: 3 * HOUR }[name];
    const at = later(lasts - 60_000);
    expect(Date.parse((await good.row()).watchedUntil as string)).toBeGreaterThan(at.getTime());
    for (const one of [failed, open]) expect(await one.given(later(lasts))).toBe('a');
    await agree(stopped);
  },
);

// Of the platform alone: a transaction of a tenant ends after 5 seconds, of the job after 30, whoever holds it.
it('TAB3 attack 49: a row that somebody holds for long holds up its own return alone', async () => {
  const home = await homeOf('platform');
  const kind = await home.kind();
  const held = await won(home, kind);
  const other = await won(home, kind);
  const good = await home.run(kind);
  for (const one of [held, other]) await one.wantBack();
  const { watchedUntil } = await good.row();
  const lock = await hold(home, lockOf(home, held), 'for update');
  const ended = await Promise.race([
    home.tick().then(() => 'the tick ended'),
    new Promise((done) => setTimeout(done, 30_000, 'the tick hangs')),
  ]);
  const [isBack, confirmed] = [await other.row(), await good.row()];
  await lock.free();
  expect(ended).toBe('the tick ended');
  expect(isBack).toMatchObject({ state: 'ended', outcome: 'returned' });
  expect(confirmed.watchedUntil).not.toBe(watchedUntil);
  await home.tick();
  expect(await held.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
  await agree(held);
});

// ---- 50

it.each(NAMES)(
  'TAB3 attack 50: whoever stops a test whose return is wanted: the old version is back, or was put there, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const wanted = async (over = {}) => {
      const one = await won(home, kind, over);
      await one.wantBack();
      return one;
    };
    for (const by of [STAFF, KIND, WATCH, AI] as By[]) {
      const one = await wanted();
      // It does not stay in use by an outcome that says so.
      expect(await codeOf(one.stop(by, 'applied'))).toBe('wrong_state');
      expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: 'price_floor' });
      await one.stop(by, by === KIND ? 'returned' : 'stopped');
      expect(await one.row()).toMatchObject({ state: 'ended', outcomeCode: 'by_hand' });
      await agree(one);
    }
    // A kind that put it back itself, and then says so.
    const itself = await wanted();
    await itself.put('old');
    await itself.stop(KIND, 'returned');
    expect(await itself.row()).toMatchObject({ outcome: 'returned', outcomeCode: 'by_hand' });
    await agree(itself);
    // The watch finds something else in use: that stays, and it is no return.
    const changed = await wanted();
    await changed.put('by hand');
    await home.tick();
    expect(await changed.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'undo_blocked' });
    await agree(changed, 'by hand');
    if ('tenantId' in home) {
      const closed = await wanted();
      await closing(home.tenantId as string);
      expect(await closed.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'feature_off' });
      await agree(closed);
      // Something else in use blocks it: the job of the tenant does not run any more, so the closing tells staff.
      const blocked = await wanted();
      await blocked.put('by hand');
      for (let i = 0; i < 2; i += 1) await closing(home.tenantId as string);
      expect(await blocked.row()).toMatchObject({
        outcome: 'stopped',
        outcomeCode: 'undo_blocked',
      });
      await agree(blocked, 'by hand');
      const told = (await touchesOf(kind.key)).filter(({ testId }) => testId === blocked.id);
      expect(told).toMatchObject([{ version: 'b', code: 'engine.undo_blocked', n: 1 }]);
    }
  },
);

it.each(NAMES)(
  'TAB3 attack 50: no outcome without its row: `applied` without an apply, `returned` with one that stands, %s',
  async (name) => {
    const home = await homeOf(name);
    const kind = await home.kind();
    const runs = await home.run(kind);
    for (const by of [STAFF, KIND, WATCH, AI] as By[]) {
      expect(await codeOf(runs.stop(by, 'applied'))).toBe('no_apply');
    }
    // `returned` of a test that put nothing into use takes nothing back.
    await runs.stop(KIND, 'returned');
    expect(kind.calls).toEqual([]);
    await agree(runs);

    const one = await won(home, kind);
    const [apply] = await one.applies();
    const id = apply?.id as string;
    await one.stop(STAFF, 'returned');
    expect(await one.applies()).toMatchObject([{ isUndone: true }]);
    await agree(one);
    // Everything asked for afterwards changes nothing: the apply is neither made nor undone twice.
    const after = [await one.row(), await one.applies(), await names(one)];
    expect(await one.undo(id, STAFF)).toBe('done');
    for (const outcome of ['applied', 'stopped', 'returned'] as const) {
      expect(await codeOf(one.stop(STAFF, outcome))).not.toBe('done');
    }
    for (const by of [STAFF, AI]) expect(await codeOf(one.apply(by))).not.toBe('done');
    await home.tick();
    expect([await one.row(), await one.applies(), await names(one)]).toEqual(after);
  },
);
