// @vitest-environment node
// The share of lead finding (part 39, hand-over "The port" and "TADS" 1 to 4): the port's text, the
// months it is asked for, and the one place that takes it off the budget.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { TenantWriteTx } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { parseAst } from 'vitest/node';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { type FundsPort, registerFundsPort } from '../../../src/advertising/funds-port.ts';
import { limitRates, shareMonths } from '../../../src/advertising/limits/months.ts';
import {
  budgetRow,
  budgetShareChanged,
  budgetTotal,
} from '../../../src/advertising/limits/share.ts';
import {
  openLimit,
  rescaleLimits,
  setAccountLimits,
} from '../../../src/advertising/limits/split.ts';
import {
  type BudgetSharePort,
  budgetShare,
  registerBudgetShare,
} from '../../../src/advertising/share-port.ts';
import {
  amounts,
  audits,
  closeAccount,
  inTx,
  locked,
  NOW,
  purgeAll,
  putAccount,
  putBudget,
  refusal,
  setLimits,
  tenant,
  world,
} from './setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type Share = Awaited<ReturnType<BudgetSharePort['view']>>;
const port = (view: BudgetSharePort['view']): BudgetSharePort => ({
  view,
  settle: async () => 'settled',
});

afterEach(() => {
  registerBudgetShare(null as never);
  registerFundsPort(null as never);
});
afterAll(purgeAll);

// `git show 24c34d597:autobuild/specs/part-39/HANDOVER.md`, "The port", and `look`.
const TEXT = `
export interface BudgetSharePort {
  /**
   * Reads only. The caller holds the row lock on \`ads_funding\`; TADS's callers took \`ads_settings\` and \`ads_months\` before
   * it. months: what TADS's \`shareMonths\` returns; they decide \`claimedMinor\` alone. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /**
   * Books what is used and closes what can be closed. The caller holds \`ads_funding\` for update. Runs in the caller's
   * transaction and can be repeated: after a commit it finds nothing more to book. 'open': something is still under way.
   */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
`;
const LOOK = `
  /** No lock. For display only: nothing may decide on it. */
  look?(db: TenantDb, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
}
`;
const REGISTER = 'export function registerBudgetShare(port: BudgetSharePort): void {';
const GIVE = 'export function budgetShare(): BudgetSharePort | null {';

const folder = new URL('../../../src/advertising/', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, folder), 'utf8');
/** Without white space, commas and semicolons, which the formatter moves. */
const bare = (text: string) => text.replace(/[\s,;]/g, '');

describe('the port', () => {
  it('has the text of the hand-over, and `look` for display', () => {
    const source = bare(read('share-port.ts'));
    for (const text of [TEXT + LOOK, REGISTER, GIVE]) expect(source).toContain(bare(text));
  });

  it('answers null, then what was registered last', () => {
    registerBudgetShare(null as never);
    expect(budgetShare()).toBeNull();
    const last = port(async () => ({ claimedMinor: 0, openMinor: 0 }));
    registerBudgetShare(port(last.view));
    registerBudgetShare(last);
    expect(budgetShare()).toBe(last);
  });

  /** Every use of the name `look` in code, as an identifier or as a text; comments do not count. */
  const looks = (text: string): number => {
    let found = 0;
    const walk = (node: unknown): void => {
      if (typeof node !== 'object' || node === null) return;
      const { type, name, value } = node as { type?: string; name?: unknown; value?: unknown };
      if ((type === 'Identifier' && name === 'look') || (type === 'Literal' && value === 'look')) {
        found += 1;
      }
      for (const child of Object.values(node)) walk(child);
    };
    walk(parseAst(text, { lang: 'ts' }));
    return found;
  };

  it('is never asked with `look` where something is decided', () => {
    const files = ['limits', 'changes', 'watch']
      .filter((dir) => existsSync(new URL(dir, folder)))
      .flatMap((dir) =>
        readdirSync(new URL(`${dir}/`, folder), { recursive: true, encoding: 'utf8' })
          .filter((f) => f.endsWith('.ts'))
          .map((f) => `${dir}/${f}`),
      );
    expect(files).toContain('limits/share.ts');
    expect(files.filter((f) => looks(read(f)) > 0)).toEqual([]);
  });

  it.each([
    'budgetShare()?.look?.(db, months)',
    "port['look'](db, months)",
    'const { look } = port',
    'const { look: read } = port',
  ])('would be found: %s', (call) => {
    const planted = `${read('limits/share.ts')}\nexport async function planted(port: any, db: any, months: any) { ${call}; }`;
    expect(looks(planted)).toBeGreaterThan(0);
  });
});

describe('shareMonths', () => {
  const [EAST, WEST] = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'];
  it.each<[string, string[], string, string[]]>([
    ['no account', [], NOW, ['2027-02', '2027-03']],
    ['no account, end of a year', [], '2027-12-31T23:59:59.999Z', ['2027-12', '2028-01']],
    ['UTC', ['UTC', 'UTC'], NOW, ['2027-02', '2027-03']],
    // The east is 14 hours ahead: its January begins on 31 December, 10:00 UTC.
    [
      'east, last moment of January',
      [EAST],
      '2027-01-31T09:59:59Z',
      ['2026-12', '2027-01', '2027-02'],
    ],
    ['east, 1 February', [EAST], '2027-01-31T10:00:00Z', ['2027-01', '2027-02', '2027-03']],
    ['east, new year', [EAST], '2026-12-31T10:00:00Z', ['2026-12', '2027-01', '2027-02']],
    // The west is 11 hours behind: its December ends on 1 January, 11:00 UTC.
    [
      'west, last moment of the year',
      [WEST],
      '2027-01-01T10:59:59Z',
      ['2026-12', '2027-01', '2027-02'],
    ],
    ['west, new year', [WEST], '2027-01-01T11:00:00Z', ['2027-01', '2027-02', '2027-03']],
    [
      'west, last day of February',
      [WEST],
      '2027-02-28T12:00:00Z',
      ['2027-02', '2027-03', '2027-04'],
    ],
    ['both, 1 January', [EAST, WEST], '2027-01-01T10:30:00Z', ['2026-12', '2027-01', '2027-02']],
    // 1 March 00:30 in the east, 27 February 23:30 in the west.
    [
      'both, last day of February',
      [EAST, WEST],
      '2027-02-28T10:30:00Z',
      ['2027-02', '2027-03', '2027-04'],
    ],
    // 30 November 01:00 in the west, 1 December 02:00 in the east.
    [
      'both, last day of November',
      [EAST, WEST],
      '2027-11-30T12:00:00Z',
      ['2027-11', '2027-12', '2028-01'],
    ],
  ])('%s', async (_what, zones, now, months) => {
    const db = await tenant();
    for (const timeZone of zones) await putAccount(db, { timeZone });
    expect(await inTx(db, (tx) => shareMonths(tx, now))).toEqual(months);
  });
});

describe('budgetTotal', () => {
  const totalOf = (db: Parameters<typeof inTx>[0], now = NOW) =>
    inTx(db, async (tx) => budgetTotal(tx, { now, rates: await locked(tx, now) }));

  it.each<[string, number, Share, number]>([
    ['nothing claimed', 1_000, { claimedMinor: 0, openMinor: 0 }, 1_000],
    ['a part claimed', 1_000, { claimedMinor: 300, openMinor: 200 }, 700],
    ['all claimed', 1_000, { claimedMinor: 1_000, openMinor: 0 }, 0],
    ['more claimed than there is', 1_000, { claimedMinor: 1_001, openMinor: 5 }, 0],
    // The ceiling of 5,000 dollars comes before the share is taken off.
    ['a budget above the ceiling', 600_000, { claimedMinor: 300, openMinor: 0 }, 499_700],
  ])('%s', async (_what, budgetMinor, share, freeMinor) => {
    const { db } = await world(budgetMinor, 1);
    registerBudgetShare(port(async () => share));
    expect(await totalOf(db)).toEqual({
      ...share,
      budgetMinor,
      ceilingMinor: 500_000,
      freeMinor,
      currency: 'USD',
    });
  });

  it('is all 0 without a budget and without a port, and says what is claimed all the same', async () => {
    const db = await tenant();
    const nothing = { budgetMinor: 0, ceilingMinor: 0, freeMinor: 0, currency: null };
    expect(await totalOf(db)).toEqual({ ...nothing, claimedMinor: 0, openMinor: 0 });
    registerBudgetShare(port(async () => ({ claimedMinor: 7, openMinor: 8 })));
    expect(await totalOf(db)).toEqual({ ...nothing, claimedMinor: 7, openMinor: 8 });
  });

  it('asks the port for the months of all accounts', async () => {
    const { db } = await world(1_000, 0);
    await putAccount(db, { timeZone: 'Pacific/Kiritimati' });
    const asked: string[][] = [];
    registerBudgetShare(
      port(async (_tx, months) => {
        asked.push(months);
        return { claimedMinor: 0, openMinor: 0 };
      }),
    );
    await totalOf(db, '2027-01-31T10:00:00Z');
    expect(asked).toEqual([['2027-01', '2027-02', '2027-03']]);
  });

  it('refuses rates to another currency than the budget', async () => {
    const { db } = await world(1_000, 0);
    const wrong = inTx(db, (tx) => budgetTotal(tx, { now: NOW, rates: { EUR: '1' } }));
    await expect(wrong).rejects.toThrow('not to USD');
  });

  it.each<[string, () => Promise<Share>, string]>([
    ['throws', () => Promise.reject(new Error('finder is down')), 'finder is down'],
    ['claims -1', async () => ({ claimedMinor: -1, openMinor: 0 }), 'no amount'],
    ['holds -1 open', async () => ({ claimedMinor: 0, openMinor: -1 }), 'no amount'],
    ['claims half a unit', async () => ({ claimedMinor: 0.5, openMinor: 0 }), 'no amount'],
    [
      'claims too much to count',
      async () => ({ claimedMinor: 2 ** 53, openMinor: 0 }),
      'no amount',
    ],
    ['answers nothing', async () => ({}) as Share, 'no amount'],
  ])('fails every caller when the port %s', async (_what, view, message) => {
    const { db, ids } = await world(1_000, 1);
    await setLimits(db, { [ids[0] as string]: 1_000 });
    registerBudgetShare(port(view));
    await expect(totalOf(db)).rejects.toThrow(message);
    await expect(refusal(setLimits(db, { [ids[0] as string]: 1 }))).rejects.toThrow(message);
    await expect(budgetShareChanged(db)).rejects.toThrow(message);
    expect(await amounts(db, ids)).toEqual([1_000, 1_000]);
  });
});

describe('the order of the locks', () => {
  /** The transaction with a list of what it locked: rows read for update and rows written. */
  const watched = (tx: TenantWriteTx, locks: string[]): TenantWriteTx => ({
    tenantId: tx.tenantId,
    storage: tx.storage,
    query: (text, params) => {
      const table = /\b(?:from|into|update) tenant\.(ads_\w+)/.exec(text)?.[1] as string;
      if (/for update|insert into|^\s*update/.test(text) && locks.at(-1) !== table)
        locks.push(table);
      return tx.query(text, params);
    },
  });

  it('is settings, months, funding, the share, limits', async () => {
    const { db, ids } = await world(1_000, 2);
    const locks: string[] = [];
    registerFundsPort({
      view: async () => {
        locks.push('ads_funding');
        return null;
      },
    } as unknown as FundsPort);
    registerBudgetShare(
      port(async () => {
        locks.push('finder_shares');
        return { claimedMinor: 100, openMinor: 0 };
      }),
    );
    await inTx(db, async (tx) => {
      const seen = watched(tx, locks);
      await lockSettings(seen);
      const to = (await budgetRow(seen))?.currency as string;
      const rates = await limitRates(seen, { now: NOW, to, rows: [] });
      const limits = ids.map((accountId) => ({ accountId, amountMinor: 450 }));
      await setAccountLimits(seen, { limits, setBy: 'staff', now: NOW, rates });
      await rescaleLimits(seen, { toMinor: 500, now: NOW, rates });
    });
    expect(locks).toEqual([
      'ads_settings',
      'ads_months',
      'ads_funding',
      'finder_shares',
      'ads_limits',
    ]);
    expect(await amounts(db, ids)).toEqual([250, 250, 500]);
  });

  it('holds a second caller until the first has committed', async () => {
    const { db } = await world(1_000, 0);
    const order: string[] = [];
    let go = () => {};
    const gate = new Promise<void>((resolve) => {
      go = resolve;
    });
    const first = inTx(db, async (tx) => {
      await lockSettings(tx);
      const second = inTx(db, async (other) => {
        await lockSettings(other);
        order.push('second');
        return (await budgetRow(other))?.amountMinor;
      });
      setTimeout(go, 50);
      await gate;
      await putBudget(tx, 2_000);
      order.push('first');
      return { second };
    });
    expect(await (await first).second).toBe(2_000);
    expect(order).toEqual(['first', 'second']);
  });
});

describe('a new account after the others were closed', () => {
  it('gets the budget once and never more, also with two calls at the same moment', async () => {
    const { db, ids } = await world(1_000, 1);
    const [first] = ids as [string];
    await setLimits(db, { [first]: 1_000 });
    await closeAccount(db, first);
    // As a new account comes: its row and its limit of 0 in one commit, the split after it.
    const next = await putAccount(db);
    await inTx(db, (tx) => openLimit(tx, { accountId: next, setBy: 'tenant', now: NOW }));
    registerBudgetShare(port(async () => ({ claimedMinor: 300, openMinor: 0 })));
    await Promise.all([budgetShareChanged(db), budgetShareChanged(db)]);
    expect(await amounts(db, [next])).toEqual([700, 700]);
    const written = await audits<{ limits: unknown[] }>(db, 'advertising.limits.rescale');
    expect(written.map(({ detail }) => detail.limits.length).sort()).toEqual([0, 1]);
    // A second one gets nothing, and what the two may spend stays the budget.
    const second = await putAccount(db);
    await inTx(db, (tx) => openLimit(tx, { accountId: second, setBy: 'tenant', now: NOW }));
    await budgetShareChanged(db);
    expect(await amounts(db, [next, second])).toEqual([700, 0, 700]);
  });
});
