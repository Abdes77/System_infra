// The plan of stored totals (docs/design/part-32.md, 2.3, 2.5, 2.17; spec Q32.14, Q32.15): which
// rollups a tenant keeps, from the shapes of its published blocks over large types and the read
// rules of its roles. It only chooses what is stored: every answer still passes `matchRollup` with
// the caller's own read condition, so nothing here can widen what a caller sees. Pure,
// deterministic (the same input in any order gives the same output) and browser-safe.
import { canonicalJson } from '@erp/workflow';
import { type AccessRule, ExprError, FIELD_TYPES, type RecordTypeDef } from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import {
  TOTALS_MAX_DIMS,
  TOTALS_MAX_MEASURES,
  TOTALS_ROLLUPS_PER_TENANT,
  TOTALS_ROLLUPS_PER_TYPE,
} from './constants.ts';
import { fieldTypeIn, mayBeStored, storedTypeIn, toConstraints } from './constraints.ts';
import { defHash } from './match.ts';
import type { ExistingRollup, PlannedRollup, PlanRole, RollupDef, TotalsShape } from './types.ts';

// ---------- scope fields (design 2.17 step 2) ----------

/** The placeholder values of the variables of a read rule (records.md §4.2; permissions.md §1.5). */
const PLACEHOLDER_USER_ID = '00000000-0000-4000-8000-000000000001';
const PLACEHOLDER_NOW = '2000-01-01T00:00:00.000Z';
const PLACEHOLDER_SCOPE = {
  user: { id: PLACEHOLDER_USER_ID },
  now: PLACEHOLDER_NOW,
  today: PLACEHOLDER_NOW.slice(0, 10),
};

/**
 * The fields a role's read rule needs as dimensions of a rollup of `type`, sorted; `[]` for a rule
 * that reads every record; `'unmappable'` when the role reads nothing (`read` absent, `allow` not
 * true), reads through link rules (`via`: branches admit records the condition does not), or has
 * a condition that `toConstraints` does not reduce with placeholder values, that constrains a
 * computed field (never in stored totals, so the rule is served live), or that sets a field
 * no rollup can have as a dimension (the system field `id`, a field that is not groupable). A
 * range field is never a dimension (design 2.4 rule 2 serves it only as the date field). The rule
 * must already be passed through `expandRoleVars` of `@erp/permissions` with placeholder
 * attributes; a raw role variable is refused by `parseExpr`.
 */
export function scopeFieldsOf(
  read: AccessRule | undefined,
  type: RecordTypeDef,
): string[] | 'unmappable' {
  if (read?.allow !== true) return 'unmappable';
  if (Object.hasOwn(read, 'via') && read.via !== undefined) return 'unmappable';
  if (!Object.hasOwn(read, 'when') || read.when === undefined) return [];
  let when: ReturnType<typeof parseExpr>;
  try {
    when = parseExpr(read.when);
  } catch (e) {
    if (e instanceof ExprError) return 'unmappable';
    throw e;
  }
  const typeOf = storedTypeIn(type);
  const constraints = toConstraints(when, PLACEHOLDER_SCOPE, typeOf);
  if (!constraints) return 'unmappable';
  const fields: string[] = [];
  for (const [ref, c] of Object.entries(constraints)) {
    if (c.kind !== 'set') continue;
    const t = typeOf(ref);
    if (ref === 'id' || t === undefined || !FIELD_TYPES[t].groupable) return 'unmappable';
    fields.push(ref);
  }
  return fields.sort();
}

// ---------- the plan (design 2.17) ----------

export interface PlanInput {
  types: RecordTypeDef[];
  shapes: TotalsShape[];
  roles: PlanRole[];
  existing: ExistingRollup[];
}

export interface PlanResult {
  /** Ids of existing `building` or `live` rollups the plan keeps, sorted. */
  keep: string[];
  /** New definitions, the most used first (step 5). */
  create: PlannedRollup[];
  /** Ids of existing `plan` rollups in `building` or `live` no longer planned, sorted. */
  unneeded: string[];
}

/** A plannable shape with its dims and measures sorted and unique. */
interface Shape {
  typeId: string;
  dateField: string | null;
  dims: string[];
  measures: string[];
}

interface Group {
  typeId: string;
  dateField: string | null;
  dims: Set<string>;
  measures: Set<string>;
  shapes: number;
}

/** A definition with the number of shapes it serves and its ranking key. */
interface Candidate {
  def: PlannedRollup;
  shapes: number;
  key: string;
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sortedUnique = (xs: readonly string[]): string[] => [...new Set(xs)].sort(byText);
const ACTIVE: ReadonlySet<RollupDef['state']> = new Set(['building', 'live']);
/** Reasons of a switched-off rollup the plan never undoes (a daily plan would recreate it). */
const FINAL_REASONS: ReadonlySet<string> = new Set(['no_saving', 'staff']);

/** One definition per type id: with a duplicate id, the one first in canonical order. */
function typesById(types: readonly RecordTypeDef[]): Map<string, RecordTypeDef> {
  const out = new Map<string, RecordTypeDef>();
  const keyed = types.map((t) => ({ t, key: canonicalJson(t) }));
  keyed.sort((a, b) => byText(a.key, b.key));
  for (const { t } of keyed) if (!out.has(t.id)) out.set(t.id, t);
  return out;
}

/** Design 2.5: `day` for a `date` field, `hour` for a `dateTime` field; null for any other. */
function grainOf(dateField: string | null, type: RecordTypeDef): RollupDef['grain'] | null {
  if (dateField === null) return 'none';
  const t = fieldTypeIn(type)(dateField);
  if (t === undefined) return null;
  const cls = FIELD_TYPES[t].class;
  return cls === 'date' ? 'day' : cls === 'dateTime' ? 'hour' : null;
}

/** Step 1: the plannable shapes of known types that fit one rollup alone, no field computed. */
function plannableShapes(
  shapes: readonly TotalsShape[],
  types: Map<string, RecordTypeDef>,
): Shape[] {
  const out: Shape[] = [];
  for (const s of shapes) {
    if ('unplannable' in s) continue;
    const type = types.get(s.typeId);
    if (!type || grainOf(s.dateField, type) === null) continue;
    const dims = sortedUnique(s.dims);
    const measures = sortedUnique(s.measures);
    if (dims.length > TOTALS_MAX_DIMS || measures.length > TOTALS_MAX_MEASURES) continue;
    const fields = [...dims, ...measures, ...(s.dateField === null ? [] : [s.dateField])];
    if (!fields.every((ref) => mayBeStored(type, ref))) continue;
    out.push({ typeId: s.typeId, dateField: s.dateField, dims, measures });
  }
  return out;
}

/** Step 2: per type, how many reading roles need each scope field. */
function scopeNeeds(
  roles: readonly PlanRole[],
  types: Map<string, RecordTypeDef>,
): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const [typeId, type] of types) {
    const counts = new Map<string, number>();
    for (const role of roles) {
      const rule = Object.hasOwn(role.rules, typeId) ? role.rules[typeId] : undefined;
      const fields = scopeFieldsOf(rule?.read, type);
      if (fields === 'unmappable') continue;
      for (const f of fields) counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    out.set(typeId, counts);
  }
  return out;
}

/** Step 3: shapes of one type and date field merged, fewest dims first, then by their JSON. */
function groupsOf(shapes: Shape[]): Group[] {
  const keyed = shapes.map((s) => ({ s, key: canonicalJson(s) }));
  keyed.sort((a, b) => a.s.dims.length - b.s.dims.length || byText(a.key, b.key));
  const byPart = new Map<string, Group[]>();
  const all: Group[] = [];
  for (const { s } of keyed) {
    const part = canonicalJson([s.typeId, s.dateField]);
    const groups = byPart.get(part) ?? [];
    byPart.set(part, groups);
    const fits = (g: Group) =>
      new Set([...g.dims, ...s.dims]).size <= TOTALS_MAX_DIMS &&
      new Set([...g.measures, ...s.measures]).size <= TOTALS_MAX_MEASURES;
    const group = groups.find(fits);
    if (group) {
      for (const d of s.dims) group.dims.add(d);
      for (const m of s.measures) group.measures.add(m);
      group.shapes += 1;
      continue;
    }
    const created: Group = {
      typeId: s.typeId,
      dateField: s.dateField,
      dims: new Set(s.dims),
      measures: new Set(s.measures),
      shapes: 1,
    };
    groups.push(created);
    all.push(created);
  }
  return all;
}

/** Step 4: the scope fields of the reading roles, most needed first, then by id, while room. */
function addScopeDims(group: Group, needs: Map<string, number> | undefined): void {
  const fields = [...(needs ?? new Map<string, number>())].sort(
    ([a, na], [b, nb]) => nb - na || byText(a, b),
  );
  for (const [field] of fields) {
    if (group.dims.has(field)) continue;
    if (group.dims.size >= TOTALS_MAX_DIMS) break;
    group.dims.add(field);
  }
}

/**
 * Design 2.17: the rollups to keep, to create and to mark unneeded. Only shapes of `types` are
 * planned; roles count for a type when `scopeFieldsOf` maps their read rule. `create` never holds
 * two definitions with one hash, nor a definition an existing rollup has (active, or the last one
 * made of it was switched off for `no_saving` or by staff, or failed on bad data); staff rollups
 * are never unneeded.
 */
export function planRollups(input: PlanInput): PlanResult {
  const types = typesById(input.types);
  const needs = scopeNeeds(input.roles, types);
  const groups = groupsOf(plannableShapes(input.shapes, types));

  // Steps 4 and 6, then the merge of step 5: one candidate per definition hash.
  const byHash = new Map<string, Candidate>();
  for (const g of groups) {
    addScopeDims(g, needs.get(g.typeId));
    const type = types.get(g.typeId) as RecordTypeDef;
    const definition = {
      typeId: g.typeId,
      dateField: g.dateField,
      grain: grainOf(g.dateField, type) as RollupDef['grain'],
      dims: sortedUnique([...g.dims]),
      measures: sortedUnique([...g.measures]),
    };
    const hash = defHash(definition, type);
    const before = byHash.get(hash);
    if (before) {
      before.shapes += g.shapes;
      continue;
    }
    byHash.set(hash, {
      def: { ...definition, defHash: hash },
      shapes: g.shapes,
      key: canonicalJson(definition),
    });
  }

  // Step 7, first half: definitions an existing rollup already has or must not get again. Of the
  // switched-off rollups of a definition the one made last decides (ids are in the order of their
  // making): a rollup staff switched off and then on again keeps its old row until its data is
  // deleted, and that row must not hold the definition off for good once the newer one goes away.
  const active = new Map<string, string[]>();
  const lastOff = new Map<string, ExistingRollup>();
  for (const r of input.existing) {
    if (ACTIVE.has(r.state)) active.set(r.defHash, [...(active.get(r.defHash) ?? []), r.id]);
    else {
      const before = lastOff.get(r.defHash);
      if (!before || byText(before.id, r.id) < 0) lastOff.set(r.defHash, r);
    }
  }
  const refused = new Set<string>();
  for (const [hash, r] of lastOff) {
    if (r.state === 'disabled' && FINAL_REASONS.has(r.reason ?? '')) refused.add(hash);
    // The same definition would fail on the same data every day; staff can rebuild it.
    else if (r.state === 'failed' && r.reason === 'data') refused.add(hash);
  }

  // Step 5: the most used definitions first, within the limits per type and per tenant.
  const ranked = [...byHash.values()]
    .filter((c) => active.has(c.def.defHash) || !refused.has(c.def.defHash))
    .sort((a, b) => b.shapes - a.shapes || byText(a.key, b.key));
  const perType = new Map<string, number>();
  const chosen: Candidate[] = [];
  for (const c of ranked) {
    if (chosen.length >= TOTALS_ROLLUPS_PER_TENANT) break;
    const n = perType.get(c.def.typeId) ?? 0;
    if (n >= TOTALS_ROLLUPS_PER_TYPE) continue;
    perType.set(c.def.typeId, n + 1);
    chosen.push(c);
  }

  // Step 7: the diff by definition hash.
  const keep = new Set<string>();
  const create: PlannedRollup[] = [];
  for (const c of chosen) {
    const ids = active.get(c.def.defHash);
    if (ids) for (const id of ids) keep.add(id);
    else create.push(c.def);
  }
  const unneeded = new Set<string>();
  for (const r of input.existing) {
    if (r.source === 'plan' && ACTIVE.has(r.state) && !keep.has(r.id)) unneeded.add(r.id);
  }
  return {
    keep: [...keep].sort(byText),
    create,
    unneeded: [...unneeded].sort(byText),
  };
}
