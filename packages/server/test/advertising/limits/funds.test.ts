// @vitest-environment node
// Q41.1133: the money received is read through the funds port, and what is left counts the figures
// nobody has booked.
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { type FundsPort, registerFundsPort } from '../../../src/advertising/funds-port.ts';
import { leftMinor, notBookedMinor, readFunds } from '../../../src/advertising/limits/funds.ts';
import { type AccountOptions, inTx, purgeAll, putAccount, tenant } from './setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

afterEach(() => registerFundsPort(null as never));
afterAll(purgeAll);

type View = Awaited<ReturnType<FundsPort['view']>>;
const received = async (view: View | undefined, currency: string | null) => {
  if (view !== undefined) {
    const port: Pick<FundsPort, 'view'> = { view: async () => view };
    registerFundsPort(port as FundsPort);
  }
  return inTx(await tenant(), (tx) => readFunds(tx, currency));
};

describe('readFunds', () => {
  it.each<[string, View | undefined, string | null]>([
    ['no port', undefined, 'USD'],
    ['a port that knows no funds', null, 'USD'],
    ['another currency', { receivedMinor: 1, currency: 'EUR' }, 'USD'],
    ['no budget', { receivedMinor: 1, currency: 'EUR' }, null],
  ])('is null for %s', async (_what, view, currency) => {
    expect(await received(view, currency)).toBeNull();
  });

  it.each([1_000_000, 0, -5])('gives the %i received', async (receivedMinor) => {
    const view = { receivedMinor, currency: 'USD' };
    expect(await received(view, 'USD')).toEqual(view);
  });

  it.each([Number.NaN, 0.5, 2 ** 53])('refuses %d as an amount', async (receivedMinor) => {
    await expect(received({ receivedMinor, currency: 'USD' }, 'USD')).rejects.toThrow(RangeError);
  });

  it('fails its caller when the port fails', async () => {
    const view = () => Promise.reject(new Error('the ledger is down'));
    registerFundsPort({ view } as unknown as FundsPort);
    const db = await tenant();
    await expect(inTx(db, (tx) => readFunds(tx, 'USD'))).rejects.toThrow('the ledger is down');
  });
});

describe('what is left', () => {
  const figure = (
    db: TenantDb,
    account: string,
    [day, minor, level = 'campaign', id = 'c1']: [string, number, string?, string?],
  ) =>
    inTx(db, (tx) =>
      tx.query(
        `insert into tenant.ads_figures (tenant_id, account_id, day, level, external_id,
                                         spend_minor, impressions, clicks, platform_leads, read_at)
         values ($1::uuid, $2::uuid, $3::date, $4, $5, $6::bigint, 0, 0, 0, now())`,
        [tx.tenantId, account, day, level, id, minor],
      ),
    );

  it.each([
    [1_000, 0, 1_000],
    [1_000, 300, 700],
    [1_000, 1_000, 0],
    [1_000, 1_001, 0],
    [-5, 0, 0],
  ])('%i less %i not booked is %i', (left, notBooked, shown) => {
    expect(leftMinor(left, notBooked)).toBe(shown);
  });

  it.each<[string, AccountOptions, number]>([
    [
      'the days after the last booked one',
      { managed: 'google', bookedThrough: '2027-02-08' },
      30 + 4,
    ],
    ['every day before a first booking', { managed: 'google' }, 100 + 30 + 4],
    ['nothing when all is booked', { managed: 'google', bookedThrough: '2027-02-10' }, 0],
    ['a closed account too', { managed: 'google', closed: true, bookedThrough: '2027-02-09' }, 4],
    ['no connected account', {}, 0],
  ])('counts %s', async (_what, options, minor) => {
    const db = await tenant();
    const id = await putAccount(db, options);
    await figure(db, id, ['2027-02-08', 100]);
    await figure(db, id, ['2027-02-09', 30]);
    await figure(db, id, ['2027-02-10', 4]);
    // The same money again at other levels.
    await figure(db, id, ['2027-02-10', 4, 'account', 'x']);
    await figure(db, id, ['2027-02-10', 4, 'ad', 'a1']);
    expect(await db.read((tx) => notBookedMinor(tx))).toBe(minor);
  });

  it('counts for each day the higher of the campaigns and the figure of the account', async () => {
    const db = await tenant();
    const id = await putAccount(db, { managed: 'tiktok', bookedThrough: '2027-02-07' });
    // Campaigns that are in no list spend as well.
    await figure(db, id, ['2027-02-08', 100]);
    await figure(db, id, ['2027-02-08', 130, 'account', 'x']);
    // The campaigns were read later than the account.
    await figure(db, id, ['2027-02-09', 20]);
    await figure(db, id, ['2027-02-09', 30, 'campaign', 'c2']);
    await figure(db, id, ['2027-02-09', 45, 'account', 'x']);
    await figure(db, id, ['2027-02-10', 7, 'account', 'x']);
    expect(await db.read((tx) => notBookedMinor(tx))).toBe(130 + 50 + 7);
  });

  it('adds all managed accounts, each from its own booked day, and none of another tenant', async () => {
    const [db, other] = [await tenant(), await tenant()];
    const one = await putAccount(db, { managed: 'google', bookedThrough: '2027-02-08' });
    const two = await putAccount(db, { managed: 'meta', bookedThrough: '2027-02-09' });
    const theirs = await putAccount(other, { managed: 'google' });
    for (const id of [one, two]) {
      await figure(db, id, ['2027-02-09', 10]);
      await figure(db, id, ['2027-02-10', 1, 'campaign', 'c2']);
    }
    await figure(other, theirs, ['2027-02-10', 500]);
    expect(await db.read((tx) => notBookedMinor(tx))).toBe(10 + 1 + 1);
    expect(await (await tenant()).read((tx) => notBookedMinor(tx))).toBe(0);
  });
});
