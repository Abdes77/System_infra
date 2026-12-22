// The policy of a `full` preview (configuration.md §8.4): what the previewer's draft roles allow
// within what their live roles allow, so a role, a tag or a field that somebody changed in the
// draft never opens more than the published configuration does. The publish check judges the same
// roles before they are made live (`delegation-check.ts`). Pure and browser-safe; no argument is
// changed.
import { intersectPolicies, namedRule, RULE_ACTIONS } from '@erp/permissions';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type FieldDef,
  formulaReadsHidden,
  type RecordTypeDef,
  type SchemaView,
  type TypePolicy,
} from '@erp/records/model';
import { conditionFields } from './format/refs.ts';

/** A policy and the schema of the stack its roles were expanded and built on. */
export interface PolicyOnSchema {
  policy: AccessPolicy;
  schema: SchemaView;
}

/** What a stored value of a field is read from and what the store itself may put there. */
const meaningOf = (f: FieldDef): string =>
  JSON.stringify([
    f.type,
    f.column ?? null,
    f.targetTypeId ?? null,
    f.computed ?? null,
    f.defaultValue ?? null,
    f.autoNumber ?? null,
    f.orgUnitDefault ?? null,
  ]);

/** By what the store gives a field its value, whoever saves (with its type, which the value must
 * fit); '' for a field it gives none. */
const givenOf = (f: FieldDef | undefined): string => {
  const by = [f?.computed, f?.defaultValue, f?.autoNumber, f?.orgUnitDefault];
  return by.some((x) => x !== undefined && x !== null)
    ? JSON.stringify([f?.type, ...by.map((x) => x ?? null)])
    : '';
};

/**
 * Whether a default formula of a type reads the same fields on both sides: a formula names the
 * fields of its own record by key (the only ones a default may read), and a draft may give a key
 * to another field.
 */
function readsSame(formula: string, was: RecordTypeDef, now: RecordTypeDef): boolean {
  const words = new Set(formula.match(/\w+/g));
  const named = (type: RecordTypeDef): string[] =>
    type.fields
      .filter((f) => words.has(f.key))
      .map((f) => `${f.key} ${f.id} ${f.type}`)
      .sort();
  return JSON.stringify(named(was)) === JSON.stringify(named(now));
}

const DENY: AccessRule = { allow: false };

const fieldIn = (type: RecordTypeDef, id: string): FieldDef | undefined =>
  type.fields.find((f) => f.id === id);

const sameStorage = (a: RecordTypeDef, b: RecordTypeDef): boolean =>
  a.storage === b.storage && a.table === b.table;

/** Whether every type and field of `was` is in `now` with its key and its meaning. */
function schemaKept(was: SchemaView, now: SchemaView): boolean {
  const types = new Map(now.types.map((t) => [t.id, t]));
  return was.types.every((t) => {
    const after = types.get(t.id);
    if (after === undefined || after.key !== t.key || !sameStorage(t, after)) return false;
    return t.fields.every((f) => {
      const g = fieldIn(after, f.id);
      return g !== undefined && g.key === f.key && meaningOf(g) === meaningOf(f);
    });
  });
}

/** The custom fields a rule decides by: those of its conditions (no system field) and its link fields. */
function fieldsOf(rule: AccessRule): string[] {
  const out = rule.when === undefined ? [] : conditionFields(rule.when);
  for (const branch of rule.via ?? []) {
    out.push(branch.field, ...(branch.when === undefined ? [] : conditionFields(branch.when)));
  }
  return out;
}

/** The type policy with each of its rules, named ones included, passed through `rule`. */
function withRules(entry: TypePolicy, rule: (r: AccessRule) => AccessRule): TypePolicy {
  const out: TypePolicy = { ...entry };
  for (const action of RULE_ACTIONS) out[action] = rule(entry[action]);
  if (entry.actions !== undefined) {
    out.actions = Object.fromEntries(
      Object.entries(entry.actions).map(([key, r]) => [key, rule(r)]),
    );
  }
  return out;
}

/**
 * The published policy as it holds on the draft's schema. A draft may carry what no publish
 * accepts (§4.5: permanent things changed), and the store reads through the draft's schema, so:
 * - a type of another storage or table than the published one is no type the policy knows;
 * - a field the published schema has on another type, and a field of a typed table that reads a
 *   column the published field of that id and type does not have, is hidden: it could show what a
 *   hidden field holds;
 * - a rule that decides by a field whose meaning the draft changed (or that it removed) allows
 *   nothing; one that reads a computed field stands only while the whole published schema does;
 * - the store fills a field the user may not write by its default, number or formula, which here
 *   the previewer may have written: where the draft gives such a field another one (or one that
 *   reads other fields under the same keys, or drops the field it filled), `create` is refused,
 *   and `update` too when it is a formula (a field the published schema computes is nobody's to
 *   write, so its formula may change).
 */
function onDraftSchema(
  policy: AccessPolicy,
  published: SchemaView,
  draft: SchemaView,
): AccessPolicy {
  const before = new Map(published.types.map((t) => [t.id, t]));
  const after = new Map(draft.types.map((t) => [t.id, t]));
  const ownerOf = new Map(published.types.flatMap((t) => t.fields.map((f) => [f.id, t.id])));
  let kept: boolean | undefined;
  const allKept = (): boolean => {
    kept ??= schemaKept(published, draft);
    return kept;
  };
  const types: Record<string, TypePolicy> = {};
  for (const [typeId, entry] of Object.entries(policy.types)) {
    const [was, now] = [before.get(typeId), after.get(typeId)];
    if (was === undefined || now === undefined || !sameStorage(was, now)) continue;
    const hidden = new Set(entry.hidden);
    const readonly = new Set(entry.readonly);
    const refused = new Set<'create' | 'update'>();
    for (const field of now.fields) {
      const old = fieldIn(was, field.id);
      const moved = old === undefined && ownerOf.has(field.id);
      const otherColumn =
        now.storage === 'table' &&
        field.column !== undefined &&
        (old?.column !== field.column || old.type !== field.type);
      if (moved || otherColumn) hidden.add(field.id);
      const locked = hidden.has(field.id) || readonly.has(field.id);
      const live = otherColumn ? undefined : old;
      if (!locked || live?.computed !== undefined) continue;
      const formula = field.defaultValue?.formula;
      const same = formula === undefined || readsSame(formula, was, now);
      if (givenOf(field) === givenOf(live) && same) continue;
      refused.add('create');
      if (field.computed !== undefined) refused.add('update');
    }
    for (const field of was.fields) {
      const locked = hidden.has(field.id) || readonly.has(field.id);
      if (!locked || field.computed !== undefined || givenOf(field) === '') continue;
      if (fieldIn(now, field.id) === undefined) refused.add('create');
    }
    const stands = (rule: AccessRule): boolean =>
      fieldsOf(rule).every((id) => {
        const [a, b] = [fieldIn(was, id), fieldIn(now, id)];
        if (a === undefined || b === undefined || meaningOf(a) !== meaningOf(b)) return false;
        return a.computed === undefined || allKept();
      });
    types[typeId] = {
      ...withRules(entry, (r) => (r.allow === true && stands(r) ? r : { allow: false })),
      hidden: [...hidden].sort(),
    };
    for (const action of refused) (types[typeId] as TypePolicy)[action] = { ...DENY };
  }
  return { types };
}

/**
 * `limit` without the saves that would copy what it hides into a field that `live` (the published
 * policy on its own schema) does not: a computed field of the draft that reads a hidden field is
 * hidden here, but the store keeps its value on the record, where a request without a preview, or
 * a later draft in which the field is a plain one, shows it. So `create` and `update` are refused;
 * for a number that is dated by or counted per a hidden field `create`, which gives it.
 */
function withoutHiddenCopies(
  limit: AccessPolicy,
  live: AccessPolicy,
  draft: SchemaView,
): AccessPolicy {
  const types = { ...limit.types };
  for (const type of draft.types) {
    const entry = types[type.id];
    if (entry === undefined) continue;
    const known = new Set(live.types[type.id]?.hidden);
    const newly = new Set(entry.hidden.filter((id) => !known.has(id)));
    const copies = type.fields.filter((f) => newly.has(f.id));
    const computed = copies.some((f) => f.computed !== undefined);
    if (!computed && !copies.some((f) => f.autoNumber !== undefined)) continue;
    types[type.id] = {
      ...entry,
      create: { ...DENY },
      ...(computed ? { update: { ...DENY } } : {}),
    };
  }
  return { types };
}

/**
 * `limit` without `create` and `update` on a type whose draft has a rule (`rules`, a check the
 * store makes on every save, as the system) that reads what `limit` hides, unless it is a
 * published rule on an unchanged schema: whether a save passes such a rule tells what the hidden
 * field holds, and the previewer may choose the rule.
 */
function withoutAskingRules(
  limit: AccessPolicy,
  published: SchemaView,
  draft: SchemaView,
): AccessPolicy {
  const live = new Map(
    published.types.flatMap((t) => (t.rules ?? []).map((r) => [`${t.id} ${r.id}`, r.check])),
  );
  const readsHidden = formulaReadsHidden(limit, draft);
  let kept: boolean | undefined;
  const types = { ...limit.types };
  for (const type of draft.types) {
    const entry = types[type.id];
    if (entry === undefined || (!entry.create.allow && !entry.update.allow)) continue;
    const asks = (type.rules ?? []).some((rule) => {
      if (!readsHidden(type.id, 'rule', rule.id)) return false;
      if (live.get(`${type.id} ${rule.id}`) !== rule.check) return true;
      kept ??= schemaKept(published, draft);
      return !kept;
    });
    if (asks) types[type.id] = { ...entry, create: { ...DENY }, update: { ...DENY } };
  }
  return { types };
}

/**
 * `out` with every rule that is the same on both sides kept as it is. The join of
 * `intersectPolicies` carries no link rule and doubles a condition, which is right for two
 * different roles and would take from a previewer what the draft does not change. A link rule
 * reads its target type by the result's own policy, so it still admits only what both sides admit.
 */
function keepEqual(out: AccessPolicy, a: AccessPolicy, b: AccessPolicy): AccessPolicy {
  const types: Record<string, TypePolicy> = {};
  for (const [typeId, entry] of Object.entries(out.types)) {
    const [pa, pb] = [a.types[typeId], b.types[typeId]];
    if (pa === undefined || pb === undefined) continue;
    const rule = (joined: AccessRule, x: AccessRule, y: AccessRule): AccessRule =>
      JSON.stringify(x) === JSON.stringify(y) ? structuredClone(x) : joined;
    const kept: TypePolicy = { ...entry };
    for (const action of RULE_ACTIONS) kept[action] = rule(entry[action], pa[action], pb[action]);
    if (entry.actions !== undefined) {
      kept.actions = Object.fromEntries(
        Object.entries(entry.actions).map(([key, joined]) => [
          key,
          rule(joined, namedRule(pa, key), namedRule(pb, key)),
        ]),
      );
    }
    types[typeId] = kept;
  }
  return { types };
}

/**
 * configuration.md §8.4: the previewer's policy on the draft, limited by the one their published
 * roles give. `published.policy` is made effective on its own schema (what a live reader does not
 * see stays unseen, computed fields included) and on the draft's (a computed field of the draft
 * over a hidden one is hidden before any draft condition that reads it is judged), then the two
 * are intersected. `published.schema` holds the record types only the draft has that
 * `published.policy` knows (`newRecordTypes`), as the draft defines them but without their
 * `rules`, which are no live ones.
 */
export function limitedPolicy(draft: PolicyOnSchema, published: PolicyOnSchema): AccessPolicy {
  const live = effectivePolicy(published.policy, published.schema);
  const fitted = onDraftSchema(live, published.schema, draft.schema);
  const shown = withoutHiddenCopies(effectivePolicy(fitted, draft.schema), live, draft.schema);
  const limit = withoutAskingRules(shown, published.schema, draft.schema);
  return keepEqual(intersectPolicies(draft.policy, limit), draft.policy, limit);
}
