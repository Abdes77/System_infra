// `formulas` (docs/design/part-07.md 2.13, 2.28, 4.7 "Procedures", 4.8; step T07DS12). The request
// path has checked each procedure's feature (`records.formulas`, else NOT_FOUND; `core` for
// `plans`) and, for `check`, `status` and `retry`, the grant `config.edit.data` (else FORBIDDEN;
// `customize` implies it) before a handler runs.
//
// - `check` plans a formula against the caller's draft. The caller's rights are their own in the
//   published configuration (as `workflows.check` reads them, never `ctx.policy`, which a preview
//   header replaces): a record type the caller cannot read and a field hidden from them (a computed
//   field over a hidden input included, `effectivePolicy`) are taken out of the draft schema
//   first, so each is answered exactly like one that does not exist. Staff's work is checked
//   against the whole draft. It writes nothing.
// - `functions` is the function list of the language.
// - `plans` sends plans to the browser: per record type the caller may read, only the plans whose
//   every input (own fields, `via` hops and targets, rollup sources, measures and conditions) the
//   caller's effective policy shows, and rule messages only of readable types. Never the text.
// - `status` reads `tenant.computed_fields`; `retry` restarts a `failed` field in one
//   `commitChange` that also queues `formula.recalc` for its type.
import { type ConfigStack, type EffectiveConfig, effectiveConfig, toSchemaView } from '@erp/config';
import { holderAttributes, loadConfigInput } from '@erp/config/server';
import { type Change, commitChange, ValidationError } from '@erp/db';
import type { FormulaIssue, FType, Node, Plan } from '@erp/formula';
import { toExpr } from '@erp/formula/expr';
import { functionList } from '@erp/formula/functions';
import { jobEvent } from '@erp/jobs';
import { grantsOf } from '@erp/permissions';
import { getUserRoleIds } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import {
  COMPUTED_FIELD_TYPES,
  type FormulaMode,
  formulaMode,
  planFormula,
  plansOf,
  postingRule,
} from '@erp/records/formula/server';
import {
  type AccessPolicy,
  effectivePolicy,
  type SchemaView,
  SYSTEM_FIELDS,
} from '@erp/records/model';
import { FORMULA_RECALC_JOB } from '../jobs/formula-recalc.ts';
import { tenantContext } from '../middleware/context.ts';
import { hiddenFor, type PublishHolder, publishedHolder } from '../workflows/publish-check.ts';
import { impl } from './base.ts';
import { draftWithLayers } from './builder.ts';
import { mapped } from './records.ts';
import { visibleSchema } from './workflows.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Hidden = (typeId: string, fieldId: string) => boolean;

/** The rights of nobody: every type unreadable, every field hidden. */
const NOBODY: PublishHolder = { policy: { types: {} }, grants: grantsOf([]) };

/** Not a field id: `hidden(typeId, NO_FIELD)` is true exactly when the type cannot be read. */
const NO_FIELD = '';

/**
 * The formula type a default of a field of this type must have; a type that is absent (a
 * reference, a list) is checked without an expected type, because its formula type depends on
 * the field itself. A choice default is the text of an option id (as `plansOf` checks it).
 */
const DEFAULT_TYPES: ReadonlyMap<string, FType> = new Map<string, FType>([
  ['text', 'text'],
  ['longText', 'text'],
  ['email', 'text'],
  ['phone', 'text'],
  ['url', 'text'],
  ['choice', 'text'],
  ['number', 'number'],
  ['money', 'money'],
  ['boolean', 'boolean'],
  ['date', 'date'],
  ['dateTime', 'dateTime'],
  ['user', 'user'],
]);

export type CheckPurpose = 'computed' | 'default' | 'showWhen' | 'rule';

export interface FormulaCheckInput {
  typeId: string;
  formula: string;
  purpose: CheckPurpose;
  fieldType?: string | undefined;
  stored?: boolean | undefined;
}

/** An issue of `@erp/formula`, or `invalid_setting` for a setting the formula cannot have. */
export type CheckIssue = Omit<FormulaIssue, 'code'> & {
  code: FormulaIssue['code'] | 'invalid_setting';
};

export interface FormulaCheckAnswer {
  ok: boolean;
  resultType?: unknown;
  mode?: FormulaMode;
  issues: CheckIssue[];
  expr?: unknown;
}

/** Every field id a plan reads: own fields, `via` hops and targets, rollup references,
 * measures and the fields of their conditions, option fields. */
function fieldsRead(plan: Plan): Set<string> {
  const out = new Set<string>(plan.deps);
  const stack: Node[] = [plan.ast];
  while (stack.length > 0) {
    const node = stack.pop() as Node;
    switch (node.k) {
      case 'field':
        for (const ref of node.via ?? []) out.add(ref);
        out.add(node.id);
        break;
      case 'rollup':
        out.add(node.fieldId);
        if (node.measure !== undefined) out.add(node.measure);
        if (node.where !== undefined) stack.push(node.where);
        break;
      case 'var':
        if (node.fieldId !== undefined) out.add(node.fieldId);
        break;
      case 'option':
        out.add(node.fieldId);
        break;
      case 'un':
        stack.push(node.a);
        break;
      case 'bin':
        stack.push(node.l, node.r);
        break;
      case 'call':
        stack.push(...node.args);
        if (node.where !== undefined) stack.push(node.where);
        break;
      default:
        break;
    }
  }
  return out;
}

/** An issue that covers the whole formula text. */
const whole = (code: 'invalid_setting', formula: string): CheckIssue => ({
  code,
  from: 0,
  to: formula.length,
});

/**
 * The answer of `formulas.check` on `schema` (the caller's visible draft schema). Pure: no I/O.
 * Throws `NotFoundError` for a type `schema` does not hold.
 */
export function formulaCheck(schema: SchemaView, input: FormulaCheckInput): FormulaCheckAnswer {
  const { typeId, formula, purpose, fieldType } = input;
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) throw new NotFoundError('unknown record type');
  let expect: FType | undefined;
  if (purpose === 'computed' && fieldType !== undefined) {
    // Design 2.20: a computed field's type is its result type, one of six.
    if (!COMPUTED_FIELD_TYPES.has(fieldType)) {
      return { ok: false, issues: [whole('invalid_setting', formula)] };
    }
    expect = fieldType as FType;
  }
  if (purpose === 'default' && fieldType !== undefined) expect = DEFAULT_TYPES.get(fieldType);
  const planned = planFormula(
    schema,
    typeId,
    formula,
    purpose,
    expect === undefined ? {} : { expect },
  );
  if (!planned.ok) return { ok: false, issues: planned.issues.map((i) => ({ ...i })) };
  const { plan } = planned;
  const out: FormulaCheckAnswer = { ok: true, resultType: plan.type, issues: [] };
  if (purpose === 'computed') {
    // The modes of the draft's computed fields this formula reads (design 2.21).
    const modes = new Map<string, FormulaMode>();
    for (const typePlans of plansOf(schema).types.values()) {
      for (const [fieldId, c] of typePlans.computed) modes.set(fieldId, c.mode);
    }
    const reads = [...fieldsRead(plan)];
    const posting = postingRule(type, reads);
    const readsReadField = posting.readsLater || reads.some((id) => modes.get(id) === 'read');
    const mode = formulaMode(plan, {
      ...(input.stored === undefined ? {} : { stored: input.stored }),
      readsReadField,
      neverStored: posting.neverStored,
    });
    if (mode === null)
      return { ok: false, resultType: plan.type, issues: [whole('invalid_setting', formula)] };
    out.mode = mode;
  }
  if (purpose === 'showWhen') {
    const translated = toExpr(plan);
    if (translated.ok) out.expr = translated.expr;
  }
  return out;
}

/** The caller's rights in the published configuration; null for staff (their work is not
 * checked against rights, as publishing does not). */
async function callerHolder(t: ReturnType<typeof tenantContext>): Promise<PublishHolder | null> {
  const staff = t.actor.staffId !== null && t.actor.staffId !== undefined;
  if (staff) return null;
  const userId = t.actor.userId;
  if (userId === null || userId === undefined) return NOBODY;
  const published = await loadConfigInput(t.db.tenantId);
  const stack: ConfigStack = { layers: published.layers, doc: published.doc };
  // The holder's attributes, only when a live role of the published configuration names a role
  // variable (design part 12, 2.8), as `workflows.check` reads them.
  const attributes = await holderAttributes(published, t.db, userId);
  return publishedHolder(stack, await getUserRoleIds(t.db, userId), userId, attributes);
}

/** The draft schema as the holder may see it (the whole one for staff). */
function draftSchemaFor(effective: EffectiveConfig, holder: PublishHolder | null): SchemaView {
  const all = toSchemaView(effective);
  if (holder === null) return all;
  return visibleSchema(all, hiddenFor({ policy: effectivePolicy(holder.policy, all) }));
}

export interface TypePlansOut {
  computed: Record<string, { plan: Plan; mode: FormulaMode }>;
  defaults: Record<string, Plan>;
  showWhen: Record<string, Plan>;
  rules: { id: string; plan: Plan | null; fieldId?: string; message: Record<string, string> }[];
}

/**
 * The published plans of `schema` that `policy` may see (design 4.7 "Procedures", 5 T07D case 4).
 * The policy is applied as the record store applies it (`effectivePolicy`). Per record type the
 * policy may read: a computed field's plan (with its mode), a default and a show-when condition
 * only when the field is not hidden and every input the plan reads is visible; a rule with its
 * message, its plan only when every input is visible (else `null`), its `fieldId` only when that
 * field is not hidden. A type without anything to send is left out. Pure: no I/O.
 */
export function visiblePlans(
  schema: SchemaView,
  policy: AccessPolicy,
): Record<string, TypePlansOut> {
  const hidden: Hidden = hiddenFor({ policy: effectivePolicy(policy, schema) });
  const readable = (typeId: string) => !hidden(typeId, NO_FIELD);
  const ownerOf = new Map<string, string>();
  const targetOf = new Map<string, string | undefined>();
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (ownerOf.has(field.id)) continue;
      ownerOf.set(field.id, type.id);
      targetOf.set(field.id, field.targetTypeId);
    }
  }
  /** A field read on type `at`: visible when the type is readable and the field not hidden. A
   * field id the schema does not hold (a system name) is read on `at`. */
  const shows = (at: string, fieldId: string) => {
    const owner = ownerOf.get(fieldId);
    if (owner === undefined && !Object.hasOwn(SYSTEM_FIELDS, fieldId)) return false;
    const typeId = owner ?? at;
    return readable(typeId) && !hidden(typeId, fieldId);
  };
  /** Whether every input of `plan` (on type `typeId`) is visible; a node this walk does not
   * know counts as hidden. */
  const seesAll = (plan: Plan, typeId: string): boolean => {
    if (!readable(typeId)) return false;
    for (const dep of plan.deps) if (!shows(typeId, dep)) return false;
    const stack: [Node, string][] = [[plan.ast, typeId]];
    while (stack.length > 0) {
      const [node, at] = stack.pop() as [Node, string];
      switch (node.k) {
        case 'field': {
          let here = at;
          for (const ref of node.via ?? []) {
            if (!shows(here, ref)) return false;
            const target = targetOf.get(ref);
            if (target === undefined || !readable(target)) return false;
            here = target;
          }
          if (!shows(here, node.id)) return false;
          break;
        }
        case 'rollup':
          if (!readable(node.typeId) || !shows(node.typeId, node.fieldId)) return false;
          if (node.measure !== undefined && !shows(node.typeId, node.measure)) return false;
          if (node.where !== undefined) stack.push([node.where, node.typeId]);
          break;
        case 'var':
          if (node.fieldId !== undefined && !shows(at, node.fieldId)) return false;
          break;
        case 'option':
          if (!shows(at, node.fieldId)) return false;
          break;
        case 'un':
          stack.push([node.a, at]);
          break;
        case 'bin':
          stack.push([node.l, at], [node.r, at]);
          break;
        case 'call':
          for (const arg of node.args) stack.push([arg, at]);
          if (node.where !== undefined) stack.push([node.where, at]);
          break;
        case 'num':
        case 'text':
        case 'bool':
        case 'blank':
          break;
        default:
          return false;
      }
    }
    return true;
  };

  const plans = plansOf(schema);
  const out: Record<string, TypePlansOut> = {};
  for (const type of schema.types) {
    if (!readable(type.id) || Object.hasOwn(out, type.id)) continue;
    const typePlans = plans.types.get(type.id);
    if (typePlans === undefined) continue;
    const seen = (fieldId: string, plan: Plan) =>
      !hidden(type.id, fieldId) && seesAll(plan, type.id);
    const entry: TypePlansOut = { computed: {}, defaults: {}, showWhen: {}, rules: [] };
    let any = false;
    for (const [fieldId, c] of typePlans.computed) {
      if (!seen(fieldId, c.plan)) continue;
      entry.computed[fieldId] = { plan: c.plan, mode: c.mode };
      any = true;
    }
    for (const [fieldId, plan] of typePlans.defaults) {
      if (!seen(fieldId, plan)) continue;
      entry.defaults[fieldId] = plan;
      any = true;
    }
    for (const [fieldId, plan] of typePlans.showWhen) {
      if (!seen(fieldId, plan)) continue;
      entry.showWhen[fieldId] = plan;
      any = true;
    }
    const messages = new Map((type.rules ?? []).map((r) => [r.id, r.message]));
    for (const rule of typePlans.rules) {
      const message = messages.get(rule.id);
      if (message === undefined) continue;
      const item: TypePlansOut['rules'][number] = {
        id: rule.id,
        plan: seesAll(rule.plan, type.id) ? rule.plan : null,
        message: { ...message },
      };
      if (rule.fieldId !== undefined && !hidden(type.id, rule.fieldId)) item.fieldId = rule.fieldId;
      entry.rules.push(item);
      any = true;
    }
    if (any) out[type.id] = entry;
  }
  return out;
}

interface StateRow {
  field_id: string;
  type_id: string;
  state: 'filling' | 'ready' | 'failed';
  done: string;
  total: string | null;
  error: string | null;
}

export const formulas = {
  // Reads the draft through the caller's tenant handle and the published stack of the same
  // tenant; nothing of another tenant is read, whatever ids the input carries.
  check: impl.formulas.check.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const found = await draftWithLayers(t.db);
      if (!found) throw (errors as unknown as Raise).NOT_FOUND?.();
      const draft: ConfigStack = { layers: found.layers, doc: found.draft.doc };
      const schema = draftSchemaFor(effectiveConfig(draft), await callerHolder(t));
      return formulaCheck(schema, input);
    }),
  ),

  functions: impl.formulas.functions.handler(() => ({
    functions: functionList().map(({ name, params, returns, volatile }) => ({
      name,
      params,
      returns,
      volatile,
    })),
  })),

  plans: impl.formulas.plans.handler(({ context }) => {
    const t = tenantContext(context);
    return { types: visiblePlans(t.schema, t.policy) };
  }),

  status: impl.formulas.status.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db } = tenantContext(context);
      const typeId = input.typeId ?? null;
      const rows = await db.read((tx) =>
        tx.query<StateRow & Record<string, unknown>>(
          `select field_id::text as field_id, type_id::text as type_id, state,
                  done::text as done, total::text as total, error
             from tenant.computed_fields
            where tenant_id = $1::uuid and ($2::uuid is null or type_id = $2::uuid)
            order by type_id, field_id`,
          [tx.tenantId, typeId],
        ),
      );
      return {
        fields: rows.map((r) => ({
          fieldId: r.field_id,
          typeId: r.type_id,
          state: r.state,
          done: Number(r.done),
          total: r.total === null ? null : Number(r.total),
          error: r.error,
        })),
      };
    }),
  ),

  // The row is locked and changed, and the job queued, in one `commitChange`: audit
  // `formula.retry` with `{ fieldId }`, event `formula.retry`, job `formula.recalc { typeId }`.
  retry: impl.formulas.retry.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, actor } = tenantContext(context);
      const { fieldId } = input;
      const change: Change<{ typeId: string }> = {
        actor,
        action: 'formula.retry',
        object: { kind: 'field', id: fieldId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const [row] = await tx.query<{ type_id: string; state: string }>(
            `select type_id::text as type_id, state from tenant.computed_fields
              where tenant_id = $1::uuid and field_id = $2::uuid
              for update`,
            [tx.tenantId, fieldId],
          );
          if (!row) throw new NotFoundError('no computed field state');
          if (row.state !== 'failed') {
            throw new ValidationError([{ path: 'fieldId', code: 'not_failed' }]);
          }
          await tx.query(
            `update tenant.computed_fields
                set state = 'filling', cursor = null, done = 0, total = null, error = null,
                    started_at = now(), finished_at = null
              where tenant_id = $1::uuid and field_id = $2::uuid`,
            [tx.tenantId, fieldId],
          );
          return { typeId: row.type_id };
        },
        audit: () => ({ fieldId }),
        events: ({ typeId }) => [
          { topic: 'formula.retry', payload: { fieldId, typeId } },
          jobEvent(FORMULA_RECALC_JOB, { typeId }),
        ],
      };
      await commitChange(db, change);
      return { ok: true as const };
    }),
  ),
};
