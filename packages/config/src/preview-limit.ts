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
 *   nothing; one that reads a computed field stands only while the whole published schema does.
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
    for (const field of now.fields) {
      const old = fieldIn(was, field.id);
      const moved = old === undefined && ownerOf.has(field.id);
      const otherColumn =
        now.storage === 'table' &&
        field.column !== undefined &&
        (old?.column !== field.column || old.type !== field.type);
      if (moved || otherColumn) hidden.add(field.id);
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
 * `published.policy` knows (`newRecordTypes`), as the draft defines them.
 */
export function limitedPolicy(draft: PolicyOnSchema, published: PolicyOnSchema): AccessPolicy {
  const live = effectivePolicy(published.policy, published.schema);
  const limit = effectivePolicy(onDraftSchema(live, published.schema, draft.schema), draft.schema);
  return keepEqual(intersectPolicies(draft.policy, limit), draft.policy, limit);
}
