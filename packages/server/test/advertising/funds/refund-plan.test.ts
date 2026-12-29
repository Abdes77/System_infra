/** What is paid back, and from which invoice (Q41.520, Q41.521, contract sections 11 and 12). */

import { closeConnections } from '@erp/db/testing';
import * as fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { fundsActor } from '../../../src/advertising/funds/deps.ts';
import { splitLoss } from '../../../src/advertising/funds/loss.ts';
import {
  beginRefunds,
  type PaidRest,
  type PlannedRefund,
  planRefunds,
} from '../../../src/advertising/funds/refund.ts';
import type { Parts } from '../../../src/advertising/funds/types.ts';
import { type FundsRig, fundsRig, refundRows, stoppedTenant, withCall } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const parts = (mediaMinor = 0, feeMinor = 0, taxMinor = 0): Parts => ({
  mediaMinor,
  feeMinor,
  taxMinor,
});
/** An invoice paid on this day of December, with its rest and the part of it that failed. */
const rest = (day: string, of: Parts, failed = parts()): PaidRest => ({
  chargeId: `charge-${day}`,
  invoiceId: `in_${day}`,
  paidAt: `2026-12-${day}T12:00:00.000Z`,
  ...of,
  failed,
});
const note = (day: string, mediaMinor: number, feeMinor: number): PlannedRefund => ({
  chargeId: `charge-${day}`,
  via: 'credit_note',
  mediaMinor,
  feeMinor,
});
const again = (day: string, mediaMinor: number, feeMinor: number): PlannedRefund => ({
  ...note(day, mediaMinor, feeMinor),
  via: 'refund',
});

describe('refund plan', () => {
  const OLD = rest('01', parts(1_000, 150, 288));
  const NEW = rest('20', parts(400, 60, 115));

  it.each([
    [
      'all of both, whatever their order',
      1_400,
      [OLD, NEW],
      [note('20', 400, 60), note('01', 1_000, 150)],
    ],
    [
      'the newest whole, a part of the one before',
      900,
      [OLD, NEW],
      [note('20', 400, 60), note('01', 500, 75)],
    ],
    ['a part of the newest alone', 100, [NEW, OLD], [note('20', 100, 15)]],
    ['nothing left', 0, [OLD], []],
    ['nothing paid', 500, [], []],
    ['a gift of 600 stays', 2_000, [OLD, NEW], [note('20', 400, 60), note('01', 1_000, 150)]],
    ['nothing of an invoice whose media is gone', 500, [rest('01', parts(0, 3, 1))], []],
  ])('%s', (_, left, paid, planned) => {
    expect(planRefunds(left, paid, false)).toEqual(planned);
    expect(planRefunds(left, paid, true)).toEqual(planned);
  });

  it('the fee in proportion, half a unit up; all of it with all of the media', () => {
    const paid = [rest('01', parts(1_000, 7, 0))];
    expect(planRefunds(500, paid, false)).toEqual([note('01', 500, 4)]);
    expect(planRefunds(499, paid, false)).toEqual([note('01', 499, 3)]);
    // Rounded it would be 7 for 950 already.
    expect(planRefunds(999, paid, false)).toEqual([note('01', 999, 7)]);
    expect(planRefunds(1_000, paid, false)).toEqual([note('01', 1_000, 7)]);
  });

  it('two paid at the same moment: the one made later first', () => {
    const second = { ...OLD, chargeId: 'charge-02' };
    expect(planRefunds(1, [OLD, second], false)).toMatchObject([{ chargeId: 'charge-02' }]);
  });

  describe('what failed before', () => {
    const FAILED = rest('20', parts(400, 60, 115), parts(300, 45, 86));

    it('is left out, and sent by a refund with `retry`, after the credit note for the rest', () => {
      expect(planRefunds(1_400, [OLD, FAILED], false)).toEqual([
        note('20', 100, 15),
        note('01', 1_000, 150),
      ]);
      expect(planRefunds(1_400, [OLD, FAILED], true)).toEqual([
        note('20', 100, 15),
        again('20', 300, 45),
        note('01', 1_000, 150),
      ]);
    });

    it('what is left of the invoice is first what failed: no credit note pays that', () => {
      // Of the 400 only 200 are left: the others were spent, and are not credited.
      expect(planRefunds(200, [FAILED], true)).toEqual([again('20', 200, 30)]);
      expect(planRefunds(200, [FAILED], false)).toEqual([]);
      expect(planRefunds(350, [FAILED], true)).toEqual([note('20', 50, 8), again('20', 300, 45)]);
      expect(planRefunds(350, [FAILED], false)).toEqual([note('20', 50, 8)]);
      // Nor does an older invoice.
      expect(planRefunds(300, [OLD, FAILED], false)).toEqual([]);
    });

    it('of an older invoice it holds up no newer one', () => {
      const old = rest('01', parts(1_000, 150, 288), parts(1_000, 150, 288));
      expect(planRefunds(400, [old, NEW], false)).toEqual([note('20', 400, 60)]);
    });

    it('the whole rest failed: nothing without `retry`', () => {
      const all = rest('20', parts(400, 60, 115), parts(400, 60, 115));
      expect(planRefunds(400, [all], false)).toEqual([]);
      expect(planRefunds(400, [all], true)).toEqual([again('20', 400, 60)]);
    });
  });

  const amount = fc.integer({ min: 0, max: 5_000_000 });
  const rests = fc.array(
    fc
      .tuple(fc.nat({ max: 3 }), fc.tuple(amount, amount, amount), fc.nat({ max: 100 }))
      .map(([day, of, percent]) => {
        const failed = of.map((minor) => Math.floor((minor * percent) / 100));
        return { ...rest(`1${day}`, parts(...of), parts(...(failed as [number, number, number]))) };
      }),
    { maxLength: 6 },
  );

  it('never above any rest, nor above what is left; all of what can go back does', async () => {
    let refunds = 0;
    await fc.assert(
      fc.property(rests, fc.nat({ max: 12_000_000 }), fc.boolean(), (some, left, retry) => {
        const paid = some.map((one, i) => ({ ...one, chargeId: `charge-${i}` }));
        const planned = planRefunds(left, paid, retry);
        refunds += planned.length;
        const sum = (of: PlannedRefund[], part: 'mediaMinor' | 'feeMinor') =>
          of.reduce((all, one) => all + one[part], 0);
        for (const one of paid) {
          const mine = planned.filter(({ chargeId }) => chargeId === one.chargeId);
          expect(mine.length).toBeLessThanOrEqual(2);
          for (const part of ['mediaMinor', 'feeMinor'] as const) {
            const byNote = mine.filter(({ via }) => via === 'credit_note');
            const byRefund = mine.filter(({ via }) => via === 'refund');
            expect(sum(byNote, part)).toBeLessThanOrEqual(one[part] - one.failed[part]);
            expect(sum(byRefund, part)).toBeLessThanOrEqual(retry ? one.failed[part] : 0);
          }
        }
        for (const one of planned) {
          expect(one.mediaMinor).toBeGreaterThan(0);
          expect(one.feeMinor).toBeGreaterThanOrEqual(0);
        }
        const whole = paid.reduce((all, { mediaMinor }) => all + mediaMinor, 0);
        const all = planRefunds(left, paid, true);
        expect(sum(all, 'mediaMinor')).toBe(Math.min(left, whole));
        // Without `retry` it is the same plan, less what failed before.
        if (!retry) expect(planned).toEqual(all.filter(({ via }) => via === 'credit_note'));
      }),
      { seed: 41_520, numRuns: 300 },
    );
    expect(refunds).toBeGreaterThan(300);
  });

  describe('a refund refused at the preview', () => {
    let rig: FundsRig;
    beforeAll(async () => {
      rig = await fundsRig();
      setFundsAlarm(() => {});
    });
    afterAll(async () => {
      setFundsAlarm(null);
      await rig.close();
    });

    it('has no failed part: staff send it by a credit note', async () => {
      const { db } = await stoppedTenant(rig, [40_000]);
      const stripe = withCall(rig.stripe, 'creditNotes.preview', () =>
        Promise.reject(
          new rig.stripe.errors.StripeInvalidRequestError({
            type: 'invalid_request_error',
            message: 'no',
            statusCode: 400,
          } as never),
        ),
      );
      await beginRefunds(db, fundsActor(), 'stopped', { ...rig.deps(), stripe });
      expect(await refundRows(db)).toMatchObject([{ state: 'failed', refundMinor: 0 }]);
      await beginRefunds(db, fundsActor(), 'staff', rig.deps());
      expect((await refundRows(db)).slice(1)).toMatchObject([
        { via: 'credit_note', mediaMinor: 40_000, state: 'done' },
      ]);
    });
  });
});

describe('loss: split', () => {
  it.each([
    [parts(1_000, 150, 288), 1_438, parts(1_000, 150, 288)],
    [parts(1_000, 150, 288), 5_000, parts(1_000, 150, 288)],
    [parts(1_000, 150, 288), 1, parts(1, 0, 0)],
    // 100 / 1,438 of each: 69.54, 10.43 and the rest.
    [parts(1_000, 150, 288), 100, parts(70, 11, 19)],
    [parts(1_000, 150, 288), 0, parts()],
    [parts(1_000, 150, 288), -5, parts()],
    [parts(0, 0, 0), 5, parts()],
    [parts(0, 10, 10), 10, parts(0, 5, 5)],
    // The largest amounts: no rounding of floating point.
    [parts(9_000_000_000_000, 1, 1), 9_000_000_000_001, parts(9_000_000_000_000, 1, 0)],
  ])('%o less %i', (of, loss, split) => {
    expect(splitLoss(of, loss)).toEqual(split);
  });

  it('the parts add up, none is above its rest or below 0, media is never rounded down', async () => {
    const amount = fc.oneof(fc.nat({ max: 5 }), fc.nat({ max: 10_000_000 }));
    await fc.assert(
      fc.property(amount, amount, amount, fc.nat({ max: 30_000_000 }), (media, fee, tax, any) => {
        const whole = media + fee + tax;
        for (const loss of [any, whole === 0 ? 0 : any % whole]) {
          const of = splitLoss(parts(media, fee, tax), loss);
          const taken = Math.min(loss, whole);
          expect(of.mediaMinor + of.feeMinor + of.taxMinor).toBe(taken);
          expect(of.mediaMinor).toBeLessThanOrEqual(media);
          expect(of.feeMinor).toBeLessThanOrEqual(fee);
          expect(of.taxMinor).toBeLessThanOrEqual(tax);
          expect(Math.min(of.mediaMinor, of.feeMinor, of.taxMinor)).toBeGreaterThanOrEqual(0);
          expect(of.mediaMinor * whole).toBeGreaterThanOrEqual(taken * media);
        }
      }),
      { seed: 41_521, numRuns: 300 },
    );
  });
});
