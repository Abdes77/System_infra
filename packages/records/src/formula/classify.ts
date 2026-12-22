// `effectivePolicy`: hidden is inherited, at one point (docs/design/part-07.md 2.25;
// docs/contracts/permissions.md §3.10). A computed field shows nothing its reader may not see:
// it is hidden for a policy when one of its inputs is hidden for it, directly, through another
// computed field or through a relation (a `via` path or a rollup) whose target field is hidden
// or whose target type the policy may not read. Every computed field is read-only for everyone.
// A field whose number pattern is dated by, or counted per, a hidden field (`autoNumber.dateFieldId`,
// `perFieldId`) is hidden in the same way, since the number shows parts of that value.
// `createRecordStore` applies it to the policy it is given, so every read, filter, sort, total,
// export, search and history call sees the same result. Row conditions (`read.when`) of the
// records a formula reads are never inherited (decision 017): only type-level and field-level
// rules are. Safe for the browser: it reads the cached plans of `plansOf`.
import type { Node, Plan } from '@erp/formula';
import { type AccessPolicy, type SchemaView, SYSTEM_FIELDS, type TypePolicy } from '../contract.ts';
import { plansOf } from './plans.ts';

/** What a planned formula reads: field ids (on any type) and the other record types it reaches. */
interface Reads {
  fields: Set<string>;
  types: Set<string>;
  /** The plan holds a node this walk does not know: treated like a formula that does not plan. */
  opaque: boolean;
}

/** Plans are cached per schema content (`plansOf`), and a target type comes from that content. */
const readsCache = new WeakMap<Plan, Reads>();

function readsOf(plan: Plan, targetOf: ReadonlyMap<string, string | undefined>): Reads {
  const known = readsCache.get(plan);
  if (known !== undefined) return known;
  const out: Reads = { fields: new Set(plan.deps), types: new Set(), opaque: false };
  const stack: Node[] = [plan.ast];
  while (stack.length > 0) {
    const node = stack.pop() as Node;
    switch (node.k) {
      case 'field':
        // Each reference field walked is read, and the type it leads to is reached.
        for (const ref of node.via ?? []) {
          out.fields.add(ref);
          const target = targetOf.get(ref);
          if (target === undefined) out.opaque = true;
          else out.types.add(target);
        }
        out.fields.add(node.id);
        break;
      case 'rollup':
        out.types.add(node.typeId);
        out.fields.add(node.fieldId);
        if (node.measure !== undefined) out.fields.add(node.measure);
        if (node.where !== undefined) stack.push(node.where);
        break;
      case 'var':
        if (node.fieldId !== undefined) out.fields.add(node.fieldId);
        break;
      case 'option':
        out.fields.add(node.fieldId);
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
      case 'num':
      case 'text':
      case 'bool':
      case 'blank':
        break;
      default:
        out.opaque = true;
    }
  }
  readsCache.set(plan, out);
  return out;
}

const idsOf = (list: unknown): string[] =>
  Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];

/** `list` followed by the entries of `more` it does not have yet, each once. */
function withAdded(list: unknown, more: Iterable<string>): string[] {
  const out = Array.isArray(list) ? [...(list as string[])] : [];
  const seen = new Set(idsOf(list));
  for (const id of more) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * The fields a number pattern reads (records.md §3.1): the `dateFieldId` its date parts come from
 * and the `perFieldId` whose value scopes its counter. Their values show through the number (the
 * year, month or day of the date; where the counter restarts), so a field whose `autoNumber` names
 * a hidden one is hidden with it (permissions.md §3.10).
 */
function numberReads(field: SchemaView['types'][number]['fields'][number]): string[] {
  const auto = field.autoNumber;
  if (typeof auto !== 'object' || auto === null) return [];
  return [auto.dateFieldId, auto.perFieldId].filter((id): id is string => typeof id === 'string');
}

/** What a formula that does not plan reads: unknown, so hidden from a policy that hides anything. */
const UNPLANNED: Reads = { fields: new Set(), types: new Set(), opaque: true };

/** What `effectivePolicy` and `formulaReadsHidden` know of a policy over a schema. */
interface Visibility {
  ownerOf: ReadonlyMap<string, string>;
  targetOf: ReadonlyMap<string, string | undefined>;
  entryOf: (typeId: string) => TypePolicy | undefined;
  /** The hidden fields of a type policy, as a set that `effectivePolicy` adds to. */
  hiddenOf: (entry: TypePolicy) => Set<string>;
  /** Whether what a planned formula reads holds something the policy does not show. */
  readsHidden: (reads: Reads) => boolean;
}

function visibilityOf(policy: AccessPolicy, types: SchemaView['types']): Visibility {
  const ownerOf = new Map<string, string>();
  const targetOf = new Map<string, string | undefined>();
  for (const type of types) {
    for (const field of type.fields) {
      if (ownerOf.has(field.id)) continue;
      ownerOf.set(field.id, type.id);
      targetOf.set(field.id, field.targetTypeId);
    }
  }
  /** `P` of a type, as the store resolves it. */
  const entryOf = (typeId: string): TypePolicy | undefined =>
    (Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : undefined) ?? policy.all;
  const readable = (entry: TypePolicy | undefined): entry is TypePolicy =>
    entry?.read?.allow === true;

  // The hidden fields of each type policy, growing as computed fields join them. `all` is one
  // entry shared by every type without its own; field ids are unique in a schema.
  const hiddenSets = new Map<TypePolicy, Set<string>>();
  const hiddenOf = (entry: TypePolicy): Set<string> => {
    let set = hiddenSets.get(entry);
    if (set === undefined) {
      set = new Set(idsOf(entry.hidden));
      hiddenSets.set(entry, set);
    }
    return set;
  };
  /**
   * A field the policy does not show: unknown, of a type it may not read, or hidden. A system
   * field (`created_at`, `owner`, ...; its `SYSTEM_FIELDS` name is its id) is never in `H`
   * (§3.4 counts custom fields only); the type it is read on is in `Reads.types` when it is
   * reached through a relation, and is the formula's own type otherwise.
   */
  const hiddenAt = (fieldId: string): boolean => {
    const typeId = ownerOf.get(fieldId);
    if (typeId === undefined) return !Object.hasOwn(SYSTEM_FIELDS, fieldId);
    const entry = entryOf(typeId);
    return !readable(entry) || hiddenOf(entry).has(fieldId);
  };
  // Whether the policy hides any field of the schema: a formula that does not plan cannot be
  // classified, so it is hidden from such a policy. Read once, before any computed field joins.
  const hidesSomething = types.some((t) => {
    const entry = entryOf(t.id);
    if (!readable(entry)) return true;
    const set = hiddenOf(entry);
    return t.fields.some((f) => set.has(f.id));
  });
  const readsHidden = (reads: Reads): boolean => {
    if (reads.opaque) return hidesSomething;
    for (const typeId of reads.types) if (!readable(entryOf(typeId))) return true;
    for (const fieldId of reads.fields) if (hiddenAt(fieldId)) return true;
    return false;
  };
  return { ownerOf, targetOf, entryOf, hiddenOf, readsHidden };
}

/** The formula texts of a record type besides its computed fields (`formulaReadsHidden`). */
export type FormulaPlace = 'default' | 'showWhen' | 'rule';

/**
 * configuration.md §5.8 (step T07DS15): whether the default (`default`) or show-when condition
 * (`showWhen`) of field `id`, or the rule `id` (`rule`), of record type `typeId` reads a field that
 * `policy` hides or a type it may not read, by the same walk as `effectivePolicy`. Give it the
 * effective policy, so that a computed field hidden in turn counts as hidden. A formula that does
 * not plan is treated as `effectivePolicy` treats one: hidden from a policy that hides some field
 * of the schema or may not read some type of it. Pure; safe for the browser (cached plans).
 */
export function formulaReadsHidden(
  policy: AccessPolicy,
  schema: SchemaView,
): (typeId: string, place: FormulaPlace, id: string) => boolean {
  const seen = visibilityOf(policy, schema.types);
  // Planned on the first question only: `resolveConfig` asks for this whenever a stack has a
  // formula or a number pattern that names a field, and a stack whose only such settings are
  // number patterns asks no question, so it does no formula work (T07D close).
  let plans: ReturnType<typeof plansOf> | undefined;
  return (typeId, place, id) => {
    plans ??= plansOf(schema);
    const typePlans = plans.types.get(typeId);
    const plan =
      place === 'rule'
        ? typePlans?.rules.find((r) => r.id === id)?.plan
        : (place === 'default' ? typePlans?.defaults : typePlans?.showWhen)?.get(id);
    return seen.readsHidden(plan === undefined ? UNPLANNED : readsOf(plan, seen.targetOf));
  };
}

/**
 * The policy as the record store applies it (permissions.md §3.10): for every type policy (the
 * entries of `types` and `all`) every computed field that reads a hidden field, and every field
 * whose `autoNumber` names a hidden field as `dateFieldId` or `perFieldId`, joins `hidden`,
 * and every computed field joins `readonly`. A new object; `policy` is not changed; applying it
 * twice gives the same result. It only ever adds to `hidden` and `readonly`, so it never widens a
 * policy. A computed field whose formula does not plan is hidden from every policy that hides
 * some field of the schema (or may not read some type of it).
 */
export function effectivePolicy(policy: AccessPolicy, schema: SchemaView): AccessPolicy {
  const types = schema.types;
  const hasComputed = types.some((t) => t.fields.some((f) => f.computed !== undefined));
  const hasNumberReads = types.some((t) => t.fields.some((f) => numberReads(f).length > 0));
  if (!hasComputed && !hasNumberReads) return { ...policy, types: { ...policy.types } };

  const { ownerOf, hiddenOf, entryOf, readsHidden, targetOf } = visibilityOf(policy, types);
  // A schema whose only reads are number patterns needs no plan.
  const plans = hasComputed ? plansOf(schema) : undefined;

  // A fixpoint: a computed field over a hidden computed field (on any type) is hidden in turn.
  const added = new Map<TypePolicy, string[]>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const type of types) {
      const entry = entryOf(type.id);
      if (entry === undefined) continue;
      const set = hiddenOf(entry);
      const typePlans = plans?.types.get(type.id);
      for (const field of type.fields) {
        if (set.has(field.id) || ownerOf.get(field.id) !== type.id) continue;
        let hide: boolean;
        if (field.computed !== undefined) {
          const planned = typePlans?.computed.get(field.id);
          hide = readsHidden(planned === undefined ? UNPLANNED : readsOf(planned.plan, targetOf));
        } else {
          // A number pattern dated by, or counted per, a hidden field of its own type (T07D
          // close): the store reads both on the record's own values, so an id of another type,
          // or of no field, never reaches the number (it is dated by creation).
          const named = numberReads(field).filter((id) => ownerOf.get(id) === type.id);
          hide =
            named.length > 0 &&
            readsHidden({ fields: new Set(named), types: new Set(), opaque: false });
        }
        if (!hide) continue;
        set.add(field.id);
        const list = added.get(entry) ?? [];
        list.push(field.id);
        added.set(entry, list);
        changed = true;
      }
    }
  }

  const computedOf = (typeIds: readonly string[]): string[] => {
    const out: string[] = [];
    for (const typeId of typeIds) {
      const type = types.find((t) => t.id === typeId);
      for (const field of type?.fields ?? []) if (field.computed !== undefined) out.push(field.id);
    }
    return out;
  };
  const extend = (entry: TypePolicy, readonly: string[]): TypePolicy => ({
    ...entry,
    hidden: withAdded(entry.hidden, added.get(entry) ?? []),
    readonly: withAdded(entry.readonly, readonly),
  });

  const out: AccessPolicy = {
    ...policy,
    types: Object.fromEntries(
      Object.entries(policy.types).map(([typeId, entry]) => [
        typeId,
        extend(entry, computedOf([typeId])),
      ]),
    ),
  };
  if (policy.all !== undefined) {
    out.all = extend(policy.all, computedOf(types.map((t) => t.id)));
  }
  return out;
}
