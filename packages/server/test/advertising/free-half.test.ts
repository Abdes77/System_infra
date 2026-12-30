// @vitest-environment node
// The free half of track TADS together (step TADSS00): two tenants at once, each with managed accounts,
// a connected one, a budget split over them, 40 days of figures read from pages, a report, a cleaning
// and changes, and then a stop of a platform. In a scratch database of its own (contract, section 4):
// the stop is committed and counts for every tenant.
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../db/test/dated/scratch.ts';
import { registerManagedAccount } from '../../src/advertising/accounts/managed.ts';
import {
  type AdsAccountRow,
  readAccount,
  readAccounts,
} from '../../src/advertising/accounts/rows.ts';
import { type ChangeRow, moveOne, noteOpenStep } from '../../src/advertising/changes/journal.ts';
import { addDays, adsNow, localDayOf } from '../../src/advertising/core/clock.ts';
import { clearOld } from '../../src/advertising/core/keep.ts';
import { makeOwned, sourcesOf } from '../../src/advertising/core/owned.ts';
import { notBookedMinor } from '../../src/advertising/limits/funds.ts';
import { figuresOf } from '../../src/advertising/report/figures.ts';
import { adsReport, type ReportBy } from '../../src/advertising/report/report.ts';
import {
  accountSpent,
  beginRead,
  completeRead,
  type FiguresRead,
  storePage,
} from '../../src/advertising/sync/figures-store.ts';
import { readPages } from '../../src/advertising/sync/pages.ts';
import type { FigureLevel, WireFigure } from '../../src/advertising/wire.ts';
import { figure, put, putAccount } from './figures-setup.ts';
import { amounts, inTx, NOBODY, NOW, putBudget, setLimits } from './limits/setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const dbs = scratchDatabases('erp_tads_half_');
let scratch: ScratchDb;

const TODAY = localDayOf(NOW, 'UTC');
/** The 40 days that are read: today and the 39 before it. */
const DAYS = Array.from({ length: 40 }, (_, n) => addDays(TODAY, n - 39));
const FROM = DAYS[0] as string;
/** Older than the 25 months that are kept. */
const OLD_DAY = '2024-06-01';
const PAGE = 30;

interface World {
  db: TenantDb;
  /** Google and TikTok, opened by us, and the tenant's own account at Meta. */
  accounts: [AdsAccountRow, AdsAccountRow, AdsAccountRow];
  /** What each account's platform charged in the 40 days, in the order of `accounts`. */
  charged: number[];
}
let worlds: [World, World];

/** What the platform would answer: two campaigns a day, and at TikTok the account's own figure. */
function platformSays(account: AdsAccountRow, factor: number): Record<string, WireFigure[]> {
  const campaign = DAYS.flatMap((day, n) =>
    [1, 2].map((c) => figure({ day, id: `c${c}`, spendMinor: factor * (n + c), leads: 0 })),
  );
  const own = DAYS.map((day, n) =>
    figure({
      day,
      level: 'account',
      id: account.externalId as string,
      // More than its campaigns: some are in no list.
      spendMinor: factor * (2 * n + 3) + 1,
      leads: 0,
    }),
  );
  return { campaign, account: own };
}

/** Reads the 40 days of an account from pages into the tables, as the watchdog will. */
async function readFigures(db: TenantDb, account: AdsAccountRow, factor: number): Promise<number> {
  const levels: FigureLevel[] =
    account.platform === 'tiktok' ? ['campaign', 'account'] : ['campaign'];
  const says = platformSays(account, factor);
  const id = account.id;
  const span = { from: FROM, to: TODAY };
  let read = (await beginRead(db, NOBODY, {
    accountId: id,
    kind: 'daily',
    ...span,
    levels,
    now: NOW,
  })) as FiguresRead;
  for (const level of levels) {
    const all = says[level] as WireFigure[];
    const { state } = await readPages<WireFigure>({
      cursor: null,
      pages: 0,
      more: () => true,
      read: async (cursor) => {
        const at = Number(cursor ?? 0);
        const end = at + PAGE;
        return { items: all.slice(at, end), nextCursor: end < all.length ? String(end) : null };
      },
      take: async (items, next) => {
        const stored = await inTx(db, (tx) => storePage(tx, read, items, next));
        if (stored?.state !== 'stored') throw new Error('the page was not stored');
        read = stored.read;
      },
    });
    expect(state).toBe('complete');
  }
  const done = await inTx(db, (tx) =>
    completeRead(tx, read, { judgedFrom: null, mustStartBy: FROM, levelsNeeded: levels }),
  );
  expect(done).toMatchObject({ state: 'complete', moved: true });
  return (says[levels.at(-1) as string] as WireFigure[]).reduce((sum, f) => sum + f.spendMinor, 0);
}

async function world(factor: number): Promise<World> {
  const { tenantId } = await createTestTenant();
  const db = getTenantDb(tenantId);
  await inTx(db, (tx) => putBudget(tx, 100_000));
  const managed = (platform: 'google' | 'tiktok') =>
    registerManagedAccount(db, NOBODY, {
      platform,
      // The two tenants have other numbers: an account of a platform belongs to one tenant.
      externalId: `${factor}00${platform.length}`,
      name: `${platform} ${factor}`,
      currency: 'USD',
      timeZone: 'UTC',
      status: 'active',
    });
  const connected = await putAccount(db, { platform: 'meta', external_id: `${factor}77` });
  const accounts: World['accounts'] = [
    await managed('google'),
    await managed('tiktok'),
    (await readAccount(db, connected.id)) as AdsAccountRow,
  ];
  const [google, tiktok, meta] = accounts;
  await setLimits(db, { [google.id]: 60_000, [tiktok.id]: 30_000, [meta.id]: 10_000 });
  const charged: number[] = [];
  for (const account of accounts) charged.push(await readFigures(db, account, factor));
  return { db, accounts, charged };
}

beforeAll(async () => {
  scratch = await dbs.createMigrated();
  for (const [key, value] of Object.entries(scratch.env)) vi.stubEnv(key, value);
  await scratch.connect('migrator')`
    insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`;
  // At once, so that what one of them locks or writes could be in the other's way.
  worlds = await Promise.all([world(3), world(5)]);
}, SCRATCH_TIMEOUT_MS);
afterAll(() => {
  vi.unstubAllEnvs();
});

const report = ({ db }: World, by: ReportBy, from = FROM) =>
  adsReport(db, { from, to: TODAY, by, now: NOW });
const add = (numbers: readonly number[]) => numbers.reduce((sum, n) => sum + n, 0);

describe('two tenants at once', () => {
  it('each splits its own budget over its own accounts', async () => {
    for (const { db, accounts } of worlds) {
      const ids = accounts.map(({ id }) => id);
      expect(await amounts(db, ids)).toEqual([60_000, 30_000, 10_000, 100_000]);
      expect((await readAccounts(db)).map(({ id }) => id)).toEqual([...ids].sort());
    }
  });

  it('the report is what the pages said, in every view, and so are the figures stored', async () => {
    for (const one of worlds) {
      const [google, tiktok, meta] = one.charged as [number, number, number];
      const byPlatform = await report(one, 'platform');
      expect(byPlatform.rows.map((row) => [row.platform, row.spendMinor])).toEqual([
        ['google', google],
        ['meta', meta],
        ['tiktok', tiktok],
      ]);
      // Through yesterday: today is not over.
      expect(byPlatform.figuresThrough).toBe(addDays(TODAY, -1));
      for (const by of ['day', 'ad'] as const) {
        const { rows } = await report(one, by);
        expect(add(rows.map((row) => row.spendMinor)), by).toBe(add(one.charged));
      }
      expect((await report(one, 'day')).rows).toHaveLength(3 * DAYS.length);
      const stored = await figuresOf(one.db, {
        from: FROM,
        to: TODAY,
        level: 'campaign',
        accountIds: [one.accounts[0].id],
        now: NOW,
      });
      expect(add(stored.map((f) => f.spendMinor))).toBe(google);
    }
  });

  it('what is not booked is what the report shows for the managed accounts', async () => {
    for (const { db, charged } of worlds) {
      expect(await db.read((tx) => notBookedMinor(tx))).toBe(add(charged.slice(0, 2)));
    }
  });

  it('a slice of the cleaning moves old spending to the archive and leaves the other tenant', async () => {
    const [one, other] = worlds;
    for (const { db, accounts } of worlds) {
      for (const level of ['campaign', 'account']) {
        await put(db, 'ads_figures', {
          account_id: accounts[1].id,
          day: OLD_DAY,
          level,
          spend_minor: level === 'account' ? 900 : 800,
        });
      }
    }
    const before = await report(one, 'platform');
    expect(await clearOld(one.db, NOBODY, { now: NOW })).toEqual({ more: false });
    const archived = async ({ db, accounts }: World) =>
      (await readAccounts(db))
        .filter(({ spentArchivedMinor }) => spentArchivedMinor > 0)
        .map(({ id, spentArchivedMinor }) => [
          accounts.findIndex((a) => a.id === id),
          spentArchivedMinor,
        ]);
    expect(await archived(one)).toEqual([[1, 900]]);
    expect(await archived(other)).toEqual([]);
    const old = ({ db }: World) =>
      db.read((tx) =>
        tx.query('select level from tenant.ads_figures where day = $1::date', [OLD_DAY]),
      );
    expect([await old(one), await old(other)].map((rows) => rows.length)).toEqual([0, 2]);
    expect(await report(one, 'platform')).toEqual(before);
    // Between the archive and the first day that was read nobody knows what was spent.
    expect(await accountSpent(one.db, one.accounts[1].id, NOW)).toBeNull();
  });

  it('a change goes through its life, and the other tenant neither sees nor moves it', async () => {
    const [{ db, accounts }, other] = worlds;
    const { id } = await put(db, 'ads_changes', {
      account_id: accounts[0].id,
      state: 'waiting',
      wait_reason: 'funds',
      next_at: NOW,
    });
    const base = { id: id as string, by: 'runner', now: NOW } as const;
    const move = (on: TenantDb, input: Omit<Parameters<typeof moveOne>[2], keyof typeof base>) =>
      moveOne(on, NOBODY, { ...base, ...input });
    const ready = { from: 'waiting', to: 'ready', set: {} } as const;
    expect(await move(other.db, ready)).toBeNull();
    expect((await move(db, ready))?.state).toBe('ready');
    // Two workers at once: one of them gets it.
    const claims = await Promise.all(
      [1, 2].map(() => move(db, { from: 'ready', to: 'sending', set: {} })),
    );
    expect(claims.filter((row) => row !== null)).toHaveLength(1);
    const step = { key: 'status', at: NOW };
    const open = await inTx(db, (tx) => noteOpenStep(tx, { id: base.id, attempt: 1, ...step }));
    expect(open?.open_step).toEqual(step);
    const applied = await move(db, {
      from: 'sending',
      to: 'applied',
      attempt: 1,
      set: { steps: [{ ...step, value: null }] },
    });
    expect(applied).toMatchObject({ state: 'applied', open_step: null, attempt: 1 });
    // The end is the end: nothing sends it once more.
    expect(await move(db, { from: 'ready', to: 'sending', set: {} })).toBeNull();
    const seenBy = (on: TenantDb) =>
      on.read((tx) => tx.query<ChangeRow>('select * from tenant.ads_changes'));
    expect(await seenBy(db)).toHaveLength(1);
    expect(await seenBy(other.db)).toEqual([]);
  });

  it('neither can read, own or name an account of the other', async () => {
    const [one, other] = worlds;
    const { id: accountId, externalId } = other.accounts[0];
    expect(await readAccount(one.db, accountId)).toBeNull();
    expect(await accountSpent(one.db, accountId, NOW)).toBeNull();
    const input = { from: FROM, to: TODAY, level: 'campaign', now: NOW } as const;
    expect(await figuresOf(one.db, { ...input, accountIds: [accountId] })).toEqual([]);
    const campaign = { kind: 'campaign', id: 'c1' } as const;
    const asked = { accountId, ids: [campaign], recorded: [campaign] };
    expect(await sourcesOf(one.db, asked)).toEqual({ ok: false, id: campaign });
    const found = await sourcesOf(other.db, asked);
    if (!found.ok) throw new Error('the own account is not known');
    expect(await makeOwned(found.names)(other.db, accountId, ['c1'])).toBe(true);
    expect(await makeOwned(found.names)(one.db, accountId, ['c1'])).toBe(false);
    // The number of an account at its platform is held by one tenant.
    await expect(
      registerManagedAccount(one.db, NOBODY, {
        platform: 'google',
        externalId,
        accountId: newId(),
        name: 'Theirs',
        currency: 'USD',
        timeZone: 'UTC',
        status: 'active',
      }),
    ).rejects.toThrow('account_in_use');
  });
});

describe('a stop of a platform', () => {
  const stopped = async (platform: 'google' | 'meta') =>
    (await platformApi().ads_platform_state(platform, adsNow())).stopped;

  it('is seen by every tenant, for that platform only, and ends', async () => {
    const owner = scratch.connect('migrator');
    expect([await stopped('google'), await stopped('meta')]).toEqual([false, false]);
    await owner`update platform.ads_platforms set stopped_at = now() where platform = 'google'`;
    expect([await stopped('google'), await stopped('meta')]).toEqual([true, false]);
    await owner`update platform.ads_platforms set stopped_at = null where platform = 'google'`;
    expect(await stopped('google')).toBe(false);
    // `all` counts for each.
    await owner`update platform.ads_platforms set stopped_at = now() where platform = 'all'`;
    expect([await stopped('google'), await stopped('meta')]).toEqual([true, true]);
    await owner`update platform.ads_platforms set stopped_at = null where platform = 'all'`;
  });
});
