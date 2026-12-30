// `list` (docs/contracts/records.md §6.2 to §6.5): server-side filter, sort and keyset paging.
// The page is found by the plan of `index-plan.ts`: through the shared record index, or the indexes
// of the type's own table once its records moved there (lookup or walk), or by the scan; the rows
// and the cursor are the same either way. A scan on a large type is guarded (§6.13, `guard.ts`):
// stopped after a time limit, or refused before it runs.
import { type TenantReadTx, ValidationError } from '@erp/db';
import {
  type Expr,
  ExprError,
  FIELD_TYPES,
  type FieldClass,
  type FieldSql,
  LIST_LIMIT_DEFAULT,
  LIST_LIMIT_MAX,
  type ListNotice,
  type ListQuery,
  type ListResult,
  QueryLimitError,
  type QueryScope,
  type RecordRow,
  type RecordTypeDef,
  type Scope,
  SORT_KEYS_MAX,
  type Sort,
  SYSTEM_FIELDS,
  type SystemFieldName,
} from '../contract.ts';
import { fits, isMoney } from '../expr/check.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { utcText } from '../sql/field-sql.ts';
import { actionAccess, listAction } from './actions.ts';
import {
  accessIn,
  FieldNotReadyError,
  overlayFilling,
  readinessOf,
  withReadiness,
} from './computed.ts';
import {
  type Atom,
  afterSql,
  decodeCursor,
  encodeCursor,
  exactTime,
  invalidCursor,
  queryFingerprint,
} from './cursor.ts';
import {
  type ReadAccess,
  readAccess,
  readSettings,
  rowColumns,
  type StoreContext,
  tableOf,
  toRow,
  typeOf,
} from './get.ts';
import { guardLevel, listNeedsGuard, liveCountOf, runGuarded } from './guard.ts';
import {
  type AttemptBase,
  countIndexPlan,
  type IndexPlanChoice,
  type IndexPlanPath,
  type IndexPlanQuery,
  indexFieldsOf,
  indexPlanLimits,
  type LookupStep,
  lookupStatement,
  nativeEntriesOf,
  planList,
  probeStatement,
  readyIndexFields,
  recordIndexOff,
  type ScopeStep,
  scopeStepOf,
  streamWalkStatement,
  suggestIndex,
  type WalkCursor,
  type WalkFallback,
  walkStatement,
} from './index-plan.ts';

interface SortKey extends Sort {
  atoms: Atom[];
  /** The atom values of a cursor's `k` entry; `undefined` when it is no stored value. */
  cursorValues(k: unknown): unknown[] | undefined;
  /** The `k` entry of a row: the stored value, null for no value. */
  keyOf(row: RecordRow): unknown;
  /**
   * SQL of the `k` entry, read with the row in place of `keyOf`: for a time, whose stored form is
   * shorter than the value the order compares.
   */
  keySql?: string;
}

const CAST: Record<FieldClass, string> = {
  text: 'text',
  choice: 'int',
  multiChoice: 'jsonb',
  number: 'numeric',
  date: 'date',
  dateTime: 'timestamptz',
  boolean: 'boolean',
  id: 'uuid',
  money: 'bigint',
};

const issue = (path: string, code: string) => new ValidationError([{ path, code }]);

/** §6.5: 50 when absent, an integer from 1 to 200 otherwise. */
function limitOf(limit: unknown): number {
  if (limit === undefined) return LIST_LIMIT_DEFAULT;
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > LIST_LIMIT_MAX
  ) {
    throw issue('limit', 'out_of_range');
  }
  return limit;
}

/** §6.3: checks the sort and turns each entry into the columns of the order. */
function sortKeys(access: ReadAccess, sort: unknown, params: unknown[]): SortKey[] {
  if (sort === undefined) return [];
  if (!Array.isArray(sort) || sort.length > SORT_KEYS_MAX) throw issue('sort', 'invalid_sort');
  const seen = new Set<string>();
  return sort.map((entry: unknown): SortKey => {
    const { field, dir } = (entry ?? {}) as { field?: unknown; dir?: unknown };
    if (typeof entry !== 'object' || entry === null || Object.keys(entry).length !== 2) {
      throw issue('sort', 'invalid_sort');
    }
    if (typeof field !== 'string' || (dir !== 'asc' && dir !== 'desc') || seen.has(field)) {
      throw issue('sort', 'invalid_sort');
    }
    seen.add(field);
    let f: FieldSql;
    try {
      f = access.resolve(field);
    } catch (e) {
      if (e instanceof ExprError) throw issue('sort', e.reason);
      if (e instanceof FieldNotReadyError) throw e.at('sort');
      throw e;
    }
    if (!FIELD_TYPES[f.type].sortable && field !== 'id') throw issue('sort', 'not_sortable');
    return sortKey(field, dir, f, params);
  });
}

function sortKey(field: string, dir: 'asc' | 'desc', f: FieldSql, params: unknown[]): SortKey {
  const cls = FIELD_TYPES[f.type].class;
  const system = Object.hasOwn(SYSTEM_FIELDS, field);
  const keyOf = (row: RecordRow): unknown =>
    (system ? row[field as SystemFieldName] : row.values[field]) ?? null;
  const plain = (sql: string, cast = CAST[cls]): SortKey => ({
    field,
    dir,
    atoms: [{ sql, cast, dir }],
    cursorValues: (k) => (k === null ? [null] : fits(cls, k) ? [k] : undefined),
    keyOf,
  });
  switch (cls) {
    case 'text':
      return plain(`(${f.sql}) collate "und-x-icu"`);
    case 'choice': {
      // The position of the option; a value that is no option counts as no value.
      const position: Record<string, number> = {};
      for (const [i, option] of (f.field?.options ?? []).entries()) {
        if (!Object.hasOwn(position, option.id)) position[option.id] = i + 1;
      }
      params.push(JSON.stringify(position));
      const key = plain(`($${params.length}::jsonb ->> ${f.sql})::int`);
      return {
        ...key,
        cursorValues: (k) => {
          if (k === null) return [null];
          if (typeof k !== 'string') return undefined;
          return [Object.hasOwn(position, k) ? position[k] : null];
        },
      };
    }
    case 'money':
      return {
        field,
        dir,
        atoms: [
          { sql: `(${f.currencySql}) collate "C"`, cast: 'text', dir },
          { sql: f.sql, cast: 'bigint', dir },
        ],
        cursorValues: (k) => {
          if (k === null) return [null, null];
          return isMoney(k) ? [k.currency, k.amount] : undefined;
        },
        keyOf,
      };
    case 'dateTime':
      // The column holds microseconds (a write stores the time of its transaction) and is compared
      // whole, so that its index serves; the cursor carries it whole too.
      return {
        ...plain(f.sql),
        cursorValues: (k) => (k === null ? [null] : exactTime(k) ? [k] : undefined),
        keySql: utcText(f.sql, 'US'),
      };
    default:
      return plain(f.sql);
  }
}

/** The column of a page's rows that holds the `k` entry of sort key `i` (`SortKey.keySql`). */
const keyColumn = (i: number): string => `sort_key_${i}`;

/** §6.2: the scope of the filter; a query may give only `today`, `page` and `vars`. */
export function scopeOf(ctx: StoreContext, q: { scope?: QueryScope }): Scope {
  const given = q.scope ?? {};
  return {
    user: { id: ctx.actor.userId },
    now: ctx.now().toISOString(),
    ...(given.today !== undefined ? { today: given.today } : {}),
    ...(given.page !== undefined ? { page: given.page } : {}),
    ...(given.vars !== undefined ? { vars: given.vars } : {}),
  };
}

/**
 * The parts of the page statement that depend on the query: the parameters (`$1` the type id), the
 * conditions, the sort keys and the cursor. Every refusal of §6.2 to §6.4 is thrown here, before
 * any SQL runs. `list` calls it once before the database is touched (for the refusals, the
 * fingerprint and the fields an index plan could use) and once more inside its read transaction,
 * where the SQL it runs is built: field SQL may depend on the tenant's layout (design part-02
 * 2.15), so no text of the first call reaches the database.
 */
interface ListParts {
  params: unknown[];
  where: string[];
  filter: Expr | null;
  keys: SortKey[];
  atoms: Atom[];
  fingerprint: string;
  cursor: WalkCursor | null;
  /** The condition of `where` that keeps the rows after the cursor; null without a cursor. */
  after: string | null;
}

function listParts(
  ctx: StoreContext,
  q: ListQuery,
  type: RecordTypeDef,
  access: ReadAccess,
  pass: 'check' | 'run' = 'run',
): ListParts {
  const params: unknown[] = [type.id];
  const where = ['r.type_id = $1::uuid', 'r.deleted_at is null'];
  // The read condition is in every query (permissions.md §3.2) but is written last: PostgreSQL
  // tests the conditions of a scan in the order written when they cost the same, and the read
  // condition usually admits most rows while the query's own filter admits few, so testing the
  // filter first skips the condition on most rows (K3, docs/KPI_LOG.md). The rows are the same.
  // The check pass, whose text never runs, does not build it: `readAccess` already compiled it
  // (a rule that does not compile is no `ReadAccess`), it refuses nothing a query gives, and a
  // scope of 10,000 ids costs milliseconds to build (TPERFS02b). The parameters of the filter
  // then have other numbers in that pass only, and its refusals do not depend on them.
  const readCondition = pass === 'run' ? access.conditions(params) : [];

  let filter: Expr | null = null;
  if (q.filter !== undefined) {
    try {
      filter = parseExpr(q.filter);
      const compiled = compileExpr(filter, access.resolve, scopeOf(ctx, q), {
        firstParam: params.length + 1,
      });
      params.push(...compiled.params);
      where.push(compiled.sql);
    } catch (e) {
      if (e instanceof ExprError) {
        throw new ValidationError([{ path: 'filter', code: e.reason, message: e.message }]);
      }
      throw e;
    }
  }

  const keys = sortKeys(access, q.sort, params);
  const atoms = keys.flatMap((k) => k.atoms);
  const fingerprint = queryFingerprint(type.id, filter, keys, listAction(q.action));

  let cursor: WalkCursor | null = null;
  let after: string | null = null;
  if (q.cursor !== undefined) {
    const at = decodeCursor(q.cursor, fingerprint, keys.length);
    const values: unknown[] = [];
    for (const [i, key] of keys.entries()) {
      const v = key.cursorValues(at.k[i]);
      if (v === undefined) throw invalidCursor();
      values.push(...v);
    }
    after = afterSql(atoms, values, at.id, params);
    where.push(after);
    cursor = { value: values[0] ?? null, id: at.id };
  }
  where.push(...readCondition);
  return { params, where, filter, keys, atoms, fingerprint, cursor, after };
}

/** records.md §6.2 to §6.5. */
export async function list(ctx: StoreContext, q: ListQuery): Promise<ListResult> {
  const type = typeOf(ctx, q?.typeId);
  // The states of the type's stored computed fields are read once, before the query is resolved:
  // a `read` field is unknown here, a stored one being recalculated is `field_not_ready` (§2.4).
  // With `action` (design part 12, 2.14) the read conditions also carry the action's: the rows
  // are those on which `read` and the action both hold; an action not allowed is refused here.
  const read = actionAccess(ctx, type, readAccess(ctx, type), q.action);
  const access = withReadiness(read, await readinessOf(ctx, type));
  const limit = limitOf(q.limit);
  // The refusals, before the database is touched; the SQL text of this call is not used.
  const checked = listParts(ctx, q, type, access, 'check');
  const { keys, fingerprint, cursor } = checked;

  // The index is considered only now, after `access.resolve` accepted the filter and the sort
  // (design §2.3 fork 5). Without a field it could use, `list` reads no state row.
  const planQuery: IndexPlanQuery = {
    typeId: type.id,
    filter: checked.filter,
    sort: keys,
    cursorEmpty: cursor !== null && keys.length > 0 && cursor.value === null,
  };
  const fields = indexFieldsOf(ctx.schema, planQuery);
  // The guard (§6.13) considers only a list that names a field other than `id`, `ownerId` and
  // `createdAt`. Its suggestions come from the fields `access.resolve` accepted, so never a hidden
  // one; with `RECORD_INDEX=off` the index cannot help, so it suggests and refuses nothing.
  const guarded = listNeedsGuard(checked.filter, keys);
  const suggested = guarded && !recordIndexOff() ? suggestIndex(ctx.schema, planQuery) : [];
  // Candidates from the read condition (step TPERFS02b): only a scope over a flagged `orgUnit`
  // field that the whole read rule implies. Its field is never added to `fields`, `suggested` or
  // the guard: nothing a caller is told names a field because the read condition names it.
  const scope = scopeStepOf(type, (ctx.policy.types[type.id] ?? ctx.policy.all)?.read);

  const page = async (tx: TenantReadTx): Promise<Answer> => {
    await readSettings(tx);
    // Every statement below is built here, in the transaction that runs it.
    const parts = listParts(ctx, q, type, await accessIn(ctx, tx, type, access));
    const { params, where, atoms } = parts;
    const table = tableOf(type);
    const native = nativeEntriesOf(type);
    const columns = [
      rowColumns(access.visible),
      ...parts.keys.flatMap((k, i) => (k.keySql ? [`${k.keySql} as ${keyColumn(i)}`] : [])),
    ].join(', ');
    const order = [...atoms.map((a) => `${a.sql} ${a.dir} nulls last`), 'r.id asc'].join(', ');
    params.push(limit + 1);
    const limitRef = `$${params.length}`;
    // The page is chosen by ids first and its rows are built after: the sort then carries only
    // the id and its keys, and the row columns (times as text, typed columns as JSON) are
    // computed for the rows of the page, not for every row that passes the filter (K3,
    // docs/KPI_LOG.md). The ids are an array and each is looked up by its id (`offset 0` keeps
    // the lookup apart; the primary key serves it, as the only index of a record table that also
    // holds deleted rows, `test/list-one-read.test.ts`): the inner query runs once whatever the planner expects. As `r.id in (...)` it
    // was joined, and where the planner expects one row on both sides (a workspace that is not in
    // the statistics yet) it ran again for every row of the tenant.
    const pageOver = (conditions: readonly string[], from = `${table} r`, by = order) =>
      `unnest(array(select r.id from ${from} where ${conditions.join(' and ')} ` +
      `order by ${by} limit ${limitRef})) with ordinality as p(id, plan_pos) ` +
      `cross join lateral (select ${columns} from ${table} r ` +
      `where r.type_id = $1::uuid and r.id = p.id offset 0) x`;
    const text = `select x.* from ${pageOver(where)} order by p.plan_pos`;
    const plain = () => tx.query<RawPageRow>(text, params);
    // The scan, guarded on a large type. `planned` is true when the plan was the scan from the
    // start (only then may it be refused); false for a scan after a lookup or a walk fell back.
    const scan = async (ready: ReadonlySet<string>, planned: boolean): Promise<Scanned> => {
      if (!guarded) return { raw: await plain() };
      const level = guardLevel(await liveCountOf(tx, type.id));
      if (level === 'none') return { raw: await plain() };
      // A ready index is already there: only the others would help.
      const help = suggested.filter((id) => !ready.has(id));
      if (level === 'refuse' && planned && help.length > 0) throw refusal(type, help);
      const raw = await runGuarded(
        tx,
        plain,
        () => new QueryLimitError('QUERY_TOO_SLOW', type.id, help[0]),
      );
      return help.length > 0 ? { raw, notice: { code: 'INDEX_SUGGESTED', fields: help } } : { raw };
    };
    if (fields.length === 0 && scope === null) {
      return { ...(await scan(new Set(), true)), path: 'scan', native: native !== null };
    }

    // The same rows as the scan's, through a page statement over candidate conditions.
    const base: AttemptBase = {
      tenantId: ctx.db.tenantId,
      params,
      native,
      // Each candidate is looked up by its id, as above: joined freely, a planner that expects
      // one candidate compares every record with all of them. In the order of the ids alone the
      // candidates go in sorted and only those after the cursor (whose condition names only `r.id`
      // then), so the lookups start and stop with the page.
      rows: (candidates, extra) => {
        const byId = atoms.length === 0;
        const some = byId && parts.after !== null;
        const ids = some
          ? `select r.id from (${candidates}) as r(id) where ${parts.after}`
          : candidates;
        const from =
          `unnest(array(${ids}${byId ? ' order by 1' : ''})) with ordinality as c(id, n) ` +
          `cross join lateral (select r.* from ${table} r where r.id = c.id offset 0) r`;
        const page = pageOver([...where, ...extra], from, byId ? 'c.n' : order);
        return `select x.*, p.plan_pos from ${page}`;
      },
      matches: (extra) =>
        `exists (select 1 from ${table} r where ${[...extra, ...where].join(' and ')} offset 0)`,
    };
    // One statement (none for a moved type) reads the state rows of the filter's and sort's fields
    // and, for a scoped read, of the scope's field. Only the former reach the plan of the filter
    // and the guard.
    const asked = scope && !fields.includes(scope.field.id) ? [...fields, scope.field.id] : fields;
    const readyAll = await readyIndexFields(tx, type, asked);
    const ready = new Set(fields.filter((id) => readyAll.has(id)));
    const choice = planList(ctx.schema, { ...planQuery, sort: parts.keys, ready });
    const run: AttemptRun = {
      base,
      limit,
      cursor: parts.cursor,
      oneKey: parts.keys.length === 1,
      sortSql: atoms[0]?.sql ?? '',
      scan: () => scan(ready, choice.plan === 'scan'),
    };
    const found = await (scope && readyAll.has(scope.field.id)
      ? scopedAttempt(tx, choice, scope, run)
      : attempt(tx, choice, run));
    return { ...found, native: native !== null };
  };
  const { answer, rows } = await ctx.db.read(async (tx) => {
    const answer = await page(tx);
    // A stored computed field being recalculated shows the value computed from the row (4.7).
    const shown = answer.raw.slice(0, limit).map((r) => toRow(type, r, access));
    return { answer, rows: await overlayFilling(ctx, tx, type, shown) };
  });
  countIndexPlan(answer.path, answer.fallback, answer.native);
  const raw = answer.raw;

  const last = rows.at(-1);
  const lastRaw = raw[rows.length - 1];
  const nextCursor =
    raw.length > limit && last
      ? encodeCursor(fingerprint, {
          k: keys.map((k, i) => (k.keySql ? (lastRaw?.[keyColumn(i)] ?? null) : k.keyOf(last))),
          id: last.id,
        })
      : null;
  return answer.notice ? { rows, nextCursor, notice: answer.notice } : { rows, nextCursor };
}

/**
 * §6.13: the refusal of a guarded list from `GUARD_REFUSE_FROM` live records. It names a field the
 * caller can see: one that is flagged and whose index is still filling when there is one (the
 * caller only has to wait), else the first field whose index would help. Never a count.
 */
function refusal(type: RecordTypeDef, help: readonly string[]): QueryLimitError {
  const filling = help.find((id) => type.fields.find((f) => f.id === id)?.indexed === true);
  return filling !== undefined
    ? new QueryLimitError('FILTER_INDEX_FILLING', type.id, filling)
    : new QueryLimitError('FILTER_NOT_INDEXED', type.id, help[0]);
}

type RawPageRow = Parameters<typeof toRow>[1] & Record<string, unknown>;
/** The rows of a scan, and the note of §6.13 when the scan was guarded and an index would help. */
interface Scanned {
  raw: RawPageRow[];
  notice?: ListNotice;
}
/** The rows of the page (at most `limit + 1`) and the path that answered, as counted. */
interface Answer extends Scanned {
  path: IndexPlanPath;
  fallback?: WalkFallback;
  /** The type's records are in its own table. */
  native?: boolean;
}
/** A row of an attempt: the page's row columns, null in the one row of an empty page. */
type AttemptRow = Partial<RawPageRow> & {
  plan_entries?: number;
  plan_left?: number;
  plan_cands?: number;
};
const pageOf = (result: AttemptRow[]): RawPageRow[] =>
  result.filter((r) => r.id !== null && r.id !== undefined) as RawPageRow[];

/** What an attempt needs besides the plan: the page, its limit and cursor, and the scan. */
interface AttemptRun {
  base: AttemptBase;
  limit: number;
  cursor: WalkCursor | null;
  oneKey: boolean;
  sortSql: string;
  scan: () => Promise<Scanned>;
}

/**
 * Runs the plan in one read transaction, one statement per attempt (design §2.3 fork 5): the
 * lookup when its probe holds at most `lookupMax` entries; else the walk at the first size, then
 * at the second when fewer than `limit + 1` rows matched; else the scan, with the reason a walk
 * fell back.
 */
async function attempt(
  tx: TenantReadTx,
  choice: IndexPlanChoice,
  run: AttemptRun,
): Promise<Answer> {
  const limits = indexPlanLimits();
  if (choice.lookup) {
    const s = lookupStatement(run.base, choice.lookup, limits.lookupMax);
    const result = await tx.query<AttemptRow>(s.text, s.params);
    if (Number(result[0]?.plan_entries) <= limits.lookupMax) {
      return { raw: pageOf(result), path: 'lookup' };
    }
  }
  let fallback: WalkFallback | undefined;
  if (choice.walk) {
    for (const [i, size] of limits.walkSizes.entries()) {
      const s = walkStatement(run.base, choice.walk, {
        size,
        spreadFactor: limits.spreadFactor,
        cursor: run.cursor,
        oneKey: run.oneKey,
        sortSql: run.sortSql,
      });
      const result = await tx.query<AttemptRow>(s.text, s.params);
      const page = pageOf(result);
      if (Number(result[0]?.plan_cands) > size * limits.spreadFactor) {
        fallback = 'walkTooSpread';
        break;
      }
      // Every record outside the candidates sorts after all of them: a full page is exact.
      if (page.length > run.limit) return { raw: page, path: i === 0 ? 'walk1' : 'walk2' };
      if (Number(result[0]?.plan_left) < size) {
        // All entries left were candidates; records without a value may follow them.
        fallback = 'walkNotFilled';
        break;
      }
      fallback = 'walkTooFew';
    }
  }
  const scanned = await run.scan();
  return fallback ? { ...scanned, path: 'scan', fallback } : { ...scanned, path: 'scan' };
}

/**
 * The plan of a scoped read (step TPERFS02b): the read rule gives candidates (`scope`, its field
 * ready in this transaction). Each statement below runs in the read transaction of `list`.
 *
 * 1. One probe counts the entries of the filter's lookup (the one `planList` chose) and of the
 *    scope, each up to `lookupMax + 1`; it reads no record and carries no read condition.
 * 2. The lookup over the step with the fewest entries, when that is at most `lookupMax` (the
 *    filter's on a tie): the statement of `lookupStatement` with that count as its most entries.
 *    It probes again in its own snapshot: more entries than at the probe make it fall through,
 *    never change a row.
 * 3. Else the walk of `planList`, at the second size, through `streamWalkStatement`: it stops at
 *    the page instead of reading every candidate, so a scope that admits a small share of the
 *    records costs no walk at the first size.
 * 4. Else the scan, with the reason a walk fell back. The guard sees the plan of the filter and
 *    the sort only: `run.scan` was built from them.
 *
 * Every row comes from the page statement with the whole filter, read condition and order.
 */
async function scopedAttempt(
  tx: TenantReadTx,
  choice: IndexPlanChoice,
  scope: ScopeStep,
  run: AttemptRun,
): Promise<Answer> {
  const limits = indexPlanLimits();
  const steps: (LookupStep | ScopeStep)[] = choice.lookup ? [choice.lookup, scope] : [scope];
  const probe = probeStatement(
    run.base.tenantId,
    run.base.params[0] as string,
    steps,
    limits.lookupMax,
    run.base.native,
  );
  const [counted] = await tx.query<Record<string, number>>(probe.text, probe.params);
  let best: LookupStep | ScopeStep | null = null;
  let fewest = limits.lookupMax + 1;
  for (const [n, step] of steps.entries()) {
    const entries = Number(counted?.[`plan_${n}`]);
    if (entries < fewest) [best, fewest] = [step, entries];
  }
  if (best) {
    // At most the entries the probe counted: the planner then expects that many candidates, not
    // `lookupMax`, and probes the records by id instead of reading every record of the type. A
    // step that has more entries now than at the probe falls through to the walk or the scan.
    const s = lookupStatement(run.base, best, fewest);
    const result = await tx.query<AttemptRow>(s.text, s.params);
    if (Number(result[0]?.plan_entries) <= fewest) {
      return { raw: pageOf(result), path: 'lookup' };
    }
  }
  let fallback: WalkFallback | undefined;
  if (choice.walk) {
    const size = limits.walkSizes[1];
    const s = streamWalkStatement(run.base, choice.walk, {
      size,
      spreadFactor: limits.spreadFactor,
      limit: run.limit,
      cursor: run.cursor,
      oneKey: run.oneKey,
      sortSql: run.sortSql,
    });
    const result = await tx.query<AttemptRow>(s.text, s.params);
    const page = pageOf(result);
    if (Number(result[0]?.plan_cands) > size * limits.spreadFactor) fallback = 'walkTooSpread';
    else if (page.length > run.limit) return { raw: page, path: 'walk2' };
    else fallback = Number(result[0]?.plan_left) < size ? 'walkNotFilled' : 'walkTooFew';
  }
  const scanned = await run.scan();
  return fallback ? { ...scanned, path: 'scan', fallback } : { ...scanned, path: 'scan' };
}
