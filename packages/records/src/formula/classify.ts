// `effectivePolicy`: hidden is inherited, at one point (docs/design/part-07.md 2.25;
// docs/contracts/permissions.md §3.10). A computed field shows nothing its reader may not see:
// it is hidden for a policy when one of its inputs is hidden for it, directly, through another
// computed field or through a relation (a `via` path or a rollup) whose target field is hidden
// or whose target type the policy may not read. Every computed field is read-only for everyone.
// A field whose number pattern is dated by, or counted per, a hidden field (`autoNumber.dateFieldId`,
// `perFieldId`) is hidden in the same way, since the number shows parts of that value. So is a field
// whose default (`defaultValue`) reads a hidden field: a new record starts with a copy of it.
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

/** The checked formula at a place of a record type (`FormulaPlace`); undefined for one that does not plan. */
function planAt(
  plans: ReturnType<typeof plansOf>,
  typeId: string,
  place: FormulaPlace,
  id: string,
): Plan | undefined {
  const typePlans = plans.types.get(typeId);
  if (place === 'rule') return typePlans?.rules.find((r) => r.id === id)?.plan;
  return (place === 'default' ? typePlans?.defaults : typePlans?.showWhen)?.get(id);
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
    const plan = planAt(plans, typeId, place, id);
    return seen.readsHidden(plan === undefined ? UNPLANNED : readsOf(plan, seen.targetOf));
  };
}

/**
 * The policy as the record store applies it (permissions.md §3.10): for every type policy (the
 * entries of `types` and `all`) every computed field that reads a hidden field, every field whose
 * default reads one, and every field whose `autoNumber` names a hidden field as `dateFieldId` or
 * `perFieldId`, joins `hidden`, and every computed field joins `readonly`. A new object; `policy` is not changed; applying it
 * twice gives the same result. It only ever adds to `hidden` and `readonly`, so it never widens a
 * policy. A computed field or a default whose formula does not plan is hidden from every policy that hides
 * some field of the schema (or may not read some type of it). The other members of a type policy,
 * its named actions (`actions`, design part 12, 2.14) included, are kept as they are.
 */
export function effectivePolicy(policy: AccessPolicy, schema: SchemaView): AccessPolicy {
  const types = schema.types;
  const hasComputed = types.some((t) => t.fields.some((f) => f.computed !== undefined));
  const hasNumberReads = types.some((t) => t.fields.some((f) => numberReads(f).length > 0));
  const hasDefaults = types.some((t) => t.fields.some((f) => f.defaultValue !== undefined));
  if (!hasComputed && !hasNumberReads && !hasDefaults)
    return { ...policy, types: { ...policy.types } };

  const { ownerOf, hiddenOf, entryOf, readsHidden, targetOf } = visibilityOf(policy, types);
  // A schema whose only reads are number patterns needs no plan.
  const plans = hasComputed || hasDefaults ? plansOf(schema) : undefined;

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
        const reading = (plan: Plan | undefined): boolean =>
          readsHidden(plan === undefined ? UNPLANNED : readsOf(plan, targetOf));
        let hide: boolean;
        if (field.computed !== undefined) {
          hide = reading(typePlans?.computed.get(field.id)?.plan);
        } else if (field.defaultValue !== undefined && reading(typePlans?.defaults.get(field.id))) {
          hide = true;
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

/** The computed tags of a schema, per plans object: the plans are cached per schema content. */
const tagsCache = new WeakMap<object, ReadonlyMap<string, string[]>>();

/**
 * configuration.md §3.6 (docs/design/part-12.md 2.12): the schema with every computed field
 * carrying its effective tags: its own plus the effective tags of every field its formula reads,
 * on its own record, through a `via` path (each reference walked and the field reached), in a
 * rollup (the reference walked back, the measure and the fields of its condition) and through
 * other computed fields at any depth (a fixpoint). A computed field whose formula does not plan
 * (or reads something this walk does not know) carries every tag used in the schema: fail
 * closed, as `effectivePolicy` treats it. Tags are sorted ascending, each once; a field without
 * any has no `tags`. Plain fields keep their own tags. A schema in which no field has a tag, or
 * without a computed field, is returned as it is, without planning. Pure; safe for the browser.
 */
export function withComputedTags(schema: SchemaView): SchemaView {
  const every = new Set<string>();
  let hasComputed = false;
  for (const type of schema.types) {
    for (const field of type.fields) {
      for (const tag of field.tags ?? []) every.add(tag);
      if (field.computed !== undefined) hasComputed = true;
    }
  }
  if (every.size === 0 || !hasComputed) return schema;

  const plans = plansOf(schema);
  let computedTags = tagsCache.get(plans);
  if (computedTags === undefined) {
    computedTags = computeTags(schema, plans, [...every].sort());
    tagsCache.set(plans, computedTags);
  }
  const known = computedTags;
  return {
    ...schema,
    types: schema.types.map((type) => ({
      ...type,
      fields: type.fields.map((field) => {
        if (field.computed === undefined) return field;
        const { tags: _own, ...rest } = field;
        const tags = known.get(field.id);
        return tags === undefined || tags.length === 0 ? rest : { ...rest, tags: [...tags] };
      }),
    })),
  };
}

/** The effective tags of every computed field (by id), sorted; `every` is all tags, sorted. */
function computeTags(
  schema: SchemaView,
  plans: ReturnType<typeof plansOf>,
  every: readonly string[],
): ReadonlyMap<string, string[]> {
  const targetOf = new Map<string, string | undefined>();
  const tagsOf = new Map<string, Set<string>>();
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (targetOf.has(field.id)) continue;
      targetOf.set(field.id, field.targetTypeId);
      tagsOf.set(field.id, new Set(field.tags ?? []));
    }
  }
  // What each computed field reads: the field ids, or every tag when the formula cannot be read.
  const inputs: { id: string; own: Set<string>; reads: string[] }[] = [];
  for (const type of schema.types) {
    const typePlans = plans.types.get(type.id);
    for (const field of type.fields) {
      if (field.computed === undefined) continue;
      const own = tagsOf.get(field.id) as Set<string>;
      const planned = typePlans?.computed.get(field.id);
      const reads = planned === undefined ? UNPLANNED : readsOf(planned.plan, targetOf);
      if (reads.opaque) for (const tag of every) own.add(tag);
      else inputs.push({ id: field.id, own, reads: [...reads.fields] });
    }
  }
  // A fixpoint: a computed field over a computed field takes the tags that one gained.
  let changed = true;
  while (changed) {
    changed = false;
    for (const input of inputs) {
      const before = input.own.size;
      for (const id of input.reads) {
        if (id === input.id) continue;
        for (const tag of tagsOf.get(id) ?? []) input.own.add(tag);
      }
      if (input.own.size !== before) changed = true;
    }
  }
  const out = new Map<string, string[]>();
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (field.computed === undefined) continue;
      out.set(field.id, [...(tagsOf.get(field.id) ?? [])].sort());
    }
  }
  return out;
}

/** A field as far as its values depend on the configuration, and what its formula reads. */
interface FieldValueOf {
  text: string;
  reads: Reads;
}

const NOTHING_READ: Reads = { fields: new Set(), types: new Set(), opaque: false };

/** A `legalEntity` field that `create` fills with the default entity (`store/entity-values.ts`). */
const takesEntity = (field: SchemaView['types'][number]['fields'][number]): boolean =>
  field.type === 'legalEntity' && field.required === true && field.defaultValue === undefined;

/** `defaults`: what fills the field of a new record that names no value counts as well. */
function fieldValuesOf(schema: SchemaView, defaults: boolean): Map<string, FieldValueOf> {
  const hasFormula = schema.types.some((t) =>
    t.fields.some((f) => f.computed !== undefined || (defaults && f.defaultValue !== undefined)),
  );
  const plans = hasFormula ? plansOf(schema) : undefined;
  const targetOf = new Map<string, string | undefined>();
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (!targetOf.has(field.id)) targetOf.set(field.id, field.targetTypeId);
    }
  }
  const out = new Map<string, FieldValueOf>();
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (out.has(field.id)) continue;
      const { computed, autoNumber, targetTypeId } = field;
      // The formula as checked names fields by id: another field under the same key shows there.
      const typePlans = plans?.types.get(type.id);
      const plan = computed ? typePlans?.computed.get(field.id)?.plan : undefined;
      const first = defaults && field.defaultValue ? typePlans?.defaults.get(field.id) : undefined;
      const filled = defaults
        ? [
            field.defaultValue?.formula ?? null,
            first?.ast ?? null,
            field.orgUnitDefault ?? null,
            takesEntity(field),
          ]
        : [];
      out.set(field.id, {
        text: JSON.stringify([
          type.id,
          field.type,
          computed?.formula ?? null,
          plan?.ast ?? null,
          autoNumber ?? null,
          targetTypeId ?? null,
          ...filled,
        ]),
        // A field has a formula or a default, never both.
        reads: (plan ?? first) ? readsOf((plan ?? first) as Plan, targetOf) : NOTHING_READ,
      });
    }
  }
  return out;
}

/**
 * The fields whose value on a record may differ between two schemas although nobody writes the
 * record (design part 12, 2.13): the field is in one of them only, its formula differs (or the
 * fields it names do, also by another field taking a key), the store numbers it in another way, its
 * link leads to another type, or, at any depth, that is so of a field its formula reads. What fills
 * the field of a new record that names no value counts too, since whoever creates the record need
 * not know of it: its default (and what that reads), `orgUnitDefault`, and the default entity of a
 * required `legalEntity`. A formula that does not plan on either side counts by its text; one that reads what this walk
 * does not know counts as changed once anything has. Pure; safe for the browser (cached plans).
 */
export function changedFieldValues(before: SchemaView, after: SchemaView): Set<string> {
  return changedValues(before, after, true);
}

/** `changedFieldValues`, with what fills a field on `create` only when `defaults` says so. */
function changedValues(before: SchemaView, after: SchemaView, defaults: boolean): Set<string> {
  const was = fieldValuesOf(before, defaults);
  const now = fieldValuesOf(after, defaults);
  const changed = new Set<string>();
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    if (was.get(id)?.text !== now.get(id)?.text) changed.add(id);
  }
  let grew = changed.size > 0;
  while (grew) {
    grew = false;
    for (const [id, { reads }] of now) {
      if (changed.has(id)) continue;
      if (!reads.opaque && ![...reads.fields].some((read) => changed.has(read))) continue;
      changed.add(id);
      grew = true;
    }
  }
  return changed;
}

/** The text of the formula at a place of a record type; undefined when the schema has none there. */
function formulaAt(
  schema: SchemaView,
  typeId: string,
  place: FormulaPlace,
  id: string,
): string | undefined {
  const type = schema.types.find((t) => t.id === typeId);
  if (place === 'rule') return type?.rules?.find((r) => r.id === id)?.check;
  const field = type?.fields.find((f) => f.id === id);
  return (place === 'default' ? field?.defaultValue : field?.showWhen)?.formula;
}

/**
 * Whether the formula at a place of `after` (a default, a show-when condition or a rule) says
 * something else than the one at the same place of `before`: there was none, its text differs, it
 * names other fields (compared as checked, so by field id: another field under a key it names
 * counts), or a field it reads, at any depth, has another
 * formula, numbering or link target (another default does not change what a formula reads). One that does not plan on either side
 * is compared by its text alone. Pure; safe for the browser (cached plans).
 */
export function changedFormulas(
  before: SchemaView,
  after: SchemaView,
): (typeId: string, place: FormulaPlace, id: string) => boolean {
  const targetOf = new Map(
    after.types.flatMap((t) => t.fields.map((f) => [f.id, f.targetTypeId] as const)),
  );
  let values: Set<string> | undefined;
  return (typeId, place, id) => {
    const was = formulaAt(before, typeId, place, id);
    const now = formulaAt(after, typeId, place, id);
    if (was !== now) return true;
    if (now === undefined) return false;
    const old = planAt(plansOf(before), typeId, place, id);
    const plan = planAt(plansOf(after), typeId, place, id);
    if (old === undefined || plan === undefined) return old !== plan;
    if (JSON.stringify(old.ast) !== JSON.stringify(plan.ast)) return true;
    values ??= changedValues(before, after, false);
    const changed = values;
    const { fields, opaque } = readsOf(plan, targetOf);
    return opaque ? changed.size > 0 : [...fields].some((f) => changed.has(f));
  };
}
