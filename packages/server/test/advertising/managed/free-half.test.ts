// The free half of managed advertising together (TADMS00): the tenant's tables, the slots, tasks and
// closed accounts of the platform, and the rules, two tenants at once from the saved details to a made
// account and its money, until one of them is deleted. What a platform would answer is invented here;
// nothing is sent. The daily look and the look at closed accounts go over a whole platform, so the file
// works in a scratch database: every connection of the process is pointed at it before the first use.
import {
  authDb,
  commitChange,
  getTenantDb,
  platformApi,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  scratchDatabases,
} from '../../../../db/test/dated/scratch.ts';
import { deleteTenant } from '../../../../server-admin/src/procedures/delete.ts';
import { judgeSearch } from '../../../src/advertising/managed/account-doubt.ts';
import {
  accountsToOpen,
  type ChoiceInput,
  mayStillSend,
  platformStates,
} from '../../../src/advertising/managed/choose-rules.ts';
import {
  type AccountMoney,
  type DepositFact,
  putIn,
} from '../../../src/advertising/managed/deposit-amount.ts';
import { matchTransfers } from '../../../src/advertising/managed/deposit-match.ts';
import {
  type DetailSource,
  missingFor,
  readDetails,
  type SaveDetailsInput,
  saveDetails,
} from '../../../src/advertising/managed/details.ts';
import { nextLookAt } from '../../../src/advertising/managed/look-times.ts';
import { firstReason, REQUEST_REASONS } from '../../../src/advertising/managed/reasons.ts';
import {
  type MoveInput,
  newRequestChange,
  REQUEST_STATES,
  type RequestRow,
  readRequests,
  requestChange,
} from '../../../src/advertising/managed/request.ts';
import { MANAGED_PLATFORMS } from '../../../src/advertising/managed/rules.ts';
import { managedSetting } from '../../../src/advertising/managed/settings.ts';
import {
  type AdsTaskCode,
  endAdsTask,
  putAdsTask,
  TASKS,
  tenantTasks,
} from '../../../src/advertising/managed/tasks.ts';
import { tradeState } from '../../../src/advertising/managed/trade-check.ts';
import { actor, inTx, later, NOW } from './support.ts';

const scratch = scratchDatabases('erp_ads_free_');
let owner: ReturnType<ScratchDb['connect']>;
const sql = async (text: string, params: unknown[] = []) => [
  ...(await owner.unsafe(text, params as never[])),
];

beforeAll(async () => {
  const scratchDb = await scratch.createMigrated();
  for (const [name, url] of Object.entries(scratchDb.env)) vi.stubEnv(name, url);
  owner = scratchDb.connect('migrator');
  await sql(
    `insert into platform.databases (id, region) values ('main', 'eu') on conflict do nothing`,
  );
  const settings = {
    opening: { all: true, tiktok: true },
    tiktokTrades: { bakery: '290000000000000001' },
  };
  for (const [key, value] of Object.entries(settings)) {
    await sql(
      'insert into platform.ads_managed_settings (key, value) values ($1, $2::text::jsonb)',
      [key, JSON.stringify(value)],
    );
  }
}, SCRATCH_TIMEOUT_MS);
afterAll(() => {
  vi.unstubAllEnvs();
});

interface Customer {
  id: string;
  db: TenantDb;
  name: string;
  marker: string;
  /** The platform's id of its account: long enough that a JavaScript number could not hold it. */
  externalId: string;
  deposits: DepositFact[];
}

const customer = async (name: string, marker: string, externalId: string): Promise<Customer> => {
  const { tenantId } = await createTestTenant();
  return { id: tenantId, db: getTenantDb(tenantId), name, marker, externalId, deposits: [] };
};

/** One TikTok deposit; what is not given is money in that is done and found in the list. */
const deposit = (over: Partial<DepositFact> & { deltaMinor: number }): DepositFact => ({
  id: newId(),
  movedMinor: null,
  cause: over.deltaMinor > 0 ? 'top_up' : 'lower',
  state: 'done',
  failedHow: null,
  sentAt: NOW,
  transactionId: null,
  transfer: true,
  // TikTok's amount without tax is written and read by the store of the deposits (TADMS18d), not here.
  netMinor: null,
  endedAt: over.state === undefined || over.state === 'done' ? NOW : null,
  ...over,
});

const details = (c: Customer): SaveDetailsInput['values'] => ({
  legal_name: `${c.name} GmbH`,
  country: 'DE',
  street: `${c.name}weg 1`,
  city: 'Hamburg',
  website_url: `https://${c.name.toLowerCase()}.example`,
  time_zone: 'Europe/Berlin',
  trade: 'bakery',
});

const requestOf = async (c: Customer): Promise<RequestRow> => {
  const [row, ...more] = await readRequests(c.db);
  if (row === undefined || more.length > 0) throw new Error('not one request');
  return row;
};
/** One move of the tenant's request from where it stands. */
const move = async (c: Customer, to: MoveInput['to'], set: MoveInput['set'], now: string) => {
  const { state: from, attempt } = await requestOf(c);
  const input: MoveInput = { platform: 'tiktok', from, attempt, to, set, now };
  return (await commitChange(c.db, requestChange(actor, input))).after;
};

/** What the choice asks of this tenant, from its own row: the members fit without a cast. */
const choiceOf = (row: RequestRow | null, now: string): ChoiceInput => ({
  now,
  tenant: 'on',
  only: 'tiktok',
  wanted: null,
  noAnswerSince: null,
  platforms: Object.fromEntries(
    MANAGED_PLATFORMS.map((platform) => [
      platform,
      {
        canOpen: platform === 'tiktok',
        request: row &&
          row.platform === platform && {
            accountId: row.accountId,
            state: row.state,
            reason: row.reason,
            waitingSince: row.reasonSince,
            waitsFor: null,
            passedOverAt: row.passedOverAt,
            wantedBy: row.wantedBy,
            barredAt: row.barredAt,
          },
        managedAccountId: null,
        connectedAccountId: null,
      },
    ]),
  ) as ChoiceInput['platforms'],
});

/** The stored deposits and the last look at the money of one account, in the shape of the rules. */
const moneyOf = (db: TenantDb, accountId: string, spentMinor: number): Promise<AccountMoney> =>
  db.read(async (tx) => {
    const rows = await tx.query<
      Omit<DepositFact, 'sentAt' | 'endedAt' | 'netMinor'> & {
        sentAt: Date | null;
        endedAt: Date | null;
      }
    >(
      `select id, delta_minor::float8 as "deltaMinor", moved_minor::float8 as "movedMinor", cause,
              state, failed_how as "failedHow", sent_at as "sentAt",
              transaction_id as "transactionId", is_transfer as transfer,
              ended_at as "endedAt"
         from tenant.ads_deposits where account_id = $1::uuid order by id`,
      [accountId],
    );
    const [balance] = await tx.query<{ seen: number | null }>(
      'select seen_minor::float8 as seen from tenant.ads_balances where account_id = $1::uuid',
      [accountId],
    );
    return {
      rows: rows.map((row) => ({
        ...row,
        netMinor: null,
        sentAt: row.sentAt?.toISOString() ?? null,
        endedAt: row.endedAt?.toISOString() ?? null,
      })),
      spentMinor,
      seenMinor: balance?.seen ?? null,
    };
  });

const store = (c: Customer, accountId: string, seenMinor: number) =>
  inTx(c.db, async (tx) => {
    for (const d of c.deposits) {
      await tx.query(
        `insert into tenant.ads_deposits
           (tenant_id, id, account_id, delta_minor, moved_minor, currency, cause, state, request_id,
            sent_at, balance_minor, transaction_id, failed_how, ended_at, is_transfer)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, 'EUR', $6, $7, $2::uuid::text, $8, 0, $9, $10,
                 $11, $12)`,
        [
          tx.tenantId,
          d.id,
          accountId,
          d.deltaMinor,
          d.movedMinor,
          d.cause,
          d.state,
          d.sentAt,
          d.transactionId,
          d.failedHow,
          d.endedAt,
          d.transfer,
        ],
      );
    }
    await tx.query(
      `insert into tenant.ads_balances
         (tenant_id, account_id, balance_minor, balance_read_at, seen_minor)
       values ($1::uuid, $2::uuid, 0, $3, $4)`,
      [tx.tenantId, accountId, NOW, seenMinor],
    );
  });

/** The tables of the track in schema `tenant`, with how many rows this reader is shown. */
const visible = (db: TenantDb) =>
  db.read(async (tx: TenantReadTx) => {
    const count = async (table: string) =>
      Number((await tx.query<{ n: number }>(`select count(*)::int as n from ${table}`))[0]?.n);
    return {
      advertisers: await count('tenant.ads_advertisers'),
      requests: await count('tenant.ads_account_requests'),
      balances: await count('tenant.ads_balances'),
      deposits: await count('tenant.ads_deposits'),
    };
  });

/** Everything of one tenant up to its money, as the later steps will go through it. */
async function opened(c: Customer): Promise<RequestRow> {
  const at = { tenantId: c.id, platform: 'tiktok', now: NOW } as const;

  // The details: what is missing goes into the tenant's task with the names the rule gave.
  const data = { ...at, platform: null, code: 'advertiser_data' } as const;
  const missing = missingFor(await readDetails(c.db), 'tiktok');
  expect(missing).toEqual(Object.keys(details(c)));
  await putAdsTask({ ...data, params: { missing } });
  expect(await tenantTasks(c.id)).toEqual([
    { code: 'advertiser_data', platform: null, params: { missing } },
  ]);
  await saveDetails(c.db, actor, { values: details(c), source: 'tenant', now: NOW });
  const known = await readDetails(c.db);
  expect(missingFor(known, 'tiktok')).toEqual([]);
  expect(await endAdsTask({ ...data, how: null })).toBe(true);
  expect(await tenantTasks(c.id)).toEqual([]);
  const trade = tradeState({
    trade: known.members.trade.value,
    tradeAllowed: known.tradeAllowed,
    heldTrades: await managedSetting('heldTrades'),
    tiktokTrades: await managedSetting('tiktokTrades'),
    platform: 'tiktok',
  });
  expect(trade).toBe('ok');

  // The request begins where the choice says so, and is ready when no reason holds.
  expect(accountsToOpen(choiceOf(null, NOW)).begin).toEqual(['tiktok']);
  const wanted = { platform: 'tiktok', marker: c.marker, wantedBy: 'choice', now: NOW } as const;
  const fresh = (await commitChange(c.db, newRequestChange(actor, wanted))).after;
  expect(fresh).toMatchObject({ state: 'waiting', reason: 'not_started', reasonSince: NOW });
  const reasons = Object.fromEntries(REQUEST_REASONS.map((r) => [r, false])) as Parameters<
    typeof firstReason
  >[0];
  expect(firstReason({ ...reasons, shut: !(await managedSetting('opening')).tiktok })).toBeNull();
  const ready = await move(c, 'ready', {}, NOW);
  expect(platformStates(choiceOf(ready, NOW)).states).toContainEqual({
    id: fresh.accountId,
    platform: 'tiktok',
    state: 'preparing',
  });

  // The place, the claim, and an answer that never came.
  expect(mayStillSend(choiceOf(ready, NOW), 'tiktok')).toBe(true);
  expect(await platformApi().ads_slot_take('tiktok', c.id, false, NOW)).toBe('taken');
  const sent = await move(c, 'sending', {}, NOW);
  expect(sent).toMatchObject({ attempt: 1, sentAt: NOW, reason: null });
  const nextAt = nextLookAt({ sentAt: NOW, now: NOW, pausedSeconds: sent.pausedSeconds });
  const lost = await move(c, 'unknown', { nextAt }, NOW);
  expect(lost).toMatchObject({ state: 'unknown', nextAt: later(5) });

  // The search finds the account by its marker; the place gets it, then the request.
  const search = {
    marker: lost.marker,
    currency: 'EUR',
    completeReads: lost.missingReads,
    lastCompleteAt: lost.lastCompleteAt,
    sentAt: lost.sentAt ?? '',
    now: later(5),
    pausedSeconds: lost.pausedSeconds,
    attempt: lost.attempt,
  };
  expect(judgeSearch({ ...search, hits: [] })).toEqual({ kind: 'wait' });
  const hit = { accountId: c.externalId, currency: 'EUR', hasRoute: false };
  const others = { accountId: '7000000000000009999', currency: 'EUR', hasRoute: false };
  expect(
    judgeSearch({
      ...search,
      hits: [
        { ...others, name: 'Somebody [zzzzzzzzzzzz]' },
        { ...hit, name: `${c.name} GmbH [${c.marker}]` },
      ],
    }),
  ).toEqual({ kind: 'ours', accountId: c.externalId, others: [] });
  expect(
    await platformApi().ads_slot_used(
      'tiktok',
      c.id,
      c.externalId,
      null,
      'EUR',
      'Europe/Berlin',
      later(5),
    ),
  ).toBe(true);
  const made = await move(c, 'made', { externalId: c.externalId, madeHow: 'api' }, later(5));
  expect(made).toMatchObject({ state: 'made', madeAt: later(5), externalId: c.externalId });

  // A staff task of our account, and one of the platform's.
  for (const task of [
    { code: 'smart_plus', subject: made.accountId, params: null },
    { code: 'deposit_outside', subject: c.externalId, params: { depositId: newId() } },
  ] as const) {
    await putAdsTask({ ...at, ...task });
  }
  expect(await tenantTasks(c.id)).toEqual([]);
  const smart = { ...at, code: 'smart_plus', subject: made.accountId, how: null } as const;
  expect([await endAdsTask(smart), await endAdsTask(smart)]).toEqual([true, false]);
  return made;
}

describe('two tenants from their details to their money', () => {
  let a: Customer;
  let b: Customer;
  let ofA: RequestRow;
  let ofB: RequestRow;

  beforeAll(async () => {
    a = await customer('Alster', 'aaaabbbbcccc', '7000000000000000001');
    b = await customer('Bille', 'ddddeeeeffff', '7000000000000000002');
  });

  it('both go from waiting to made at the same time, each with its own place and account', async () => {
    [ofA, ofB] = await Promise.all([opened(a), opened(b)]);
    const places = await sql(
      `select tenant_id, state, external_id, currency from platform.ads_slots order by external_id`,
    );
    expect(places).toEqual([
      { tenant_id: a.id, state: 'used', external_id: a.externalId, currency: 'EUR' },
      { tenant_id: b.id, state: 'used', external_id: b.externalId, currency: 'EUR' },
    ]);
  });

  it('the deposits come back as they were stored, and count as they should', async () => {
    // In: 100.00 (119.00 with tax) and 50.00 in doubt, both counted; back: 30.00. 119 + 50 - 30.
    a.deposits = [
      deposit({ deltaMinor: 10_000, movedMinor: 11_900, transactionId: '9001' }),
      deposit({ deltaMinor: -3_000, movedMinor: -3_000, transactionId: '9002' }),
      deposit({ deltaMinor: 5_000, state: 'unknown' }),
    ];
    // In: 20.00 and 10.00; what TikTok does not call a transfer has not come back. 20 + 10.
    b.deposits = [
      deposit({ deltaMinor: 2_000, movedMinor: 2_000, transactionId: '9001' }),
      deposit({ deltaMinor: 1_000 }),
      deposit({ deltaMinor: -500, cause: 'outside', transfer: false, transactionId: '9003' }),
    ];
    await Promise.all([store(a, ofA.accountId, 4_000), store(b, ofB.accountId, 0)]);
    const moneyA = await moneyOf(a.db, ofA.accountId, 2_500);
    const moneyB = await moneyOf(b.db, ofB.accountId, 0);
    expect(moneyA).toStrictEqual({ rows: a.deposits, spentMinor: 2_500, seenMinor: 4_000 });
    expect(moneyB).toStrictEqual({ rows: b.deposits, spentMinor: 0, seenMinor: 0 });
    expect([putIn(moneyA), putIn(moneyB)]).toEqual([13_900, 3_000]);

    // TikTok's list has the one in doubt: it is that row's, and no other tenant's.
    const entry = {
      id: '9004',
      accountId: a.externalId,
      deltaMinor: 5_000,
      outOfCenterMinor: 5_950,
      at: later(1),
      transfer: true,
    };
    expect(matchTransfers(a.externalId, moneyA.rows, [entry])).toEqual({
      matched: [{ depositId: a.deposits[2]?.id, entry, netMinor: 5_000 }],
      outside: [],
    });
    expect(() => matchTransfers(b.externalId, moneyB.rows, [entry])).toThrow('another account');
  });

  it('neither sees or takes what is the other’s', async () => {
    const own = { advertisers: 1, requests: 1, balances: 1, deposits: 3 };
    expect([await visible(a.db), await visible(b.db)]).toEqual([own, own]);
    expect(await moneyOf(b.db, ofA.accountId, 0)).toEqual({
      rows: [],
      spentMinor: 0,
      seenMinor: null,
    });
    const api = platformApi();
    const used = (id: string, externalId: string) =>
      api.ads_slot_used('tiktok', id, externalId, null, null, null, later(6));
    expect([await used(b.id, a.externalId), await used(a.id, b.externalId)]).toEqual([
      false,
      false,
    ]);
    expect(await api.ads_slot_closed('tiktok', b.id, a.externalId, later(6))).toBe(false);
    const outside = { platform: 'tiktok', code: 'deposit_outside', how: null, now: NOW } as const;
    expect(await endAdsTask({ ...outside, tenantId: b.id, subject: a.externalId })).toBe(false);
    // Both accounts are open: nobody but their tenants looks after them.
    expect(await api.ads_watch_next('tiktok', later(6))).toBeNull();
  });

  it('A is deleted: its account stays blocked and is watched without it, and nothing of B changes', async () => {
    const api = platformApi();
    const staff = platformApi('admin');
    for (const c of [a, b]) await api.ads_need_put('tiktok', c.id, 700, NOW);
    expect(await api.ads_need_sum('tiktok')).toBe(1_400);
    const stateOfB = async () => ({
      request: await requestOf(b),
      money: await moneyOf(b.db, ofB.accountId, 0),
      details: await readDetails(b.db),
      slot: await sql('select to_jsonb(s) from platform.ads_slots s where tenant_id = $1', [b.id]),
      tasks: await sql('select to_jsonb(t) from platform.ads_tasks t where tenant_id = $1', [b.id]),
    });
    const before = await stateOfB();
    expect([before.slot.length, before.tasks.length]).toEqual([1, 3]);

    await deleteTenant(a.id);

    const [left] = await sql(
      `select tenant_id, state, closed_at is not null as closed
         from platform.ads_slots where external_id = $1`,
      [a.externalId],
    );
    expect(left).toEqual({ tenant_id: null, state: 'used', closed: true });
    expect(await sql('select 1 from platform.ads_tasks where tenant_id = $1', [a.id])).toEqual([]);
    expect(
      await sql(
        `select 1 from tenant.ads_deposits where tenant_id = $1 union all
         select 1 from tenant.ads_balances where tenant_id = $1 union all
         select 1 from tenant.ads_account_requests where tenant_id = $1 union all
         select 1 from tenant.ads_advertisers where tenant_id = $1`,
        [a.id],
      ),
    ).toEqual([]);
    expect(await stateOfB()).toEqual(before);

    // The platform's own job is given this account, once, and never B's.
    const watch = await api.ads_watch_next('tiktok', NOW);
    expect(watch).toMatchObject({ externalId: a.externalId, currency: 'EUR', closed: true });
    expect(JSON.stringify(watch)).not.toContain(a.id);
    expect(await api.ads_watch_next('tiktok', NOW)).toBeNull();
    const closed = [{ externalId: a.externalId, tenantId: null, readAt: NOW, readOkAt: null }];
    expect(await staff.ads_closed_accounts()).toMatchObject(closed);
    expect(await api.ads_need_sum('tiktok')).toBe(700);

    // It is known for good, so nobody gets it, and it still counts at the platform.
    expect(await api.ads_unknown_accounts('tiktok', [a.externalId, b.externalId, '42'])).toEqual([
      '42',
    ]);
    const c = await customer('Celle', 'gggghhhhiiii', a.externalId);
    expect(await api.ads_slot_take('tiktok', c.id, false, NOW)).toBe('taken');
    expect(await api.ads_slot_used('tiktok', c.id, a.externalId, null, null, null, NOW)).toBe(
      false,
    );
    await api.ads_look_note('tiktok', later(10), [a.externalId, b.externalId]);
    expect(await api.ads_look_end('tiktok', later(10))).toEqual({ gone: 0, used: 2 });
    // B is closed, too, without being deleted: from then on its account is watched as well.
    await authDb('admin').query(
      `update platform.tenants set status = 'closed', closed_at = $2::timestamptz where id = $1`,
      [b.id, NOW],
    );
    expect(await api.ads_watch_next('tiktok', later(10))).toMatchObject({
      externalId: b.externalId,
      closed: false,
    });
  });
});

describe('what a table allows is what the rules know', () => {
  /** The words a check of the database names, in its order. */
  const words = async (constraint: string): Promise<string[]> => {
    const [row] = await sql(
      `select pg_get_constraintdef(c.oid) as def from pg_constraint c where c.conname = $1`,
      [constraint],
    );
    return [...String(row?.def).matchAll(/'([a-z_]+)'/g)].map((m) => String(m[1]));
  };
  /** The keys of a record: the compiler asks for every member of the type, and for no other. */
  const every = <T extends string>(of: Record<T, true>) => Object.keys(of);

  it.each<[string, readonly string[]]>([
    ['ads_account_requests_platform_check', MANAGED_PLATFORMS],
    ['ads_slots_platform_check', MANAGED_PLATFORMS],
    ['ads_tasks_platform_check', MANAGED_PLATFORMS],
    ['ads_invoice_lines_platform_check', MANAGED_PLATFORMS],
    ['ads_account_requests_state_check', REQUEST_STATES],
    [
      'ads_account_requests_wanted_by_check',
      every<RequestRow['wantedBy']>({ choice: true, asked: true }),
    ],
    [
      'ads_account_requests_made_how_check',
      every<NonNullable<RequestRow['madeHow']>>({ api: true, hand: true }),
    ],
    [
      'ads_account_requests_identity_state_check',
      every<RequestRow['identityState']>({ none: true, asked: true, granted: true }),
    ],
    [
      'ads_account_requests_identity_proof_check',
      every<NonNullable<RequestRow['identityProof']>>({ signed_in: true, staff: true }),
    ],
    [
      'ads_deposits_cause_check',
      every<DepositFact['cause']>({
        top_up: true,
        lower: true,
        idle: true,
        stopped: true,
        leaving: true,
        staff: true,
        outside: true,
        loss: true,
      }),
    ],
    [
      'ads_deposits_state_check',
      every<DepositFact['state']>({
        ready: true,
        sending: true,
        unknown: true,
        done: true,
        failed: true,
      }),
    ],
    [
      'ads_deposits_failed_how_check',
      every<NonNullable<DepositFact['failedHow']>>({ answer: true, silence: true, staff: true }),
    ],
    ['ads_tasks_for_check', every<(typeof TASKS)['refused']['for']>({ staff: true, tenant: true })],
    [
      'ads_tasks_answer_check',
      every<NonNullable<(typeof TASKS)['refused']['answers'][number]>>({
        allow: true,
        refuse: true,
        again: true,
        give_up: true,
      }),
    ],
  ])('%s', async (constraint, known) => {
    expect(await words(constraint)).toEqual([...known]);
  });

  it('the sources of the details', async () => {
    const known = every<DetailSource>({
      tenant: true,
      entity: true,
      stripe: true,
      knowledge: true,
      staff: true,
    });
    const [row] = await sql(
      `select pg_get_constraintdef(oid) as def from pg_constraint
        where conname = 'ads_advertisers_sources_known'`,
    );
    const inPath = [...String(row?.def).matchAll(/@ == "([a-z]+)"/g)].map((m) => String(m[1]));
    expect(inPath).toEqual(known);
  });

  it('the tasks that the database puts by itself are in the list, for staff, with an account as subject', async () => {
    const put = await sql(
      `select p.proname as name, regexp_matches(p.prosrc,
                'ads_task_put\\(.*?''(staff|tenant)'',\\s*''([a-z_]+)''', 'g') as found
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname like 'ads\\_%'`,
    );
    const codes = put.map((row) => row.found as [string, AdsTaskCode]);
    expect([...new Set(codes.map(([, code]) => code))].sort()).toEqual([
      'account_gone',
      'close_by_hand',
    ]);
    for (const [forWhom, code] of codes) {
      expect(TASKS[code as keyof typeof TASKS], code).toMatchObject({
        for: forWhom,
        subject: 'external_id',
      });
    }
  });
});
