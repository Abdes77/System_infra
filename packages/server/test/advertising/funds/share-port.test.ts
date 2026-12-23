/** The port of lead finding and the helpers that call it (Q41.529, contract section 17.2). */
import { readFileSync } from 'node:fs';
import { getTenantDb, platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { bookEntry, lockFunding } from '../../../src/advertising/funds/book.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import {
  hasFinderKey,
  hasShare,
  settleShare,
  shareMonths,
  shareView,
} from '../../../src/advertising/funds/share.ts';
import type { LedgerEntry } from '../../../src/advertising/funds/types.ts';
import {
  type BudgetSharePort,
  budgetShare,
  registerBudgetShare,
} from '../../../src/advertising/share-port.ts';
import { change, ledgerRows } from './support.ts';

const NOW = new Date('2026-12-27T12:00:00Z');

const newDb = async (): Promise<TenantDb> => getTenantDb((await createTestTenant()).tenantId);
/** Runs `work` as the callers of the port do: in a change that holds `ads_funding`. */
const locked = <T>(db: TenantDb, work: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  change(db, async (tx) => {
    await lockFunding(tx);
    return work(tx);
  });

const used = (n: number, mediaMinor: number): LedgerEntry => ({
  sourceKey: `finder:2026-12-27:${n}`,
  kind: 'shared',
  mediaMinor,
  feeMinor: 0,
  taxMinor: 0,
  currency: 'EUR',
  accountId: null,
  day: '2026-12-27',
  chargeId: null,
  note: null,
});

/** The port as part 39 sent it, with its comments. */
const BLOCK = `export interface BudgetSharePort {
  /**
   * After the locks on ads_settings, ads_months, ads_funding. months: every UTC month, 'YYYY-MM', that this month or the
   * next month of any account of the tenant can touch in its own zone: three for one account away from UTC, four when a tenant has accounts on
   * both sides of it. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /** Books what is used and closes what can be closed. 'open': something is still under way, ask again. */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
}
`;
const SENTENCES = [
  "The caller holds the row lock on `ads_funding`; TADS's callers took `ads_settings` and `ads_months` before it. `view` and `settle` lock nothing but `finder_shares` and finder tables after it, and call nothing that locks.",
  '`view` reads only; only `settle` writes, and its caller holds `ads_funding` for update.',
];

describe('share port: word for word', () => {
  const file = readFileSync(
    new URL('../../../src/advertising/share-port.ts', import.meta.url),
    'utf8',
  );

  it('the block of part 39', () => {
    expect(file).toContain(BLOCK);
    expect(file).toContain('export function registerBudgetShare(port: BudgetSharePort): void {');
    expect(file).toContain('export function budgetShare(): BudgetSharePort | null {');
  });

  it('the two sentences in the comment at the head', () => {
    const head = file.slice(0, file.indexOf('*/')).replace(/[\s*]+/g, ' ');
    expect(head).toContain(SENTENCES.join(' '));
  });
});

// A port cannot be taken away again, so these cases stand before those that register one.
describe('share port: nothing registered', () => {
  /** The platform with these keys for every tenant; null: there is no such tenant. */
  const withRuntime = (runtime: object | null): Pick<FundsDeps, 'platform'> => ({
    platform: Object.assign(Object.create(platformApi()), { tenant_runtime: async () => runtime }),
  });

  it('the share is 0 and 0, without a query', async () => {
    expect(budgetShare()).toBeNull();
    const query = () => Promise.reject(new Error('a query was made'));
    const tx = { tenantId: newId(), query } as unknown as TenantWriteTx;
    expect(await shareView(tx, NOW)).toEqual({ claimedMinor: 0, openMinor: 0 });
  });

  it('settled, and no share, while neither a row nor the key says otherwise', async () => {
    const db = await newDb();
    const other = await newDb();
    // A row of another kind, and a `shared` row of another tenant.
    const adjusted: LedgerEntry = { ...used(1, 500), sourceKey: 'adjust:1', kind: 'adjusted' };
    await locked(db, (tx) => bookEntry(tx, adjusted));
    await locked(other, (tx) => bookEntry(tx, used(1, -5)));
    expect(await locked(db, (tx) => settleShare(tx, false))).toBe('settled');
    expect(await db.read((tx) => hasShare(tx, false))).toBe(false);
  });

  it.each([
    ['a row of 5', -5],
    ['a row of 0', 0],
  ])('open with a shared row in the ledger: %s', async (_what, mediaMinor) => {
    const db = await newDb();
    await locked(db, (tx) => bookEntry(tx, used(1, mediaMinor)));
    expect(await locked(db, (tx) => settleShare(tx, false))).toBe('open');
    expect(await db.read((tx) => hasShare(tx, false))).toBe(true);
  });

  it('open with the key and no row', async () => {
    const db = await newDb();
    const deps = withRuntime({ status: 'active', features: ['core', 'finder.core'] });
    const hasKey = await hasFinderKey(db.tenantId, deps);
    expect(hasKey).toBe(true);
    expect(await locked(db, (tx) => settleShare(tx, hasKey))).toBe('open');
    expect(await db.read((tx) => hasShare(tx, hasKey))).toBe(true);
  });

  it('the key: also of a closed tenant; not of one without it, nor of one that does not exist', async () => {
    const closed = { status: 'closed', features: ['finder.core'] };
    expect(await hasFinderKey(newId(), withRuntime(closed))).toBe(true);
    const others = { status: 'active', features: ['core', 'advertising.funds', 'finder.core.x'] };
    expect(await hasFinderKey(newId(), withRuntime(others))).toBe(false);
    expect(await hasFinderKey(newId(), withRuntime(null))).toBe(false);
    // The platform itself: a tenant of today, and an id nobody has.
    expect(await hasFinderKey((await newDb()).tenantId)).toBe(false);
    expect(await hasFinderKey(newId())).toBe(false);
  });
});

describe('share port: registered', () => {
  type View = Awaited<ReturnType<BudgetSharePort['view']>>;
  const NOTHING: View = { claimedMinor: 0, openMinor: 0 };
  /** Registers a port with these answers. */
  function register(port: Partial<BudgetSharePort>): void {
    registerBudgetShare({ view: async () => NOTHING, settle: async () => 'settled', ...port });
  }

  it('open is asked with this and the next month, the claim with this month alone', async () => {
    const claims: Record<string, number> = { '2026-12': 40_000, '2027-01': 90_000 };
    const open: Record<string, number> = { '2026-12': 30_000, '2027-01': 7_000 };
    const asked: string[][] = [];
    const given: TenantWriteTx[] = [];
    register({
      view: async (tx, months) => {
        given.push(tx);
        asked.push(months);
        return {
          claimedMinor: Math.max(...months.map((month) => claims[month] ?? 0)),
          openMinor: months.reduce((sum, month) => sum + (open[month] ?? 0), 0),
        };
      },
    });
    await locked(await newDb(), async (tx) => {
      // The claim of January is higher and moves nothing in December.
      expect(await shareView(tx, NOW)).toEqual({ claimedMinor: 40_000, openMinor: 37_000 });
      expect(given.every((one) => one === tx)).toBe(true);
    });
    expect(asked).toHaveLength(2);
    expect(asked).toEqual(expect.arrayContaining([['2026-12'], ['2026-12', '2027-01']]));
  });

  it('the months at the turn of a year are those of UTC', () => {
    expect(shareMonths(new Date('2026-12-31T23:59:59.999Z'))).toEqual(['2026-12', '2027-01']);
    expect(shareMonths(new Date('2027-01-01T00:00:00Z'))).toEqual(['2027-01', '2027-02']);
    // 31 January: the next month is February, not March.
    expect(shareMonths(new Date('2027-01-31T12:00:00Z'))).toEqual(['2027-01', '2027-02']);
  });

  it('the answer of the port counts, whatever the ledger and the key say', async () => {
    const db = await newDb();
    register({ settle: async () => 'settled' });
    await locked(db, (tx) => bookEntry(tx, used(1, -5)));
    expect(await locked(db, (tx) => settleShare(tx, true))).toBe('settled');
    register({ settle: async () => 'open' });
    const empty = await newDb();
    expect(await locked(empty, (tx) => settleShare(tx, false))).toBe('open');
    expect(await empty.read((tx) => hasShare(tx, false))).toBe(true);
  });

  it('an answer that is no amount throws, in either member and for either question', async () => {
    const db = await newDb();
    const view = () => locked(db, (tx) => shareView(tx, NOW));
    const bad = [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '5', null, undefined];
    for (const member of ['claimedMinor', 'openMinor']) {
      for (const minor of bad) {
        for (const count of [1, 2]) {
          const answer = { ...NOTHING, [member]: minor } as View;
          register({ view: async (_tx, months) => (months.length === count ? answer : NOTHING) });
          await expect(view(), `${member} ${minor}`).rejects.toThrow(`${member} of the budget`);
        }
      }
    }
    register({ view: async () => undefined as unknown as View });
    await expect(view()).rejects.toThrow('is no amount');
    register({
      view: async () => ({ claimedMinor: Number.MAX_SAFE_INTEGER, openMinor: 0 }),
    });
    expect(await view()).toEqual({ claimedMinor: Number.MAX_SAFE_INTEGER, openMinor: 0 });
  });

  it('settle that answers neither word throws: nobody may take it for settled', async () => {
    const db = await newDb();
    register({ settle: async () => undefined as unknown as 'settled' });
    await expect(locked(db, (tx) => settleShare(tx, false))).rejects.toThrow('neither settled');
  });

  it('the second registration replaces the first', async () => {
    const port = (openMinor: number): BudgetSharePort => ({
      view: async () => ({ claimedMinor: 0, openMinor }),
      settle: async () => 'settled',
    });
    const [first, second] = [port(1), port(2)];
    registerBudgetShare(first);
    expect(budgetShare()).toBe(first);
    registerBudgetShare(second);
    expect(budgetShare()).toBe(second);
    expect(await locked(await newDb(), (tx) => shareView(tx, NOW))).toMatchObject({ openMinor: 2 });
  });

  it('what settle books is kept or undone with the transaction of the caller', async () => {
    const db = await newDb();
    register({
      settle: async (tx) => {
        await bookEntry(tx, used(1, -5));
        return 'open';
      },
    });
    const failed = locked(db, async (tx) => {
      await settleShare(tx, false);
      expect(await tx.query('select 1 from tenant.ads_funds')).not.toEqual([]);
      throw new Error('the caller failed');
    });
    await expect(failed).rejects.toThrow('the caller failed');
    expect(await ledgerRows(db)).toEqual([]);

    // Twice, as after a crash behind the commit: the key is booked once.
    for (const _ of [1, 2]) {
      expect(await locked(db, (tx) => settleShare(tx, false))).toBe('open');
      expect((await ledgerRows(db)).map(([kind, key]) => [kind, key])).toEqual([
        ['shared', 'finder:2026-12-27:1'],
        ['absorbed', 'absorbed:finder:2026-12-27:1'],
      ]);
    }
  });
});
