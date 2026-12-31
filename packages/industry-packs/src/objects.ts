// The fields of a pack as objects of a layer (Q48.106), and what of a unit a class shows in public.
// Both functions are pure, change nothing given to them and answer the same for the same input.
// They take a pack that `checkPack` accepts.
import { classCondition } from './condition.ts';
import { PACK_LIMITS } from './lists.ts';
import type { IndustryPack, ModuleRef, PackField, PackFieldBody, PackObject } from './types.ts';

/** Freezes a value that this file has just made, to the bottom. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const member of Object.values(value)) frozen(member);
    Object.freeze(value);
  }
  return value;
}

/** Where a field on a record type goes: the type's id and its field for the class, if it has one. */
interface Target {
  readonly typeId: string;
  readonly classField: string | null;
}

/**
 * Type key to where its fields go; null for a type that takes none. The first module given that has
 * the type counts, also when it takes no fields and a later one does.
 */
function targetsOf(modules: readonly ModuleRef[]): Map<string, Target | null> {
  const targets = new Map<string, Target | null>();
  for (const module of modules) {
    for (const [typeId, type] of Object.entries(module.types)) {
      if (targets.has(type)) continue;
      const entry = Object.hasOwn(module.extensible, type) ? module.extensible[type] : undefined;
      targets.set(type, entry === undefined ? null : { typeId, classField: entry.class });
    }
  }
  return targets;
}

/** Field key to the keys of the classes that list it, in the order of the pack. */
function classesByField(pack: IndustryPack): Map<string, string[]> {
  const listed = new Map<string, string[]>();
  for (const unitClass of pack.unit?.classes ?? []) {
    for (const field of new Set(unitClass.fields)) {
      const classes = listed.get(field);
      if (classes === undefined) listed.set(field, [unitClass.key]);
      else classes.push(unitClass.key);
    }
  }
  return listed;
}

const byOrderThenId = (a: PackField, b: PackField): number =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** The ids of the fields that keep their index: of each type the first by order, then id. */
function indexedIds(fields: readonly PackField[]): Set<string> {
  const counts = new Map<string, number>();
  const kept = new Set<string>();
  for (const field of fields.filter((f) => f.indexed === true).sort(byOrderThenId)) {
    const count = counts.get(field.on) ?? 0;
    if (count >= PACK_LIMITS.indexedPerType) continue;
    counts.set(field.on, count + 1);
    kept.add(field.id);
  }
  return kept;
}

/**
 * One `field` object of a layer for every field of the pack whose type one of the modules has and
 * opens to fields, in the order of `pack.fields`; the answer is frozen and shares nothing with the
 * pack. Retired fields and options are among them, because records hold their values.
 *
 * `rev` is always 1: this function knows no earlier version. Who publishes a layer raises it for a
 * changed object (configuration.md 6.6).
 *
 * It does not count formulas: the platform takes at most 100 on one record type, and
 * `stackIssues` of the platform refuses more.
 */
export function packObjects(pack: IndustryPack, modules: readonly ModuleRef[]): PackObject[] {
  const targets = targetsOf(modules);
  const listed = classesByField(pack);
  const indexed = indexedIds(pack.fields);
  const objects: PackObject[] = [];
  for (const field of pack.fields) {
    const target = targets.get(field.on);
    if (!target) continue;
    const body: PackFieldBody = {
      typeId: target.typeId,
      type: field.type,
      name: { ...field.name },
      order: field.order,
    };
    if (indexed.has(field.id)) body.indexed = true;
    if (field.type === 'choice' || field.type === 'multiChoice') {
      body.options = (field.options ?? []).map(({ id, label }) => ({ id, label: { ...label } }));
    }
    const classes = listed.get(field.key);
    if (target.classField !== null && classes !== undefined) {
      body.showWhen = { formula: classCondition(target.classField, classes) };
    }
    objects.push({ id: field.id, kind: 'field', key: field.key, rev: 1, body });
  }
  return frozen(objects);
}

/**
 * What of a unit of this class may be shown in public: the class's `publicFields` without the
 * retired fields of the pack. Empty for an unknown class and for a pack without units. The answer
 * is a frozen list of its own.
 */
export function publicUnitFields(pack: IndustryPack, classKey: string): string[] {
  const unitClass = pack.unit?.classes.find((c) => c.key === classKey);
  const retired = new Set<string>();
  for (const field of pack.fields) {
    if (field.on === 'unit' && field.retired === true) retired.add(field.key);
  }
  return frozen((unitClass?.publicFields ?? []).filter((key) => !retired.has(key)));
}
