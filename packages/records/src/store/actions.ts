// Named actions on the store (design part 12, 2.14; docs/contracts/permissions.md §3.11,
// records.md §6.2, §6.16). `allows` answers whether the caller may do an action, on a type or on
// one record; `actionAccess` narrows a read to the records on which a named action holds too
// (`list`'s `action`). Every condition is compiled by `compileRule` (condition.ts), the compiler
// of the read and write rules, so an action's `when` and its link-rule branches mean exactly what
// they mean on a read. A named action always needs `read`: a record the caller may not read is
// never one on which a named action holds. `allowsInChange` answers the same inside the transaction
// of a change, for server code that writes rows the store does not write (docs/design/part-16.md).
import { type Actor, ForbiddenError, type TenantWriteTx } from '@erp/db';
import type {
  AccessPolicy,
  AccessRule,
  RecordTypeDef,
  SchemaView,
  TypePolicy,
} from '../contract.ts';
import {
  type CompiledRule,
  compileRule,
  type RowCondition,
  type RuleContext,
} from './condition.ts';
import {
  type ReadAccess,
  readAccessOrNull,
  readSettings,
  type StoreContext,
  tableOf,
  typeOf,
  UUID,
} from './get.ts';

/** The four actions of a type policy (permissions.md §1.3, `RULE_ACTIONS` of `@erp/permissions`). */
const RULE_ACTIONS: readonly string[] = ['read', 'create', 'update', 'delete'];
/** The key of a named action (permissions.md §1.3, `NAMED_ACTION_PATTERN`). */
const ACTION_KEY = /^[a-z][a-z0-9_]{0,39}$/;
/** The built-in named action whose absent rule is the type's `read` (records.md §3.4). */
const EXPORT_ACTION = 'export';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The rule of action `action` of a type policy, as records.md §3.4 reads it: one of the four
 * actions by its own member; a named key by its entry in `actions`, or, without one, the type's
 * `read` for `export` and nothing for any other key (as `namedRule` of `@erp/permissions`, which
 * this package cannot import: that package depends on this one). Anything that is no action key
 * allows nothing.
 */
function ruleOf(policy: TypePolicy, action: string): AccessRule | undefined {
  if (RULE_ACTIONS.includes(action)) return policy[action as 'read'];
  if (!ACTION_KEY.test(action)) return undefined;
  const actions: unknown = policy.actions;
  if (isObject(actions) && Object.hasOwn(actions, action)) {
    const rule: unknown = actions[action];
    return isObject(rule) ? (rule as unknown as AccessRule) : undefined;
  }
  return action === EXPORT_ACTION ? policy.read : undefined;
}

/** True when `action` is a named action (not one of the four): it needs `read` as well. */
const isNamed = (action: string): boolean => !RULE_ACTIONS.includes(action);

/**
 * True when `action`'s rule on `type` is the type's `read` rule itself (`read`, or an absent
 * `export`): its condition is already among the read conditions, so it is not added twice (the
 * same rows, without testing the read condition and its branches a second time on every row).
 */
function isReadRule(
  ctx: Pick<RuleContext, 'policy'>,
  type: RecordTypeDef,
  action: unknown,
): boolean {
  if (typeof action !== 'string') return false;
  const policy = ctx.policy.types[type.id] ?? ctx.policy.all;
  return policy !== undefined && ruleOf(policy, action) === policy.read;
}

/** The compiled rule of `action` on `type` under the store's policy; null when it never allows. */
function actionRule(ctx: RuleContext, type: RecordTypeDef, action: unknown): CompiledRule {
  if (typeof action !== 'string') return null;
  const policy = ctx.policy.types[type.id] ?? ctx.policy.all;
  if (!policy) return null;
  return compileRule(ctx, type, ruleOf(policy, action));
}

/**
 * records.md §6.2: the read access of `list` with `action`. Absent or `read` is the read access
 * itself; any other action adds its condition to the read conditions, so the rows are those on
 * which both hold, inside the SQL `WHERE`. An action that is not allowed on the type is
 * `ForbiddenError`, like an unreadable type.
 */
export function actionAccess(
  ctx: StoreContext,
  type: RecordTypeDef,
  access: ReadAccess,
  action: unknown,
): ReadAccess {
  if (action === undefined || action === 'read') return access;
  const rule = actionRule(ctx, type, action);
  if (rule === null) throw new ForbiddenError();
  const condition = rule.condition;
  if (condition === null || isReadRule(ctx, type, action)) return access;
  // Without `read`: the conditions are no longer those of the read rule alone, and stored totals
  // (track TS9B) answer only for a rule they reduced whole.
  const { read: _rule, ...narrowed } = access;
  return {
    ...narrowed,
    conditions: (params) => [...access.conditions(params), condition(params)],
  };
}

/**
 * The action a `list` names for its cursor fingerprint: absent and `read` give `undefined`, so
 * the cursors of a plain read list stay as they were; any other action is kept as given.
 */
export function listAction(action: unknown): string | undefined {
  return action === undefined || action === 'read' ? undefined : String(action);
}

/**
 * records.md §6.16 (`RecordStore.allows`). Without `recordId`: whether the type's rule for
 * `action` allows (`allow: true` and a rule that compiles, with or without a condition), a named
 * action only when `read` allows too. With `recordId`: whether the record exists, the caller may
 * read it, and the action's condition (its `when` or one of its branches) holds on it, in one
 * statement. An unknown type is `NotFoundError`; any other refusal is `false`.
 */
export async function allows(
  ctx: StoreContext,
  typeId: string,
  action: string,
  recordId?: string,
): Promise<boolean> {
  const type = typeOf(ctx, typeId);
  const rule = actionRule(ctx, type, action);
  if (rule === null) return false;
  const read = readAccessOrNull(ctx, type);
  if (read === null && isNamed(action)) return false;
  if (recordId === undefined) return true;
  if (read === null || typeof recordId !== 'string' || !UUID.test(recordId)) return false;
  const own = isReadRule(ctx, type, action) ? null : rule.condition;
  return ctx.db.read(async (tx) => {
    await readSettings(tx);
    // Built here, in the transaction that runs it (tableOf, get.ts).
    const params: unknown[] = [type.id, recordId];
    const where = [
      'r.type_id = $1::uuid',
      'r.id = $2::uuid',
      'r.deleted_at is null',
      ...read.conditions(params),
      ...(own ? [own(params)] : []),
    ];
    const rows = await tx.query(
      `select 1 from ${tableOf(type)} r where ${where.join(' and ')}`,
      params,
    );
    return rows.length > 0;
  });
}

/**
 * Whether the action `action` of `policy` holds on every one of the records `recordIds` of
 * `typeId`, as the running change sees them: a row it inserted or changed itself included. One
 * statement for all ids, on `c.tx` alone. The rule is `actionRule`'s, so it means what it means in
 * `allows`; of the store's `db` the compiler takes the tenant, which is the transaction's.
 *
 * An id that is no UUID, names no live record of the type or a record of another tenant makes the
 * answer false; an empty list is true, whatever the rule; an unknown type is `NotFoundError`.
 *
 * `read` and every named action need the type's read rule on the rows too, as in `allows`. `create`,
 * `update` and `delete` do not: a create of the store proves its rule on the new row without
 * asking for read (`holdsOn`, access.ts). A caller that shows a row must ask for `read` itself.
 *
 * `policy` may be the caller's as it is: `effectivePolicy` adds hidden and read-only fields only,
 * which no rule looks at.
 */
export async function allowsInChange(
  c: { tx: TenantWriteTx; schema: SchemaView; actor: Actor; now?: () => Date },
  policy: AccessPolicy,
  typeId: string,
  action: string,
  recordIds: readonly string[],
): Promise<boolean> {
  const { tx, schema, actor } = c;
  const type = typeOf(c, typeId);
  if (recordIds.length === 0) return true;
  const ctx: RuleContext = {
    db: { tenantId: tx.tenantId },
    schema,
    policy,
    actor,
    now: c.now ?? (() => new Date()),
  };
  const rule = actionRule(ctx, type, action);
  if (rule === null) return false;
  const conditions: (RowCondition | null)[] = [rule.condition];
  if (isNamed(action) && !isReadRule(ctx, type, action)) {
    const read = actionRule(ctx, type, 'read');
    if (read === null) return false;
    conditions.push(read.condition);
  }
  const ids = [...new Set(recordIds)];
  if (!ids.every((id) => typeof id === 'string' && UUID.test(id))) return false;
  const params: unknown[] = [type.id, ids];
  const where = [
    'r.type_id = $1::uuid',
    'r.id = any($2::uuid[])',
    'r.deleted_at is null',
    ...conditions.flatMap((condition) => (condition ? [condition(params)] : [])),
  ];
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from ${tableOf(type)} r where ${where.join(' and ')}`,
    params,
  );
  return Number(row?.n) === ids.length;
}
