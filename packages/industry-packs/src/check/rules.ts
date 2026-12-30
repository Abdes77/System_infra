// The rules that compare two places of a pack, or a pack with the modules it is given. Each reads
// the plain copy with small guards and says nothing about a part that has not its form: that is
// said in `shape.ts`.
import { conditionTooLong } from '../condition.ts';
import { PACK_LIMITS, type PackIssueCode, PUBLIC_UNIT_COLUMNS } from '../lists.ts';
import { laterTwins } from '../sections/helpers.ts';
import { type IssueList, type Place, pathOf } from '../sections/issues.ts';
import type { ModuleRef, PackRefs } from '../types.ts';
import {
  hasOptions,
  isKey,
  isMembers,
  isOwnKey,
  memberOf,
  needsConsent,
  prefixOf,
  roleParts,
} from './shape.ts';

type Say = (code: PackIssueCode, ...place: Place) => void;

const isText = (value: unknown): value is string => typeof value === 'string';
const textOf = (value: unknown): string => (isText(value) ? value : '');
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
/** The texts of a list; null when it is no list or holds something else. */
const textsOf = (value: unknown): ReadonlySet<string> | null =>
  Array.isArray(value) && value.every(isText) ? new Set(value) : null;

// ---------- what a pack defines ----------

/** A list of the unit; without units an empty one, and `undefined` when nobody can say. */
function ofUnit(pack: unknown, member: string): unknown {
  const unit = memberOf(pack, 'unit');
  return unit === null ? [] : memberOf(unit, member);
}

const keysOf = (list: unknown): string[] =>
  listOf(list)
    .map((entry) => memberOf(entry, 'key'))
    .filter(isText);

/** Whether it is a list and each entry has a key, so that a key can be said to be missing. */
const isReadable = (list: unknown): boolean =>
  Array.isArray(list) && list.every((entry) => isText(memberOf(entry, 'key')));

/** `packRefs` for any plain data. */
export function refsOf(pack: unknown): PackRefs {
  const name = memberOf(pack, 'name');
  return {
    classes: keysOf(ofUnit(pack, 'classes')),
    fields: listOf(memberOf(pack, 'fields')).flatMap((entry) => {
      const key = memberOf(entry, 'key');
      if (!isText(key)) return [];
      return [{ key, on: textOf(memberOf(entry, 'on')), type: textOf(memberOf(entry, 'type')) }];
    }),
    identifiers: keysOf(ofUnit(pack, 'identifiers')),
    languages: isMembers(name) ? Object.keys(name) : [],
  };
}

/** Whether each class, field and identifier of the pack has a key that can be read. */
export function hasAllKeys(pack: unknown): boolean {
  return (
    isReadable(ofUnit(pack, 'classes')) &&
    isReadable(ofUnit(pack, 'identifiers')) &&
    isReadable(memberOf(pack, 'fields'))
  );
}

// ---------- keys, repetitions and sizes ----------

function judgeTwins(say: Say, list: unknown, place: Place): void {
  const entries = listOf(list);
  for (const index of laterTwins(entries)) {
    if (isText(entries[index])) say('duplicate', ...place, index);
  }
}

/** The same for one member of each entry. */
function judgeTwinsOf(say: Say, list: unknown, member: string, place: Place): void {
  const values = listOf(list).map((entry) => memberOf(entry, member));
  for (const index of laterTwins(values)) {
    if (isText(values[index])) say('duplicate', ...place, index, member);
  }
}

function judgeKeys(say: Say, pack: unknown): void {
  const prefix = prefixOf(pack);
  const lists: readonly [Place, unknown, number][] = [
    [['fields'], memberOf(pack, 'fields'), PACK_LIMITS.fields],
    [['unit', 'classes'], ofUnit(pack, 'classes'), PACK_LIMITS.classes],
    [['unit', 'identifiers'], ofUnit(pack, 'identifiers'), Number.POSITIVE_INFINITY],
    [['unit', 'equipment'], ofUnit(pack, 'equipment'), PACK_LIMITS.equipment],
  ];
  for (const [place, list, most] of lists) {
    if (listOf(list).length > most) say('too_large', ...place);
    judgeTwinsOf(say, list, 'key', place);
    if (prefix === null) continue;
    for (const [index, entry] of listOf(list).entries()) {
      const key = memberOf(entry, 'key');
      if (isText(key) && !isOwnKey(key, prefix)) say('key_prefix', ...place, index, 'key');
    }
  }
}

function judgeRepetitions(say: Say, pack: unknown): void {
  const fields = memberOf(pack, 'fields');
  judgeTwinsOf(say, fields, 'id', ['fields']);
  for (const [index, field] of listOf(fields).entries()) {
    if (!hasOptions(memberOf(field, 'type'))) continue;
    judgeTwinsOf(say, memberOf(field, 'options'), 'id', ['fields', index, 'options']);
  }
  judgeTwins(say, memberOf(pack, 'modules'), ['modules']);
  const sets = memberOf(pack, 'roleSets');
  judgeTwinsOf(say, sets, 'key', ['roleSets']);
  for (const [index, set] of listOf(sets).entries()) {
    judgeTwins(say, memberOf(set, 'roles'), ['roleSets', index, 'roles']);
  }
  const states = ofUnit(pack, 'states');
  judgeTwins(say, memberOf(states, 'hidden'), ['unit', 'states', 'hidden']);
  const pairs = listOf(memberOf(states, 'forbidden')).map((pair) =>
    textsOf(pair) !== null && listOf(pair).length === 2 ? JSON.stringify(pair) : null,
  );
  judgeTwins(say, pairs, ['unit', 'states', 'forbidden']);
}

// ---------- classes ----------

/** What is known of the fields a key names. */
interface DefinedField {
  onUnit: boolean;
  /** Whether each of them says in a good form where it stands. */
  readable: boolean;
}

function definedFields(pack: unknown): ReadonlyMap<string, DefinedField> {
  const defined = new Map<string, DefinedField>();
  for (const field of listOf(memberOf(pack, 'fields'))) {
    const key = memberOf(field, 'key');
    if (!isText(key)) continue;
    const on = memberOf(field, 'on');
    const before = defined.get(key) ?? { onUnit: false, readable: true };
    defined.set(key, {
      onUnit: before.onUnit || on === 'unit',
      readable: before.readable && isKey(on),
    });
  }
  return defined;
}

function judgePublic(
  say: Say,
  unitClass: unknown,
  place: Place,
  defined: ReadonlyMap<string, DefinedField>,
  prefix: string | null,
): void {
  const own = textsOf(memberOf(unitClass, 'fields'));
  if (own === null) return;
  for (const [index, key] of listOf(memberOf(unitClass, 'publicFields')).entries()) {
    if (!isText(key) || (PUBLIC_UNIT_COLUMNS as readonly string[]).includes(key)) continue;
    const at = [...place, 'publicFields', index];
    if (own.has(key)) {
      // A field that is defined nowhere is said where the class lists it.
      const field = defined.get(key);
      if (field?.readable && !field.onUnit) say('not_public', ...at);
    } else {
      const isOurs = prefix !== null && key.startsWith(`${prefix}_`);
      say(isOurs ? 'not_defined' : 'not_public', ...at);
    }
  }
}

function judgeClasses(say: Say, pack: unknown): void {
  const prefix = prefixOf(pack);
  const identifiers = ofUnit(pack, 'identifiers');
  const fields = memberOf(pack, 'fields');
  const defined = definedFields(pack);
  const identifierKeys = new Set(keysOf(identifiers));
  /** Which classes list a field; only good keys, because no condition is made from others. */
  const listedBy = new Map<string, string[]>();

  for (const [index, unitClass] of listOf(ofUnit(pack, 'classes')).entries()) {
    const place = ['unit', 'classes', index];
    const judgeNamed = (member: string, isDefined: (key: string) => boolean) => {
      for (const [at, key] of listOf(memberOf(unitClass, member)).entries()) {
        if (isText(key) && !isDefined(key)) say('not_defined', ...place, member, at);
      }
    };
    if (isReadable(identifiers)) judgeNamed('identifiers', (key) => identifierKeys.has(key));
    if (isReadable(fields)) judgeNamed('fields', (key) => defined.has(key));

    const own = textsOf(memberOf(unitClass, 'fields'));
    if (own !== null) judgeNamed('required', (key) => own.has(key));
    const main = memberOf(unitClass, 'main');
    const ownIdentifiers = textsOf(memberOf(unitClass, 'identifiers'));
    if (isText(main) && ownIdentifiers?.has(main) === false) say('not_defined', ...place, 'main');
    judgePublic(say, unitClass, place, defined, prefix);

    for (const member of ['identifiers', 'fields', 'required', 'publicFields']) {
      judgeTwins(say, memberOf(unitClass, member), [...place, member]);
    }
    const listed = listOf(memberOf(unitClass, 'fields'));
    if (listed.length > PACK_LIMITS.fieldsPerClass) say('too_large', ...place, 'fields');
    const key = memberOf(unitClass, 'key');
    if (!isKey(key)) continue;
    for (const field of new Set(listed.filter(isText))) {
      const classes = listedBy.get(field);
      if (classes === undefined) listedBy.set(field, [key]);
      else classes.push(key);
    }
  }

  const tooLong = new Set(
    [...listedBy].filter(([, classes]) => conditionTooLong(classes)).map(([field]) => field),
  );
  for (const [index, field] of listOf(fields).entries()) {
    if (tooLong.has(textOf(memberOf(field, 'key')))) say('too_large', 'fields', index);
  }
}

/** The rules a pack keeps by itself. */
export function judgeRules(pack: unknown, found: IssueList): void {
  const say = sayInto(found);
  judgeKeys(say, pack);
  judgeRepetitions(say, pack);
  judgeClasses(say, pack);
}

// ---------- with the modules ----------

const sayInto =
  (found: IssueList): Say =>
  (code, ...place) => {
    if (!found.full) found.add({ path: pathOf(place), code });
  };

function isModuleRef(value: unknown): value is ModuleRef {
  const types = memberOf(value, 'types');
  const extensible = memberOf(value, 'extensible');
  return (
    isText(memberOf(value, 'key')) &&
    isMembers(types) &&
    Object.values(types).every(isText) &&
    isMembers(extensible) &&
    Object.values(extensible).every((entry) => {
      const unitClass = memberOf(entry, 'class');
      return unitClass === null || isText(unitClass);
    }) &&
    textsOf(memberOf(value, 'roles')) !== null
  );
}

/** The modules of a plain copy of `refs`; null when it holds none that are well formed. */
export function modulesOf(refs: unknown): readonly ModuleRef[] | null {
  const modules = memberOf(refs, 'modules');
  return Array.isArray(modules) && modules.every(isModuleRef) ? modules : null;
}

/** The roles of the role sets and the types the fields stand on. */
export function judgeModules(pack: unknown, modules: readonly ModuleRef[], found: IssueList): void {
  const say = sayInto(found);
  const roles = new Map<string, Set<string>>();
  const extensible = new Map<string, boolean>();
  for (const module of modules) {
    const known = roles.get(module.key) ?? new Set();
    for (const role of module.roles) known.add(role);
    roles.set(module.key, known);
    // The first module that has the type counts.
    for (const type of Object.values(module.types)) {
      if (!extensible.has(type)) extensible.set(type, Object.hasOwn(module.extensible, type));
    }
  }

  for (const [index, set] of listOf(memberOf(pack, 'roleSets')).entries()) {
    for (const [at, value] of listOf(memberOf(set, 'roles')).entries()) {
      const parts = roleParts(value);
      // Such a module is refused as a whole, so nothing more is said about its role.
      if (parts === null || needsConsent(parts.module)) continue;
      if (roles.get(parts.module)?.has(parts.role) === false) {
        say('unknown_role', 'roleSets', index, 'roles', at);
      }
    }
  }

  const named = textsOf(memberOf(pack, 'modules'));
  const allGiven = named !== null && [...named].every((module) => roles.has(module));
  for (const [index, field] of listOf(memberOf(pack, 'fields')).entries()) {
    const on = memberOf(field, 'on');
    if (!isKey(on)) continue;
    const takesFields = extensible.get(on);
    if (takesFields === false) say('not_extensible', 'fields', index, 'on');
    if (takesFields === undefined && allGiven) say('unknown_type', 'fields', index, 'on');
  }
}
