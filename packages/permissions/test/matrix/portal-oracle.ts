// The cases of the portal's permission matrix (design part 20, 2.11 and 5.3; spec Q20.29; KPI K2
// beside the frozen `../contract/matrix.test.ts`) and the reference model that says what each of
// them must give. The role sets of a customer portal, whose rules name the linked record
// (`user.portalRecord`) and follow one link (`via`), run `get`, `list` with a filter, `create`,
// `update` and `remove` on the linked record, on another record of its type and on the lines
// (invoices) and tickets of either.
//
// The cases of a public link (design part 20, 2.19 and 5.3; T20DS02a) run the same role sets once
// more, for subjects that are links: what the role reads, but of the linked record's type that
// record only, of another type only what each reading rule ties to the record, and no write. The
// model says so by itself: which rule is tied it reads from the `RoleDef`s.
//
// The model is independent of the code it judges: it reads the `RoleDef`s, puts the linked record
// of the subject in the place of `user.portalRecord` itself, follows the one `via` step itself
// from the rows below, and evaluates conditions with its own small evaluator. It uses neither
// `expandRoleVars` nor `buildAccessPolicy` nor `restrictRecord` nor the record store nor
// `evaluate`, and imports types only. The clauses it follows (docs/contracts/permissions.md):
// §1.3, §1.5, §2.1 to §2.4, §3.1, §3.2, §3.4, §3.5, §4.1 to §4.3.
//
// The model works in keys, not ids: a record is `'account A'`, a subject `'customer of A'`. The
// test maps the keys to the ids it made; the roles name no id but field and type ids.
import type { AccessRule, FieldDef, RecordTypeDef, SchemaView } from '@erp/records';
import type { RoleDef, RuleAction, TypeRule } from '../../src/index.ts';

type Json = Record<string, unknown>;

// ---------- the schema ----------

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];
/** The types the cases of the portal users run on; those of a link run on all of them. */
const PORTAL_TYPE_KEYS = ['account', 'invoice', 'ticket'] as const;
export const TYPE_KEYS = [...PORTAL_TYPE_KEYS, 'project', 'note'] as const;
export type TypeKey = (typeof TYPE_KEYS)[number];
export type PortalTypes = Record<TypeKey, RecordTypeDef>;
/** The field that points at the account (a project: at several); an account and a note have none. */
export const LINK: Partial<Record<TypeKey, string>> = {
  invoice: 'customer',
  ticket: 'account',
  project: 'accounts',
};

const linkKey = (type: TypeKey): string => {
  const key = LINK[type];
  if (!key) throw new Error(`portal: ${type} points at no account`);
  return key;
};

const sid = (n: number) => `0190da70-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/**
 * The suite's own types for one storage setting. Each has the three fields of the frozen roles
 * (`number`, `choice`, `money`); an invoice has a reference `customer` and a ticket a reference
 * `account`, both to the account type; a project has a multi-reference `accounts` to it, a note
 * nothing. On `table` storage every field but `choice` and `accounts` has a column.
 */
export function portalTypes(storage: Storage): PortalTypes {
  const base = storage === 'json' ? 0x100 : 0x200;
  const accountId = sid(base + 0x10);
  const type = (n: number, key: TypeKey): RecordTypeDef => {
    const field = (i: number, name: string, def: Partial<FieldDef>, column: string): FieldDef =>
      ({
        id: sid(base + n + i),
        key: name,
        ...def,
        ...(storage === 'table' && column ? { column } : {}),
      }) as FieldDef;
    const options = [{ id: 'todo' }, { id: 'doing' }, { id: 'done' }];
    return {
      id: sid(base + n),
      key: `portal_${key}_${storage}`,
      storage,
      ...(storage === 'table' ? { table: 'rt_sample' } : {}),
      fields: [
        field(1, 'number', { type: 'number' }, 'c_numeric'),
        field(2, 'choice', { type: 'choice', options }, ''),
        field(3, 'money', { type: 'money' }, 'c_money'),
        ...(key === 'invoice' || key === 'ticket'
          ? [field(4, linkKey(key), { type: 'reference', targetTypeId: accountId }, 'c_uuid')]
          : []),
        ...(key === 'project'
          ? [field(4, linkKey(key), { type: 'multiReference', targetTypeId: accountId }, '')]
          : []),
      ],
    };
  };
  return {
    account: type(0x10, 'account'),
    invoice: type(0x20, 'invoice'),
    ticket: type(0x30, 'ticket'),
    project: type(0x40, 'project'),
    note: type(0x50, 'note'),
  };
}
export const schemaOf = (types: PortalTypes): SchemaView => ({
  types: TYPE_KEYS.map((k) => types[k]),
});
/** The id of field `key` of `type`. */
export function idOf(type: RecordTypeDef, key: string): string {
  const found = type.fields.find((f) => f.key === key);
  if (!found) throw new Error(`portal: ${type.key} has no field ${key}`);
  return found.id;
}

// ---------- the subjects ----------

/**
 * Who asks. `linked` is the record a portal user stands for, `null` for a portal user without one;
 * a member has no such member at all (§2.1). `a deleted account` is one more portal user: only for
 * them does the line of a deleted customer name their own linked record. The last ones are public
 * links (`link`): their `user.id` is the id of the link, and their access is narrowed to the record.
 */
export const SUBJECTS = {
  'customer of A': { linked: 'account A' },
  'customer of B': { linked: 'account B' },
  'customer without a record': { linked: null },
  'customer of a deleted account': { linked: 'deleted account' },
  member: {},
  'link to A': { linked: 'account A', link: true },
  'link to B': { linked: 'account B', link: true },
  'link to a deleted account': { linked: 'deleted account', link: true },
} as const satisfies Record<string, { linked?: string | null; link?: true }>;
export type SubjectKey = keyof typeof SUBJECTS;
export const SUBJECT_KEYS = Object.keys(SUBJECTS) as SubjectKey[];
/** True for a public link. */
export const isLink = (subject: SubjectKey): boolean => 'link' in SUBJECTS[subject];
const LINK_KEYS = SUBJECT_KEYS.filter(isLink);
const PORTAL_SUBJECT_KEYS = SUBJECT_KEYS.filter((s) => !isLink(s));
/** The key of the account a subject is linked to; `undefined` for a member. */
export const linkedOf = (subject: SubjectKey): AccountKey | null | undefined => {
  const of: { linked?: AccountKey | null } = SUBJECTS[subject];
  return of.linked;
};

// ---------- the records ----------

export type AccountKey = 'account A' | 'account B' | 'deleted account';
export interface Seed {
  type: TypeKey;
  owner: SubjectKey;
  number: number;
  choice: 'todo' | 'doing' | 'done';
  /** The account (of a project: accounts) the link field points at; `null` for none. */
  link?: AccountKey | readonly AccountKey[] | null;
  deleted?: true;
}
export const MONEY = { amount: 100, currency: 'EUR' };

/**
 * The stored records. The choices keep the ways to a record apart: the frozen `clerk` reads what
 * is `todo`, so account B and the deleted account by themselves, but the lines and tickets of B
 * (`done`) only through their link, and the line of the deleted account (`done`) not at all.
 */
export const RECORDS = {
  'account A': { type: 'account', owner: 'customer of A', number: 5, choice: 'done' },
  'account B': { type: 'account', owner: 'customer of B', number: 6, choice: 'todo' },
  'deleted account': { type: 'account', owner: 'member', number: 5, choice: 'todo', deleted: true },
  'invoice of A': {
    type: 'invoice',
    owner: 'customer of A',
    number: 5,
    choice: 'done',
    link: 'account A',
  },
  'invoice of B': {
    type: 'invoice',
    owner: 'customer of B',
    number: 5,
    choice: 'done',
    link: 'account B',
  },
  'invoice without a customer': {
    type: 'invoice',
    owner: 'customer of A',
    number: 6,
    choice: 'todo',
    link: null,
  },
  'invoice of the deleted account': {
    type: 'invoice',
    owner: 'customer of A',
    number: 5,
    choice: 'done',
    link: 'deleted account',
  },
  'ticket of A': {
    type: 'ticket',
    owner: 'customer of A',
    number: 5,
    choice: 'done',
    link: 'account A',
  },
  "ticket of A, the member's": {
    type: 'ticket',
    owner: 'member',
    number: 5,
    choice: 'todo',
    link: 'account A',
  },
  'ticket of B': {
    type: 'ticket',
    owner: 'customer of B',
    number: 5,
    choice: 'done',
    link: 'account B',
  },
  "ticket of B, customer A's": {
    type: 'ticket',
    owner: 'customer of A',
    number: 5,
    choice: 'done',
    link: 'account B',
  },
  'project of A': {
    type: 'project',
    owner: 'member',
    number: 5,
    choice: 'done',
    link: ['account A'],
  },
  // The links own records too, so a rule on the owner shows itself.
  'project of B': {
    type: 'project',
    owner: 'link to A',
    number: 5,
    choice: 'todo',
    link: ['account B'],
  },
  'project of A and B': {
    type: 'project',
    owner: 'member',
    number: 5,
    choice: 'done',
    link: ['account B', 'account A'],
  },
  note: { type: 'note', owner: 'link to A', number: 5, choice: 'todo' },
} as const satisfies Record<string, Seed>;
export type RecordKey = keyof typeof RECORDS;
export const RECORD_KEYS = Object.keys(RECORDS) as RecordKey[];
export const seedOf = (record: RecordKey): Seed => RECORDS[record];

/** The field keys of a type, in its order. */
export const fieldKeys = (type: TypeKey): string[] => [
  'number',
  'choice',
  'money',
  ...(LINK[type] === undefined ? [] : [linkKey(type)]),
];

/** The filter of `list`: `number eq 5`, or "has a money value", refused when it is hidden. */
export type FilterKey = 'number' | 'money';
export const FILTERS: Record<TypeKey, FilterKey> = {
  account: 'number',
  invoice: 'number',
  ticket: 'money',
  project: 'money',
  note: 'number',
};

/** Values by field key; an account by its key. */
export type KeyValues = Partial<Record<string, unknown>>;
const NEW_MONEY = { amount: 990, currency: 'USD' };
/** The updates of the matrix. */
export const CHANGES = {
  values: { number: 77, money: NEW_MONEY },
  'move to B': { account: 'account B' },
  'move to A': { account: 'account A' },
  'move the line to B': { customer: 'account B' },
} as const satisfies Record<string, KeyValues>;
export type ChangeKey = keyof typeof CHANGES;
/**
 * The records that are moved to the other account. Customer A may update the member's ticket and
 * the invoice with the member role only while they are A's: by the value of the field and by the
 * link. So the new row refuses what the stored row allows (§4.3 step 4).
 */
const MOVES: Partial<Record<RecordKey, ChangeKey>> = {
  'invoice of A': 'move the line to B',
  'ticket of A': 'move to B',
  "ticket of A, the member's": 'move to B',
  "ticket of B, customer A's": 'move to A',
};

const made = { number: 9, choice: 'done', money: NEW_MONEY };
/** The new records of the matrix; `done`, so the frozen `clerk` makes one only through a link. */
export const CREATES = {
  'an account': { type: 'account', values: made },
  'an invoice of A': { type: 'invoice', values: { ...made, customer: 'account A' } },
  'a ticket of A': { type: 'ticket', values: { ...made, account: 'account A' } },
  'a ticket of B': { type: 'ticket', values: { ...made, account: 'account B' } },
  'a ticket of the deleted account': {
    type: 'ticket',
    values: { ...made, account: 'deleted account' },
  },
  'a ticket without an account': { type: 'ticket', values: made },
  'a project of A': { type: 'project', values: { ...made, accounts: ['account A'] } },
  'a note': { type: 'note', values: made },
} as const satisfies Record<string, { type: TypeKey; values: KeyValues }>;
export type CreateKey = keyof typeof CREATES;

// ---------- the role sets ----------

const rule = (root: Json): AccessRule =>
  ({ allow: true, when: { v: 1, root } }) as unknown as AccessRule;
const eqVar = (field: string, name: string): Json => ({
  op: 'eq',
  left: { field },
  right: { var: name },
});
const roleOf = (n: number, rules: Record<string, TypeRule>): RoleDef => ({
  id: `0190da70-0000-7000-8000-0000000000${n.toString(16).padStart(2, '0')}`,
  grants: {},
  rules,
});

/**
 * The roles of the matrix that name `user.portalRecord`, by the name of their set. Only the cases
 * of a link read projects, which each role ties to the record in its own words, and notes, which
 * none ties to it.
 */
export function portalRoles(types: PortalTypes): Record<string, RoleDef> {
  const { account, invoice, ticket, project, note } = types;
  const linked = rule(eqVar('id', 'user.portalRecord'));
  const own = rule(eqVar('ownerId', 'user.id'));
  const byCustomer: AccessRule = {
    allow: true,
    via: [{ field: idOf(invoice, linkKey('invoice')) }],
  };
  const byAccount: AccessRule = { allow: true, via: [{ field: idOf(ticket, linkKey('ticket')) }] };
  const names = (op: 'hasAny' | 'hasAll'): Json => ({
    op,
    left: { field: idOf(project, linkKey('project')) },
    right: [{ var: 'user.portalRecord' }],
  });
  const five = rule({ op: 'eq', left: { field: idOf(note, 'number') }, right: { value: 5 } });
  // The typical rules of design part 20, 2.11.
  const customer = {
    [account.id]: { read: linked },
    [invoice.id]: { read: byCustomer },
    [ticket.id]: { read: byAccount, create: byAccount, update: own },
    [project.id]: { read: rule(names('hasAny')) },
    [note.id]: { read: five },
  };
  const hideMoney = (type: RecordTypeDef): TypeRule => ({
    ...customer[type.id],
    fields: { [idOf(type, 'money')]: 'hidden' },
  });
  // A member role: the linked record by `id`, by a link rule and by the value of a reference
  // field; `ownOrLinked` allows a member their own tickets, and nothing through the variable.
  const accountLinked = eqVar(idOf(ticket, linkKey('ticket')), 'user.portalRecord');
  const ownOrLinked = rule({ op: 'or', args: [eqVar('ownerId', 'user.id'), accountLinked] });
  return {
    customer: roleOf(0x10, customer),
    'customer, money hidden': roleOf(0x11, {
      [account.id]: hideMoney(account),
      [invoice.id]: hideMoney(invoice),
      [ticket.id]: hideMoney(ticket),
      [project.id]: hideMoney(project),
      [note.id]: hideMoney(note),
    }),
    'customer, updates own records': roleOf(0x12, {
      [account.id]: { ...customer[account.id], update: own },
      [invoice.id]: { ...customer[invoice.id], update: own },
      [ticket.id]: { ...customer[ticket.id], update: own },
      [project.id]: {
        read: rule({ op: 'or', args: [names('hasAny'), names('hasAll')] }),
        update: own,
      },
      [note.id]: { read: own, update: own },
    }),
    'member role': roleOf(0x13, {
      [account.id]: { read: linked, update: linked, delete: linked },
      [invoice.id]: { read: byCustomer, update: byCustomer, delete: byCustomer },
      [ticket.id]: {
        read: ownOrLinked,
        create: rule(accountLinked),
        update: ownOrLinked,
        delete: ownOrLinked,
      },
      [project.id]: { read: rule(names('hasAll')), update: rule(names('hasAll')) },
      [note.id]: { read: { allow: true }, create: { allow: true }, delete: { allow: true } },
    }),
  };
}

/** The four single roles of the frozen matrix, as its `roleSets` gives them for one type. */
export const SINGLES = ['viewer', 'sales', 'clerk', 'admin'] as const;
export type FrozenRoles = (type: RecordTypeDef) => Record<string, RoleDef[]>;

/** One frozen role over all types: its rule for each, as `roleSets` gives it. */
function frozenRole(name: string, types: PortalTypes, frozen: FrozenRoles): RoleDef {
  const parts = TYPE_KEYS.map((key) => {
    const [role] = frozen(types[key])[name] ?? [];
    if (!role) throw new Error(`portal: no frozen role ${name}`);
    return role;
  });
  return { ...(parts[0] as RoleDef), rules: Object.assign({}, ...parts.map((p) => p.rules)) };
}

export interface RoleSet {
  name: string;
  roles: RoleDef[];
  /** The frozen role beside the portal role; `undefined` when the set is one role. */
  pairedWith?: string;
}
/**
 * Each role alone and paired with each of the four frozen roles. A pair stands on one principal to
 * prove the engine's union (§2.2) where one side names the linked record. Nobody ever holds such a
 * pair: a portal user holds portal roles only and a member never one (T20BS01, permissions.md
 * §1.7), which is proven where roles are read and assigned, not here.
 */
export function portalRoleSets(types: PortalTypes, frozen: FrozenRoles): RoleSet[] {
  return Object.entries(portalRoles(types)).flatMap(([name, role]) => [
    { name, roles: [role] },
    ...SINGLES.map((single) => ({
      name: `${name} and ${single}`,
      roles: [role, frozenRole(single, types, frozen)],
      pairedWith: single,
    })),
  ]);
}

// ---------- the reference model ----------

/** A row in keys: its own key (`null` for a new record), its owner, its values by field id. */
interface ModelRow {
  key: string | null;
  owner: SubjectKey;
  values: Json;
}
/** Values keyed by field key as values keyed by field id, those without a value left out. */
export const byId = (type: RecordTypeDef, values: KeyValues): Json =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([, v]) => v !== null && v !== undefined)
      .map(([k, v]) => [idOf(type, k), v]),
  );
/** The values of a stored record, keyed by field key. */
export const seedValues = ({ type, number, choice, link }: Seed): KeyValues => ({
  number,
  choice,
  money: MONEY,
  ...(LINK[type] === undefined ? {} : { [linkKey(type)]: link }),
});
const rowOf = (types: PortalTypes, key: RecordKey): ModelRow => {
  const seed = seedOf(key);
  return { key, owner: seed.owner, values: byId(types[seed.type], seedValues(seed)) };
};

/** The value of an operand on a row for a subject; `null` when there is none (§1.5). */
function operand(o: unknown, row: ModelRow, subject: SubjectKey): unknown {
  const x = o as Json;
  if ('value' in x) return x.value;
  if (x.field === 'id') return row.key;
  if (x.field === 'ownerId') return row.owner;
  if ('field' in x) return row.values[x.field as string] ?? null;
  if (x.var === 'user.id') return subject;
  if (x.var === 'user.portalRecord') return linkedOf(subject) ?? null;
  throw new Error(`portal: unknown operand ${JSON.stringify(o)}`);
}
/** The model's evaluator: the operators the roles of this suite use (records.md §4.5). */
function holdsNode(node: Json, row: ModelRow, subject: SubjectKey): boolean {
  if (node.op === 'or') return (node.args as Json[]).some((a) => holdsNode(a, row, subject));
  if (node.op === 'hasAny' || node.op === 'hasAll') {
    const held = operand(node.left, row, subject) as unknown[] | null;
    // A null entry is left out, and a list without an entry is false (§1.5).
    const wanted = (node.right as Json[])
      .map((o) => operand(o, row, subject))
      .filter((v) => v !== null);
    if (held === null || wanted.length === 0) return false;
    return node.op === 'hasAny'
      ? wanted.some((v) => held.includes(v))
      : wanted.every((v) => held.includes(v));
  }
  if (node.op !== 'eq') throw new Error(`portal: unknown operator ${String(node.op)}`);
  const left = operand(node.left, row, subject);
  const right = operand(node.right, row, subject);
  return left !== null && right !== null && left === right;
}
const holds = (a: AccessRule, row: ModelRow, subject: SubjectKey): boolean =>
  a.when === undefined || holdsNode(a.when.root as unknown as Json, row, subject);

/**
 * True when every row a role's rule admits is tied to the linked record: it follows a link (to that
 * record, the only one of its type a link reads), or its condition names `user.portalRecord` in
 * each alternative.
 */
function tiedToRecord(a: AccessRule): boolean {
  const names = (node: Json): boolean => {
    if (node.op === 'or') return (node.args as Json[]).every(names);
    return [node.right].flat().every((o) => (o as Json).var === 'user.portalRecord');
  };
  return a.via !== undefined || (a.when !== undefined && names(a.when.root as unknown as Json));
}

/** What a role set allows a subject on one type. */
function model(roles: RoleDef[], types: PortalTypes, type: TypeKey, subject: SubjectKey) {
  const rulesOf = (of: TypeKey): TypeRule[] =>
    roles.map((r) => r.rules[types[of].id]).filter((r): r is TypeRule => r !== undefined);
  const rules = rulesOf(type);
  const allowing = (action: RuleAction) => rules.filter((r) => r[action]?.allow === true);
  /** The one step of a link: the account it names is live and some role's read rule admits it. */
  const accountReadable = (key: unknown): boolean => {
    if (key === undefined) return false;
    const account = key as AccountKey;
    if (seedOf(account).deleted) return false;
    if (isLink(subject) && account !== linkedOf(subject)) return false;
    const row = rowOf(types, account);
    return rulesOf('account').some((r) => r.read?.allow === true && holds(r.read, row, subject));
  };
  /** Union: one role allows the action on this row, by its condition and, with `via`, a link. */
  const allowed = (action: RuleAction, row: ModelRow): boolean =>
    allowing(action).some((r) => {
      const a = r[action] as AccessRule;
      if (!holds(a, row, subject)) return false;
      return a.via === undefined || a.via.some((b) => accountReadable(row.values[b.field]));
    });
  // Hidden when every reading role hides it; not writable when it is hidden or every writing role
  // marks it.
  const marks = (r: TypeRule, key: string) => r.fields?.[idOf(types[type], key)];
  const readers = allowing('read');
  // A link writes nothing, reads the linked record alone of its type, and reads another type only
  // when each rule that lets a role read it is tied to that record.
  const untied =
    isLink(subject) &&
    type !== 'account' &&
    !readers.every((r) => tiedToRecord(r.read as AccessRule));
  const may = (action: RuleAction, row: ModelRow): boolean => {
    if (isLink(subject)) {
      if (action !== 'read' || untied) return false;
      if (type === 'account' && row.key !== linkedOf(subject)) return false;
    }
    return allowed(action, row);
  };
  const hidden = (key: string) =>
    readers.length > 0 && readers.every((r) => marks(r, key) === 'hidden');
  const writers = rules.filter((r) => r.create?.allow === true || r.update?.allow === true);
  const locked = (key: string) =>
    hidden(key) || (writers.length > 0 && writers.every((r) => marks(r, key) !== undefined));
  return { readable: readers.length > 0 && !untied, may, hidden, locked };
}

export type FieldState = 'new' | 'old' | 'none';
export type FieldStates = Record<string, FieldState>;
export type Outcome =
  | 'forbidden' // ForbiddenError, nothing stored or changed
  | 'not_found' // NotFoundError, nothing changed
  | 'absent' // `get` returned null
  | 'refused' // a ValidationError `unknown_field` (a filter on a hidden field)
  | 'deleted'
  | { shown: string[] } // `get`: the keys of the fields the row has
  | { listed: string[] } // `list`: the keys of the records of the page, sorted
  | { stored: FieldStates; returned: FieldStates }; // a save: every field of the type afterwards

export const ACTIONS = ['get', 'list', 'create', 'update', 'remove'] as const;
export interface PortalCase {
  name: string;
  set: string;
  subject: SubjectKey;
  roles: RoleDef[];
  type: TypeKey;
  action: (typeof ACTIONS)[number];
  record?: RecordKey;
  filter?: FilterKey;
  change?: ChangeKey;
  create?: CreateKey;
  expected: Outcome;
}

/** Every field after a save that sent `sent`, on a record that had `before`. */
function afterSave(
  type: TypeKey,
  before: KeyValues,
  sent: KeyValues,
  { hidden, locked }: ReturnType<typeof model>,
): Outcome {
  const stored: FieldStates = {};
  const returned: FieldStates = {};
  for (const key of fieldKeys(type)) {
    const had: FieldState = before[key] == null ? 'none' : 'old';
    stored[key] = sent[key] !== undefined && !locked(key) ? 'new' : had;
    returned[key] = hidden(key) ? 'none' : stored[key];
  }
  return { stored, returned };
}

function expectedOf(types: PortalTypes, c: Omit<PortalCase, 'expected'>): Outcome {
  const m = model(c.roles, types, c.type, c.subject);
  const type = types[c.type];
  const kept = (sent: KeyValues) =>
    byId(type, Object.fromEntries(Object.entries(sent).filter(([key]) => !m.locked(key))));
  if (c.action === 'create') {
    const sent: KeyValues = CREATES[c.create as CreateKey].values;
    const row: ModelRow = { key: null, owner: c.subject, values: kept(sent) };
    return m.may('create', row) ? afterSave(c.type, {}, sent, m) : 'forbidden';
  }
  if (c.action === 'list') {
    if (!m.readable) return 'forbidden';
    if (m.hidden(c.filter as FilterKey)) return 'refused';
    const listed = RECORD_KEYS.filter((key) => {
      const seed = seedOf(key);
      if (seed.type !== c.type || seed.deleted) return false;
      // Every record has a money value.
      return (c.filter === 'money' || seed.number === 5) && m.may('read', rowOf(types, key));
    });
    return { listed: listed.sort() };
  }
  const key = c.record as RecordKey;
  const seed = seedOf(key);
  const row = rowOf(types, key);
  const found = !seed.deleted && m.may('read', row);
  if (c.action === 'get') {
    if (!m.readable) return 'forbidden';
    if (!found) return 'absent';
    const has = (k: string) => row.values[idOf(type, k)] !== undefined;
    return { shown: fieldKeys(c.type).filter((k) => has(k) && !m.hidden(k)) };
  }
  if (!found) return 'not_found';
  if (c.action === 'remove') return m.may('delete', row) ? 'deleted' : 'forbidden';
  const sent: KeyValues = CHANGES[c.change as ChangeKey];
  const next: ModelRow = { ...row, values: { ...row.values, ...kept(sent) } };
  if (!m.may('update', row) || !m.may('update', next)) return 'forbidden';
  return afterSave(c.type, seedValues(seed), sent, m);
}

/**
 * The portal users and the member of a set: all of them for one role, the one the pair is about for
 * a pair.
 */
const subjectsOf = ({ name, pairedWith }: RoleSet): readonly SubjectKey[] => {
  if (pairedWith === undefined) return PORTAL_SUBJECT_KEYS;
  return name.startsWith('member role') ? ['member'] : ['customer of A'];
};

/** What one role set and subject do; every one lists the records of each of `types` besides. */
interface Scope {
  types: readonly TypeKey[];
  gets: readonly RecordKey[];
  updates: readonly RecordKey[];
  moves: readonly RecordKey[];
  removes: readonly RecordKey[];
  creates: readonly CreateKey[];
}
const forPortal = (type: TypeKey): boolean =>
  (PORTAL_TYPE_KEYS as readonly string[]).includes(type);
const PORTAL_RECORD_KEYS = RECORD_KEYS.filter((key) => forPortal(seedOf(key).type));
const LIVE = PORTAL_RECORD_KEYS.filter((key) => !seedOf(key).deleted);
const CREATE_KEYS = Object.keys(CREATES) as CreateKey[];
/** Each role alone, for customer A: every action on every record, and every new record. */
const ALL: Scope = {
  types: PORTAL_TYPE_KEYS,
  gets: PORTAL_RECORD_KEYS,
  updates: LIVE,
  moves: Object.keys(MOVES) as RecordKey[],
  removes: LIVE,
  creates: CREATE_KEYS.filter((key) => forPortal(CREATES[key].type)),
};
/** The other sets and subjects: the records that tell them apart, which keeps K2 in its time. */
const SOME: Scope = {
  types: PORTAL_TYPE_KEYS,
  gets: ['account A', 'account B', 'invoice of A', 'invoice of the deleted account', 'ticket of B'],
  updates: ['account A', 'ticket of A'],
  moves: [],
  removes: ['account A'],
  creates: ['a ticket of B', 'a ticket of the deleted account'],
};
/** Who has no linked record also meets the records without a link: null never equals null (§1.5). */
const UNLINKED: Scope = {
  ...SOME,
  gets: [...SOME.gets, 'invoice without a customer'],
  creates: [...SOME.creates, 'a ticket without an account'],
};
const scopeOf = ({ pairedWith }: RoleSet, subject: SubjectKey): Scope => {
  if (isLink(subject)) return pairedWith === undefined ? LINK_ALL : LINK_SCOPE;
  if (pairedWith === undefined && subject === 'customer of A') return ALL;
  return linkedOf(subject) == null ? UNLINKED : SOME;
};

/**
 * What a link does, in every role set: each action on the linked record, on another one of its
 * type, on a line of either, on a record that names the linked one among several, and on a record
 * of a type that nothing ties to it.
 */
const LINK_RECORDS: readonly RecordKey[] = [
  'account A',
  'account B',
  'invoice of A',
  'invoice of B',
  'project of A and B',
  'note',
];
const LINK_SCOPE: Scope = {
  types: TYPE_KEYS,
  gets: LINK_RECORDS,
  updates: LINK_RECORDS,
  moves: [],
  removes: LINK_RECORDS,
  creates: ['an account', 'an invoice of A', 'a project of A', 'a note'],
};
/** One role alone: every record. */
const LINK_ALL: Scope = { ...LINK_SCOPE, gets: RECORD_KEYS };
/** The links of a set: one to each account for one role, one to account A for a pair. */
const linksOf = ({ pairedWith }: RoleSet): readonly SubjectKey[] =>
  pairedWith === undefined ? LINK_KEYS : ['link to A'];

/** Every case of one storage setting: role set x subject x (record, filter, change, new record). */
export function portalCases(types: PortalTypes, frozen: FrozenRoles): PortalCase[] {
  const cases: Omit<PortalCase, 'expected'>[] = [];
  for (const set of portalRoleSets(types, frozen)) {
    for (const subject of [...subjectsOf(set), ...linksOf(set)]) {
      const base = { set: set.name, subject, roles: set.roles };
      const add = (what: string, c: Pick<PortalCase, 'type' | 'action'> & Partial<PortalCase>) =>
        cases.push({ ...base, name: `${set.name}, ${subject}: ${c.action} ${what}`, ...c });
      const { types: listed, gets, updates, moves, removes, creates } = scopeOf(set, subject);
      for (const record of gets) {
        add(record, { type: seedOf(record).type, action: 'get', record });
      }
      for (const type of listed) {
        add(`${type} by ${FILTERS[type]}`, { type, action: 'list', filter: FILTERS[type] });
      }
      for (const create of creates) {
        add(create, { type: CREATES[create].type, action: 'create', create });
      }
      const update = (record: RecordKey, change: ChangeKey) =>
        add(`${record}, ${change}`, {
          type: seedOf(record).type,
          action: 'update',
          record,
          change,
        });
      for (const record of updates) update(record, 'values');
      for (const record of moves) update(record, MOVES[record] as ChangeKey);
      for (const record of removes) {
        add(record, { type: seedOf(record).type, action: 'remove', record });
      }
    }
  }
  return cases.map((c) => ({ ...c, expected: expectedOf(types, c) }));
}
