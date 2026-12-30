// What a new version of a pack may not do to the version before it (Q48.104): it may retire and
// add, never take away or change what companies already use (design part 48, D14). Fields are
// matched by `id`, everything else by `key`. Both arguments are plain data that may be no pack.
import type { PackIssueCode } from '../lists.ts';
import { once, type Place, pathOf } from '../sections/issues.ts';
import type { PackIssue } from '../types.ts';
import { isMembers, memberOf } from './shape.ts';

type Members = Readonly<Record<string, unknown>>;

/** The lists of a unit and what is said for a key that is gone from one. */
const UNIT_LISTS = [
  ['classes', 'removed_class'],
  ['identifiers', 'removed_identifier'],
  ['equipment', 'removed_equipment'],
] as const satisfies readonly (readonly [string, PackIssueCode])[];
type UnitList = (typeof UNIT_LISTS)[number][0];

interface OldField {
  readonly id: string;
  readonly key: string;
  readonly members: Members;
  /** The ids of its options; none when it has no options. */
  readonly options: readonly string[];
}

/** The version before, as far as it is compared. */
interface Old {
  readonly key: string;
  readonly prefix: string;
  readonly fields: readonly OldField[];
  /** Each list of the unit by key; empty without a unit. */
  readonly unit: Readonly<Record<UnitList, ReadonlyMap<string, Members>>>;
}

const isText = (value: unknown): value is string => typeof value === 'string';

/** Whether no text stands twice. Of two entries with one name, only one could be compared. */
const unique = (texts: readonly string[]) => new Set(texts).size === texts.length;

/** Every entry as `read` gives it; null when the value is no list or an entry cannot be read. */
function entries<T>(value: unknown, read: (entry: Members) => T | null): T[] | null {
  if (!Array.isArray(value)) return null;
  const all: T[] = [];
  for (const entry of value) {
    const one = isMembers(entry) ? read(entry) : null;
    if (one === null) return null;
    all.push(one);
  }
  return all;
}

function oldField(members: Members): OldField | null {
  const id = memberOf(members, 'id');
  const key = memberOf(members, 'key');
  if (!isText(id) || !isText(key)) return null;
  const options = Object.hasOwn(members, 'options')
    ? entries(members.options, (option) => {
        const optionId = memberOf(option, 'id');
        return isText(optionId) ? optionId : null;
      })
    : [];
  return options === null || !unique(options) ? null : { id, key, members, options };
}

function byKey(value: unknown): Map<string, Members> | null {
  const all = entries(value, (entry) => {
    const key = memberOf(entry, 'key');
    return isText(key) ? ([key, entry] as const) : null;
  });
  return all === null || !unique(all.map(([key]) => key)) ? null : new Map(all);
}

/** Null: it cannot be compared. */
function readBefore(before: unknown): Old | null {
  const key = memberOf(before, 'key');
  const prefix = memberOf(before, 'prefix');
  const unit = memberOf(before, 'unit');
  const fields = entries(memberOf(before, 'fields'), oldField);
  if (!isText(key) || !isText(prefix) || fields === null) return null;
  if (!unique(fields.map((field) => field.id))) return null;
  if (unit !== null && !isMembers(unit)) return null;
  const lists = UNIT_LISTS.map(([name]) => [
    name,
    unit === null ? new Map<string, Members>() : byKey(memberOf(unit, name)),
  ]);
  if (lists.some(([, list]) => list === null)) return null;
  return { key, prefix, fields, unit: Object.fromEntries(lists) as Old['unit'] };
}

type Say = (place: Place, code: PackIssueCode) => void;

/** Whether both are values that can be compared, and are not the same. */
const otherText = (now: unknown, was: unknown) => isText(now) && isText(was) && now !== was;
const textOrNull = (value: unknown) => value === null || isText(value);

/** What differs between a field and the field of the same id before; `at` is its index now. */
function compareField(now: Members, was: OldField, at: number, say: Say): void {
  if (otherText(memberOf(now, 'key'), was.key)) say(['fields', at, 'key'], 'key_changed');
  const retyped = otherText(memberOf(now, 'type'), memberOf(was.members, 'type'));
  if (retyped) say(['fields', at, 'type'], 'type_changed');
  if (otherText(memberOf(now, 'on'), memberOf(was.members, 'on'))) {
    say(['fields', at, 'on'], 'type_changed');
  }
  const options = memberOf(now, 'options');
  // A field of another type has other options or none.
  if (retyped || !Array.isArray(options)) return;
  const there = new Set(options.map((option) => memberOf(option, 'id')));
  for (const id of was.options) {
    if (!there.has(id)) say(['fields', at, 'options', id], 'removed_option');
  }
}

function compareFields(fields: unknown, old: Old, say: Say): void {
  if (!Array.isArray(fields)) return;
  const before = new Map(old.fields.map((field) => [field.id, field]));
  const found = new Set<string>();
  /** By key, the first field whose id no field before has. */
  const newcomers = new Map<string, number>();
  for (const [at, field] of fields.entries()) {
    if (!isMembers(field)) continue;
    const id = memberOf(field, 'id');
    const was = isText(id) ? before.get(id) : undefined;
    if (was !== undefined) {
      found.add(was.id);
      compareField(field, was, at, say);
      continue;
    }
    const key = memberOf(field, 'key');
    if (isText(key) && !newcomers.has(key)) newcomers.set(key, at);
  }
  for (const { id, key } of before.values()) {
    if (found.has(id)) continue;
    // The same key under a new id is one change, not a field gone and another added.
    const at = newcomers.get(key);
    if (at === undefined) say(['fields', key], 'removed_field');
    else say(['fields', at, 'id'], 'key_changed');
  }
}

/** A class with another measure would give its readings another meaning. */
function compareMeasure(now: Members, was: Members, at: number, say: Say): void {
  for (const member of ['measure', 'measureUnit']) {
    const value = memberOf(now, member);
    const old = memberOf(was, member);
    if (textOrNull(value) && textOrNull(old) && value !== old) {
      say(['unit', 'classes', at, member], 'type_changed');
    }
  }
}

function compareUnit(unit: unknown, old: Old, say: Say): void {
  for (const [name, code] of UNIT_LISTS) {
    // A unit that became null has none of them any more; one that has not its form is not compared.
    const list = unit === null ? [] : memberOf(unit, name);
    if (!Array.isArray(list)) continue;
    const before = old.unit[name];
    const found = new Set<string>();
    for (const [at, entry] of list.entries()) {
      const key = memberOf(entry, 'key');
      if (!isMembers(entry) || !isText(key)) continue;
      found.add(key);
      const was = before.get(key);
      if (name === 'classes' && was !== undefined) compareMeasure(entry, was, at, say);
    }
    for (const key of before.keys()) {
      if (!found.has(key)) say(['unit', name, key], code);
    }
  }
}

/** What `pack` takes away from or changes in `before`. It never throws for plain data. */
export function versionIssues(pack: unknown, before: unknown): readonly PackIssue[] {
  const old = readBefore(before);
  if (old === null) return [{ path: '@before', code: 'format' }];
  // Another key is another pack: nothing else is compared.
  if (otherText(memberOf(pack, 'key'), old.key)) return [{ path: 'key', code: 'key_changed' }];
  const found = once();
  const say: Say = (place, code) => found.add({ path: pathOf(place), code });
  if (otherText(memberOf(pack, 'prefix'), old.prefix)) say(['prefix'], 'key_changed');
  compareFields(memberOf(pack, 'fields'), old, say);
  compareUnit(memberOf(pack, 'unit'), old, say);
  return found.issues;
}
