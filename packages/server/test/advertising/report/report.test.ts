// @vitest-environment node
// The report (Q41.1186, step TADSS25b): every view of the same days adds up to what the platforms charged,
// leads and customers are never a part of a sum that looks like the whole, and one tenant sees its own.
import { schemas } from '@erp/api-contract';
import { ADS_PLATFORM_KEYS, type Json, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { clearOld } from '../../../src/advertising/core/keep.ts';
import { type FundsPort, registerFundsPort } from '../../../src/advertising/funds-port.ts';
import { figuresOf } from '../../../src/advertising/report/figures.ts';
import {
  type OutcomeFigure,
  type OutcomeProvider,
  outcomesOf,
  registerOutcomeFigures,
} from '../../../src/advertising/report/outcomes.ts';
import {
  type AdsReport,
  adsReport,
  convertedTotal,
  type ReportBy,
} from '../../../src/advertising/report/report.ts';
import type { WireFigure } from '../../../src/advertising/wire.ts';
import { attackCase } from '../attacks/cases.ts';
import { figure, MANAGED, put, putAccount } from '../figures-setup.ts';
import { inTx, NOBODY, NOW, purgeAll, seeded, tenant } from '../limits/setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const DAY = '2027-02-09';
const ONE = { from: DAY, to: DAY };
const VIEWS: ReportBy[] = ['platform', 'day', 'ad'];

let undo: (() => void)[] = [];
const provide = (provider: OutcomeProvider, gives?: ('leads' | 'customers')[]) => {
  undo.push(registerOutcomeFigures(provider, gives && { gives }));
};
const fee = (feeBp: number) =>
  registerFundsPort({ summary: async () => ({ feeBp }) } as unknown as FundsPort);
afterEach(() => {
  for (const one of undo) one();
  undo = [];
  registerFundsPort(null as never);
});
afterAll(purgeAll);

/** Stores figures as a reading that began at `readAt` would. */
const store = (db: TenantDb, accountId: string, figures: Partial<WireFigure>[], readAt = NOW) =>
  inTx(db, (tx) =>
    tx.query(
      `insert into tenant.ads_figures (tenant_id, account_id, day, level, external_id, spend_minor,
                                       impressions, clicks, platform_leads, read_at)
       select $1::uuid, $2::uuid, p.day, p.level, p.id, p."spendMinor", p.impressions, p.clicks,
              p.leads, $4::timestamptz
         from jsonb_to_recordset($3::jsonb) as p(day date, level text, id text, "spendMinor" bigint,
                impressions bigint, clicks bigint, leads numeric)`,
      [
        tx.tenantId,
        accountId,
        JSON.stringify(figures.map((f) => figure({ day: DAY, ...f }))),
        readAt,
      ],
    ),
  );
/** An object of the mirror; answers our id. */
async function object(
  db: TenantDb,
  accountId: string,
  kind: 'campaign' | 'ad_group' | 'ad',
  externalId: string,
  data: Record<string, Json> = {},
): Promise<string> {
  const row = await put(db, 'ads_objects', {
    account_id: accountId,
    kind,
    external_id: externalId,
    data,
  });
  return row.id as string;
}
const outcome = (over: Partial<OutcomeFigure> = {}): OutcomeFigure => ({
  platform: 'google',
  day: DAY,
  campaignId: null,
  adGroupId: null,
  adId: null,
  leads: 0,
  customers: 0,
  ...over,
});
const allViews = async (db: TenantDb, span: { from: string; to: string }) =>
  Object.fromEntries(
    await Promise.all(VIEWS.map(async (by) => [by, await adsReport(db, { ...span, by })])),
  ) as Record<ReportBy, AdsReport>;
/** `key currency: spending`, or another member. */
const lines = ({ rows }: AdsReport, member: keyof AdsReport['rows'][number] = 'spendMinor') =>
  rows.map((row) => `${row.key} ${row.currency}: ${row[member]}`);

type Summed = 'spendMinor' | 'impressions' | 'clicks' | 'leads' | 'customers';
/** Per platform and currency the sum of one member over the rows, those of 0 left out. */
function byPlatform({ rows }: AdsReport, member: Summed): Record<string, number> {
  const sums: Record<string, number> = {};
  for (const row of rows) {
    const key = `${row.platform} ${row.currency}`;
    if (row[member] > 0) sums[key] = (sums[key] ?? 0) + row[member];
  }
  return sums;
}

describe('60 days of three accounts in two currencies', () => {
  const from = '2027-01-15';
  const to = '2027-03-15';
  const days = Array.from({ length: 60 }, (_, n) =>
    new Date(Date.UTC(2027, 0, 15 + n)).toISOString().slice(0, 10),
  );
  let db: TenantDb;
  let campaign: string;
  let ad: string;
  /** What the platforms charged, added up here from what is stored. */
  const charged: Record<string, number> = {};
  const seen: Record<string, number> = {};
  const clicked: Record<string, number> = {};
  /** Days on which the ads come to more than the campaigns; both kinds must be there. */
  let exceeding = 0;

  beforeAll(async () => {
    db = await tenant();
    const random = seeded(2_502);
    const add = (sums: Record<string, number>, key: string, amount: number) => {
      sums[key] = (sums[key] ?? 0) + amount;
    };
    for (const [platform, currency, over] of [
      ['google', 'USD', MANAGED],
      ['google', 'SEK', {}],
      ['tiktok', 'USD', {}],
    ] as const) {
      const { id } = await putAccount(db, { ...over, platform, currency });
      const ads: string[] = [];
      for (const n of [1, 2, 3]) ads.push(await object(db, id, 'ad', `a${n}`));
      if (currency === 'SEK') {
        campaign = await object(db, id, 'campaign', 'c1');
        ad = ads[0] as string;
      }
      const figures: Partial<WireFigure>[] = [];
      for (const day of days) {
        let spend = 0;
        let views = 0;
        let clicks = 0;
        for (const c of ['c1', 'c2']) {
          const one = {
            spendMinor: random(90_000),
            impressions: random(5_000),
            clicks: random(90),
          };
          figures.push({ day, level: 'campaign', id: c, ...one });
          spend += one.spendMinor;
          views += one.impressions;
          clicks += one.clicks;
        }
        // Parts of the campaigns; a4 is an ad that is in no list.
        const parts = ['a1', 'a2', 'a3', 'a4'].map((id) => ({ id, part: random(25) }));
        for (const { id: of, part } of parts) {
          figures.push({
            day,
            level: 'ad',
            id: of,
            spendMinor: Math.floor((spend * part) / 100),
            impressions: Math.floor((views * part) / 100),
            clicks: Math.floor((clicks * part) / 100),
            leads: 0,
          });
        }
        if (random(10) === 0) {
          exceeding += 1;
          figures.push({ day, level: 'ad', id: 'late', spendMinor: spend + 1, leads: 0 });
        }
        if (platform === 'tiktok') {
          // Half of the days the account has more than its campaigns, else as much.
          const more = random(2) * random(50_000);
          figures.push({
            day,
            level: 'account',
            id: 'own',
            spendMinor: spend + more,
            impressions: views,
            clicks: clicks + 3,
          });
          spend += more;
          clicks += 3;
        }
        add(charged, `${platform} ${currency}`, spend);
        add(seen, `${platform} ${currency}`, views);
        add(clicked, `${platform} ${currency}`, clicks);
      }
      // Days beside the span and other levels are in no view.
      figures.push({ day: '2027-01-14', spendMinor: 1 }, { day: '2027-03-16', spendMinor: 1 });
      figures.push({ day: from, level: 'keyword', id: 'k', spendMinor: 1 });
      figures.push({ day: from, level: 'ad_group', id: 'g', spendMinor: 1 });
      await store(db, id, figures);
    }
  });

  it('every view adds up to what the platforms charged, to the last minor unit', async () => {
    expect(exceeding).toBeGreaterThan(3);
    fee(1_250);
    const views = await allViews(db, { from, to });
    for (const by of VIEWS) {
      const report = views[by];
      expect([by, byPlatform(report, 'spendMinor')]).toEqual([by, charged]);
      expect([by, byPlatform(report, 'impressions')]).toEqual([by, seen]);
      expect([by, byPlatform(report, 'clicks')]).toEqual([by, clicked]);
      // Whole numbers of 0 or more, a platform in every row, and the contract's shape.
      expect(schemas.advertisingResultsAnswerSchema.safeParse(report).error).toBeUndefined();
      expect(new Set(report.rows.map((r) => `${r.key} ${r.currency}`)).size).toBe(
        report.rows.length,
      );
    }
    expect(lines(views.platform)).toEqual([
      `google SEK: ${charged['google SEK']}`,
      `google USD: ${charged['google USD']}`,
      `tiktok USD: ${charged['tiktok USD']}`,
    ]);
    expect(views.day.rows).toHaveLength(180);
    // Three ads and the rest of each account.
    expect(views.ad.rows).toHaveLength(12);
  });

  it('only what was spent on a managed account carries a fee, rounded in each row', async () => {
    fee(1_250);
    const views = await allViews(db, { from, to });
    for (const by of VIEWS) {
      for (const row of views[by].rows) {
        const managed = row.platform === 'google' && row.currency === 'USD';
        expect(row.feeMinor).toBe(
          managed ? Math.floor((row.spendMinor * 1_250) / 10_000 + 0.5) : 0,
        );
      }
    }
    const [, managed] = views.platform.rows;
    expect(managed?.feeMinor).toBeGreaterThan(0);
    // Nobody can say what it is: null, never 0. The connected accounts' stays 0.
    const fees = async () => {
      const { rows } = await adsReport(db, { from, to, by: 'platform' });
      return rows.map((row) => row.feeMinor);
    };
    registerFundsPort({ summary: async () => null } as unknown as FundsPort);
    expect(await fees()).toEqual([0, null, 0]);
    registerFundsPort(null as never);
    expect(await fees()).toEqual([0, null, 0]);
  });

  it('a provider changes leads and customers alone, the same in every view', async () => {
    const without = await allViews(db, { from, to });
    provide(async () => [
      outcome({ campaignId: campaign, adId: ad, day: from, leads: 5, customers: 2 }),
      outcome({ campaignId: campaign, day: to, leads: 1 }),
      outcome({ platform: 'tiktok', leads: 4 }),
      // No account there: nothing of ours brought it.
      outcome({ platform: 'meta', leads: 90 }),
      // A day nobody asked for.
      outcome({ day: '2027-03-16', leads: 90 }),
    ]);
    const views = await allViews(db, { from, to });
    for (const by of VIEWS) {
      expect(views[by].leadsFrom).toBe('crm');
      expect([by, byPlatform(views[by], 'leads')]).toEqual([
        by,
        { 'google SEK': 6, 'tiktok USD': 4 },
      ]);
      expect([by, byPlatform(views[by], 'customers')]).toEqual([by, { 'google SEK': 2 }]);
      expect(lines(views[by])).toEqual(lines(without[by]));
    }
    const [sek] = views.platform.rows;
    expect(sek?.costPerLeadMinor).toBe(Math.round((charged['google SEK'] as number) / 6));
    expect(sek?.costPerCustomerMinor).toBe(Math.round((charged['google SEK'] as number) / 2));
  });

  it('a total of several currencies exists only with the frozen rate of every month', async () => {
    fee(1_000);
    const { rows } = await adsReport(db, { from, to, by: 'day' });
    expect(await convertedTotal(db, rows)).toBeNull();
    const month = (name: string, currency: string, rates: Record<string, Json>) =>
      put(db, 'ads_months', { month: name, currency, rates });
    await month('2027-01', 'SEK', { USD: '10' });
    await month('2027-02', 'SEK', { USD: '11.5' });
    expect(await convertedTotal(db, rows)).toBeNull();
    await month('2027-03', 'SEK', {});
    expect(await convertedTotal(db, rows)).toBeNull();
    // A rate is missing: no view answers a part of the sum.
    for (const by of VIEWS) {
      expect([by, (await adsReport(db, { from, to, by })).total]).toEqual([by, null]);
    }
    const march = (rates: Record<string, Json>, currency = 'SEK') =>
      inTx(db, (tx) =>
        tx.query(
          `update tenant.ads_months set rates = $2::jsonb, currency = $3
            where tenant_id = $1::uuid and month = '2027-03'`,
          [tx.tenantId, JSON.stringify(rates), currency],
        ),
      );
    await march({ USD: '9.99' });
    const rate: Record<string, number> = { '2027-01': 1_000, '2027-02': 1_150, '2027-03': 999 };
    const inSek = (member: 'spendMinor' | 'feeMinor') =>
      rows.reduce((sum, row) => {
        const hundredths = row.currency === 'SEK' ? 100 : (rate[row.key.slice(0, 7)] as number);
        return sum + Math.floor(((row[member] ?? Number.NaN) * hundredths + 50) / 100);
      }, 0);
    expect(await convertedTotal(db, rows)).toEqual({
      spendMinor: inSek('spendMinor'),
      feeMinor: inSek('feeMinor'),
      currency: 'SEK',
    });
    // Every view answers that total. One fee nobody knows leaves the spending alone.
    for (const by of VIEWS) {
      const { total } = await adsReport(db, { from, to, by });
      expect([by, total]).toEqual([by, await convertedTotal(db, rows)]);
    }
    const unknown = rows.map((row, n) => (n === 1 ? { ...row, feeMinor: null } : row));
    expect(await convertedTotal(db, unknown)).toEqual({
      spendMinor: inSek('spendMinor'),
      feeMinor: null,
      currency: 'SEK',
    });
    // Months with two budgets' currencies have no common one.
    await march({ SEK: '0.1', USD: '1' }, 'USD');
    expect(await convertedTotal(db, rows)).toBeNull();
    // One currency needs no rate.
    const sek = rows.filter((row) => row.currency === 'SEK');
    expect(await convertedTotal(db, sek)).toEqual({
      spendMinor: charged['google SEK'],
      feeMinor: 0,
      currency: 'SEK',
    });
    expect(await convertedTotal(db, [])).toBeNull();
    const byAd = await adsReport(db, { from, to, by: 'ad' });
    await expect(convertedTotal(db, byAd.rows)).rejects.toThrow();
  });

  it('another tenant gets nothing of it', async () => {
    const other = await tenant();
    const views = await allViews(other, { from, to });
    for (const by of VIEWS) {
      expect(views[by]).toEqual({
        rows: [],
        figuresThrough: null,
        figuresReadAt: null,
        leadsFrom: 'platform',
        customersKnown: false,
        total: null,
      });
    }
    expect(await figuresOf(other, { from, to, level: 'campaign' })).toEqual([]);
  });
});

describe('a day', () => {
  it(attackCase('A6-15').title, async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    for (const ad of ['a1', 'a2']) await object(db, id, 'ad', ad);
    await store(db, id, [
      { id: 'c1', spendMinor: 10_000 },
      { level: 'ad', id: 'a1', spendMinor: 6_000, impressions: 1 },
      { level: 'ad', id: 'a2', spendMinor: 5_000, impressions: 1 },
    ]);
    const views = await allViews(db, ONE);
    expect(lines(views.platform)).toEqual(['google USD: 10000']);
    expect(lines(views.day)).toEqual([`${DAY}:google USD: 10000`]);
    expect(lines(views.ad)).toEqual(['other:google USD: 10000']);
    // A lead of an ad that is not shown stands where its spending does.
    const [ad] = await db.read((tx) =>
      tx.query<{ id: string }>(
        `select id from tenant.ads_objects where tenant_id = $1::uuid and external_id = 'a1'`,
        [tx.tenantId],
      ),
    );
    provide(async () => [outcome({ adId: ad?.id ?? null, leads: 3 })]);
    expect(lines(await adsReport(db, { ...ONE, by: 'ad' }), 'leads')).toEqual([
      'other:google USD: 3',
    ]);
  });

  it('leaves out only the ads of the account and day that do not fit', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const { id: second } = await putAccount(db);
    const a1 = await object(db, id, 'ad', 'a1');
    const same = await object(db, second, 'ad', 'a1');
    await store(db, id, [
      { spendMinor: 100 },
      { level: 'ad', id: 'a1', spendMinor: 101 },
      { day: '2027-02-10', spendMinor: 100 },
      { day: '2027-02-10', level: 'ad', id: 'a1', spendMinor: 60 },
    ]);
    // The same number at another account is another ad.
    await store(db, second, [{ spendMinor: 50 }, { level: 'ad', id: 'a1', spendMinor: 50 }]);
    const report = await adsReport(db, { from: DAY, to: '2027-02-10', by: 'ad' });
    expect(lines(report)).toEqual([`${a1} USD: 60`, `${same} USD: 50`, 'other:google USD: 140']);
  });

  it('without a figure of any ad, and one that explains all: no row of nothing', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const a1 = await object(db, id, 'ad', 'a1');
    await object(db, id, 'ad', 'a2');
    await store(db, id, [
      {},
      { level: 'ad', id: 'a1' },
      { level: 'ad', id: 'a2', spendMinor: 0, impressions: 0, clicks: 0, leads: 0 },
    ]);
    expect(lines(await adsReport(db, { ...ONE, by: 'ad' }))).toEqual([`${a1} USD: 700`]);
    await store(db, id, [
      { day: '2027-02-10', spendMinor: 0, impressions: 0, clicks: 0, leads: 0 },
    ]);
    // A day on which nothing was spent is an answer.
    const report = await adsReport(db, { from: DAY, to: '2027-02-10', by: 'day' });
    expect(lines(report)).toEqual([`${DAY}:google USD: 700`, '2027-02-10:google USD: 0']);
    expect(report.rows[1]).toMatchObject({ leads: 0, costPerLeadMinor: null, label: '2027-02-10' });
  });

  it('a fraction of a lead is added up first and rounded for display only', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await store(db, id, [
      { id: 'c1', leads: 0.4, spendMinor: 100 },
      { id: 'c2', leads: 0.4, spendMinor: 101 },
      { id: 'c1', day: '2027-02-10', leads: 0.7, spendMinor: 0 },
    ]);
    const span = { from: DAY, to: '2027-02-10' };
    const views = await allViews(db, span);
    // 0.4 + 0.4 + 0.7 = 1.5, which is 2; by day 0.8 and 0.7, each 1.
    expect(views.platform.rows).toMatchObject([
      { leads: 2, customers: 0, costPerLeadMinor: 101, costPerCustomerMinor: null },
    ]);
    expect(lines(views.day, 'leads')).toEqual([`${DAY}:google USD: 1`, '2027-02-10:google USD: 1']);
    const stored = await figuresOf(db, { ...span, level: 'campaign' });
    expect(stored.map((f) => f.leads)).toEqual([0.4, 0.4, 0.7]);
  });

  it('names an ad by its first headline, else its name, else its id, and by nothing else', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const texts: [Record<string, Json>, string][] = [
      [{ headlines: ['Buy\n shoes ', 'Second'], name: 'n' }, 'Buy shoes'],
      [{ headlines: [], name: 'The name', message: 'LEAK' }, 'The name'],
      [{ headlines: [' '], name: 5, error: 'LEAK' }, 'a2'],
      [{ headlines: [5], name: 'å'.repeat(300) }, 'å'.repeat(200)],
      [{ name: `${'x'.repeat(199)}\u{1f600}` }, 'x'.repeat(199)],
    ];
    const expected: Record<string, string> = {};
    for (const [n, [data, label]] of texts.entries()) {
      expected[await object(db, id, 'ad', `a${n}`, data)] = label;
    }
    await store(db, id, [
      { spendMinor: 1_000, impressions: 5, leads: 0 },
      ...texts.map((_, n) => ({
        level: 'ad' as const,
        id: `a${n}`,
        spendMinor: 1,
        impressions: 1,
        clicks: 0,
        leads: 0,
      })),
    ]);
    const report = await adsReport(db, { ...ONE, by: 'ad' });
    expect(Object.fromEntries(report.rows.map((r) => [r.key, r.label]))).toEqual({
      ...expected,
      'other:google': 'google',
    });
    expect(schemas.advertisingResultsAnswerSchema.safeParse(report).success).toBe(true);
  });
});

describe('the days asked for', () => {
  it('are at most 400, with both ends', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    // 28 days of February, 366 to the end of February 2028, 6 of March.
    const span = { from: '2027-02-01', to: '2028-03-06' };
    await store(db, id, [
      { day: '2027-01-31', spendMinor: 1 },
      { day: span.from, spendMinor: 10 },
      { day: span.to, spendMinor: 100 },
      { day: '2028-03-07', spendMinor: 1_000 },
    ]);
    const views = await allViews(db, span);
    for (const by of VIEWS)
      expect(byPlatform(views[by], 'spendMinor')).toEqual({ 'google USD': 110 });
    for (const wrong of [
      { from: '2027-02-01', to: '2028-03-07' },
      { from: '2027-02-02', to: '2027-02-01' },
      { from: '2027-02-30', to: '2027-03-01' },
      { from: '2027-02-01', to: '2027-02-29' },
    ]) {
      await expect(adsReport(db, { ...wrong, by: 'day' })).rejects.toThrow(RangeError);
      await expect(outcomesOf(db, wrong)).rejects.toThrow(RangeError);
      await expect(figuresOf(db, { ...wrong, level: 'ad' })).rejects.toThrow(RangeError);
    }
  });

  it('figuresThrough is the earliest of the accounts in the report', async () => {
    const db = await tenant();
    const through = async () => (await adsReport(db, { ...ONE, by: 'platform' })).figuresThrough;
    expect(await through()).toBeNull();
    // Closed on the 5th and read to its end: it holds nobody back, but stands alone at first.
    const closed = { status: 'closed', closed_at: '2027-02-05T10:00:00Z' };
    const { id: ended } = await putAccount(db, { ...closed, figures_through: '2027-02-05' });
    expect(await through()).toBeNull();
    await store(db, ended, [{}]);
    expect(await through()).toBe('2027-02-05');
    await putAccount(db, { figures_through: '2027-02-09' });
    expect(await through()).toBe('2027-02-09');
    await putAccount(db, { figures_through: '2027-02-08' });
    expect(await through()).toBe('2027-02-08');
    // One that was closed before its last day was over counts when it has a figure in these days.
    const { id: cut } = await putAccount(db, { ...closed, figures_through: '2027-02-04' });
    expect(await through()).toBe('2027-02-08');
    await store(db, cut, [{}]);
    expect(await through()).toBe('2027-02-04');
    // One read up to the 3rd and closed on the 5th has unread days when the span has one of them.
    const other = await tenant();
    const { id: open } = await putAccount(other, { figures_through: '2027-02-09' });
    await store(other, open, [{ day: '2027-02-04' }]);
    const answer = async (from: string, to: string) =>
      (await adsReport(other, { from, to, by: 'day' })).figuresThrough;
    // Connected by mistake and never read: nothing is known to be missing.
    await putAccount(other, closed);
    expect(await answer('2027-02-04', '2027-02-09')).toBe('2027-02-09');
    await putAccount(other, { ...closed, figures_through: '2027-02-03' });
    expect(await answer('2027-02-04', '2027-02-09')).toBe('2027-02-03');
    expect(await answer('2027-02-05', '2027-02-09')).toBe('2027-02-03');
    expect(await answer('2027-02-06', '2027-02-09')).toBe('2027-02-09');
    expect(await answer('2027-02-01', '2027-02-03')).toBe('2027-02-09');
    // It ran, and nobody ever read what it spent.
    const ran = { ...closed, ...MANAGED, first_active_at: '2027-02-02T10:00:00Z' };
    await putAccount(other, ran);
    expect(await answer('2027-02-04', '2027-02-09')).toBeNull();
    expect(await answer('2027-02-06', '2027-02-09')).toBe('2027-02-09');
    // Not at the platform yet.
    await putAccount(db, { external_id: null, status: 'requested' });
    expect(await through()).toBe('2027-02-04');
    await putAccount(db);
    expect(await through()).toBeNull();
  });
});

describe('what nobody knows', () => {
  /** As the public report asks: `adsReport` alone, whose answer is whole in every view. */
  const asked = async (db: TenantDb, span = ONE) => {
    const views = await allViews(db, span);
    for (const by of VIEWS) {
      const read = schemas.advertisingResultsAnswerSchema.safeParse(views[by]);
      expect([by, read.error?.issues]).toEqual([by, undefined]);
    }
    return views;
  };

  it('the fee without the port: null where a managed account spent, 0 where none did', async () => {
    const [managed, connected, both] = [await tenant(), await tenant(), await tenant()];
    for (const db of [managed, both]) {
      const { id } = await putAccount(db, MANAGED);
      await store(db, id, [{ spendMinor: 1_000 }, { day: '2027-02-10', spendMinor: 0 }]);
    }
    for (const db of [connected, both]) {
      const { id } = await putAccount(db, { platform: 'meta' });
      await store(db, id, [{ spendMinor: 30 }]);
    }
    const span = { from: DAY, to: '2027-02-10' };
    for (const [db, spendMinor, feeMinor, fees] of [
      [managed, 1_000, null, ['null', '0']],
      [connected, 30, 0, ['0']],
      // The day on which the managed one spent nothing has no fee, whatever its rate is.
      [both, 1_030, null, ['null', '0', '0']],
    ] as const) {
      const views = await asked(db, span);
      for (const by of VIEWS) {
        expect(views[by].total).toEqual({ spendMinor, feeMinor, currency: 'USD' });
      }
      expect(views.day.rows.map((row) => String(row.feeMinor))).toEqual(fees);
    }
    fee(1_500);
    expect((await asked(both, span)).platform.total?.feeMinor).toBe(150);
  });

  it('a row without a figure is not known: no cost, no fee, and no part of the total', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, MANAGED);
    const a1 = await object(db, id, 'ad', 'a1');
    provide(async () => [outcome({ adId: a1, day: '2027-02-10', leads: 2, customers: 1 })]);
    const span = { from: DAY, to: '2027-02-10' };
    const unread = { known: false, spendMinor: 0, feeMinor: 0, impressions: 0, clicks: 0 };
    const none = { ...unread, leads: 2, costPerLeadMinor: null, costPerCustomerMinor: null };
    // Nothing was read at all: there is no total, not one of 0.
    const before = await asked(db, span);
    for (const by of VIEWS) {
      expect(before[by].rows).toMatchObject([none]);
      expect(before[by].total).toBeNull();
    }
    await store(db, id, [{ spendMinor: 1_000 }]);
    const { day, platform, ad } = await asked(db, span);
    expect(day.rows).toMatchObject([{ known: true, feeMinor: null }, none]);
    expect(platform.rows).toMatchObject([
      { known: true, spendMinor: 1_000, costPerLeadMinor: 500 },
    ]);
    expect(ad.rows.map((row) => [row.key, row.known])).toEqual([
      [a1, false],
      ['other:google', true],
    ]);
    const total = { spendMinor: 1_000, feeMinor: null, currency: 'USD' };
    for (const view of [day, platform, ad]) expect(view.total).toEqual(total);
  });

  it('a day nobody read and on which nothing came has no row: `figuresThrough` says so', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, { figures_through: DAY, figures_read_at: NOW });
    await store(db, id, [{ spendMinor: 400 }]);
    const views = await asked(db, { from: DAY, to: '2027-02-11' });
    // Not a row of 0 that looks read, and not one row a day for as long as nobody reads.
    expect(views.day.rows.map((row) => [row.key, row.known])).toEqual([[`${DAY}:google`, true]]);
    for (const by of VIEWS) {
      expect([by, views[by].figuresThrough]).toEqual([by, DAY]);
      expect(views[by].total).toEqual({ spendMinor: 400, feeMinor: 0, currency: 'USD' });
    }
  });

  it('a total of 0 is one that was read, and none is shown over rows that were not', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const a1 = await object(db, id, 'ad', 'a1');
    await store(db, id, [{ spendMinor: 0, impressions: 0, clicks: 0, leads: 0 }]);
    provide(async () => [outcome({ adId: a1, leads: 1 })]);
    const { day, ad } = await asked(db);
    expect(day.total).toEqual({ spendMinor: 0, feeMinor: 0, currency: 'USD' });
    // The rest, which was read and is nothing, has no row by ad.
    expect(ad.rows.map((row) => row.known)).toEqual([false]);
    expect(ad.total).toBeNull();
  });

  it('a row without a figure asks for no rate', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await putAccount(db, { platform: 'meta', currency: 'EUR' });
    await store(db, id, [{ spendMinor: 70 }]);
    provide(async () => [outcome({ platform: 'meta', leads: 1 })]);
    const views = await asked(db);
    for (const by of VIEWS) {
      expect(views[by].rows.map((row) => [row.currency, row.known])).toEqual([
        ['USD', true],
        ['EUR', false],
      ]);
      expect(views[by].total).toEqual({ spendMinor: 70, feeMinor: 0, currency: 'USD' });
    }
  });

  it('the customers: not without a provider that gives them, nor from one with a foreign id', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await store(db, id, [{}]);
    const known = async () => (await asked(db)).platform.customersKnown;
    expect(await known()).toBe(false);
    provide(async () => [outcome({ leads: 1 })], ['leads']);
    expect(await known()).toBe(false);
    provide(async () => [], ['customers']);
    // Nobody bought, and that is known.
    expect(await known()).toBe(true);
    provide(async () => [outcome({ campaignId: newId(), customers: 3 })], ['customers']);
    expect(await known()).toBe(false);
  });

  it('when the figures were read: the oldest of the accounts in the report', async () => {
    const db = await tenant();
    const readAt = async () => (await asked(db)).platform.figuresReadAt;
    expect(await readAt()).toBeNull();
    const at = (hour: string) => `2027-02-10T${hour}:00:00.000Z`;
    await putAccount(db, { figures_read_at: at('12'), figures_through: DAY });
    await putAccount(db, { figures_read_at: at('09'), figures_through: DAY });
    // Closed and read to its end: it holds nobody back.
    await putAccount(db, {
      status: 'closed',
      closed_at: '2027-02-05T10:00:00Z',
      figures_through: '2027-02-05',
      figures_read_at: '2027-02-06T03:00:00Z',
    });
    expect(await readAt()).toBe(at('09'));
    await putAccount(db);
    expect(await readAt()).toBeNull();
  });
});

describe('days whose figures are cleared', () => {
  it('are refused: a sum over them would be too low', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    // The first day that is kept is 25 months before the 31st of March: the last of February.
    const now = '2027-03-31T00:30:00.000Z';
    await store(db, id, [
      { day: '2025-02-27', spendMinor: 5 },
      { day: '2025-02-28', spendMinor: 70 },
      { day: '2025-03-01', spendMinor: 600 },
    ]);
    expect(await clearOld(db, NOBODY, { now })).toEqual({ more: false });
    const to = '2025-03-31';
    const refusal = { code: 'DAYS_NOT_KEPT', firstKept: '2025-02-28' };
    for (const by of VIEWS) {
      const at = (from: string) => adsReport(db, { from, to, by, now });
      await expect(at('2025-02-27')).rejects.toMatchObject(refusal);
      expect(byPlatform(await at('2025-02-28'), 'spendMinor')).toEqual({ 'google USD': 670 });
    }
    const figures = (from: string) => figuresOf(db, { from, to, level: 'campaign', now });
    await expect(figures('2025-02-27')).rejects.toMatchObject(refusal);
    expect(await figures('2025-02-28')).toHaveLength(2);
  });
});

describe('providers of leads and customers', () => {
  let db: TenantDb;
  let c1: string;
  let g1: string;
  let a1: string;
  beforeAll(async () => {
    db = await tenant();
    const { id } = await putAccount(db);
    c1 = await object(db, id, 'campaign', 'c1');
    g1 = await object(db, id, 'ad_group', 'g1');
    a1 = await object(db, id, 'ad', 'a1');
    // The platform counts 1.5 leads.
    await store(db, id, [{}, { level: 'ad', id: 'a1' }]);
  });
  const platformRow = async () => {
    const report = await adsReport(db, { ...ONE, by: 'platform' });
    return {
      from: report.leadsFrom,
      leads: report.rows[0]?.leads,
      customers: report.rows[0]?.customers,
    };
  };

  it('two are added up, the same key once, and one registered twice counts once', async () => {
    const leads: OutcomeProvider = async () => [
      outcome({ campaignId: c1, adGroupId: g1, adId: a1, leads: 3 }),
      outcome({ leads: 1 }),
    ];
    provide(leads);
    provide(leads);
    provide(async () => [
      outcome({ campaignId: c1, adGroupId: g1, adId: a1, leads: 2, customers: 1 }),
      outcome({ campaignId: c1, customers: 1 }),
    ]);
    const { figures, gives } = await outcomesOf(db, ONE);
    expect(gives).toEqual(['leads', 'customers']);
    expect(figures.map((f) => [f.campaignId, f.adId, f.leads, f.customers])).toEqual([
      [c1, a1, 5, 1],
      [null, null, 1, 0],
      [c1, null, 0, 1],
    ]);
    expect(await platformRow()).toEqual({ from: 'crm', leads: 6, customers: 2 });
    const byAd = await adsReport(db, { ...ONE, by: 'ad' });
    expect(lines(byAd, 'leads')).toEqual([`${a1} USD: 5`, 'other:google USD: 1']);
    expect(lines(byAd, 'customers')).toEqual([`${a1} USD: 1`, 'other:google USD: 1']);
  });

  it('one that gives customers alone leaves the leads of the platform standing', async () => {
    provide(async () => [outcome({ leads: 90, customers: 4 })], ['customers']);
    expect(await platformRow()).toEqual({ from: 'platform', leads: 2, customers: 4 });
    // Beside one that gives leads its own number of leads is still not used.
    provide(async () => [outcome({ leads: 7, customers: 50 })], ['leads']);
    expect(await platformRow()).toEqual({ from: 'crm', leads: 7, customers: 4 });
    expect(() => registerOutcomeFigures(async () => [], { gives: [] })).toThrow(TypeError);
  });

  it('one that gives leads and has none: none were counted, whatever the platform says', async () => {
    provide(async () => []);
    expect(await platformRow()).toEqual({ from: 'crm', leads: 0, customers: 0 });
  });

  it('one that throws or answers what cannot be fails the report', async () => {
    provide(async () => [outcome({ leads: 3 })]);
    const cause = new Error('no connection');
    const wrong: OutcomeProvider[] = [
      async () => {
        throw cause;
      },
      async () => [outcome({ leads: -1 })],
      async () => [outcome({ customers: 0.5 })],
      async () => [outcome({ leads: 2 ** 53 })],
      async () => [outcome({ day: '2027-02-30' })],
      async () => [outcome({ platform: 'x' as never })],
      async () => null as never,
    ];
    for (const provider of wrong) {
      const away = registerOutcomeFigures(provider, { gives: ['customers'] });
      for (const by of VIEWS) {
        await expect(adsReport(db, { ...ONE, by })).rejects.toMatchObject({
          code: 'OUTCOMES_UNREADABLE',
        });
      }
      away();
    }
    const away = registerOutcomeFigures(wrong[0] as OutcomeProvider);
    await expect(outcomesOf(db, ONE)).rejects.toMatchObject({ cause });
    away();
    expect(await platformRow()).toEqual({ from: 'crm', leads: 3, customers: 0 });
  });

  it(attackCase('A2-21').title, async () => {
    const other = await tenant();
    const { id } = await putAccount(other);
    const x2 = await object(other, id, 'campaign', 'c1');
    provide(async () => [
      outcome({ campaignId: c1, leads: 3 }),
      outcome({ campaignId: x2, leads: 50 }),
    ]);
    const views = await allViews(db, ONE);
    for (const by of VIEWS) {
      expect(views[by].leadsFrom).toBe('platform');
      expect(byPlatform(views[by], 'leads')).toEqual({ 'google USD': 2 });
      expect(JSON.stringify(views[by])).not.toContain(x2);
    }
    expect(await outcomesOf(db, ONE)).toEqual({ figures: [], gives: [] });
    // What the wrong one gives is not known, whoever else gives it: a part would look like the whole.
    provide(async () => [outcome({ leads: 8 })], ['leads']);
    expect(await platformRow()).toEqual({ from: 'platform', leads: 2, customers: 0 });
  });

  it('an id that is no object of ours of that kind, platform and account counts as a foreign one', async () => {
    const { id } = await putAccount(db, { platform: 'meta', figures_through: DAY });
    const meta = await object(db, id, 'campaign', 'm1');
    const wrong: Partial<OutcomeFigure>[] = [
      { campaignId: newId() },
      { campaignId: 'c1' },
      { campaignId: a1 },
      { adId: c1 },
      { adGroupId: c1 },
      { campaignId: meta },
      { platform: 'meta', campaignId: c1 },
      { platform: 'meta', campaignId: meta, adId: a1 },
    ];
    // Another provider's customers stand.
    provide(async () => [outcome({ customers: 2 })], ['customers']);
    for (const over of wrong) {
      const away = registerOutcomeFigures(async () => [outcome({ leads: 9, ...over })], {
        gives: ['leads'],
      });
      expect(await platformRow()).toEqual({ from: 'platform', leads: 2, customers: 2 });
      away();
    }
  });

  it('leads without an origin stand in the currency with the most spending', async () => {
    const two = await tenant();
    for (const [currency, spendMinor] of [
      ['EUR', 5],
      ['SEK', 700],
      ['USD', 5],
    ] as const) {
      const { id } = await putAccount(two, { currency });
      await store(two, id, [{ spendMinor }]);
    }
    provide(async () => [outcome({ leads: 3 }), outcome({ day: '2027-02-10', leads: 1 })]);
    const views = await allViews(two, { from: DAY, to: '2027-02-10' });
    for (const by of VIEWS) expect(byPlatform(views[by], 'leads')).toEqual({ 'google SEK': 4 });
    // A day with a lead and no figure has a row, and nobody knows what that lead cost.
    expect(lines(views.day, 'leads').at(-1)).toBe('2027-02-10:google SEK: 1');
    expect(views.day.rows.at(-1)).toMatchObject({ spendMinor: 0, costPerLeadMinor: null });
    // With a figure of 0 it cost nothing.
    const [sek] = (await figuresOf(two, { ...ONE, level: 'campaign' })).filter(
      (f) => f.currency === 'SEK',
    );
    await store(two, sek?.accountId as string, [{ day: '2027-02-10', spendMinor: 0 }]);
    const later = await adsReport(two, { from: DAY, to: '2027-02-10', by: 'day' });
    expect(later.rows.at(-1)).toMatchObject({ currency: 'SEK', leads: 1, costPerLeadMinor: 0 });
  });
});

describe('figuresOf', () => {
  it('gives the rows of one level, each with the start of its reading', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const { id: second } = await putAccount(db, { platform: 'meta', currency: 'JPY' });
    await store(db, id, [{ id: 'c1' }, { id: 'c2', spendMinor: Number.MAX_SAFE_INTEGER }]);
    await store(db, id, [{ level: 'ad', id: 'a1' }]);
    await store(db, second, [{ level: 'campaign', id: 'm1' }], '2027-02-10T13:00:00.123Z');
    const all = await figuresOf(db, { ...ONE, level: 'campaign' });
    expect(all).toHaveLength(3);
    expect(all.find((f) => f.externalId === 'm1')).toEqual({
      accountId: second,
      platform: 'meta',
      currency: 'JPY',
      day: DAY,
      level: 'campaign',
      externalId: 'm1',
      spendMinor: 700,
      impressions: 900,
      clicks: 14,
      leads: 1.5,
      valueMinor: null,
      readAt: '2027-02-10T13:00:00.123Z',
    });
    const some = async (accountIds: string[]) =>
      (await figuresOf(db, { ...ONE, accountIds, level: 'campaign' })).map((f) => [
        f.externalId,
        f.spendMinor,
        f.readAt,
      ]);
    expect(await some([id])).toEqual([
      ['c1', 700, NOW],
      ['c2', Number.MAX_SAFE_INTEGER, NOW],
    ]);
    // No account is not every account.
    expect(await some([])).toEqual([]);
    expect(await some(['no id'])).toEqual([]);
  });

  it(attackCase('A9-9').title, async () => {
    const [mine, theirs] = [await tenant(), await tenant()];
    const { id: a1 } = await putAccount(mine);
    const { id: b1 } = await putAccount(theirs);
    await store(mine, a1, [{ id: 'c1', spendMinor: 1_234 }]);
    await store(theirs, b1, [{ id: 'theirs', spendMinor: 98_765 }]);
    await object(theirs, b1, 'campaign', 'theirs', { name: 'Same' });
    await object(mine, a1, 'campaign', 'c1', { name: 'Same' });
    const views = await allViews(mine, ONE);
    for (const by of VIEWS) {
      expect(byPlatform(views[by], 'spendMinor')).toEqual({ 'google USD': 1_234 });
    }
    const figures = await figuresOf(mine, { ...ONE, level: 'campaign' });
    expect(figures.map((f) => f.spendMinor)).toEqual([1_234]);
    expect(JSON.stringify([views, figures])).not.toMatch(/98765|theirs/);
    expect(await figuresOf(mine, { ...ONE, level: 'campaign', accountIds: [b1] })).toEqual([]);
  });
});

it('the contract knows the platforms of the database', () => {
  expect(schemas.advertisingPlatformSchema.options).toEqual([...ADS_PLATFORM_KEYS]);
});
