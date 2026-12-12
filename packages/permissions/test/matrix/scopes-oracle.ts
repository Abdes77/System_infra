// The cases of the scope matrix (design part 12, 5.3; KPI K2 beside the frozen
// `../contract/matrix.test.ts`) and the reference model that says what each of them must give.
// Role sets with scopes (role variables, design 2.7) and link rules (2.9, 2.10), each alone and
// paired with each of the four single roles of the frozen matrix, run `get`, `list` with a
// filter, `update`, `create` and `remove` on contacts inside and outside the scope.
//
// The model is independent of the code it judges: it reads the `RoleDef`s and the fixture's
// tree and memberships itself, computes the units below and the colleagues from them, follows a
// link by looking at the account's values and the account rule, and evaluates conditions with
// its own small evaluator. It uses neither `expandRoleVars` nor `buildAccessPolicy` nor the
// record store nor `evaluate`, and imports types only.
//
// The model works in keys, not ids: a unit is `'a1'`, a user `'u'`, an account `'open'`. The test
// maps the keys to the ids it made; the roles name no id but field and type ids.
import type { AccessRule, FieldDef, RecordTypeDef, SchemaView } from '@erp/records';
import type { RoleDef, RuleAction, TypeRule } from '../../src/index.ts';

// ---------- the schema ----------

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

const sid = (n: number) => `0190d9c0-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/**
 * The suite's own schema for one storage setting: an `account` type (`name`, `choice` open or
 * closed) and a `contact` type with the three fields of the frozen roles (`number`, `choice`,
 * `money`), an `orgUnit` field `unit` (indexed on `json` storage only), a `reference` field
 * `account` and a `multiReference` field `accounts`, both to the account type.
 */
export function scopesSchema(storage: Storage): SchemaView {
  const base = storage === 'json' ? 0x100 : 0x200;
  const table = storage === 'table' ? { table: 'rt_sample' } : {};
  const accountId = sid(base + 0x10);
  const field = (n: number, key: string, def: Omit<FieldDef, 'id' | 'key'>): FieldDef => ({
    id: sid(base + n),
    key,
    ...def,
  });
  const account: RecordTypeDef = {
    id: accountId,
    key: `scope_account_${storage}`,
    storage,
    ...table,
    labelFieldId: sid(base + 0x11),
    fields: [
      field(0x11, 'name', { type: 'text' }),
      field(0x12, 'choice', { type: 'choice', options: [{ id: 'open' }, { id: 'closed' }] }),
    ],
  };
  const contact: RecordTypeDef = {
    id: sid(base + 0x20),
    key: `scope_contact_${storage}`,
    storage,
    ...table,
    labelFieldId: sid(base + 0x21),
    fields: [
      field(0x21, 'number', { type: 'number' }),
      field(0x22, 'choice', {
        type: 'choice',
        options: [{ id: 'todo' }, { id: 'doing' }, { id: 'done' }],
      }),
      field(0x23, 'money', { type: 'money' }),
      field(0x24, 'unit', { type: 'orgUnit', ...(storage === 'json' ? { indexed: true } : {}) }),
      field(0x25, 'account', { type: 'reference', targetTypeId: accountId }),
      field(0x26, 'accounts', { type: 'multiReference', targetTypeId: accountId }),
    ],
  };
  return { types: [account, contact] };
}

export interface ScopeTypes {
  account: RecordTypeDef;
  contact: RecordTypeDef;
}
export function typesOf(schema: SchemaView): ScopeTypes {
  const [account, contact] = schema.types;
  if (!account || !contact) throw new Error('scopes: the schema needs two types');
  return { account, contact };
}
/** The id of field `key` of `type`. */
export function idOf(type: RecordTypeDef, key: string): string {
  const found = type.fields.find((f) => f.key === key);
  if (!found) throw new Error(`scopes: ${type.key} has no field ${key}`);
  return found.id;
}

// ---------- the organisation ----------

/**
 * The tree:  root ─ a ─ a1 ─ a1x
 *                 ├ b ─ b1
 *                 └ c
 */
export const UNITS = {
  root: null,
  a: 'root',
  a1: 'a',
  a1x: 'a1',
  b: 'root',
  b1: 'b',
  c: 'root',
} as const satisfies Record<string, string | null>;
export type UnitKey = keyof typeof UNITS;

export type UserKey = 'u' | 'w' | 'p' | 'q' | 's' | 't' | 'v' | 'x';
export const USERS: readonly UserKey[] = ['u', 'w', 'p', 'q', 's', 't', 'v', 'x'];
export interface MemberUnit {
  unit: UnitKey;
  primary: boolean;
  includeBelow: boolean;
}
/**
 * `u` (the main actor) holds `a` with the units below it and `b` without them; `w` holds no unit
 * and is only in a group; the others own records: `p` in `a1` (below `u`), `q` in `c` and in
 * `u`'s and `w`'s group, `s` in `root` (above), `t` in `b1` (below `b`, which `u` holds without
 * the units below), `v` in `b`, `x` nowhere.
 */
export const MEMBERSHIPS: Record<UserKey, MemberUnit[]> = {
  u: [
    { unit: 'a', primary: true, includeBelow: true },
    { unit: 'b', primary: false, includeBelow: false },
  ],
  w: [],
  p: [{ unit: 'a1', primary: true, includeBelow: true }],
  q: [{ unit: 'c', primary: true, includeBelow: true }],
  s: [{ unit: 'root', primary: true, includeBelow: true }],
  t: [{ unit: 'b1', primary: true, includeBelow: true }],
  v: [{ unit: 'b', primary: true, includeBelow: true }],
  x: [],
};
export const GROUPS: Record<string, UserKey[]> = { g1: ['u', 'w', 'q'] };

/** The model's own attributes of a user (design 2.7), in keys, each list ascending. */
export interface ModelAttributes {
  orgUnits: string[];
  orgUnitsBelow: string[];
  groups: string[];
  colleagues: string[];
  primaryOrgUnit: string | null;
}

/** `unit` and every unit under it, by walking up from each unit of the tree. */
function subtree(unit: UnitKey): UnitKey[] {
  const keys = Object.keys(UNITS) as UnitKey[];
  return keys.filter((k) => {
    for (let at: UnitKey | null = k; at !== null; at = UNITS[at]) if (at === unit) return true;
    return false;
  });
}

export function attributesOf(user: UserKey): ModelAttributes {
  const mine = MEMBERSHIPS[user];
  const below = new Set<string>();
  for (const m of mine) {
    below.add(m.unit);
    if (m.includeBelow) for (const k of subtree(m.unit)) below.add(k);
  }
  const groups = Object.keys(GROUPS).filter((g) => GROUPS[g]?.includes(user));
  const colleagues = new Set<string>([user]);
  for (const other of USERS) {
    if (MEMBERSHIPS[other].some((m) => below.has(m.unit))) colleagues.add(other);
    if (groups.some((g) => GROUPS[g]?.includes(other))) colleagues.add(other);
  }
  const sorted = (xs: Iterable<string>) => [...new Set(xs)].sort();
  return {
    orgUnits: sorted(mine.map((m) => m.unit)),
    orgUnitsBelow: sorted(below),
    groups: sorted(groups),
    colleagues: sorted(colleagues),
    primaryOrgUnit: mine.find((m) => m.primary)?.unit ?? null,
  };
}

// ---------- the records ----------

export type AccountKey = 'open' | 'closed';
/** The accounts: the account read rule admits `open` only. */
export const ACCOUNTS: Record<AccountKey, { choice: AccountKey }> = {
  open: { choice: 'open' },
  closed: { choice: 'closed' },
};

/** A contact in keys: its owner, unit, choice and the accounts it points at. */
export interface ContactSeed {
  owner: UserKey;
  unit: UnitKey | null;
  choice: 'todo' | 'doing' | 'done';
  account: AccountKey | null;
  accounts: AccountKey[];
}
export const NUMBER = 5;
export const MONEY = { amount: 100, currency: 'EUR' };

/** The stored contacts, seen from `u` (and `w`). */
export const RECORDS = {
  'own, in my unit': { owner: 'u', unit: 'a', choice: 'todo', account: 'open', accounts: [] },
  'two units below mine': {
    owner: 'x',
    unit: 'a1x',
    choice: 'done',
    account: 'closed',
    accounts: ['open'],
  },
  'below a unit held without the units below': {
    owner: 't',
    unit: 'b1',
    choice: 'todo',
    account: 'open',
    accounts: ['closed'],
  },
  'in the unit held without the units below': {
    owner: 'v',
    unit: 'b',
    choice: 'done',
    account: 'closed',
    accounts: ['closed'],
  },
  "a group colleague's, in another unit": {
    owner: 'q',
    unit: 'c',
    choice: 'todo',
    account: 'closed',
    accounts: ['open', 'closed'],
  },
  'in the unit above': {
    owner: 's',
    unit: 'root',
    choice: 'done',
    account: 'open',
    accounts: ['open'],
  },
  "a unit colleague's, in another unit": {
    owner: 'p',
    unit: 'c',
    choice: 'done',
    account: null,
    accounts: [],
  },
  'without a unit': { owner: 'x', unit: null, choice: 'todo', account: 'closed', accounts: [] },
} as const satisfies Record<string, ContactSeed>;
export type RecordKey = keyof typeof RECORDS;

/** A change or a new contact in keys: `unit` a unit key, the link fields account keys. */
export type KeyValues = Partial<{
  number: number;
  choice: string;
  unit: UnitKey;
  account: AccountKey;
  accounts: AccountKey[];
}>;

/** The updates of the matrix: the change and the field whose state the case reports. */
export const CHANGES = {
  number: { values: { number: 77 }, field: 'number' },
  'move to another unit': { values: { unit: 'c' }, field: 'unit' },
  'move below my unit': { values: { unit: 'a1' }, field: 'unit' },
  'relink to the closed account': {
    values: { account: 'closed', accounts: ['closed'] },
    field: 'account',
  },
  'relink to the open account': { values: { account: 'open' }, field: 'account' },
  // The `multiReference` field alone: the new row is judged through its new link rows
  // (permissions.md §4.3 step 4).
  'keep only the closed account': { values: { accounts: ['closed'] }, field: 'accounts' },
  'keep only the open account': { values: { accounts: ['open'] }, field: 'accounts' },
} as const satisfies Record<string, { values: KeyValues; field: string }>;
export type ChangeKey = keyof typeof CHANGES;
/** Every record is updated with `number`; these records get the other changes too. */
const MORE_CHANGES: Partial<Record<RecordKey, ChangeKey[]>> = {
  'own, in my unit': ['move to another unit', 'relink to the closed account'],
  'two units below mine': ['move to another unit', 'relink to the open account'],
  'below a unit held without the units below': ['keep only the open account'],
  'in the unit held without the units below': ['move below my unit'],
  "a group colleague's, in another unit": [
    'keep only the closed account',
    'keep only the open account',
  ],
  'in the unit above': ['relink to the closed account'],
};

/** The new contacts of the matrix; the case reports the state of `unit`. */
export const CREATES = {
  'in my unit, open account': {
    number: 9,
    choice: 'todo',
    unit: 'a',
    account: 'open',
    accounts: ['open'],
  },
  'in another unit, closed account': {
    number: 9,
    choice: 'todo',
    unit: 'c',
    account: 'closed',
    accounts: ['closed'],
  },
  'below my unit, doing, one open account of two': {
    number: 9,
    choice: 'doing',
    unit: 'a1x',
    account: 'closed',
    accounts: ['closed', 'open'],
  },
  'without a unit or account': { number: 9, choice: 'doing' },
} as const satisfies Record<string, KeyValues>;
export type CreateKey = keyof typeof CREATES;

/** The contact fields a `get` may show. */
export const CONTACT_KEYS = ['number', 'choice', 'money', 'unit', 'account', 'accounts'] as const;

// ---------- the role sets ----------

type Json = Record<string, unknown>;
const cond = (root: Json) => ({ v: 1, root }) as unknown as AccessRule['when'];
const rule = (root: Json): AccessRule => ({ allow: true, when: cond(root) });
const inVar = (field: string, name: string): Json => ({
  op: 'in',
  left: { field },
  right: [{ var: name }],
});
const fieldEq = (field: string, value: string): Json => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const scopeRole = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: `0190d9c0-0000-7000-8000-0000000000${n.toString(16).padStart(2, '0')}`,
  grants: {},
  rules,
});

/** A scope role and the user who holds it. */
export interface ScopeRole {
  actor: UserKey;
  role: RoleDef;
}

/** The scope roles (design part 12, 5.3), keyed by the name of the role set. */
export function scopeRoles({ account, contact }: ScopeTypes): Record<string, ScopeRole> {
  const unit = idOf(contact, 'unit');
  const below = rule(inVar(unit, 'user.orgUnitsBelow'));
  const units = rule(inVar(unit, 'user.orgUnits'));
  const colleagues = rule(inVar('ownerId', 'user.colleagues'));
  const own = rule({ op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } });
  const byAccount: AccessRule = { allow: true, via: [{ field: idOf(contact, 'account') }] };
  const byAccounts: AccessRule = { allow: true, via: [{ field: idOf(contact, 'accounts') }] };
  // The account read rule of both link roles is conditional: open accounts only.
  const openAccounts: TypeRule = { read: rule(fieldEq(idOf(account, 'choice'), 'open')) };
  const unitsBelow = scopeRole(0x10, {
    [contact.id]: { read: below, create: below, update: below, delete: below },
  });
  const colleaguesRole = scopeRole(0x12, {
    [contact.id]: { read: colleagues, create: colleagues, update: colleagues, delete: own },
  });
  return {
    'my units and below': { actor: 'u', role: unitsBelow },
    'my units': {
      actor: 'u',
      role: scopeRole(0x11, { [contact.id]: { read: units, update: units } }),
    },
    colleagues: { actor: 'u', role: colleaguesRole },
    // `w` holds no unit: their colleagues come from their group alone.
    "my groups' colleagues": { actor: 'w', role: colleaguesRole },
    // An empty unit list: `in` with no entry admits nothing.
    'my units and below, holding no unit': { actor: 'w', role: unitsBelow },
    // The scope condition reads `unit`, which the role itself hides.
    'my units and below, unit hidden': {
      actor: 'u',
      role: scopeRole(0x13, {
        [contact.id]: { read: below, update: below, fields: { [unit]: 'hidden' } },
      }),
    },
    'via account (reference)': {
      actor: 'u',
      role: scopeRole(0x14, {
        [contact.id]: { read: byAccount, create: byAccount, update: byAccount, delete: byAccount },
        [account.id]: openAccounts,
      }),
    },
    'via accounts (multiReference)': {
      actor: 'u',
      role: scopeRole(0x15, {
        [contact.id]: {
          read: byAccounts,
          create: byAccounts,
          // A branch with its own condition: not on done contacts.
          update: {
            ...byAccounts,
            when: cond({ op: 'not', arg: fieldEq(idOf(contact, 'choice'), 'done') }),
          },
        },
        [account.id]: openAccounts,
      }),
    },
  };
}

/** The four single roles of the frozen matrix, as its `roleSets` gives them. */
export const SINGLES = ['viewer', 'sales', 'clerk', 'admin'] as const;

export interface RoleSet {
  name: string;
  actor: UserKey;
  roles: RoleDef[];
}
/** Each scope role alone and paired with each of the four single roles. */
export function scopeRoleSets(types: ScopeTypes, singles: Record<string, RoleDef[]>): RoleSet[] {
  const sets: RoleSet[] = [];
  for (const [name, { actor, role }] of Object.entries(scopeRoles(types))) {
    sets.push({ name, actor, roles: [role] });
    for (const single of SINGLES) {
      const [other] = singles[single] ?? [];
      if (!other) throw new Error(`scopes: no frozen role ${single}`);
      sets.push({ name: `${name} and ${single}`, actor, roles: [role, other] });
    }
  }
  return sets;
}

// ---------- the reference model ----------

/** A row in keys: the owner and the values keyed by field id. */
export interface ModelRow {
  ownerId: string;
  values: Record<string, unknown>;
}

/** The values of a seed or a change, keyed by field id, in keys. */
export function keyValues(
  type: RecordTypeDef,
  values: Record<string, unknown>,
): ModelRow['values'] {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0))
      .map(([k, v]) => [idOf(type, k), v]),
  );
}
/** A stored contact as the model sees it. */
export const contactRow = (type: RecordTypeDef, seed: ContactSeed): ModelRow => {
  const { owner, ...rest } = seed;
  return { ownerId: owner, values: keyValues(type, { number: NUMBER, money: MONEY, ...rest }) };
};

/** The value of an operand on a row for a user: a single value, or a list for a list variable. */
function operand(o: unknown, row: ModelRow, user: UserKey): unknown {
  const x = o as Json;
  if ('value' in x) return x.value;
  if ('field' in x) {
    const field = x.field as string;
    if (field === 'ownerId') return row.ownerId;
    return row.values[field] ?? null;
  }
  if ('var' in x) {
    const attrs = attributesOf(user);
    switch (x.var) {
      case 'user.id':
        return user;
      case 'user.orgUnits':
        return attrs.orgUnits;
      case 'user.orgUnitsBelow':
        return attrs.orgUnitsBelow;
      case 'user.groups':
        return attrs.groups;
      case 'user.colleagues':
        return attrs.colleagues;
      case 'user.primaryOrgUnit':
        return attrs.primaryOrgUnit;
    }
  }
  throw new Error(`scopes: unknown operand ${JSON.stringify(o)}`);
}

/** The model's evaluator: the operators the roles of this suite use (records.md §4.5). */
function holdsNode(node: Json, row: ModelRow, user: UserKey): boolean {
  const args = (node.args ?? []) as Json[];
  switch (node.op) {
    case 'and':
      return args.every((a) => holdsNode(a, row, user));
    case 'or':
      return args.some((a) => holdsNode(a, row, user));
    case 'not':
      return !holdsNode(node.arg as Json, row, user);
    case 'eq': {
      const left = operand(node.left, row, user);
      const right = operand(node.right, row, user);
      return left !== null && right !== null && left === right;
    }
    case 'in': {
      const left = operand(node.left, row, user);
      if (left === null) return false;
      const entries = (node.right as unknown[]).flatMap((e) => {
        const v = operand(e, row, user);
        return Array.isArray(v) && 'var' in (e as Json) ? v : [v];
      });
      return entries.includes(left);
    }
  }
  throw new Error(`scopes: unknown operator ${String(node.op)}`);
}
const holds = (when: unknown, row: ModelRow, user: UserKey): boolean =>
  when === undefined || holdsNode((when as { root: Json }).root, row, user);

function model(roles: RoleDef[], types: ScopeTypes, user: UserKey) {
  const { account, contact } = types;
  const rulesOf = (typeId: string): TypeRule[] =>
    roles.map((r) => r.rules[typeId]).filter((r): r is TypeRule => r !== undefined);
  const contactRules = rulesOf(contact.id);
  const allowing = (action: RuleAction) => contactRules.filter((r) => r[action]?.allow === true);
  const accountRow = (key: string): ModelRow => ({
    ownerId: 'x',
    values: keyValues(account, ACCOUNTS[key as AccountKey]),
  });
  /** The account read rule, its own link rules not followed (one step, design 2.9). */
  const accountReadable = (key: unknown): boolean =>
    typeof key === 'string' &&
    rulesOf(account.id).some(
      (r) =>
        r.read?.allow === true &&
        r.read.via === undefined &&
        holds(r.read.when, accountRow(key), user),
    );
  const kindOf = (fieldId: string) => contact.fields.find((f) => f.id === fieldId)?.type;
  /** A link holds when the account (or one of the accounts) the field points at is readable. */
  const linked = (fieldId: string, row: ModelRow): boolean => {
    const value = row.values[fieldId];
    if (kindOf(fieldId) === 'multiReference') {
      return Array.isArray(value) && value.some(accountReadable);
    }
    return kindOf(fieldId) === 'reference' && accountReadable(value);
  };
  /** Union: one role allows the action on this row, by its condition or by one of its links. */
  const may = (action: RuleAction, row: ModelRow) =>
    allowing(action).some((r) => {
      const a = r[action] as AccessRule;
      if (a.via === undefined) return holds(a.when, row, user);
      return holds(a.when, row, user) && a.via.some((b) => linked(b.field, row));
    });
  const hidden = (field: string) =>
    allowing('read').length > 0 && allowing('read').every((r) => r.fields?.[field] === 'hidden');
  const writers = contactRules.filter((r) => r.create?.allow === true || r.update?.allow === true);
  const locked = (field: string) =>
    hidden(field) || (writers.length > 0 && writers.every((r) => r.fields?.[field] !== undefined));
  return { allowing, may, hidden, locked };
}

export type FieldState = 'new' | 'old' | 'none';
export type Outcome =
  | 'forbidden' // ForbiddenError, nothing stored or changed
  | 'not_found' // NotFoundError, nothing changed
  | 'absent' // `get` returned null
  | 'refused' // a ValidationError `unknown_field` (a filter on a hidden field)
  | 'deleted'
  | { shown: string[] } // `get`: the keys of the fields the row has
  | { listed: boolean } // `list` filtered on the record's unit: the record is in the page
  | { stored: FieldState; returned: FieldState }; // a save: the case's field afterwards

export interface ScopeCase {
  name: string;
  set: string;
  actor: UserKey;
  roles: RoleDef[];
  action: 'get' | 'list' | 'update' | 'remove' | 'create';
  record?: RecordKey;
  change?: ChangeKey;
  create?: CreateKey;
  expected: Outcome;
}

function expectedOf(types: ScopeTypes, c: Omit<ScopeCase, 'expected'>): Outcome {
  const { contact } = types;
  const m = model(c.roles, types, c.actor);
  if (c.action === 'create') {
    const sent = keyValues(contact, CREATES[c.create as CreateKey]);
    const kept = Object.fromEntries(Object.entries(sent).filter(([id]) => !m.locked(id)));
    if (!m.may('create', { ownerId: c.actor, values: kept })) return 'forbidden';
    const unit = idOf(contact, 'unit');
    const state: FieldState = kept[unit] === undefined ? 'none' : 'new';
    return { stored: state, returned: m.hidden(unit) ? 'none' : state };
  }
  const seed: ContactSeed = RECORDS[c.record as RecordKey];
  const row = contactRow(contact, seed);
  if (c.action === 'get') {
    if (m.allowing('read').length === 0) return 'forbidden';
    if (!m.may('read', row)) return 'absent';
    const shown = CONTACT_KEYS.filter(
      (k) => row.values[idOf(contact, k)] !== undefined && !m.hidden(idOf(contact, k)),
    );
    return { shown: [...shown] };
  }
  if (c.action === 'list') {
    if (m.allowing('read').length === 0) return 'forbidden';
    if (m.hidden(idOf(contact, 'unit'))) return 'refused';
    return { listed: m.may('read', row) };
  }
  if (!m.may('read', row)) return 'not_found';
  if (c.action === 'remove') return m.may('delete', row) ? 'deleted' : 'forbidden';
  if (!m.may('update', row)) return 'forbidden';
  const change = CHANGES[c.change as ChangeKey];
  const field = idOf(contact, change.field);
  const sent = keyValues(contact, change.values);
  const kept = Object.fromEntries(Object.entries(sent).filter(([id]) => !m.locked(id)));
  const next: ModelRow = { ...row, values: { ...row.values, ...kept } };
  if (!m.may('update', next)) return 'forbidden';
  if (m.locked(field)) return { stored: 'old', returned: m.hidden(field) ? 'none' : 'old' };
  return { stored: 'new', returned: 'new' };
}

/** Every case of one storage setting: role set × (record × action, change, new contact). */
export function scopeCases(types: ScopeTypes, singles: Record<string, RoleDef[]>): ScopeCase[] {
  const cases: Omit<ScopeCase, 'expected'>[] = [];
  for (const { name: set, actor, roles } of scopeRoleSets(types, singles)) {
    const base = { set, actor, roles };
    for (const record of Object.keys(RECORDS) as RecordKey[]) {
      cases.push({ ...base, name: `${set}: get ${record}`, action: 'get', record });
      cases.push({ ...base, name: `${set}: list by unit, ${record}`, action: 'list', record });
      for (const change of ['number', ...(MORE_CHANGES[record] ?? [])] as ChangeKey[]) {
        const name = `${set}: update ${record}, ${change}`;
        cases.push({ ...base, name, action: 'update', record, change });
      }
      cases.push({ ...base, name: `${set}: remove ${record}`, action: 'remove', record });
    }
    for (const create of Object.keys(CREATES) as CreateKey[]) {
      cases.push({ ...base, name: `${set}: create ${create}`, action: 'create', create });
    }
  }
  return cases.map((c) => ({ ...c, expected: expectedOf(types, c) }));
}
