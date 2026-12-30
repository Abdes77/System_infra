/** Whether spending of a tenant may still be booked (contract section 13). */
import { getTenantDb } from '@erp/db';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import * as fc from 'fast-check';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { addDays, dayOf } from '../../../src/advertising/funds/amounts.ts';
import { bookEntry } from '../../../src/advertising/funds/book.ts';
import {
  bookSpend,
  isSpendOpen,
  type LastDay,
  lastDayOfStop,
  lastDays,
  type SpendFacts,
  spendOpen,
} from '../../../src/advertising/funds/spend.ts';
import type { LedgerEntry, LedgerKind } from '../../../src/advertising/funds/types.ts';
import { change, fund } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY_MS = 86_400_000;
const STOP = new Date('2026-12-10T12:00:00Z');
/** The latest day it was anywhere at the stop: 02:00 on the 11th where clocks are 14 hours ahead. */
const STOP_DAY = '2026-12-11';
const after = (days: number, ms = 0) => new Date(STOP.getTime() + days * DAY_MS + ms);
/** Accounts `act_1`, `act_2`, … with these last days. */
const accounts = (...days: string[]): LastDay[] =>
  days.map((day, i) => ({ accountId: `act_${i + 1}`, day }));
const stopped = (days: LastDay[] = [], more: Partial<SpendFacts> = {}): SpendFacts => ({
  stoppedAt: STOP,
  everReceived: true,
  lastDays: days,
  ...more,
});

describe('spending open', () => {
  it('as long as the tenant is not stopped', () => {
    expect(spendOpen(stopped(accounts(STOP_DAY), { stoppedAt: null }), after(400))).toBe(true);
  });

  it('for 7 days after the stop, whatever is booked', () => {
    for (const days of [[], accounts(STOP_DAY)]) {
      expect(spendOpen(stopped(days), after(6))).toBe(true);
      expect(spendOpen(stopped(days), after(7, -1))).toBe(true);
      expect(spendOpen(stopped(days), after(7))).toBe(false);
    }
  });

  it('while an account is booked only to the day before the last one of the stop', () => {
    expect(spendOpen(stopped(accounts('2026-12-10')), after(8))).toBe(true);
    expect(spendOpen(stopped(accounts('2026-12-12')), after(8))).toBe(false);
  });

  /** The day it is at a moment in a zone of the world. */
  const localDay = (at: Date, timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(at);
  it.each([
    // Stopped at 23:00 UTC: the account in Tokyo has been spending on the 11th for 8 hours.
    ['ahead of UTC', 'Asia/Tokyo', '2026-12-10T23:00:00Z', '2026-12-11'],
    ['farthest ahead', 'Pacific/Kiritimati', '2026-12-10T10:00:00Z', '2026-12-11'],
    // Stopped at 03:00 UTC: in Los Angeles it is still the 9th.
    ['behind UTC', 'America/Los_Angeles', '2026-12-10T03:00:00Z', '2026-12-09'],
    ['farthest behind', 'Etc/GMT+12', '2026-12-10T11:59:00Z', '2026-12-09'],
  ])('until the own day of the stop is booked of an account %s (%s)', (_, zone, at, ownDay) => {
    const stoppedAt = new Date(at);
    const later = new Date(stoppedAt.getTime() + 8 * DAY_MS);
    expect(localDay(stoppedAt, zone)).toBe(ownDay);
    const isOpen = (day: string) => spendOpen(stopped(accounts(day), { stoppedAt }), later);
    expect(isOpen(addDays(ownDay, -1))).toBe(true);
    // What is waited for is never before the own day of the stop, and at most two days after it.
    expect(lastDayOfStop(stoppedAt) >= ownDay).toBe(true);
    expect(lastDayOfStop(stoppedAt) <= addDays(ownDay, 2)).toBe(true);
    expect(isOpen(lastDayOfStop(stoppedAt))).toBe(false);
    // And that day is over in every zone long before the 7 days are.
    expect(localDay(later, 'Etc/GMT+12') > lastDayOfStop(stoppedAt)).toBe(true);
  });

  it('while one of two accounts is behind', () => {
    expect(spendOpen(stopped(accounts(STOP_DAY, '2026-12-08')), after(8))).toBe(true);
    expect(spendOpen(stopped(accounts('2026-12-08', STOP_DAY)), after(8))).toBe(true);
    expect(spendOpen(stopped(accounts(STOP_DAY, STOP_DAY)), after(8))).toBe(false);
  });

  it('an account that is silent for more than 35 days is not waited for', () => {
    const now = after(8);
    expect(spendOpen(stopped(accounts(addDays(dayOf(now), -35))), now)).toBe(true);
    expect(spendOpen(stopped(accounts(addDays(dayOf(now), -36))), now)).toBe(false);
  });

  it('is over 35 days after the stop, also with the UTC day of the stop as the last booked one', () => {
    const facts = stopped(accounts('2026-12-10'));
    expect(spendOpen(facts, after(35, -1))).toBe(true);
    expect(spendOpen(facts, after(35))).toBe(false);
  });

  it('never when no money was received', () => {
    for (const stoppedAt of [null, STOP]) {
      const facts = stopped(accounts('2026-12-08'), { stoppedAt, everReceived: false });
      expect(spendOpen(facts, after(1))).toBe(false);
    }
  });

  it('for a stopped tenant it is over within 35 days, and does not begin again', async () => {
    const moment = fc.date({
      min: new Date('2026-01-01T00:00:00Z'),
      max: new Date('2027-12-31T23:59:59Z'),
      noInvalidDate: true,
    });
    const facts = fc
      .tuple(moment, fc.array(fc.integer({ min: -60, max: 40 }), { maxLength: 4 }), fc.boolean())
      .map(([stoppedAt, offsets, everReceived]) => ({
        stoppedAt,
        everReceived,
        lastDays: accounts(...offsets.map((days) => addDays(dayOf(stoppedAt), days))),
      }));
    const ms = fc.integer({ min: 0, max: 100 * DAY_MS });
    await fc.assert(
      fc.property(facts, ms, ms, (given, a, b) => {
        const open = (later: number) =>
          spendOpen(given, new Date(given.stoppedAt.getTime() + later));
        expect(open(35 * DAY_MS + a)).toBe(false);
        // Nothing booked in between: closed once is closed for good.
        if (!open(Math.min(a, b))) expect(open(Math.max(a, b))).toBe(false);
      }),
      { numRuns: 1_000 },
    );
  });

  describe('by the ledger', () => {
    const newDb = async () => getTenantDb((await createTestTenant()).tenantId);
    type Db = Awaited<ReturnType<typeof newDb>>;
    const book = (db: Db, kind: LedgerKind, mediaMinor: number, more: Partial<LedgerEntry> = {}) =>
      change(db, (tx) =>
        bookEntry(tx, {
          sourceKey: `${kind}:1`,
          kind,
          mediaMinor,
          feeMinor: 0,
          taxMinor: 0,
          currency: 'EUR',
          accountId: null,
          day: null,
          chargeId: null,
          note: null,
          ...more,
        }),
      );
    const spent = (db: Db, accountId: string, day: string, spendMinor: number) =>
      change(db, (tx) => bookSpend(tx, { accountId, day, spendMinor, currency: 'EUR' }));

    it('the last day of each account, 0 and a correction included; what lead finding used is none', async () => {
      const db = await newDb();
      const read = () => db.read((tx) => lastDays(tx, STOP));
      expect(await read()).toEqual([]);
      await spent(db, 'act_1', '2026-12-08', 100);
      await spent(db, 'act_1', '2026-12-09', 0);
      await spent(db, 'act_1', '2026-12-07', 50);
      await spent(db, 'act_2', '2026-12-05', 70);
      await spent(db, 'act_2', '2026-12-05', 60);
      await spent(db, 'act_old', '2026-11-04', 10);
      await book(db, 'shared', -30, { day: STOP_DAY });
      expect(await read()).toEqual([
        { accountId: 'act_1', day: '2026-12-09' },
        { accountId: 'act_2', day: '2026-12-05' },
      ]);
    });

    it('open until 0 is booked for the day of the stop; money of staff alone waits for nothing', async () => {
      const db = await newDb();
      const isOpen = () => db.read((tx) => isSpendOpen(tx, after(8)));
      await fund(db, { stoppedAt: STOP });
      await spent(db, 'act_1', '2026-12-09', 100);
      await book(db, 'adjusted', 5_000);
      expect(await isOpen()).toBe(false);
      await book(db, 'received', 10_000, { chargeId: db.tenantId });
      expect(await isOpen()).toBe(true);
      await spent(db, 'act_1', STOP_DAY, 0);
      expect(await isOpen()).toBe(false);
    });
  });
});
