// `formulas` (docs/design/part-07.md 2.13, 2.28, 4.7 "Procedures", 4.8; step T07DS12). The request
// path has checked each procedure's feature (`records.formulas`, else NOT_FOUND; `core` for
// `plans`) and, for `check`, `status` and `retry`, the grant `config.edit.data` (else FORBIDDEN;
// `customize` implies it) before a handler runs.
//
// - `check` plans a formula against the caller's draft. The caller's rights are their own in the
//   published configuration (as `workflows.check` reads them, never `ctx.policy`, which a preview
//   header replaces): a record type the caller cannot read and a field hidden from them (a computed
//   field over a hidden input included, `effectivePolicy`) are taken out of the draft schema
//   first, so each is answered exactly like one that does not exist, also where the draft moved
//   such a field to a type they read (`draftPolicy`). A record type that stands only
//   in the draft has no published rights: it is shown to a holder of `config.edit.data` where the
//   feature `builder` is on, as `builder.draftGet` shows it (`draftPolicy`; step TUI05S11b).
//   Staff's work is checked against the whole draft. It writes nothing.
// - `functions` is the function list of the language.
// - `plans` sends plans to the browser: per record type the caller may read, only the plans whose
//   every input (own fields, `via` hops and targets, rollup sources, measures and conditions) the
//   caller's effective policy shows, and rule messages only of readable types. Never the text.
// - `status` reads `tenant.computed_fields`; `retry` restarts a `failed` field in one
//   `commitChange` that also queues `formula.recalc` for its type.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  toSchemaView,
} from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { type Change, commitChange, ValidationError } from '@erp/db';
import type { FormulaIssue, FType, Node, Plan } from '@erp/formula';
import { toExpr } from '@erp/formula/expr';
import { functionList } from '@erp/formula/functions';
import { jobEvent } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import {
  COMPUTED_FIELD_TYPES,
  type FormulaMode,
  formulaMode,
  planFormula,
  plansOf,
} from '@erp/records/formula/server';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type SchemaView,
  SYSTEM_FIELDS,
} from '@erp/records/model';
import { FORMULA_RECALC_JOB } from '../jobs/formula-recalc.ts';
import { tenantContext } from '../middleware/context.ts';
import { callerHolder } from '../workflows/caller-holder.ts';
import { entryIds, hiddenFor, type PublishHolder } from '../workflows/publish-check.ts';
import { impl } from './base.ts';
import { draftWithLayers } from './builder.ts';
import { mapped } from './records.ts';
import { visibleSchema } from './workflows.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Hidden = (typeId: string, fieldId: string) => boolean;

/** Not a field id: `hidden(typeId, NO_FIELD)` is true exactly when the type cannot be read. */
const NO_FIELD = '';
/** The feature that shows a member the draft (`builder.draftGet`). */
const BUILDER_FEATURE = 'builder';
const DENY: AccessRule = { allow: false };
const NO_OBJECTS = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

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
  if (!schema.types.some((t) => t.id === typeId)) throw new NotFoundError('unknown record type');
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
    const readsReadField = [...fieldsRead(plan)].some((id) => modes.get(id) === 'read');
    const mode = formulaMode(plan, {
      ...(input.stored === undefined ? {} : { stored: input.stored }),
      readsReadField,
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

/**
 * Whether the published configuration keeps a field of the draft schema from a holder of `policy`,
 * on whatever record type the draft has it (`typeId`): a published field by the holder's effective
 * rights on the type it is published on; one whose id stands in the published stack without being
 * a live field (removed, or an object of another kind) unless the template layers have it on this
 * very type: the draft then only took back what the workspace had removed. When `published` may
 * not be the version the draft was read on (`settled` false), also every field it does not hold.
 */
function keptBack(
  published: ConfigStack,
  known: ReadonlySet<string>,
  policy: AccessPolicy,
  settled: boolean,
): Hidden {
  /** The type each live field names, also one whose type is not live. */
  const homes = (effective: EffectiveConfig): Map<string, string> =>
    new Map(effective.objects.flatMap((o) => (o.kind === 'field' ? [[o.id, o.body.typeId]] : [])));
  const live = effectiveConfig(published);
  const hidden = hiddenFor({ policy: effectivePolicy(policy, toSchemaView(live)) });
  const home = homes(live);
  /** The same in the template layers alone; read only for a field that is not live. */
  let below: Map<string, string> | undefined;
  const belowOf = (fieldId: string) => {
    below ??= homes(effectiveConfig({ layers: published.layers, doc: NO_OBJECTS }));
    return below.get(fieldId);
  };
  return (typeId, fieldId) => {
    const at = home.get(fieldId);
    if (at !== undefined) return hidden(at, fieldId);
    if (!settled) return true;
    return known.has(fieldId) && belowOf(fieldId) !== typeId;
  };
}

/**
 * The holder's policy for a check against the draft schema `all`. Two things differ from the one
 * of the published configuration:
 *
 * - With `builder` (the holder reads the same draft in the builder), a holder of
 *   `config.edit.data` reads each record type that is only in the draft: its id is that of no entry
 *   of the published stack, in the tenant's document (whole bodies, patches and tombstones alike)
 *   or in a template layer, and the holder's published roles have no rule for it. Such an entry
 *   allows reading and nothing else. Not when `settled` is false: `published` may then not be the
 *   version the draft was read on.
 * - A field the published configuration hides from the holder stays hidden on every type, wherever
 *   the draft moved it and whatever formula the draft gave it (`keptBack`).
 *
 * Every other type keeps its published entry, or none. Give the result to `effectivePolicy`, which
 * then also hides what is computed from a hidden field. Pure: no I/O.
 */
export function draftPolicy(
  published: ConfigStack,
  all: SchemaView,
  holder: PublishHolder,
  { builder = true, settled = true }: { builder?: boolean; settled?: boolean } = {},
): AccessPolicy {
  const { policy, grants } = holder;
  const known = entryIds(published.doc);
  for (const layer of published.layers) for (const id of entryIds(layer.doc)) known.add(id);
  const types = { ...policy.types };
  let changed = false;
  if (builder && settled && grants['config.edit.data'] === true) {
    for (const { id } of all.types) {
      if (known.has(id) || Object.hasOwn(policy.types, id)) continue;
      types[id] = {
        read: { allow: true },
        create: DENY,
        update: DENY,
        delete: DENY,
        hidden: [],
        readonly: [],
      };
      changed = true;
    }
  }
  let hidden: Hidden | undefined;
  const kept: Hidden = (typeId, fieldId) => {
    hidden ??= keptBack(published, known, policy, settled);
    return hidden(typeId, fieldId);
  };
  for (const type of all.types) {
    const entry = Object.hasOwn(types, type.id) ? types[type.id] : policy.all;
    if (entry?.read?.allow !== true) continue;
    const more = type.fields
      .map((f) => f.id)
      .filter((id) => !entry.hidden.includes(id) && kept(type.id, id));
    if (more.length === 0) continue;
    types[type.id] = { ...entry, hidden: [...entry.hidden, ...more] };
    changed = true;
  }
  return changed ? { ...policy, types } : policy;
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
      const holder = await callerHolder(t);
      const all = toSchemaView(effectiveConfig(draft));
      // Staff's work is checked against the whole draft.
      if (holder === null) return formulaCheck(all, input);
      // Kept per version by the loader, so this and the read of `callerHolder` give one object.
      const published = await loadConfigInput(t.db.tenantId);
      const policy = draftPolicy(published, all, holder, {
        builder: t.features.includes(BUILDER_FEATURE),
        // A version published since the request began could make what the draft had taken from the
        // published configuration look like something that was never in it.
        settled: published.version === t.configVersion,
      });
      const schema = visibleSchema(all, hiddenFor({ policy: effectivePolicy(policy, all) }));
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
