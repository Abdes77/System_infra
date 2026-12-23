// The cases of the tag matrix (design part 12, 2.12 and 5.3; KPI K2 beside the frozen
// `../contract/matrix.test.ts`) and the reference model that says what each of them must give.
// Each of the four single roles of the frozen matrix meets each tag rule twice: with the rule in
// the role itself, and beside a second role that has the rule. A rule stands on the role (every
// type) or on one type, hides or locks, and may stand beside an explicit entry of the same field.
//
// The model is independent of the code it judges: it reads the tag rules and the explicit entries
// of the `RoleDef`s itself, takes the tags of a computed field from the inputs written down in
// `READS`, applies its own "stricter wins" within a role and its own union over the roles, and
// evaluates the conditions with its own small evaluator (design 2.12; permissions.md §1.3, §1.4,
// §2.2 to §2.4, §3.10, §4.1 to §4.3). It imports types only.
import type { AccessRule, FieldDef, RecordTypeDef, SchemaView } from '@erp/records';
import type { FieldAccess, RoleDef, RuleAction, TypeRule } from '../../src/index.ts';

// ---------- the schema ----------

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

const id = (n: number) => `0190dc00-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** The fields of a contact. `number`, `choice` and `money` are those the frozen roles name. */
export const CONTACT_KEYS = [
  'title',
  'number',
  'choice',
  'money',
  'note',
  'company',
  'badge',
  'echo',
  'plain',
  'credit',
] as const;
export type ContactKey = (typeof CONTACT_KEYS)[number];

/** The inputs of each computed field, written down by hand from its formula below. */
const READS: Record<string, readonly { type: 'contact' | 'company'; key: string }[]> = {
  badge: [{ type: 'contact', key: 'number' }],
  // Over a computed field and a field with another tag: it carries both tags.
  echo: [
    { type: 'contact', key: 'badge' },
    { type: 'contact', key: 'choice' },
  ],
  plain: [{ type: 'contact', key: 'title' }],
  // Through a relation: the link and the field of the other type.
  credit: [
    { type: 'contact', key: 'company' },
    { type: 'company', key: 'limit' },
  ],
};

/**
 * The suite's own schema for one storage setting, as declared: a computed field carries no tag
 * here. A `company` (`name`, `limit` tagged financial) and a `contact`. The built-in tags
 * `personal`, `financial` and `secret` and a tenant's own tag `stage` are used; `note` has two.
 */
export function declaredSchema(storage: Storage): SchemaView {
  const base = storage === 'json' ? 0x100 : 0x200;
  const table = storage === 'table';
  const companyId = id(base + 0x10);
  const field = (n: number, key: string, def: Omit<FieldDef, 'id' | 'key'>): FieldDef => ({
    id: id(base + n),
    key,
    ...def,
  });
  const column = (name: string) => (table ? { column: name } : {});
  const company: RecordTypeDef = {
    id: companyId,
    key: `tag_company_${storage}`,
    storage: 'json',
    labelFieldId: id(base + 0x11),
    fields: [
      field(0x11, 'name', { type: 'text' }),
      field(0x12, 'limit', { type: 'number', tags: ['financial'] }),
    ],
  };
  const contact: RecordTypeDef = {
    id: id(base + 0x20),
    key: `tag_contact_${storage}`,
    storage,
    ...(table ? { table: 'rt_sample' } : {}),
    labelFieldId: id(base + 0x21),
    fields: [
      field(0x21, 'title', { type: 'text', ...column('c_text') }),
      field(0x22, 'number', { type: 'number', tags: ['personal'], ...column('c_numeric') }),
      field(0x23, 'choice', {
        type: 'choice',
        options: [{ id: 'todo' }, { id: 'doing' }, { id: 'done' }],
        tags: ['stage'],
      }),
      field(0x24, 'money', { type: 'money', tags: ['financial'], ...column('c_money') }),
      field(0x25, 'note', { type: 'text', tags: ['personal', 'secret'] }),
      field(0x26, 'company', { type: 'reference', targetTypeId: companyId, indexed: true }),
      // Before the field it reads, so its tags need more than one pass over the fields.
      field(0x28, 'echo', { type: 'text', computed: { formula: 'badge & choice & "-e"' } }),
      field(0x27, 'badge', { type: 'text', computed: { formula: 'number & "-b"' } }),
      field(0x29, 'plain', { type: 'text', computed: { formula: 'title & "-p"' } }),
      field(0x2a, 'credit', {
        type: 'text',
        computed: { formula: 'company.limit & "-c"', stored: true },
      }),
    ],
  };
  return { types: [company, contact] };
}

export interface TagTypes {
  company: RecordTypeDef;
  contact: RecordTypeDef;
}
export function typesOf(schema: SchemaView): TagTypes {
  const [company, contact] = schema.types;
  if (!company || !contact) throw new Error('tags: the schema needs two types');
  return { company, contact };
}
/** The id of field `key` of `type`. */
export function idOf(type: RecordTypeDef, key: string): string {
  const found = type.fields.find((f) => f.key === key);
  if (!found) throw new Error(`tags: ${type.key} has no field ${key}`);
  return found.id;
}

// ---------- the records ----------

export interface ModelRow {
  mine: boolean;
  /** By key; an absent key has no value. */
  values: Partial<Record<ContactKey, unknown>>;
}
const MONEY = { amount: 100, currency: 'EUR' };
/** The stored contacts; every one points at the one company, so `credit` has a value. */
export const RECORDS = {
  'own todo': {
    mine: true,
    values: { title: 'a', number: 5, choice: 'todo', money: MONEY, note: 'n1' },
  },
  'own done': { mine: true, values: { title: 'b', choice: 'done', money: MONEY } },
  'their todo': { mine: false, values: { title: 'c', number: 6, choice: 'todo', note: 'n3' } },
  'their done': {
    mine: false,
    values: { title: 'd', number: 7, choice: 'done', money: MONEY, note: 'n4' },
  },
} as const satisfies Record<string, ModelRow>;
export type RecordKey = keyof typeof RECORDS;
export const RECORD_KEYS = Object.keys(RECORDS) as RecordKey[];
/** The record of the set that is saved. */
export const UPDATED: RecordKey = 'own todo';

/** What the two saves of an `update` case and a `create` case submit. */
export const PATCHES = [
  { number: 77, note: 'new', money: { amount: 990, currency: 'USD' } },
  // Apart: the frozen `clerk` may not move a record out of "todo" (§4.3).
  { choice: 'doing' },
] as const satisfies readonly ModelRow['values'][];
export const CREATED = { title: 'e', choice: 'todo', ...PATCHES[0] } as const;

/** A `list` is filtered on "the field has a value", for each of these fields. */
export const FILTERED = [
  'number',
  'choice',
  'money',
  'note',
  'badge',
  'echo',
  'plain',
  'credit',
] as const satisfies readonly ContactKey[];

// ---------- the role sets ----------

const ALLOW: AccessRule = { allow: true };

/** A tag rule as a role has it; `fields` and `type` by key, for the contact. */
interface TagShape {
  role?: Record<string, FieldAccess>;
  type?: Record<string, FieldAccess>;
  company?: Record<string, FieldAccess>;
  fields?: Partial<Record<ContactKey, FieldAccess>>;
}
export const SHAPES: Record<string, TagShape> = {
  'personal hidden on the role': { role: { personal: 'hidden' } },
  'personal locked on the role': { role: { personal: 'readonly' } },
  'financial hidden on the role': { role: { financial: 'hidden' } },
  // The company's `limit` stays open, `credit` over it does not.
  'financial hidden on the type': { type: { financial: 'hidden' } },
  'financial locked on the type': { type: { financial: 'readonly' } },
  // The contact has no entry; `credit` follows its input (§3.10).
  'financial hidden on the company': { company: { financial: 'hidden' } },
  'personal hidden, number locked by hand': {
    role: { personal: 'hidden' },
    fields: { number: 'readonly' },
  },
  'personal locked, number and note hidden by hand': {
    type: { personal: 'readonly' },
    fields: { number: 'hidden', note: 'hidden' },
  },
  'two tags of the note, the type hides': {
    role: { personal: 'readonly' },
    type: { secret: 'hidden' },
  },
  'two tags of the note, the role hides': { role: { personal: 'hidden', secret: 'readonly' } },
  "a tenant's own tag hidden": { role: { stage: 'hidden' } },
  "a tenant's own tag locked": { type: { stage: 'readonly' } },
  'a tag no field has': { role: { unused: 'hidden' }, type: { unused: 'readonly' } },
};

/** The four single roles of the frozen matrix, as its `roleSets` gives them. */
export const SINGLES = ['viewer', 'sales', 'clerk', 'admin'] as const;

export interface RoleSet {
  name: string;
  roles: RoleDef[];
  /** Also run through the store; the others are compared as a policy only (K2's time limit). */
  store: boolean;
}

/** `role` with the tag rule of `shape`, and the company readable. */
function withShape(types: TagTypes, role: RoleDef, shape: TagShape): RoleDef {
  const { company, contact } = types;
  const rule = role.rules[contact.id] as TypeRule;
  const byHand = Object.fromEntries(
    Object.entries(shape.fields ?? {}).map(([k, access]) => [idOf(contact, k), access]),
  );
  const fields = { ...rule.fields, ...byHand };
  return {
    ...role,
    ...(shape.role ? { tagRules: shape.role } : {}),
    rules: {
      [contact.id]: {
        ...rule,
        ...(Object.keys(fields).length > 0 ? { fields } : {}),
        ...(shape.type ? { tags: shape.type } : {}),
      },
      [company.id]: { read: ALLOW, ...(shape.company ? { tags: shape.company } : {}) },
    },
  };
}

/** Every role set: the frozen roles as they are, and with and beside each tag rule. */
export function tagRoleSets(types: TagTypes, frozen: Record<string, RoleDef[]>): RoleSet[] {
  const { company, contact } = types;
  const role = (n: number, rules: RoleDef['rules']): RoleDef => ({
    id: `0190dc00-0000-7000-8000-0000000000${n.toString(16)}`,
    grants: {},
    rules,
  });
  // Reads and writes everything, so the tag rule alone says what is hidden or locked.
  const open = role(0x10, { [contact.id]: { read: ALLOW, create: ALLOW, update: ALLOW } });
  // Hides the computed fields by hand and shows their inputs: beside a role with a tag rule, a
  // computed field is hidden from both only when it carries the tag of its input.
  const masker = role(0x11, {
    [contact.id]: {
      read: ALLOW,
      fields: Object.fromEntries(
        ['badge', 'echo', 'credit'].map((k) => [idOf(contact, k), 'hidden' as const]),
      ),
    },
    [company.id]: { read: ALLOW },
  });
  const singles = SINGLES.map((name) => {
    const [found] = frozen[name] ?? [];
    if (!found) throw new Error(`tags: no frozen role ${name}`);
    return { name, role: found };
  });
  const sets: RoleSet[] = singles.map((s) => ({
    name: `${s.name} alone`,
    roles: [s.role],
    store: true,
  }));
  for (const [shape, def] of Object.entries(SHAPES)) {
    const tagged = withShape(types, open, def);
    for (const s of singles) {
      const roles = [withShape(types, s.role, def)];
      sets.push({ name: `${s.name}, ${shape}`, roles, store: true });
      const name = `${s.name} beside a role, ${shape}`;
      sets.push({ name, roles: [tagged, s.role], store: s.name === 'viewer' });
    }
    sets.push({
      name: `the computed fields hidden by hand beside a role, ${shape}`,
      roles: [tagged, masker],
      store: true,
    });
  }
  return sets;
}

// ---------- the reference model ----------

type Mode = 'open' | FieldAccess;
const RANK: Record<Mode, number> = { open: 0, readonly: 1, hidden: 2 };
const stricter = (a: Mode, b: Mode): Mode => (RANK[a] >= RANK[b] ? a : b);

type Json = Record<string, unknown>;
/** The conditions of the frozen roles: `ownerId = user.id` and `<field> = <literal>`. */
function holds(type: RecordTypeDef, rule: AccessRule, row: ModelRow): boolean {
  if (rule.when === undefined) return true;
  const node = rule.when.root as unknown as { op: string; left: Json; right: Json };
  const field = node.left?.field;
  if (node.op !== 'eq' || typeof field !== 'string') throw new Error('tags: unknown condition');
  if (field === 'ownerId' && node.right.var === 'user.id') return row.mine;
  const key = type.fields.find((f) => f.id === field)?.key as ContactKey | undefined;
  if (key === undefined || !('value' in node.right)) throw new Error('tags: unknown condition');
  return row.values[key] !== undefined && row.values[key] === node.right.value;
}

export type FieldState = 'new' | 'old' | 'none';
/** A save: each submitted field as stored and as returned, and what else the answer shows. */
export type Saved = {
  stored: Record<string, FieldState>;
  returned: Record<string, FieldState>;
  computed: string[];
};
export type GetOutcome = 'forbidden' | 'absent' | { shown: ContactKey[] };
export type ListOutcome = 'forbidden' | 'refused' | RecordKey[];
export type SaveOutcome = 'forbidden' | 'not_found' | Saved;
/** The computed fields a save has at once; `credit` reads another record and follows later. */
export const COMPUTED_ON_SAVE = ['badge', 'echo', 'plain'] as const;

/** The entries of a type in the policy: which fields are hidden, and which are only locked. */
export interface PolicyFields {
  hidden: string[];
  readonly: string[];
}

export function tagModel(types: TagTypes, roles: RoleDef[]) {
  const { company, contact } = types;
  const typeOf = { company, contact };

  /** The tags of a field: its own, or for a computed field those of all its inputs. */
  const tagsOf = (kind: 'company' | 'contact', key: string): string[] => {
    const inputs = kind === 'contact' ? READS[key] : undefined;
    if (inputs) return inputs.flatMap((i) => tagsOf(i.type, i.key));
    return typeOf[kind].fields.find((f) => f.key === key)?.tags ?? [];
  };
  /** One role on one field: the strictest of its explicit entry and its rule for each tag. */
  const modeFor = (role: RoleDef, kind: 'company' | 'contact', key: string): Mode => {
    const rule = role.rules[typeOf[kind].id];
    let mode: Mode = rule?.fields?.[idOf(typeOf[kind], key)] ?? 'open';
    for (const tag of tagsOf(kind, key)) {
      mode = stricter(mode, role.tagRules?.[tag] ?? 'open');
      mode = stricter(mode, rule?.tags?.[tag] ?? 'open');
    }
    return mode;
  };
  const allowing = (kind: 'company' | 'contact', ...actions: RuleAction[]) =>
    roles.filter((r) => actions.some((a) => r.rules[typeOf[kind].id]?.[a]?.allow === true));

  /** Union: hidden when every role that reads the type hides it. */
  const marked = (kind: 'company' | 'contact', key: string): boolean => {
    const readers = allowing(kind, 'read');
    return readers.length > 0 && readers.every((r) => modeFor(r, kind, key) === 'hidden');
  };
  /** Union: not writable when every role that writes the type hides or locks it. */
  const shut = (kind: 'company' | 'contact', key: string): boolean => {
    const writers = allowing(kind, 'create', 'update');
    return writers.length > 0 && writers.every((r) => modeFor(r, kind, key) !== 'open');
  };
  /** What the store hides: also a computed field with an input the roles cannot see (§3.10). */
  const hidden = (key: string): boolean =>
    marked('contact', key) ||
    (READS[key] ?? []).some((i) =>
      i.type === 'contact'
        ? hidden(i.key)
        : allowing(i.type, 'read').length === 0 || marked(i.type, i.key),
    );
  const locked = (key: string) => hidden(key) || shut('contact', key);
  const may = (action: RuleAction, row: ModelRow) =>
    allowing('contact', action).some((r) =>
      holds(contact, r.rules[contact.id]?.[action] as AccessRule, row),
    );

  const fieldsOfPolicy = (kind: 'company' | 'contact'): PolicyFields => {
    const { fields } = typeOf[kind];
    const ids = (keep: (key: string) => boolean) =>
      fields
        .filter((f) => keep(f.key))
        .map((f) => f.id)
        .sort();
    return {
      hidden: ids((k) => marked(kind, k)),
      readonly: ids((k) => !marked(kind, k) && shut(kind, k)),
    };
  };

  const get = (record: RecordKey): GetOutcome => {
    if (allowing('contact', 'read').length === 0) return 'forbidden';
    const row: ModelRow = RECORDS[record];
    if (!may('read', row)) return 'absent';
    const has = (k: ContactKey) => k in READS || k === 'company' || row.values[k] !== undefined;
    return { shown: CONTACT_KEYS.filter((k) => has(k) && !hidden(k)) };
  };
  const list = (field: ContactKey): ListOutcome => {
    if (allowing('contact', 'read').length === 0) return 'forbidden';
    if (hidden(field)) return 'refused';
    return RECORD_KEYS.filter((k) => {
      const row: ModelRow = RECORDS[k];
      return may('read', row) && (field in READS || row.values[field] !== undefined);
    });
  };
  /** The answer to a save of `sent` that ends well; `before` is what a field left alone has. */
  const saved = (sent: ModelRow['values'], before: ModelRow['values']): Saved => {
    const stored: Saved['stored'] = {};
    const returned: Saved['returned'] = {};
    for (const key of Object.keys(sent) as ContactKey[]) {
      stored[key] = !locked(key) ? 'new' : before[key] === undefined ? 'none' : 'old';
      returned[key] = hidden(key) ? 'none' : stored[key];
    }
    return { stored, returned, computed: COMPUTED_ON_SAVE.filter((k) => !hidden(k)) };
  };
  const kept = (sent: ModelRow['values']): ModelRow['values'] =>
    Object.fromEntries(Object.entries(sent).filter(([k]) => !locked(k)));
  /** The two saves of `PATCHES`, one after the other, on the record `UPDATED`. */
  const update = (): SaveOutcome[] => {
    let row: ModelRow = RECORDS[UPDATED];
    return PATCHES.map((patch) => {
      if (!may('read', row)) return 'not_found';
      if (!may('update', row)) return 'forbidden';
      const next: ModelRow = { ...row, values: { ...row.values, ...kept(patch) } };
      if (!may('update', next)) return 'forbidden';
      const outcome = saved(patch, row.values);
      row = next;
      return outcome;
    });
  };
  const create = (): SaveOutcome =>
    may('create', { mine: true, values: kept(CREATED) }) ? saved(CREATED, {}) : 'forbidden';

  return { fieldsOfPolicy, get, list, update, create };
}
