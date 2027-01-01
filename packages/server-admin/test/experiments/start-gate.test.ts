// The two gates in the transaction of a start and of a stage, in both homes (TAB3S04), where no story
// tells it: each thing a start is refused for, on its own; a start at the same moment as a save of the
// list, a stop, a replace, another start and a switch; and the confirmation of amounts.
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import type { TestInput } from '@erp/experiments';
import { type By, type Confirm, ExperimentError, lockSubject } from '@erp/server/experiments';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { policySeamForTests } from '../../../server/src/experiments/policy.ts';
import { startPlatformTest } from '../../src/experiments/index.ts';
import { forgetThings, putThing, thingsOf } from './apply-kinds.ts';
import {
  AI,
  EACH,
  FLOOR,
  type GateKind,
  gateKind,
  platformSide,
  REVIEWED,
  removeKinds,
  type Side,
  STAFF,
  STAFF_ID,
  saveList,
  tenantSide,
  thing,
  waitsFor,
} from './gate-sides.ts';
import { testInput } from './stories/input.ts';

const db = authDb('admin');
const MINUTE = 60_000;
const KIND_ITSELF: By = { origin: 'kind' };
const NAMES = ['platform', 'tenant'] as const;

const sides = {} as Record<Side['name'], Side>;
let tenantId: string;
let other: Side;
beforeAll(async () => {
  const [mine, second] = await Promise.all([createTestTenant(), createTestTenant()]);
  tenantId = mine.tenantId;
  sides.platform = platformSide();
  sides.tenant = tenantSide(mine);
  other = tenantSide(second);
});
afterAll(async () => {
  await switchOff(`tenant:${tenantId}`, null);
  await removeKinds();
  for (const side of [sides.platform, sides.tenant, other]) await side?.close();
});

/** A test of `old`, which is in use, against `new`; `b` of 10,000 for the challenger. */
const input = ({ key }: GateKind, b = 2_000, over: Partial<TestInput> = {}): TestInput =>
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
/** The refusal, once it is seen that it wrote nothing. */
async function changesNothing(side: Side, id: string, call: () => Promise<unknown>) {
  const before = await side.written(id);
  const error = await refusal(call());
  expect(await side.written(id)).toEqual(before);
  return error;
}
const codeOf = (ended: PromiseSettledResult<unknown>): string =>
  ended.status === 'fulfilled' ? 'ok' : (ended.reason as { code: string }).code;

/** Sets a switch as staff do; `off` null takes its row away. */
const switchOff = (scope: string, off: boolean | null) =>
  withConn('migrator', 'platform', (c) =>
    off === null
      ? c.query('delete from platform.experiment_switches where scope = $1', [scope])
      : c.query(SET_SWITCH, [scope, scope.startsWith('tenant:') ? scope.slice(7) : null, off]),
  );
const SET_SWITCH = `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
  values ($1, $2::uuid, $3, 'a case of a test', gen_random_uuid())
  on conflict (scope) do update set off = excluded.off`;

describe.each(NAMES)('a start in the home %s', (name) => {
  let side: Side;
  beforeAll(() => {
    side = sides[name];
  });

  it('stores what it was checked against, and holds for the time of one tick', async () => {
    const kind = gateKind(name);
    const now = new Date(Date.now() - 5 * MINUTE);
    const first = await side.create(input(kind));
    await side.start(first, STAFF, { now });
    expect(await side.read(first)).toMatchObject({
      state: 'running',
      limitsRev: 0,
      waived: ['price_floor'],
      waivedBy: null,
      waivedRev: null,
      watchedUntil: new Date(
        now.getTime() + (name === 'platform' ? 60 : 180) * MINUTE,
      ).toISOString(),
    });
    await saveList(kind.key, { price_floor: 900 });
    const second = await side.create(input(kind));
    await side.start(second);
    expect(await side.read(second)).toMatchObject({ limitsRev: 1, waived: [] });
  });

  it('is refused for a kind that is gone, or has an act without a limit', async () => {
    const gone = gateKind(name);
    const id = await side.create(input(gone));
    removeTestKindForTests(gone.key);
    expect((await changesNothing(side, id, () => side.start(id))).code).toBe('unknown_kind');
    const open = gateKind(name, { acts: ['use', 'charge'] });
    const draft = await side.create(input(open));
    // Also while it is switched off: such a kind is refused first.
    await switchOff(`kind:${open.key}`, true);
    expect((await changesNothing(side, draft, () => side.start(draft))).code).toBe('no_guard');
  });

  it('is refused unless version a is what is in use, by its ref and its content', async () => {
    const kind = gateKind(name);
    const draft = (subject: string, content = { one: 1, two: [{ x: 1, y: 2 }] }) =>
      side.create(input(kind, 2_000, { subject, versions: [thing('old', content), thing('new')] }));
    const cases: [string, ReturnType<typeof thing> | null][] = [
      ['another ref', thing('older', { one: 1, two: [{ x: 1, y: 2 }] })],
      ['other content', thing('old', { one: 1, two: [{ x: 1, y: 3 }] })],
      ['another order in a list', thing('old', { one: 1, two: [{ x: 1 }, { y: 2 }] })],
      ['nothing in use', null],
    ];
    for (const [what, now] of cases) {
      const subject = newId();
      kind.inUse.set(subject, now);
      const id = await draft(subject);
      const { code, detail } = await changesNothing(side, id, () => side.start(id));
      expect([code, detail], what).toEqual(['changed_since', undefined]);
    }
    const subject = newId();
    kind.inUse.set(subject, thing('old', { two: [{ y: 2, x: 1 }], one: 1 }));
    await side.start(await draft(subject));
  });

  it('is refused for each version that a limit stops, by its code and the version', async () => {
    const kind = gateKind(name);
    await saveList(kind.key, { price_floor: 500 });
    kind.facts.set('cheap', { price: 499 });
    kind.facts.set('unseen', { reviewed: false });
    kind.facts.set('riddle', 'throws');
    kind.facts.set('half', { reviewed: undefined as never });
    const stopped: [string, string][] = [
      ['cheap', 'price_floor'],
      ['unseen', 'reviewed'],
      ['half', 'reviewed'],
      ['riddle', 'fact_missing'],
    ];
    for (const [ref, why] of stopped) {
      for (const key of ['a', 'b', 'c'] as const) {
        const subject = newId();
        const versions = [thing('old'), thing('new'), thing('newer')];
        versions['abc'.indexOf(key)] = thing(ref);
        if (key === 'a') kind.inUse.set(subject, thing(ref));
        const shares = { a: 5_000, b: 2_500, c: 2_500 };
        const id = await side.create(input(kind, 0, { subject, versions, shares }));
        const { code, detail } = await changesNothing(side, id, () => side.start(id));
        expect([code, detail], `${ref} as ${key}`).toEqual([why, { version: key }]);
      }
    }
  });

  it('of the AI keeps to the values of staff, also above the usual ones', async () => {
    const kind = gateKind(name);
    const start = async (b: number, by: By = AI) =>
      side.start(await side.create(input(kind, b), by), by);
    expect(await code(start(2_001))).toBe('test_share_most');
    await start(2_000);
    await saveList(kind.key, { test_share_most: 4_500, tests_at_once_most: 4 });
    expect(await code(start(4_501))).toBe('test_share_most');
    for (let open = 2; open <= 4; open += 1) await start(4_500);
    expect(await code(start(100))).toBe('tests_at_once_most');
    // Neither for staff, nor for a kind, nor for a kind that watches itself.
    await start(5_000, STAFF);
    await start(5_000, KIND_ITSELF);
    const own = gateKind(name, { watchedBy: 'kind' });
    for (let i = 0; i < 5; i += 1) await side.start(await side.create(input(own, 5_000), AI), AI);
  });

  it('a draft of staff that the AI writes anew or starts is a test of the AI from then on', async () => {
    const kind = gateKind(name);
    const rewritten = await side.create(input(kind, 5_000));
    await side.replace(rewritten, 1, input(kind, 2_001), AI);
    expect(await side.read(rewritten)).toMatchObject({ origin: 'ai', rev: 2 });
    // Whoever starts it, and also after staff wrote it once more.
    expect(await code(side.start(rewritten, STAFF, { rev: 2 }))).toBe('test_share_most');
    await side.replace(rewritten, 2, input(kind, 2_001), STAFF);
    expect(await side.read(rewritten)).toMatchObject({ origin: 'ai', rev: 3 });
    expect(await code(side.start(rewritten, STAFF, { rev: 3 }))).toBe('test_share_most');

    const large = await side.create(input(kind, 2_001));
    expect((await changesNothing(side, large, () => side.start(large, AI))).code).toBe(
      'test_share_most',
    );
    expect((await side.read(large)).origin).toBe('staff');
    // Started by the AI alone, three of them are counted.
    for (let i = 0; i < 3; i += 1) {
      const id = await side.create(input(kind, 2_000));
      await side.start(id, AI);
      expect((await side.read(id)).origin).toBe('ai');
      expect(await code(side.shares(id, { a: 7_999, b: 2_001 }, STAFF))).toBe('test_share_most');
    }
    const fourth = await side.create(input(kind, 2_000));
    expect(await code(side.start(fourth, AI))).toBe('tests_at_once_most');
    await side.start(fourth, STAFF);
  });

  it('two starts of the AI at once for the third place: one is refused', async () => {
    for (let round = 0; round < 6; round += 1) {
      const kind = gateKind(name);
      const draft = () => side.create(input(kind), AI);
      for (let open = 0; open < 2; open += 1) await side.start(await draft(), AI);
      const last = [await draft(), await draft()];
      if (round % 2) last.reverse();
      const ended = await Promise.allSettled(last.map((id) => side.start(id, AI)));
      expect(ended.map(codeOf).sort()).toEqual(['ok', 'tests_at_once_most']);
      const lost = last[ended.findIndex(({ status }) => status === 'rejected')] as string;
      expect(await side.read(lost)).toMatchObject({ state: 'draft', rev: 1 });
    }
  });

  it('a repeated start is refused and changes nothing', async () => {
    const kind = gateKind(name);
    const id = await side.create(input(kind));
    await side.start(id);
    for (const rev of [1, 2]) {
      const again = () => side.start(id, STAFF, { rev });
      expect((await changesNothing(side, id, again)).code).toBe('wrong_state');
    }
  });

  it('eight at once, each of whose kinds reads the database, all end', async () => {
    const kind = gateKind(name);
    const ids = await Promise.all(Array.from({ length: 8 }, () => side.create(input(kind))));
    await Promise.all(ids.map((id) => side.start(id)));
    for (const id of ids) expect((await side.read(id)).state).toBe('running');
  });
});

describe.each(NAMES)('the locks of a start in the home %s', (name) => {
  let side: Side;
  beforeAll(() => {
    side = sides[name];
  });
  const lock = (tx: SqlRunner, about: { kind: string; subject: string }) =>
    lockSubject(tx, about, name === 'tenant' ? tenantId : undefined);

  it('wait for the subject before they take the row', async () => {
    const id = await side.create(input(gateKind(name)));
    const ended = await side.whileHeld(
      async (tx) => lock(tx, await side.read(id)),
      () => side.start(id),
      // Nobody holds the row yet: this statement would fail.
      () =>
        side.sql(
          `select 1 from ${name}.experiments
            where id = $2::uuid and ($1::uuid is null or true) for update nowait`,
          [id],
        ),
    );
    expect(codeOf(ended)).toBe('ok');
  });

  it('a draft that was replaced by one about something else meanwhile is refused', async () => {
    const kind = gateKind(name);
    for (const column of ['subject', 'kind'] as const) {
      const id = await side.create(input(kind));
      const next = gateKind(name).key;
      const ended = await side.whileHeld(
        (tx) =>
          tx.query(
            `update ${name}.experiments set ${column} = $2, rev = rev + 1 where id = $1::uuid`,
            [id, next],
          ),
        // Also for a caller who knows the new rev already: the lock is that of the old subject.
        () => side.start(id, STAFF, { rev: 2 }),
      );
      expect(codeOf(ended)).toBe('changed_since');
      expect(await side.read(id)).toMatchObject({ state: 'draft', rev: 2, [column]: next });
    }
  });

  it('200 rounds of two starts, two replaces, a stop and a save at once: no deadlock, no hang', {
    timeout: 180_000,
  }, async () => {
    const kind = gateKind(name);
    const subjects = [newId(), newId()] as const;
    const allowed = ['ok', 'changed_since', 'wrong_state', 'subject_busy'];
    const seen = new Map<string, number>();
    // Not all of one sort, else the calls did not meet. Who comes first is chance, so it goes on after
    // the 200 rounds until each answer has come, 2,000 at most.
    const missing = () => ['ok', 'changed_since', 'wrong_state'].filter((why) => !seen.has(why));
    let open: string[] = [];
    for (let round = 0; round < 200 || (missing().length > 0 && round < 2_000); round += 1) {
      const [s, t] = round % 2 ? subjects : [subjects[1], subjects[0]];
      const [one, two] = await Promise.all([
        side.create(input(kind, 2_000, { subject: s })),
        side.create(input(kind, 2_000, { subject: t })),
      ]);
      const work: (() => Promise<unknown>)[] = [
        () => side.start(one),
        () => side.replace(one, 1, input(kind, 1_000, { subject: t })),
        () => side.stop(open[0] ?? one),
        () => side.start(two, AI),
        () => side.replace(two, 1, input(kind, 1_000, { subject: s })),
        () => saveList(kind.key, { price_floor: round % 900 }),
      ];
      const turned = [...work.slice(round % 6), ...work.slice(0, round % 6)];
      const ended = await Promise.allSettled(turned.map((fn) => fn()));
      for (const result of ended) {
        const why = codeOf(result);
        if (!allowed.includes(why)) throw (result as PromiseRejectedResult).reason;
        seen.set(why, (seen.get(why) ?? 0) + 1);
      }
      open = [];
      for (const id of [one, two]) if ((await side.read(id)).state === 'running') open.push(id);
      // The next round stops one of them at the same moment as its starts; the rest ends here. A round
      // after the 200 stops its own draft instead: too early is `wrong_state`, the rarest answer.
      for (const id of open.splice(round < 199 ? 1 : 0)) await side.stop(id);
    }
    expect(missing(), JSON.stringify([...seen])).toEqual([]);
  });
});

describe('a list saved at the same moment as a start', () => {
  it('before it: the start waits and is held to the new list', async () => {
    const side = sides.platform;
    const kind = gateKind('platform');
    await saveList(kind.key, { price_floor: 100 });
    kind.facts.set('new', { price: 700 });
    const id = await side.create(input(kind));
    const ended = await side.whileHeld(
      (tx) =>
        tx.query(
          `update platform.experiment_kinds
              set limits = '{"price_floor": 800}', limits_rev = limits_rev + 1, rev = rev + 1
            where kind = $1`,
          [kind.key],
        ),
      () => side.start(id),
    );
    expect(codeOf(ended)).toBe('price_floor');
  });

  it.each([
    ['with', true],
    ['without', false],
  ])('after it, %s a row of the kind: the save waits and sees the open test', async (_, hasRow) => {
    const side = sides.platform;
    const kind = gateKind('platform');
    if (hasRow) await saveList(kind.key, { price_floor: 100 });
    const id = await side.create(input(kind));
    let save: Promise<unknown> | undefined;
    await db.transaction(async (tx) => {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      await startPlatformTest(tx, id, STAFF, { codes: [], rev: 1 });
      // In use alone nothing breaks this floor; version a of the open test does.
      kind.inUse.set((await side.read(id)).subject, thing('dear'));
      kind.facts.set('old', { price: 700 });
      save = saveList(kind.key, hasRow ? { price_floor: null } : { price_floor: 800 });
      save.catch(() => {});
      await waitsFor('platform', own?.pid as number);
    });
    expect(await code(save as Promise<unknown>)).toBe(hasRow ? 'in_test' : 'in_use_breaks');
    expect(await side.read(id)).toMatchObject({ state: 'running', limitsRev: hasRow ? 1 : 0 });
  });

  it('in a tenant: the test keeps the revision it was checked against', async () => {
    const side = sides.tenant;
    const kind = gateKind('tenant');
    await saveList(kind.key, { price_floor: 100 });
    const id = await side.create(input(kind));
    await Promise.all([side.start(id), saveList(kind.key, { price_floor: 800 })]);
    const { limitsRev } = await side.read(id);
    expect([1, 2]).toContain(limitsRev);
    // The next start reads the list now, not what this process read a moment ago.
    kind.facts.set('new', { price: 700 });
    expect(await code(side.start(await side.create(input(kind))))).toBe('price_floor');
  });
});

describe('a kind that confirms amounts', () => {
  const confirms = (over: Parameters<typeof gateKind>[1] = {}) =>
    gateKind('platform', { limits: [FLOOR, EACH, REVIEWED], confirmsMissing: true, ...over });
  const CODES = ['price_floor', 'each_floor:EUR'];
  let side: Side;
  beforeAll(() => {
    side = sides.platform;
  });
  const start = (id: string, codes: readonly string[], by: By = STAFF, rev = 1) =>
    side.start(id, by, { codes, rev });

  it('shows the codes, the rev, and the lowest and the highest amount of each version', async () => {
    const kind = confirms();
    kind.facts.set('new', { price: 700, high: 1_250 });
    kind.facts.set('newer', { price: 0, currency: 'EUR' });
    const id = await side.create(
      input(kind, 0, {
        versions: [thing('old'), thing('new'), thing('newer')],
        shares: { a: 6_000, b: 2_000, c: 2_000 },
      }),
    );
    const { code, detail } = await changesNothing(side, id, () => side.start(id));
    expect(code).toBe('limits_missing');
    expect(detail).toEqual({
      codes: CODES,
      rev: 1,
      amounts: {
        a: { lowMinor: 900, highMinor: 900, currency: 'EUR' },
        b: { lowMinor: 700, highMinor: 1_250, currency: 'EUR' },
        c: { lowMinor: 0, highMinor: 0, currency: 'EUR' },
      },
    });
  });

  it('starts only when staff send exactly these codes, in any order, and keeps who did', async () => {
    const kind = confirms();
    const id = await side.create(input(kind));
    await side.replace(id, 1, input(kind));
    for (const codes of [
      [],
      CODES.slice(1),
      [...CODES, 'reviewed'],
      ['price_floor', 'each_floor'],
    ]) {
      const refused = await changesNothing(side, id, () => start(id, codes, STAFF, 2));
      expect([refused.code, refused.detail], codes.join()).toMatchObject([
        'limits_missing',
        { codes: CODES, rev: 2 },
      ]);
    }
    for (const by of [AI, KIND_ITSELF, { origin: 'watch' } as const]) {
      const refused = await changesNothing(side, id, () => start(id, CODES, by, 2));
      expect(refused.code, by.origin).toBe('limits_missing');
    }
    await start(id, [...CODES].reverse(), STAFF, 2);
    expect(await side.read(id)).toMatchObject({
      state: 'running',
      waived: CODES,
      waivedBy: STAFF_ID,
      waivedRev: 2,
      rev: 3,
    });
    expect(await code(start(id, CODES, STAFF, 2))).toBe('wrong_state');
  });

  it('waives no value of a currency that nobody was shown', async () => {
    // The kind says that EUR alone is in use, and one version costs crowns.
    const kind = gateKind('platform', { limits: [EACH] });
    kind.facts.set('new', { currency: 'SEK' });
    const id = await side.create(input(kind));
    const { code, detail } = await changesNothing(side, id, () => side.start(id));
    expect([code, detail]).toEqual(['each_floor:SEK', { version: 'b' }]);
    // The version in use is not held to it.
    const subject = newId();
    kind.inUse.set(subject, thing('new'));
    const versions = [thing('new'), thing('old')];
    await side.start(await side.create(input(kind, 2_000, { subject, versions })));
  });

  it('starts without a confirmation as soon as no value is missing', async () => {
    const kind = confirms();
    await saveList(kind.key, { price_floor: 100, 'each_floor:EUR': 100 });
    const id = await side.create(input(kind), AI);
    await side.start(id, AI);
    expect(await side.read(id)).toMatchObject({ waived: [], waivedBy: null, waivedRev: null });
  });

  it('says of a draft that was replaced what there is to confirm now', async () => {
    const kind = confirms();
    const id = await side.create(input(kind));
    kind.facts.set('newer', { price: 650 });
    await side.replace(id, 1, input(kind, 2_000, { versions: [thing('old'), thing('newer')] }));
    const refused = await changesNothing(side, id, () => start(id, CODES));
    expect(refused).toMatchObject({
      code: 'changed_since',
      detail: { codes: CODES, rev: 2, amounts: { b: { lowMinor: 650 } } },
    });
    // A draft about another subject, replaced while the start waited, says it too.
    const ended = await side.whileHeld(
      (tx) =>
        tx.query(
          'update platform.experiments set subject = $2, rev = rev + 1 where id = $1::uuid',
          [id, newId()],
        ),
      () => start(id, CODES, STAFF, 2),
    );
    expect((ended as PromiseRejectedResult).reason).toMatchObject({
      code: 'changed_since',
      detail: { codes: CODES, rev: 3 },
    });
    // A kind that confirms nothing has no more to say.
    const plain = gateKind('platform');
    const draft = await side.create(input(plain));
    expect((await refusal(side.start(draft, STAFF, { rev: 7 }))).detail).toBeUndefined();
  });

  describe('a list saved between the amounts and the confirmation', () => {
    /** A draft whose amounts staff have seen; `b` costs 700. */
    async function shown() {
      const kind = confirms();
      kind.facts.set('new', { price: 700 });
      const id = await side.create(input(kind));
      expect((await refusal(side.start(id))).detail).toMatchObject({ codes: CODES });
      return { kind, id };
    }

    it('a floor that a version breaks stops it', async () => {
      const { kind, id } = await shown();
      await saveList(kind.key, { price_floor: 701 });
      const { code, detail } = await refusal(start(id, CODES));
      expect([code, detail]).toEqual(['price_floor', { version: 'b' }]);
    });

    it.each([
      ['a floor that all keep', { price_floor: 700 }, ['each_floor:EUR']],
      ['a value for the other code', { 'each_floor:EUR': 700 }, ['price_floor']],
    ])('%s: the codes that are left are confirmed anew', async (_, values, left) => {
      const { kind, id } = await shown();
      await saveList(kind.key, values);
      const refused = await refusal(start(id, CODES));
      expect(refused).toMatchObject({ code: 'limits_missing', detail: { codes: left, rev: 1 } });
      await start(id, left);
      expect(await side.read(id)).toMatchObject({ limitsRev: 1, waived: left, waivedRev: 1 });
    });

    it('a new currency without a value is one code more', async () => {
      const { kind, id } = await shown();
      kind.currencies.push('SEK');
      const codes = [...CODES, 'each_floor:SEK'];
      const refused = await refusal(start(id, CODES));
      expect(refused).toMatchObject({ code: 'limits_missing', detail: { codes, rev: 1 } });
      await start(id, codes);
      expect((await side.read(id)).waived).toEqual(codes);
    });

    it('all values, which every version keeps: nothing is left to confirm', async () => {
      const { kind, id } = await shown();
      await saveList(kind.key, { price_floor: 700, 'each_floor:EUR': 700 });
      await start(id, CODES);
      expect(await side.read(id)).toMatchObject({ waived: [], waivedBy: null });
    });
  });
});

describe('the amounts that staff sent as confirmed', () => {
  type Sent = Required<Confirm>;
  const ALL = { price_floor: 500, 'each_floor:EUR': 500 };
  const amount = (minor: number) => ({ lowMinor: minor, highMinor: minor, currency: 'EUR' });
  const amounts = (b: number) => ({ a: amount(900), b: amount(b) });
  let side: Side;
  beforeAll(() => {
    side = sides.platform;
  });
  const confirms = (over: Parameters<typeof gateKind>[1] = {}) =>
    gateKind('platform', { limits: [FLOOR, EACH, REVIEWED], confirmsMissing: true, ...over });
  const start = (id: string, sent?: Confirm, by: By = STAFF) =>
    db.transaction((tx) => startPlatformTest(tx, id, by, sent ?? { codes: [], rev: 1 }));
  const refusedWith = async (id: string, sent?: Confirm, by?: By) => {
    const { code, detail } = await changesNothing(side, id, () => start(id, sent, by));
    return { code, detail };
  };

  /** A draft of `kind` whose `b` is `ref` and costs `price`, and what staff were shown of it. */
  async function shown(kind: GateKind, ref = 'new', price = 700) {
    kind.facts.set(ref, { price });
    const id = await side.create(input(kind, 2_000, { versions: [thing('old'), thing(ref)] }));
    const { code, detail } = await refusedWith(id);
    expect(code).toBe('limits_missing');
    return { id, sent: detail as unknown as Sent };
  }
  /** The same once the list is complete. */
  async function completed(kind = confirms()) {
    const draft = await shown(kind);
    expect(draft.sent).toEqual({
      codes: ['price_floor', 'each_floor:EUR'],
      rev: 1,
      amounts: amounts(700),
    });
    await saveList(kind.key, ALL);
    return { kind, ...draft };
  }

  it('changed by themselves, with a list that is complete by now: they are shown again', async () => {
    const { kind, id, sent } = await completed();
    kind.facts.set('new', { price: 650 });
    const now = { codes: [], rev: 1, amounts: amounts(650) };
    expect(await refusedWith(id, sent)).toEqual({ code: 'changed_since', detail: now });
    await start(id, now);
    expect(await side.read(id)).toMatchObject({ state: 'running', waived: [] });
  });

  it('of another draft with the same rev, with a list that is complete by now', async () => {
    const kind = confirms();
    const { sent } = await shown(kind);
    const cheap = await shown(kind, 'cheap', 501);
    expect(cheap.sent.rev).toBe(sent.rev);
    await saveList(kind.key, ALL);
    const now = { codes: [], rev: 1, amounts: amounts(501) };
    expect(await refusedWith(cheap.id, sent)).toEqual({ code: 'changed_since', detail: now });
  });

  it.each<[string, Confirm['amounts']]>([
    ['another currency', { a: amount(900), b: { ...amount(700), currency: 'SEK' } }],
    ['another highest amount', { a: amount(900), b: { ...amount(700), highMinor: 701 } }],
    ['the two the other way round', { a: amount(700), b: amount(900) }],
    ['a version less', { a: amount(900) }],
    ['a version more', { ...amounts(700), c: amount(700) }],
    ['texts for numbers', { a: amount(900), b: { ...amount(700), lowMinor: '700' } }],
    ['none', {}],
    ['null', null],
  ])('are not those of the draft: %s', async (_, other) => {
    const { id, sent } = await completed();
    expect(await refusedWith(id, { ...sent, amounts: other as never })).toEqual({
      code: 'changed_since',
      detail: { codes: [], rev: 1, amounts: amounts(700) },
    });
  });

  it('are those of now: codes that have a value by now stop nothing and are not waived', async () => {
    const { id, sent } = await completed();
    const turned = {
      b: { currency: 'EUR', highMinor: 700, lowMinor: 700 },
      a: { highMinor: 900, currency: 'EUR', lowMinor: 900 },
    };
    await start(id, { ...sent, amounts: turned });
    expect(await side.read(id)).toMatchObject({
      state: 'running',
      limitsRev: 1,
      waived: [],
      waivedBy: null,
      waivedRev: null,
    });
  });

  it('are those of now, and a code is missing that nobody confirmed', async () => {
    const { kind, id, sent } = await completed();
    kind.currencies.push('SEK');
    const more = { codes: ['each_floor:SEK'], rev: 1, amounts: amounts(700) };
    for (const codes of [sent.codes, []]) {
      const refused = await refusedWith(id, { ...sent, codes });
      expect(refused).toEqual({ code: 'limits_missing', detail: more });
    }
    // A list that lost its values between the second look and the confirmation asks for all again.
    await saveList(kind.key, { price_floor: null, 'each_floor:EUR': null });
    const all = { ...more, codes: [...sent.codes, 'each_floor:SEK'] };
    expect(await refusedWith(id, more)).toEqual({ code: 'limits_missing', detail: all });
    await start(id, all);
    expect(await side.read(id)).toMatchObject({ waived: all.codes, waivedBy: STAFF_ID });
  });

  it('were not sent, and no value is missing: it starts', async () => {
    const { kind, id } = await completed();
    kind.facts.set('new', { price: 650 });
    await start(id);
    expect(await side.read(id)).toMatchObject({ state: 'running', waived: [], waivedBy: null });
  });

  it('are no word of anybody but staff', async () => {
    for (const by of [AI, KIND_ITSELF, { origin: 'watch' } as const]) {
      const kind = confirms();
      const { id, sent } = await shown(kind);
      const refused = await refusedWith(id, sent, by);
      expect(refused, by.origin).toEqual({ code: 'limits_missing', detail: sent });
      // With every value there nobody has to confirm, so what it sent is not looked at.
      await saveList(kind.key, ALL);
      await start(id, { ...sent, amounts: amounts(1) }, by);
      expect(await side.read(id), by.origin).toMatchObject({ state: 'running', waivedBy: null });
    }
  });

  it('that break a value saved since are refused by that limit', async () => {
    const { kind, id, sent } = await completed();
    kind.facts.set('new', { price: 499 });
    expect(await refusedWith(id, sent)).toEqual({ code: 'price_floor', detail: { version: 'b' } });
  });

  it.each<[string, () => unknown]>([
    [
      'it throws',
      () => {
        throw new Error('the prices are away');
      },
    ],
    ['nothing', () => null],
    ['no number', () => ({ ...amount(700), lowMinor: Number.NaN })],
    ['an amount left out', () => ({ lowMinor: 700, currency: 'EUR' })],
    ['no currency', () => ({ ...amount(700), currency: undefined })],
  ])('cannot be read, %s: nothing starts, whatever is missing', async (_, answer) => {
    let isAway = false;
    const kind = confirms({
      amounts: async (_read, { ref }) =>
        (isAway && ref === 'new' ? answer() : amount(ref === 'new' ? 700 : 900)) as never,
    });
    const { id, sent } = await shown(kind);
    for (const values of [null, ALL]) {
      if (values) await saveList(kind.key, values);
      isAway = true;
      const before = await side.written(id);
      await expect(start(id, sent)).rejects.toThrow(/prices are away|amounts of version b/);
      expect(await side.written(id)).toEqual(before);
      isAway = false;
    }
    await start(id, sent);
  });

  // The next five are the review's (TAB3S09d): ways to an amount nobody saw that no case held.
  it('shown again with no code missing, and changed once more: the second look is compared too', async () => {
    const { kind, id, sent } = await completed();
    kind.facts.set('new', { price: 650 });
    const second = (await refusedWith(id, sent)).detail as unknown as Sent;
    expect(second).toEqual({ codes: [], rev: 1, amounts: amounts(650) });
    kind.facts.set('new', { price: 600 });
    const third = { codes: [], rev: 1, amounts: amounts(600) };
    expect(await refusedWith(id, second)).toEqual({ code: 'changed_since', detail: third });
    // A value taken away after that look: no codes were confirmed, so the missing one is asked for.
    await saveList(kind.key, { 'each_floor:EUR': null });
    const left = { ...third, codes: ['each_floor:EUR'] };
    expect(await refusedWith(id, third)).toEqual({ code: 'limits_missing', detail: left });
    expect((await side.read(id)).state).toBe('draft');
  });

  it('of a draft that was replaced, with a list that is complete: they do not start its new rev', async () => {
    const { kind, id, sent } = await completed();
    kind.facts.set('newer', { price: 650 });
    await side.replace(id, 1, input(kind, 2_000, { versions: [thing('old'), thing('newer')] }));
    const now = { codes: [], rev: 2, amounts: amounts(650) };
    // With the rev that was shown it is refused before the gate, and told what there is now.
    expect(await refusedWith(id, sent)).toEqual({ code: 'changed_since', detail: now });
    // With the new rev, which nobody was shown, and the amounts of the old draft.
    expect(await refusedWith(id, { ...sent, rev: 2 })).toEqual({
      code: 'changed_since',
      detail: now,
    });
    await start(id, now);
    expect(await side.read(id)).toMatchObject({ state: 'running', waived: [], waivedBy: null });
  });

  it('of a third version alone are other ones', async () => {
    const kind = confirms();
    kind.facts.set('new', { price: 700 });
    kind.facts.set('third', { price: 800 });
    const three = {
      versions: [thing('old'), thing('new'), thing('third')],
      shares: { a: 8_000, b: 1_000, c: 1_000 },
    };
    const id = await side.create(input(kind, 0, three));
    const sent = (await refusedWith(id)).detail as unknown as Sent;
    expect(sent.amounts).toEqual({ ...amounts(700), c: amount(800) });
    await saveList(kind.key, ALL);
    kind.facts.set('third', { price: 750 });
    const now = { codes: [], rev: 1, amounts: { ...amounts(700), c: amount(750) } };
    expect(await refusedWith(id, sent)).toEqual({ code: 'changed_since', detail: now });
    await start(id, now);
  });

  it('two confirmations at once, one of amounts that are no more: that one never starts', async () => {
    for (let round = 0; round < 10; round += 1) {
      const { kind, id, sent } = await completed();
      kind.facts.set('new', { price: 650 });
      const now = { ...sent, amounts: amounts(650) };
      const order = round % 2 ? [now, sent] : [sent, now];
      const ended = await Promise.allSettled(order.map((confirm) => start(id, confirm)));
      const [old, right] = round % 2 ? [ended[1], ended[0]] : ended;
      expect(codeOf(right as PromiseSettledResult<unknown>), `round ${round}`).toBe('ok');
      // Refused by the gate, or it came when the test ran already.
      expect(['changed_since', 'wrong_state'], `round ${round}`).toContain(
        codeOf(old as PromiseSettledResult<unknown>),
      );
      // One start was written, no more.
      expect(await side.read(id)).toMatchObject({ state: 'running', rev: 2, waived: [] });
    }
  });

  it('cannot be read for a draft of another rev: an error, never a refusal that shows a part of them', async () => {
    let isAway = false;
    const kind = confirms({
      amounts: async (_read, { ref }) => (isAway && ref === 'new' ? null : amount(900)) as never,
    });
    const id = await side.create(input(kind));
    isAway = true;
    const before = await side.written(id);
    await expect(start(id, { codes: [], rev: 7 })).rejects.toThrow(/amounts of version b/);
    expect(await side.written(id)).toEqual(before);
    isAway = false;
    const refused = await refusedWith(id, { codes: [], rev: 7 });
    expect(refused).toMatchObject({ code: 'changed_since', detail: { rev: 1 } });
  });

  it('at once with a save of the last value and a change of the amounts, 50 times in both orders', {
    timeout: 180_000,
  }, async () => {
    // Where in the start the other two begin; nobody waits for them there.
    const points = ['before', 'current', 'facts', 'amounts', 'said'] as const;
    const own: string[] = [];
    const seen = new Map<string, number>();
    try {
      for (let round = 0; round < 100; round += 1) {
        const point = points[Math.floor(round / 2) % points.length];
        let begin: (() => void) | null = null;
        const at = (now: (typeof points)[number]) => {
          if (now !== point) return;
          begin?.();
          begin = null;
        };
        /** What the kind said the challenger costs since the start began; 0: it was not asked. */
        let said = 0;
        const kind: GateKind = confirms({
          current: async () => {
            at('current');
            return thing('old');
          },
          facts: async (_read, { ref }) => {
            at('facts');
            return { price: ref === 'new' ? 700 : 900, currency: 'EUR', reviewed: true };
          },
          // A value the draft does not hold and no limit sees.
          amounts: async (_read, { ref }) => {
            if (ref !== 'new') return amount(900);
            at('amounts');
            const now = Number((await thingsOf(kind.key)).get('price'));
            said = now;
            at('said');
            return amount(now);
          },
        });
        own.push(kind.key);
        await putThing(kind.key, 'price', '700');
        await saveList(kind.key, { price_floor: 500 });
        const { id, sent } = await shown(kind);
        expect(sent).toMatchObject({ codes: ['each_floor:EUR'], amounts: amounts(700) });
        const before = await side.written(id);

        said = 0;
        const work = [() => saveList(kind.key, ALL), () => putThing(kind.key, 'price', '650')];
        if (round % 2) work.reverse();
        let others: Promise<unknown[]> | null = null;
        const beginOthers = () => {
          others ??= Promise.all(work.map((fn) => fn()));
        };
        begin = beginOthers;
        at('before');
        const [started] = await Promise.allSettled([start(id, sent)]);
        const asked = said;
        beginOthers();
        await others;

        const why = codeOf(started);
        seen.set(why, (seen.get(why) ?? 0) + 1);
        if (started.status === 'fulfilled') {
          expect(asked, `round ${round}, from ${point}`).toBe(700);
          expect((await side.read(id)).state).toBe('running');
          continue;
        }
        expect(['limits_missing', 'changed_since']).toContain(why);
        expect(started.reason.detail.amounts).toEqual(amounts(650));
        expect(await side.written(id)).toEqual(before);
        // What it says now can be confirmed, whichever came first.
        const again = await refusedWith(id, sent);
        expect(again).toEqual({
          code: 'changed_since',
          detail: { codes: [], rev: 1, amounts: amounts(650) },
        });
        await start(id, again.detail as unknown as Confirm);
      }
    } finally {
      await forgetThings(own);
    }
    // Both came first at times.
    for (const why of ['ok', 'changed_since']) expect(seen.get(why) ?? 0, why).toBeGreaterThan(0);
  });

  it('cannot be sent for a test of a tenant: no kind there confirms, and the home takes the rev alone', async () => {
    expect(() => gateKind('tenant', { confirmsMissing: true })).toThrow('confirmsMissing: scope');
    const tenant = sides.tenant;
    const asked: unknown[] = [];
    const kind = gateKind('tenant', {
      amounts: async () => {
        asked.push('amounts');
        return amount(1);
      },
    });
    const id = await tenant.create(input(kind));
    const opts = { rev: 1, codes: ['price_floor'], amounts: amounts(1), confirm: { rev: 1 } };
    await tenant.start(id, STAFF, opts);
    expect(await tenant.read(id)).toMatchObject({ state: 'running', waivedBy: null });
    expect(asked).toEqual([]);
  });
});

describe.each(NAMES)('switched off, in the home %s', (name) => {
  let side: Side;
  beforeAll(() => {
    side = sides[name];
  });
  const scopes = (kind: GateKind): string[] =>
    name === 'platform' ? [`kind:${kind.key}`] : [`kind:${kind.key}`, `tenant:${tenantId}`];
  /** A draft of staff and one of the AI, each with who starts it. */
  const drafts = async (kind: GateKind) =>
    [
      [await side.create(input(kind)), STAFF],
      [await side.create(input(kind), AI), AI],
    ] as const;

  it('nobody starts a test, the draft stays as it is, and starts with the same rev later', async () => {
    for (const which of [0, 1].slice(0, name === 'platform' ? 1 : 2)) {
      const [kind, neighbour] = [gateKind(name), gateKind(name)];
      const scope = scopes(kind)[which] as string;
      const both = await drafts(kind);
      await switchOff(scope, true);
      for (const [id, by] of both) {
        const { code } = await changesNothing(side, id, () => side.start(id, by));
        expect(code, `${scope} ${by.origin}`).toBe('switched_off');
      }
      if (scope.startsWith('kind:')) await side.start(await side.create(input(neighbour)));
      else await other.start(await other.create(input(kind)));
      await switchOff(scope, false);
      for (const [id, by] of both) {
        await side.start(id, by);
        expect(await side.read(id)).toMatchObject({ state: 'running', rev: 2 });
      }
    }
  });

  it('new shares, a replaced draft and a stop go on', async () => {
    const kind = gateKind(name);
    const [draft, open] = [await side.create(input(kind)), await side.create(input(kind))];
    await side.start(open);
    await switchOff(`kind:${kind.key}`, true);
    await side.shares(open, { a: 7_000, b: 3_000 });
    await side.replace(draft, 1, input(kind));
    await side.stop(open);
    expect((await side.read(open)).state).toBe('ended');
  });

  it('a switch thrown at the same moment ends with a draft or an open test', async () => {
    const seen = new Set<string>();
    for (let round = 0; round < 30; round += 1) {
      const kind = gateKind(name);
      const id = await side.create(input(kind));
      const work = [() => side.start(id), () => switchOff(`kind:${kind.key}`, true)];
      if (round % 2) work.reverse();
      const ended = await Promise.allSettled(work.map((fn) => fn()));
      const why = codeOf(ended[round % 2 ? 1 : 0] as PromiseSettledResult<unknown>);
      seen.add(why);
      expect(await side.read(id)).toMatchObject(
        why === 'ok' ? { state: 'running', rev: 2 } : { state: 'draft', rev: 1 },
      );
    }
    for (const why of seen) expect(['ok', 'switched_off']).toContain(why);
    // Not locked: a switch that is not committed yet holds up nobody.
    const kind = gateKind(name);
    const id = await side.create(input(kind));
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(SET_SWITCH, [`kind:${kind.key}`, null, true]);
      await side.start(id);
      await c.query('commit');
    });
    expect((await side.read(id)).state).toBe('running');
    expect(await platformApi().experiment_off(kind.key, null)).toBe(true);
  });
});

describe('switched off for all', () => {
  it('nobody starts a test of the platform', async () => {
    const side = sides.platform;
    const kind = gateKind('platform');
    const id = await side.create(input(kind));
    // Never committed: it would switch testing off for the files that run beside this one.
    const rolledBack = db.transaction(async (tx) => {
      const set = 'insert into platform.experiment_switches (scope, off, reason, set_by)';
      await tx.query(`${set} values ('all', true, 'a case of a test', $1::uuid)`, [STAFF_ID]);
      for (const by of [STAFF, AI]) {
        const call = startPlatformTest(tx, id, by, { codes: [], rev: 1 });
        expect(await code(call), by.origin).toBe('switched_off');
      }
      throw new Error('rolled back');
    });
    await expect(rolledBack).rejects.toThrow('rolled back');
    await side.start(id);
  });

  it('nobody starts a test of a tenant, which asks for the kind and itself at once', async () => {
    const side = sides.tenant;
    const kind = gateKind('tenant');
    const id = await side.create(input(kind));
    const asked: unknown[] = [];
    const undo = policySeamForTests({
      off: async (...of) => {
        asked.push(of);
        return true;
      },
    });
    try {
      for (const by of [STAFF, AI]) {
        expect((await changesNothing(side, id, () => side.start(id, by))).code).toBe(
          'switched_off',
        );
      }
      expect(asked).toEqual([
        [kind.key, tenantId],
        [kind.key, tenantId],
      ]);
    } finally {
      undo();
    }
    await side.start(id);
  });
});

describe('a switch or a list that cannot be read starts nothing', () => {
  const away = () => {
    throw new Error('the platform is away');
  };

  it.each(['experiment_off', 'experiment_kinds'])('on the platform: %s', async (what) => {
    const side = sides.platform;
    const id = await side.create(input(gateKind('platform')));
    const before = await side.written(id);
    const blind = (tx: SqlRunner): SqlRunner => ({
      query: async (text, params) => (text.includes(what) ? away() : tx.query(text, params)),
    });
    const start = db.transaction((tx) =>
      startPlatformTest(blind(tx), id, STAFF, { codes: [], rev: 1 }),
    );
    await expect(start).rejects.toThrow();
    expect(await side.written(id)).toEqual(before);
  });

  it.each(['off', 'policy'] as const)('in a tenant: %s', async (what) => {
    const side = sides.tenant;
    const kind = gateKind('tenant');
    const id = await side.create(input(kind));
    // Known from a moment ago: a start does not go by that.
    await side.start(await side.create(input(kind)));
    const before = await side.written(id);
    const undo = policySeamForTests({ [what]: async () => away() });
    try {
      await expect(side.start(id)).rejects.toThrow('the platform is away');
    } finally {
      undo();
    }
    expect(await side.written(id)).toEqual(before);
  });
});

it('a tenant’s process moves a test as what it says it is', async () => {
  const kind = gateKind('tenant');
  const id = await sides.tenant.create(input(kind), AI);
  await sides.tenant.start(id, { origin: 'watch' });
  await sides.tenant.shares(id, { a: 9_000, b: 1_000 }, KIND_ITSELF);
  const events = await sides.tenant.sql(
    `select event, origin, staff_id from tenant.experiment_events
      where tenant_id = $1::uuid and test_id = $2::uuid order by id`,
    [id],
  );
  expect(events).toEqual([
    { event: 'created', origin: 'ai', staff_id: null },
    { event: 'started', origin: 'watch', staff_id: null },
    { event: 'stage', origin: 'kind', staff_id: null },
  ]);
  expect((await sides.tenant.read(id)).origin).toBe('ai');
});
