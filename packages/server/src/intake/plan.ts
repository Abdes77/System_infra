// Checking an import plan (docs/design/part-40-core.md 5.2; docs/design/part-40.md 14.3;
// autobuild/SPEC.md Q40.107). Pure: shape and plan are judged by `@erp/intake`; this file adds what
// only the server knows. `intake.plan.save` asks it before it saves, `intake.plan.get` with the
// tables and rights of now, the load with the rights of then.
//
// A plan holds texts of the customer's file: names of tables and columns, and cells as the keys of
// the maps of choices. An issue holds none of them: its path is made of the members of the plan and
// of numbers. So neither a plan nor a text of it may go into a log line, an audit entry or an event.
import type { IntakePlanIssue } from '@erp/api-contract';
import {
  type IntakePlan,
  loadOrder,
  type PlanField,
  type PlanObject,
  planIssues,
  planSchema,
  type TargetType,
} from '@erp/intake';
import { labelKey } from '../intake-setup/index.ts';
import { cleanText } from './stage.ts';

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
