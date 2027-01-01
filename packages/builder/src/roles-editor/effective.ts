// What a role makes of each field of a record type in the end, and why (TUI02S08a): its own entry,
// the tag rules of the role and of the type, and what is calculated from a hidden field. Nothing is
// worked out here that the engine works out already: the tag rules are expanded by `rolesOf` of
// `@erp/config` with the schema of the draft, and what follows from a hidden field is asked of
// `effectivePolicy`; what a portal role is not shown of a stored calculation, of `portalPolicy`. No
// formula is read here. Pure.
import {
  type FieldBody,
  isPortalRole,
  type LiveObject,
  portalPolicy,
  type RoleBody,
  rolesOf,
  type StoredRead,
  storedReads,
  toSchemaView,
} from '@erp/config';
import {
  type AccessPolicy,
  effectivePolicy,
  type SchemaView,
  type TypePolicy,
} from '@erp/records/model';
import { type FieldAccess, type RoleRules, type TypeRule, withTypeRule } from './model.ts';

export type FieldWhy =
  /** The role's own entry for the field, tags of the field with a rule, or both. */
  | { by: 'rules'; own: boolean; tags: string[] }
  /** A computed field: nobody writes one. */
  | { by: 'computed' }
  /** A stored calculation over records a portal role is not known to read all of (`portalPolicy`). */
  | { by: 'portal' }
  /**
   * Hidden, because what its formula, its starting value (`default`) or its number reads is hidden:
   * the fields and the record types this comes from. Neither: a formula nobody can read, which is
   * hidden as soon as the role does not see everything.
   */
  | { by: 'source'; how: 'computed' | 'default' | 'number'; fields: string[]; types: string[] };

export type FieldState = { access: 'visible' } | { access: FieldAccess; why: FieldWhy };

type FieldDef = SchemaView['types'][number]['fields'][number];

const own = <T>(map: Record<string, T> | undefined, key: string): T | undefined =>
  map && Object.hasOwn(map, key) ? map[key] : undefined;

/** The schema of the draft's live objects; undefined when it cannot be read. */
export function schemaOf(objects: readonly LiveObject[]): SchemaView | undefined {
  try {
    return toSchemaView({ objects: [...objects] });
  } catch {
    return undefined;
  }
}

/** The rules of the role with this body, its tag rules turned into entries of `fields`. */
export function expandedRules(schema: SchemaView, roleId: string, body: RoleBody): RoleRules {
  const role = { id: roleId, kind: 'role', key: 'x_role', rev: 1, body } as unknown as LiveObject;
  // `any`: the role of a portal user is shown too. No policy of a holder is built from this.
  const [expanded] = rolesOf({ objects: [role] }, [roleId], () => schema, 'any');
  return (expanded?.rules ?? {}) as RoleRules;
}

const NOTHING = { allow: false };

/** Reading as a policy has it: the condition of a rule with links stands at each link. */
function readOf(rule: TypeRule): TypePolicy['read'] {
  if (rule.read?.allow !== true) return NOTHING;
  const { when, via } = rule.read;
  const at = when === undefined ? {} : { when };
  if (via === undefined) return { allow: true, ...at };
  return { allow: true, ...at, via: via.map((link) => ({ ...link, ...at })) };
}

/** The stored calculations of a schema, planned once. */
const storedOf = new WeakMap<SchemaView, readonly StoredRead[]>();

/** The policy of a role with these rules, before what follows from a hidden field. */
function rolePolicy(rules: RoleRules, schema: SchemaView, portal: boolean): AccessPolicy {
  const policy = policyOf(rules);
  if (!portal) return policy;
  const stored = storedOf.get(schema) ?? storedReads(schema);
  storedOf.set(schema, stored);
  return portalPolicy(policy, schema, stored);
}

/** The policy these rules make, as far as the engine asks here: reading, hidden, read-only. */
function policyOf(rules: RoleRules): AccessPolicy {
  const types = Object.entries(rules).map(([typeId, rule]): [string, TypePolicy] => {
    const entries = Object.entries(rule.fields ?? {});
    const having = (access: FieldAccess) =>
      entries.flatMap(([id, value]) => (value === access ? [id] : []));
    return [
      typeId,
      {
        read: readOf(rule),
        create: NOTHING,
        update: NOTHING,
        delete: NOTHING,
        hidden: having('hidden'),
        readonly: having('readonly'),
      },
    ];
  });
  return { types: Object.fromEntries(types) };
}

/** Every type may be read but `types`; `fields` alone are hidden. */
function hiding(
  schema: SchemaView,
  fields: ReadonlySet<string>,
  types: ReadonlySet<string>,
): RoleRules {
  return Object.fromEntries(
    schema.types.map((type) => [
      type.id,
      {
        read: { allow: !types.has(type.id) },
        fields: Object.fromEntries(
          type.fields.flatMap((f) => (fields.has(f.id) ? [[f.id, 'hidden' as const]] : [])),
        ),
      },
    ]),
  );
}

/** A record type no formula names, to tell a formula nobody can read from one that reads. */
const NO_TYPE = { id: 'none', key: 'none', storage: 'json' as const, fields: [] };

/**
 * For each of `wanted` (fields of `typeId` that `effectivePolicy` hides without an entry), which of
 * the role's hidden fields (`isHidden`) and unreadable types it comes from. Found by asking `effectivePolicy`
 * with only some of them hidden, halving the list, so it takes few questions.
 */
function sourcesOf(
  schema: SchemaView,
  rules: RoleRules,
  typeId: string,
  wanted: ReadonlySet<string>,
  isHidden: (typeId: string, fieldId: string) => boolean,
): Map<string, { fields: string[]; types: string[] }> {
  type Found = { fields: string[]; types: string[] };
  type Cause = { kind: 'fields' | 'types'; id: string };
  const out = new Map([...wanted].map((id): [string, Found] => [id, { fields: [], types: [] }]));
  const hiddenBy = (in_: SchemaView, fields: Set<string>, types: Set<string>): string[] =>
    (effectivePolicy(policyOf(hiding(in_, fields, types)), in_).types[typeId]?.hidden ?? []).filter(
      (id) => wanted.has(id) && !fields.has(id),
    );

  const unreadable = new Set(
    hiddenBy({ ...schema, types: [...schema.types, NO_TYPE] }, new Set(), new Set([NO_TYPE.id])),
  );
  const causes: Cause[] = schema.types.flatMap((type): Cause[] => {
    const rule = own(rules, type.id);
    if (rule?.read?.allow !== true) return [{ kind: 'types', id: type.id }];
    return type.fields.flatMap((f) =>
      isHidden(type.id, f.id) ? [{ kind: 'fields' as const, id: f.id }] : [],
    );
  });
  const ask = (some: readonly Cause[]): void => {
    if (some.length === 0) return;
    const ids = (kind: Cause['kind']) =>
      new Set(some.flatMap((c) => (c.kind === kind ? [c.id] : [])));
    const found = hiddenBy(schema, ids('fields'), ids('types')).filter((id) => !unreadable.has(id));
    if (found.length === 0) return;
    const [only] = some;
    if (some.length === 1 && only) {
      for (const id of found) out.get(id)?.[only.kind].push(only.id);
      return;
    }
    const half = Math.ceil(some.length / 2);
    ask(some.slice(0, half));
    ask(some.slice(half));
  };
  ask(causes);
  return out;
}

const howOf = (field: FieldDef): 'computed' | 'default' | 'number' =>
  field.computed !== undefined ? 'computed' : field.autoNumber !== undefined ? 'number' : 'default';

/**
 * What each field of a record type is for the role in the end, and why. A type the role may not
 * read yet is taken as one it reads: its fields say what holds once it does.
 */
export function fieldStates(
  schema: SchemaView,
  roleId: string,
  body: RoleBody,
  typeId: string,
): Map<string, FieldState> {
  const type = schema.types.find((t) => t.id === typeId);
  if (!type) return new Map();
  const given = own(body.rules, typeId) ?? {};
  const rules = expandedRules(schema, roleId, {
    ...body,
    rules: {
      ...body.rules,
      [typeId]: given.read?.allow === true ? given : { ...given, read: { allow: true } },
    },
  });
  const entries = own(rules, typeId)?.fields;
  const before = rolePolicy(rules, schema, isPortalRole(body));
  const policy = effectivePolicy(before, schema).types[typeId];
  const isHidden = (type: string, fieldId: string) =>
    own(before.types, type)?.hidden.includes(fieldId) === true;
  const hidden = new Set(policy?.hidden);
  const readonly = new Set(policy?.readonly);
  const derived = new Set(
    type.fields.flatMap((f) => (hidden.has(f.id) && own(entries, f.id) !== 'hidden' ? [f.id] : [])),
  );
  const sources =
    derived.size > 0 ? sourcesOf(schema, rules, typeId, derived, isHidden) : undefined;

  const byRules = (field: FieldDef, access: FieldAccess): FieldState => ({
    access,
    why: {
      by: 'rules',
      own: own(given.fields, field.id) === access,
      tags: (field.tags ?? []).filter((tag) =>
        [body.tagRules, given.tags].some((map) => own(map, tag) === access),
      ),
    },
  });
  return new Map(
    type.fields.map((field): [string, FieldState] => {
      if (hidden.has(field.id)) {
        const source = sources?.get(field.id);
        if (!source) return [field.id, byRules(field, 'hidden')];
        if (source.fields.length + source.types.length === 0 && isHidden(typeId, field.id)) {
          return [field.id, { access: 'hidden', why: { by: 'portal' } }];
        }
        return [
          field.id,
          { access: 'hidden', why: { by: 'source', how: howOf(field), ...source } },
        ];
      }
      if (field.computed !== undefined) {
        return [field.id, { access: 'readonly', why: { by: 'computed' } }];
      }
      if (readonly.has(field.id)) return [field.id, byRules(field, 'readonly')];
      return [field.id, { access: 'visible' }];
    }),
  );
}

/**
 * Which of these roles see a field in the end, with `field` in place of the stored one (a field not
 * stored yet is added): the roles that read its record type and that nothing hides it from, be it
 * their own entry, a tag rule or what its value is calculated from. Where the schema cannot be read
 * their own entry has to do.
 */
export function rolesSeeing<R extends { id: string; body: RoleBody }>(
  objects: readonly LiveObject[],
  roles: readonly R[],
  field: { id: string; body: FieldBody },
): R[] {
  const { typeId } = field.body;
  const readers = roles.filter((r) => own(r.body.rules, typeId)?.read?.allow === true);
  if (readers.length === 0) return readers;
  const added = { id: field.id, kind: 'field', key: 'x_field', rev: 1, body: field.body };
  const stored = objects.some((o) => o.id === field.id);
  const schema = schemaOf(
    stored
      ? objects.map((o) => (o.id === field.id ? ({ ...o, body: field.body } as LiveObject) : o))
      : [...objects, added as unknown as LiveObject],
  );
  return readers.filter((r) => {
    const access = schema
      ? fieldStates(schema, r.id, r.body, typeId).get(field.id)?.access
      : own(own(r.body.rules, typeId)?.fields, field.id);
    return access !== 'hidden';
  });
}

/** The fields a change opens to the role: those it sees again, and those it may write again. */
export interface Opened {
  seen: { typeId: string; fieldId: string }[];
  writable: { typeId: string; fieldId: string }[];
}

/**
 * What the role sees or writes with `after` and not with `before`, in every record type. A field it
 * only may write again is named for a type it may create or change records of; where it does not read
 * the type, that is also a field that was hidden, since nobody writes a hidden one. `schemaAfter` is
 * the schema that goes with `after`, where that changes too.
 */
export function openedBy(
  schema: SchemaView,
  roleId: string,
  before: RoleBody,
  after: RoleBody,
  schemaAfter: SchemaView = schema,
): Opened {
  const at = (body: RoleBody, in_: SchemaView) =>
    effectivePolicy(rolePolicy(expandedRules(in_, roleId, body), in_, isPortalRole(body)), in_)
      .types;
  const [was, is] = [at(before, schema), at(after, schemaAfter)];
  const out: Opened = { seen: [], writable: [] };
  for (const type of schema.types) {
    const [a, b] = [own(was, type.id), own(is, type.id)];
    if (!a || !b) continue;
    const reads = a.read.allow && b.read.allow;
    const rule = own(after.rules, type.id);
    const writes = rule?.create?.allow === true || rule?.update?.allow === true;
    if (!reads && !writes) continue;
    const sets = [a.hidden, b.hidden, a.readonly, b.readonly].map((list) => new Set(list));
    const [hid, hides, locked, locks] = sets as [
      Set<string>,
      Set<string>,
      Set<string>,
      Set<string>,
    ];
    for (const field of type.fields) {
      if (hides.has(field.id)) continue;
      const where = { typeId: type.id, fieldId: field.id };
      const closed = locked.has(field.id) || hid.has(field.id);
      const open = !locks.has(field.id) && field.computed === undefined;
      if (reads && hid.has(field.id)) out.seen.push(where);
      else if (writes && closed && open) out.writable.push(where);
    }
  }
  return out;
}

/** A role that sees other fields again with a field whose tags change, and which ones. */
export interface AlsoSeen {
  roleId: string;
  name: RoleBody['name'];
  fields: { typeId: string; fieldId: string }[];
  /** Whether the field itself opens too. */
  itself: boolean;
}

/**
 * The fields that open together with a stored field once it is as `field` has it, its tags and its
 * formula: what is calculated from it, in every record type, and the field itself. Empty where the schema cannot be read.
 */
export function alsoSeen(
  objects: readonly LiveObject[],
  field: { id: string; body: FieldBody },
): AlsoSeen[] {
  const before = schemaOf(objects);
  const after = schemaOf(
    objects.map((o) => (o.id === field.id ? ({ ...o, body: field.body } as LiveObject) : o)),
  );
  if (!before || !after) return [];
  return objects.flatMap((role) => {
    if (role.kind !== 'role') return [];
    const { seen } = openedBy(before, role.id, role.body, role.body, after);
    const fields = seen.filter((f) => f.fieldId !== field.id);
    const itself = fields.length < seen.length;
    return seen.length > 0 ? [{ roleId: role.id, name: role.body.name, fields, itself }] : [];
  });
}

/** The tag rules of the whole role, or of one record type. */
export function tagRulesOf(body: RoleBody, typeId?: string): Record<string, FieldAccess> {
  return (typeId === undefined ? body.tagRules : own(body.rules, typeId)?.tags) ?? {};
}

/** `x` with its member `key` set; an empty map takes the member away. */
function withMap<T extends object>(x: T, key: string, map: Record<string, FieldAccess>): T {
  if (Object.keys(map).length > 0) return { ...x, [key]: map };
  const { [key]: _old, ...rest } = x as Record<string, unknown>;
  return rest as T;
}

/**
 * The body with the rule of one tag set, or taken away (`undefined`), for the whole role or for one
 * record type; every other member stays as it is.
 */
export function withTagRule(
  body: RoleBody,
  typeId: string | undefined,
  tag: string,
  access: FieldAccess | undefined,
): RoleBody {
  const { [tag]: _old, ...others } = tagRulesOf(body, typeId);
  const next = access === undefined ? others : { ...tagRulesOf(body, typeId), [tag]: access };
  if (typeId === undefined) return withMap(body, 'tagRules', next);
  const rule: TypeRule = own(body.rules, typeId) ?? {};
  return { ...body, rules: withTypeRule(body.rules, typeId, withMap(rule, 'tags', next)) };
}
