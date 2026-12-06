// Frozen with the tests: the cases of the permission matrix and the reference model that says
// what each of them must give (docs/contracts/permissions.md §8). The model reads the roles
// themselves and evaluates their conditions on its own; it uses neither `buildAccessPolicy` nor
// the record store nor `evaluate`.
import type { Expr, FieldValue, RecordTypeDef, Values } from '@erp/records';
import type { RoleDef, RuleAction, TypeRule } from '../../src/index.ts';
import { ALLOW, eq, fieldId, OTHER, OWN, USER, when } from './support.ts';

/** `number` is read-only for one role, `choice` carries conditions, `money` is hidden for two. */
export const FIELDS = ['number', 'choice', 'money'] as const;
export type FieldKey = (typeof FIELDS)[number];
/** What `update` and `create` submit for the field of the case. */
export const NEW_VALUE: Record<FieldKey, FieldValue> = {
  number: 77,
  choice: 'doing',
  money: { amount: 990, currency: 'USD' },
};
/** The stored records: who owns them and their choice. The actor is always `USER`. */
export const RECORDS = {
  'own todo': { ownerId: USER, choice: 'todo' },
  'own done': { ownerId: USER, choice: 'done' },
  'their todo': { ownerId: OTHER, choice: 'todo' },
  'their done': { ownerId: OTHER, choice: 'done' },
} as const;
export type RecordKey = keyof typeof RECORDS;
const ACTIONS = ['get', 'filter', 'update'] as const;

export type FieldState = 'new' | 'old' | 'none';
export type Outcome =
  | 'forbidden' // ForbiddenError, nothing stored or changed
  | 'not_found' // NotFoundError, nothing changed
  | 'absent' // `get` returned null
  | 'refused' // a ValidationError `unknown_field`
  | 'deleted'
  | { shown: boolean } // `get`: the row has the field
  | { listed: boolean } // `list` with a filter on the field: the record is in the page
  | { stored: FieldState; returned: FieldState }; // a save: the field afterwards
export interface MatrixCase {
  name: string;
  roles: RoleDef[];
  action: (typeof ACTIONS)[number] | 'remove' | 'create';
  record?: RecordKey;
  field?: FieldKey;
  /** `create`: the choice of the new record. */
  choice?: 'todo' | 'doing';
  expected: Outcome;
}

/** The values of a stored record of the matrix, keyed by field id. */
export const storedValues = (type: RecordTypeDef, record: RecordKey): Values => ({
  [fieldId(type, 'number')]: 5,
  [fieldId(type, 'choice')]: RECORDS[record].choice,
  [fieldId(type, 'money')]: { amount: 100, currency: 'EUR' },
});
/** The values a case submits: the field of the case, and for `create` also the choice. */
export const submitted = (type: RecordTypeDef, c: MatrixCase): Values => ({
  ...(c.choice ? { [fieldId(type, 'choice')]: c.choice } : {}),
  ...(c.field && !(c.choice && c.field === 'choice')
    ? { [fieldId(type, c.field)]: NEW_VALUE[c.field] }
    : {}),
});

/** The role sets of the matrix (§8): no role, four roles, three pairs. */
export function roleSets(type: RecordTypeDef): Record<string, RoleDef[]> {
  const todo = when(eq(fieldId(type, 'choice'), { value: 'todo' }));
  const hideMoney = { [fieldId(type, 'money')]: 'hidden' } as const;
  const role = (n: number, rule: TypeRule): RoleDef => ({
    id: `0190d000-0000-7000-8000-00000000000${n}`,
    grants: {},
    rules: { [type.id]: rule },
  });
  const viewer = role(1, { read: ALLOW, fields: hideMoney });
  const sales = role(2, {
    read: ALLOW,
    create: ALLOW,
    update: OWN,
    delete: OWN,
    fields: { [fieldId(type, 'number')]: 'readonly' },
  });
  const clerk = role(3, { read: todo, create: todo, update: todo, fields: hideMoney });
  const admin = role(4, { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW });
  return {
    'no role': [],
    viewer: [viewer],
    sales: [sales],
    clerk: [clerk],
    admin: [admin],
    'viewer and sales': [viewer, sales],
    'viewer and clerk': [clerk, viewer],
    'sales and clerk': [sales, clerk],
  };
}

// ---------- the reference model ----------

interface ModelRow {
  ownerId: string;
  values: Values;
}
/** The two conditions the roles use: `ownerId = user.id` and `<field> = <literal>`. */
function holds(condition: Expr | undefined, row: ModelRow): boolean {
  if (condition === undefined) return true;
  const node = condition.root;
  if (node.op !== 'eq' || !('field' in node.left)) throw new Error('matrix: unknown condition');
  if ('var' in node.right) return node.left.field === 'ownerId' && row.ownerId === USER;
  return 'value' in node.right && row.values[node.left.field] === node.right.value;
}

function model(roles: RoleDef[], type: RecordTypeDef) {
  const rules = roles.map((r) => r.rules[type.id] ?? {});
  const allowing = (action: RuleAction) => rules.filter((r) => r[action]?.allow === true);
  /** Union: one role allows the action on this row. */
  const may = (action: RuleAction, row: ModelRow) =>
    allowing(action).some((r) => holds(r[action]?.when, row));
  const hidden = (field: string) =>
    allowing('read').length > 0 && allowing('read').every((r) => r.fields?.[field] === 'hidden');
  const writers = rules.filter((r) => r.create?.allow === true || r.update?.allow === true);
  const locked = (field: string) =>
    hidden(field) || (writers.length > 0 && writers.every((r) => r.fields?.[field] !== undefined));
  return { allowing, may, hidden, locked };
}

function expectedOf(type: RecordTypeDef, c: MatrixCase): Outcome {
  const m = model(c.roles, type);
  const field = fieldId(type, c.field ?? 'choice');
  if (c.action === 'create') {
    const sent = Object.entries(submitted(type, c)).filter(([id]) => !m.locked(id));
    if (!m.may('create', { ownerId: USER, values: Object.fromEntries(sent) })) return 'forbidden';
    return m.locked(field)
      ? { stored: 'none', returned: 'none' }
      : { stored: 'new', returned: 'new' };
  }
  const record = c.record as RecordKey;
  const row: ModelRow = { ownerId: RECORDS[record].ownerId, values: storedValues(type, record) };
  if (c.action === 'get') {
    if (m.allowing('read').length === 0) return 'forbidden';
    return m.may('read', row) ? { shown: !m.hidden(field) } : 'absent';
  }
  if (c.action === 'filter') {
    if (m.allowing('read').length === 0) return 'forbidden';
    return m.hidden(field) ? 'refused' : { listed: m.may('read', row) };
  }
  if (!m.may('read', row)) return 'not_found';
  if (c.action === 'remove') return m.may('delete', row) ? 'deleted' : 'forbidden';
  if (!m.may('update', row)) return 'forbidden';
  if (m.locked(field)) return { stored: 'old', returned: m.hidden(field) ? 'none' : 'old' };
  const next = { ...row, values: { ...row.values, ...submitted(type, c) } };
  return m.may('update', next) ? { stored: 'new', returned: 'new' } : 'forbidden';
}

/** Every case of one storage setting: role set × action × record × field. */
export function matrixCases(type: RecordTypeDef): MatrixCase[] {
  const cases: Omit<MatrixCase, 'expected'>[] = [];
  for (const [set, roles] of Object.entries(roleSets(type))) {
    for (const record of Object.keys(RECORDS) as RecordKey[]) {
      for (const action of ACTIONS) {
        for (const field of FIELDS) {
          cases.push({
            name: `${set}: ${action} ${field} of ${record}`,
            roles,
            action,
            record,
            field,
          });
        }
      }
      cases.push({ name: `${set}: remove ${record}`, roles, action: 'remove', record });
    }
    for (const choice of ['todo', 'doing'] as const) {
      for (const field of FIELDS) {
        const name = `${set}: create a ${choice} with ${field}`;
        cases.push({ name, roles, action: 'create', choice, field });
      }
    }
  }
  return cases.map((c) => ({ ...c, expected: expectedOf(type, c as MatrixCase) }));
}
