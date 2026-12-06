// Where the access policy meets a write (docs/contracts/permissions.md §4). The read side attaches
// in `readAccess` (get.ts); this module gives the write side what it needs of the same policy: the
// action's permission and condition, the locked fields `L` and the values the caller may see.
// Conditions are compiled to SQL with `compileExpr` and `fieldSql` over all fields of the type and
// tested on the row inside the write's own transaction, so they mean exactly what they mean on a
// read (§3.2) and a refusal leaves nothing behind (R33).
import type { TenantWriteTx } from '@erp/db';
import {
  type AccessRule,
  ExprError,
  type RecordTypeDef,
  type Scope,
  type TypePolicy,
  type Values,
} from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { fieldSql } from '../sql/field-sql.ts';
import type { StoreContext } from './get.ts';
import { tableOf } from './get.ts';

export type WriteAction = 'create' | 'update' | 'delete';

/** A compiled condition: its SQL over the row alias `r`, its parameters pushed onto `params`. */
export type RowCondition = (params: unknown[]) => string;

/**
 * What the policy allows for one write action on one type. `null` when the action is not allowed
 * at all: no policy for the type, `allow` not `true`, or a condition that does not compile (§1.6,
 * §2.6: a broken condition never allows).
 */
export interface WriteAccess {
  /** The action's condition; `null` when the action holds on every row. */
  condition: RowCondition | null;
  /** `L`: hidden plus read-only custom fields; values sent for them are dropped (§4.1). */
  locked: ReadonlySet<string>;
  /** The values the caller may see: without the hidden fields `H` (§3.4). */
  values(values: Values): Values;
}

const ids = (list: unknown, fieldIds: Set<string>): string[] =>
  Array.isArray(list)
    ? list.filter((id): id is string => typeof id === 'string' && fieldIds.has(id))
    : [];

/** `P` of the type: `policy.types[typeId] ?? policy.all`. */
function ruleOf(ctx: StoreContext, type: RecordTypeDef): TypePolicy | undefined {
  return ctx.policy.types[type.id] ?? ctx.policy.all;
}

/** `H`: the entries of `P.hidden` that are custom fields of the type. */
function hiddenOf(rule: TypePolicy | undefined, type: RecordTypeDef): Set<string> {
  const fieldIds = new Set(type.fields.map((f) => f.id));
  return new Set(ids(rule?.hidden, fieldIds));
}

/**
 * The values of a row the caller may see (§3.4). It does not depend on the read rule: `create`
 * returns its row without hidden fields also to a caller who may not read it back (§4.2).
 */
export function visibleValues(ctx: StoreContext, type: RecordTypeDef): (values: Values) => Values {
  const hidden = hiddenOf(ruleOf(ctx, type), type);
  return (values) => Object.fromEntries(Object.entries(values).filter(([id]) => !hidden.has(id)));
}

/**
 * The condition `when` compiled for rows of `type`, with the scope of §1.5; null when it does not
 * compile (an `ExprError`, for example a field the type no longer has).
 */
function compileCondition(
  ctx: StoreContext,
  type: RecordTypeDef,
  when: unknown,
): RowCondition | null {
  const compile = (firstParam: number) => {
    const scope: Scope = { user: { id: ctx.actor.userId }, now: ctx.now().toISOString() };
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

/** The write access of the store's policy to `type` for `action`; null when it is not allowed. */
export function writeAccessOrNull(
  ctx: StoreContext,
  type: RecordTypeDef,
  action: WriteAction,
): WriteAccess | null {
  const rule = ruleOf(ctx, type);
  const grant: AccessRule | undefined = rule?.[action];
  if (!rule || grant?.allow !== true) return null;
  let condition: RowCondition | null = null;
  if (grant.when !== undefined) {
    condition = compileCondition(ctx, type, grant.when);
    if (condition === null) return null;
  }
  const fieldIds = new Set(type.fields.map((f) => f.id));
  const hidden = hiddenOf(rule, type);
  const locked = new Set([...hidden, ...ids(rule.readonly, fieldIds)]);
  return { condition, locked, values: visibleValues(ctx, type) };
}

/**
 * A values patch without the keys of locked fields (§4.1): they are not validated, not written
 * and not audited. Input that is no plain object is passed on for validation to refuse.
 */
export function dropLocked<T>(values: T, locked: ReadonlySet<string>): T {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return values;
  if (locked.size === 0) return values;
  return Object.fromEntries(
    Object.entries(values as Record<string, unknown>).filter(([id]) => !locked.has(id)),
  ) as T;
}

/**
 * True when `condition` holds on the stored row `id` of `type` as this transaction sees it: the
 * row before a change, or the row a change has just written (§4.2, §4.3). A null result is false.
 */
export async function holdsOn(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  condition: RowCondition | null,
): Promise<boolean> {
  if (condition === null) return true;
  const params: unknown[] = [type.id, id];
  const sql = condition(params);
  const rows = await tx.query(
    `select 1 from ${tableOf(type)} r
     where r.type_id = $1::uuid and r.id = $2::uuid and r.deleted_at is null and ${sql}`,
    params,
  );
  return rows.length > 0;
}
