// Checking an import plan (docs/design/part-40-core.md 5.2; docs/design/part-40.md 14.3;
// autobuild/SPEC.md Q40.107). Pure: shape and plan are judged by `@erp/intake`; this file adds what
// only the server knows. `intake.plan.save` asks it before it saves, `intake.plan.get` with the
// tables and rights of now, the load with the rights of then.
//
// A plan holds texts of the customer's file: names of tables and columns, and cells as the keys of
// the maps of choices. An issue holds none of them: its path is made of the members of the plan and
// of numbers. So neither a plan nor a text of it may go into a log line, an audit entry or an event.
//
// It also holds what `intake.plan.propose` decides around the model's side (`ai-map.ts`; SPEC Q40.108 and
// Q40.109): what may leave, what is handed over, and what its answer means for the project.
import type { IntakePlanIssue } from '@erp/api-contract';
import type { ResolvedConfig } from '@erp/config';
import {
  type IntakePlan,
  loadDictionary,
  loadOrder,
  type OpenItem,
  type PlanField,
  type PlanObject,
  planIssues,
  planSchema,
  type TargetType,
} from '@erp/intake';
import { labelKey } from '../intake-setup/index.ts';
import type { ProposeInput, ProposeResult } from './ai-map.ts';
import type { MapSamples } from './ai-map-request.ts';
import { hintsOf, languagesOf, rowsToRead } from './propose.ts';
import { type AiSends, mayLeave } from './settings.ts';
import { cleanText } from './stage.ts';
import type { PlanCheck, PlanState } from './store.ts';

/** A table as a plan names it: by its key in the project. */
export interface PlanTable {
  key: string;
  columns: string[];
}

const error = (path: string, code: IntakePlanIssue['code']): IntakePlanIssue => ({
  path,
  code,
  level: 'error',
});

// ---------- the shape ----------

/** The most bytes of a plan as JSON (part design 14.3). */
const PLAN_MAX_BYTES = 524_288;

/**
 * `planSchema` on anything. A plan over the limit is not looked into: with some 100,000 faults the
 * schema itself throws. What it cannot read to the end, or what is no JSON, is no plan.
 */
function parsed(plan: unknown): { plan: IntakePlan } | { issues: IntakePlanIssue[] } {
  try {
    if (Buffer.byteLength(JSON.stringify(plan) ?? '') > PLAN_MAX_BYTES) {
      return { issues: [error('', 'too_large')] };
    }
    const shaped = planSchema.safeParse(plan);
    if (shaped.success) return { plan: shaped.data };
    const pathOf = pathsIn(plan);
    return { issues: shaped.error.issues.flatMap((issue) => shapeIssues(pathOf, issue)) };
  } catch {
    return { issues: [error('', 'invalid_shape')] };
  }
}

/** An issue of zod, as far as it is read here. */
interface ShapeIssue {
  code?: string | undefined;
  path: PropertyKey[];
  /** Of a union: what is wrong by each of its forms. */
  errors?: ShapeIssue[][] | undefined;
}

/**
 * Writes paths in `plan`; an entry of a map of choices by its number, since its key is a cell. The
 * numbers of a map are kept: a hostile plan may have a fault in each of its 100,000 entries.
 */
function pathsIn(plan: unknown): (steps: readonly PropertyKey[]) => string {
  const numbered = new Map<object, Map<PropertyKey, number>>();
  const numbersOf = (map: object): Map<PropertyKey, number> => {
    const known = numbered.get(map);
    if (known) return known;
    const numbers = new Map<PropertyKey, number>(Object.keys(map).map((key, n) => [key, n]));
    numbered.set(map, numbers);
    return numbers;
  };
  return (steps) => {
    let at = plan;
    const names = steps.map((step, i) => {
      const holder = Object(at) as Record<PropertyKey, unknown>;
      at = holder[step];
      return steps[i - 1] === 'map' ? numbersOf(holder).get(step) : String(step);
    });
    return names.join('.');
  };
}

function shapeIssues(
  pathOf: ReturnType<typeof pathsIn>,
  { code, path, errors = [] }: ShapeIssue,
): IntakePlanIssue[] {
  // Of a form that is only too large the union says nothing but that no form fits.
  const large = errors.find((form) => form.length > 0 && form.every((i) => i.code === 'too_big'));
  if (large) {
    return large.flatMap((i) => shapeIssues(pathOf, { ...i, path: [...path, ...i.path] }));
  }
  // Its own checks (`custom`) are the number of entries of a map and the bytes of the plan.
  const isLarge = code === 'too_big' || code === 'custom';
  return [error(pathOf(path), isLarge ? 'too_large' : 'invalid_shape')];
}

/** The texts the database does not take: with the character NUL or a half of a surrogate pair. */
function textIssues(plan: IntakePlan): IntakePlanIssue[] {
  const issues: IntakePlanIssue[] = [];
  const pathOf = pathsIn(plan);
  const walk = (value: unknown, steps: PropertyKey[]): void => {
    if (typeof value === 'string') {
      if (cleanText(value) !== value) issues.push(error(pathOf(steps), 'invalid_shape'));
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    for (const [name, member] of Object.entries(value)) {
      walk(name, [...steps, name]);
      walk(member, [...steps, name]);
    }
  };
  walk(plan, []);
  return issues;
}

// ---------- what only the server knows ----------

const eachField = (
  plan: IntakePlan,
  see: (field: PlanField, path: string, object: PlanObject) => void,
): void => {
  for (const [o, object] of plan.objects.entries()) {
    for (const [f, field] of object.fields.entries())
      see(field, `objects.${o}.fields.${f}`, object);
  }
};

/** The references that point to a table no earlier level of `loadOrder` holds. */
function cycleIssues(plan: IntakePlan): IntakePlanIssue[] {
  const levels = new Map(
    loadOrder(plan).levels.flatMap((sources, level) => sources.map((source) => [source, level])),
  );
  const issues: IntakePlanIssue[] = [];
  eachField(plan, ({ transform }, path, { source }) => {
    if (transform.kind !== 'reference' || transform.object === source) return;
    const to = levels.get(transform.object);
    if (to !== undefined && to >= (levels.get(source) ?? 0)) {
      issues.push(error(`${path}.transform.object`, 'reference_cycle'));
    }
  });
  return issues;
}

/**
 * Everything that is wrong with `plan`, held against the tables that are `ready` and the types of the
 * person (`targetsFor`). With an issue of level `error` it is neither saved nor loaded. `plan` is
 * null when it has not the shape of one: then nothing else could be judged. Never throws.
 */
export function checkPlan(input: {
  plan: unknown;
  objects: readonly PlanTable[];
  targets: readonly TargetType[];
}): { plan: IntakePlan | null; issues: IntakePlanIssue[] } {
  const shape = parsed(input.plan);
  if ('issues' in shape) return { plan: null, issues: shape.issues };
  const { plan } = shape;
  const badTexts = textIssues(plan);
  if (badTexts.length > 0) return { plan: null, issues: badTexts };

  const sources = new Set(plan.objects.map(({ source }) => source));
  /** The references to a table that is in the plan. */
  const found = new Set<string>();
  eachField(plan, ({ transform }, path) => {
    if (transform.kind === 'reference' && sources.has(transform.object)) {
      found.add(`${path}.transform.object`);
    }
  });
  const issues = planIssues(plan, {
    tables: input.objects.map(({ key, columns }) => ({ name: key, columns })),
    targets: input.targets,
  }).map(
    // The package has one code for a table that is not there and for one of the wrong type.
    (issue): IntakePlanIssue =>
      issue.code === 'unknown_reference_object' && found.has(issue.path)
        ? { ...issue, code: 'reference_type_mismatch' }
        : issue,
  );
  if (!issues.some(({ code }) => code === 'reference_cycle')) issues.push(...cycleIssues(plan));
  // Until TIMPD finds a record by a field, a plan may only match by the link.
  plan.objects.forEach(({ match }, o) => {
    if (match.by === 'field')
      issues.push(error(`objects.${o}.match.by`, 'match_by_field_not_ready'));
  });
  return { plan, issues };
}

// ---------- what an answer says of a plan ----------

/** How many record types, fields and options the plan names that the workspace does not have yet. */
export interface PlanNeeds {
  types: number;
  fields: number;
  options: number;
}

/**
 * What `plan` needs, each thing counted once however many tables name it; an option by the text
 * two options of a field are compared by. Values that only the file knows (`other: 'new'`) are not
 * counted: the preview finds them.
 */
export function needsOf(plan: IntakePlan | null): PlanNeeds {
  const types = new Set<string>();
  const fields = new Set<string>();
  const options = new Set<string>();
  for (const { target, fields: planned } of plan?.objects ?? []) {
    const isNew = 'newType' in target;
    const typeKey = isNew ? target.newType.key : target.typeKey;
    if (isNew) types.add(typeKey);
    const id = (...names: string[]) => JSON.stringify([isNew, typeKey, ...names]);
    for (const { to, transform } of planned) {
      if ('system' in to) continue;
      const fieldKey = 'newField' in to ? to.newField.key : to.fieldKey;
      if ('newField' in to) fields.add(id(fieldKey));
      if (!('map' in transform)) continue;
      for (const option of Object.values(transform.map)) {
        if ('newOption' in option) options.add(id(fieldKey, labelKey(option.newOption)));
      }
    }
  }
  return { types: types.size, fields: fields.size, options: options.size };
}

/** What each table becomes by the plan, null where the plan does not say; in the order of `objects`. */
export function targetsOfTables(
  plan: IntakePlan | null,
  objects: readonly PlanTable[],
): { table: string; target: PlanObject['target'] | null }[] {
  const planned = new Map(plan?.objects.map(({ source, target }) => [source, target]));
  return objects.map(({ key }) => ({ table: key, target: planned.get(key) ?? null }));
}

// ---------- the turn of the model ----------

/**
 * What the model's side may send under the setting `ai.sends`; null: it is not called at all. The one
 * place that turns the setting into its `samples`.
 */
export function samplesOf(sends: AiSends): MapSamples | null {
  if (!mayLeave(sends, 'names')) return null;
  if (mayLeave(sends, 'rows')) return 'rows';
  return mayLeave(sends, 'examples') ? 'examples' : 'none';
}

/** The most rows of a table, and bytes of the cells of all tables, that are read for a turn. */
export const TURN_ROWS_MAX = 5_000;
export const TURN_BYTES_MAX = 8 * 1024 * 1024;

/**
 * How many rows of each table are read for a turn, the same at every level: the answer of the model is
 * held against them here. They stay on the server; what of them is sent `samples` alone decides.
 */
export const turnRowsOf = (sizes: Parameters<typeof rowsToRead>[0]): number[] =>
  rowsToRead(sizes, TURN_BYTES_MAX).map((rows) => Math.min(rows, TURN_ROWS_MAX));

/** The most a turn and the reading before it take: a hosted function ends after 30 s. */
export const TURN_MS = 20_000;

/**
 * What the model's side is given for one turn. Tables and profiles go as they are: what of them is
 * sent it decides by `samples` alone. The plan and the list are the project's, and nothing else is said
 * of the calls before.
 */
export const turnInput = (of: {
  tenantId: string;
  userId: string;
  state: Pick<PlanState, 'project' | 'toAsk'> & { plan: IntakePlan };
  tables: ProposeInput['tables'];
  targets: TargetType[];
  config: Pick<ResolvedConfig, 'recordTypes'>;
  samples: MapSamples;
  /** The milliseconds since the call began. */
  spentMs: number;
}): ProposeInput => ({
  tenantId: of.tenantId,
  userId: of.userId,
  tables: of.tables,
  targets: of.targets,
  hints: hintsOf(of.state.project.options),
  dictionary: loadDictionary(languagesOf(of.config)),
  samples: of.samples,
  timeLimitMs: TURN_MS - of.spentMs,
  goOn: { plan: of.state.plan, stillToAsk: of.state.toAsk },
});

/**
 * Whether nobody could be asked: no model, no credit, no key. The empty list then means that a caller
 * who repeats is to stop, not that all was asked. An answer that is only about things not asked looks
 * the same, but it was written, so it has output.
 */
export const wasNobodyAsked = ({ stillToAsk, taken, dropped, usage }: ProposeResult): boolean =>
  stillToAsk.length === 0 &&
  taken.length === 0 &&
  dropped.length > 0 &&
  dropped.every(({ column, code }) => column === null && code === 'not_asked') &&
  usage.output === 0;

/**
 * What is open after a turn. The model's side reads it off the plan, where a question that somebody
 * settled looks open again (a guessed order of day and month that was agreed to, a column left out on
 * purpose). So of a table or column that had no open question, only what this turn changed counts.
 */
export function openAfterTurn(
  before: readonly OpenItem[],
  { open, taken }: Pick<ProposeResult, 'open' | 'taken'>,
): OpenItem[] {
  const id = (table: string, column: string | null) => JSON.stringify([table, column]);
  const asked = new Set([
    ...before.map((item) => id(item.table, 'column' in item ? item.column : null)),
    ...taken.map(({ table, column }) => id(table, column)),
  ]);
  return open.filter(
    (item) =>
      asked.has(id(item.table, null)) ||
      ('column' in item && asked.has(id(item.table, item.column))),
  );
}

/** The columns of an answer that a person should look at. */
export const checksOf = (taken: ProposeResult['taken']): PlanCheck[] =>
  taken.flatMap(({ table, column, check }) =>
    check === undefined || column === null ? [] : [{ table, column, code: check }],
  );
