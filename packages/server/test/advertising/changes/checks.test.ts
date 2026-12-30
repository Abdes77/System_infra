// @vitest-environment node
// What may only refuse (Q41.1151, step TADSS07d): what a check of a later track is asked about, what it can
// never hold back, and that a broken one holds the change instead of letting it through.
import type { SpendEffect } from '@erp/ads';
import type { Json, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdsAccountRow } from '../../../src/advertising/accounts/rows.ts';
import {
  askChecks,
  CLAIM_CHECKS,
  type ClaimCheck,
  ClaimCheckError,
  type ClaimCheckInput,
  type ClaimHold,
  isAsked,
} from '../../../src/advertising/changes/checks.ts';
import { type ChangeRow, moveChange, moveOne } from '../../../src/advertising/changes/journal.ts';
import { adsAlarm } from '../../../src/advertising/core/alarm.ts';
import { ACTION_KINDS } from '../../../src/advertising/ports.type-cases.ts';
import { put } from '../figures-setup.ts';
import { inTx, NOBODY, NOW, purgeAll, putAccount, tenant } from '../limits/setup.ts';

const EFFECTS: SpendEffect[] = ['raises', 'neither', 'lowers'];
const RUNNER = { kind: 'runner', day: '2027-02-10' };
const SAFETY = { kind: 'safety', cause: 'funds', at: NOW };

/** Which checks are asked when a change raises, does neither, and lowers. */
type Asked = readonly [raises: string, neither: string, lowers: string];
const HELD: Asked = ['raises all_but_lowering', 'all_but_lowering', ''];
const NEVER: Asked = ['', '', ''];
const TABLE: [string, Record<string, Json>, Asked][] = [
  ['create_campaign', {}, HELD],
  ['create_ad_group', {}, HELD],
  ['create_ad', {}, HELD],
  ['create_lead_form', {}, HELD],
  ['create_keywords', {}, HELD],
  ['add_negative_keywords', {}, HELD],
  ['set_status', { status: 'active' }, HELD],
  ['set_status', { status: 'paused' }, NEVER],
  ['set_status', { status: 'removed' }, NEVER],
  ['set_budget', { fromMinor: 1, toMinor: 2 }, HELD],
  ['set_end_day', { fromDay: null, toDay: '2027-03-01' }, HELD],
  ['set_bid', {}, HELD],
  ['set_account_cap', { moreMinor: 100 }, HELD],
];

const change = (action: Json, basis: Json = RUNNER) =>
  ({ id: newId(), account_id: newId(), action, basis }) as unknown as ChangeRow;

/** Every line of the table in which this rule asks otherwise. */
function wrongWith(rule: typeof isAsked): string[] {
  const wrong: string[] = [];
  for (const basis of [RUNNER, SAFETY]) {
    for (const [kind, more, expected] of TABLE) {
      for (const [n, effect] of EFFECTS.entries()) {
        const row = change({ kind, ...more }, basis);
        const asked = (['raises', 'all_but_lowering'] as const)
          .filter((asks) => rule(asks, { change: row, effect }))
          .join(' ');
        // Nothing the basis `safety` writes is given to anybody.
        if (asked !== (basis === SAFETY ? '' : expected[n])) {
          wrong.push([basis.kind, kind, ...Object.values(more).slice(0, 1), effect].join(' '));
        }
      }
    }
  }
  return wrong;
}

const noted = vi.fn();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(noted);
});
afterEach(() => {
  vi.restoreAllMocks();
  noted.mockReset();
});
afterAll(purgeAll);

describe('what a check is asked about', () => {
  it('has every kind of action in the table', () => {
    expect([...new Set(TABLE.map(([kind]) => kind))].sort()).toEqual(
      Object.keys(ACTION_KINDS).sort(),
    );
  });

  it('is what the table says, for every action with each effect', () => {
    expect(wrongWith(isAsked)).toEqual([]);
  });

  it('a raised cap that is not held and a lowered one that is would show', () => {
    const isCap = (row: ChangeRow) => (row.action as { kind: string }).kind === 'set_account_cap';
    expect(
      wrongWith((asks, at) => isAsked(asks, isCap(at.change) ? { ...at, effect: 'neither' } : at)),
    ).toEqual(['runner set_account_cap 100 raises', 'runner set_account_cap 100 lowers']);
    expect(
      wrongWith((asks, at) =>
        isAsked(
          asks,
          isCap(at.change) && at.effect === 'lowers' ? { ...at, effect: 'raises' } : at,
        ),
      ),
    ).toEqual(['runner set_account_cap 100 lowers']);
  });

  it('is asked on the strict side when the effect is none we know', () => {
    const at = { change: change({ kind: 'set_account_cap', moreMinor: 1 }), effect: null as never };
    expect([isAsked('raises', at), isAsked('all_but_lowering', at)]).toEqual([true, true]);
    const pause = change({ kind: 'set_status', status: 'paused' });
    expect(isAsked('raises', { change: pause, effect: null as never })).toBe(false);
  });
});

describe('askChecks', () => {
  const RAISE = change({ kind: 'set_budget', objectId: newId(), fromMinor: 1, toMinor: 2 });
  const PAUSE = change({ kind: 'set_status', status: 'paused' });
  const account = {} as AdsAccountRow;
  const tx = { tenantId: newId() } as TenantWriteTx;
  const waits: ClaimHold = { state: 'waiting', reason: 'funds', nextAt: NOW };
  const refuses: ClaimHold = { state: 'refused', code: 'too_many_places' };
  const check = (
    name: string,
    answer: (tx: TenantWriteTx) => unknown,
    asks: ClaimCheck['asks'] = 'raises',
  ) => {
    const asked = vi.fn(async (at: ClaimCheckInput) => answer(at.tx));
    return { name, asks, check: asked } as unknown as ClaimCheck & { check: typeof asked };
  };
  const ask = (
    checks: readonly ClaimCheck[] | undefined,
    { row = RAISE, effect = 'raises' }: { row?: ChangeRow; effect?: SpendEffect } = {},
  ) => askChecks({ tx, change: row, account, effect, now: NOW }, checks);

  it('has no check yet, and then holds nothing', async () => {
    expect(CLAIM_CHECKS).toEqual([]);
    expect(await ask(undefined)).toBeNull();
  });

  it('gives a check what the claim knows, and null is nothing against it', async () => {
    const one = check('one', () => null);
    expect(await ask([one])).toBeNull();
    expect(one.check.mock.calls).toEqual([
      [{ tx, change: RAISE, account, effect: 'raises', now: NOW }],
    ]);
  });

  it('of two that both hold the first answers, and the second is not asked', async () => {
    const [first, second] = [check('first', () => refuses), check('second', () => waits)];
    expect(await ask([first, second])).toEqual(refuses);
    expect(second.check).not.toHaveBeenCalled();
    expect(await ask([second, first])).toEqual(waits);
    // One that has nothing against it leaves the word to the next.
    expect(await ask([check('none', () => null), second])).toEqual(waits);
  });

  it('holds no pause and nothing that lowers, also when the check is broken', async () => {
    const all = check('all', () => refuses, 'all_but_lowering');
    const broken = check('broken', () => Promise.reject(new Error()), 'all_but_lowering');
    for (const at of [
      { row: PAUSE },
      { effect: 'lowers' },
      { row: { ...RAISE, basis: SAFETY } },
    ] as const) {
      expect(await ask([broken, all], at)).toBeNull();
    }
    expect(all.check).not.toHaveBeenCalled();
    expect(await ask([all], { effect: 'neither' })).toEqual(refuses);
  });

  const AGAIN = '2027-02-10T12:10:00.000Z';
  const failed: ClaimHold = { state: 'waiting', reason: 'check_failed', nextAt: AGAIN };
  it.each<[string, () => unknown]>([
    ['throws', () => Promise.reject(new Error('SECRET'))],
    ['answers undefined', () => undefined],
    ['answers true', () => true],
    ['answers a state that is none', () => ({ state: 'allowed' })],
    ['names a reason the journal does not know', () => ({ ...waits, reason: 'why' })],
    ['names no time', () => ({ ...waits, nextAt: 'later' })],
    ['refuses with a text', () => ({ state: 'refused', code: 'The platform said no' })],
  ])('one that %s ends the claim, and the next is not asked', async (_, answer) => {
    const next = check('next', () => null);
    await expect(ask([check('broken', answer), next])).rejects.toMatchObject({
      name: 'ClaimCheckError',
      hold: failed,
      at: { tenantId: tx.tenantId, accountId: RAISE.account_id, changeId: RAISE.id },
    });
    expect(next.check).not.toHaveBeenCalled();
    const ids = { tenantId: tx.tenantId, accountId: RAISE.account_id, changeId: RAISE.id };
    expect(noted.mock.calls).toEqual([
      [
        'ads.our_mistake',
        {
          where: 'claim_check',
          ...ids,
          code: 'broken',
          error: expect.stringMatching(/^(Type)?Error$/),
        },
      ],
    ]);
  });

  it.each<[string, (tx: TenantWriteTx) => unknown]>([
    ['throws', () => Promise.reject(new Error('SECRET'))],
    ['makes the database refuse', (on) => on.query('select 1 / 0')],
  ])('one that %s: the change waits and nothing of the claim stays', async (_, answer) => {
    const db = await tenant();
    const { id } = await put(db, 'ads_changes', {
      account_id: await putAccount(db),
      state: 'ready',
      action: { kind: 'set_budget', objectId: newId(), fromMinor: 1, toMinor: 2 },
    });
    const now = NOW;
    const base = { id: id as string, from: 'ready', by: 'system', now } as const;
    const read = async () => {
      const [row] = await db.read((on) =>
        on.query<ChangeRow>('select * from tenant.ads_changes where id = $1::uuid', [id]),
      );
      return row as ChangeRow;
    };
    const row = await read();
    // As the claim does it: judged and moved in one transaction, what a failed check asks for in the next.
    const claim = async (checks: readonly ClaimCheck[]) => {
      try {
        await inTx(db, async (on) => {
          await moveChange(on, { ...base, to: 'sending', set: {} });
          await askChecks({ tx: on, change: row, account, effect: 'raises', now }, checks);
        });
      } catch (error) {
        if (!(error instanceof ClaimCheckError)) throw error;
        const { reason, nextAt } = error.hold;
        const set = { wait_reason: reason, next_at: nextAt };
        await moveOne(db, NOBODY, { ...base, to: 'waiting', set });
        await adsAlarm('our_mistake', error.at);
      }
    };
    await claim([check('broken', answer)]);
    expect(await read()).toMatchObject({
      state: 'waiting',
      wait_reason: 'check_failed',
      next_at: new Date(AGAIN),
      attempt: 0,
    });
    // Counted once, by the claim after its commits and not by the check under its locks.
    const alarms = await withConn('migrator', 'platform', (c) =>
      c.query('select code, count from platform.ads_alarms where tenant_id = $1::uuid', [
        db.tenantId,
      ]),
    );
    expect(alarms).toEqual([{ code: 'our_mistake', count: 1 }]);
  });
});
