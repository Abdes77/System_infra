// @vitest-environment node
// The one entrance of the journal (Q41.1150, step TADSS15b) against the real tables: a change is written
// once, only when all it names is this tenant's, and the runner's second change of a day has a key of its own.
import type { Change, ChangeAction, ChangeBasis } from '@erp/ads';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChangeState, Decider } from '../../../src/advertising/changes/journal.ts';
import {
  parseChanges,
  runnerBasis,
  type WriteInput,
  writeChanges,
} from '../../../src/advertising/changes/write.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { attackCase } from '../attacks/cases.ts';
import { inTx, NOW, purgeAll, refusal } from '../limits/setup.ts';
import {
  type Account,
  bring,
  changeOf,
  createAd,
  createCampaign,
  createForm,
  createGroup,
  DAY,
  firstTenant,
  journal,
  planBasis,
  putObject,
  putPlan,
  queued,
  secondTenant,
  setBudget,
  setObject,
  setStatus,
  staffBasis,
  testBasis,
} from './setup.ts';

let t1: Awaited<ReturnType<typeof firstTenant>>;
let t2: Awaited<ReturnType<typeof secondTenant>>;
beforeAll(async () => {
  [t1, t2] = [await firstTenant(), await secondTenant()];
});
afterAll(purgeAll);

const write = (db: TenantDb, changes: Change[], over: Partial<WriteInput> = {}) =>
  inTx(db, (tx) => writeChanges(tx, { changes, state: 'ready', by: 'plan', now: NOW, ...over }));
/** The rows with these keys, in the order written. */
const rowsOf = async (db: TenantDb, changes: Change[]) =>
  (await journal(db)).filter(({ key }) => changes.some((change) => change.key === key));

describe('writing', () => {
  it('writes each change once, with what it is, and queues the job in the same commit', async () => {
    const { db, a1, x1, q1 } = await firstTenant();
    const start = changeOf(a1, planBasis(q1), setStatus(x1, 'active'));
    const budget = changeOf(a1, staffBasis(), setBudget(x1));
    const pause = changeOf(a1, planBasis(q1), setStatus(x1, 'paused'));
    const first = await write(db, [start, budget, pause, start]);
    expect(first.map(({ outcome }) => outcome)).toEqual(['written', 'written', 'written', 'there']);
    expect(first[3]?.id).toBe(first[0]?.id);
    const rows = await journal(db);
    expect(rows.map(({ key, state, raising, plan_id }) => [key, state, raising, plan_id])).toEqual([
      [start.key, 'ready', true, q1],
      [budget.key, 'ready', true, null],
      [pause.key, 'ready', false, q1],
    ]);
    expect(rows[1]).toMatchObject({ action: budget.action, basis: budget.basis });
    expect(await queued(db)).toEqual({ apply: 1 });
    const again = await write(db, [start, budget, pause]);
    expect(again.map(({ outcome }) => outcome)).toEqual(['there', 'there', 'there']);
    expect(await journal(db)).toEqual(rows);
    expect(await queued(db)).toEqual({ apply: 1 });
  });

  it('writes a proposal, and queues nothing for it', async () => {
    const { db, a1, x1 } = await firstTenant();
    const [written] = await write(db, [changeOf(a1, staffBasis(), setBudget(x1))], {
      state: 'proposed',
    });
    expect(written).toMatchObject({ state: 'proposed', outcome: 'written' });
    expect(await queued(db)).toEqual({});
  });

  it('A2-11: lets a change wait for its own parent, never for one of another account or plan', async () => {
    attackCase('A2-11');
    const { db, a1, a3, q1 } = t1;
    const other = await putPlan(db);
    const elsewhere = [
      changeOf(a3, planBasis(q1), createCampaign(a3, q1)),
      changeOf(a1, planBasis(other), createCampaign(a1, other)),
    ];
    for (const { id } of await write(db, elsewhere)) await bring(db, id, 'applied');
    const [foreign] = await write(t2.db, [
      changeOf(t2.b1, planBasis(t2.q2), createCampaign(t2.b1, t2.q2)),
    ]);
    await bring(t2.db, foreign?.id as string, 'applied');

    const c1 = changeOf(a1, planBasis(q1), createCampaign(a1, q1));
    const under = [
      changeOf(a1, planBasis(q1), createGroup(a1, q1)),
      changeOf(a1, planBasis(q1), {
        kind: 'set_status',
        objectId: null,
        planKey: 'c1',
        status: 'active',
      }),
    ];
    const [made, ...waiting] = await write(db, [c1, ...under]);
    expect(waiting.map(({ state }) => state)).toEqual(['waiting', 'waiting']);
    const rows = await rowsOf(db, under);
    for (const row of rows) {
      expect(row).toMatchObject({ wait_reason: 'parent', plan_id: q1, account_id: a1.id });
      expect(row.next_at?.toISOString()).toBe(NOW);
    }
    await bring(db, made?.id as string, 'applied');
    const [second] = await write(db, [changeOf(a1, planBasis(q1), createGroup(a1, q1, 'g2'))]);
    expect(second?.state).toBe('ready');
  });

  it('lets an ad wait for its group and for its lead form, and keywords for their group', async () => {
    const { db, a1, q1 } = await firstTenant();
    const plan = planBasis(q1);
    const [group, form] = await write(db, [
      changeOf(a1, plan, createGroup(a1, q1)),
      changeOf(a1, plan, createForm(a1, q1)),
    ]);
    await bring(db, group?.id as string, 'applied');
    const ad = changeOf(a1, plan, createAd(a1, q1, 'f1'));
    const words = changeOf(a1, plan, {
      kind: 'create_keywords',
      parentKey: 'c1/g1',
      keywords: [{ text: 'one', match: 'exact' }],
    });
    expect((await write(db, [ad, words])).map(({ state }) => state)).toEqual(['waiting', 'ready']);
    await bring(db, form?.id as string, 'applied');
    await bring(db, (await rowsOf(db, [ad]))[0]?.id as string, 'cancelled');
    const [again] = await write(db, [ad], { by: 'staff' });
    expect(again).toMatchObject({ state: 'ready', outcome: 'set_back' });
  });

  it('makes an object once, whatever the cause that asks for it', async () => {
    const { db, a1, q1 } = await firstTenant();
    const action = createCampaign(a1, q1);
    const [first] = await write(db, [changeOf(a1, planBasis(q1), action)]);
    const others = [changeOf(a1, testBasis(1), action), changeOf(a1, staffBasis(), action)];
    const asked = await write(db, others, { by: 'staff', planId: q1 });
    expect(asked.map(({ id, outcome }) => [id, outcome])).toEqual([
      [first?.id, 'there'],
      [first?.id, 'there'],
    ]);
    expect(await journal(db)).toHaveLength(1);
    // In one list too.
    const two = createCampaign(a1, q1, { planKey: 'c2' });
    const both = [changeOf(a1, testBasis(1), two), changeOf(a1, testBasis(2), two)];
    const answers = await write(db, both, { by: 'test', planId: q1 });
    expect(answers.map(({ outcome }) => outcome)).toEqual(['written', 'there']);
  });

  it('refuses what names another tenant, another account or no plan', async () => {
    const { db, a1, a3, x1, x3, q1 } = t1;
    const { x2, q2, b1 } = t2;
    const plan = planBasis(q1);
    const group = createGroup(a1, q1);
    const mine = createCampaign(a1, q1);
    const [theirs] = await write(t2.db, [changeOf(b1, staffBasis(), setBudget(x2))]);
    const [other] = await write(db, [changeOf(a3, staffBasis(), setBudget(x3))]);
    const undo = (changeId: string): ChangeBasis => ({ kind: 'undo', changeId });
    const wrong: [string, Change, string][] = [
      ['an account of T2', changeOf(b1, plan, setBudget(x2)), 'not_found'],
      ['an object of T2', changeOf(a1, plan, setBudget(x2)), 'not_found'],
      ['an object of a3', changeOf(a1, plan, setBudget(x3)), 'not_found'],
      ['a plan of T2', changeOf(a1, planBasis(q2), setBudget(x1)), 'not_found'],
      ['a version never saved', changeOf(a1, planBasis(q1, 3), setBudget(x1)), 'not_found'],
      ['an undo of T2', changeOf(a1, undo(theirs?.id as string), setBudget(x1)), 'not_found'],
      ['an undo at a3', changeOf(a1, undo(other?.id as string), setBudget(x1)), 'not_found'],
      ['a platform', changeOf({ ...a1, platform: 'meta' }, plan, setBudget(x1)), 'platform'],
      ['a campaign for a3', changeOf(a1, plan, createCampaign(a3, q1)), 'account'],
      ['a form for a3', changeOf(a1, plan, createForm(a3, q1)), 'account'],
      ['a marker', changeOf(a1, plan, { ...mine, marker: 'abcdefghijkl' }), 'marker'],
      ['a group elsewhere', changeOf(a1, plan, { ...group, parentKey: 'c2' } as never), 'plan_key'],
      ['a create without a plan', changeOf(a1, staffBasis(), group), 'plan'],
      ['a key of a3', { ...changeOf(a3, plan, setBudget(x1)), accountId: a1.id }, 'key'],
    ];
    const before = await journal(db);
    for (const [name, change, code] of wrong) {
      const good = changeOf(a1, staffBasis(), setBudget(x1));
      const [issue, ...more] = await refusal(write(db, [good, change]));
      expect(`${name}: ${issue}`).toMatch(new RegExp(`: ${code} changes\\.1(\\.|$)`));
      expect(more).toEqual([]);
    }
    expect(await refusal(write(db, [changeOf(a1, plan, group)], { planId: q2 }))).toHaveLength(1);
    expect(await journal(db)).toEqual(before);
  });

  it('refuses a closed account, but for a pause', async () => {
    const { db, a1, x1 } = await firstTenant();
    await inTx(db, (tx) =>
      tx.query(
        `update tenant.ads_accounts set status = 'closed', closed_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, a1.id],
      ),
    );
    expect(await refusal(write(db, [changeOf(a1, staffBasis(), setBudget(x1))]))).toEqual([
      'account_closed changes.0',
    ]);
    const [pause] = await write(db, [changeOf(a1, staffBasis(), setStatus(x1, 'paused'))]);
    expect(pause?.outcome).toBe('written');
  });
});

describe('the form', () => {
  const at = { id: newId(), platform: 'google' } as Account;
  const x = newId();
  const codes = (change: unknown) => refusal((async () => parseChanges([change]))());
  const withBasis = (basis: ChangeBasis) => codes(changeOf(at, basis, setBudget(x)));

  it('takes the basis test with its number from 1 to 9999', async () => {
    for (const n of [undefined, 1, 9_999]) expect(await withBasis(testBasis(n))).toEqual([]);
    for (const n of ['0', '01', '10000', '1:2', '', 'a', 'x'.repeat(200)]) {
      expect(await withBasis(testBasis(n)), n).toEqual(['invalid changes.0.basis.testId']);
    }
    const upper = { kind: 'test', testId: newId().toUpperCase() } as const;
    expect(await withBasis(upper)).toHaveLength(1);
  });

  it('takes the day of the runner and of a policy alone or with a number from 2 to 99', async () => {
    const policy = (day: string): ChangeBasis => ({
      kind: 'policy',
      policyKey: 'p',
      policyVersion: 1,
      day,
    });
    for (const basisOf of [(day: string): ChangeBasis => ({ kind: 'runner', day }), policy]) {
      for (const n of ['', ':2', ':10', ':99']) {
        expect(await withBasis(basisOf(DAY + n)), n).toEqual([]);
      }
      const bad = [':1', ':0', ':100', ':02', ':2:3', ':'].map((n) => DAY + n);
      for (const day of [...bad, '2027-02-30', '2027-2-1', '']) {
        expect(await withBasis(basisOf(day)), day).toEqual(['invalid changes.0.basis.day']);
      }
    }
  });

  it('refuses a member too many, a kind nobody knows, a planKey out of form and too much text', async () => {
    const good = changeOf(at, staffBasis(), setBudget(x));
    expect(await codes(good)).toEqual([]);
    const start: ChangeAction = {
      kind: 'set_status',
      objectId: null,
      planKey: 'c1',
      status: 'active',
    };
    const bad: unknown[] = [
      { ...good, state: 'ready' },
      { ...good, action: { ...good.action, raising: false } },
      { ...good, action: { kind: 'send_money' } },
      { ...good, action: { ...good.action, toMinor: 1.5 } },
      { ...good, action: { ...good.action, toMinor: -1 } },
      { ...good, reason: { code: 'A sentence.', figures: {} } },
      { ...good, reason: { code: 'x', figures: { cause: 'x'.repeat(201) } } },
      ...['../c1', 'c1/', 'C1', 'c1/g1/a1/x', 'c1\n'].map((planKey) => ({
        ...good,
        action: { ...start, planKey },
      })),
      null,
      'x',
    ];
    for (const change of bad) expect(await codes(change), JSON.stringify(change)).toHaveLength(1);
    const texts = Array.from({ length: 200 }, () => 'x'.repeat(400));
    const long = { kind: 'add_negative_keywords', objectId: x, texts } as const;
    expect(await codes(changeOf(at, staffBasis(), long))).toEqual(['too_large changes.0']);
  });
});

describe('a key that is there', () => {
  it('A3-18: a change that is applied stays so, whoever writes it again', async () => {
    attackCase('A3-18');
    const { db, a1, x1, q1 } = await firstTenant();
    const start = changeOf(a1, planBasis(q1), setStatus(x1, 'active'));
    const [first] = await write(db, [start]);
    await bring(db, first?.id as string, 'applied');
    await setObject(db, x1, 'paused');
    const rows = await journal(db);
    for (const by of ['plan', 'staff', 'runner', 'safety'] as const) {
      const [again] = await write(db, [start], { by });
      expect(again, by).toMatchObject({ id: first?.id, state: 'applied', outcome: 'there' });
    }
    expect(await journal(db)).toEqual(rows);
    expect(await queued(db)).toEqual({ apply: 1 });
  });

  it('is set back by staff and by a newer version of the plan alone', async () => {
    const { db, a1, q1 } = await firstTenant();
    const old = changeOf(a1, planBasis(q1, 1), createCampaign(a1, q1));
    const next = changeOf(a1, planBasis(q1, 2), createCampaign(a1, q1, { dailyMinor: 700 }));
    expect(next.key).toBe(old.key);
    const [first] = await write(db, [old]);
    const id = first?.id as string;
    const cases: [ChangeState, Change, Decider, string][] = [
      ['cancelled', old, 'plan', 'there'],
      ['cancelled', old, 'runner', 'there'],
      ['cancelled', old, 'policy', 'there'],
      ['cancelled', old, 'safety', 'there'],
      ['failed', old, 'staff', 'set_back'],
      ['refused', next, 'plan', 'set_back'],
      // The version that set it back is noted: the same one does not do it twice.
      ['refused', next, 'plan', 'there'],
    ];
    for (const [state, change, by, outcome] of cases) {
      await bring(db, id, state);
      const [again] = await write(db, [change], { by });
      expect([state, by, again?.outcome]).toEqual([state, by, outcome]);
    }
    const [row] = await journal(db);
    expect(row).toMatchObject({ action: { campaign: { dailyMinor: 700 } }, basis: next.basis });
  });

  it('makes what the newest version wants, never the content of the older one', async () => {
    const { db, a1, q1 } = await firstTenant();
    const old = changeOf(a1, planBasis(q1, 1), createCampaign(a1, q1, { dailyMinor: 9_000 }));
    const next = changeOf(a1, planBasis(q1, 2), createCampaign(a1, q1, { dailyMinor: 700 }));
    const [first] = await write(db, [old]);
    const id = first?.id as string;
    await bring(db, id, 'ready', { approved_by: newId(), approved_at: NOW });
    expect(await write(db, [next])).toMatchObject([{ id, state: 'ready', outcome: 'renewed' }]);
    const [renewed] = await journal(db);
    // An approval was one of the old content.
    expect(renewed).toMatchObject({ action: next.action, approved_by: null });
    // An older version takes nothing back, and what may have left stays what it was.
    await write(db, [old]);
    expect((await journal(db))[0]?.action).toEqual(next.action);
    const { db: db2, b1 } = t2;
    const plan = await putPlan(db2, 2);
    const [sent] = await write(db2, [changeOf(b1, planBasis(plan, 1), createCampaign(b1, plan))]);
    await bring(db2, sent?.id as string, 'sending');
    await write(db2, [
      changeOf(b1, planBasis(plan, 2), createCampaign(b1, plan, { dailyMinor: 7 })),
    ]);
    const row = (await journal(db2)).find((one) => one.id === sent?.id);
    expect(row?.action).toMatchObject({ campaign: { dailyMinor: 1_000 } });
  });

  it('is one row for twenty writers at once', async () => {
    const { db, a1, x1 } = await firstTenant();
    const change = changeOf(a1, staffBasis(), setBudget(x1));
    const answers = await Promise.all(Array.from({ length: 20 }, () => write(db, [change])));
    expect(answers.filter(([one]) => one?.outcome === 'written')).toHaveLength(1);
    expect(new Set(answers.map(([one]) => one?.id)).size).toBe(1);
    expect(await journal(db)).toHaveLength(1);
  });
});

describe('the runner', () => {
  const LATE = '2027-02-10T14:00:00.000Z';
  type World = Awaited<ReturnType<typeof firstTenant>>;
  /** One wish of the runner, as its jobs write it; answers the day of its basis and what became of it. */
  const wish = ({ db, a1 }: World, action: ChangeAction, cause: string | null, now = NOW) =>
    inTx(db, async (tx) => {
      await lockSettings(tx);
      const basis = await runnerBasis(tx, { accountId: a1.id, action, day: DAY, cause, now });
      if (basis === null) return 'none';
      const reason = { code: 'test', figures: cause === null ? {} : { cause } };
      const change = changeOf(a1, basis, action, { reason });
      const [one] = await writeChanges(tx, {
        changes: [change],
        state: 'ready',
        by: 'runner',
        now,
      });
      return `${basis.day.slice(DAY.length)} ${one?.outcome}`;
    });
  const last = async (world: World) => (await journal(world.db)).at(-1)?.id as string;
  const end = async (world: World, state: ChangeState) => bring(world.db, await last(world), state);
  const cap = (moreMinor: number): ChangeAction => ({ kind: 'set_account_cap', moreMinor });
  const endDay = (objectId: string, fromDay: string, toDay: string): ChangeAction => ({
    kind: 'set_end_day',
    objectId,
    fromDay,
    toDay,
  });

  it('a cap: paid, refunded and paid again to the same sum are three', async () => {
    const world = await firstTenant();
    const wishes: [ChangeAction, string][] = [
      [cap(500), '-:0:500'],
      [cap(300), 'one:500:300'],
      [cap(500), 'two:300:500'],
    ];
    for (const [n, [action, cause]] of wishes.entries()) {
      const number = n === 0 ? '' : `:${n + 1}`;
      expect(await wish(world, action, cause)).toBe(`${number} written`);
      expect(await wish(world, action, cause)).toBe(`${number} there`);
      await end(world, 'applied');
      expect(await wish(world, action, cause)).toBe(`${number} there`);
    }
    // Somebody took the limit away: the same cap has another text.
    expect(await wish(world, cap(500), 'three:none:500')).toBe(':4 written');
    await end(world, 'cancelled');
    expect(await wish(world, cap(500), 'three:none:500')).toBe(':5 written');
  });

  it('a cap the platform refused may be written once more after an hour, one the guard refused not', async () => {
    const world = await firstTenant();
    expect(await wish(world, cap(500), 'x')).toBe(' written');
    // Sent at 11:00.
    await end(world, 'failed');
    expect(await wish(world, cap(500), 'x', '2027-02-10T11:59:00.000Z')).toBe(' there');
    expect(await wish(world, cap(500), 'x', '2027-02-10T12:01:00.000Z')).toBe(':2 written');
    await end(world, 'refused');
    expect(await wish(world, cap(500), 'x', LATE)).toBe(':2 there');
  });

  it('a start: stop, on, stop before it left, on: the second start is written', async () => {
    const world = await firstTenant();
    const start = setStatus(world.x1, 'active');
    expect(await wish(world, start, 'pause 1')).toBe(' written');
    expect(await wish(world, start, 'pause 1')).toBe(' there');
    await end(world, 'cancelled');
    expect(await wish(world, start, 'pause 1')).toBe(':2 written');
    await end(world, 'applied');
    expect(await wish(world, start, 'pause 1')).toBe(':2 there');
    expect(await wish(world, start, 'pause 2')).toBe(':3 written');
    for (const state of ['refused', 'failed'] as const) {
      await end(world, state);
      expect(await wish(world, start, 'pause 2')).toBe(':3 there');
    }
    for (let n = 0; n < 7; n += 1) await wish(world, start, 'pause 2');
    expect(await journal(world.db)).toHaveLength(3);
  });

  it('a pause of an ad that a person started again in between', async () => {
    const world = await firstTenant();
    const ad = await putObject(world.db, world.a1, { kind: 'ad' });
    const pause = setStatus(ad, 'paused');
    expect(await wish(world, pause, null)).toBe(' written');
    for (const state of ['ready', 'waiting', 'sending', 'unknown'] as const) {
      await end(world, state);
      expect(await wish(world, pause, null)).toBe(' there');
    }
    await end(world, 'applied');
    await setObject(world.db, ad, 'paused');
    expect(await wish(world, pause, null)).toBe(' there');
    await setObject(world.db, ad, 'active');
    expect(await wish(world, pause, null)).toBe(':2 written');
    await end(world, 'cancelled');
    expect(await wish(world, pause, null)).toBe(':3 written');
    // A start that is on its way makes it wanted too.
    await end(world, 'applied');
    await setObject(world.db, ad, 'paused');
    const [start] = await write(world.db, [
      changeOf(world.a1, staffBasis(), setStatus(ad, 'active')),
    ]);
    await bring(world.db, start?.id as string, 'sending');
    expect(await wish(world, pause, null)).toBe(':4 written');
  });

  it('an end day: W to X to W to X, and no fifth of a day', async () => {
    const world = await firstTenant();
    const [w, x] = ['2027-03-05', '2027-03-09'];
    const forth = endDay(world.x1, w, x);
    const back = endDay(world.x1, x, w);
    for (const [n, action] of [forth, back, forth, back].entries()) {
      const cause = `${n % 2 ? `${x}:${w}` : `${w}:${x}`}:9000`;
      const number = n === 0 ? '' : `:${n + 1}`;
      expect(await wish(world, action, cause)).toBe(`${number} written`);
      expect(await wish(world, action, cause)).toBe(`${number} there`);
      await end(world, n === 2 ? 'cancelled' : 'applied');
    }
    expect(await wish(world, forth, `${w}:${x}:9000`)).toBe('none');
    // Another campaign has numbers of its own.
    const other = await putObject(world.db, world.a1);
    expect(await wish(world, endDay(other, w, x), 'x')).toBe(' written');
  });

  it('a budget: the cut after a refusal, undone by a person and needed again', async () => {
    const world = await firstTenant();
    const cut = setBudget(world.x1, 2_000, 1_000);
    expect(await wish(world, cut, 'refused 1')).toBe(' written');
    await end(world, 'applied');
    expect(await wish(world, cut, 'refused 1')).toBe(' there');
    expect(await wish(world, cut, 'refused 2')).toBe(':2 written');
    await end(world, 'cancelled');
    expect(await wish(world, cut, 'refused 2')).toBe(':3 written');
    await end(world, 'applied');
    expect(await wish(world, cut, 'refused 3')).toBe(':4 written');
    await end(world, 'applied');
    expect(await wish(world, cut, 'refused 4')).toBe('none');
  });

  it('writes nothing without a cause, and none of the actions that are not its own', async () => {
    const world = await firstTenant();
    const runner: ChangeBasis = { kind: 'runner', day: DAY };
    const { db, a1, x1, q1 } = world;
    const start = changeOf(a1, runner, setStatus(x1, 'active'));
    expect(await refusal(write(db, [start], { by: 'runner' }))).toEqual(['cause changes.0.reason']);
    const create = changeOf(a1, runner, createCampaign(a1, q1));
    expect(await refusal(write(db, [create], { planId: q1 }))).toEqual(['basis changes.0.basis']);
    const bid = { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null } as const;
    await expect(wish(world, { kind: 'set_bid', objectId: x1, bid }, 'x')).rejects.toThrow(
      TypeError,
    );
    await expect(wish(world, setBudget(x1), null)).rejects.toThrow(TypeError);
    await expect(wish(world, setBudget(x1), 'x'.repeat(201))).rejects.toThrow(TypeError);
    expect(await journal(db)).toEqual([]);
  });
});
