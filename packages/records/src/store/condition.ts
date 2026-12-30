// A permission condition compiled for the rows of one type (docs/contracts/permissions.md §1.5,
// §3.2, §4). Shared by the read side (`readAccess`, get.ts) and the write side (access.ts), so a
// condition means exactly the same on a read and on a write. `compileRule` compiles a whole
// `AccessRule`: its `when` or any of its link-rule branches (design part 12, 2.9, 2.10).
import {
  type AccessBranch,
  type AccessRule,
  BRANCH_ACTIONS,
  type BranchAction,
  ExprError,
  type RecordTypeDef,
  type Scope,
} from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { type StoreContext, tableOf } from './get.ts';
import { placedType } from './placement.ts';

/** A compiled condition: its SQL over the row alias `r`, its parameters pushed onto `params`. */
export type RowCondition = (params: unknown[]) => string;

/**
 * The most parameters the SQL of one compiled rule may bind. PostgreSQL allows 65,535 per
 * statement and a page query adds its own (filter, cursor, limit), so a rule over this bound does
 * not compile and never allows.
 */
export const ACCESS_PARAMS_MAX = 20_000;

/** The most link-rule branches of one rule (design part 12, 2.10); more never allows. */
export const ACCESS_BRANCHES_MAX = 20;

/**
 * A compiled rule: `null` when it never allows (not allowed, or it does not compile); otherwise
 * its condition, `null` there when the rule holds on every row.
 */
export type CompiledRule = { condition: RowCondition | null } | null;

/** What compiling a rule reads of the store: the scope, the schema, the policy and the tenant. */
export type RuleContext = Pick<StoreContext, 'actor' | 'now' | 'schema' | 'policy' | 'db'>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A typed type's table name, as `tableOf` (get.ts) accepts it. */
const TABLE = /^[a-z][a-z0-9_]{0,62}$/;
const LINK_TYPES: ReadonlySet<string> = new Set(['reference', 'multiReference']);

/**
 * The scope of a permission condition (§1.5): what the SQL of a rule and its reduction for stored
 * totals (`rollup/store-totals.ts`) both read.
 */
export const ruleScope = (ctx: Pick<StoreContext, 'actor' | 'now'>): Scope => ({
  user: { id: ctx.actor.userId },
  now: ctx.now().toISOString(),
});

/**
 * `when` compiled for rows of `type` through `compileExpr` and `fieldSql` over all fields of the
 * type, hidden ones included, with the scope of §1.5 only: the variables of a query never reach
 * it (§3.3). Null when it does not compile (an `ExprError`, for example a field the type no
 * longer has): a broken condition never allows (§1.6, §2.6).
 */
export function compileCondition(
  ctx: Pick<StoreContext, 'actor' | 'now'>,
  type: RecordTypeDef,
  when: unknown,
): RowCondition | null {
  const compile = (firstParam: number) => {
    const scope = ruleScope(ctx);
    return compileExpr(parseExpr(when), (ref) => fieldSql(type, ref), scope, { firstParam });
  };
  try {
    compile(1);
  } catch (e) {
    if (e instanceof ExprError) return null;
    throw e;
  }
  return (params) => {
    const compiled = compile(params.length + 1);
    params.push(...compiled.params);
    return `(${compiled.sql})`;
  };
}

/**
 * The branches of a `via` handed to the store, or null when it is malformed: not an array, more
 * than `ACCESS_BRANCHES_MAX` entries, an entry that is no object with a string `field`, an
 * `action` that is none of `BRANCH_ACTIONS`, or a `when` that `parseExpr` refuses. A malformed
 * `via` never allows (§1.6).
 */
function branchesOf(via: unknown): AccessBranch[] | null {
  if (!Array.isArray(via) || via.length > ACCESS_BRANCHES_MAX) return null;
  for (const entry of via as unknown[]) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return null;
    const branch = entry as { field?: unknown; when?: unknown; action?: unknown };
    if (typeof branch.field !== 'string') return null;
    // An action the store does not know is never read as the weaker `read` (fail closed).
    if (
      Object.hasOwn(branch, 'action') &&
      branch.action !== undefined &&
      !(BRANCH_ACTIONS as readonly unknown[]).includes(branch.action)
    ) {
      return null;
    }
    if (branch.when === undefined) continue;
    try {
      parseExpr(branch.when);
    } catch (e) {
      if (e instanceof ExprError) return null;
      throw e;
    }
  }
  return via as AccessBranch[];
}

/**
 * The read condition of `target` under the store's policy, its own branches not followed (one
 * step, design part 12, 2.9): `{ condition }` (null: every row) when the target is readable and
 * its `read.when` compiles, null when no row of it is readable that way. A rule with `via` and no
 * `when` admits through its branches only, so without them it admits nothing; a target rule the
 * store would refuse (malformed `via`) admits nothing either.
 */
function targetRead(ctx: RuleContext, target: RecordTypeDef): CompiledRule {
  return targetRule(ctx, target, 'read');
}

/** `targetRead` for one action's rule of the target (`read` or `update`), by the same reading. */
function targetRule(ctx: RuleContext, target: RecordTypeDef, action: BranchAction): CompiledRule {
  const rule = (ctx.policy.types[target.id] ?? ctx.policy.all)?.[action];
  if (rule?.allow !== true) return null;
  const via = (rule as { via?: unknown }).via;
  if (via !== undefined && branchesOf(via) === null) return null;
  if (rule.when === undefined) return via === undefined ? { condition: null } : null;
  const condition = compileCondition(ctx, target, rule.when);
  return condition === null ? null : { condition };
}

/**
 * What a branch asks of its target (design part 12, 2.9): the target's read condition, and for a
 * branch with `action: 'update'` its update condition as well, both without their own branches
 * (one step). The store lets a caller update only what they may read, so "may update the target"
 * is both. Null when no row of the target passes; else the conditions, none for "every row". An
 * action that is neither is refused here too, whatever checked the branch before: it is never
 * read as the weaker `read`. Exported for its test.
 */
export function targetConditions(
  ctx: RuleContext,
  target: RecordTypeDef,
  action: BranchAction,
): RowCondition[] | null {
  if (!(BRANCH_ACTIONS as readonly unknown[]).includes(action)) return null;
  const read = targetRead(ctx, target);
  if (read === null) return null;
  const conditions = read.condition ? [read.condition] : [];
  if (action === 'update') {
    const update = targetRule(ctx, target, 'update');
    if (update === null) return null;
    if (update.condition) conditions.push(update.condition);
  }
  return conditions;
}

/** The table name a branch built outside a tenant transaction gets: no statement can run with it. */
const NO_TABLE = '"no tenant transaction"';

/**
 * The table of a branch's target for the running tenant transaction (`tableOf`, get.ts). A
 * condition is also built outside one, where its text is never run: the parameter count of
 * `withinBound` and the refusal pass of `list` and `totals` (their SQL is built again inside the
 * transaction). There `tableOf` throws, and the branch names `NO_TABLE`, so such text fails if
 * it is ever run. A typed target's table name is checked when the branch compiles.
 */
function branchTable(target: RecordTypeDef): string {
  try {
    return tableOf(target);
  } catch {
    return NO_TABLE;
  }
}

/**
 * One branch `{ field, when?, action? }` over the rows of `type` (design part 12, 2.9), or null
 * when it holds on no row: `field` is no `reference` or `multiReference` field of the type, its
 * target is no type of the schema, the target is not readable (for `action: 'update'`: not
 * updatable) under the same policy, or a condition does not compile. The subquery is bound to the
 * store's tenant, the target type and live rows; its alias `r` shadows the outer row only inside
 * it. Every id and value is a parameter.
 */
function compileBranch(
  ctx: RuleContext,
  type: RecordTypeDef,
  branch: AccessBranch,
): RowCondition | null {
  const field = type.fields.find((f) => f.id === branch.field);
  if (!field || !LINK_TYPES.has(field.type) || !UUID.test(field.id)) return null;
  const target = ctx.schema.types.find((t) => t.id === field.targetTypeId);
  if (!target || !UUID.test(target.id)) return null;
  // The target's table is named when the condition is built, inside the transaction that runs
  // it (`tableOf` reads that transaction's storage layout and placements, get.ts); here only a
  // table name is checked, as `tableOf` checks it: outside a transaction the configured type's,
  // inside one that of the type as it is placed there.
  const placed = placedType(target);
  if (placed.storage !== 'json' && (!placed.table || !TABLE.test(placed.table))) return null;
  const asked = targetConditions(ctx, target, branch.action ?? 'read');
  if (asked === null) return null;
  let own: RowCondition | null = null;
  if (branch.when !== undefined) {
    own = compileCondition(ctx, type, branch.when);
    if (own === null) return null;
  }
  try {
    // Only the refusal: the SQL of the link field is taken below, inside the transaction that runs
    // it, because the field of a moved type is in a column of its own table there.
    fieldSql(type, field.id);
  } catch (e) {
    if (e instanceof ExprError) return null;
    throw e;
  }
  const tenantId = ctx.db.tenantId;
  return (params) => {
    const column = fieldSql(type, field.id).sql;
    const param = (value: unknown) => {
      params.push(value);
      return `$${params.length}::uuid`;
    };
    const readable = (): string => {
      const parts = [
        `r.tenant_id = ${param(tenantId)}`,
        `r.type_id = ${param(target.id)}`,
        'r.deleted_at is null',
      ];
      for (const condition of asked) parts.push(condition(params));
      const table = branchTable(target);
      return `select r.id from ${table} r where ${parts.join(' and ')}`;
    };
    const link =
      field.type === 'reference'
        ? `(${column}) in (${readable()})`
        : `exists (select 1 from tenant.record_links l where l.tenant_id = ${param(tenantId)} ` +
          `and l.from_record_id = r.id and l.field_id = ${param(field.id)} ` +
          `and l.to_record_id in (${readable()}))`;
    return own ? `(${own(params)} and ${link})` : `(${link})`;
  };
}

/** True when `condition` binds at most `ACCESS_PARAMS_MAX` parameters. */
function withinBound(condition: RowCondition): boolean {
  const probe: unknown[] = [];
  condition(probe);
  return probe.length <= ACCESS_PARAMS_MAX;
}

/**
 * A whole rule of the policy compiled for rows of `type` (§3.2, §4.2, §4.3; design part 12, 2.9,
 * 2.10): the rows on which its `when` holds or any branch of its `via` holds. Without `via` this
 * is `when` alone, exactly as `compileCondition` gives it (absent: every row). With `via`, an
 * absent `when` admits nothing of its own (a policy rule with branches always has `when`), and a
 * branch that holds on no row adds nothing. Null (never allows): `allow` not `true`, a `when`
 * that does not compile, a malformed `via`, or SQL over `ACCESS_PARAMS_MAX` parameters.
 */
export function compileRule(
  ctx: RuleContext,
  type: RecordTypeDef,
  rule: AccessRule | undefined,
): CompiledRule {
  if (rule?.allow !== true) return null;
  let own: RowCondition | null = null;
  if (rule.when !== undefined) {
    own = compileCondition(ctx, type, rule.when);
    if (own === null) return null;
  }
  const via = (rule as { via?: unknown }).via;
  let condition: RowCondition | null = own;
  if (via !== undefined) {
    const branches = branchesOf(via);
    if (branches === null) return null;
    const parts: RowCondition[] = own ? [own] : [];
    for (const branch of branches) {
      const compiled = compileBranch(ctx, type, branch);
      if (compiled) parts.push(compiled);
    }
    condition =
      parts.length === 0
        ? () => 'false'
        : (params) => `(${parts.map((part) => part(params)).join(' or ')})`;
  }
  if (condition !== null && !withinBound(condition)) return null;
  return { condition };
}
