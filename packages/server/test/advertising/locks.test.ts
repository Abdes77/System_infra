// @vitest-environment node
// One order of locks for the whole of `src/advertising` (Q41.1151, step TADSS00; docs/ARCHITECTURE.md,
// "Advertising: the server core (track TADS)"). Two transactions that take two rows in different orders
// can wait for each other for ever, so this records what each path really locks.
import { readdirSync, readFileSync } from 'node:fs';
import type { Change, TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { noteAccessError } from '../../src/advertising/accounts/life.ts';
import { registerManagedAccount } from '../../src/advertising/accounts/managed.ts';
import { cancelOpen } from '../../src/advertising/changes/journal.ts';
import { proposeChanges } from '../../src/advertising/changes/propose.ts';
import {
  endSystemStop,
  pauseCampaign,
  removeLeaving,
  stopIn,
} from '../../src/advertising/changes/stop.ts';
import { clearOld } from '../../src/advertising/core/keep.ts';
import { assetKey, noteAsset, noteConversion } from '../../src/advertising/core/owned.ts';
import { lockSettings } from '../../src/advertising/core/settings.ts';
import { type FundsPort, registerFundsPort } from '../../src/advertising/funds-port.ts';
import { budgetShareChanged } from '../../src/advertising/limits/share.ts';
import { registerBudgetShare } from '../../src/advertising/share-port.ts';
import {
  beginRead,
  completeRead,
  type FiguresRead,
  storePage,
} from '../../src/advertising/sync/figures-store.ts';
import { changeOf, firstTenant, setBudget, testBasis } from './changes/setup.ts';
import { figure, MANAGED, put, putAccount } from './figures-setup.ts';
import { inTx, NOBODY, NOW, purgeAll, putBudget, setLimits, tenant } from './limits/setup.ts';
import { externalId, purgeAll as purgeRoutes, tenant as routedTenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The order. What stands in one line is locked under the lock of the account, in any order. */
const ORDER = [
  ['ads_settings'],
  ['ads_months'],
  ['ads_funding'],
  ['finder_shares'],
  ['ads_limits'],
  ['ads_accounts', 'ads_reads', 'ads_figures', 'ads_platform_fee_days'],
  ['ads_changes'],
  ['ads_objects'],
  ['ads_assets', 'ads_plans', 'ads_plan_versions'],
];
const rankOf = (table: string) => ORDER.findIndex((tables) => tables.includes(table));

/** What every `for update` in a text locks, by where it stands; `for update of c` names its alias. */
function readLocks(text: string): { index: number; table: string }[] {
  return [
    ...text.matchAll(/\bfor\s+(?:no\s+key\s+update|key\s+share|update|share)\b(?:\s+of\s+(\w+))?/g),
  ].map(({ index, 1: alias = '' }) => {
    const from = new RegExp(`\\bfrom\\s+tenant\\.(\\w+)\\s*${alias}\\b`, 'g');
    return { index, table: [...text.slice(0, index).matchAll(from)].at(-1)?.[1] ?? '?' };
  });
}

/** The tables of which a statement locks rows, by where they stand in it. */
function lockedBy(text: string): string[] {
  const writes = text.matchAll(/\b(?:insert\s+into|update|delete\s+from)\s+tenant\.(\w+)/gi);
  return [...[...writes].map(({ index, 1: table = '?' }) => ({ index, table })), ...readLocks(text)]
    .sort((a, b) => a.index - b.index)
    .map(({ table }) => table);
}

/** Per transaction the tables in the order they were first locked; filled while `recording`. */
let transactions: string[][] = [];
let recording = false;
const note = (table: string) => {
  const now = transactions.at(-1);
  if (now !== undefined && !now.includes(table)) now.push(table);
};

vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) =>
      real.commitChange(db, {
        ...change,
        apply: (tx) => {
          if (!recording) return change.apply(tx);
          transactions.push([]);
          const query: TenantWriteTx['query'] = (text, params) => {
            for (const table of lockedBy(text)) note(table);
            return tx.query(text, params);
          };
          return change.apply({ ...tx, query });
        },
      }),
  };
});

afterEach(() => {
  registerFundsPort(null as never);
  registerBudgetShare(null as never);
});
afterAll(async () => {
  await purgeRoutes();
  await purgeAll();
});

/** What the transactions of `work` locked, each checked against `ORDER`; `beside` is not checked. */
async function locksOf(work: () => Promise<unknown>, beside?: string): Promise<string[]> {
  transactions = [];
  recording = true;
  try {
    await work();
  } finally {
    recording = false;
  }
  for (const tables of transactions) {
    const ranks = tables.filter((table) => table !== beside).map(rankOf);
    expect(ranks, tables.join(', ')).not.toContain(-1);
    expect(ranks, tables.join(', ')).toEqual([...ranks].sort((a, b) => a - b));
  }
  return transactions.map((tables) => tables.join(' '));
}

describe('the order of the locks', () => {
  it('reads the tables a statement locks', () => {
    expect(lockedBy('select 1 from tenant.ads_months where a = 1')).toEqual([]);
    const other = 'select 1 from tenant.ads_months m where a in (select 1 from tenant.ads_plans)';
    expect(lockedBy(`${other} for update of m`)).toEqual(['ads_months']);
    expect(
      lockedBy(`with x as (update tenant.ads_limits set a = 1), y as (select 1 from tenant.ads_plans)
                delete from tenant.ads_changes where id in (
                  select id from tenant.ads_reads where a = (select 1) for update)`),
    ).toEqual(['ads_limits', 'ads_changes', 'ads_reads']);
  });

  it('of a budget that is split: settings, months, funding, shares, limits', async () => {
    const db = await tenant();
    await inTx(db, (tx) => putBudget(tx, 1_000));
    const { id } = await putAccount(db);
    // As the ports of TADY and part 39 do it.
    const view = (table: string, answer: unknown) => async () => {
      note(table);
      return answer;
    };
    registerFundsPort({
      view: view('ads_funding', { receivedMinor: 9_000, currency: 'USD' }),
    } as unknown as FundsPort);
    registerBudgetShare({
      view: view('finder_shares', { claimedMinor: 100, openMinor: 0 }) as never,
      settle: async () => 'settled',
    });
    const whole = 'ads_settings ads_months ads_funding finder_shares ads_limits';
    expect(await locksOf(() => budgetShareChanged(db))).toEqual([whole]);
    expect(await locksOf(() => setLimits(db, { [id]: 500 }))).toEqual([whole]);
  });

  it('of an account: the settings, then the account', async () => {
    const db = await routedTenant();
    const locks = await locksOf(async () => {
      const { id: accountId } = await registerManagedAccount(db, NOBODY, {
        platform: 'google',
        externalId: externalId(),
        name: 'One',
        currency: 'USD',
        timeZone: 'UTC',
        status: 'active',
      });
      await noteAccessError(db, NOBODY, { accountId, class: 'auth', now: NOW });
    });
    expect(locks).toEqual(['ads_settings ads_accounts', 'ads_settings ads_accounts']);
  });

  it('of a reading: the account, its reading, its figures', async () => {
    const db = await tenant();
    const { id: accountId } = await putAccount(db, MANAGED);
    const day = '2027-02-10';
    const locks = await locksOf(async () => {
      const read = (await beginRead(db, NOBODY, {
        accountId,
        kind: 'watch',
        from: day,
        to: day,
        levels: ['campaign'],
        now: NOW,
      })) as FiguresRead;
      await inTx(db, async (tx) => {
        const stored = await storePage(tx, read, [figure({ day })], null);
        if (stored?.state !== 'stored') throw new Error('not stored');
        await completeRead(tx, stored.read, {
          judgedFrom: null,
          mustStartBy: day,
          levelsNeeded: ['campaign'],
        });
      });
    });
    expect(locks).toEqual(['ads_accounts ads_reads', 'ads_accounts ads_reads ads_figures']);
  });

  it('of the cleaning: the settings, the accounts, their figures and fee days, changes, plans', async () => {
    const db = await tenant();
    const { id: account_id } = await putAccount(db);
    await put(db, 'ads_figures', { account_id, day: '2024-01-01' });
    await put(db, 'ads_platform_fee_days', { account_id, day: '2024-01-01' });
    // The old readings come after the changes, out of the order: a cleaning of readings asks for no
    // account after them, and who stores figures asks for no change.
    const [taken] = await locksOf(() => clearOld(db, NOBODY, { now: NOW }), 'ads_reads');
    expect(taken).toBe(
      'ads_settings ads_accounts ads_figures ads_platform_fee_days ads_changes ads_reads ads_plans',
    );
    // Without an old figure the fee days ask for the accounts themselves.
    await put(db, 'ads_platform_fee_days', { account_id, day: '2024-01-01' });
    const [again] = await locksOf(() => clearOld(db, NOBODY, { now: NOW }), 'ads_reads');
    expect(again).toBe(
      'ads_settings ads_accounts ads_platform_fee_days ads_changes ads_reads ads_plans',
    );
  });

  it('of changes, then what is below an account', async () => {
    const db = await tenant();
    const { id: accountId } = await putAccount(db);
    const now = NOW;
    const locks = await locksOf(async () => {
      await inTx(db, async (tx) => {
        await lockSettings(tx);
        await cancelOpen(tx, { exceptSafety: true, by: 'staff', accountId });
        const key = assetKey('image', { n: 1 });
        const asset = { kind: 'image', key, platformId: '1', label: '', state: 'ready' } as const;
        await noteAsset(tx, { accountId, now, ...asset });
      });
      await inTx(db, async (tx) => {
        await lockSettings(tx);
        const input = { accountId, externalId: newId(), label: 'x', state: 'ready', data: {}, now };
        await noteConversion(tx, { ...input, state: 'ready' });
      });
    });
    expect(locks).toEqual([
      'ads_settings ads_changes ads_assets',
      'ads_settings ads_accounts ads_objects',
    ]);
  });

  it('of new changes, a stop and its end: the settings, the accounts, the changes', async () => {
    const { db, a1, a2, x1, x3 } = await firstTenant();
    const ask = () => proposeChanges(db, NOBODY, [changeOf(a1, testBasis(), setBudget(x1))]);
    const locks = await locksOf(async () => {
      await ask();
      const accountId = [a2.id, a1.id];
      const cause = 'system_access';
      const system = { cause, by: 'system', now: NOW } as const;
      await inTx(db, (tx) => stopIn(tx, { level: 'account', accountId, ...system }));
      await inTx(db, (tx) => endSystemStop(tx, { accountId: a1.id, ...system }));
      await ask();
      await inTx(db, (tx) =>
        stopIn(tx, { level: 'tenant', cause: 'stopped', by: 'staff', now: NOW }),
      );
      const reason = { code: 'no_end_day', figures: {} };
      await inTx(db, (tx) => pauseCampaign(tx, { objectId: x3, cause: 'funds', reason, now: NOW }));
      await inTx(db, (tx) => removeLeaving(tx, { objectId: x1, removalId: newId(), now: NOW }));
      // The event that queues the job is a new row that nobody waits for.
    }, 'outbox');
    expect(locks).toEqual([
      'ads_settings ads_changes outbox',
      'ads_settings ads_accounts ads_changes outbox',
      'ads_settings ads_accounts',
      'ads_settings ads_changes outbox',
      'ads_settings ads_changes outbox',
      // The pause of the stop is open: nothing is written.
      'ads_settings',
      'ads_settings ads_changes outbox',
    ]);
  });
});

describe('the list of locks', () => {
  // A new `for update` belongs into this list, into a case above and into docs/ARCHITECTURE.md.
  const LISTED: Record<string, string[]> = {
    'accounts/rows.ts': ['ads_accounts'],
    'changes/journal.ts': ['ads_changes', 'ads_changes'],
    'core/keep.ts': ['ads_changes', 'ads_reads', 'ads_plans'],
    'core/settings.ts': ['ads_settings'],
    'limits/months.ts': ['ads_months'],
    'limits/split.ts': ['ads_limits'],
    'sync/figures-store.ts': ['ads_accounts', 'ads_reads', 'ads_accounts'],
  };

  it('names every statement of the folder that locks rows to read them', () => {
    const folder = new URL('../../src/advertising/', import.meta.url);
    const found: Record<string, string[]> = {};
    for (const file of readdirSync(folder, { recursive: true, encoding: 'utf8' }).sort()) {
      // Other tracks have their own order after `ads_funding`.
      if (!file.endsWith('.ts') || /^(transport|funds)\//.test(file)) continue;
      const code = readFileSync(new URL(file, folder), 'utf8').replace(/^\s*(\/\/|\/?\*).*$/gm, '');
      const locks = readLocks(code).map(({ table }) => table);
      if (locks.length > 0) found[file] = locks;
    }
    expect(found).toEqual(LISTED);
  });
});
