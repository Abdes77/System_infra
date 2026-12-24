// `planFormula`: a formula text checked for one purpose (docs/design/part-07.md 4.4;
// docs/FORMULAS.md "Purposes", "Money rounding"), and `plansOf`: the cached plans, modes,
// dependency order and sources of every formula of a schema (design 2.21, 4.6). Loads the
// parser; `formulaIssues` of `@erp/records/model` reaches it, so the file imports nothing that
// only Node has (sha256 comes from `process.getBuiltinModule`, see `sha256Hex`).
import type { ValidationIssue } from '@erp/db';
import type { CheckOptions, FormulaIssue, FType, Node, Plan } from '@erp/formula';
import { checkFormula } from '@erp/formula/check';
import { parseFormula } from '@erp/formula/parse';
import type { FieldDef, RecordTypeDef, SchemaView, SystemFieldName } from '../contract.ts';
import { columnDefOf, typedTableOf, writtenOnce } from '../model/typed-tables.ts';
import { type FormulaEnvOptions, formulaEnv } from './env.ts';

export const FORMULA_PURPOSES = [
  'computed',
  'default',
  'showWhen',
  'rule',
  'condition',
  'value',
] as const;
export type FormulaPurpose = (typeof FORMULA_PURPOSES)[number];

type PurposeRule = {
  allow: { volatile: boolean; cross: boolean; rollup: boolean };
  moneyRound: boolean;
  /** A fixed result type. */
  expect?: FType;
};

const EVERYTHING = { volatile: true, cross: true, rollup: true };
const OWN_AND_VOLATILE = { volatile: true, cross: false, rollup: false };
const NO_ROLLUP = { volatile: true, cross: true, rollup: false };

/** What each purpose allows (design 4.4). */
export const PURPOSE_RULES: ReadonlyMap<FormulaPurpose, Readonly<PurposeRule>> = new Map<
  FormulaPurpose,
  PurposeRule
>([
  ['computed', { allow: EVERYTHING, moneyRound: true }],
  ['default', { allow: OWN_AND_VOLATILE, moneyRound: true }],
  ['showWhen', { allow: OWN_AND_VOLATILE, moneyRound: false, expect: 'boolean' }],
  ['rule', { allow: EVERYTHING, moneyRound: false, expect: 'boolean' }],
  ['condition', { allow: NO_ROLLUP, moneyRound: false, expect: 'boolean' }],
  ['value', { allow: NO_ROLLUP, moneyRound: false }],
]);

export interface PlanFormulaOptions extends FormulaEnvOptions {
  /** The result type for `computed`, `default` and `value` (a field's type); the boolean
   * purposes always expect a boolean. */
  expect?: FType;
}

export type PlanFormulaResult = { ok: true; plan: Plan } | { ok: false; issues: FormulaIssue[] };

/** Parses `src` and checks it on record type `typeId` with the rules of `purpose`. */
export function planFormula(
  schema: SchemaView,
  typeId: string,
  src: string,
  purpose: FormulaPurpose,
  opts: PlanFormulaOptions = {},
): PlanFormulaResult {
  const rule = PURPOSE_RULES.get(purpose);
  if (rule === undefined) throw new Error(`planFormula: unknown purpose ${String(purpose)}`);
  const { expect, ...envOpts } = opts;
  const env = formulaEnv(schema, typeId, envOpts);
  const parsed = parseFormula(src);
  if (!parsed.ok) return { ok: false, issues: parsed.issues };
  const check: CheckOptions = {
    allow: { ...rule.allow },
    moneyRound: rule.moneyRound,
    textLength: src.length,
  };
  const want = rule.expect ?? expect;
  if (want !== undefined) check.expect = want;
  return checkFormula(parsed.ast, env, check);
}

// ---------- Plans of a schema (docs/design/part-07.md 2.20, 2.21, 4.6) ----------

/** Where a computed value lives (design 2.21). */
export type FormulaMode = 'save' | 'read' | 'job';

/** The field types a computed field may have (design 2.20). */
export const COMPUTED_FIELD_TYPES: ReadonlySet<string> = new Set([
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
]);

/** Formulas per record type, per schema, and rules per record type (design 4.6). */
export const FORMULA_COUNT_LIMITS = { perType: 100, perSchema: 1000, rulesPerType: 50 } as const;

/** The plans of the second cache, keyed by the sha256 of the canonical schema. */
export const PLANS_CACHE_MAX = 200;

export interface ComputedPlan {
  plan: Plan;
  mode: FormulaMode;
  /** The formula text (`formulaHash` reads it). */
  formula: string;
}
export interface RulePlan {
  id: string;
  plan: Plan;
  fieldId?: string;
}
/**
 * A `job` field that reads records of another type: `fieldId` of type `typeId`, reached from it
 * through the reference field ids `via` in order. Field ids are unique in a schema: a field of
 * the type walked from is followed forward (`customer.country`), a field of the next type that
 * points back is a rollup and walked backwards (`SUM(invoice_line.amount)`).
 */
export interface FormulaSource {
  fieldId: string;
  typeId: string;
  via: string[];
}
export interface TypeFormulaPlans {
  /** Computed fields that plan, are on no cycle and have a mode. */
  computed: Map<string, ComputedPlan>;
  /** The `save` fields in dependency order: a field after every `save` field it reads. */
  order: string[];
  defaults: Map<string, Plan>;
  showWhen: Map<string, Plan>;
  rules: RulePlan[];
  /** Per source type id: the `job` fields of this type that read its records. */
  sources: Map<string, FormulaSource[]>;
}
export interface FormulaPlans {
  /** Per record type id of the schema. */
  types: Map<string, TypeFormulaPlans>;
  /** Per field of some `computed`: its type, and the computed fields it reads (sorted ids). */
  fields: Map<string, { typeId: string; reads: string[] }>;
}

/** The names a formula reads the last change of its own record by. */
const LAST_CHANGE: ReadonlySet<string> = new Set<SystemFieldName>(['updatedAt', 'updatedBy']);

/**
 * What posting asks of a computed formula of `type` that reads the fields `reads` (ids and system
 * names; docs/design/part-15.md D3). On a document or line table `neverStored`: a job would have
 * to write the row after it was posted. So on a table whose rows are written once (`history:
 * false`): a job could never write them. `readsLater`: the formula reads a value of the record that
 * still changes after posting, an operational field, or on a document table the time or author of
 * the last change, which every payment and reversal sets; it is computed when read, so no stored
 * value goes stale. Field ids are unique in a schema, and a formula that reads another record is
 * computed when read already, so it does not matter which record of the type an id was read from.
 */
export function postingRule(
  type: RecordTypeDef,
  reads: Iterable<string>,
): { neverStored: boolean; readsLater: boolean } {
  const table = typedTableOf(type);
  if (
    table === null ||
    (table.document === undefined && table.parent === undefined && !writtenOnce(type))
  ) {
    return { neverStored: false, readsLater: false };
  }
  const later = new Set(
    type.fields.filter((f) => columnDefOf(type, f)?.operational === true).map((f) => f.id),
  );
  const readsLater = [...reads].some(
    (id) => later.has(id) || (table.document !== undefined && LAST_CHANGE.has(id)),
  );
  return { neverStored: true, readsLater };
}

/**
 * The mode of one computed formula (design 2.21), or null where `stored: true` is refused: on a
 * formula that reads only its own record, reads something volatile, or reads a `read` field
 * (whose value exists only when read, so no stored value can follow it).
 * `readsReadField`: the formula reads a computed field whose mode is `read`, or a value that
 * changes after posting (`postingRule`), which is treated alike. `neverStored`: `postingRule`.
 */
export function formulaMode(
  plan: Plan,
  opts: { stored?: boolean; readsReadField?: boolean; neverStored?: boolean } = {},
): FormulaMode | null {
  const stored = opts.stored === true;
  if (stored && opts.neverStored === true) return null;
  if (plan.volatile || opts.readsReadField === true) return stored ? null : 'read';
  if (plan.cross || plan.needs.length > 0) return stored ? 'job' : 'read';
  return stored ? null : 'save';
}

let parses = 0;
/** For tests: how many formula texts `plansOf` and `formulaIssues` have parsed so far. */
export function formulaParses(): number {
  return parses;
}

/** The plans of a schema: per record type its computed fields with their modes, the order of
 * the `save` fields, defaults, show-when conditions, rules and sources. Formulas that do not
 * plan are left out (`formulaIssues` reports them). Cached: never parses per request. */
export function plansOf(schema: SchemaView): FormulaPlans {
  return analysisOf(schema).plans;
}

/** Internal to the package: the issues of `formulaIssues`, from the same cached analysis. */
export function formulaIssuesOf(schema: SchemaView): ValidationIssue[] {
  return analysisOf(schema).issues.map((i) => ({ ...i }));
}

const hashes = new WeakMap<FormulaPlans, Map<string, string>>();

/**
 * The hash of a computed field's formula: sha256 hex of `<mode>:<formula text>`, followed, one
 * per line and sorted by field id, by the hashes of the computed fields the formula reads (own
 * fields, `via` targets, rollup measures and conditions), so a change anywhere down a chain
 * changes the hash of every field that reads it (design 3.3, `- T07D plan:` line). Undefined for
 * a field without a computed plan. Server only.
 */
export function formulaHash(plans: FormulaPlans, fieldId: string): string | undefined {
  const info = plans.fields.get(fieldId);
  if (info === undefined) return undefined;
  let memo = hashes.get(plans);
  if (memo === undefined) {
    memo = new Map();
    hashes.set(plans, memo);
  }
  const known = memo.get(fieldId);
  if (known !== undefined) return known;
  const own = plans.types.get(info.typeId)?.computed.get(fieldId) as ComputedPlan;
  let text = `${own.mode}:${own.formula}`;
  // `reads` holds only fields planned before this one, so the recursion ends.
  for (const id of info.reads) {
    const h = formulaHash(plans, id);
    if (h !== undefined) text += `\n${h}`;
  }
  const hasher = sha256Hex();
  if (hasher === null) throw new Error('formulaHash runs on the server only');
  const hash = hasher(text);
  memo.set(fieldId, hash);
  return hash;
}

// ---------- the cache ----------

interface Analysis {
  plans: FormulaPlans;
  issues: ValidationIssue[];
}

const byObject = new WeakMap<SchemaView, Analysis>();
const byHash = new Map<string, Analysis>();

function analysisOf(schema: SchemaView): Analysis {
  const hit = byObject.get(schema);
  if (hit !== undefined) return hit;
  if (!hasFormulas(schema)) {
    const none = analyze(schema);
    byObject.set(schema, none);
    return none;
  }
  // Keyed by the whole schema, not the formula texts alone: types, targets, options, `indexed`
  // and `stored` change plans and modes, and templates share ids and texts across tenants.
  const hasher = sha256Hex();
  const key = hasher === null ? undefined : hasher(canonicalJson(schema));
  if (key !== undefined) {
    const known = byHash.get(key);
    if (known !== undefined) {
      byHash.delete(key);
      byHash.set(key, known);
      byObject.set(schema, known);
      return known;
    }
  }
  const made = analyze(schema);
  byObject.set(schema, made);
  if (key !== undefined) {
    byHash.set(key, made);
    if (byHash.size > PLANS_CACHE_MAX) byHash.delete(byHash.keys().next().value as string);
  }
  return made;
}

type Hasher = (text: string) => string;
let sha256: Hasher | null | undefined;

/** sha256 hex from `node:crypto`, taken with `process.getBuiltinModule` so that the module graph
 * of `@erp/records/model`, which the browser loads, has no import of a Node module; null outside
 * Node (the browser never plans: it then skips the second cache). */
function sha256Hex(): Hasher | null {
  if (sha256 === undefined) {
    const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } })
      .process;
    const crypto = proc?.getBuiltinModule?.('node:crypto') as
      | typeof import('node:crypto')
      | undefined;
    sha256 =
      crypto === undefined
        ? null
        : (text) => crypto.createHash('sha256').update(text).digest('hex');
  }
  return sha256;
}

/** One text per JSON value: object keys sorted, members that are undefined left out. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v ?? null)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    const parts: string[] = [];
    for (const k of keys) {
      const v = (value as Record<string, unknown>)[k];
      if (v === undefined) continue;
      parts.push(`${JSON.stringify(k)}:${canonicalJson(v)}`);
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const formulasKnown = new WeakMap<SchemaView, boolean>();

/**
 * True when some type of `schema` has a formula: a computed field, a default, a show-when
 * condition or a rule. Cached per schema object, like `plansOf`, so a store over a schema without
 * formulas asks this instead of `plansOf` and does no formula work at all (step T07DS14a).
 */
export function schemaHasFormulas(schema: SchemaView): boolean {
  const known = formulasKnown.get(schema);
  if (known !== undefined) return known;
  const has = hasFormulas(schema);
  formulasKnown.set(schema, has);
  return has;
}

function hasFormulas(schema: SchemaView): boolean {
  return schema.types.some(
    (t) =>
      (t.rules !== undefined && t.rules.length > 0) ||
      t.fields.some(
        (f) => f.computed !== undefined || f.defaultValue !== undefined || f.showWhen !== undefined,
      ),
  );
}

// ---------- the analysis ----------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class IssueList {
  readonly list: ValidationIssue[] = [];
  private readonly seen = new Set<string>();
  add(path: string, code: string): void {
    const key = `${path}\u0000${code}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    this.list.push({ path, code });
  }
}

/** A field read by a formula, on its record type. */
interface FieldAt {
  typeId: string;
  fieldId: string;
}
/** What a plan reads, follows and reaches (design 4.6: cycles, `needs_index`, sources). */
interface Walked {
  /** Every field read: own fields, path hops and targets, rollup references, measures and
   * the fields of their conditions. */
  reads: FieldAt[];
  /** Reference fields followed by a path or a rollup. */
  follows: FieldAt[];
  /** Every other record type reached, with the reference fields walked to it. */
  paths: { typeId: string; via: string[] }[];
}

function walkPlan(
  ast: Node,
  typeId: string,
  fields: ReadonlyMap<string, { type: RecordTypeDef; field: FieldDef }>,
): Walked {
  const out: Walked = { reads: [], follows: [], paths: [] };
  const visit = (node: Node, at: string, prefix: string[]): void => {
    switch (node.k) {
      case 'field': {
        let here = at;
        const walked = [...prefix];
        for (const ref of node.via ?? []) {
          out.reads.push({ typeId: here, fieldId: ref });
          out.follows.push({ typeId: here, fieldId: ref });
          walked.push(ref);
          const target = fields.get(ref)?.field.targetTypeId;
          if (target === undefined) return;
          here = target;
          out.paths.push({ typeId: here, via: [...walked] });
        }
        out.reads.push({ typeId: here, fieldId: node.id });
        return;
      }
      case 'rollup': {
        const via = [...prefix, node.fieldId];
        out.reads.push({ typeId: node.typeId, fieldId: node.fieldId });
        out.follows.push({ typeId: node.typeId, fieldId: node.fieldId });
        if (node.measure !== undefined) {
          out.reads.push({ typeId: node.typeId, fieldId: node.measure });
        }
        out.paths.push({ typeId: node.typeId, via });
        if (node.where !== undefined) visit(node.where, node.typeId, via);
        return;
      }
      case 'un':
        visit(node.a, at, prefix);
        return;
      case 'bin':
        visit(node.l, at, prefix);
        visit(node.r, at, prefix);
        return;
      case 'call':
        for (const arg of node.args) visit(arg, at, prefix);
        if (node.where !== undefined) visit(node.where, at, prefix);
        return;
      default:
        return;
    }
  };
  visit(ast, typeId, []);
  return out;
}

interface Candidate {
  type: RecordTypeDef;
  field: FieldDef;
  path: string;
  plan: Plan;
  formula: string;
  stored: boolean | undefined;
  walked: Walked;
}

function emptyTypePlans(): TypeFormulaPlans {
  return {
    computed: new Map(),
    order: [],
    defaults: new Map(),
    showWhen: new Map(),
    rules: [],
    sources: new Map(),
  };
}

/** Plans one formula text and reports what is wrong at `path`; the plan when it plans. */
function planAt(
  schema: SchemaView,
  typeId: string,
  src: unknown,
  purpose: FormulaPurpose,
  expect: FType | undefined,
  path: string,
  issues: IssueList,
): Plan | undefined {
  if (typeof src !== 'string') {
    issues.add(path, 'invalid_formula');
    return undefined;
  }
  parses += 1;
  const r = planFormula(schema, typeId, src, purpose, expect === undefined ? {} : { expect });
  if (r.ok) return r.plan;
  if (r.issues.some((i) => i.code !== 'result_type')) issues.add(path, 'invalid_formula');
  if (r.issues.some((i) => i.code === 'result_type')) issues.add(path, 'formula_type');
  return undefined;
}

/** The text of a formula member (`{ formula }`), or a non-string when the member is malformed. */
const textOf = (member: unknown): unknown =>
  typeof member === 'object' && member !== null
    ? (member as { formula?: unknown }).formula
    : undefined;

function analyze(schema: SchemaView): Analysis {
  const types = new Map<string, TypeFormulaPlans>();
  for (const type of schema.types) if (!types.has(type.id)) types.set(type.id, emptyTypePlans());
  const plans: FormulaPlans = { types, fields: new Map() };
  const issues = new IssueList();
  if (!hasFormulas(schema)) return { plans, issues: [] };

  const fields = new Map<string, { type: RecordTypeDef; field: FieldDef }>();
  for (const type of schema.types) {
    for (const field of type.fields)
      if (!fields.has(field.id)) fields.set(field.id, { type, field });
  }
  const candidates = new Map<string, Candidate>();
  let total = 0;
  for (const type of schema.types) {
    const out = types.get(type.id) as TypeFormulaPlans;
    const here = `types.${type.id}`;
    const env = formulaEnv(schema, type.id);
    /** The formula type of a field of this type; undefined for one the language cannot use. */
    const typeOfField = (field: FieldDef): FType | undefined => {
      const info = env.field(field.key);
      return info === undefined || info.id !== field.id || info.unusable === true
        ? undefined
        : info.type;
    };
    let count = 0;
    for (const field of type.fields) {
      const at = `${here}.fields.${field.id}`;
      if (field.computed !== undefined) {
        count += 1;
        const path = `${at}.computed`;
        const stored = (field.computed as { stored?: unknown } | null)?.stored;
        const allowedType = COMPUTED_FIELD_TYPES.has(field.type);
        if (
          field.required === true ||
          field.autoNumber !== undefined ||
          field.defaultValue !== undefined ||
          field.unique === true ||
          !allowedType ||
          (stored !== undefined && typeof stored !== 'boolean')
        ) {
          issues.add(path, 'invalid_setting');
        }
        const text = textOf(field.computed);
        if (!allowedType) {
          if (typeof text !== 'string') issues.add(path, 'invalid_formula');
        } else {
          const plan = planAt(schema, type.id, text, 'computed', field.type as FType, path, issues);
          if (plan !== undefined) {
            candidates.set(field.id, {
              type,
              field,
              path,
              plan,
              formula: text as string,
              stored: stored === true ? true : stored === false ? false : undefined,
              walked: walkPlan(plan.ast, type.id, fields),
            });
          }
        }
      }
      if (field.defaultValue !== undefined) {
        count += 1;
        const path = `${at}.defaultValue`;
        // A choice default is the text of an option id: the language has no choice literal
        // outside a comparison, and the store validates the id like a sent value (T07DS06).
        const expect = field.type === 'choice' ? 'text' : typeOfField(field);
        const plan = planAt(
          schema,
          type.id,
          textOf(field.defaultValue),
          'default',
          expect,
          path,
          issues,
        );
        // A field the language has no type for takes no default.
        if (plan !== undefined && expect === undefined) issues.add(path, 'formula_type');
        else if (plan !== undefined) out.defaults.set(field.id, plan);
      }
      if (field.showWhen !== undefined) {
        count += 1;
        const path = `${at}.showWhen`;
        const plan = planAt(
          schema,
          type.id,
          textOf(field.showWhen),
          'showWhen',
          undefined,
          path,
          issues,
        );
        if (plan !== undefined) out.showWhen.set(field.id, plan);
      }
    }
    const rules = type.rules ?? [];
    const fieldIds = new Set(type.fields.map((f) => f.id));
    const ruleIds = new Set<string>();
    for (const rule of rules) {
      count += 1;
      const id = (rule as { id?: unknown } | null)?.id;
      const path = `${here}.rules.${String(id)}`;
      if (typeof id !== 'string' || !UUID_RE.test(id) || ruleIds.has(id)) {
        issues.add(path, 'invalid_setting');
      }
      if (typeof id === 'string') ruleIds.add(id);
      const fieldId = (rule as { fieldId?: unknown } | null)?.fieldId;
      if (fieldId !== undefined && (typeof fieldId !== 'string' || !fieldIds.has(fieldId))) {
        issues.add(path, 'invalid_setting');
      }
      const check = (rule as { check?: unknown } | null)?.check;
      const plan = planAt(schema, type.id, check, 'rule', undefined, path, issues);
      if (plan !== undefined && typeof id === 'string') {
        out.rules.push(typeof fieldId === 'string' ? { id, plan, fieldId } : { id, plan });
      }
    }
    total += count;
    if (
      count > FORMULA_COUNT_LIMITS.perType ||
      rules.length > FORMULA_COUNT_LIMITS.rulesPerType ||
      (count > 0 && total > FORMULA_COUNT_LIMITS.perSchema)
    ) {
      issues.add(here, 'too_many_formulas');
    }
  }

  // The computed fields each computed field reads, on its own record or on others.
  const edges = new Map<string, string[]>();
  for (const [id, c] of candidates) {
    edges.set(id, [
      ...new Set(c.walked.reads.map((r) => r.fieldId).filter((f) => candidates.has(f))),
    ]);
  }
  const position = new Map([...candidates.keys()].map((fieldId, i) => [fieldId, i]));
  const modes = new Map<string, FormulaMode>();
  // Components come out dependencies first, so every field read is decided before its reader.
  for (const component of components([...candidates.keys()], (id) => edges.get(id) ?? [])) {
    const first = component[0] as string;
    if (component.length > 1 || (edges.get(first) ?? []).includes(first)) {
      const inOrder = [...component].sort(
        (x, y) => (position.get(x) as number) - (position.get(y) as number),
      );
      for (const id of inOrder) issues.add((candidates.get(id) as Candidate).path, 'formula_cycle');
      continue;
    }
    const c = candidates.get(first) as Candidate;
    const reads = (edges.get(first) ?? []).filter((d) => modes.has(d));
    const posting = postingRule(
      c.type,
      c.walked.reads.map((r) => r.fieldId),
    );
    const mode = formulaMode(c.plan, {
      ...(c.stored === undefined ? {} : { stored: c.stored }),
      readsReadField: reads.some((d) => modes.get(d) === 'read') || posting.readsLater,
      neverStored: posting.neverStored,
    });
    if (mode === null) {
      issues.add(c.path, 'invalid_setting');
      continue;
    }
    if (mode === 'read' && c.field.indexed === true) issues.add(c.path, 'invalid_setting');
    modes.set(first, mode);
    const out = types.get(c.type.id) as TypeFormulaPlans;
    out.computed.set(first, { plan: c.plan, mode, formula: c.formula });
    plans.fields.set(first, { typeId: c.type.id, reads: [...reads].sort() });
    if (mode === 'save') out.order.push(first);
    if (mode === 'job') {
      for (const f of c.walked.follows) {
        const ref = fields.get(f.fieldId)?.field;
        if (ref !== undefined && ref.type === 'reference' && ref.indexed !== true) {
          issues.add(c.path, 'needs_index');
        }
      }
      for (const p of c.walked.paths) {
        let list = out.sources.get(p.typeId);
        if (list === undefined) {
          list = [];
          out.sources.set(p.typeId, list);
        }
        const via = p.via;
        if (!list.some((s) => s.fieldId === first && sameList(s.via, via))) {
          list.push({ fieldId: first, typeId: c.type.id, via: [...via] });
        }
      }
    }
  }
  return { plans, issues: issues.list };
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Strongly connected components (Tarjan, without recursion), each after every component it
 * reaches. */
function components(ids: string[], next: (id: string) => string[]): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const out: string[][] = [];
  for (const root of ids) {
    if (index.has(root)) continue;
    const work: { id: string; edges: string[]; i: number }[] = [];
    const open = (id: string) => {
      index.set(id, counter);
      low.set(id, counter);
      counter += 1;
      stack.push(id);
      onStack.add(id);
      work.push({ id, edges: next(id), i: 0 });
    };
    open(root);
    while (work.length > 0) {
      const top = work[work.length - 1] as { id: string; edges: string[]; i: number };
      if (top.i < top.edges.length) {
        const w = top.edges[top.i] as string;
        top.i += 1;
        if (!index.has(w)) open(w);
        else if (onStack.has(w)) {
          low.set(top.id, Math.min(low.get(top.id) as number, index.get(w) as number));
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent !== undefined) {
        low.set(parent.id, Math.min(low.get(parent.id) as number, low.get(top.id) as number));
      }
      if (low.get(top.id) === index.get(top.id)) {
        const component: string[] = [];
        let w: string;
        do {
          w = stack.pop() as string;
          onStack.delete(w);
          component.push(w);
        } while (w !== top.id);
        out.push(component);
      }
    }
  }
  return out;
}
