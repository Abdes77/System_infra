// What advertising brought (Q41.1186): leads (TADI) and customers (TADC) come from providers that later
// tracks register, and are added up. A part of a sum never looks like the whole: a provider that throws
// or answers what cannot be fails the report, and one that names an object that is not this tenant's is
// not believed in anything (attack case A2-21), so what it gives counts as given by nobody.
import { ADS_PLATFORM_KEYS, type TenantDb } from '@erp/db';
import { isAccountId } from '../accounts/rows.ts';
import { addDays } from '../core/clock.ts';
import type { AdsPlatform } from '../wire.ts';
import { accountsById, checkSpan, type Span } from './figures.ts';

/** Our ids, null where the origin is not known; the day in the account's zone. */
export interface OutcomeFigure {
  platform: AdsPlatform;
  day: string;
  campaignId: string | null;
  adGroupId: string | null;
  adId: string | null;
  leads: number;
  customers: number;
}
export type OutcomeKind = 'leads' | 'customers';
export type OutcomeProvider = (db: TenantDb, span: Span) => Promise<OutcomeFigure[]>;

export interface Outcomes {
  /** Added up per platform, day, campaign, ad group and ad. `accountId`: of the ids, null without one. */
  figures: (OutcomeFigure & { accountId: string | null })[];
  /** What is known. A kind that is missing here is 0 in every figure, and not because there was none. */
  gives: readonly OutcomeKind[];
}

/** An answer of a provider could not be had or read; `cause` says why. */
export class OutcomesUnreadableError extends Error {
  readonly code = 'OUTCOMES_UNREADABLE';

  constructor(cause: unknown) {
    super('the figures of leads and customers could not be read', { cause });
    this.name = 'OutcomesUnreadableError';
  }
}

const KINDS: readonly OutcomeKind[] = ['leads', 'customers'];
const ID_KINDS = [
  ['campaignId', 'campaign'],
  ['adGroupId', 'ad_group'],
  ['adId', 'ad'],
] as const;

const providers = new Map<OutcomeProvider, readonly OutcomeKind[]>();

/**
 * Adds a provider; the same function again replaces its `gives` and counts once. `gives` is what it
 * knows, both when left out: the other member of its rows is ignored. The answer takes it away again.
 */
export function registerOutcomeFigures(
  provider: OutcomeProvider,
  { gives = KINDS }: { gives?: readonly OutcomeKind[] } = {},
): () => void {
  if (gives.length === 0 || gives.some((kind) => !KINDS.includes(kind))) {
    throw new TypeError('registerOutcomeFigures: a provider gives leads, customers or both');
  }
  providers.set(provider, [...gives]);
  return () => {
    providers.delete(provider);
  };
}

const isCount = (n: unknown): boolean => Number.isSafeInteger(n) && (n as number) >= 0;

/** The row as it may be used; throws for one that cannot be. */
function checkedRow(row: OutcomeFigure, gives: readonly OutcomeKind[]): OutcomeFigure {
  if (!ADS_PLATFORM_KEYS.includes(row.platform)) throw new RangeError('an unknown platform');
  if (addDays(row.day, 0) !== row.day) throw new RangeError('not a day');
  if (!isCount(row.leads) || !isCount(row.customers)) throw new RangeError('not a count');
  return {
    platform: row.platform,
    day: row.day,
    campaignId: row.campaignId ?? null,
    adGroupId: row.adGroupId ?? null,
    adId: row.adId ?? null,
    leads: gives.includes('leads') ? row.leads : 0,
    customers: gives.includes('customers') ? row.customers : 0,
  };
}

type OwnObject = { kind: string; accountId: string; platform: AdsPlatform };

/** The tenant's own objects among these ids. */
async function ownObjects(db: TenantDb, ids: string[]): Promise<Map<string, OwnObject>> {
  if (ids.length === 0) return new Map();
  return db.read(async (tx) => {
    const rows = await tx.query<{ id: string; kind: string; accountId: string }>(
      `select id, kind, account_id as "accountId"
         from tenant.ads_objects where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, ids],
    );
    const accounts = await accountsById(tx);
    const own = new Map<string, OwnObject>();
    for (const { id, kind, accountId } of rows) {
      const platform = accounts.get(accountId)?.platform;
      if (platform !== undefined) own.set(id, { kind, accountId, platform });
    }
    return own;
  });
}

/** The account the ids of a row belong to: null without an id, undefined when one is wrong. */
function accountOf(row: OutcomeFigure, own: Map<string, OwnObject>): string | null | undefined {
  let accountId: string | null = null;
  for (const [member, kind] of ID_KINDS) {
    const id = row[member];
    if (id === null) continue;
    const object = own.get(id);
    if (object?.kind !== kind || object.platform !== row.platform) return undefined;
    if (accountId !== null && accountId !== object.accountId) return undefined;
    accountId = object.accountId;
  }
  return accountId;
}

/**
 * The leads and customers of these days from every provider, added up. It throws
 * `OutcomesUnreadableError` when one of them cannot be read. A provider with an id that is not this
 * tenant's object of that kind and platform takes what it gives out of `gives`, whoever else gives it.
 */
export async function outcomesOf(db: TenantDb, { from, to }: Span): Promise<Outcomes> {
  checkSpan({ from, to });
  const answers: { gives: readonly OutcomeKind[]; rows: OutcomeFigure[] }[] = [];
  for (const [provider, gives] of [...providers]) {
    try {
      const rows = await provider(db, { from, to });
      answers.push({
        gives,
        rows: rows
          .map((row) => checkedRow(row, gives))
          .filter(({ day }) => day >= from && day <= to),
      });
    } catch (error) {
      throw new OutcomesUnreadableError(error);
    }
  }
  const ids = answers.flatMap(({ rows }) => rows.flatMap((row) => ID_KINDS.map(([m]) => row[m])));
  const own = await ownObjects(db, [...new Set(ids.filter(isAccountId))]);

  const known = new Set(answers.flatMap(({ gives }) => gives));
  for (const { gives, rows } of answers) {
    if (rows.some((row) => accountOf(row, own) === undefined)) {
      for (const kind of gives) known.delete(kind);
    }
  }
  const sums = new Map<string, Outcomes['figures'][number]>();
  for (const row of answers.flatMap(({ rows }) => rows)) {
    const leads = known.has('leads') ? row.leads : 0;
    const customers = known.has('customers') ? row.customers : 0;
    // Of a provider that is not believed nothing is left here, its ids neither.
    if (leads === 0 && customers === 0) continue;
    const accountId = accountOf(row, own) ?? null;
    const key = [row.platform, row.day, row.campaignId, row.adGroupId, row.adId].join(' ');
    const sum = sums.get(key);
    if (sum === undefined) sums.set(key, { ...row, accountId, leads, customers });
    else {
      sum.leads += leads;
      sum.customers += customers;
      if (!isCount(sum.leads) || !isCount(sum.customers)) {
        throw new OutcomesUnreadableError(new RangeError('a sum is no count'));
      }
    }
  }
  return { figures: [...sums.values()], gives: KINDS.filter((kind) => known.has(kind)) };
}
