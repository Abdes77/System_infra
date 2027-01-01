// The formulas of a running step (docs/design/part-08.md 2.21, 2.26, 2.32, 4.5). A formula is
// planned against the **current** published schema at the step's place (`workflowEnv` with the
// scope `scopeAt` gives), with the fields hidden from the run's principal removed, under the
// rules `planFormula` of `@erp/records` applies to its purpose (`PURPOSE_RULES`). Plans are kept
// per tenant, configuration version, hidden fields, body, place, purpose, expected type and text,
// at most 1,000 (the least recently used goes first). A formula that planned when the run's body
// was published and no longer plans has lost a field or a type since: `definition_stale`.
// Evaluation reads as the principal: the trigger record through its store (hidden fields are not
// there), `old` from the record's history entry of the trigger's version, a created record by its
// saved id, `trigger_user`, `input` and a connector call's saved outputs from the run.
import type { EffectiveConfig } from '@erp/config';
import { toSchemaView } from '@erp/config';
import type { TenantDb } from '@erp/db';
import type { CheckOptions, EvalContext, FType, FValue, Node, Plan } from '@erp/formula';
import { checkFormula } from '@erp/formula/check';
import { evaluatePlan, fromJsNumber } from '@erp/formula/eval';
import { parseFormula } from '@erp/formula/parse';
import {
  ForbiddenError,
  GET_MANY_IDS_MAX,
  NotFoundError,
  type RecordRow,
  type RecordStore,
} from '@erp/records';
import {
  currencyDigits,
  evalOnRecords,
  FORMULA_SYSTEM_NAMES,
  type FormulaBase,
  formulaEnv,
  PURPOSE_RULES,
  rowContext,
} from '@erp/records/formula/server';
import type { RecordTypeDef, SchemaView } from '@erp/records/model';
import { type ExpectType, type ScopeEntry, scopeAt, type WorkflowBody } from '@erp/workflow';
import { workflowEnv } from './env.ts';
import { RunFailure } from './errors.ts';
import { publishedConfig, type RunPrincipal } from './principal.ts';
import { hiddenFor } from './publish-check.ts';
import type { RunRow } from './runs.ts';
import type { StepContext, StepFormulaPurpose } from './steps/index.ts';

/** The most plans kept in this process, over every tenant. */
export const PLAN_CACHE_MAX = 1000;

type Planned = { ok: true; plan: Plan } | { ok: false };

/** Key -> plan; a `Map` keeps insertion order, so the first key is the least recently used. */
const plans = new Map<string, Planned>();

function recall(key: string): Planned | undefined {
  const found = plans.get(key);
  if (found !== undefined) {
    plans.delete(key);
    plans.set(key, found);
  }
  return found;
}

function remember(key: string, planned: Planned): void {
  plans.delete(key);
  plans.set(key, planned);
  while (plans.size > PLAN_CACHE_MAX) {
    const oldest = plans.keys().next().value as string;
    plans.delete(oldest);
  }
}

/** How many plans are kept now (for tests). */
export function planCacheSize(): number {
  return plans.size;
}

/** Where a formula of a step is planned. */
export interface PlanPlace {
  tenantId: string;
  /** The published configuration version the schema is of. */
  configVersion: number;
  schema: SchemaView;
  body: WorkflowBody;
  /** The hash of `body` (its definition row). */
  defHash: string;
  stepId: string;
  hidden: (typeId: string, fieldId: string) => boolean;
  /** The fields `hidden` hides, as text: part of the key. */
  hiddenKey: string;
}

/** The fields `hidden` hides in `schema`, as sorted `<type id>/<field id>` (system fields too). */
export function hiddenKeyOf(
  schema: SchemaView,
  hidden: (typeId: string, fieldId: string) => boolean,
): string {
  const system = [...new Set(FORMULA_SYSTEM_NAMES.values())];
  const ids: string[] = [];
  for (const type of schema.types) {
    for (const fieldId of [...type.fields.map((f) => f.id), ...system]) {
      if (hidden(type.id, fieldId)) ids.push(`${type.id}/${fieldId}`);
    }
  }
  return ids.sort().join(',');
}

/** The formula type of a field of the schema, or undefined. */
function fieldType(schema: SchemaView, typeId: string, fieldId: string): FType | undefined {
  const type = schema.types.find((t) => t.id === typeId);
  const def = type?.fields.find((f) => f.id === fieldId);
  if (type === undefined || def === undefined) return undefined;
  const info = formulaEnv(schema, typeId).field(def.key);
  return info === undefined || info.id !== fieldId || info.unusable === true
    ? undefined
    : info.type;
}

/**
 * Plans `formula` of the step at `place` for `purpose`, or `{ ok: false }` when it no longer
 * plans (an unknown name, a field of another type now, an expected field that is gone).
 */
export function planStepFormula(
  place: PlanPlace,
  formula: string,
  purpose: StepFormulaPurpose,
  expect?: ExpectType,
): Planned {
  const key = [
    place.tenantId,
    place.configVersion,
    place.hiddenKey,
    place.defHash,
    place.stepId,
    purpose,
    JSON.stringify(expect ?? null),
    formula,
  ].join('\u0000');
  const known = recall(key);
  if (known !== undefined) return known;
  const planned = planNow(place, formula, purpose, expect);
  remember(key, planned);
  return planned;
}

function planNow(
  place: PlanPlace,
  formula: string,
  purpose: StepFormulaPurpose,
  expect: ExpectType | undefined,
): Planned {
  const rule = PURPOSE_RULES.get(purpose);
  if (rule === undefined) return { ok: false };
  const parsed = parseFormula(formula);
  if (!parsed.ok) return { ok: false };
  let env: ReturnType<typeof workflowEnv>;
  try {
    env = workflowEnv(place.schema, place.body, place.stepId, { hidden: place.hidden });
  } catch {
    // A record variable of a type that is gone.
    return { ok: false };
  }
  const check: CheckOptions = {
    allow: { ...rule.allow },
    moneyRound: rule.moneyRound,
    textLength: formula.length,
  };
  let want: FType | 'date_or_datetime' | undefined = rule.expect;
  if (want === undefined && expect !== undefined) {
    if (typeof expect === 'string') want = expect;
    else if ('record' in expect) want = { record: expect.record };
    else {
      want = fieldType(place.schema, expect.typeId, expect.field);
      if (want === undefined) return { ok: false };
    }
  }
  if (want === 'date_or_datetime') {
    for (const type of ['date', 'dateTime'] as const) {
      const result = checkFormula(parsed.ast, env, { ...check, expect: type });
      if (result.ok) return { ok: true, plan: result.plan };
    }
    return { ok: false };
  }
  if (want !== undefined) check.expect = want;
  const result = checkFormula(parsed.ast, env, check);
  return result.ok ? { ok: true, plan: result.plan } : { ok: false };
}

// ---------- evaluation ----------

/** A value with the type its plan gives it. */
export interface TypedValue {
  value: FValue | null;
  type: FType;
}

/** The formulas of one step run, as its principal reads. */
export interface StepEvaluator {
  evaluate(
    formula: string,
    purpose: StepFormulaPurpose,
    expect?: ExpectType,
  ): Promise<FValue | null>;
  /** The value and its plan's type (templates draw a value by its type). */
  evaluateTyped(
    formula: string,
    purpose: StepFormulaPurpose,
    expect?: ExpectType,
  ): Promise<TypedValue>;
  /**
   * What the formula holds itself: the texts written in it, and whether it is `constant`, the same
   * value whatever the run is about.
   */
  heldBy(formula: string): Promise<{ constant: boolean; texts: string[] }>;
  /**
   * The records of the types `typeIds` that the step's formulas can come to: the trigger record, the
   * records the run's steps made, and what these refer to, through at most `REACH_DEPTH` references.
   * `storeOf` names the store a type is read with, else it is the principal's; for a caller that
   * judges a value and hands none of what it reads to the run. `met` are the ids of all it came to,
   * also of a record that is deleted since.
   */
  recordsWithin(
    typeIds: readonly string[],
    storeOf?: (typeId: string) => Pick<RecordStore, 'getMany'> | undefined,
  ): Promise<{ rows: RecordRow[]; met: string[] }>;
  /** The published configuration the formulas are planned against. */
  published(): Promise<{ version: number; effective: EffectiveConfig; schema: SchemaView }>;
}

export interface StepEvaluatorInput {
  db: TenantDb;
  run: RunRow;
  body: WorkflowBody;
  stepId: string;
  principal: RunPrincipal;
  /** The clock; default now. */
  now?: () => Date;
}

/** One schema view per loaded configuration. */
const schemas = new WeakMap<EffectiveConfig, SchemaView>();

/** The names of the variables a plan reads. */
function variablesOf(node: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const n of node) variablesOf(n, out);
  } else if (typeof node === 'object' && node !== null) {
    const n = node as Node & { k?: unknown; name?: unknown };
    if (n.k === 'var' && typeof n.name === 'string') out.add(n.name);
    for (const value of Object.values(node)) {
      if (typeof value === 'object' && value !== null) variablesOf(value, out);
    }
  }
  return out;
}

/** The texts written in a formula. */
function textsOf(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(textsOf);
  if (typeof node !== 'object' || node === null) return [];
  const n = node as { k?: unknown; v?: unknown };
  return n.k === 'text' && typeof n.v === 'string' ? [n.v] : Object.values(node).flatMap(textsOf);
}

/** A declared member value (`input`, a connector's output) as a formula value. */
function memberValue(type: string, value: unknown): FValue | null {
  switch (type) {
    case 'text':
    case 'date':
      return typeof value === 'string' ? value : null;
    case 'boolean':
      return typeof value === 'boolean' ? value : null;
    case 'number': {
      if (typeof value !== 'number') return null;
      const d = fromJsNumber(value);
      return typeof d === 'object' && d !== null && 'error' in d ? null : (d as FValue);
    }
    default:
      return null;
  }
}

/** A record of the members of `value` (an object of the run), read by member name. */
function membersOf(
  members: { name: string; type: string }[],
  value: unknown,
): (fieldId: string) => FValue | null {
  const obj = typeof value === 'object' && value !== null && !Array.isArray(value) ? value : {};
  const types = new Map(members.map((m) => [m.name, m.type]));
  return (fieldId) => {
    const type = types.get(fieldId);
    if (type === undefined || !Object.hasOwn(obj, fieldId)) return null;
    return memberValue(type, (obj as Record<string, unknown>)[fieldId]);
  };
}

const HISTORY_PAGES_MAX = 5;

/** Two references of a formula, over a computed field that itself reads through two. */
const REACH_DEPTH = 4;

/** The reference fields of each type that lead to one of `targets` in at most `depth` references. */
function pathsTo(schema: SchemaView, targets: readonly string[], depth: number) {
  const steps = new Map<string, number>(targets.map((id) => [id, 0]));
  for (let n = 1; n <= depth; n += 1) {
    for (const type of schema.types) {
      if (steps.has(type.id)) continue;
      const leads = type.fields.some(
        (f) => f.type === 'reference' && f.targetTypeId && steps.get(f.targetTypeId) === n - 1,
      );
      if (leads) steps.set(type.id, n);
    }
  }
  return (typeId: string, left: number): { id: string; targetTypeId: string }[] =>
    (schema.types.find((t) => t.id === typeId)?.fields ?? []).flatMap(
      ({ id, type, targetTypeId }) =>
        type === 'reference' && targetTypeId && (steps.get(targetTypeId) ?? depth) < left
          ? [{ id, targetTypeId }]
          : [],
    );
}

/**
 * The trigger record as it was before the change of the run's event: the record now with the
 * fields of the history entry of the trigger's version set back to their values before it.
 */
async function oldRow(principal: RunPrincipal, run: RunRow, row: RecordRow): Promise<RecordRow> {
  if (run.typeId === null || run.recordId === null || run.recordVersion === null) return row;
  const values = { ...row.values };
  let cursor: string | undefined;
  try {
    for (let page = 0; page < HISTORY_PAGES_MAX; page += 1) {
      const found = await principal.store.history(run.typeId, run.recordId, {
        limit: 50,
        ...(cursor === undefined ? {} : { cursor }),
      });
      const entry = found.entries.find((e) => e.version === run.recordVersion);
      if (entry) {
        for (const [fieldId, [before]] of Object.entries(entry.changes)) {
          if (before === null) delete values[fieldId];
          else values[fieldId] = before;
        }
        return { ...row, version: run.recordVersion - 1, values };
      }
      const oldest = found.entries.at(-1)?.version ?? 0;
      if (found.nextCursor === undefined || oldest < run.recordVersion) break;
      cursor = found.nextCursor;
    }
  } catch (error) {
    if (error instanceof NotFoundError) throw new RunFailure('not_found');
    throw error;
  }
  return { ...row, values };
}

/** Today in UTC, `YYYY-MM-DD`. */
const utcDay = (d: Date): string => d.toISOString().slice(0, 10);

/**
 * The evaluator of the formulas of step `stepId` of `run`, as `principal` reads. The published
 * configuration, the trigger record and the saved records are read once, when a formula first
 * needs them.
 */
export function stepEvaluator(input: StepEvaluatorInput): StepEvaluator {
  const { db, run, body, stepId, principal } = input;
  const clock = input.now ?? (() => new Date());
  let config: Promise<{ version: number; effective: EffectiveConfig; schema: SchemaView }> | null =
    null;
  let place: Promise<PlanPlace> | null = null;
  let trigger: Promise<{ type: RecordTypeDef; row: RecordRow } | null> | null = null;
  const records = new Map<string, Promise<RecordRow | null>>();
  const scope: ScopeEntry[] = scopeAt(body, stepId);

  const published = () => {
    config ??= publishedConfig(db.tenantId).then((p) => {
      if (!p) throw new RunFailure('definition_stale');
      let schema = schemas.get(p.effective);
      if (!schema) {
        schema = toSchemaView(p.effective);
        schemas.set(p.effective, schema);
      }
      return { version: p.version, effective: p.effective, schema };
    });
    return config;
  };
  const placeOf = () => {
    place ??= published().then(({ version, schema }) => {
      const hidden = hiddenFor(principal);
      return {
        tenantId: db.tenantId,
        configVersion: version,
        schema,
        body,
        defHash: run.defHash,
        stepId,
        hidden,
        hiddenKey: hiddenKeyOf(schema, hidden),
      };
    });
    return place;
  };
  const triggerRecord = (schema: SchemaView) => {
    trigger ??= (async () => {
      if (run.typeId === null || run.recordId === null || run.event === 'deleted') return null;
      const type = schema.types.find((t) => t.id === run.typeId);
      if (!type) throw new RunFailure('definition_stale');
      const row = await principal.store.get(run.typeId, run.recordId);
      if (!row) throw new RunFailure('not_found');
      return { type, row };
    })();
    return trigger;
  };
  const savedRecord = (typeId: string, id: string) => {
    const key = `${typeId}/${id}`;
    let found = records.get(key);
    if (!found) {
      found = principal.store.get(typeId, id);
      records.set(key, found);
    }
    return found;
  };

  /** The variables the plan reads, as `EvalContext.vars`. */
  const variables = async (
    plan: Plan,
    schema: SchemaView,
    base: FormulaBase,
  ): Promise<NonNullable<EvalContext['vars']>> => {
    const vars: NonNullable<EvalContext['vars']> = {};
    for (const name of variablesOf(plan.ast)) {
      const entry = scope.find((e) => e.name === name);
      if (!entry) continue;
      switch (entry.kind) {
        case 'user':
          vars[name] = run.startedBy;
          break;
        case 'inputs':
          vars[name] = membersOf(entry.inputs, run.input);
          break;
        case 'outputs':
          vars[name] = membersOf(entry.outputs, run.vars[name]);
          break;
        case 'record': {
          const type = schema.types.find((t) => t.id === entry.typeId);
          if (!type) throw new RunFailure('definition_stale');
          let row: RecordRow | null;
          if (name === 'old' && !('from' in entry)) {
            const now = await triggerRecord(schema);
            row = now ? await oldRow(principal, run, now.row) : null;
          } else {
            const saved = run.vars[name];
            const id =
              typeof saved === 'object' && saved !== null && !Array.isArray(saved)
                ? (saved as Record<string, unknown>).id
                : undefined;
            row = typeof id === 'string' ? await savedRecord(entry.typeId, id) : null;
          }
          if (!row) throw new RunFailure('not_found');
          vars[name] = rowContext(type, row, base).field;
          break;
        }
      }
    }
    return vars;
  };

  const evaluateTyped = async (
    formula: string,
    purpose: StepFormulaPurpose,
    expect?: ExpectType,
  ): Promise<TypedValue> => {
    const at = await placeOf();
    const planned = planStepFormula(at, formula, purpose, expect);
    if (!planned.ok) throw new RunFailure('definition_stale');
    const { plan } = planned;
    const now = clock();
    const base: FormulaBase = {
      now,
      today: utcDay(now),
      timeZone: 'UTC',
      userId: principal.userId,
      currencyDigits,
    };
    base.vars = await variables(plan, at.schema, base);
    const readsRecord = plan.deps.length > 0 || plan.needs.length > 0;
    const found = readsRecord ? await triggerRecord(at.schema) : null;
    let value: FValue | null;
    if (found) {
      const [result] = await evalOnRecords(
        principal.store,
        found.type.id,
        [found.row],
        plan,
        base,
        {
          schema: at.schema,
          policy: principal.policy,
        },
      );
      if (!result || result.error !== undefined) throw new RunFailure('invalid_formula');
      value = result.value;
    } else {
      const result = evaluatePlan(plan, { ...base, field: () => null });
      if (result.error !== undefined) throw new RunFailure('invalid_formula');
      value = result.value;
    }
    return { value, type: plan.type };
  };

  const recordsWithin: StepEvaluator['recordsWithin'] = async (typeIds, storeOf) => {
    const { schema } = await published();
    const refs = pathsTo(schema, typeIds, REACH_DEPTH);
    const read = async (typeId: string, ids: string[]): Promise<RecordRow[]> => {
      try {
        return await (storeOf?.(typeId) ?? principal.store).getMany(typeId, ids);
      } catch (error) {
        // A type the store's reader may not read at all.
        if (error instanceof NotFoundError || error instanceof ForbiddenError) return [];
        throw error;
      }
    };
    const seen = new Set<string>();
    let next = new Map<string, string[]>();
    const meet = (typeId: string, id: unknown) => {
      if (typeof id !== 'string' || seen.has(`${typeId}/${id}`)) return;
      seen.add(`${typeId}/${id}`);
      next.set(typeId, [...(next.get(typeId) ?? []), id]);
    };
    if (run.typeId !== null) meet(run.typeId, run.recordId);
    for (const entry of scope) {
      if (entry.kind !== 'record' || !('from' in entry)) continue;
      meet(entry.typeId, (run.vars[entry.name] as { id?: unknown } | null | undefined)?.id);
    }
    const found: RecordRow[] = [];
    const met: string[] = [];
    for (let left = REACH_DEPTH; next.size > 0; left -= 1) {
      const rows: RecordRow[] = [];
      for (const [typeId, ids] of next) {
        if (typeIds.includes(typeId)) met.push(...ids);
        for (let at = 0; at < ids.length; at += GET_MANY_IDS_MAX) {
          rows.push(...(await read(typeId, ids.slice(at, at + GET_MANY_IDS_MAX))));
        }
      }
      found.push(...rows.filter((row) => typeIds.includes(row.typeId)));
      next = new Map();
      for (const row of rows) {
        for (const { id, targetTypeId } of refs(row.typeId, left)) {
          meet(targetTypeId, row.values[id]);
        }
      }
    }
    return { rows: found, met };
  };

  const heldBy: StepEvaluator['heldBy'] = async (formula) => {
    const planned = planStepFormula(await placeOf(), formula, 'value');
    if (!planned.ok) return { constant: false, texts: [] };
    const { deps, needs, ast } = planned.plan;
    const constant = deps.length === 0 && needs.length === 0 && variablesOf(ast).size === 0;
    return { constant, texts: textsOf(ast) };
  };

  return {
    evaluateTyped,
    recordsWithin,
    heldBy,
    async evaluate(formula, purpose, expect) {
      return (await evaluateTyped(formula, purpose, expect)).value;
    },
    published,
  };
}

/** The evaluator behind each step context the step job built (for `render.ts`). */
const evaluators = new WeakMap<StepContext, StepEvaluator>();

/** Remembers the evaluator `ctx.evaluate` uses. */
export function bindEvaluator(ctx: StepContext, evaluator: StepEvaluator): void {
  evaluators.set(ctx, evaluator);
}

/** The evaluator of a step context the step job built; throws for any other object. */
export function evaluatorOf(ctx: StepContext): StepEvaluator {
  const found = evaluators.get(ctx);
  if (!found) throw new Error('evaluatorOf: the context was not built by the step job');
  return found;
}
