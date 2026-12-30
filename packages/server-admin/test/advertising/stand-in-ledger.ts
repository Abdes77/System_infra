// The comparison of the platforms' invoices without a real ledger (TADMS25b): a stand-in for what the
// platforms' figures, the customers' ledgers and the expected fees say, and the cases that any source
// must pass. Track TADM2 calls `comparisonCases` with a world on the real figures and the real ledger.
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import type { ManagedPlatform } from '@erp/server';
import { describe, expect, it } from 'vitest';
import type { InvoiceLine, InvoicePlace, InvoiceSource } from '../../src/advertising/invoices.ts';
import { compareInvoices } from '../../src/advertising/invoices.ts';

/** What is true of one account in one month; what is not given is 0, complete, in EUR and known. */
export interface Month {
  /** What the platform's figures say; null: nothing. */
  counted?: number | null;
  complete?: boolean;
  countedCurrency?: string;
  /** What the customer's ledger holds; null: it has none. */
  booked?: number | null;
  bookedCurrency?: string;
  /** The fee to be expected, lowest and highest; null: not known. */
  fee?: readonly [number, number] | null;
}

export interface ComparisonWorld {
  source: InvoiceSource;
  /** Gives the customer an account with this id at the platform; our id of it. */
  account(at: { tenantId: string; platform: ManagedPlatform; externalId: string }): Promise<string>;
  /** Makes `month` true of the account. */
  tell(at: InvoicePlace, month: Month): Promise<void>;
}

export interface StandInLedger extends ComparisonWorld {
  /** Every booking, as text: the comparison must leave it as it is. */
  bookings(): string;
  /** What the source was asked, in order. */
  asked: { what: string; at: Record<string, unknown> }[];
}

const keyOf = (at: InvoicePlace) =>
  [at.tenantId, at.accountId, at.platform, at.month].map((part) => part ?? '-').join('/');

export function standInLedger(): StandInLedger {
  const accounts = new Map<string, string>();
  const bookings = new Map<string, Month>();
  const asked: StandInLedger['asked'] = [];
  const read = (what: string, at: InvoicePlace): Month | null => {
    asked.push({ what, at: { ...at } });
    return bookings.get(keyOf(at)) ?? null;
  };
  return {
    asked,
    bookings: () => JSON.stringify([...bookings]),
    async account({ tenantId, platform, externalId }) {
      const accountId = newId();
      accounts.set(`${tenantId}/${platform}/${externalId}`, accountId);
      return accountId;
    },
    async tell(at, month) {
      bookings.set(keyOf(at), month);
    },
    source: {
      async accountOf(at) {
        asked.push({ what: 'account', at: { ...at } });
        return accounts.get(`${at.tenantId}/${at.platform}/${at.externalId}`) ?? null;
      },
      async countedOf(at) {
        const month = read('counted', at);
        if (month === null || month.counted === null) return null;
        const { counted = 0, countedCurrency = 'EUR', complete = true } = month;
        return { minor: counted, currency: countedCurrency, complete };
      },
      async ledgerOf(at) {
        const month = read('ledger', at);
        if (month === null || month.booked === null) return null;
        return { minor: month.booked ?? 0, currency: month.bookedCurrency ?? 'EUR' };
      },
      async expectedOf(at) {
        const month = read('expected', at);
        if (month === null || month.fee === null) return null;
        const [lowMinor, highMinor] = month.fee ?? [0, 0];
        return { lowMinor, highMinor };
      },
    },
  };
}

export type Sql = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export const STAFF = newId();
export const NOW = '2027-03-05T10:00:00.000Z';
export const FEB = '2027-02';

export interface Account {
  tenantId: string;
  accountId: string;
  platform: ManagedPlatform;
  externalId: string;
}

let last = 7_000_000_000;
/** An id that no other account of the run has. */
export const nextId = (): string => String(++last);

/** An account at the platform with its place, of a new customer or of `tenantId`. */
export async function openAccount(
  sql: Sql,
  world: ComparisonWorld,
  over: Partial<Omit<Account, 'accountId'>> & { state?: 'used' | 'freed' } = {},
): Promise<Account> {
  const tenantId = over.tenantId ?? (await createTestTenant()).tenantId;
  const { platform = 'google', externalId = nextId(), state = 'used' } = over;
  await sql(
    `insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at, taken_at,
                                     freed_at, closed_at, external_id)
     values ($1::uuid, $2, $3::uuid, $4, $5::timestamptz, $5::timestamptz, $5::timestamptz,
             case when $4 = 'freed' then $5::timestamptz end,
             case when $4 = 'freed' then $5::timestamptz end, $6)`,
    [newId(), platform, tenantId, state, '2027-01-01T00:00:00.000Z', externalId],
  );
  const accountId = await world.account({ tenantId, platform, externalId });
  return { tenantId, accountId, platform, externalId };
}

/** 100.00 and no more; what a case changes. */
export const lineOf = (account: { externalId: string }, over: Partial<InvoiceLine> = {}) => ({
  externalId: account.externalId,
  invoicedMinor: 10_000,
  surchargeMinor: null,
  taxMinor: 0,
  currency: 'EUR',
  version: null,
  ...over,
});

/** The line as the table holds it, without its keys; undefined: there is none. */
export async function storedLine(
  sql: Sql,
  account: Pick<Account, 'platform' | 'externalId'>,
  month = FEB,
) {
  const [row] = await sql(
    `select tenant_id::text, account_id::text, invoiced_minor::float8 as invoiced,
            surcharge_minor::float8 as surcharge, tax_minor::float8 as tax, currency,
            counted_minor::float8 as counted, ledger_minor::float8 as ledger,
            unexplained_minor::float8 as unexplained, why, ok, compared_at, set_by::text,
            accepted_by::text, accepted_at, accepted_note, version
       from platform.ads_invoice_lines
      where platform = $1 and external_id = $2 and month = $3`,
    [account.platform, account.externalId, month],
  );
  return row;
}

/** The tasks of the account, the oldest first. */
export const tasksOf = (sql: Sql, account: Pick<Account, 'platform' | 'externalId'>) =>
  sql(
    `select tenant_id::text, params, state, count from platform.ads_tasks
      where platform = $1 and subject = $2 and code = 'invoice_mismatch' order by opened_at, id`,
    [account.platform, account.externalId],
  );

interface Case {
  says?: Month;
  line?: Partial<InvoiceLine>;
  why: string[];
  /** What is stored beside the line itself; 10000 and 10000 with 0 unexplained unless given. */
  stored?: { counted?: number | null; ledger?: number | null; unexplained?: number | null };
}
const BOTH = { counted: 10_000, booked: 10_000 } as const;

/** Each case is one account and one month; `BOTH` is counted and booked unless `says` changes it. */
const CASES: Record<string, Case> = {
  'fits to the unit': { why: [] },
  'fits at 1 %': { line: { invoicedMinor: 10_100 }, why: [], stored: { unexplained: 100 } },
  'one unit more than 1 %': {
    line: { invoicedMinor: 10_101 },
    why: ['more'],
    stored: { unexplained: 101 },
  },
  'less than was counted': {
    line: { invoicedMinor: 9_000 },
    why: ['less'],
    stored: { unexplained: -1_000 },
  },
  'a fee that is named and expected': {
    says: { fee: [500, 500] },
    line: { invoicedMinor: 10_500, surchargeMinor: 500 },
    why: [],
  },
  'a fee that is expected and not named': {
    says: { fee: [500, 500] },
    line: { invoicedMinor: 10_500 },
    why: [],
  },
  'a fee that nobody expected': {
    line: { invoicedMinor: 10_500, surchargeMinor: 500 },
    why: ['surcharge_unexpected'],
  },
  'a fee of which nothing is known': {
    says: { fee: null },
    line: { invoicedMinor: 10_500, surchargeMinor: 500 },
    why: ['surcharge_unknown'],
  },
  'no fee named and nothing known of one': {
    says: { fee: null },
    why: ['surcharge_unsure'],
    stored: { unexplained: null },
  },
  'a fee that may be anything of a range': {
    says: { fee: [0, 1_000] },
    line: { invoicedMinor: 10_600 },
    why: ['surcharge_unsure'],
    stored: { unexplained: 600 },
  },
  'a tax that nobody accepted': { line: { taxMinor: 1_900 }, why: ['tax_unusual'] },
  'a ledger that holds less than was counted': {
    says: { booked: 9_000 },
    why: ['ledger'],
    stored: { ledger: 9_000 },
  },
  'an invoice above the figures and a ledger below them': {
    says: { booked: 9_910 },
    line: { invoicedMinor: 10_100 },
    why: ['ledger'],
    stored: { ledger: 9_910, unexplained: 100 },
  },
  'a ledger that corrections brought below 0': {
    says: { booked: -5 },
    why: ['ledger'],
    stored: { ledger: -5 },
  },
  'a customer without a ledger': {
    says: { booked: null },
    why: ['not_booked'],
    stored: { ledger: null },
  },
  'a month without figures': {
    says: { counted: null },
    why: ['not_counted'],
    stored: { counted: null, unexplained: null },
  },
  'a month that is not settled': { says: { complete: false }, why: ['incomplete'] },
  'figures in another currency': {
    says: { countedCurrency: 'USD' },
    why: ['currency'],
    stored: { counted: null, ledger: null, unexplained: null },
  },
  'a ledger in another currency': {
    says: { bookedCurrency: 'USD' },
    why: ['currency'],
    stored: { counted: null, ledger: null, unexplained: null },
  },
  'a line in another currency than both': {
    line: { currency: 'USD' },
    why: ['currency'],
    stored: { counted: null, ledger: null, unexplained: null },
  },
  'everything wrong at once': {
    says: { complete: false, booked: 5_000 },
    line: { invoicedMinor: 30_000, surchargeMinor: 700, taxMinor: 4_000 },
    why: ['incomplete', 'more', 'surcharge_unexpected', 'ledger', 'tax_unusual'],
    stored: { ledger: 5_000, unexplained: 19_300 },
  },
};

/** The cases of the comparison, on any source: what is answered, what is stored, and the task. */
export function comparisonCases(name: string, sql: Sql, worldOf: () => ComparisonWorld): void {
  describe(`the comparison on ${name}`, () => {
    it.each(Object.entries(CASES))('%s', async (_name, { says, line: over, why, stored }) => {
      const world = worldOf();
      const account = await openAccount(sql, world);
      const { tenantId, accountId, platform } = account;
      await world.tell({ tenantId, accountId, platform, month: FEB }, { ...BOTH, ...says });
      const line = lineOf(account, over);
      const [answer, ...others] = await compareInvoices(world.source, {
        platform,
        month: FEB,
        lines: [line],
        setBy: STAFF,
        now: NOW,
      });
      expect(others).toEqual([]);
      const ok = why.length === 0;
      expect(answer).toMatchObject({
        externalId: account.externalId,
        answer: 'stored',
        verdict: { ok, why },
      });
      expect(await storedLine(sql, account)).toEqual({
        tenant_id: tenantId,
        account_id: accountId,
        invoiced: line.invoicedMinor,
        surcharge: line.surchargeMinor,
        tax: line.taxMinor,
        currency: line.currency,
        counted: 10_000,
        ledger: 10_000,
        unexplained: 0,
        ...stored,
        why,
        ok,
        compared_at: new Date(NOW),
        set_by: STAFF,
        accepted_by: null,
        accepted_at: null,
        accepted_note: null,
        version: 1,
      });
      expect(await tasksOf(sql, account)).toEqual(
        ok ? [] : [{ tenant_id: tenantId, params: { month: FEB }, state: 'open', count: 1 }],
      );
    });
  });
}
