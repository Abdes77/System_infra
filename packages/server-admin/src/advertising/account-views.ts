// What staff are told about an account at a platform, and all of one customer (TADMS26c; Q41.1215,
// Q41.1226, Q41.1250, Q41.1266). Pure, as views.ts. A list row and the entry of the detail are built
// from the same facts, so that they never say two things of one account.
import {
  ACCOUNT_REASONS,
  type AccountDetail,
  type AccountEntry,
  type AccountRow,
  PROTECTIONS,
} from '@erp/api-contract-admin';
import type { AdsClosedAccount } from '@erp/db';
import {
  accountName,
  DETAIL_MEMBERS,
  type DetailMember,
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  managedText,
  PLATFORM_RULES,
  proofOf,
  REQUIRED_MEMBERS,
  type RequestRow,
  tradeOf,
} from '@erp/server';
import {
  type AccountMoneyFacts,
  type AccountState,
  checkRows,
  depositAccountOf,
  errorOf,
  leftAtMostOf,
  ownRow,
  pauseAmong,
  type StopFact,
} from './money-views.ts';
import {
  actOf,
  currencyOf,
  type Named,
  type Refusal,
  spendingRefusedOf,
  type TaskFacts,
  taskRowOf,
} from './views.ts';

export interface AccountFacts {
  /** Null: the customer is deleted, and only the closed account is left. */
  tenant: Named | null;
  platform: ManagedPlatform;
  /** `tenant.ads_account_requests`; null: never asked for, or the customer is gone. */
  request: RequestRow | null;
  /** This account is closed and only watched; null: it is not. */
  closed: AdsClosedAccount | null;
  /** The legal name that the name to type is made of; null: not known. */
  legalName: string | null;
  currency: string | null;
  timeZone: string | null;
  stops: readonly StopFact[];
  /** What TADS's `protectionOf` answers; not there: nobody was asked. */
  protection?: { kind: string; reason: string | null; reasonText: string | null };
  /** The open tasks of this customer about this account. */
  openTasks: readonly {
    tenantId: string | null;
    platform: ManagedPlatform | null;
    for: 'staff' | 'tenant';
    code: string;
  }[];
  /** The money of the account where ours can lie there; null: nobody read it. */
  money: AccountMoneyFacts | null;
  /** The known spending of the account (TADS); null: not known. */
  spentMinor: number | null;
  mayManage: boolean;
  mayMoney: boolean;
  now: string;
}

/** Who has to end a reason; one that is not here ends by itself, or waits for the platform. */
const REASON_WAITS: Readonly<
  Partial<Record<(typeof ACCOUNT_REASONS)[number], 'staff' | 'tenant'>>
> = {
  not_started: 'tenant',
  shut: 'staff',
  details: 'tenant',
  trade_check: 'staff',
  trade_value: 'staff',
  identity: 'tenant',
  funds: 'tenant',
  manager: 'staff',
  billing: 'staff',
  mistake: 'staff',
  unclear: 'staff',
  by_hand: 'staff',
};

function check(facts: AccountFacts): void {
  const { tenant, request, closed, money, platform } = facts;
  const tenantId = tenant?.id ?? null;
  ownRow(tenantId, [...(request ? [request] : []), ...facts.openTasks, ...facts.stops]);
  // A slot that lost its customer names none. Then only the request with its account, looked at below,
  // says that it was this customer's; without one it is shown as nobody's.
  if (closed && (closed.tenantId !== null || request === null)) ownRow(tenantId, [closed]);
  if (money) {
    ownRow(tenantId, [{ tenantId: money.tenant.id }]);
    checkRows(money);
  }
  const other =
    (request && request.platform !== platform) ||
    (closed && closed.platform !== platform) ||
    (money && money.platform !== platform) ||
    (money && request && money.accountId !== request.accountId) ||
    (closed && request && closed.externalId !== request.externalId) ||
    (closed && money && money.externalId !== closed.externalId);
  if (other) throw new TypeError('a row is of another account than the answer');
}

const stateOf = ({ request, closed }: AccountFacts): AccountState =>
  closed ? 'closed' : (request?.state ?? 'none');

function sinceOf({ request, closed }: AccountFacts): string | null {
  if (closed) return closed.since;
  if (!request) return null;
  const since = {
    waiting: request.reasonSince,
    ready: null,
    sending: request.sentAt,
    unknown: request.sentAt,
    made: request.madeAt,
    open: request.openedAt,
    refused: request.barredAt,
    leaving: request.leaveAt,
    left: null,
  };
  return since[request.state];
}

function waitsForOf(facts: AccountFacts, state: AccountState, reason: string | null) {
  const open = facts.openTasks.filter((task) => task.platform === facts.platform);
  if (state === 'waiting') {
    // The Page is the customer's to name, but its check is ours.
    if (reason === 'identity' && open.some((task) => task.code === 'page_check')) return 'staff';
    return REASON_WAITS[reason as keyof typeof REASON_WAITS] ?? null;
  }
  // In every other state an open task says it: `account_unclear` beside a doubt, `refused` too.
  if (open.some((task) => task.for === 'staff')) return 'staff';
  return open.length > 0 ? 'tenant' : null;
}

function protectionOf({ protection }: AccountFacts) {
  if (protection === undefined) return {};
  const kind = PROTECTIONS.find((one) => one === protection.kind) ?? 'unknown';
  const { reason, reasonText } = protection;
  const said = reason !== null && /^[a-z][a-z0-9_]{0,63}$/.test(reason) && reasonText;
  return {
    protection: {
      kind,
      kindText: managedText(`protection.${kind}`),
      reason: said ? reason : null,
      reasonText: said ? reasonText : null,
    },
  };
}

/** An account keeps its currency: where its own row names none, its amounts are of the one that is known. */
const isIn = (own: string | null, currency: string) => own === null || own === currency;

function closedOf(closed: AdsClosedAccount | null, currency: string | null) {
  if (!closed) return null;
  // A sum of nothing that nobody read whole says nothing, and one of another currency is not the row's.
  const seen = closed.readOkAt !== null && currency !== null && isIn(closed.currency, currency);
  return {
    since: closed.since,
    readOkAt: closed.readOkAt,
    failedSince: closed.failedSince,
    newMinor: seen ? closed.newMinor : null,
    newAt: seen ? closed.newAt : null,
    running: closed.running,
    capped: closed.capped,
  };
}

const rightOf = (may: boolean, whyNot: Refusal | null) => whyNot ?? (may ? null : 'no_right');

export function accountRowOf(facts: AccountFacts): AccountRow {
  check(facts);
  const { tenant, platform, request, closed, money } = facts;
  const state = stateOf(facts);
  const reason =
    state === 'waiting' ? (ACCOUNT_REASONS.find((one) => one === request?.reason) ?? null) : null;
  const waitsFor = waitsForOf(facts, state, reason);
  const currency = facts.currency ?? closed?.currency ?? null;
  const holds = state !== 'none' && PLATFORM_RULES[platform].billingBy === 'deposit';
  const changes: Partial<Record<AccountState, Refusal>> = {
    none: 'no_account',
    sending: 'under_way',
    unknown: 'in_doubt',
    left: 'done',
    closed: 'closed',
  };
  return {
    tenantId: tenant?.id ?? null,
    tenantName: tenant?.name ?? null,
    platform,
    platformName: managedText(`platform.${platform}`),
    accountId: request?.accountId ?? null,
    externalId: request?.externalId ?? closed?.externalId ?? null,
    state,
    stateText: managedText(`account_state.${state}`),
    reason,
    reasonText: reason && managedText(`reason.${reason}`),
    since: sinceOf(facts),
    waitsFor,
    waitsForText: waitsFor && managedText(`who.${waitsFor}`),
    pause:
      state === 'none' || state === 'closed' ? null : pauseAmong(tenant?.id ?? null, facts.stops),
    ...protectionOf(facts),
    ...currencyOf(currency),
    timeZone: facts.timeZone,
    leftAtMostMinor:
      holds && money && currency !== null && isIn(money.currency, currency)
        ? leftAtMostOf(money)
        : null,
    leftAtMostText: holds ? managedText('money.left_at_most') : null,
    closed: closedOf(closed, currency),
    ...actOf(rightOf(facts.mayManage, changes[state] ?? null)),
  };
}

/** Why each procedure of `accounts.*`, `identities.enter` and `tasks.add` may not be tried. */
function actionsOf(facts: AccountFacts): AccountEntry['actions'] {
  const { request, platform, mayManage, mayMoney } = facts;
  const state = stateOf(facts);
  const gone: Refusal | null = facts.tenant === null ? 'not_found' : null;
  const absent: Partial<Record<AccountState, Refusal>> = { none: 'no_account', closed: 'closed' };
  // Before an account is there: what `hold` and `enter` are for.
  const before: Partial<Record<AccountState, Refusal>> = {
    ...absent,
    sending: 'under_way',
    made: 'account_exists',
    open: 'account_exists',
    refused: 'no_account',
    leaving: 'account_exists',
    left: 'no_account',
  };
  const wanted: Partial<Record<AccountState, Refusal>> = {
    // An older account: the customer is asked for at the entry of the present request.
    ...(request ? {} : { closed: 'closed' as const }),
    // Asked for already, and there is no account yet.
    waiting: 'done',
    ready: 'done',
    sending: 'under_way',
    unknown: 'in_doubt',
    made: 'account_exists',
    open: 'account_exists',
  };
  const identity = PLATFORM_RULES[platform].identity;
  const page: Refusal | null =
    identity === 'none'
      ? 'not_found'
      : state === 'left'
        ? 'no_account'
        : (absent[state] ??
          (identity === 'after_creating' && !request?.externalId ? 'no_account' : null));
  // Without a move, `accounts.close` only bars; once barred there is nothing left to do.
  const still = state === 'leaving' || state === 'left' || state === 'refused';
  const close: Refusal | null =
    absent[state] ??
    (state === 'sending'
      ? 'under_way'
      : state === 'unknown'
        ? 'use_force'
        : still && request?.barredAt
          ? 'done'
          : null);
  const force = absent[state] ?? (state === 'left' ? 'done' : null);
  const may = (whyNot: Refusal | null, right = mayManage) => actOf(gone ?? rightOf(right, whyNot));
  return {
    request: may(wanted[state] ?? null),
    hold: may(before[state] ?? null),
    enter: may(before[state] ?? null),
    enterPage: may(page),
    addTask: may(null),
    close: may(close),
    // The procedure wants the right to manage, and `force` the one for money beside it.
    closeByForce: may(force, mayManage && mayMoney),
  };
}

function pageOf({ request, now }: AccountFacts): AccountEntry['page'] {
  if (!request || request.identityId === null) return null;
  const { identityId: id, identityState: state, identityWanted: wanted } = request;
  // The name stands in what was named, and only for the Page of that id.
  const name = wanted?.id === id && typeof wanted.name === 'string' ? wanted.name : null;
  const proved = proofOf(request, now);
  const proof = proved === null ? null : proved.signedFrom === null ? 'staff' : 'signed_in';
  return {
    id,
    name,
    state,
    stateText: managedText(`page_state.${state}`),
    askedAt: request.identityAskedAt,
    proof,
    proofText: proof && managedText(`page_proof.${proof}`),
    provedFrom: proved?.from ?? null,
    provedUntil: proved?.until ?? null,
  };
}

function accountEntryOf(facts: AccountFacts): AccountEntry {
  const row = accountRowOf(facts);
  const { request, legalName, spentMinor } = facts;
  // Only while somebody may still have to make or find the account by this name.
  const typed = ['waiting', 'ready', 'sending', 'unknown'].includes(row.state);
  const madeHow = request?.madeHow ?? null;
  return {
    ...row,
    nameToType: typed && request && legalName ? accountName(legalName, request.marker) : null,
    madeHow,
    madeHowText: madeHow && managedText(`made_how.${madeHow}`),
    hold: request?.hold ?? false,
    barred: (request?.barredAt ?? null) !== null,
    sentAt: request?.sentAt ?? null,
    lookedAt: request?.lookedAt ?? null,
    nextLookAt: request?.nextAt ?? null,
    madeAt: request?.madeAt ?? null,
    openedAt: request?.openedAt ?? null,
    leaveAt: request?.leaveAt ?? null,
    error: errorOf(request?.error ?? null),
    spentMinor: row.currency === null ? null : spentMinor,
    page: pageOf(facts),
    actions: actionsOf(facts),
  };
}

export interface AccountDetailFacts {
  tenant: Named;
  spendingRefused: Refusal | null;
  missingKeys: readonly { key: string; name: string }[];
  /** What `readDetails` answers. */
  details: {
    members: Readonly<
      Record<DetailMember, { value: string | null; source: string | null } | undefined>
    >;
    version: number;
    tradeAllowed: string | null;
  };
  /** The setting `heldTrades`. */
  heldTrades: readonly string[];
  /** What the customer paid in and what no account holds; null: not known. */
  money: { currency: string | null; receivedMinor: number | null; freeMinor: number | null };
  /** One for each account that the customer has or had. */
  accounts: readonly AccountFacts[];
  deposits: readonly AccountMoneyFacts[];
  tasks: readonly TaskFacts[];
  mayManage: boolean;
  mayMoney: boolean;
  now: string;
}

const SOURCES = ['tenant', 'staff', 'entity', 'stripe', 'knowledge'] as const;

function detailsOf({ details }: AccountDetailFacts): AccountDetail['details'] {
  const country = details.members.country?.value;
  return DETAIL_MEMBERS.map((member) => {
    const found = details.members[member];
    const source = SOURCES.find((one) => one === found?.source) ?? null;
    const value = found?.value ?? null;
    // A region and a postal code are asked for in the United States and Canada alone.
    const local = member === 'region' || member === 'postal_code';
    return {
      member,
      label: managedText(`member.${member}`),
      value,
      valueText: member === 'trade' && value !== null ? (tradeOf(value)?.label.en ?? value) : value,
      source,
      sourceText: source && managedText(`source.${source}`),
      needed: REQUIRED_MEMBERS.includes(member) && (!local || country === 'US' || country === 'CA'),
    };
  });
}

export function accountDetailOf(facts: AccountDetailFacts): AccountDetail {
  const { tenant, money, mayManage } = facts;
  ownRow(tenant.id, [
    ...facts.accounts.map((one) => ({ tenantId: one.tenant?.id ?? null })),
    ...facts.deposits.map((one) => ({ tenantId: one.tenant.id })),
    ...facts.tasks.map((one) => ({ tenantId: one.task.tenantId })),
  ]);
  const key = facts.details.members.trade?.value ?? null;
  const trade = key === null ? null : tradeOf(key);
  const legalName = facts.details.members.legal_name?.value ?? null;
  const none = (platform: ManagedPlatform): AccountFacts => ({
    tenant,
    platform,
    request: null,
    closed: null,
    legalName,
    currency: null,
    timeZone: null,
    stops: [],
    openTasks: [],
    money: null,
    spentMinor: null,
    mayManage,
    mayMoney: facts.mayMoney,
    now: facts.now,
  });
  return {
    tenantId: tenant.id,
    tenantName: tenant.name,
    spendingRefused: spendingRefusedOf(facts.spendingRefused),
    missingKeys: facts.missingKeys.map(({ key, name }) => ({ key, name })),
    details: detailsOf(facts),
    detailsVersion: facts.details.version,
    changeDetails: actOf(mayManage ? null : 'no_right'),
    trade:
      key === null || trade === null
        ? null
        : {
            key,
            label: trade.label.en ?? key,
            held: facts.heldTrades.includes(key),
            allowed: facts.details.tradeAllowed === key,
          },
    money: {
      ...currencyOf(money.currency),
      receivedMinor: money.currency === null ? null : money.receivedMinor,
      // Without what was received nobody knows what is free.
      freeMinor: money.currency === null || money.receivedMinor === null ? null : money.freeMinor,
    },
    // In the order of the platforms; a platform without any is shown as never asked for.
    accounts: MANAGED_PLATFORMS.flatMap((platform) => {
      const own = facts.accounts.filter((one) => one.platform === platform);
      const present = own.some((one) => one.request !== null || one.closed === null);
      return (present ? own : [...own, none(platform)]).map(accountEntryOf);
    }),
    deposits: facts.deposits.map(depositAccountOf),
    tasks: facts.tasks.map(taskRowOf),
  };
}
