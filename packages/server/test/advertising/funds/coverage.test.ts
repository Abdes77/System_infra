/** The last month that is paid (Q41.529, contract section 17.3). */
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import {
  applyPaid,
  type ChargeRow,
  type NewCharge,
  saveCharge,
} from '../../../src/advertising/funds/charges.ts';
import { paidThrough } from '../../../src/advertising/funds/coverage.ts';
import { windDown } from '../../../src/advertising/funds/stop.ts';
import type { LedgerKind } from '../../../src/advertising/funds/types.ts';
import { change, dueCharge, fund } from './support.ts';

const DEC_10 = '2026-12-10T12:00:00Z';
const DEC_27 = '2026-12-27T12:00:00Z';
const DEC_28 = '2026-12-28T12:00:00Z';
const DEC_29 = '2026-12-29T12:00:00Z';
const JAN_5 = '2027-01-05T12:00:00Z';
const JANUARY = { month: '2027-01', throughMonth: '2027-01' };

const newDb = async (): Promise<TenantDb> => getTenantDb((await createTestTenant()).tenantId);
const through = (db: TenantDb, at: string) => db.read((tx) => paidThrough(tx, new Date(at)));

const make = (db: TenantDb, at: string, more: Partial<NewCharge> = {}) =>
  dueCharge({ db, currency: 'EUR' }, new Date(at), more);
const book = (db: TenantDb, kind: LedgerKind, mediaMinor: number, chargeId: string | null = null) =>
  change(db, (tx) =>
    bookEntry(tx, {
      sourceKey: `${kind}:${newId()}`,
      kind,
      mediaMinor,
      feeMinor: 0,
      taxMinor: 0,
      currency: 'EUR',
      accountId: null,
      day: null,
      chargeId,
      note: null,
    }),
  );
/** The charge is paid: its money comes in and it takes effect. */
async function pay(db: TenantDb, charge: ChargeRow, at: string): Promise<void> {
  await book(db, 'received', charge.mediaMinor, charge.id);
  await change(db, (tx) => applyPaid(tx, charge, new Date(at)));
}
const paid = async (db: TenantDb, at: string, more: Partial<NewCharge> = {}) => {
  const charge = await make(db, at, more);
  await pay(db, charge, at);
  return charge;
};
const makeVoid = (db: TenantDb, { id }: ChargeRow) =>
  change(db, (tx) => saveCharge(tx, id, { state: 'void', nextAt: null }));
const stop = (db: TenantDb, at: string) => change(db, (tx) => windDown(tx, new Date(at), 7));

describe('funds readers: paidThrough', () => {
  it('nothing: no funding row, one without a budget, a first charge that is not paid', async () => {
    const db = await newDb();
    expect(await through(db, DEC_10)).toBeNull();
    await fund(db, { currency: 'EUR', renew: true });
    expect(await through(db, DEC_10)).toBeNull();
    await make(db, DEC_10);
    expect(await through(db, DEC_10)).toBeNull();
  });

  it('first: its month, or two; and the paid month stays the last when it is over', async () => {
    const one = await newDb();
    await paid(one, DEC_10);
    expect(await through(one, DEC_10)).toBe('2026-12');
    expect(await through(one, JAN_5)).toBe('2026-12');
    const two = await newDb();
    await paid(two, DEC_28, { throughMonth: '2027-01' });
    expect(await through(two, DEC_28)).toBe('2027-01');
  });

  it('a renewal moves it on once it is paid', async () => {
    const db = await newDb();
    await paid(db, DEC_10);
    const renewal = await make(db, DEC_27, { purpose: 'renewal', ...JANUARY });
    expect(await through(db, DEC_27)).toBe('2026-12');
    expect(await through(db, JAN_5)).toBe('2026-12');
    await pay(db, renewal, JAN_5);
    expect(await through(db, JAN_5)).toBe('2027-01');
  });

  it('a renewal of a higher budget, paid ahead, counts before and after its month begins', async () => {
    const db = await newDb();
    await paid(db, DEC_10);
    await paid(db, DEC_27, { purpose: 'renewal', ...JANUARY, budgetMinor: 300_000 });
    expect(await through(db, DEC_27)).toBe('2027-01');
    expect(await through(db, JAN_5)).toBe('2027-01');
  });

  it('a renewal of 0 counts: what was left pays the month', async () => {
    const db = await newDb();
    await paid(db, DEC_10);
    await make(db, DEC_27, { purpose: 'renewal', ...JANUARY, mediaMinor: 0 });
    expect(await through(db, DEC_27)).toBe('2027-01');
  });

  it('a raise counts, also one of 0', async () => {
    for (const mediaMinor of [50_000, 0]) {
      const db = await newDb();
      await paid(db, DEC_10);
      const raise = { purpose: 'raise', throughMonth: '2027-01', mediaMinor } as const;
      const charge = await make(db, DEC_28, raise);
      if (mediaMinor > 0) await pay(db, charge, DEC_28);
      expect(await through(db, DEC_28), `${mediaMinor}`).toBe('2027-01');
    }
  });

  it('a void first counts when its money came in, and only then', async () => {
    const db = await newDb();
    const first = await make(db, DEC_28, { throughMonth: '2027-01' });
    await makeVoid(db, first);
    await fund(db, { budgetMinor: 100_000 });
    // Money of another charge says nothing about this one.
    await book(db, 'received', 5, newId());
    expect(await through(db, DEC_28)).toBeNull();
    await book(db, 'received', first.mediaMinor, first.id);
    expect(await through(db, DEC_28)).toBe('2027-01');
  });

  it('a void renewal does not, also when it was paid', async () => {
    const db = await newDb();
    await paid(db, DEC_10);
    const renewal = await make(db, DEC_27, { purpose: 'renewal', ...JANUARY });
    await makeVoid(db, renewal);
    await book(db, 'received', renewal.mediaMinor, renewal.id);
    expect(await through(db, DEC_27)).toBe('2026-12');
  });

  it('a stop ends it; a new start counts once it is paid, without what was paid before', async () => {
    const db = await newDb();
    await paid(db, DEC_10);
    await paid(db, DEC_27, { purpose: 'renewal', ...JANUARY });
    expect(await through(db, DEC_27)).toBe('2027-01');
    await stop(db, DEC_28);
    expect(await through(db, DEC_28)).toBeNull();
    const again = await make(db, DEC_29);
    expect(await through(db, DEC_29)).toBeNull();
    await pay(db, again, DEC_29);
    expect(await through(db, DEC_29)).toBe('2026-12');
  });

  it('only money put in by staff and no charge: the present month', async () => {
    const db = await newDb();
    await book(db, 'adjusted', 1_000);
    expect(await through(db, DEC_10)).toBe('2026-12');
    expect(await through(db, JAN_5)).toBe('2027-01');
    // What lead finding used changes no month; money that staff took out again is none.
    await book(db, 'shared', -400);
    expect(await through(db, JAN_5)).toBe('2027-01');
    // With a charge it is the charge that counts, and this one is not paid.
    const charged = await newDb();
    await book(charged, 'adjusted', 1_000);
    await make(charged, DEC_10);
    expect(await through(charged, DEC_10)).toBeNull();
    const takenOut = await newDb();
    await book(takenOut, 'adjusted', 1_000);
    await book(takenOut, 'adjusted', -1_000);
    expect(await through(takenOut, DEC_10)).toBeNull();
  });
});
