// The second free half of managed advertising together (TADMS06c): the money at TikTok, the invoices, the
// Page and the leaving of two tenants at once, on the real tables. What a platform would answer is invented
// here (`Center`, `TikTok`) and nothing is sent. After every step both tenants are read back from the tables,
// go through the staff views and their schemas, and the two bounds of money are measured against what TikTok
// really holds. The tests are one history and run in their order, in a scratch database.
//
// Days are counted from `NOW`, 1 March 2027 10:00 UTC. In Auckland it is a day further than in Tijuana for
// most of each day, so a day or a month that is read in the wrong zone is another one.
import type { GuardAccount } from '@erp/ads';
import { commitChange, getTenantDb, platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { closeConnections, createTestTenant } from '@erp/db/testing';
import { localDay } from '@erp/money';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AccountDetail,
  accountDetailSchema,
  type DepositRow,
  invoiceRowSchema,
  missingInvoiceRowSchema,
} from '../../../../api-contract-admin/src/index.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../../db/test/dated/scratch.ts';
import {
  type AccountFacts,
  accountDetailOf,
} from '../../../../server-admin/src/advertising/account-views.ts';
import {
  invoiceRowOf,
  missingInvoiceRowOf,
  type StoredInvoiceLine,
} from '../../../../server-admin/src/advertising/invoice-views.ts';
import {
  acceptTax,
  compareInvoices,
  type InvoiceSource,
} from '../../../../server-admin/src/advertising/invoices.ts';
import type { AccountMoneyFacts } from '../../../../server-admin/src/advertising/money-views.ts';
import type { TaskFacts } from '../../../../server-admin/src/advertising/views.ts';
import { STAFF, standInLedger } from '../../../../server-admin/test/advertising/stand-in-ledger.ts';
import { accountName } from '../../../src/advertising/managed/account-name.ts';
import {
  amountIn,
  type DepositFact,
  freeMinor,
  monthMinor,
  putIn,
} from '../../../src/advertising/managed/deposit-amount.ts';
import { amountBack } from '../../../src/advertising/managed/deposit-loss.ts';
import { judgeDoubt, type TransferEntry } from '../../../src/advertising/managed/deposit-match.ts';
import { costOf, needOf } from '../../../src/advertising/managed/deposit-need.ts';
import {
  applyReading,
  applyTransfers,
  settleDeposit,
  writeOff,
  writeOffReading,
} from '../../../src/advertising/managed/deposit-settle.ts';
import {
  claimRow,
  type EndInput,
  endRow,
  moneyOf,
  noteUnreadable,
  readAccount,
  type StoredAccount,
} from '../../../src/advertising/managed/deposit-store.ts';
import { readDetails, saveDetails } from '../../../src/advertising/managed/details.ts';
import { identityAllowed } from '../../../src/advertising/managed/identity-rules.ts';
import {
  clearIdentity,
  noteAccess,
  setIdentity,
  takeAccess,
} from '../../../src/advertising/managed/identity-store.ts';
import {
  type LeaveFacts,
  mayCancel,
  nextLeaveStep,
} from '../../../src/advertising/managed/leave-rules.ts';
import {
  afterListWithout,
  afterSignIn,
  nextProof,
  type ProofFacts,
  proofOf,
} from '../../../src/advertising/managed/page-proof-rules.ts';
import {
  lockRequest,
  type MoveInput,
  newRequestChange,
  type RequestRow,
  readRequests,
  requestChange,
  write,
} from '../../../src/advertising/managed/request.ts';
import type { ManagedPlatform } from '../../../src/advertising/managed/rules.ts';
import {
  managedSpendingRefusal,
  registerInvoiceComparison,
  resetInvoiceComparisonForTests,
} from '../../../src/advertising/managed/spending-gate.ts';
import { endAdsTask, putAdsTask } from '../../../src/advertising/managed/tasks.ts';
import { actor, inTx, later, NOW } from './support.ts';

// The gate is state of a module, so this file begins and ends with fresh ones (docs/HOWTO.md, "What a new
// test file shares").
vi.hoisted(() => vi.resetModules());

const scratch = scratchDatabases('erp_ads_second_');
let owner: ReturnType<ScratchDb['connect']>;
const sql = async (text: string, params: unknown[] = []) => [
  ...(await owner.unsafe(text, params as never[])),
];

const HOUR = 60;
const DAY = 24 * HOUR;

// ---------- what is true at TikTok ----------

/** One account there: what lies in it, what became of the rest, and its list of transfers. */
class TikTok {
  balance = 0;
  spent = 0;
  tax = 0;
  /** What left our Business Center for it, less what came back. */
  outMinor = 0;
  /** What we asked to be put in, less what came back to our center. */
  askedMinor = 0;
  list: TransferEntry[] = [];
  constructor(readonly externalId: string) {}

  /** `inside`: of the amount asked for; `onTop`: beside it. */
  move(at: number, minor: number, { inside = 0, onTop = 0 } = {}) {
    const id = `${this.externalId.slice(-2)}${String(this.list.length + 1).padStart(4, '0')}`;
    const [net, whole] = [minor - inside, minor + onTop];
    this.balance += net;
    this.tax += whole - net;
    this.askedMinor += minor;
    this.outMinor += whole;
    const amounts = { deltaMinor: net, outOfCenterMinor: whole };
    this.list.push({ id, accountId: this.externalId, ...amounts, at: later(at), transfer: true });
  }
  spend(minor: number) {
    const spent = Math.min(minor, this.balance);
    this.balance -= spent;
    this.spent += spent;
    return spent;
  }
  /** Out of the balance, in no list and in no figure. */
  take(minor: number) {
    this.balance -= minor;
    this.tax += minor;
  }
}

// ---------- the two tenants ----------

const LIMIT = 60_000;
const RECEIVED = 95_000;
const ENDS = '2027-04-05';
const GOOGLE = 'google-account';

interface Shop {
  readonly id: string;
  readonly db: TenantDb;
  readonly name: string;
  readonly zone: string;
  readonly at: TikTok;
  readonly dailyMinor: number;
  /** Our id of its TikTok account. */
  accountId: string;
  /** What lay there when its balance was read last; null: never read. */
  seenMinor: number | null;
  /** The spending by the local day: at TikTok, and at its other account, which is paid by invoice. */
  readonly days: Map<string, number>;
  readonly google: Map<string, number>;
  /** Every word of the other tenant that must never be said to this one. */
  foreign: string[];
}
let a: Shop;
let b: Shop;
const both = <T>(fn: (shop: Shop) => Promise<T>) => Promise.all([fn(a), fn(b)]);

const dayOf = (shop: Shop, at: number) => localDay(new Date(later(at)), shop.zone);
const sumOf = (days: ReadonlyMap<string, number>, fits: (day: string) => boolean = () => true) =>
  [...days].reduce((sum, [day, minor]) => (fits(day) ? sum + minor : sum), 0);
/** What the figures show at that time: every local day that is over, and nothing of today. */
const knownDays = (shop: Shop, at: number, days = shop.days) =>
  new Map([...days].filter(([day]) => day < dayOf(shop, at)));
const known = (shop: Shop, at: number) => sumOf(knownDays(shop, at));

const requestsOf = async (shop: Shop) => {
  const rows = await readRequests(shop.db);
  return Object.fromEntries(rows.map((row) => [row.platform, row])) as Partial<
    Record<ManagedPlatform, RequestRow>
  >;
};
const requestOf = async (shop: Shop, platform: ManagedPlatform): Promise<RequestRow> => {
  const row = (await requestsOf(shop))[platform];
  if (row === undefined) throw new Error('no request there');
  return row;
};
const move = async (
  shop: Shop,
  platform: ManagedPlatform,
  to: MoveInput['to'],
  at: number,
  more: Partial<MoveInput> = {},
) => {
  const { state: from, attempt } = await requestOf(shop, platform);
  const input: MoveInput = { platform, from, attempt, to, set: {}, now: later(at), ...more };
  return (await commitChange(shop.db, requestChange(actor, input))).after;
};
const begin = async (shop: Shop, platform: ManagedPlatform, marker: string) =>
  commitChange(shop.db, newRequestChange(actor, { platform, marker, wantedBy: 'asked', now: NOW }));

/** An account that is open at the platform, with its place. */
async function opened(shop: Shop, platform: ManagedPlatform, marker: string, externalId: string) {
  await begin(shop, platform, marker);
  expect(await platformApi().ads_slot_take(platform, shop.id, false, NOW)).toBe('taken');
  await move(shop, platform, 'ready', 0);
  await move(shop, platform, 'sending', 0);
  const used = [platform, shop.id, externalId, null, 'EUR', shop.zone, NOW] as const;
  expect(await platformApi().ads_slot_used(...used)).toBe(true);
  await move(shop, platform, 'made', 0, { set: { externalId, madeHow: 'api' } });
  return (await move(shop, platform, 'open', 0)).accountId;
}

async function shopOf(name: string, country: string, zone: string, externalId: string, n: number) {
  const { tenantId } = await createTestTenant();
  const db = getTenantDb(tenantId);
  const values = {
    legal_name: `${name} Limited`,
    country,
    street: `${name} Road 1`,
    city: `${name}town`,
    website_url: `https://${name.toLowerCase()}.example`,
    time_zone: zone,
    trade: 'bakery',
  };
  await saveDetails(db, actor, { values, source: 'tenant', now: NOW });
  const shop: Shop = {
    id: tenantId,
    db,
    name,
    zone,
    at: new TikTok(externalId),
    dailyMinor: 3_000 + n,
    accountId: '',
    seenMinor: null,
    days: new Map(),
    google: new Map(),
    foreign: [],
  };
  shop.accountId = await opened(shop, 'tiktok', `tiktoktiktk${name[0]?.toLowerCase()}`, externalId);
  return shop;
}

beforeAll(async () => {
  resetInvoiceComparisonForTests();
  const scratchDb = await scratch.createMigrated();
  for (const [name, url] of Object.entries(scratchDb.env)) vi.stubEnv(name, url);
  owner = scratchDb.connect('migrator');
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
  await sql(
    `insert into platform.ads_managed_settings (key, value) values ('opening', $1::text::jsonb)`,
    [JSON.stringify({ all: true, google: true, tiktok: true })],
  );
  a = await shopOf('Akaroa', 'NZ', 'Pacific/Auckland', '7000000000000000011', 7);
  b = await shopOf('Baja', 'MX', 'America/Tijuana', '7000000000000000022', 13);
  await opened(a, 'google', 'googlegoogle', '7000000033');
  a.foreign = [b.id, b.name, b.accountId, b.at.externalId];
  b.foreign = [a.id, a.name, a.accountId, a.at.externalId];
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  resetInvoiceComparisonForTests();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// ---------- what the tables hold ----------

const stored = (shop: Shop) => shop.db.read((tx) => readAccount(tx, shop.accountId));
const moneyAt = (shop: Shop, account: StoredAccount, at: number) =>
  moneyOf(account, { spentMinor: known(shop, at), timeZone: shop.zone, now: later(at) });

/** What the guard is given of a tenant: its campaigns run to `ENDS`, at Google for 20 days. */
function costsOf(shop: Shop, at: number) {
  const today = dayOf(shop, at);
  const account = (id: string, platform: 'tiktok' | 'google'): GuardAccount => {
    const spend = knownDays(shop, at, platform === 'google' ? shop.google : shop.days);
    const dailyMinor = platform === 'google' ? 1_000 : shop.dailyMinor;
    const endDay = platform === 'google' ? '2027-03-20' : ENDS;
    const month = `${today.slice(0, 7)}-01`;
    const open = localDay(new Date(later(at - 4 * DAY)), shop.zone);
    const from = open < month ? open : month;
    const ran: string[] = [];
    for (let back = 0; back <= 40; back += 1) {
      const day = localDay(new Date(later(at - back * DAY)), shop.zone);
      if (day >= from && day <= endDay && day >= dayOf(shop, 0)) ran.push(day);
    }
    return {
      id,
      platform,
      origin: 'managed',
      currency: 'EUR',
      timeZone: shop.zone,
      mode: 'automatic',
      stopped: false,
      limitMinor: LIMIT,
      figuresReadAt: later(at),
      from,
      spend: [...spend]
        .filter(([day]) => day >= from)
        .map(([day, minor]) => ({ itemId: 'c', day, minor })),
      spentBeforeMinor: sumOf(spend, (day) => day < from),
      items: [
        {
          id: 'c',
          ours: true,
          status: today <= endDay ? 'active' : 'paused',
          dailyMinor,
          lifetimeLeftMinor: null,
          endDay,
          days: ran.map((day) => ({ day, maxMinor: dailyMinor })),
          since: null,
          edits: [],
        },
      ],
    };
  };
  return {
    now: later(at),
    stopped: false,
    total: { limitMinor: null, currency: 'EUR', rates: {} },
    funds: { receivedMinor: RECEIVED, currency: 'EUR' },
    accounts: [
      account(shop.accountId, 'tiktok'),
      ...(shop === a ? [account(GOOGLE, 'google')] : []),
    ],
    inFlight: [],
  };
}
/** What the accounts of the tenant that are paid by invoice can cost, which is known at every point. */
function otherCosts(shop: Shop, at: number): number[] {
  if (shop !== a) return [];
  const cost = costOf(costsOf(shop, at), GOOGLE, sumOf(knownDays(shop, at, shop.google)));
  if (cost === null) throw new Error('the cost at Google is not known');
  return [cost];
}

async function tasksOf(shop: Shop): Promise<TaskFacts['task'][]> {
  const rows = await sql(
    `select id, tenant_id as "tenantId", platform, "for", code, params, subject, state, count,
            opened_at as "openedAt", last_at as "lastAt", done_at as "doneAt", answer, note
       from platform.ads_tasks where tenant_id = $1::uuid order by opened_at, id`,
    [shop.id],
  );
  return rows.map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          value instanceof Date ? value.toISOString() : value,
        ]),
      ) as unknown as TaskFacts['task'],
  );
}

/** What staff are shown of one tenant, made from the tables alone but for the spending. */
async function detail(shop: Shop, at: number): Promise<AccountDetail> {
  const now = later(at);
  const may = { mayManage: true, mayMoney: true, now };
  const tenant = { id: shop.id, name: shop.name };
  const [requests, account, details, tasks, closed] = await Promise.all([
    requestsOf(shop),
    stored(shop),
    readDetails(shop.db),
    tasksOf(shop),
    platformApi('admin').ads_closed_accounts(),
  ]);
  const more = await shop.db.read((tx) =>
    tx.query<{
      id: string;
      tenant_id: string;
      currency: string;
      before: number | null;
      made: Date;
      note: string;
    }>(
      `select id, tenant_id, currency, balance_minor::float8 as before, created_at as made, note
         from tenant.ads_deposits where account_id = $1::uuid order by id`,
      [shop.accountId],
    ),
  );
  expect(more.map((row) => row.id)).toEqual(account.rows.map((row) => row.id));
  const legalName = details.members.legal_name.value;
  const reading = writeOffReading(account, { by: 'staff', timeZone: shop.zone, now });
  const figures = knownDays(shop, at);
  const pageCheck = tasks.some((task) => task.code === 'page_check');
  const money: AccountMoneyFacts = {
    tenant,
    platform: 'tiktok',
    accountId: shop.accountId,
    externalId: shop.at.externalId,
    state: requests.tiktok?.state ?? 'none',
    currency: account.currency ?? 'EUR',
    timeZone: shop.zone,
    deposits: account.rows.map((row, i) => ({
      ...row,
      tenantId: more[i]?.tenant_id ?? '',
      accountId: shop.accountId,
      currency: more[i]?.currency ?? '',
      balanceBeforeMinor: more[i]?.before ?? null,
      createdAt: more[i]?.made.toISOString() ?? '',
      nextLookAt: null,
      note: more[i]?.note ?? null,
      error: null,
    })),
    balance: account.balance,
    spentMinor: known(shop, at),
    spentThrough: [...figures.keys()].sort().at(-1) ?? null,
    writeOffSpent: reading && { day: reading.day, minor: spentThrough(shop, reading.day) },
    lastPauseAt: requests.tiktok?.leaveAt ?? null,
    stops: [],
    spendingRefused: managedSpendingRefusal(),
    ...may,
  };
  const accounts = Object.values(requests).map(
    (request): AccountFacts => ({
      tenant,
      platform: request.platform,
      request,
      closed: closed.find((one) => one.externalId === request.externalId) ?? null,
      legalName,
      currency: request.externalId === null ? null : 'EUR',
      timeZone: request.externalId === null ? null : shop.zone,
      stops: [],
      openTasks: tasks
        .filter((task) => task.state === 'open')
        .map(({ tenantId, platform, for: whose, code }) => ({
          tenantId,
          platform,
          for: whose,
          code,
        })),
      money: request.platform === 'tiktok' ? money : null,
      spentMinor: request.platform === 'tiktok' ? known(shop, at) : null,
      ...may,
    }),
  );
  const free = freeMinor({
    receivedMinor: RECEIVED,
    costs: otherCosts(shop, at),
    putIns: [putIn(moneyAt(shop, account, at))],
  });
  return accountDetailSchema.parse(
    accountDetailOf({
      tenant,
      spendingRefused: managedSpendingRefusal(),
      missingKeys: [],
      details,
      heldTrades: [],
      money: { currency: 'EUR', receivedMinor: RECEIVED, freeMinor: free },
      accounts,
      deposits: [money],
      tasks: tasks.map((task) => {
        const request = task.platform && requests[task.platform];
        return {
          task,
          tenant,
          doneBy: null,
          requestRead: true,
          request: request
            ? {
                tenantId: request.tenantId,
                platform: request.platform,
                accountId: request.accountId,
                externalId: request.externalId,
                nameToType: legalName && accountName(legalName, request.marker),
              }
            : null,
          about:
            pageCheck && request?.identityId
              ? { tenantId: shop.id, kind: 'page', id: request.identityId, label: 'Shop' }
              : null,
          centerCurrency: 'EUR',
          mayManage: true,
        };
      }),
      ...may,
    }),
  );
}
const spentThrough = (shop: Shop, last: string) => sumOf(shop.days, (day) => day <= last);
const accountOf = (seen: AccountDetail) => {
  const [money, ...others] = seen.deposits;
  if (money === undefined || others.length > 0) throw new Error('not one account with money');
  return money;
};

/** Tax inside our deposits that an entry proved, and the losses that stand. */
const provenOf = (rows: readonly DepositRow[]) =>
  rows.reduce((sum, { cause, deltaMinor, netMinor }) => {
    if (cause === 'loss') return sum - deltaMinor;
    const inside = deltaMinor > 0 && netMinor !== null && netMinor < deltaMinor;
    return inside ? sum + deltaMinor - netMinor : sum;
  }, 0);

/**
 * One point of the history: the views take what the tables hold, nothing of the other tenant is in it, and
 * both bounds of money hold (contract section 6, point 36), against what is true at TikTok.
 */
const point = (at: number): Promise<[AccountDetail, AccountDetail]> =>
  both(async (shop) => {
    const view = await detail(shop, at);
    const text = JSON.stringify(view);
    for (const word of shop.foreign) expect(text).not.toContain(word);
    expect(view.spendingRefused === null).toBe(managedSpendingRefusal() === null);

    const { rows, putInMinor, ourCostMinor, balanceMinor, spentMinor } = accountOf(view);
    const own = { tenantId: shop.id, accountId: shop.accountId, externalId: shop.at.externalId };
    for (const one of [accountOf(view), ...rows]) expect(one).toMatchObject(own);
    expect([balanceMinor, spentMinor]).toEqual([shop.seenMinor, known(shop, at)]);
    // The customer's: what is put in, with what its other accounts can cost, is not above what it paid.
    expect(view.money.freeMinor).toBeGreaterThanOrEqual(0);
    expect(putInMinor).toBeGreaterThanOrEqual(known(shop, at));
    expect(shop.at.askedMinor).toBeLessThanOrEqual(RECEIVED + provenOf(rows));
    // Ours: what left our center, but for a tax on top that no list has shown yet.
    const listed = new Set(rows.map((row) => row.transactionId));
    const onTop = shop.at.list
      .filter((entry) => !listed.has(entry.id))
      .reduce((sum, one) => sum + Math.max(0, one.outOfCenterMinor - one.deltaMinor), 0);
    expect(shop.at.outMinor).toBeLessThanOrEqual(RECEIVED + (ourCostMinor ?? NaN) + onTop);
    return view;
  });

// ---------- what the jobs of the later steps will do, from the rules that are there ----------

/** An answer comes 20 seconds after it was asked for: the two instants are never one. */
const answered = (at: number) => later(at + 1 / 3);
const read = (shop: Shop, at: number) => {
  shop.seenMinor = shop.at.balance;
  return inTx(shop.db, (tx) =>
    applyReading(tx, {
      accountId: shop.accountId,
      balanceMinor: shop.at.balance,
      minInMinor: null,
      maxBackMinor: null,
      spentMinor: known(shop, at),
      timeZone: shop.zone,
      day: dayOf(shop, at),
      month: dayOf(shop, at).slice(0, 7),
      askedAt: later(at),
      suspended: false,
      now: answered(at),
    }),
  );
};
/** The list from 35 days back; `hidden`: the last entries that TikTok does not show yet. */
const list = (shop: Shop, at: number, hidden = 0) =>
  inTx(shop.db, (tx) =>
    applyTransfers(tx, {
      accountId: shop.accountId,
      externalId: shop.at.externalId,
      currency: 'EUR',
      timeZone: shop.zone,
      entries: shop.at.list.slice(0, shop.at.list.length - hidden),
      spentMinor: known(shop, at),
      askedAt: later(at),
      long: true,
      now: answered(at),
    }),
  );

const claim = (tx: TenantWriteTx, shop: Shop, at: number, minor: number, balanceMinor: number) =>
  claimRow(tx, {
    accountId: shop.accountId,
    deltaMinor: minor,
    currency: 'EUR',
    cause: minor > 0 ? 'top_up' : 'lower',
    requestId: `r${at}`,
    balanceMinor,
    now: later(at),
  });
/** What a claim of money in may be, all of it asked again under the locks; null: none. */
const topUp = (shop: Shop, at: number): Promise<DepositFact | null> =>
  inTx(shop.db, async (tx) => {
    const account = await readAccount(tx, shop.accountId, 'for update');
    const { balance } = account;
    if (managedSpendingRefusal() !== null || balance?.balanceMinor == null) return null;
    const month = dayOf(shop, at).slice(0, 7);
    const figures = knownDays(shop, at);
    const put = putIn(
      moneyOf(account, { spentMinor: sumOf(figures), timeZone: shop.zone, now: later(at) }),
    );
    const { deltaMinor } = amountIn({
      needMinor: needOf(costsOf(shop, at), shop.accountId),
      balanceMinor: balance.balanceMinor,
      monthMinor: monthMinor({
        limitMinor: LIMIT,
        nextLimitMinor: null,
        figuresMonthMinor: sumOf(figures, (day) => day.startsWith(month)),
        putInMinor: put,
        balanceMinor: balance.balanceMinor,
        baseMinor: balance.baseMinor,
        spentBeforeMonthMinor: sumOf(figures, (day) => day.slice(0, 7) < month),
      }),
      freeMinor: freeMinor({
        receivedMinor: RECEIVED,
        costs: otherCosts(shop, at),
        putIns: [put],
      }),
      minInMinor: balance.minInMinor,
    });
    return deltaMinor === 0 ? null : claim(tx, shop, at, deltaMinor, balance.balanceMinor);
  });
const back = (shop: Shop, at: number, minor: number | 'all') =>
  inTx(shop.db, async (tx) => {
    const balanceMinor = (await readAccount(tx, shop.accountId)).balance?.balanceMinor ?? 0;
    const ask = minor === 'all' ? ({ how: 'all' } as const) : ({ how: 'amount', minor } as const);
    const deltaMinor = amountBack({ ask, balanceMinor, maxBackMinor: null });
    return claim(tx, shop, at, deltaMinor, balanceMinor);
  });
const claimed = (row: DepositFact | null): DepositFact => {
  if (row === null) throw new Error('nothing was claimed');
  return row;
};
const end = async (
  shop: Shop,
  at: number,
  row: DepositFact,
  to: EndInput['to'],
  failedHow: EndInput['failedHow'] = null,
) => {
  const more = { entry: null, netMinor: null, note: null, nextAt: null } as const;
  const { id: depositId, state: from, sentAt } = row;
  const input = { depositId, from, sentAt, to, failedHow, ...more, now: later(at) };
  return claimed(await inTx(shop.db, (tx) => endRow(tx, input)));
};

const taskAt = (shop: Shop, at: number) =>
  ({ tenantId: shop.id, platform: 'tiktok', now: later(at) }) as const;

/** What each day's job wrote off, by the number of the day. */
const writtenOff: { a: [number, number][]; b: [number, number][] } = { a: [], b: [] };

/**
 * The daily run of both, two hours after `NOW` of that day: what is spent today has left the balance and is in
 * no figure yet. The list is read every fifth day, the job writes off what it may, and tops up at once.
 */
async function days(from: number, to: number) {
  for (let n = from; n <= to; n += 1) {
    const at = n * DAY + 2 * HOUR;
    await both(async (shop) => {
      const today = dayOf(shop, at);
      if (today <= ENDS) shop.days.set(today, shop.at.spend(shop.dailyMinor));
      if (shop === a && today <= '2027-03-20') shop.google.set(today, 1_000);
      if (n % 5 === 0) await list(shop, at);
      expect(await read(shop, at)).toMatchObject({ written: true });
      const minor = await writeOffBy(shop, at, 'job');
      if (minor !== 0) writtenOff[shop === a ? 'a' : 'b'].push([n, minor]);
      const deposit = await topUp(shop, at + 1);
      if (deposit === null) return;
      shop.at.move(at + 1, deposit.deltaMinor);
      await end(shop, at + 2, deposit, 'done');
    });
    await point(at + 3);
  }
}

/** What was written off, with the figures of the day of the reading. */
async function writeOffBy(shop: Shop, at: number, by: 'staff' | 'job'): Promise<number> {
  const how = { timeZone: shop.zone, now: later(at) };
  const reading = writeOffReading(await stored(shop), { by, ...how });
  if (reading === null) return 0;
  const written = await inTx(shop.db, (tx) =>
    writeOff(tx, {
      accountId: shop.accountId,
      amountMinor: null,
      spentThrough: { day: reading.day, minor: spentThrough(shop, reading.day) },
      spentMinor: known(shop, at),
      by,
      note: null,
      ...how,
    }),
  );
  if (!written.ok) throw new Error(written.why);
  return written.writtenMinor;
}

describe('two tenants from their first deposit to the end', () => {
  it('with the gate shut no money goes in, and staff are told why', async () => {
    await both((shop) => read(shop, 0));
    expect(await both((shop) => topUp(shop, 1))).toEqual([null, null]);
    for (const seen of await point(2)) {
      expect(seen.spendingRefused).toMatchObject({ code: 'no_invoice_comparison' });
      const money = accountOf(seen);
      expect(money).toMatchObject({ putInMinor: 0, ourCostMinor: 0, rows: [] });
      // The account says it by itself too, and lets nobody think that money cannot come back.
      expect(money).toMatchObject({ mayAct: false, whyNot: 'no_invoice_comparison' });
      expect(money.back.whyNot).toBe('nothing_there');
    }
    expect([a.at.outMinor, b.at.outMinor]).toEqual([0, 0]);
  });

  it('money in: lost and found with tax inside, and answered with tax on top', async () => {
    registerInvoiceComparison('stand-in');
    // Six days of a week of seven budgets and a Sunday at 1.25: 8.25 times 30.07 and 30.13.
    const [first, ofB] = (await both((shop) => topUp(shop, 5))).map(claimed);
    if (first === undefined || ofB === undefined) throw new Error('two claims');
    expect([first.deltaMinor, ofB.deltaMinor]).toEqual([24_808, 24_858]);

    b.at.move(6, ofB.deltaMinor, { onTop: 4_000 });
    await end(b, 6, ofB, 'done');
    const lost = await end(a, 6, first, 'unknown');
    const [doubt] = await point(7);
    expect(accountOf(doubt)).toMatchObject({
      putInMinor: 24_808,
      whyNot: 'in_doubt',
      rows: [{ state: 'unknown', waitsFor: 'staff', whyNot: 'in_doubt' }],
    });
    expect(await topUp(a, 8)).toBeNull();
    expect(await inTx(a.db, (tx) => claim(tx, a, 8, 1_000, 0))).toBeNull();
    await days(0, 0);

    // A whole day and three complete lists have nothing: it counts as lost, and still as put in.
    const verdict = (at: number, completeReads: number) =>
      judgeDoubt({
        deltaMinor: lost.deltaMinor,
        sentAt: lost.sentAt ?? '',
        balanceBeforeMinor: 0,
        balanceSinceMinor: a.at.balance,
        completeReads,
        lastCompleteAt: later(at),
        now: later(at),
        pausedSeconds: 0,
      });
    await list(a, 12 * HOUR);
    expect(verdict(12 * HOUR, 2)).toBe('wait');
    await list(a, DAY + 30);
    expect(verdict(DAY + 30, 3)).toBe('silence');
    await end(a, DAY + 30, lost, 'failed', 'silence');
    const unclear = { ...taskAt(a, DAY + 30), code: 'deposit_unclear' } as const;
    await putAdsTask({ ...unclear, params: { accountId: a.accountId, depositId: lost.id } });
    const [silent] = await point(DAY + 31);
    expect(accountOf(silent)).toMatchObject({
      putInMinor: 24_808,
      rows: [{ waitsFor: 'staff', settle: { whyNot: 'twin_open', mayFrom: later(5 * DAY + 5) } }],
    });

    // The next one goes out beside it; the first arrives a day later, less TikTok's tax.
    await days(1, 1);
    // By then it is Wednesday for A: a week of seven budgets, then Sunday to Tuesday at 1.25 each, 10.75 times
    // 30.07. For B it is Tuesday: 9.5 times 30.13, less Monday's, which was read, and the 218.45 that lie there.
    const sent = await both(async (shop) => (await stored(shop)).rows.map((row) => row.deltaMinor));
    expect(sent).toEqual([
      [24_808, 32_326],
      [24_858, 3_013, 3_766],
    ]);
    a.at.move(2 * DAY, lost.deltaMinor, { inside: 1_500 });
    await days(2, 5);
    const { rows } = await stored(a);
    expect(rows.find((row) => row.id === lost.id)).toMatchObject({
      state: 'done',
      movedMinor: 24_808,
      netMinor: 23_308,
    });
    expect(await endAdsTask({ ...unclear, how: null })).toBe(true);
    const found = await point(5 * DAY + 3 * HOUR);
    expect(found.map((seen) => accountOf(seen).ourCostMinor)).toEqual([1_500, 4_000]);
  });

  it('tax out of the balance is written off by the job, once a list read later proves it', async () => {
    a.at.take(600);
    b.at.take(4_000);
    await days(6, 14);
    expect(writtenOff).toEqual({ a: [], b: [] });
    await days(15, 15);
    // B's 40.00 are more than 12 % of the 271.17 it spent in nine days: they wait for a person.
    expect(writtenOff).toEqual({ a: [[15, 600]], b: [] });
    const seen = (await point(15 * DAY + 3 * HOUR)).map(accountOf);
    expect(seen.map((one) => one.ourCostMinor)).toEqual([2_100, 4_000]);
    expect(seen.map((one) => one.writeOffMinor)).toEqual([0, 4_000]);
  });

  it('money back: answered at once, and lost and found', async () => {
    const at = 15 * DAY + 5 * HOUR;
    const putInOf = (seen: AccountDetail[]) => seen.map((one) => accountOf(one).putInMinor ?? NaN);
    const [first = NaN, second = NaN] = putInOf(await point(at));
    const [ofA, ofB] = (await both((shop) => back(shop, at, 5_000))).map(claimed);
    if (ofA === undefined || ofB === undefined) throw new Error('two claims');
    a.at.move(at, -5_000);
    b.at.move(at, -5_000);
    await end(a, at + 1, ofA, 'done');
    await end(b, at + 1, ofB, 'unknown');
    // In doubt it has not come back.
    const doubt = await point(at + 2);
    expect(putInOf(doubt)).toEqual([first - 5_000, second]);
    expect(doubt.map((one) => accountOf(one).rows[0]?.balanceBeforeMinor)).toEqual([
      a.seenMinor,
      b.seenMinor,
    ]);
    await list(b, at + HOUR);
    await read(b, at + HOUR);
    expect(putInOf(await point(at + HOUR + 1))).toEqual([first - 5_000, second - 5_000]);
  });

  const sentOn = async (shop: Shop, n: number) =>
    (await stored(shop)).rows.filter((row) => (row.sentAt ?? '') > later(n * DAY)).length;
  it('a write-off too large for the job waits until the spending bears it', async () => {
    await days(16, 23);
    // Five days and the next list later they are within what the job bears.
    expect(writtenOff.b).toEqual([[20, 4_000]]);
  });

  it('the limit of the month is used up, and nothing more goes in', async () => {
    await days(24, 29);
    // The limit is used up: what was spent and what lies there are the month's money, and no more.
    expect(await both((shop) => sentOn(shop, 25))).toEqual([0, 0]);
    for (const shop of [a, b]) {
      expect(sumOf(shop.days)).toBeLessThanOrEqual(LIMIT);
      expect(sumOf(shop.days)).toBeGreaterThan(LIMIT - shop.dailyMinor);
    }
  });

  it('the month turns for each in its own zone, and only then the next limit is there', async () => {
    const march = await both(stored);
    // 31 March 12:00 UTC: April in Auckland, March in Tijuana.
    await days(30, 30);
    const [turned, same] = await both(stored);
    expect(turned.balance).toMatchObject({
      baseMonth: '2027-04',
      baseMinor: march[0].balance?.outMinor,
    });
    expect(same.balance).toMatchObject({ baseMonth: '2027-03' });
    expect(await both((shop) => sentOn(shop, 25))).toEqual([1, 0]);
    await days(31, 31);
    expect((await stored(b)).balance).toMatchObject({ baseMonth: '2027-04' });
    expect(await sentOn(b, 25)).toBe(1);
  });

  const MARCH = '2027-03';
  const FEE = 1_000;
  it('the invoices of the month: a fee that fits, and a difference that is found and ended', async () => {
    await days(32, 33);
    const at = 33 * DAY + 5 * HOUR;
    const ledger = standInLedger();
    const inMarch = (days: ReadonlyMap<string, number>) =>
      sumOf(days, (day) => day.startsWith(MARCH));
    const google = await requestOf(a, 'google');
    const places = [
      { shop: a, platform: 'google', request: google, minor: inMarch(a.google) },
      {
        shop: b,
        platform: 'tiktok',
        request: await requestOf(b, 'tiktok'),
        minor: inMarch(b.days),
      },
    ] as const;
    const tell = async (n: 0 | 1, booked: number, fee: number) => {
      const { shop, platform, request, minor: counted } = places[n];
      const place = { tenantId: shop.id, accountId: request.accountId, platform, month: MARCH };
      await ledger.tell(place, { counted, booked, fee: [fee, fee] });
    };
    // Of B's spending one day is not booked yet.
    await tell(0, places[0].minor, FEE);
    await tell(1, places[1].minor - b.dailyMinor, 0);
    // Our own id of an account comes from the request, as it will.
    const source: InvoiceSource = {
      ...ledger.source,
      async accountOf({ tenantId, platform, externalId }) {
        const shop = [a, b].find((one) => one.id === tenantId);
        const row = shop && (await requestsOf(shop))[platform];
        return row?.externalId === externalId ? row.accountId : null;
      },
    };
    const store = async (n: 0 | 1, more: { invoicedMinor: number; tax?: number; was?: number }) => {
      const { platform, request } = places[n];
      const line = {
        externalId: request.externalId ?? '',
        invoicedMinor: more.invoicedMinor,
        surchargeMinor: null,
        taxMinor: more.tax ?? 0,
        currency: 'EUR',
        version: more.was ?? null,
      };
      const call = { platform, month: MARCH, lines: [line], setBy: STAFF, now: later(at) };
      await compareInvoices(source, call);
      return shown(n);
    };
    const shown = async (n: 0 | 1) => {
      const { shop, platform, request } = places[n];
      const [line] = await sql(
        `select tenant_id as "tenantId", platform, month, account_id as "accountId",
                external_id as "externalId", invoiced_minor::float8 as "invoicedMinor",
                surcharge_minor::float8 as "surchargeMinor", tax_minor::float8 as "taxMinor", currency,
                counted_minor::float8 as "countedMinor", ledger_minor::float8 as "ledgerMinor",
                unexplained_minor::float8 as "unexplainedMinor", why, ok,
                to_json(compared_at)#>>'{}' as "comparedAt", accepted_note as "acceptedNote",
                to_json(accepted_at)#>>'{}' as "acceptedAt", version
           from platform.ads_invoice_lines where platform = $1 and external_id = $2 and month = $3`,
        [platform, request.externalId, MARCH],
      );
      const stored = line as unknown as StoredInvoiceLine;
      const place = { tenantId: shop.id, accountId: request.accountId, platform, month: MARCH };
      const iso = (at: string | null) => at && new Date(at).toISOString();
      const staff = { id: STAFF, name: 'Staff' };
      return invoiceRowSchema.parse(
        invoiceRowOf({
          tenant: { id: shop.id, name: shop.name },
          line: {
            ...stored,
            comparedAt: iso(stored.comparedAt),
            acceptedAt: iso(stored.acceptedAt),
          },
          timeZone: shop.zone,
          expected: await source.expectedOf(place),
          setBy: staff,
          acceptedBy: stored.acceptedAt === null ? null : staff,
          mayMoney: true,
        }),
      );
    };

    expect(places[0].minor).toBe(19_000);
    expect(await store(0, { invoicedMinor: 20_000 })).toMatchObject({
      tenantId: a.id,
      accountId: google.accountId,
      verdict: 'fits',
      mediaMinor: 19_000,
      ourCostMinor: FEE,
    });

    // Before its line is there, B's account is one without an invoice.
    const missing = {
      tenant: { id: b.id, name: b.name },
      tenantId: b.id,
      platform: 'tiktok',
      month: MARCH,
      accountId: b.accountId,
      externalId: b.at.externalId,
      timeZone: b.zone,
      currency: null,
      mayMoney: true,
    } as const;
    const placeB = { ...missing, accountId: b.accountId };
    const row = missingInvoiceRowOf({
      ...missing,
      counted: await source.countedOf(placeB),
      ledger: await source.ledgerOf(placeB),
    });
    const { minor } = places[1];
    const short = minor - b.dailyMinor;
    expect(missingInvoiceRowSchema.parse(row)).toMatchObject({
      countedMinor: minor,
      ledgerMinor: short,
    });
    expect(await store(1, { invoicedMinor: minor + 900 })).toMatchObject({
      tenantId: b.id,
      verdict: 'differs',
      countedMinor: minor,
      ledgerMinor: short,
      unexplainedMinor: 900,
      why: [{ code: 'more' }, { code: 'ledger' }],
    });
    const open = async () =>
      (await point(at)).map((seen) =>
        seen.tasks.filter((task) => task.state === 'open').map(({ code, month }) => [code, month]),
      );
    expect(await open()).toEqual([[], [['invoice_mismatch', MARCH]]]);
    await tell(1, minor, 0);
    const taxed = await store(1, { invoicedMinor: minor, tax: 100, was: 1 });
    expect(taxed).toMatchObject({ verdict: 'differs', why: [{ code: 'tax_unusual' }] });
    const externalId = b.at.externalId;
    const line = {
      platform: 'tiktok',
      month: MARCH,
      externalId,
      by: STAFF,
      now: later(at),
    } as const;
    expect(await acceptTax({ ...line, version: 2, note: 'as agreed' })).toBe(true);
    expect(await shown(1)).toMatchObject({ verdict: 'fits', ourCostMinor: 100, whyNot: null });
    expect(await open()).toEqual([[], []]);
  });

  it('a Page is named and proven by A, sold, lost by A, and only then proven by B', async () => {
    await days(34, 36);
    const PAGE = '555000111222';
    const named = 36 * DAY + 6 * HOUR;
    await begin(a, 'meta', 'metametameta');
    await begin(b, 'meta', 'metametametb');
    expect(identityAllowed('meta', PAGE, null)).toBe(true);
    const name = (shop: Shop, at: number) =>
      inTx(shop.db, (tx) =>
        setIdentity(tx, {
          platform: 'meta',
          identityId: PAGE,
          proof: 'signed_in',
          now: later(at),
        }),
      );
    const asked = (at: number) =>
      ({ platform: 'meta', identityId: PAGE, askedAt: later(at), now: later(at) }) as const;
    const look = (shop: Shop, access: 'none' | 'granted', at: number) =>
      inTx(shop.db, (tx) =>
        takeAccess(tx, {
          ...asked(at),
          access,
          proved: (row) => proofOf(row, later(at)) !== null,
        }),
      );
    const prove = (shop: Shop, rule: typeof afterSignIn, at: number) =>
      inTx(shop.db, async (tx) => {
        const row = await lockRequest(tx, 'meta');
        if (row === null) throw new Error('no request');
        const patch = rule(row, later(at));
        return Object.keys(patch).length === 0 ? row : write(tx, 'meta', patch);
      });
    const next = async (shop: Shop, at: number, more: Partial<ProofFacts>) => {
      const none = { pageCheckSince: null, lastCompleteWithoutAt: null, refusedAt: null };
      const facts = { canSignIn: true, lastTriedAt: null, ...none, ...more };
      return nextProof(await requestOf(shop, 'meta'), facts, later(at));
    };
    const pages = async (at: number) =>
      (await point(at)).map((seen) => seen.accounts.find((one) => one.platform === 'meta')?.page);

    await name(a, named);
    expect(await look(a, 'none', named + 1)).toBe('ask_once');
    await inTx(a.db, (tx) =>
      noteAccess(tx, { ...asked(named + 2), access: 'none', askedByUs: true }),
    );
    expect(await look(a, 'none', named + 3)).toBe('wait');
    expect(await pages(named + 4)).toMatchObject([{ id: PAGE, state: 'asked', proof: null }, null]);
    await prove(a, afterSignIn, named + 5);
    expect(await look(a, 'granted', named + 6)).toBe('use');
    expect(await next(a, named + 7, { lastTriedAt: later(named + 5) })).toEqual({
      do: 'wait',
      until: later(named + 5 + 20 * HOUR),
    });
    expect(await pages(named + 7)).toMatchObject([
      { state: 'granted', proof: 'signed_in', provedFrom: later(named + 5) },
      null,
    ]);

    // Sold: the first list without the Page ends the proof, the second an hour later the hold.
    await days(37, 37);
    const sold = named + DAY;
    await prove(a, afterListWithout, sold);
    expect(await look(a, 'none', sold + 1)).toBe('nothing');
    expect(await pages(sold + 2)).toMatchObject([{ id: PAGE, proof: null }, null]);
    const once = { lastTriedAt: later(sold), lastCompleteWithoutAt: later(sold) };
    expect(await next(a, sold + 2, once)).toEqual({ do: 'page_choose' });
    await prove(a, afterListWithout, sold + HOUR);
    expect(await look(a, 'none', sold + HOUR + 1)).toBe('withdrawn');
    const twice = { lastTriedAt: later(sold + HOUR), lastCompleteWithoutAt: later(sold + HOUR) };
    expect(await next(a, sold + HOUR + 2, twice)).toEqual({ do: 'lost' });
    await inTx(a.db, (tx) => clearIdentity(tx, { platform: 'meta', now: later(sold + HOUR + 2) }));

    // B names it. We may use it already, but nobody asked B's owner and nothing proves it is B's.
    const bought = sold + 2 * HOUR;
    await name(b, bought);
    expect(await look(b, 'granted', bought + 1)).toBe('page_check');
    const check = { ...taskAt(b, bought + 1), platform: 'meta', code: 'page_check' } as const;
    await putAdsTask({ ...check, params: { accountId: (await requestOf(b, 'meta')).accountId } });
    const [, seen] = await point(bought + 2);
    expect(seen.tasks.at(-1)).toMatchObject({
      code: 'page_check',
      about: { kind: 'page', id: PAGE },
      whyNot: null,
    });
    // Not ours to use yet, so staff are not told that access was given.
    const page = seen.accounts.find((one) => one.platform === 'meta')?.page;
    expect(page).toMatchObject({ id: PAGE, state: 'asked', proof: null });
    await prove(b, afterSignIn, bought + 3);
    expect(await look(b, 'granted', bought + 4)).toBe('use');
    expect(await endAdsTask({ ...check, how: 'allow' })).toBe(true);
    // A list that A asked for while it had the Page, and a look at it, arrive now and change nothing.
    const before = await requestOf(a, 'meta');
    await prove(a, afterSignIn, sold - 1);
    expect(await look(a, 'granted', bought + 5)).toBeNull();
    expect(await requestOf(a, 'meta')).toEqual(before);
    expect(await pages(bought + 6)).toMatchObject([null, { id: PAGE, proof: 'signed_in' }]);
  });

  it('both leave at once, each held up in every step and by nothing of the other', async () => {
    await days(38, 41);
    const left = 41 * DAY + 4 * HOUR;
    const leaving = await both((shop) =>
      move(shop, 'tiktok', 'leaving', left, { closedBy: 'job' }),
    );
    expect(leaving.map((row) => row.leaveAt)).toEqual([later(left), later(left)]);
    /** What TADS will say, and what `getAccount` and the lead forms answer. */
    type World = Pick<LeaveFacts, 'lastChange' | 'lastDelivery' | 'leadsRead' | 'leadsAskedAt'> & {
      paused: { confirmed: boolean | null; at: string | null };
      campaigns: { readAt: string | null; notRemoved: number | null; untried: number | null };
      usable: boolean | null;
    };
    const start: World = {
      paused: { confirmed: null, at: null },
      campaigns: { readAt: later(left - DAY), notRemoved: 1, untried: 1 },
      lastChange: { at: later(left) },
      lastDelivery: { at: later(left - DAY) },
      usable: true,
      leadsRead: false,
      leadsAskedAt: null,
    };
    const worlds = new Map([a, b].map((shop) => [shop, { ...start }]));
    const say = (shop: Shop, more: Partial<World>) =>
      Object.assign(worlds.get(shop) as World, more);
    const factsOf = async (shop: Shop, at: number): Promise<LeaveFacts> => {
      const { paused, campaigns, usable, ...said } = worlds.get(shop) as World;
      const [request, { rows, balance }, tasks] = await Promise.all([
        requestOf(shop, 'tiktok'),
        stored(shop),
        tasksOf(shop),
      ]);
      const { accountId } = request;
      const ends = rows
        .flatMap((row) => (row.cause === 'loss' || row.endedAt === null ? [] : [row.endedAt]))
        .sort();
      const named = (code: string) => tasks.filter((task) => task.code === code);
      return {
        platform: 'tiktok',
        accountId,
        row: { accountId, closed: request.state === 'left', closedAt: null },
        closeSentAt: request.closeSentAt,
        closeTriedSince: request.closeTriedSince,
        givenUp: false,
        paused: { accountId, ...paused },
        zone: shop.zone,
        figures: { accountId, through: dayOf(shop, at - DAY) },
        money: {
          accountId,
          balanceMinor: balance?.balanceMinor ?? null,
          readAt: balance?.balanceReadAt ?? null,
          depositOpen: rows.some((row) => row.state === 'sending' || row.state === 'unknown'),
          depositEnded: { at: ends.at(-1) ?? null },
        },
        stuck: named('deposit_stuck')
          .filter((task) => task.state === 'open')
          .map((task) => (task.params.accountId as string | undefined) ?? null),
        campaigns: { accountId, ...campaigns },
        byHandTask: named('close_by_hand').length > 0,
        account: { accountId, usable },
        ended: request.state === 'left',
        ...said,
      };
    };
    const next = async (shop: Shop, at: number) =>
      nextLeaveStep(await factsOf(shop, at), later(at));
    const does = (step: string, task: string | null = null) => ({ do: step, task });
    const waits = (step: string, until: string | null = null) => ({ waitFor: step, until });
    const note = (shop: Shop, patch: Partial<RequestRow>) =>
      inTx(shop.db, async (tx) => {
        await lockRequest(tx, 'tiktok');
        await write(tx, 'tiktok', patch);
      });

    // (1) the pause, (2) the figures of the day of the pause.
    expect(await both((shop) => next(shop, left + 1))).toEqual([waits('pause'), waits('pause')]);
    for (const shop of [a, b]) say(shop, { paused: { confirmed: false, at: null } });
    expect(await both((shop) => next(shop, left + 2))).toEqual([does('pause'), does('pause')]);
    const paused = { confirmed: true, at: later(left + 10) };
    for (const shop of [a, b]) say(shop, { paused });
    expect(await both((shop) => next(shop, left + 11))).toEqual([
      waits('await_figures'),
      waits('await_figures'),
    ]);
    expect(await both(async (shop) => mayCancel(await factsOf(shop, left + 11)))).toEqual([
      true,
      true,
    ]);

    // (3) the money: A's comes back, B's never does and staff have to look.
    await days(42, 42);
    const at = 42 * DAY + 3 * HOUR;
    const lying = b.at.balance;
    expect(await both((shop) => next(shop, at))).toEqual([does('money_back'), does('money_back')]);
    const [ofA, ofB] = (await both((shop) => back(shop, at, 'all'))).map(claimed);
    if (ofA === undefined || ofB === undefined) throw new Error('two claims');
    expect([ofA.deltaMinor, ofB.deltaMinor]).toEqual([-a.at.balance, -lying]);
    expect(await both((shop) => next(shop, at))).toEqual([
      waits('money_back'),
      waits('money_back'),
    ]);
    a.at.move(at, ofA.deltaMinor);
    await end(a, at + 1, ofA, 'done');
    const unknown = await end(b, at + 1, ofB, 'unknown');
    const stuck = { ...taskAt(b, at + 2), code: 'deposit_stuck' } as const;
    await putAdsTask({ ...stuck, params: { accountId: b.accountId, depositId: unknown.id } });
    // The balance from before the transfer proves nothing, and B's task lets only B go on.
    expect(await both((shop) => next(shop, at + 3))).toEqual([waits('money_back'), does('remove')]);
    const ofBoth = { ...(await factsOf(a, at + 3)), stuck: [b.accountId] };
    expect(nextLeaveStep(ofBoth, later(at + 3))).toEqual(waits('money_back'));
    await read(a, at + 4);
    expect(await next(a, at + 5)).toEqual(does('remove'));
    await point(at + 5);

    // (4) the campaigns and the account: A's close, B's have to be closed by hand.
    const removing = at + HOUR;
    await both((shop) => note(shop, { closeSentAt: later(removing) }));
    expect(await both((shop) => next(shop, removing + 1))).toEqual([
      waits('remove'),
      waits('remove'),
    ]);
    expect(await both(async (shop) => mayCancel(await factsOf(shop, removing + 1)))).toEqual([
      false,
      false,
    ]);
    const lists = (notRemoved: number, untried: number, when: number) => ({
      campaigns: { readAt: later(when), notRemoved, untried },
    });
    say(a, lists(0, 0, removing + 2));
    say(b, lists(1, 0, removing + 2));
    const threeDays = later(left - DAY + 3 * DAY);
    expect(await both((shop) => next(shop, removing + 3))).toEqual([
      waits('close', threeDays),
      does('remove'),
    ]);
    const closing = left + 2 * DAY + 1;
    expect(await next(a, closing)).toEqual(does('close'));
    await note(a, { closeTriedSince: later(closing) });
    say(a, { usable: null });
    expect(await next(a, closing + 1)).toEqual(waits('close'));
    say(a, { usable: false });
    // (5) the last leads, for an hour at most, and the end.
    expect(await next(a, closing + 2)).toEqual(does('last_leads'));
    say(a, { leadsAskedAt: later(closing + 2) });
    expect(await next(a, closing + HOUR)).toEqual(does('last_leads'));
    expect(await next(a, closing + HOUR + 2)).toEqual(does('end'));
    const ends = async (shop: Shop, when: number) => {
      await move(shop, 'tiktok', 'left', when, { closedBy: 'job' });
      const slot = ['tiktok', shop.id, shop.at.externalId, later(when)] as const;
      expect(await platformApi().ads_slot_closed(...slot)).toBe(true);
      expect(await next(shop, when + 1)).toEqual(waits('end'));
    };
    await ends(a, closing + HOUR + 3);
    const [gone, stays] = await point(closing + HOUR + 4);
    expect([accountOf(gone).state, accountOf(stays).state]).toEqual(['left', 'leaving']);
    expect(accountOf(gone)).toMatchObject({ leftAtMostMinor: 0, whyNot: 'closed' });

    const tenDays = removing + 10 * DAY;
    say(b, lists(1, 0, tenDays));
    expect(await next(b, tenDays + 1)).toEqual(does('remove', 'close_by_hand'));
    const byHand = { ...taskAt(b, tenDays + 1), code: 'close_by_hand' } as const;
    await putAdsTask({ ...byHand, subject: b.at.externalId, params: null });
    expect(await next(b, tenDays + 2)).toEqual(does('close'));
    await note(b, { closeTriedSince: later(tenDays + 2) });
    const closed = tenDays + 10 * DAY + 3;
    say(b, { leadsRead: true });
    expect(await next(b, closed)).toEqual(does('end'));
    expect((await tasksOf(a)).some((task) => task.code === 'close_by_hand')).toBe(false);
    await ends(b, closed);

    // Nobody can read B's balance any more. Staff say that nothing came back, and bear what still lies there.
    await inTx(b.db, async (tx) => {
      await tx.query('update tenant.ads_balances set closed_at = $2 where account_id = $1::uuid', [
        b.accountId,
        later(closed),
      ]);
      await noteUnreadable(tx, { accountId: b.accountId, now: later(closed) });
    });
    const word = { depositId: unknown.id, was: 'failed', entryOf: null } as const;
    const settled = await inTx(b.db, (tx) =>
      settleDeposit(tx, {
        word,
        spentMinor: known(b, closed),
        timeZone: b.zone,
        note: 'not on the page',
        now: later(closed + 1),
      }),
    );
    expect(settled).toEqual({ ok: true, reversedMinor: 0 });
    expect(await endAdsTask({ ...stuck, how: null })).toBe(true);
    await both((shop) => list(shop, closed + 6 * DAY));
    const [, before] = await point(closed + 7 * DAY + 1);
    // "At most" still has the 40.00 that were written off in March: nobody proves that they are gone.
    expect(accountOf(before)).toMatchObject({
      writeOffMinor: lying,
      leftAtMostMinor: lying + 4_000,
    });
    expect(await writeOffBy(b, closed + 7 * DAY + 1, 'job')).toBe(0);
    expect(await writeOffBy(b, closed + 7 * DAY + 1, 'staff')).toBe(lying);
    expect(b.at.balance).toBe(lying);
  });

  it('at the end every unit is spending of a customer or our cost', async () => {
    const at = 80 * DAY;
    const seen = await point(at);
    const sum = (of: (one: AccountDetail) => number | null) =>
      seen.reduce((total, one) => total + (of(one) ?? NaN), 0);
    const spent = a.at.spent + b.at.spent;
    expect(sum((one) => accountOf(one).spentMinor)).toBe(spent);
    // What they put in is what was spent there, and the rest is theirs again.
    expect(sum((one) => accountOf(one).putInMinor)).toBe(spent);
    expect(sum((one) => one.money.freeMinor)).toBe(2 * RECEIVED - spent - sumOf(a.google));
    expect(a.at.outMinor + b.at.outMinor).toBe(spent + sum((one) => accountOf(one).ourCostMinor));
    // Of our cost at TikTok, what it took as tax and what it kept of B.
    expect(sum((one) => accountOf(one).ourCostMinor)).toBe(a.at.tax + b.at.tax + b.at.balance);
    expect(a.at.balance).toBe(0);
  });
});
