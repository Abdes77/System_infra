// The cases of the named-action matrix (design part 12, 2.14 and 5.3; KPI K2 beside the frozen
// `../contract/matrix.test.ts`) and the reference model that says what each of them must give.
// Each reader (the four single roles of the frozen matrix, two that read through a link and one
// that reads nothing) gets each form of the `export` rule: none, refused, for every record, on a
// condition narrower or wider than what it reads, through a link; and further keys: `approve`, `post`
// and `pay`.
// Each frozen role with a rule also stands beside each other frozen role without one.
//
// The model is independent of the code it judges: it reads the `RoleDef`s itself, evaluates the
// conditions on the fixture's rows in plain JavaScript, follows a link by looking at the account,
// and joins the roles by "one of them allows it" (design 2.9, 2.14; permissions.md §1.3, §2.2,
// §3.2, §3.11). It imports types only.
import type { AccessRule, Expr, FieldDef, RecordTypeDef, SchemaView } from '@erp/records';
import type { RoleDef, TypeRule } from '../../src/index.ts';

// ---------- the schema ----------

export const STORAGES = ['json', 'table'] as const;
export type Storage = (typeof STORAGES)[number];

const id = (n: number) => `0190dd00-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;

/** An `account` (`name`, `choice` open or closed) and a `contact` that may point at one. */
export function actionsSchema(storage: Storage): SchemaView {
  const base = storage === 'json' ? 0x100 : 0x200;
  const table = storage === 'table' ? { table: 'rt_sample' } : {};
  const accountId = id(base + 0x10);
  const field = (n: number, key: string, def: Omit<FieldDef, 'id' | 'key'>): FieldDef => ({
    id: id(base + n),
    key,
    ...def,
  });
  const account: RecordTypeDef = {
    id: accountId,
    key: `action_account_${storage}`,
    storage,
    ...table,
    labelFieldId: id(base + 0x11),
    fields: [
      field(0x11, 'name', { type: 'text' }),
      field(0x12, 'choice', { type: 'choice', options: [{ id: 'open' }, { id: 'closed' }] }),
    ],
  };
  const contact: RecordTypeDef = {
    id: id(base + 0x20),
    key: `action_contact_${storage}`,
    storage,
    ...table,
    labelFieldId: id(base + 0x21),
    fields: [
      field(0x21, 'number', { type: 'number' }),
      field(0x22, 'choice', {
        type: 'choice',
        options: [{ id: 'todo' }, { id: 'doing' }, { id: 'done' }],
      }),
      field(0x23, 'money', { type: 'money' }),
      field(0x24, 'account', { type: 'reference', targetTypeId: accountId }),
    ],
  };
  return { types: [account, contact] };
}
export interface ActionTypes {
  account: RecordTypeDef;
  contact: RecordTypeDef;
}
export function typesOf(schema: SchemaView): ActionTypes {
  const [account, contact] = schema.types;
  if (!account || !contact) throw new Error('actions: the schema needs two types');
  return { account, contact };
}
/** The id of field `key` of `type`. */
export function idOf(type: RecordTypeDef, key: string): string {
  const found = type.fields.find((f) => f.key === key);
  if (!found) throw new Error(`actions: ${type.key} has no field ${key}`);
  return found.id;
}

// ---------- the records ----------

export const ACCOUNTS = { open: { choice: 'open' }, closed: { choice: 'closed' } } as const;
export type AccountKey = keyof typeof ACCOUNTS;
export interface ContactSeed {
  mine: boolean;
  choice: 'todo' | 'doing' | 'done';
  account: AccountKey | null;
  /** Made and then deleted: no action holds on it. */
  deleted?: true;
}
export const RECORDS = {
  'own todo, open account': { mine: true, choice: 'todo', account: 'open' },
  'own done, closed account': { mine: true, choice: 'done', account: 'closed' },
  'own doing, no account': { mine: true, choice: 'doing', account: null },
  'their todo, closed account': { mine: false, choice: 'todo', account: 'closed' },
  'their todo, no account': { mine: false, choice: 'todo', account: null },
  'their doing, open account': { mine: false, choice: 'doing', account: 'open' },
  'their done, open account': { mine: false, choice: 'done', account: 'open' },
  'their done, closed account': { mine: false, choice: 'done', account: 'closed' },
  'own todo, open account, deleted': {
    mine: true,
    choice: 'todo',
    account: 'open',
    deleted: true,
  },
} as const satisfies Record<string, ContactSeed>;
export type RecordKey = keyof typeof RECORDS;
export const RECORD_KEYS = Object.keys(RECORDS) as RecordKey[];

// ---------- the role sets ----------

type Json = Record<string, unknown>;
const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const cond = (root: Json) => ({ v: 1, root }) as unknown as Expr;
const on = (root: Json): AccessRule => ({ allow: true, when: cond(root) });
const isOne = (field: string, ...values: string[]): Json => ({
  op: 'in',
  left: { field },
  right: values.map((value) => ({ value })),
});
const OWN: Json = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };

/**
 * The keys looked at: `export`, which follows `read` when absent, and those that do not: `approve`,
 * and `post` and `pay` of the invoice roles (T15IS14).
 */
export const KEYS = ['export', 'approve', 'post', 'pay'] as const;
export type ActionKey = (typeof KEYS)[number];

/** The forms of `TypeRule.actions`. */
function shapesOf({ contact }: ActionTypes): Record<string, TypeRule['actions'] | undefined> {
  const choice = idOf(contact, 'choice');
  const via = [{ field: idOf(contact, 'account') }];
  return {
    'no named action': undefined,
    'export refused': { export: DENY },
    'export of every record': { export: ALLOW },
    // Narrower than reading everything; beside `clerk`, who reads "todo", neither holds the other.
    'export of own records': { export: on(OWN) },
    // Wider than what `clerk` reads.
    'export of todo and doing': { export: on(isOne(choice, 'todo', 'doing')) },
    // Shares no record with what `clerk` reads.
    'export of done': { export: on(isOne(choice, 'done')) },
    'export via the account': { export: { allow: true, via } },
    'export of own records via the account': { export: { ...on(OWN), via } },
    // A second key alone: `export` is absent, so it follows `read`.
    'approve every record': { approve: ALLOW },
    'approve done, export refused': { approve: on(isOne(choice, 'done')), export: DENY },
    'approve via the account, export of own records': {
      approve: { allow: true, via },
      export: on(OWN),
    },
    // As an invoice has them: two keys of their own, neither of which gives the other.
    'post every record, pay own records': { post: ALLOW, pay: on(OWN) },
  };
}

/** The four single roles of the frozen matrix, as its `roleSets` gives them. */
export const SINGLES = ['viewer', 'sales', 'clerk', 'admin'] as const;

export interface RoleSet {
  name: string;
  roles: RoleDef[];
  /** Also run through the store; the others are compared as a policy only (K2's time limit). */
  store: boolean;
}

export function actionRoleSets(types: ActionTypes, frozen: Record<string, RoleDef[]>): RoleSet[] {
  const { account, contact } = types;
  const choice = idOf(contact, 'choice');
  const via = [{ field: idOf(contact, 'account') }];
  const role = (n: number, rule: TypeRule): RoleDef => ({
    id: `0190dd00-0000-7000-8000-0000000000${n.toString(16)}`,
    grants: {},
    rules: { [contact.id]: rule },
  });
  const singles = SINGLES.map((name) => {
    const [found] = frozen[name] ?? [];
    if (!found) throw new Error(`actions: no frozen role ${name}`);
    return { name: name as string, role: found };
  });
  const readers = [
    ...singles,
    { name: 'reader via the account', role: role(0x10, { read: { allow: true, via } }) },
    {
      name: 'reader of todo via the account',
      role: role(0x11, { read: { ...on(isOne(choice, 'todo')), via } }),
    },
    { name: 'a role that reads nothing', role: role(0x12, {}) },
  ];
  /** The role with the form, and open accounts readable, which its links need. */
  const withShape = (base: RoleDef, actions: TypeRule['actions'] | undefined): RoleDef => ({
    ...base,
    rules: {
      [contact.id]: { ...base.rules[contact.id], ...(actions ? { actions } : {}) },
      [account.id]: { read: on(isOne(idOf(account, 'choice'), 'open')) },
    },
  });
  const sets: RoleSet[] = [];
  for (const [shape, actions] of Object.entries(shapesOf(types))) {
    for (const r of readers) {
      const shaped = withShape(r.role, actions);
      sets.push({ name: `${r.name}, ${shape}`, roles: [shaped], store: true });
      if (r.name === 'a role that reads nothing' || r.name.startsWith('reader')) continue;
      for (const other of singles) {
        if (other.name === r.name) continue;
        const name = `${r.name}, ${shape}, beside ${other.name}`;
        // Of the four, `clerk` alone reads on a condition: beside it the union is not "all".
        const store = r.name === 'viewer' && other.name === 'clerk';
        sets.push({ name, roles: [shaped, other.role], store });
      }
    }
  }
  const [viewer] = singles;
  if (!viewer) throw new Error('actions: no viewer');
  const shapes = shapesOf(types);
  // A link rule beside a condition, a link without a readable account, two forms in two roles.
  const reads = withShape(role(0x13, { read: on(OWN) }), shapes['export via the account']);
  const none = withShape(role(0x14, {}), shapes['export of done']);
  const noAccount: RoleDef = {
    ...viewer.role,
    rules: {
      [contact.id]: {
        ...viewer.role.rules[contact.id],
        actions: shapes['export via the account'] as Record<string, AccessRule>,
      },
    },
  };
  sets.push(
    { name: 'own records, export via the account', roles: [reads], store: true },
    {
      name: 'own records, export via the account, beside export of done',
      roles: [reads, none],
      store: true,
    },
    {
      name: 'viewer, export refused, beside a role that exports done and reads nothing',
      roles: [withShape(viewer.role, shapes['export refused']), none],
      store: true,
    },
    {
      name: 'viewer, export via an account nobody may read',
      roles: [noAccount],
      store: true,
    },
  );
  return sets;
}

// ---------- the reference model ----------

/** A row as the model sees it: the owner and the values by field id. */
export interface ModelRow {
  mine: boolean;
  values: Record<string, unknown>;
  account: AccountKey | null;
}
export function contactRow({ contact }: ActionTypes, record: RecordKey): ModelRow {
  const { mine, choice, account } = RECORDS[record];
  return { mine, values: { [idOf(contact, 'choice')]: choice }, account };
}
export function accountRow({ account }: ActionTypes, key: AccountKey): ModelRow {
  const values = { [idOf(account, 'choice')]: ACCOUNTS[key].choice };
  return { mine: false, values, account: null };
}

/** The value of an operand on a row; the signed-in user is `me`. */
function operand(o: Json, row: ModelRow): unknown {
  if ('value' in o) return o.value;
  if (o.var === 'user.id') return 'me';
  if (o.field === 'ownerId') return row.mine ? 'me' : 'somebody else';
  if (typeof o.field === 'string') return row.values[o.field] ?? null;
  throw new Error(`actions: unknown operand ${JSON.stringify(o)}`);
}
function holdsNode(node: Json, row: ModelRow): boolean {
  const args = (node.args ?? []) as Json[];
  switch (node.op) {
    case 'and':
      return args.every((a) => holdsNode(a, row));
    case 'or':
      return args.some((a) => holdsNode(a, row));
    case 'eq': {
      const left = operand(node.left as Json, row);
      return left !== null && left === operand(node.right as Json, row);
    }
    case 'empty':
      return operand(node.arg as Json, row) === null;
    case 'in': {
      const left = operand(node.left as Json, row);
      return left !== null && (node.right as Json[]).some((e) => operand(e, row) === left);
    }
  }
  throw new Error(`actions: unknown operator ${String(node.op)}`);
}
/** A condition on a row; an absent one holds. */
export const holds = (when: Expr | undefined, row: ModelRow): boolean =>
  when === undefined || holdsNode(when.root as unknown as Json, row);

export interface Expected {
  /** `allows` without a record: some role allows the key, and some role reads. */
  onType: boolean;
  /** The records the key holds on, in the order of `RECORDS`. */
  records: RecordKey[];
}

/** What a role says of the key; without a word, `export` is what the role reads. */
const said = (rule: TypeRule, key: ActionKey): AccessRule | undefined =>
  rule.actions?.[key] ?? (key === 'export' ? rule.read : undefined);
const rulesOf = (type: RecordTypeDef, roles: RoleDef[]): TypeRule[] =>
  roles.flatMap((r) => r.rules[type.id] ?? []);

export function expectedOf(types: ActionTypes, roles: RoleDef[], key: ActionKey): Expected {
  const { account, contact } = types;
  const rules = rulesOf(contact, roles);
  const readsAccount = (target: AccountKey): boolean =>
    roles.some((r) => {
      const read = r.rules[account.id]?.read;
      return read?.allow === true && holds(read.when, accountRow(types, target));
    });
  /** One role's rule on one row: its condition, and with links also a readable account. */
  const admits = (rule: AccessRule | undefined, row: ModelRow): boolean => {
    if (rule?.allow !== true || !holds(rule.when, row)) return false;
    return rule.via === undefined || (row.account !== null && readsAccount(row.account));
  };

  const reads = rules.some((r) => r.read?.allow === true);
  const records = RECORD_KEYS.filter((k) => {
    const seed: ContactSeed = RECORDS[k];
    const row = contactRow(types, k);
    return (
      seed.deleted !== true &&
      rules.some((r) => admits(r.read, row)) &&
      rules.some((r) => admits(said(r, key), row))
    );
  });
  return { onType: reads && rules.some((r) => said(r, key)?.allow === true), records };
}

/**
 * The records a file may hold (§2.13): those `export` holds on, except that links beside another
 * condition cannot be joined into one rule, which then gives nothing. Read from the roles: a union
 * is without a condition as soon as one role allows without one.
 */
export function fileRecords(types: ActionTypes, roles: RoleDef[]): RecordKey[] {
  const rules = rulesOf(types.contact, roles);
  const reads = rules.flatMap((r) => (r.read?.allow ? [r.read] : []));
  const exports = rules.flatMap((r) => {
    const rule = said(r, 'export');
    return rule?.allow ? [rule] : [];
  });
  const always = (union: AccessRule[]) => union.some((r) => !r.when && !r.via);
  const links = [...reads, ...exports].some((r) => r.via);
  const same = JSON.stringify(reads) === JSON.stringify(exports);
  if (links && !same && !always(reads) && !always(exports)) return [];
  return expectedOf(types, roles, 'export').records;
}
