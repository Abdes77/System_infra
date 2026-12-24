// The formulas of a form, worked out in the browser as the record store works them out at the save
// (docs/design/part-07.md 4.7): defaults, `save` fields, show-when conditions and rules. Pure, no
// React and no parser: the plans come from `useFormulaPlans`. Only a form whose type has plans
// loads this file.
//
// What only the store can know (a number, the creator's unit, the record's id and times) is never
// guessed: a value over it is left out, and a rule that fails over it is `undecided`.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import { FORMULA_LIMITS, type FormulaErrorCode, type FValue, type Plan } from '@erp/formula';
import { evaluatePlan } from '@erp/formula/eval';
import { currencyDigits, fromFValue, rowContext } from '@erp/records/formula';
import {
  normalizeValue,
  type RecordRow,
  type FieldValue as StoredValue,
  SYSTEM_FIELDS,
  type Values,
  type ValuesPatch,
} from '@erp/records/model';
import type { TypePlans } from '../../hooks.ts';

export interface FormBase {
  now: Date;
  userId: string | null;
}

export interface LiveValue {
  value: StoredValue | null;
  error?: FormulaErrorCode;
}

/** A new record as the store will build it, as far as the browser can know it. */
export interface CreateRow {
  /** `sent` plus every default of the plans, shown or not, locked or not, evaluated on `sent`. */
  row: RecordRow;
  /**
   * Fields empty in `row` that the store may still fill, or that nobody can fill on this form;
   * also the names of the system fields only the store knows (`id`, `createdAt`, `updatedAt`).
   */
  open: ReadonlySet<string>;
}

/** The system fields of a new record that only the store knows. */
const STORE_ONLY = ['id', 'createdAt', 'updatedAt'] as const;

/** The version of a record made on this device whose create still waits to be sent. */
const UNSENT = 0;

// ---------- evaluation ----------

type Evaluated = { value: FValue | null; error?: FormulaErrorCode };

/** One plan on one row, with the clock and the user the store would take (always UTC). */
function evaluate(
  plan: Plan,
  type: ResolvedRecordType,
  row: RecordRow,
  { now, userId }: FormBase,
): Evaluated {
  try {
    return evaluatePlan(
      plan,
      rowContext(type, row, {
        now,
        today: now.toISOString().slice(0, 10),
        timeZone: 'UTC',
        userId,
        currencyDigits,
        deadlineMs: FORMULA_LIMITS.deadlineBrowserMs,
      }),
    );
  } catch {
    // A plan or a value the evaluation cannot read counts as an error result.
    return { value: null, error: 'bad_number' };
  }
}

/**
 * The values as the store keeps them; one it would refuse stays as it is, and so does the value of
 * a computed field, which the store keeps as the formula gave it.
 */
function normalized(type: ResolvedRecordType, values: Readonly<ValuesPatch>): Values {
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  const out: Values = {};
  for (const [id, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    const field = fields.get(id);
    const typed = field !== undefined && field.computed === undefined;
    const result = typed ? normalizeValue(field, value) : undefined;
    if (result?.ok !== true) out[id] = value;
    else if (result.value !== null) out[id] = result.value;
  }
  return out;
}

const isSave = (plans: TypePlans, id: string) => plans.computed[id]?.mode === 'save';

const isComputed = (plans: TypePlans, field: ResolvedField) =>
  field.computed !== undefined || plans.computed[field.id] !== undefined;

/** A computed field without a value at the save: its mode is `read` or `job`, or not known. */
const isLater = (plans: TypePlans, field: ResolvedField) =>
  isComputed(plans, field) && !isSave(plans, field.id);

/** The ids of the `save` fields of the type, each after every one it reads. */
function saveOrder(plans: TypePlans, type: ResolvedRecordType): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id) || !isSave(plans, id)) return;
    seen.add(id);
    for (const dep of plans.computed[id]?.plan.deps ?? []) visit(dep);
    out.push(id);
  };
  for (const field of type.fields) visit(field.id);
  return out;
}

/** Whether the store gives an empty field of a new record a value of its own, whatever was sent. */
const isFilledByStore = (plans: TypePlans, field: ResolvedField) =>
  isLater(plans, field) ||
  field.autoNumber !== undefined ||
  field.orgUnitDefault !== undefined ||
  // An empty required company becomes the default company of the tenant.
  (field.type === 'legalEntity' && field.required === true);

/**
 * What the store may still fill of a record whose create waits on this device: the save goes into
 * that create (docs/design/part-21.md 2.11), so it is no saved record yet. Which empty field the
 * person cleared cannot be told from the row, so every field with a default counts.
 */
function openOfUnsent(plans: TypePlans, type: ResolvedRecordType, values: Values): Set<string> {
  const open = new Set<string>(STORE_ONLY);
  for (const field of type.fields) {
    if (Object.hasOwn(values, field.id) || isSave(plans, field.id)) continue;
    const hasDefault = plans.defaults[field.id] !== undefined || field.defaultValue !== undefined;
    if (isFilledByStore(plans, field) || field.readonly || hasDefault) open.add(field.id);
  }
  return open;
}

interface Computed {
  /** The row the store checks the rules on: the values it keeps, with the `save` fields. */
  row: RecordRow;
  live: Record<string, LiveValue>;
  /** What the browser cannot know: `open`, and each `save` field that reads one of them. */
  unknown: ReadonlySet<string>;
}

function compute(
  plans: TypePlans,
  type: ResolvedRecordType,
  from: RecordRow,
  base: FormBase,
  given: ReadonlySet<string> | undefined,
): Computed {
  const row: RecordRow = { ...from, values: normalized(type, from.values) };
  const open =
    given ?? (from.version === UNSENT ? openOfUnsent(plans, type, row.values) : undefined);
  // Without `open` the row is a saved one with edits: the save writes who changed it, and when.
  if (open === undefined) row.updatedBy = base.userId;
  const unknown = new Set<string>(open ?? ['updatedAt']);
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  const live: Record<string, LiveValue> = {};
  for (const id of saveOrder(plans, type)) {
    const field = fields.get(id);
    const plan = plans.computed[id]?.plan;
    if (field === undefined || plan === undefined) {
      unknown.add(id);
      continue;
    }
    const result = evaluate(plan, type, row, base);
    const value = result.error === undefined ? fromFValue(field, result.value) : undefined;
    // A later field and the rules read the new value, never the stored one.
    if (value === undefined) Reflect.deleteProperty(row.values, id);
    else row.values[id] = value;
    // The store has more time than the browser: running out of it here says nothing.
    if (result.error === 'limit_time' || plan.deps.some((dep) => unknown.has(dep))) {
      unknown.add(id);
      continue;
    }
    live[id] = {
      value: value ?? null,
      ...(result.error === undefined ? {} : { error: result.error }),
    };
  }
  return { row, live, unknown };
}

/** Whether the row of the form holds everything the plan reads. */
function isDecidable(
  plans: TypePlans,
  type: ResolvedRecordType,
  plan: Plan,
  known: (id: string) => boolean = () => false,
): boolean {
  if (plan.needs.length > 0 || plan.cross) return false;
  return plan.deps.every((dep) => {
    if (Object.hasOwn(SYSTEM_FIELDS, dep)) return true;
    const field = type.fields.find((f) => f.id === dep);
    return field !== undefined && (!isLater(plans, field) || known(dep));
  });
}

// ---------- a new record ----------

/** What the store takes of the values sent: none for a locked, a numbered or a computed field. */
function accepted(plans: TypePlans, type: ResolvedRecordType, sent: ValuesPatch): ValuesPatch {
  const dropped = new Set(
    type.fields
      .filter((f) => f.readonly || f.autoNumber !== undefined || isComputed(plans, f))
      .map((f) => f.id),
  );
  return Object.fromEntries(Object.entries(sent).filter(([id]) => !dropped.has(id)));
}

/** The row a default is evaluated on: the sent values and nothing else. */
function newRow(type: ResolvedRecordType, sent: ValuesPatch, base: FormBase): RecordRow {
  const at = base.now.toISOString();
  const values: Values = {};
  for (const [id, value] of Object.entries(sent)) if (value !== null) values[id] = value;
  return {
    id: '',
    typeId: type.id,
    ownerId: base.userId,
    createdAt: at,
    createdBy: base.userId,
    updatedAt: at,
    updatedBy: base.userId,
    version: 1,
    values,
  };
}

/**
 * The default of each field of `fields` that `sent` does not name, evaluated on `sent`. `late`
 * collects the fields whose default the browser had no time for: the store may still fill them.
 */
function defaultsOn(
  plans: TypePlans,
  type: ResolvedRecordType,
  fields: readonly ResolvedField[],
  sent: ValuesPatch,
  base: FormBase,
  late?: Set<string>,
): Values {
  const row = newRow(type, sent, base);
  const out: Values = {};
  for (const field of fields) {
    const plan = plans.defaults[field.id];
    if (plan === undefined || Object.hasOwn(sent, field.id)) continue;
    // Only the store knows the id of the new record.
    if (plan.deps.includes('id')) continue;
    if (isComputed(plans, field) || field.autoNumber !== undefined) continue;
    const result = evaluate(plan, type, row, base);
    if (result.error === 'limit_time') late?.add(field.id);
    const value = result.error === undefined ? fromFValue(field, result.value) : undefined;
    if (value !== undefined) out[field.id] = value;
  }
  return out;
}

/**
 * The new record as the store will build it. `sent`: what the person typed and the page gave, a
 * `null` for a cleared field, which then gets no default. `drawn`: the fields the form shows; their
 * defaults are sent with the save (`defaultsFor`), so the store evaluates the defaults of the other
 * fields on them too. It makes no difference whether `sent` holds them already.
 */
export function createRow(
  plans: TypePlans,
  type: ResolvedRecordType,
  sent: ValuesPatch,
  drawn: ReadonlySet<string>,
  base: FormBase,
): CreateRow {
  const given = accepted(plans, type, sent);
  const shown = type.fields.filter((f) => drawn.has(f.id) && !f.readonly);
  const asSent: ValuesPatch = { ...given, ...defaultsOn(plans, type, shown, given, base) };
  const late = new Set<string>();
  const filled = { ...asSent, ...defaultsOn(plans, type, type.fields, asSent, base, late) };
  const row = newRow(type, {}, base);
  row.values = normalized(type, filled);

  const open = new Set<string>(STORE_ONLY);
  for (const field of type.fields) {
    if (Object.hasOwn(row.values, field.id) || isSave(plans, field.id)) continue;
    const plan = plans.defaults[field.id];
    // A default the browser cannot evaluate: without a plan, over the record's id, or too slow.
    const storeDefault =
      !Object.hasOwn(asSent, field.id) &&
      (plan === undefined
        ? field.defaultValue !== undefined
        : plan.deps.includes('id') || late.has(field.id));
    if (isFilledByStore(plans, field) || field.readonly || !drawn.has(field.id) || storeDefault) {
      open.add(field.id);
    }
  }
  return { row, open };
}

/**
 * What the form shows and sends: defaults on `sent` (values without null), for writable fields
 * that are not computed or numbered.
 */
export function defaultsFor(
  plans: TypePlans,
  type: ResolvedRecordType,
  sent: Values,
  base: FormBase,
): Values {
  const writable = type.fields.filter((f) => !f.readonly);
  return defaultsOn(plans, type, writable, accepted(plans, type, sent), base);
}

// ---------- what the form shows and checks ----------

/**
 * The `save` fields in dependency order (from `plan.deps`), each on `row` with those before it.
 * `open` is that of `createRow` for a new record, and not given for one with edits, saved or still
 * waiting on this device (version 0). A field the browser cannot know is left out: one that
 * depends on a field in `open` or on the time of the save, directly or through others.
 */
export function liveValues(
  plans: TypePlans,
  type: ResolvedRecordType,
  row: RecordRow,
  base: FormBase,
  open?: ReadonlySet<string>,
): Record<string, LiveValue> {
  return compute(plans, type, row, base, open).live;
}

/**
 * Ids of the fields whose condition is not true; a plan error hides nothing. Nor does a condition
 * over a `save` field the browser had no time for, or over a `read` or `job` field, unless
 * `row.values` holds a value for it (in edit mode the caller puts the entry of `useComputed`
 * there).
 */
export function hiddenFields(
  plans: TypePlans,
  type: ResolvedRecordType,
  row: RecordRow,
  base: FormBase,
): ReadonlySet<string> {
  // The row as it stands, not as a save would leave it: nothing is open and nobody changed it yet.
  const { row: whole, unknown } = compute(plans, type, row, base, new Set());
  const hidden = new Set<string>();
  for (const [id, plan] of Object.entries(plans.showWhen)) {
    if (!isDecidable(plans, type, plan, (dep) => Object.hasOwn(row.values, dep))) continue;
    if (plan.deps.some((dep) => unknown.has(dep))) continue;
    const result = evaluate(plan, type, whole, base);
    if (result.error === undefined && result.value !== true) hidden.add(id);
  }
  return hidden;
}

/** Rules the browser can decide; `undecided` ids are left to the server. */
export function ruleIssues(
  plans: TypePlans,
  type: ResolvedRecordType,
  row: RecordRow,
  base: FormBase,
  open?: ReadonlySet<string>,
): { failed: { id: string; code: 'rule_failed' | 'rule_error' }[]; undecided: string[] } {
  const { row: whole, unknown } = compute(plans, type, row, base, open);
  const failed: { id: string; code: 'rule_failed' | 'rule_error' }[] = [];
  const undecided: string[] = [];
  for (const { id, plan } of plans.rules) {
    if (plan === null || !isDecidable(plans, type, plan)) {
      undecided.push(id);
      continue;
    }
    const { value, error } = evaluate(plan, type, whole, base);
    if (error === undefined && value === true) continue;
    if (error === 'limit_time' || plan.deps.some((dep) => unknown.has(dep))) undecided.push(id);
    else failed.push({ id, code: error === undefined ? 'rule_failed' : 'rule_error' });
  }
  return { failed, undecided };
}
