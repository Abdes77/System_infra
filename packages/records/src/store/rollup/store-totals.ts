// `totals` of a store created with `rollups` (docs/design/part-32.md 2.4, 2.10, 2.12, track TS9B;
// permissions.md §5.2): answered from stored totals when that is provably the answer the caller would
// get live, else by the live `totals`, unchanged. Used by the public `store.totals` alone: a save, a
// rule and a formula read through `totals` itself (`systemReader`, the reader of `readComputed`).
//
// What decides is asked anew for every request and kept nowhere: the caller's own read rule, reduced
// from the very rule its live SQL is compiled from (`ReadAccess.read`), and the query's filter. A
// stored answer never goes into the totals memory.
import {
  type Expr,
  type GroupBy,
  type Measure,
  QueryLimitError,
  type RecordStoreTotals,
  type Scope,
  type TotalsOptions,
  type TotalsQuery,
  type TotalsResult,
} from '../../contract.ts';
import { TOTALS_MAX_AGE_SECONDS, TOTALS_PLAN_FROM } from '../../rollup/constants.ts';
import { storedTypeIn, type TypeOfField, toConstraints } from '../../rollup/constraints.ts';
import { type MatchInput, matchRollup } from '../../rollup/match.ts';
import { readinessOf, withReadiness } from '../computed.ts';
import { ruleScope } from '../condition.ts';
import { readAccess, readSettings, type StoreContext, typeOf } from '../get.ts';
import { guardLevel, liveCountOf, runGuarded, totalsNeedsGuard } from '../guard.ts';
import { scopeOf } from '../list.ts';
import { totals, totalsParts } from '../totals.ts';
import { answerFromRollup } from './answer.ts';
import { type KnownRollup, laterOf, rollupsOf } from './directory.ts';

type Reduced = MatchInput['read'];

/** The members of `T`, of each of its forms when it is a union, all of them or a type error. */
type Members<T> = Record<T extends unknown ? keyof T : never, true>;

/**
 * The members of a query that the live answer and the stored one both follow. A member added to one
 * of these types is a type error here, until the matcher and the stored answer take it.
 */
const KNOWN: { query: Members<TotalsQuery>; group: Members<GroupBy>; measure: Members<Measure> } = {
  query: {
    typeId: true,
    filter: true,
    groupBy: true,
    thenBy: true,
    measures: true,
    scope: true,
    exactCount: true,
    moneyCounts: true,
  },
  group: { field: true, period: true },
  measure: { fn: true, field: true },
};

/** Whether `value` says anything beside `known`; a member that is undefined says nothing. */
const saysMore = (value: object, known: object): boolean =>
  Object.entries(value).some(([name, v]) => v !== undefined && !Object.hasOwn(known, name));

/** Whether a checked query has a member not known here: a stored answer would leave it out. */
const hasUnknownMembers = (q: TotalsQuery): boolean =>
  saysMore(q, KNOWN.query) ||
  [q.groupBy, q.thenBy].some((g) => g !== undefined && saysMore(g, KNOWN.group)) ||
  q.measures.some((m) => saysMore(m, KNOWN.measure));

/** A condition as sets and ranges per field; `'unmappable'` when it does not reduce exactly. */
const reduce = (condition: Expr, scope: Scope, fields: TypeOfField): Reduced =>
  toConstraints(condition, scope, fields) ?? 'unmappable';

/**
 * Whether a rollup may not answer now: what it says about itself cannot be trusted; it lacks changes
 * and is older than `TOTALS_MAX_AGE_SECONDS` at `at`; or it lacks any change and the caller asked for
 * `fresh`.
 */
function isBehind(rollup: KnownRollup, at: Date, fresh: boolean): boolean {
  if (!rollup.trusted) return true;
  if (!rollup.pending) return false;
  if (fresh || rollup.syncedAt === null) return true;
  return at.getTime() - rollup.syncedAt.getTime() > TOTALS_MAX_AGE_SECONDS * 1000;
}

/**
 * records.md §6.7 with stored totals. The refusals are those of `totals`, in its order, before the
 * database is touched. With `explain` a live answer of a type that has stored totals, or is large
 * enough for them, says why they did not answer: the reason only.
 */
export async function totalsWithRollups(
  ctx: StoreContext,
  q: TotalsQuery,
  options: TotalsOptions = {},
  memory?: RecordStoreTotals,
  explain = false,
): Promise<TotalsResult> {
  const type = typeOf(ctx, q?.typeId);
  // One time for the rule and the filter of this call.
  const now = ctx.now();
  const at: StoreContext = { ...ctx, now: () => now };
  const access = withReadiness(readAccess(at, type), await readinessOf(at, type));
  const { measures, key, key2 } = totalsParts(at, q, type, access);

  // The rule is over all fields of the type, hidden ones included; the filter over the visible ones.
  // In both a computed field reads as unknown, so a condition that names one is never reduced.
  // An access that names no rule holds conditions beyond its read rule (`actionAccess`).
  const rule = access.read;
  let read: Reduced = null;
  if (rule === undefined || rule.via !== undefined) read = 'unmappable';
  else if (rule.when !== undefined) read = reduce(rule.when, ruleScope(at), storedTypeIn(type));
  const filter =
    q.filter === undefined ? null : reduce(q.filter, scopeOf(at, q), storedTypeIn(access.visible));

  const { answer, advice } = await ctx.db.read(async (tx) => {
    await readSettings(tx, { hashGroups: true });
    const known = await rollupsOf(tx, type.id);
    // permissions.md §5.2: read on a copy, the age counts from the copy's `asOf`.
    const ageAt = laterOf(known.now, tx.asOf);
    const match = matchRollup({
      type,
      read,
      filter,
      groupKeys: [q.groupBy, q.thenBy].filter((g) => g !== undefined),
      measures: q.measures,
      rollups: known.rollups.map((r) => r.def),
      unknownMembers: hasUnknownMembers(q),
      behind: known.rollups
        .filter((r) => isBehind(r, ageAt, options?.fresh === true))
        .map((r) => r.def.id),
    });
    if ('plan' in match) {
      const { plan } = match;
      const run = () => answerFromRollup(tx, { plan, type, query: q, measures, key, key2 });
      // Guarded exactly when the live statement would be.
      const guarded = totalsNeedsGuard(q) && guardLevel(await liveCountOf(tx, type.id)) !== 'none';
      const result = await (guarded
        ? runGuarded(tx, run, () => new QueryLimitError('QUERY_TOO_SLOW', type.id))
        : run());
      const source = known.rollups.find((r) => r.def.id === plan.rollup.id);
      const complete = source?.pending ? source.syncedAt : known.now;
      if (result !== null && complete) {
        // A copy knows nothing of what was committed after its `asOf`.
        const upTo = tx.asOf && tx.asOf.getTime() < complete.getTime() ? tx.asOf : complete;
        return { answer: { ...result, computedAt: upTo.toISOString() } };
      }
    }
    if (!explain) return {};
    const told = known.rollups.length > 0 || (await liveCountOf(tx, type.id)) >= TOTALS_PLAN_FROM;
    // A plan without an answer: the rollup was switched off meanwhile.
    return told ? { advice: 'plan' in match ? ('preparing' as const) : match.advice } : {};
  });
  if (answer) return answer;

  const live = await totals(ctx, q, options, memory);
  return advice ? { ...live, advice: { reason: advice } } : live;
}
