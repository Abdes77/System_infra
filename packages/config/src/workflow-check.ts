// The formula check of a workflow (docs/design/part-08.md 2.20, 2.21, 2.24, 2.26, 4.3): the type
// environment of a formula at a place of a workflow, a `FormulaChecker` for `workflowIssues` of
// `@erp/workflow` built on the formula language, and the cached issues of a body that
// `stackIssues` reports. Browser-safe, but the only file of `@erp/config` that loads the formula
// parser (`@erp/formula/parse`, design part 7, 2.12): nothing the client's first load imports
// calls it, so the bundler leaves it out of the shell. For that reason `formulaNeedsOf`, which the
// portal's policy asks (`./portal-policy`), is here too.
import type {
  CheckOptions,
  FieldInfo,
  FormulaIssue,
  FType,
  Need,
  Node,
  TypeEnv,
} from '@erp/formula';
import { checkFormula } from '@erp/formula/check';
import { parseFormula } from '@erp/formula/parse';
import { FORMULA_SYSTEM_NAMES, formulaEnv } from '@erp/records/formula';
import type { SchemaView } from '@erp/records/model';
import {
  canonicalJson,
  type ExpectType,
  type FormulaChecker,
  type ScopeEntry,
  stepTypes,
  type Trigger,
  type WorkflowIssue,
  workflowBodySchema,
  workflowIssues,
} from '@erp/workflow';

/** The options of the environment: `hidden` removes the fields hidden from a user (2.26). */
export interface WorkflowEnvOptions {
  hidden?: (typeId: string, fieldId: string) => boolean;
}

type PurposeRule = {
  allow: { volatile: boolean; cross: boolean; rollup: boolean };
  moneyRound: boolean;
  expect?: FType;
};

const NO_ROLLUP = { volatile: true, cross: true, rollup: false };

/**
 * The rules of the purposes a workflow uses: the entries `condition` and `value` of
 * `PURPOSE_RULES` of `@erp/records/formula/server`, which this browser-safe package may not import
 * (a test asserts they are equal).
 */
export const WORKFLOW_PURPOSE_RULES: ReadonlyMap<
  'condition' | 'value',
  Readonly<PurposeRule>
> = new Map<'condition' | 'value', PurposeRule>([
  ['condition', { allow: NO_ROLLUP, moneyRound: false, expect: 'boolean' }],
  ['value', { allow: NO_ROLLUP, moneyRound: false }],
]);

/** The formula types of the declared inputs and outputs (`input`, a connector's `saveAs`). */
const MEMBER_TYPES: ReadonlyMap<string, FType> = new Map<string, FType>([
  ['text', 'text'],
  ['number', 'number'],
  ['boolean', 'boolean'],
  ['date', 'date'],
]);

const NO_NAMES: TypeEnv = {
  field: () => undefined,
  reverse: () => undefined,
  variable: () => undefined,
};

const hasType = (schema: SchemaView, typeId: string): boolean =>
  schema.types.some((t) => t.id === typeId);

/**
 * The trigger record type whose fields a formula names: a record trigger's `typeId` (none for a
 * `deleted` trigger: the record is gone) or a button trigger's; none for a schedule, an incoming
 * call, a button without a type, or a type that is not in the schema.
 */
function triggerRecordType(schema: SchemaView, trigger: Trigger): string | undefined {
  let typeId: string | undefined;
  if (trigger.kind === 'record' && !trigger.on.includes('deleted')) typeId = trigger.typeId;
  else if (trigger.kind === 'button') typeId = trigger.typeId;
  return typeId !== undefined && hasType(schema, typeId) ? typeId : undefined;
}

const envOptions = (opts: WorkflowEnvOptions) =>
  opts.hidden === undefined ? {} : { hidden: opts.hidden };

/** A record-like variable whose fields are the declared members (`input.title`, `call.status`). */
function membersEnv(members: { name: string; type: string }[]): TypeEnv {
  const fields = new Map<string, FieldInfo>();
  for (const m of members) {
    const type = MEMBER_TYPES.get(m.type);
    if (type !== undefined && !fields.has(m.name)) fields.set(m.name, { id: m.name, type });
  }
  return { field: (name) => fields.get(name), reverse: () => undefined, variable: () => undefined };
}

/** The value of a scope entry as a formula variable, or undefined for a type not in the schema. */
function variableOf(
  schema: SchemaView,
  entry: ScopeEntry,
  opts: WorkflowEnvOptions,
): FType | { record: TypeEnv } | undefined {
  switch (entry.kind) {
    case 'user':
      return 'user';
    case 'record':
      // `old` and a created record: the own fields of that type (the checker reads one field of
      // a record variable and goes no further).
      return hasType(schema, entry.typeId)
        ? { record: formulaEnv(schema, entry.typeId, envOptions(opts)) }
        : undefined;
    case 'inputs':
      return { record: membersEnv(entry.inputs) };
    case 'outputs':
      return { record: membersEnv(entry.outputs) };
    default:
      return undefined;
  }
}

/**
 * The type environment of a formula of a workflow (design 2.21): the fields of the trigger record
 * as `formulaEnv` gives them, then the variables of `scope` (`old` and a created record as
 * records of their type, `trigger_user` a user, `input` and a connector call's result as records
 * whose fields are the declared members). Names collide in the order field, variable, reverse
 * relation. `opts.hidden` removes hidden fields (2.26), so naming one is `unknown_name`.
 */
export function workflowFormulaEnv(
  schema: SchemaView,
  trigger: Trigger,
  scope: readonly ScopeEntry[],
  opts: WorkflowEnvOptions = {},
): TypeEnv {
  const typeId = triggerRecordType(schema, trigger);
  const base = typeId === undefined ? NO_NAMES : formulaEnv(schema, typeId, envOptions(opts));
  const vars = new Map<string, FType | { record: TypeEnv }>();
  for (const entry of scope) {
    if (vars.has(entry.name)) continue;
    const value = variableOf(schema, entry, opts);
    if (value !== undefined) vars.set(entry.name, value);
  }
  return {
    field: (name) => base.field(name),
    variable: (name) => (base.field(name) === undefined ? vars.get(name) : undefined),
    reverse: (name) =>
      base.field(name) === undefined && !vars.has(name) ? base.reverse(name) : undefined,
  };
}

/** The formula type a field of the schema has, or undefined (unknown or unusable field). */
function fieldType(schema: SchemaView, typeId: string, fieldId: string): FType | undefined {
  const type = schema.types.find((t) => t.id === typeId);
  const def = type?.fields.find((f) => f.id === fieldId);
  if (type === undefined || def === undefined) return undefined;
  const info = formulaEnv(schema, typeId).field(def.key);
  return info === undefined || info.id !== fieldId || info.unusable === true
    ? undefined
    : info.type;
}

/** The result type an `ExpectType` asks for; `date_or_datetime` stays as it is. */
function expectedType(
  schema: SchemaView,
  expect: ExpectType | undefined,
): FType | 'date_or_datetime' | undefined {
  if (expect === undefined || typeof expect === 'string') return expect;
  if ('record' in expect) return { record: expect.record };
  return fieldType(schema, expect.typeId, expect.field);
}

/** Path, then code, then `from` (an issue without `from` first); code-unit order. */
function compareIssues(a: WorkflowIssue, b: WorkflowIssue): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return (a.from ?? -1) - (b.from ?? -1);
}

const counters = { plans: 0, hits: 0, misses: 0 };

/**
 * The checker `workflowIssues` takes (design 4.2a): each formula is parsed with `parseFormula`
 * and checked with `checkFormula` under the rules `planFormula` uses for its purpose, in the
 * environment of the trigger and the scope at its place. Expected types: `boolean`, `text`,
 * `user` as they are; `date_or_datetime` a date or a date-time; `{ field, typeId }` the formula
 * type of that field (none for a field that is not in the schema); `{ record }` a record of that
 * type. Every issue keeps the formula's `from` and `to` and the checker's `path`.
 */
export function checkerFor(
  schema: SchemaView,
  trigger: Trigger,
  opts: WorkflowEnvOptions = {},
): FormulaChecker {
  const envs = new Map<string, TypeEnv>();
  const envAt = (scope: ScopeEntry[]): TypeEnv => {
    const key = JSON.stringify(scope);
    let env = envs.get(key);
    if (env === undefined) {
      env = workflowFormulaEnv(schema, trigger, scope, opts);
      envs.set(key, env);
    }
    return env;
  };
  return ({ path, formula, purpose, expect, scope }) => {
    counters.plans += 1;
    const rule = WORKFLOW_PURPOSE_RULES.get(purpose);
    if (rule === undefined) throw new Error(`checkerFor: unknown purpose ${String(purpose)}`);
    const parsed = parseFormula(formula);
    const issuesOf = (found: FormulaIssue[]): WorkflowIssue[] =>
      found.map((i) => ({ path, code: i.code, from: i.from, to: i.to })).sort(compareIssues);
    if (!parsed.ok) return issuesOf(parsed.issues);
    const env = envAt(scope);
    const check: CheckOptions = {
      allow: { ...rule.allow },
      moneyRound: rule.moneyRound,
      textLength: formula.length,
    };
    const want = rule.expect ?? expectedType(schema, expect);
    if (want === 'date_or_datetime') {
      const asDate = checkFormula(parsed.ast, env, { ...check, expect: 'date' });
      if (asDate.ok || asDate.issues[0]?.code !== 'result_type') {
        return asDate.ok ? [] : issuesOf(asDate.issues);
      }
      const asDateTime = checkFormula(parsed.ast, env, { ...check, expect: 'dateTime' });
      return asDateTime.ok ? [] : issuesOf(asDate.issues);
    }
    if (want !== undefined) check.expect = want;
    const result = checkFormula(parsed.ast, env, check);
    return result.ok ? [] : issuesOf(result.issues);
  };
}

/** A field of a record type that a formula or template placeholder of a workflow reads. */
export interface WorkflowFormulaRead {
  /** The path of the formula (a placeholder: the path of its text, language included). */
  path: string;
  typeId: string;
  /** A field id, or a system name (`id`, `createdAt`, ...). */
  fieldId: string;
}

/**
 * What the formulas and template placeholders of a body read (T08E merge-check D1): each field of
 * a record type that a name resolves to, in the schema with nothing hidden, so that a name the
 * holder cannot see but a wider user can is still found (the field answers before a variable of
 * the same name, as at run time for such a user). A field of the trigger record, of `old` or a
 * saved record, of a record reached through a reference (each type on the way), and the
 * reference field of a reverse relation; system names count as fields of their type. A template
 * placeholder whose value is a record (or a list of records) of a type is drawn by that record's
 * label in the run's principal's store (`render.ts`), so it reads the type's label field as well
 * (T08E merge-check review). With a record trigger, a formula that names the person who saved the
 * record reads `updatedBy` of the trigger's type (`workflowPersonReads`, TUI04S01). Each
 * `{ path, typeId, fieldId }` once, in the order `workflowIssues` visits the formulas, names in
 * the order the checker meets them. A formula that does not parse reads nothing; one the checker
 * refuses reads what it met before the refusal (the publish check refuses it anyway). A body
 * whose shape fails reads nothing.
 */
export function workflowFormulaReads(schema: SchemaView, body: unknown): WorkflowFormulaRead[] {
  return formulaReads(schema, body).reads;
}

/** The field a formula that names the person of a record trigger reads: who saved the record. */
export const PERSON_FIELD = 'updatedBy';

/** The function that gives the user a run acts as: the same person in a `runAs: trigger` run. */
const CURRENT_USER = 'CURRENT_USER';

/** Whether a parsed formula calls `CURRENT_USER()` anywhere. */
function callsCurrentUser(node: Node): boolean {
  if (node.k === 'un') return callsCurrentUser(node.a);
  if (node.k === 'bin') return callsCurrentUser(node.l) || callsCurrentUser(node.r);
  if (node.k !== 'call') return false;
  if (node.fn === CURRENT_USER || node.args.some(callsCurrentUser)) return true;
  return node.where !== undefined && callsCurrentUser(node.where);
}

/**
 * Where the formulas and template placeholders of a body name the person who saved the record of a
 * record trigger, `deleted` included (TUI04S01): the variable `trigger_user`, whatever `runAs`
 * says, and in a run as the triggering user also `CURRENT_USER()`, which is the same person there
 * (nobody in a run as a role). Each as `{ path, typeId: <the trigger's type>, fieldId:
 * 'updatedBy' }`, once per path; none for any other trigger. A field with the key `trigger_user`
 * answers before the variable, and one that `opts.hidden` hides does not, as at run time: for a
 * run as a role, give what is hidden from that role. `workflowFormulaReads` has these reads too,
 * where a real read of the field `updatedBy` looks the same; here only the person counts.
 */
export function workflowPersonReads(
  schema: SchemaView,
  body: unknown,
  opts: WorkflowEnvOptions = {},
): WorkflowFormulaRead[] {
  return formulaReads(schema, body, opts).person;
}

/** The reads of `workflowFormulaReads`, and those of them that name the trigger's person. */
function formulaReads(
  schema: SchemaView,
  body: unknown,
  opts: WorkflowEnvOptions = {},
): { reads: WorkflowFormulaRead[]; person: WorkflowFormulaRead[] } {
  const reads: WorkflowFormulaRead[] = [];
  const person: WorkflowFormulaRead[] = [];
  if (!isTriggerHolder(body)) return { reads, person };
  const trigger = body.trigger;
  const personType = trigger.kind === 'record' ? trigger.typeId : undefined;
  const asPerson = (body as { runAs?: { kind?: unknown } }).runAs?.kind === 'trigger';
  const seen = new Set<string>();
  const types = new Map(schema.types.map((t) => [t.id, t]));
  const targetOf = (typeId: string, fieldId: string): string | undefined => {
    const def = types.get(typeId)?.fields.find((f) => f.id === fieldId);
    return def?.type === 'reference' ? def.targetTypeId : undefined;
  };
  const rootType = triggerRecordType(schema, trigger);
  const drawn = templatePathsOf(body);
  /** The label fields a value of formula type `type` is drawn by: one per record type. */
  const labelsOf = (type: FType, out: [string, string][] = []): [string, string][] => {
    if (typeof type !== 'object') return out;
    if ('list' in type) return labelsOf(type.list, out);
    if ('record' in type) {
      const label = types.get(type.record)?.labelFieldId;
      if (label !== undefined) out.push([type.record, label]);
    }
    return out;
  };
  workflowIssues(body, ({ path, formula, purpose, scope }) => {
    const rule = WORKFLOW_PURPOSE_RULES.get(purpose);
    const parsed = parseFormula(formula);
    if (rule === undefined || !parsed.ok) return [];
    const note = (typeId: string, fieldId: string): void => {
      const key = JSON.stringify([path, typeId, fieldId]);
      if (seen.has(key)) return;
      seen.add(key);
      reads.push({ path, typeId, fieldId });
    };
    const notePerson = (): void => {
      if (personType === undefined) return;
      note(personType, PERSON_FIELD);
      if (person.some((r) => r.path === path)) return;
      person.push({ path, typeId: personType, fieldId: PERSON_FIELD });
    };
    const varType = (name: string): string | undefined => {
      const entry = scope.find((e) => e.name === name);
      return entry?.kind === 'record' && types.has(entry.typeId) ? entry.typeId : undefined;
    };
    /** Whether `name` is the variable of the person who caused the run. */
    const isPerson = (name: string): boolean =>
      scope.some((e) => e.name === name && e.kind === 'user');
    /** `env` of record type `typeId` (undefined: no record type), noting what it resolves. */
    const wrap = (env: TypeEnv, typeId: string | undefined, root: boolean): TypeEnv => ({
      field: (name) => {
        const info = env.field(name);
        if (info === undefined || typeId === undefined) return info;
        note(typeId, info.id);
        if (info.target === undefined) return info;
        return { ...info, target: wrap(info.target, targetOf(typeId, info.id), false) };
      },
      variable: (name) => {
        const v = env.variable(name);
        if (root && v !== undefined && isPerson(name)) notePerson();
        if (v === undefined || typeof v !== 'object' || !('record' in v)) return v;
        if (typeof v.record !== 'object') return v;
        return { record: wrap(v.record, root ? varType(name) : undefined, false) };
      },
      reverse: (name) => {
        const r = env.reverse(name);
        if (r === undefined) return r;
        note(r.typeId, r.fieldId);
        return { ...r, env: wrap(r.env, r.typeId, false) };
      },
    });
    const env = wrap(workflowFormulaEnv(schema, trigger, scope, opts), rootType, true);
    const checked = checkFormula(parsed.ast, env, {
      allow: { ...rule.allow },
      moneyRound: rule.moneyRound,
      textLength: formula.length,
    });
    if (checked.ok && drawn.has(path)) {
      for (const [typeId, fieldId] of labelsOf(checked.plan.type)) note(typeId, fieldId);
    }
    if (asPerson && callsCurrentUser(parsed.ast)) notePerson();
    return [];
  });
  return { reads, person };
}

/**
 * The paths `workflowIssues` gives the placeholders of a body's templates (`<template path>.<lang>`,
 * author texts left out: they are drawn for each recipient with their own rights); none for a body
 * whose shape fails.
 */
function templatePathsOf(body: unknown): Set<string> {
  const paths = new Set<string>();
  let parsed: ReturnType<typeof workflowBodySchema.safeParse>;
  try {
    parsed = workflowBodySchema.safeParse(body);
  } catch {
    // Only a value that is not JSON (a throwing getter, a proxy) gets here.
    return paths;
  }
  if (!parsed.success) return paths;
  for (const step of parsed.data.steps) {
    const def = stepTypes().find((d) => d.type === step.type);
    for (const t of def?.templates(step) ?? []) {
      if (t.kind !== 'template') continue;
      for (const lang of Object.keys(t.text)) paths.add(`${t.path}.${lang}`);
    }
  }
  return paths;
}

// ---------- the cache (design 2.24) ----------

/** At most this many bodies are kept, over every schema; the oldest goes first. */
export const WORKFLOW_CHECK_CACHE_MAX = 500;

/** Level one: the schema view's canonical JSON; level two: the body's with the hidden fields. */
const cache = new Map<string, Map<string, readonly WorkflowIssue[]>>();
/** The entries in the order they were added, oldest first. */
let order: [schemaKey: string, entryKey: string][] = [];
/** The canonical JSON of a schema object, computed once per object (one per `stackIssues`). */
let schemaKeys = new WeakMap<SchemaView, string>();

function schemaKeyOf(schema: SchemaView): string {
  let key = schemaKeys.get(schema);
  if (key === undefined) {
    key = canonicalJson(schema);
    schemaKeys.set(schema, key);
  }
  return key;
}

/** The fields hidden by `hidden`, as sorted `<type id>/<field id>` (system fields included). */
function hiddenKeyOf(schema: SchemaView, hidden: WorkflowEnvOptions['hidden']): string {
  if (hidden === undefined) return '';
  const ids = new Set<string>();
  const system = [...new Set(FORMULA_SYSTEM_NAMES.values())];
  for (const type of schema.types) {
    for (const fieldId of [...type.fields.map((f) => f.id), ...system]) {
      if (hidden(type.id, fieldId)) ids.add(`${type.id}/${fieldId}`);
    }
  }
  return JSON.stringify([...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
}

function remember(schemaKey: string, entryKey: string, issues: readonly WorkflowIssue[]): void {
  while (order.length >= WORKFLOW_CHECK_CACHE_MAX) {
    const [s, e] = order.shift() as [string, string];
    const entries = cache.get(s);
    entries?.delete(e);
    if (entries?.size === 0) cache.delete(s);
  }
  let entries = cache.get(schemaKey);
  if (entries === undefined) {
    entries = new Map();
    cache.set(schemaKey, entries);
  }
  entries.set(entryKey, issues);
  order.push([schemaKey, entryKey]);
}

const copied = (issues: readonly WorkflowIssue[]): WorkflowIssue[] => issues.map((i) => ({ ...i }));

/**
 * `workflowIssues(body, checkerFor(schema, body.trigger, opts))`: the tree issues and the formula
 * issues of a body, cached by the schema view's canonical JSON, then the body's canonical JSON
 * with the hidden fields; a second call with the same inputs plans nothing. A body that is not
 * JSON is checked without the cache.
 */
export function workflowFormulaIssues(
  schema: SchemaView,
  body: unknown,
  opts: WorkflowEnvOptions = {},
): WorkflowIssue[] {
  let entryKey: string | undefined;
  try {
    entryKey = `${canonicalJson(body)}\u0000${hiddenKeyOf(schema, opts.hidden)}`;
  } catch {
    entryKey = undefined;
  }
  const schemaKey = entryKey === undefined ? undefined : schemaKeyOf(schema);
  if (schemaKey !== undefined && entryKey !== undefined) {
    const found = cache.get(schemaKey)?.get(entryKey);
    if (found !== undefined) {
      counters.hits += 1;
      return copied(found);
    }
  }
  counters.misses += 1;
  const trigger = isTriggerHolder(body) ? body.trigger : undefined;
  const issues = workflowIssues(
    body,
    trigger === undefined ? () => [] : checkerFor(schema, trigger, opts),
  );
  if (schemaKey !== undefined && entryKey !== undefined)
    remember(schemaKey, entryKey, copied(issues));
  return issues;
}

/** Whether a value has a `trigger` member that is an object (`workflowIssues` checks the rest). */
const isTriggerHolder = (body: unknown): body is { trigger: Trigger } =>
  typeof body === 'object' &&
  body !== null &&
  typeof (body as { trigger?: unknown }).trigger === 'object' &&
  (body as { trigger?: unknown }).trigger !== null;

/** What the check did since the last reset: formulas planned, cache hits and misses, entries. */
export function workflowCheckCounters(): {
  plans: number;
  hits: number;
  misses: number;
  entries: number;
} {
  return { ...counters, entries: order.length };
}

/** Empties the cache and sets the counters to zero (tests). */
export function resetWorkflowCheckCache(): void {
  cache.clear();
  order = [];
  schemaKeys = new WeakMap();
  counters.plans = 0;
  counters.hits = 0;
  counters.misses = 0;
}

/**
 * What the formula of a computed field of record type `typeId` reads of other records (`Plan.needs`);
 * null when it is no formula there. Planned anew at each call: a caller keeps the answer.
 */
export function formulaNeedsOf(
  schema: SchemaView,
  typeId: string,
  formula: unknown,
): readonly Need[] | null {
  if (typeof formula !== 'string') return null;
  const parsed = parseFormula(formula);
  if (!parsed.ok) return null;
  const checked = checkFormula(parsed.ast, formulaEnv(schema, typeId), {
    allow: { volatile: true, cross: true, rollup: true },
    moneyRound: true,
    textLength: formula.length,
  });
  return checked.ok ? checked.plan.needs : null;
}
