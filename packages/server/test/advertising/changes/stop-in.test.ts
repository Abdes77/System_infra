// @vitest-environment node
// The stop (Q41.1141, step TADSS15b) against the real tables: what it cancels and what it leaves, one pause
// for each campaign of ours, which stop stands when two are asked for, and that the pause of one campaign
// touches nothing else.
import type { ChangeAction, ChangeBasis } from '@erp/ads';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ChangeState } from '../../../src/advertising/changes/journal.ts';
import { proposeChanges } from '../../../src/advertising/changes/propose.ts';
import {
  changedBy,
  endSystemStop,
  pauseCampaign,
  removeLeaving,
  type StopInput,
  stopAudit,
  stopIn,
} from '../../../src/advertising/changes/stop.ts';
import { writeChanges } from '../../../src/advertising/changes/write.ts';
import { inTx, NOW, purgeAll, refusal } from '../limits/setup.ts';
import {
  type Account,
  BEFORE,
  bring,
  changeOf,
  createCampaign,
  DAY,
  firstTenant,
  journal,
  LATER,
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

let t2: Awaited<ReturnType<typeof secondTenant>>;
beforeAll(async () => {
  t2 = await secondTenant();
});
afterAll(purgeAll);

type Loose<T> = T extends unknown
  ? Omit<T, 'now' | 'by'> & Partial<Pick<StopInput, 'now' | 'by'>>
  : T;
const stop = (db: TenantDb, input: Loose<StopInput>) =>
  inTx(db, (tx) => stopIn(tx, { by: 'staff', now: NOW, ...input } as StopInput));
const STOPPED = { level: 'tenant', cause: 'stopped' } as const;

const write = (db: TenantDb, changes: Parameters<typeof writeChanges>[1]['changes']) =>
  inTx(db, (tx) => writeChanges(tx, { changes, state: 'ready', now: NOW }));
const isPause = (basis: ChangeBasis) => basis.kind === 'safety';
const pausesOf = async (db: TenantDb) => (await journal(db)).filter(({ basis }) => isPause(basis));
const settings = async (db: TenantDb) => {
  const [row] = await db.read((tx) =>
    tx.query(
      `select state, stopped_at as at, stopped_by as "person", stopped_by_staff as "isStaff",
              stop_reason as reason
         from tenant.ads_settings where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return row;
};
const setState = (db: TenantDb, state: string) =>
  inTx(db, (tx) =>
    tx.query('update tenant.ads_settings set state = $2 where tenant_id = $1::uuid', [
      tx.tenantId,
      state,
    ]),
  );
const accountStop = async (db: TenantDb, { id }: Account) => {
  const [row] = await db.read((tx) =>
    tx.query<{ cause: string | null; at: Date | null }>(
      `select stop_cause as cause, stopped_at as at from tenant.ads_accounts
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id],
    ),
  );
  return [row?.cause, row?.at?.toISOString()];
};
describe('stopIn', () => {
  it('notes the stop, cancels what has not left and pauses every campaign of ours', async () => {
    const { db, a1, a2, x1, x3, q1 } = await firstTenant();
    const [vague] = [
      await putObject(db, a2, { status: 'paused', unconfirmed_since: BEFORE }),
      // None of these is a campaign of ours that may be active.
      await putObject(db, a1, { status: 'paused' }),
      await putObject(db, a1, { ours: false }),
      await putObject(db, a1, { kind: 'ad' }),
    ];
    const states: [ChangeState, object][] = [
      ['proposed', {}],
      ['ready', {}],
      ['waiting', {}],
      ['sending', {}],
      ['unknown', {}],
      ['applied', {}],
    ];
    const rows = await write(
      db,
      states.map(() => changeOf(a1, staffBasis(), setBudget(x1))),
    );
    for (const [n, [state]] of states.entries()) await bring(db, rows[n]?.id as string, state);
    // Half done: it is finished, or paused at the platform.
    const [half] = await write(db, [changeOf(a1, planBasis(q1), createCampaign(a1, q1))]);
    await bring(db, half?.id as string, 'ready', { partial: true });
    await setState(db, 'on');

    const input = { ...STOPPED, by: 'staff', now: NOW, person: newId() } as const;
    const stopped = await stop(db, input);
    expect(stopped.noted).toBe(true);
    expect(stopped.cancelled).toEqual(rows.slice(0, 3).map(({ id }) => id));
    const after = await journal(db);
    expect(after.slice(0, 7).map(({ state }) => state)).toEqual([
      ...['cancelled', 'cancelled', 'cancelled', 'sending', 'unknown', 'applied', 'ready'],
    ]);
    const pauses = await pausesOf(db);
    expect(pauses).toHaveLength(3);
    expect(new Set(pauses.map(({ action }) => 'objectId' in action && action.objectId))).toEqual(
      new Set([x1, x3, vague]),
    );
    for (const pause of pauses) {
      expect(pause).toMatchObject({
        state: 'ready',
        raising: false,
        action: { kind: 'set_status', planKey: null, status: 'paused' },
        basis: { kind: 'safety', cause: 'stopped', at: NOW },
        reason: { code: 'stopped', figures: {} },
      });
    }
    expect(await settings(db)).toEqual({
      state: 'stopping',
      at: new Date(NOW),
      person: input.person,
      isStaff: true,
      reason: 'stopped',
    });
    expect((await queued(db)).pause).toBe(1);
    expect(stopAudit(input, stopped)).toMatchObject({
      level: 'tenant',
      cause: 'stopped',
      by: 'staff',
      cancelled: stopped.cancelled,
      pauses: pauses.map(({ id }) => id),
    });
  });

  it('pauses a campaign whose start has left, though it still reads as paused', async () => {
    const { db, a1, a2, x1, q1 } = await firstTenant();
    const paused = (account: Account, over = {}) =>
      putObject(db, account, { status: 'paused', ...over });
    const [sending, unknown, half, waiting, applied, elsewhere] = [
      await paused(a1),
      await paused(a1),
      await paused(a1),
      await paused(a1),
      await paused(a1),
      await paused(a2),
    ];
    const cases: [Account, string, ChangeState, Record<string, boolean>][] = [
      [a1, sending, 'sending', {}],
      [a1, unknown, 'unknown', {}],
      [a1, half, 'ready', { partial: true }],
      [a1, waiting, 'waiting', {}],
      [a1, applied, 'applied', {}],
      [a2, elsewhere, 'sending', {}],
    ];
    for (const [account, id, state, over] of cases) {
      const [start] = await write(db, [changeOf(account, staffBasis(), setStatus(id, 'active'))]);
      await bring(db, start?.id as string, state, over);
    }
    // A start that names its campaign by the plan, and the same name in another plan.
    const named = await paused(a1, { plan_id: q1, plan_key: 'c1' });
    await paused(a1, { plan_id: newId(), plan_key: 'c1' });
    const action = { ...setStatus(named, 'active'), objectId: null, planKey: 'c1' } as ChangeAction;
    const [start] = await write(db, [changeOf(a1, planBasis(q1), action)]);
    await bring(db, start?.id as string, 'unknown');

    await stop(db, { level: 'account', accountId: a1.id, cause: 'stopped' });
    const objects = (await pausesOf(db)).map(({ action: a }) => 'objectId' in a && a.objectId);
    expect(objects.sort()).toEqual([x1, sending, unknown, half, named].sort());
  });

  it('0, 1 and 40 campaigns; repeated it writes nothing', async () => {
    for (const count of [0, 1, 40]) {
      const { db, b1, x2 } = await secondTenant();
      await setObject(db, x2, count === 0 ? 'removed' : 'active');
      for (let n = 1; n < count; n += 1) await putObject(db, b1);
      expect((await stop(db, STOPPED)).pauses).toHaveLength(count);
      const rows = await journal(db);
      expect(rows).toHaveLength(count);
      const again = await stop(db, { ...STOPPED, now: LATER });
      expect(changedBy(again)).toBe(false);
      expect(again.pauses).toHaveLength(count);
      expect(await journal(db)).toEqual(rows);
      expect((await settings(db))?.at).toEqual(new Date(NOW));
    }
  });

  it('asked again, a pause that ended starts anew, and one that was undone is written anew', async () => {
    const { db } = await secondTenant();
    const [first] = (await stop(db, STOPPED)).pauses;
    const id = first?.id as string;
    for (const state of ['failed', 'refused', 'cancelled'] as const) {
      await bring(db, id, state);
      const { pauses } = await stop(db, { ...STOPPED, now: LATER });
      expect(pauses).toMatchObject([{ id, state: 'ready', outcome: 'set_back' }]);
    }
    // Paused, then switched on again by somebody: the old key holds nothing back.
    await bring(db, id, 'applied');
    for (const now of [LATER, LATER, NOW]) {
      const [pause] = (await stop(db, { ...STOPPED, now })).pauses;
      expect(pause?.outcome).toBe('written');
      await bring(db, pause?.id as string, 'applied');
    }
    expect(await journal(db)).toHaveLength(4);
  });

  it('beside twenty writers of new changes: nothing is lost and nobody fails', async () => {
    const { db, b1, x2 } = await secondTenant();
    const staff = { userId: null, staffId: newId(), requestId: 'test' };
    const writers = Array.from({ length: 20 }, () =>
      proposeChanges(db, staff, [changeOf(b1, staffBasis(), setBudget(x2))]),
    );
    const [stopped] = await Promise.all([stop(db, STOPPED), ...writers]);
    const rows = await journal(db);
    expect(rows).toHaveLength(21);
    const cancelled = rows.filter(({ state }) => state === 'cancelled').map(({ id }) => id);
    expect(cancelled).toEqual(stopped.cancelled);
    expect(rows.filter(({ state }) => state === 'ready')).toHaveLength(21 - cancelled.length);
    expect(await pausesOf(db)).toHaveLength(1);
  });

  it('one account, or several: the others go on', async () => {
    const { db, a1, a2, a3, x1, x3 } = await firstTenant();
    const x5 = await putObject(db, a2);
    const [mine, other] = await write(db, [
      changeOf(a1, staffBasis(), setBudget(x1)),
      changeOf(a3, staffBasis(), setBudget(x3)),
    ]);
    const reason = { code: 'collection_ended', figures: {} };
    const input = { level: 'account', accountId: [a2.id, a1.id], cause: 'funds', reason } as const;
    const stopped = await stop(db, { ...input, by: 'safety' });
    expect(stopped.cancelled).toEqual([mine?.id]);
    const pauses = await pausesOf(db);
    expect(pauses.map(({ account_id }) => account_id).sort()).toEqual([a1.id, a2.id].sort());
    expect(pauses[0]).toMatchObject({ basis: { cause: 'funds' }, reason });
    expect(pauses.some(({ action }) => 'objectId' in action && action.objectId === x5)).toBe(true);
    expect((await journal(db)).find(({ id }) => id === other?.id)?.state).toBe('ready');
    expect(await accountStop(db, a1)).toEqual(['funds', NOW]);
    expect(await accountStop(db, a3)).toEqual([null, undefined]);
    expect(await settings(db)).toMatchObject({ state: 'off', at: null });
  });

  it('refuses an account of another tenant and a cause that is none', async () => {
    const { db, a1 } = await firstTenant();
    const by = 'safety';
    const wrong: [Loose<StopInput>, string][] = [
      [{ level: 'account', accountId: t2.b1.id, cause: 'limit', by }, 'not_found accountId'],
      [
        { level: 'account', accountId: [a1.id, t2.b1.id], cause: 'limit', by },
        'not_found accountId',
      ],
      [{ level: 'account', accountId: [], cause: 'limit', by }, 'not_found accountId'],
      [{ level: 'account', accountId: a1.id, cause: 'system_' as never, by }, 'invalid cause'],
      [{ level: 'account', accountId: a1.id, cause: 'other' as never, by }, 'invalid cause'],
      // Only a person's stop and the tenant's as a whole have the cause `stopped` alone.
      [{ level: 'account', accountId: a1.id, cause: 'limit', by: 'staff' }, 'invalid cause'],
      [{ level: 'tenant', cause: 'funds', by }, 'invalid cause'],
      [{ level: 'tenant', cause: 'stopped', by: 'tenant' }, 'required person'],
    ];
    for (const [input, code] of wrong) expect(await refusal(stop(db, input))).toEqual([code]);
    expect(await accountStop(db, a1)).toEqual([null, undefined]);
    expect(await accountStop(t2.db, t2.b1)).toEqual([null, undefined]);
    expect(await pausesOf(db)).toEqual([]);
  });

  it('keeps the stronger stop of an account: staff, changed outside, the tenant, a system, the watchdog', async () => {
    const strong = [
      ['limit', 'safety', 'limit'],
      ['system_access', 'system', 'system_access'],
      ['stopped', 'tenant', 'stopped_by_tenant'],
      ['changed_outside', 'system', 'changed_outside'],
      ['stopped', 'staff', 'stopped_by_staff'],
    ] as const;
    const { db, b1 } = await secondTenant();
    const ask = ([cause, by]: (typeof strong)[number], now: string) =>
      stop(db, { level: 'account', accountId: b1.id, cause, by, now });
    for (const [n, one] of strong.entries()) {
      const now = `2027-02-10T12:0${n}:00.000Z`;
      expect((await ask(one, now)).noted).toBe(true);
      for (const weaker of strong.slice(0, n + 1)) {
        expect((await ask(weaker, LATER)).noted).toBe(false);
      }
      expect(await accountStop(db, b1)).toEqual([one[2], now]);
    }
  });

  it("keeps staff's stop of the tenant over a member's, and a member's over the watch's", async () => {
    const { db } = await secondTenant();
    const person = newId();
    const reason = { code: 'unpaid', figures: {} };
    await stop(db, { ...STOPPED, by: 'system', reason });
    expect(await settings(db)).toMatchObject({ reason: 'unpaid', person: null, isStaff: false });
    await stop(db, { ...STOPPED, by: 'tenant', person });
    expect(await settings(db)).toMatchObject({ reason: 'stopped', person, isStaff: false });
    await stop(db, { ...STOPPED, by: 'system', reason });
    expect(await settings(db)).toMatchObject({ reason: 'stopped', person });
    await stop(db, { ...STOPPED, by: 'staff', now: LATER });
    await setState(db, 'on');
    await stop(db, { ...STOPPED, by: 'tenant', person });
    expect(await settings(db)).toMatchObject({
      isStaff: true,
      person: null,
      at: new Date(LATER),
      state: 'stopping',
    });
  });
});

describe('endSystemStop', () => {
  const end = (db: TenantDb, accountId: string, cause: `system_${string}`) =>
    inTx(db, (tx) => endSystemStop(tx, { accountId, cause, by: 'system', now: LATER }));

  it('ends exactly the stop with its own code, and starts nothing', async () => {
    const { db, b1 } = await secondTenant();
    expect(await end(db, b1.id, 'system_access')).toBe('not_stopped');
    await stop(db, { level: 'account', accountId: b1.id, cause: 'system_access', by: 'system' });
    const rows = await journal(db);
    expect(rows).toMatchObject([
      { basis: { cause: 'stopped' }, reason: { code: 'system_access' } },
    ]);
    expect(await end(db, b1.id, 'system_other')).toBe('other_stop');
    expect(await accountStop(db, b1)).toEqual(['system_access', NOW]);
    const before = await queued(db);
    expect(await end(db, b1.id, 'system_access')).toBe('ended');
    expect(await accountStop(db, b1)).toEqual([null, undefined]);
    expect(await journal(db)).toEqual(rows);
    expect(await queued(db)).toEqual(before);
  });

  it('never ends one of staff, of the tenant, of the watchdog or for a change outside', async () => {
    for (const [cause, by] of [
      ['stopped', 'staff'],
      ['stopped', 'tenant'],
      ['changed_outside', 'safety'],
      ['limit', 'safety'],
    ] as const) {
      const { db, b1 } = await secondTenant();
      const at = { level: 'account', accountId: b1.id } as const;
      if (cause !== 'limit') await stop(db, { ...at, cause: 'system_access', by: 'system' });
      await stop(db, { ...at, cause, by, now: LATER });
      expect(await end(db, b1.id, 'system_access'), by).toBe('other_stop');
      expect((await accountStop(db, b1))[1]).toBe(LATER);
      expect(await refusal(end(db, b1.id, cause as never))).toEqual(['invalid cause']);
    }
    const { db } = await secondTenant();
    expect(await refusal(end(db, t2.b1.id, 'system_access'))).toEqual(['not_found accountId']);
  });
});

describe('pauseCampaign', () => {
  const pause = (db: TenantDb, objectId: string, over: object = {}) =>
    inTx(db, (tx) => {
      const reason = { code: 'cap_full', figures: { left: 1 } };
      return pauseCampaign(tx, { objectId, cause: 'funds', reason, now: NOW, ...over });
    });

  it('writes one pause, not a second while it is open, and always one when none is', async () => {
    const { db, x2 } = await secondTenant();
    const first = await pause(db, x2);
    expect(first).toMatchObject({ state: 'ready', outcome: 'written' });
    expect(await queued(db)).toEqual({ pause: 1 });
    for (const state of ['ready', 'waiting', 'sending', 'unknown'] as const) {
      await bring(db, first.id, state);
      const again = await pause(db, x2, { now: LATER, cause: 'limit' });
      expect(again).toEqual({ ...first, state, outcome: 'there' });
    }
    await bring(db, first.id, 'applied');
    // At the same instant too.
    expect((await pause(db, x2)).outcome).toBe('written');
    const rows = await journal(db);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      basis: { kind: 'safety', cause: 'funds', at: NOW },
      reason: { code: 'cap_full', figures: { left: 1 } },
    });
  });

  it('refuses the campaign of another tenant or of a person, and what is no campaign', async () => {
    const { db, a1, a3 } = await firstTenant();
    const theirs = await putObject(db, a3, { ours: false });
    const ad = await putObject(db, a1, { kind: 'ad' });
    expect(await refusal(pause(db, t2.x2))).toEqual(['not_found objectId']);
    expect(await refusal(pause(db, ad))).toEqual(['not_found objectId']);
    expect(await refusal(pause(db, theirs))).toEqual(['not_ours objectId']);
    expect(await refusal(pause(db, t2.x2, { cause: 'cap_full' }))).toEqual(['invalid cause']);
    expect(await journal(db)).toEqual([]);
  });

  it('touches no other change of the campaign, whatever its cause', async () => {
    const { db, b1, x2 } = await secondTenant();
    const rows = await write(db, [
      changeOf(b1, staffBasis(), setStatus(x2, 'active')),
      changeOf(b1, staffBasis(), setBudget(x2)),
      changeOf(b1, testBasis(), setBudget(x2)),
      changeOf(b1, staffBasis(), {
        kind: 'set_end_day',
        objectId: x2,
        fromDay: null,
        toDay: '2027-03-05',
      }),
    ]);
    const states = ['sending', 'waiting', 'proposed', 'ready'] as const;
    for (const [n, state] of states.entries()) await bring(db, rows[n]?.id as string, state);
    const before = await journal(db);
    for (const cause of ['stopped', 'changed_outside', 'system_access', 'total'] as const) {
      const { id, outcome } = await pause(db, x2, { cause });
      expect(outcome).toBe('written');
      await bring(db, id, 'applied');
    }
    expect((await journal(db)).slice(0, 4)).toEqual(before);
    const system = (await pausesOf(db)).find(({ reason }) => 'system' in reason.figures);
    expect(system).toMatchObject({
      basis: { cause: 'stopped' },
      reason: { code: 'cap_full', figures: { left: 1, system: 'system_access' } },
    });
  });
});

describe('removeLeaving', () => {
  const remove = (db: TenantDb, objectId: string, removalId: string, now = NOW) =>
    inTx(db, (tx) => removeLeaving(tx, { objectId, removalId, now }));

  it('once for a removal; anew after it failed or a stop cancelled it; four on a day', async () => {
    const { db, x2 } = await secondTenant();
    const removalId = newId();
    const first = await remove(db, x2, removalId);
    expect(first).toMatchObject({ state: 'ready', outcome: 'written' });
    expect(await remove(db, x2, removalId)).toEqual({ ...first, outcome: 'there' });
    // The next day it is still the same one.
    const nextDay = '2027-02-11T12:00:00.000Z';
    expect(await remove(db, x2, removalId, nextDay)).toEqual({ ...first, outcome: 'there' });
    expect(await journal(db)).toMatchObject([
      {
        action: { kind: 'set_status', objectId: x2, status: 'removed' },
        basis: { kind: 'runner', day: DAY },
        reason: { code: 'account_left', figures: { cause: removalId } },
        raising: false,
      },
    ]);
    await bring(db, first?.id as string, 'failed');
    const second = await remove(db, x2, removalId);
    expect(second?.outcome).toBe('written');
    expect((await stop(db, STOPPED)).cancelled).toEqual([second?.id]);
    const third = await remove(db, x2, removalId);
    expect(third?.outcome).toBe('written');
    await bring(db, third?.id as string, 'refused');
    const fourth = await remove(db, x2, removalId);
    await bring(db, fourth?.id as string, 'failed');
    expect(await remove(db, x2, removalId)).toBeNull();
    expect(await remove(db, x2, removalId, nextDay)).toMatchObject({ outcome: 'written' });
    const days = (await journal(db)).flatMap(({ basis }) =>
      basis.kind === 'runner' ? [basis.day] : [],
    );
    expect(days).toEqual([DAY, `${DAY}:2`, `${DAY}:3`, `${DAY}:4`, '2027-02-11']);
  });

  it('is done when it was applied, and writes nothing for a campaign that is gone', async () => {
    const { db, x2 } = await secondTenant();
    const removalId = newId();
    const first = await remove(db, x2, removalId);
    await bring(db, first?.id as string, 'applied');
    expect(await remove(db, x2, removalId)).toMatchObject({ state: 'applied', outcome: 'there' });
    await setObject(db, x2, 'removed');
    expect(await remove(db, x2, newId())).toBeNull();
    expect(await journal(db)).toHaveLength(1);
  });

  it('refuses a campaign of a person or of another tenant, and an id that is none', async () => {
    const { db, a3, x1 } = await firstTenant();
    const theirs = await putObject(db, a3, { ours: false });
    expect(await refusal(remove(db, theirs, newId()))).toEqual(['not_ours objectId']);
    expect(await refusal(remove(db, t2.x2, newId()))).toEqual(['not_found objectId']);
    expect(await refusal(remove(db, x1, 'x'))).toEqual(['invalid removalId']);
    expect(await journal(db)).toEqual([]);
  });
});
