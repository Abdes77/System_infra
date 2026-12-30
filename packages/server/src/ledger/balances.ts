// The figures of the ledger (docs/design/part-18.md D9, D10, 4.2 "balances.ts"): debit and credit per
// account over a range of days, which every report is made of. Two engines, one answer:
//
// - `balances`: whole months from `tenant.ledger_balances` and the days around them from the posted
//   lines, in one statement of the record store (`postedSums`). It asks no policy. So it answers a
//   person only when `fullLedgerReader` says yes to the policy of this very call, and never a query
//   with a cost centre, project, partner or tax code, which the balances do not know.
// - `records`: `totals` of the caller's own store, for everybody else. Row rules and hidden fields
//   hold as in any list.
//
// ONE PICTURE. An answer never holds a part of an entry's lines only because the entry was posted
// meanwhile: one statement has one snapshot, and where the records engine needs several (more
// accounts than `totals` answers at once) their sum must equal one total of the whole.
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { type SumRow, splitRange } from '@erp/ledger';
import type { ExprNode, TotalsGroup } from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { balanceDifferences, postedSums, type SystemReadCtx } from '@erp/records/system';
import { entityIn, MoneyEntityNotFound } from '../money/entities.ts';
import { entityIdOf } from '../packs/apply.ts';
import { requirePack } from '../packs/index.ts';
import { liveAccounts } from './accounts.ts';
import { type LedgerCallContext, type LedgerTypes, requireLedgerTypes } from './context.ts';
import { LedgerFieldsHidden } from './post.ts';
import { fullLedgerReader } from './reader.ts';

/** The most ids `in` of a filter takes (records.md §4.1). */
const IN_MAX = 200;
/** The most accounts a query may name: 50 blocks of `IN_MAX`, within the size limits of a filter. */
export const SUM_ACCOUNTS_MAX = 10_000;
/** How often the records engine reads its blocks again when a posting fell between them. */
const REREADS = 3;

export interface SumsQuery {
  legalEntityId: string;
  /** `YYYY-MM-DD`, both ends included; `from` null: since the beginning. */
  from: string | null;
  to: string;
  /** Only these accounts, at most `SUM_ACCOUNTS_MAX`; an empty list has no sums. */
  accountIds?: string[];
  costCenterId?: string;
  projectId?: string;
  partnerId?: string;
  taxCode?: string;
}

/** The members the balances cannot answer, and the field of a line each filters by. */
const DIMENSIONS = {
  costCenterId: 'cost_center',
  projectId: 'project',
  partnerId: 'partner',
  taxCode: 'tax_code',
} as const satisfies Partial<Record<keyof SumsQuery, keyof LedgerTypes['line']['f']>>;
const DIMENSION_KEYS = Object.keys(DIMENSIONS) as (keyof typeof DIMENSIONS)[];

/** A member that is there counts, whatever its value: only a query without it means every line. */
const dimensionsOf = (q: SumsQuery) => DIMENSION_KEYS.filter((key) => q[key] !== undefined);

export interface LedgerSums {
  /** Which engine answered. For a full ledger reader both give the same rows. */
  engine: 'balances' | 'records';
  /** The base currency of the legal entity: every amount is in its minor units. */
  currency: string;
  /** By account id; an account with nothing on either side has no row. */
  rows: SumRow[];
}

/** Postings kept falling between the reads of one answer: the call may simply be made again. */
export class LedgerBusy extends Error {
  readonly code = 'CONFLICT';
  readonly reason = 'ledger_busy';
  constructor() {
    super('ledger sums conflict: ledger_busy');
    this.name = 'LedgerBusy';
  }
}

// ---------- the query ----------

/** A real day that the database can hold too: its calendar has no year 0. */
function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || value < FIRST_DAY) return false;
  try {
    splitRange(value, value);
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** `q` with its account ids in their stored form, each once; every fault of it is refused at once. */
function checkedQuery(q: SumsQuery): SumsQuery {
  const issues: ValidationIssue[] = [];
  const openStart = q.from === null;
  if (!openStart && !isDay(q.from)) issues.push({ path: 'from', code: 'invalid_day' });
  if (!isDay(q.to)) issues.push({ path: 'to', code: 'invalid_day' });
  if (issues.length === 0 && !openStart && (q.from as string) > q.to) {
    issues.push({ path: 'to', code: 'invalid_range' });
  }
  if (q.accountIds === undefined) {
    if (issues.length > 0) throw new ValidationError(issues);
    return q;
  }
  const accountIds = [
    ...new Set(
      q.accountIds.map((given) => {
        const id = entityIdOf(given);
        if (id === null) issues.push({ path: 'accountIds', code: 'invalid_id' });
        return id ?? '';
      }),
    ),
  ];
  if (accountIds.length > SUM_ACCOUNTS_MAX) {
    issues.push({ path: 'accountIds', code: 'out_of_range' });
  }
  if (issues.length > 0) throw new ValidationError(issues.slice(0, 10));
  return { ...q, accountIds };
}

/** A sum as a number; one that a number does not hold exactly is refused, never rounded. */
function exact(sum: number | bigint): number {
  const value = Number(sum);
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError([{ path: 'to', code: 'out_of_range' }]);
  }
  return value;
}

// ---------- the balances ----------

/** The beginning of every ledger: no line can be dated before it. */
const FIRST_DAY = '0001-01-01';

/** The balances engine on `tx`, for a checked query without a dimension. */
async function balanceSums(tx: SystemReadCtx['tx'], entityId: string, q: SumsQuery) {
  const rows = await postedSums(tx, {
    legalEntityId: entityId,
    // Whole months from the balances, the days around them from the lines.
    ...splitRange(q.from ?? FIRST_DAY, q.to),
    ...(q.accountIds === undefined ? {} : { accountIds: q.accountIds }),
  });
  return rows.map(
    ({ accountId, debit, credit }): SumRow => ({
      accountId,
      debit: exact(debit),
      credit: exact(credit),
    }),
  );
}

// ---------- the records ----------

/** Both sides and the number of lines behind them. */
interface Block {
  debit: number;
  credit: number;
  lines: number;
}

const blocksOf = (ids: readonly string[]): string[][] =>
  Array.from({ length: Math.ceil(ids.length / IN_MAX) }, (_, i) =>
    ids.slice(i * IN_MAX, (i + 1) * IN_MAX),
  );

/** The condition of the lines of `q`, on `accountIds` when given. */
function linesOf(
  { f }: LedgerTypes['line'],
  entityId: string,
  q: SumsQuery,
  accountIds: readonly string[] | undefined,
): ExprNode {
  const is = (field: string, op: 'eq' | 'gte' | 'lte', value: string | boolean): ExprNode => ({
    op,
    left: { field },
    right: { value },
  });
  const args: ExprNode[] = [
    is(f.posted, 'eq', true),
    is(f.legal_entity, 'eq', entityId),
    is(f.entry_date, 'lte', q.to),
  ];
  if (q.from !== null) args.push(is(f.entry_date, 'gte', q.from));
  for (const key of dimensionsOf(q)) args.push(is(f[DIMENSIONS[key]], 'eq', q[key] as string));
  if (accountIds) {
    const blocks = blocksOf(accountIds).map(
      (ids): ExprNode => ({
        op: 'in',
        left: { field: f.account },
        right: ids.map((value) => ({ value })),
      }),
    );
    args.push(blocks.length === 1 ? (blocks[0] as ExprNode) : { op: 'or', args: blocks });
  }
  return { op: 'and', args };
}

/** What a group of `totals` sums to. An amount has one entry per currency, and here there is one. */
function blockOf({ values }: TotalsGroup): Block {
  const side = (value: unknown) =>
    Array.isArray(value)
      ? exact(value.reduce((sum: number, entry: { amount: number }) => sum + entry.amount, 0))
      : 0;
  return { debit: side(values[0]), credit: side(values[1]), lines: Number(values[2]) };
}

/** The groups by account as rows. A posted line always has an account (1802). */
const rowsOf = (groups: readonly TotalsGroup[]): SumRow[] =>
  groups
    .map((group) => {
      if (typeof group.key !== 'string') throw new Error('a posted line has no account');
      const { debit, credit } = blockOf(group);
      return { accountId: group.key, debit, credit };
    })
    .filter(({ debit, credit }) => debit !== 0 || credit !== 0)
    .sort((a, b) => (a.accountId < b.accountId ? -1 : 1));

/**
 * Refuses a caller from whom a field is hidden that the sums add up, group or filter by. A caller who
 * may read no line at all is refused by the store (`FORBIDDEN`).
 */
function requireSumFields(ctx: LedgerCallContext, { line }: LedgerTypes, q: SumsQuery): void {
  const { types, all } = effectivePolicy(ctx.policy, ctx.schema);
  const own = Object.hasOwn(types, line.type.id) ? types[line.type.id] : all;
  const { account, debit, credit, posted, legal_entity, entry_date } = line.f;
  const needed = [account, debit, credit, posted, legal_entity, entry_date];
  needed.push(...dimensionsOf(q).map((key) => line.f[DIMENSIONS[key]]));
  if (needed.some((id) => own?.hidden.includes(id))) throw new LedgerFieldsHidden();
}

/** The ids of every live account of the pack, read as the system. */
async function packAccountIds(
  { db, schema }: LedgerCallContext,
  types: LedgerTypes,
  packId: string,
): Promise<string[]> {
  const accounts = await db.read((tx) => liveAccounts({ tx, schema }, types.account, packId));
  return [...accounts.values()].map(({ id }) => id);
}

/** The records engine: what the caller's own store adds up, always `fresh`. */
async function recordSums(
  ctx: LedgerCallContext,
  types: LedgerTypes,
  entity: { id: string; packId: string },
  q: SumsQuery,
): Promise<SumRow[]> {
  const { type, f } = types.line;
  const read = (accountIds: readonly string[] | undefined, grouped: boolean) =>
    ctx.store.totals(
      {
        typeId: type.id,
        filter: { v: 1, root: linesOf(types.line, entity.id, q, accountIds) },
        measures: [{ fn: 'sum', field: f.debit }, { fn: 'sum', field: f.credit }, { fn: 'count' }],
        ...(grouped ? { groupBy: { field: f.account } } : { exactCount: true }),
      },
      { fresh: true },
    );

  const whole = await read(q.accountIds, true);
  if (!whole.truncated) return rowsOf(whole.groups);

  // More accounts than one answer holds: block by block. A posting may fall between two blocks, so
  // they must add up to one total of the whole: both amounts and the number of lines. Posted lines
  // only ever become more, so what fell between shows in the total.
  for (let reading = 0; reading <= REREADS; reading += 1) {
    // Read again each time: an account may have come since. The ids are the system's and stay here;
    // the caller gets those their own store groups by.
    const ids = q.accountIds ?? (await packAccountIds(ctx, types, entity.packId));
    const groups: TotalsGroup[] = [];
    for (const block of blocksOf(ids)) groups.push(...(await read(block, true)).groups);
    const [total] = (await read(q.accountIds, false)).groups;
    const sum: Block = { debit: 0, credit: 0, lines: 0 };
    for (const { debit, credit, lines } of groups.map(blockOf)) {
      sum.debit = exact(sum.debit + debit);
      sum.credit = exact(sum.credit + credit);
      sum.lines += lines;
    }
    const all = total === undefined ? { debit: 0, credit: 0, lines: 0 } : blockOf(total);
    if (sum.debit === all.debit && sum.credit === all.credit && sum.lines === all.lines) {
      return rowsOf(groups);
    }
  }
  throw new LedgerBusy();
}

// ---------- what others call ----------

/**
 * Debit and credit per account of the posted lines of a legal entity, for the person of `ctx`: every
 * line for a full ledger reader, the lines they may read for anybody else (the head of this file).
 * Who may see figures at all is the rule of the procedure that asks.
 *
 * Refused: `ledger_not_installed`; `MoneyEntityNotFound`; the refusals of `requirePack` for
 * `accounting`; a day, a range or account ids that are none, at their path; `ledger_fields_hidden`; a
 * sum above what a number holds, `out_of_range` at `to`; `ledger_busy`. A large ledger may answer a
 * restricted reader with the store's `QueryLimitError`.
 */
export async function ledgerSums(ctx: LedgerCallContext, q: SumsQuery): Promise<LedgerSums> {
  const types = requireLedgerTypes(ctx.schema);
  const { entity, applied } = await requirePack(ctx, q.legalEntityId, 'accounting');
  const query = checkedQuery(q);
  const currency = entity.baseCurrency;
  // Asked on every call and kept nowhere: the policy of the next one may be another.
  if (dimensionsOf(query).length === 0 && fullLedgerReader(ctx.policy, types)) {
    const rows = await ctx.db.read((tx) => balanceSums(tx, entity.id, query));
    return { engine: 'balances', currency, rows };
  }
  requireSumFields(ctx, types, query);
  if (query.accountIds?.length === 0) return { engine: 'records', currency, rows: [] };
  const rows = await recordSums(ctx, types, { id: entity.id, packId: applied.packId }, query);
  return { engine: 'records', currency, rows };
}

/**
 * The balances engine for a job, on the transaction it is given: every posted line of the entity.
 *
 * NOBODY'S RIGHTS ARE CHECKED. Whoever starts the job must have asked `fullLedgerReader` with the
 * policy of the person the result is for, and whoever hands the result over must ask it again with
 * the policy of that moment (docs/contracts/permissions.md §5.2). A cost centre, project, partner or
 * tax code is a fault of the code: the balances do not know them.
 */
export async function ledgerSumsSystem(c: SystemReadCtx, q: SumsQuery): Promise<SumRow[]> {
  if (dimensionsOf(q).length > 0) {
    throw new Error('the monthly balances cannot answer a query with a dimension');
  }
  const query = checkedQuery(q);
  return balanceSums(c.tx, await knownEntity(c.tx, q.legalEntityId), query);
}

/** The id of an entity of the tenant in its stored form: a wrong one would sum to nothing. */
async function knownEntity(tx: SystemReadCtx['tx'], given: string): Promise<string> {
  const id = entityIdOf(given);
  if (id === null || !(await entityIn(tx, id))) throw new MoneyEntityNotFound();
  return id;
}

/** An account and month whose balance is not the sum of its posted lines; amounts `[debit, credit]`. */
export interface LedgerDifference {
  legalEntityId: string;
  accountId: string;
  /** The first day of the month. */
  month: string;
  /** What the balance says; `[0, 0]` also when there is none. */
  stored: [number, number];
  /** What the posted lines add up to; `[0, 0]` also when there is none. */
  lines: [number, number];
}

/**
 * The monthly balances of the tenant (or of one legal entity) against its posted lines: what differs,
 * so an empty list when all is well. For the operator and the tests: nobody's rights are checked.
 * The amounts are compared exactly; one above 2^53 is only shown rounded.
 */
export function verifyBalances(db: TenantDb, legalEntityId?: string): Promise<LedgerDifference[]> {
  return db.read(async (tx) => {
    const id = legalEntityId === undefined ? undefined : await knownEntity(tx, legalEntityId);
    const pair = (sums: { debit: bigint; credit: bigint } | null): [number, number] => [
      Number(sums?.debit ?? 0),
      Number(sums?.credit ?? 0),
    ];
    return (await balanceDifferences(tx, id)).map(({ stored, lines, ...where }) => ({
      ...where,
      stored: pair(stored),
      lines: pair(lines),
    }));
  });
}
