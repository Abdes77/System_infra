// @vitest-environment node
// `proposeChanges` (Q41.1159, step TADSS15b) against the real tables: what may not come from outside is
// refused, one bad change refuses its whole list, and the same proposal is one row however often it comes.
import type { Change, ChangeAction, ChangeBasis } from '@erp/ads';
import type { Actor } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cancelOpen } from '../../../src/advertising/changes/journal.ts';
import { PROPOSE_LIMIT, proposeChanges } from '../../../src/advertising/changes/propose.ts';
import { setAdsClockForTests } from '../../../src/advertising/core/clock.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { attackCase } from '../attacks/cases.ts';
import { audits, inTx, NOBODY, NOW, purgeAll, refusal } from '../limits/setup.ts';
import {
  bring,
  changeOf,
  createAd,
  createCampaign,
  createGroup,
  DAY,
  firstTenant,
  journal,
  planBasis,
  putObject,
  queued,
  secondTenant,
  setBudget,
  setObject,
  setStatus,
  staffBasis,
  testBasis,
} from './setup.ts';

const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'test.advertising.propose' };
const RUNNER: ChangeBasis = { kind: 'runner', day: DAY };
const POLICY: ChangeBasis = { kind: 'policy', policyKey: 'pace', policyVersion: 1, day: DAY };

let t1: Awaited<ReturnType<typeof firstTenant>>;
let t2: Awaited<ReturnType<typeof secondTenant>>;
beforeAll(async () => {
  setAdsClockForTests(NOW);
  [t1, t2] = [await firstTenant(), await secondTenant()];
});
afterAll(async () => {
  setAdsClockForTests(null);
  await purgeAll();
});

const propose = (changes: Change[], actor = STAFF) => proposeChanges(t1.db, actor, changes);
/** Each change alone is refused with this code, and neither tenant has a new row. */
async function allRefused(changes: Change[], code: RegExp): Promise<void> {
  const before = [await journal(t1.db), await journal(t2.db)];
  for (const change of changes) {
    const issues = await refusal(
      propose([changeOf(t1.a1, staffBasis(), setBudget(t1.x1)), change]),
    );
    expect(issues, JSON.stringify(change)).toEqual([expect.stringMatching(code)]);
  }
  expect([await journal(t1.db), await journal(t2.db)]).toEqual(before);
}

describe('who may ask for what', () => {
  it('A2-10: refuses an object of another tenant or account', async () => {
    attackCase('A2-10');
    const { a1, x3 } = t1;
    const wrong = [
      changeOf(a1, staffBasis(), setBudget(t2.x2)),
      changeOf(a1, staffBasis(), setBudget(x3)),
      changeOf(a1, staffBasis(), setStatus(t2.x2, 'paused')),
    ];
    await allRefused(wrong, /^not_found changes\.1\.action\.objectId$/);
  });

  it('A2-13: refuses a plan of another tenant', async () => {
    attackCase('A2-13');
    const { a1, x1 } = t1;
    const plans = () =>
      t2.db.read((tx) =>
        tx.query('select * from tenant.ads_plans where tenant_id = $1::uuid', [tx.tenantId]),
      );
    const before = await plans();
    const wrong = [
      changeOf(a1, planBasis(t2.q2), setBudget(x1)),
      changeOf(a1, planBasis(t2.q2), createCampaign(a1, t2.q2)),
    ];
    await allRefused(wrong, /^not_found changes\.1\.basis\.planId$/);
    const group = changeOf(a1, testBasis(1), createGroup(a1, t2.q2));
    expect(await refusal(proposeChanges(t1.db, STAFF, [group], { planId: t2.q2 }))).toEqual([
      'not_found planId',
    ]);
    expect(await plans()).toEqual(before);
  });

  it('A4-11: refuses a change that calls itself a safety change, a pause too', async () => {
    attackCase('A4-11');
    const { a1, x1 } = t1;
    const safety: ChangeBasis = { kind: 'safety', cause: 'limit', at: NOW };
    const actions = [setStatus(x1, 'active'), setBudget(x1, 1_000, 9_000), setStatus(x1, 'paused')];
    await allRefused(
      actions.map((action) => changeOf(a1, safety, action)),
      /^safety changes\.1\.basis$/,
    );
  });

  it('A2-38: refuses a removal, whoever asks', async () => {
    attackCase('A2-38');
    const { a1, x1, q1 } = t1;
    const ad = await putObject(t1.db, a1, { kind: 'ad' });
    const undo: ChangeBasis = { kind: 'undo', changeId: newId() };
    const bases = [planBasis(q1), POLICY, testBasis(1), staffBasis(), undo, RUNNER];
    const wrong = bases.flatMap((basis) =>
      [x1, ad].map((id) => changeOf(a1, basis, setStatus(id, 'removed'))),
    );
    await allRefused(wrong, /^removed changes\.1\.basis$/);
  });

  it('A2-39: lets the basis runner pause an ad of ours and do nothing else', async () => {
    attackCase('A2-39');
    const { db, a1, a3, x1 } = t1;
    const ours = await putObject(db, a1, { kind: 'ad' });
    const pause = changeOf(a1, RUNNER, setStatus(ours, 'paused'), {
      reason: { code: 'claim_gone', figures: {} },
    });
    const others = [
      changeOf(
        a1,
        RUNNER,
        setStatus(await putObject(db, a1, { kind: 'ad', ours: false }), 'paused'),
      ),
      changeOf(a1, RUNNER, setStatus(x1, 'paused')),
      changeOf(a1, RUNNER, setStatus(await putObject(t2.db, t2.b1, { kind: 'ad' }), 'paused')),
      changeOf(a1, RUNNER, setStatus(await putObject(db, a3, { kind: 'ad' }), 'paused')),
    ];
    await allRefused(others, /^not_found changes\.1\.action\.objectId$/);
    const byKey: ChangeAction = {
      kind: 'set_status',
      objectId: null,
      planKey: 'c1',
      status: 'paused',
    };
    const cause = { reason: { code: 'test', figures: { cause: 'x' } } };
    const raises: ChangeAction[] = [
      setStatus(ours, 'active'),
      setBudget(x1),
      setBudget(ours, 2_000, 1_000),
      { kind: 'set_end_day', objectId: x1, fromDay: null, toDay: '2027-03-05' },
      { kind: 'set_account_cap', moreMinor: 100 },
      byKey,
    ];
    const wrong = raises.map((action) => changeOf(a1, RUNNER, action, cause));
    const second = changeOf(a1, { kind: 'runner', day: `${DAY}:2` }, pause.action);
    await allRefused([...wrong, second], /^runner changes\.1\.basis$/);
    const [written] = await proposeChanges(db, NOBODY, [pause]);
    expect(written).toMatchObject({ key: pause.key, state: 'ready', outcome: 'written' });
  });

  it('takes the basis staff from our staff alone', async () => {
    const { a1, x1 } = t1;
    const change = changeOf(a1, staffBasis(), setBudget(x1));
    const member: Actor = { userId: newId(), staffId: null, requestId: 'test' };
    for (const actor of [NOBODY, member]) {
      expect(await refusal(propose([change], actor))).toEqual(['staff changes.0.basis']);
    }
  });

  it('A4-12: refuses a change that brings its own approval, 201 changes and a planKey out of form', async () => {
    attackCase('A4-12');
    const { a1, x1, q1 } = await firstTenant();
    const good = changeOf(t1.a1, staffBasis(), setBudget(t1.x1));
    const start: ChangeAction = {
      kind: 'set_status',
      objectId: null,
      planKey: '../c1',
      status: 'active',
    };
    await allRefused(
      [
        { ...good, approved_by: newId() } as Change,
        { ...good, approved_at: NOW } as Change,
        { ...good, state: 'ready' } as Change,
        { ...good, raising: false } as Change,
        changeOf(t1.a1, planBasis(t1.q1), start),
      ],
      /^invalid changes\.1/,
    );
    const many = (count: number) =>
      Array.from({ length: count }, () => changeOf(t1.a1, staffBasis(), setBudget(t1.x1)));
    const before = await journal(t1.db);
    expect(await refusal(propose(many(PROPOSE_LIMIT + 1)))).toEqual(['too_many changes']);
    expect(await journal(t1.db)).toEqual(before);
    const written = await propose(many(PROPOSE_LIMIT));
    expect(written.filter(({ outcome }) => outcome === 'written')).toHaveLength(200);
    expect(await journal(t1.db)).toHaveLength(before.length + 200);
    // What another tenant's rows hold is nobody's business here.
    await allRefused([changeOf(a1, planBasis(q1), setBudget(x1))], /^not_found changes\.1/);
  });

  it('A2-12: one key made for another account, as number 150 of 200, writes none', async () => {
    attackCase('A2-12');
    const { a1, a3, x1 } = t1;
    const list = Array.from({ length: 200 }, () => changeOf(a1, staffBasis(), setBudget(x1)));
    list[149] = { ...changeOf(a3, staffBasis(), setBudget(x1)), accountId: a1.id };
    const before = await journal(t1.db);
    expect(await refusal(propose(list))).toEqual(['key changes.149.key']);
    // Found only in the database, after 149 good ones: the same.
    list[149] = changeOf(a1, staffBasis(), setBudget(t1.x3));
    expect(await refusal(propose(list))).toEqual(['not_found changes.149.action.objectId']);
    expect(await journal(t1.db)).toEqual(before);
  });
});

describe('the same proposal', () => {
  it('A3-17: is one row and one audit row for twenty callers at once', async () => {
    attackCase('A3-17');
    const { db, a1, x1 } = await firstTenant();
    const change = changeOf(a1, staffBasis(), setBudget(x1, 1_000, 1_100));
    const answers = await Promise.all(
      Array.from({ length: 20 }, () => proposeChanges(db, STAFF, [change])),
    );
    const [row, ...more] = await journal(db);
    expect(more).toEqual([]);
    expect(answers.every(([one]) => one?.id === row?.id && one?.key === change.key)).toBe(true);
    expect(await audits(db, 'advertising.changes.write')).toEqual([
      {
        staff: STAFF.staffId,
        detail: {
          changes: [
            {
              id: row?.id,
              accountId: a1.id,
              kind: 'set_budget',
              basis: 'staff',
              reason: 'test',
              to: 'ready',
            },
          ],
        },
      },
    ]);
    expect(await queued(db)).toEqual({ apply: 1 });
  });

  it('is one row, asked ten times one after another, at once and after a stop', async () => {
    const { db, a1, x1 } = await firstTenant();
    const list = [
      changeOf(a1, POLICY, setBudget(x1)),
      changeOf(a1, testBasis(1), setBudget(x1, 1_000, 3_000)),
      changeOf(a1, staffBasis(), setBudget(x1, 1_000, 4_000)),
    ];
    const ask = () => proposeChanges(db, STAFF, list);
    for (let n = 0; n < 10; n += 1) await ask();
    await Promise.all(Array.from({ length: 10 }, ask));
    expect(await journal(db)).toHaveLength(3);
    await inTx(db, async (tx) => {
      await lockSettings(tx);
      await cancelOpen(tx, { exceptSafety: true, by: 'staff' });
    });
    for (let n = 0; n < 10; n += 1) await ask();
    // Only what staff asks for again is set back: neither a policy nor a test undoes a stop.
    expect((await journal(db)).map(({ state }) => state)).toEqual([
      'cancelled',
      'cancelled',
      'ready',
    ]);
  });

  it('a test: the same number is one row, the next one another', async () => {
    const { db, a1, x1 } = await firstTenant();
    const testId = newId();
    const wish = (n: string) =>
      changeOf(a1, { kind: 'test', testId: testId + n }, setStatus(x1, 'paused'));
    for (const n of ['', '', ':1', ':1', ':2', ':9999']) {
      await proposeChanges(db, NOBODY, [wish(n)]);
    }
    expect(await journal(db)).toHaveLength(4);
  });

  it('a pause of our ad: the next number when it may run again, and never one twice', async () => {
    const { db, a1 } = await firstTenant();
    const ad = await putObject(db, a1, { kind: 'ad' });
    const pause = changeOf(a1, RUNNER, setStatus(ad, 'paused'));
    const ask = async () => (await proposeChanges(db, NOBODY, [pause]))[0];
    expect((await ask())?.key).toBe(pause.key);
    expect(await ask()).toMatchObject({ key: pause.key, outcome: 'there' });
    const days = async () =>
      (await journal(db)).map(({ basis }) => (basis.kind === 'runner' ? basis.day : ''));
    for (const [n, state] of (['applied', 'failed', 'cancelled'] as const).entries()) {
      const rows = await journal(db);
      await bring(db, rows.at(-1)?.id as string, state);
      await setObject(db, ad, 'paused');
      expect(await ask()).toMatchObject({ key: rows.at(-1)?.key, outcome: 'there' });
      // A person started it again.
      await setObject(db, ad, 'active');
      const next = await ask();
      expect(next?.outcome).toBe('written');
      const wanted = changeOf(a1, { kind: 'runner', day: `${DAY}:${n + 2}` }, pause.action);
      expect(next?.key).toBe(wanted.key);
      expect(await ask()).toMatchObject({ key: wanted.key, outcome: 'there' });
    }
    expect(await days()).toEqual([DAY, `${DAY}:2`, `${DAY}:3`, `${DAY}:4`]);
  });

  it('keeps what a newer version of the plan wants of a create that has not left', async () => {
    const { db, a1, q1 } = await firstTenant();
    const wish = (version: number, dailyMinor: number) =>
      changeOf(a1, planBasis(q1, version), createCampaign(a1, q1, { dailyMinor }));
    await proposeChanges(db, NOBODY, [wish(1, 9_000)]);
    expect(await proposeChanges(db, NOBODY, [wish(2, 700)])).toMatchObject([
      { outcome: 'renewed' },
    ]);
    const [row, ...more] = await journal(db);
    expect(row?.action).toMatchObject({ campaign: { dailyMinor: 700 } });
    expect(more).toEqual([]);
  });

  it('takes the ad of a test under a group of the plan it is told', async () => {
    const { db, a1, q1 } = await firstTenant();
    const ad = changeOf(a1, testBasis(1), createAd(a1, q1));
    expect(await refusal(proposeChanges(db, NOBODY, [ad]))).toEqual(['plan changes.0']);
    const [written] = await proposeChanges(db, NOBODY, [ad], { planId: q1 });
    expect(written).toMatchObject({ state: 'waiting', outcome: 'written' });
    expect((await journal(db))[0]?.plan_id).toBe(q1);
  });

  it('writes nothing at all for an empty list', async () => {
    expect(await propose([])).toEqual([]);
  });
});
