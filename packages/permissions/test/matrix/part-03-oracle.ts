// The cases of the record-store permission matrix of part 03 (docs/design/part-03.md section 5,
// "Cases for K2"; D18) and the reference model that says what each of them must give. Built like
// the frozen `../contract/matrix-oracle.ts`: the model reads the roles themselves, evaluates their
// conditions on its own and applies the rules of permissions.md §3, §4 and records.md §6.9 to
// §6.14 as written; it uses neither `buildAccessPolicy` nor the record store nor `evaluate`.
//
// The matrix: read rule {allowed, by condition true, by condition false, none} × field mode
// {visible, hidden, read-only} × operation. The field mode is set on the field of the operation.
import { isDeepStrictEqual } from 'node:util';
import type {
  AccessRule,
  Expr,
  ExprNode,
  FieldDef,
  FieldValue,
  RecordTypeDef,
  SchemaView,
  Values,
} from '@erp/records';
import { sampleSchema } from '@erp/records/testing';
import type { RoleDef, RuleAction, TypeRule } from '../../src/index.ts';
import { ALLOW, eq, expr, fieldId, OTHER, OWN, USER, when } from '../contract/support.ts';

export const READ_RULES = ['allowed', 'by condition true', 'by condition false', 'none'] as const;
export type ReadRule = (typeof READ_RULES)[number];
export const FIELD_MODES = ['visible', 'hidden', 'read-only'] as const;
export type FieldMode = (typeof FIELD_MODES)[number];

/** The email of the records the read condition admits, and of records it does not. */
export const SEEN = 'seen@example.com';
export const APART = 'apart@example.com';
const ELSEWHERE = 'elsewhere@example.com';

// ---------- the schema ----------

const added = (n: number) => `0190d300-0000-7000-8000-${n.toString(16).padStart(12, '0')}`;
/**
 * The sample schema (records.md §7.1) with, on each type, `text` unique and three link fields
 * that point at the type itself: `guard` (`block`), `link` (`clear`) and `parent` (`cascade`).
 */
export function part03Schema(): SchemaView {
  return {
    types: sampleSchema().types.map((t) => {
      const base = t.storage === 'json' ? 0x100 : 0x200;
      const link = (n: number, key: string, onDelete: FieldDef['onDelete']): FieldDef => ({
        id: added(base + n),
        key,
        type: 'reference',
        targetTypeId: t.id,
        onDelete,
      });
      const fields = t.fields.map((f) => (f.key === 'text' ? { ...f, unique: true } : f));
      return {
        ...t,
        fields: [
          ...fields,
          link(1, 'guard', 'block'),
          link(2, 'link', 'clear'),
          link(3, 'parent', 'cascade'),
        ],
      };
    }),
  };
}

/** The schema as it is after `key` was removed from every type. */
export const withoutField = (schema: SchemaView, key: string): SchemaView => ({
  types: schema.types.map((t) => ({ ...t, fields: t.fields.filter((f) => f.key !== key) })),
});

// ---------- the operations ----------

/** Values keyed by field key; the test writes them keyed by field id. */
export type KeyValues = Record<string, FieldValue>;
/** Where a stored value came from: the record's first values, another user's save, the caller's. */
export type Origin = 'base' | 'theirs' | 'mine' | 'none' | 'another value';

type Kind = 'history' | 'update' | 'remove' | 'replay update' | 'replay create' | 'create' | 'link';
export interface Operation {
  title: string;
  kind: Kind;
  /** The field the case's field mode is set on. */
  field: string;
  /** The update rule of the role (create and delete are always allowed). */
  update: 'any' | 'todo or flagged' | 'own';
  /** The record as it is created (version 1). */
  base: KeyValues;
  /** `history`: the saves of another user after the create, in order. */
  saves?: KeyValues[];
  /** A save of another user after the create (the caller's save is then stale). */
  theirs?: KeyValues;
  /** What the caller sends. */
  patch?: KeyValues;
  /** `history`: the page size the caller asks for, and a field the caller's schema no longer has. */
  limit?: number;
  removed?: string;
  /** `create` and `update` of a unique value: another record holds this value. */
  holder?: KeyValues;
  /** `link`: the field of the pointing record that names the deleted record. */
  via?: string;
}

const HISTORY_BASE: KeyValues = {
  number: 4242001,
  long_text: 'h1',
  date: '2026-01-01',
  choice: 'todo',
  email: SEEN,
};
const BASE: KeyValues = { number: 5, long_text: 'g1', choice: 'todo', email: SEEN };

export const OPERATIONS: Operation[] = [
  {
    title: 'history: the field as old or new value in an entry',
    kind: 'history',
    field: 'number',
    update: 'any',
    base: HISTORY_BASE,
    saves: [{ number: 4242002, long_text: 'h2' }, { number: 4242003 }],
  },
  {
    title: 'history: an entry that changed only the field, paged by 2',
    kind: 'history',
    field: 'number',
    update: 'any',
    base: HISTORY_BASE,
    saves: [{ number: 4242002, long_text: 'h2' }, { number: 4242003 }],
    limit: 2,
  },
  {
    title: 'history: a removed field is absent',
    kind: 'history',
    field: 'number',
    update: 'any',
    base: HISTORY_BASE,
    saves: [{ date: '2026-02-02', long_text: 'h2' }, { date: '2026-03-03' }],
    removed: 'date',
  },
  {
    title: "merge: another user's change of the field, sent back stale",
    kind: 'update',
    field: 'number',
    update: 'any',
    base: BASE,
    theirs: { number: 6 },
    patch: { number: 5, long_text: 'g2' },
  },
  {
    title: 'merge: both changed the field and long_text; fields and current of the conflict',
    kind: 'update',
    field: 'number',
    update: 'any',
    base: BASE,
    theirs: { number: 6, long_text: 'gx' },
    patch: { number: 9, long_text: 'g2' },
  },
  {
    title: 'merge: a stale save of the field alone',
    kind: 'update',
    field: 'number',
    update: 'any',
    base: BASE,
    theirs: { long_text: 'gx' },
    patch: { number: 9 },
  },
  {
    title: 'merge: the update rule on the stored row',
    kind: 'update',
    field: 'number',
    update: 'todo or flagged',
    base: { ...BASE, boolean: false },
    theirs: { choice: 'done' },
    // The merged row would pass the rule again: only the check on the stored row refuses.
    patch: { number: 9, long_text: 'g2', boolean: true },
  },
  {
    title: 'merge: the update rule on the merged row',
    kind: 'update',
    field: 'number',
    update: 'todo or flagged',
    // The stored row passes the rule through `boolean`, the save before the merge through `choice`.
    base: { ...BASE, boolean: true },
    theirs: { choice: 'done' },
    patch: { number: 9, long_text: 'g2', boolean: false },
  },
  {
    title: 'merge: a stale remove',
    kind: 'remove',
    field: 'number',
    update: 'any',
    base: BASE,
    theirs: { long_text: 'gx' },
  },
  {
    title: 'replay: an update sent again after another save',
    kind: 'replay update',
    field: 'number',
    update: 'any',
    base: BASE,
    patch: { number: 9 },
    theirs: { long_text: 'gx' },
  },
  {
    title: 'replay: a create sent again',
    kind: 'replay create',
    field: 'number',
    update: 'any',
    base: BASE,
  },
  {
    title: 'unique: an update with a value another record holds',
    kind: 'update',
    field: 'text',
    update: 'any',
    base: BASE,
    holder: { text: 'taken', email: APART },
    patch: { text: 'taken', long_text: 'g2' },
  },
  {
    title: 'unique: a create with a value another record holds',
    kind: 'create',
    field: 'text',
    update: 'any',
    base: BASE,
    holder: { text: 'taken', email: APART },
    patch: { text: 'taken', long_text: 'g2', email: SEEN },
  },
  {
    title: 'delete rules: block, the pointing record owned by another user',
    kind: 'link',
    field: 'guard',
    via: 'guard',
    update: 'own',
    base: { long_text: 'target', email: SEEN },
  },
  {
    title: 'delete rules: clear, the pointing record owned by another user',
    kind: 'link',
    field: 'link',
    via: 'link',
    update: 'own',
    base: { long_text: 'target', email: SEEN },
  },
  {
    title: 'delete rules: cascade, the pointing record owned by another user',
    kind: 'link',
    field: 'parent',
    via: 'parent',
    update: 'own',
    base: { long_text: 'target', email: SEEN },
  },
];

/** The pointing record of a `link` case, besides the link: another user's, not readable by condition. */
export const POINTING: KeyValues = { long_text: 'pointing', email: APART };

// ---------- outcomes ----------

export type Outcome =
  | 'not_found' // NotFoundError, nothing changed
  | 'forbidden' // ForbiddenError, nothing changed
  | { named: boolean; valueSeen: boolean } // history: the field in an entry, its values in the page
  | { versions: number[]; more: boolean; removedSeen?: boolean } // history: the page
  | { conflict: string[] | null; shown: string[] } // ConflictError: `fields` as keys, `current`
  | { refused: { field: string; code: string }[]; leaks: string[] } // ValidationError
  | { saved: { version: number; stored: Record<string, Origin>; shown: string[] } }
  | { replayed: { same: boolean; version: number; shown: Record<string, Origin> } }
  | {
      target: 'deleted' | 'referenced' | 'not_found' | 'forbidden';
      pointing: string;
      pointingSeen: boolean;
      pointingEditable: boolean;
    };

export interface Part03Case {
  name: string;
  read: ReadRule;
  mode: FieldMode;
  op: Operation;
  roles: RoleDef[];
  expected: Outcome;
}

/** What a stored value is, compared with the values of the operation (shared with the test). */
export function originOf(op: Operation, key: string, value: unknown): Origin {
  if (value === undefined || value === null) return 'none';
  const same = (v: KeyValues | undefined) => v !== undefined && isDeepStrictEqual(v[key], value);
  if (same(op.theirs)) return 'theirs';
  if (same(op.patch)) return 'mine';
  if (same(op.base)) return 'base';
  return 'another value';
}

/** The pointing record after the rules ran, in words (shared with the test). */
export const POINTING_STATES = {
  unchanged: 'unchanged',
  cleared: 'emptied by a system write whose cause is the deleted record',
  deleted: 'deleted by a system write whose cause is the deleted record',
} as const;

// ---------- the roles ----------

const ROLE_ID = '0190d300-0000-7000-8000-00000000f001';
/** A role that may do everything: the first save of a replay is made with it. */
export const adminRole = (type: RecordTypeDef): RoleDef => ({
  id: '0190d300-0000-7000-8000-00000000f002',
  grants: {},
  rules: { [type.id]: { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW } },
});

/** The one role of a case: its read rule, its update rule and the mode of the operation's field. */
export function roleOf(
  type: RecordTypeDef,
  read: ReadRule,
  mode: FieldMode,
  op: Operation,
): RoleDef {
  const email = fieldId(type, 'email');
  const reads: Record<ReadRule, AccessRule | undefined> = {
    allowed: ALLOW,
    'by condition true': when(eq(email, { value: SEEN })),
    'by condition false': when(eq(email, { value: ELSEWHERE })),
    none: undefined,
  };
  const updates: Record<Operation['update'], AccessRule> = {
    any: ALLOW,
    'todo or flagged': {
      allow: true,
      when: expr({
        op: 'or',
        args: [
          eq(fieldId(type, 'choice'), { value: 'todo' }),
          eq(fieldId(type, 'boolean'), { value: true }),
        ],
      }),
    },
    own: OWN,
  };
  const rule: TypeRule = { create: ALLOW, update: updates[op.update], delete: ALLOW };
  const readRule = reads[read];
  if (readRule) rule.read = readRule;
  if (mode !== 'visible') {
    rule.fields = { [fieldId(type, op.field)]: mode === 'hidden' ? 'hidden' : 'readonly' };
  }
  return { id: ROLE_ID, grants: {}, rules: { [type.id]: rule } };
}

// ---------- the reference model ----------

interface ModelRow {
  ownerId: string;
  /** Keyed by field key. */
  values: KeyValues;
}

function model(roles: RoleDef[], type: RecordTypeDef) {
  const keyOf = new Map(type.fields.map((f) => [f.id, f.key]));
  /** `eq` of a field (or `ownerId`) with a literal or `user.id`, `and`, `or` (permissions.md §1.5). */
  const holdsNode = (node: ExprNode, row: ModelRow): boolean => {
    if (node.op === 'and') return node.args.every((n) => holdsNode(n, row));
    if (node.op === 'or') return node.args.some((n) => holdsNode(n, row));
    if (node.op !== 'eq' || !('field' in node.left)) throw new Error('model: unknown condition');
    const left =
      node.left.field === 'ownerId' ? row.ownerId : row.values[keyOf.get(node.left.field) ?? ''];
    if ('var' in node.right) return node.right.var === 'user.id' && left === USER;
    return 'value' in node.right && left === node.right.value;
  };
  const holds = (c: Expr | undefined, row: ModelRow) => c === undefined || holdsNode(c.root, row);
  const rules = roles.map((r) => r.rules[type.id] ?? {});
  const allowing = (action: RuleAction) => rules.filter((r) => r[action]?.allow === true);
  /** Union of the roles (§2.2). */
  const may = (action: RuleAction, row: ModelRow) =>
    allowing(action).some((r) => holds(r[action]?.when, row));
  const marks = (r: TypeRule, key: string) => r.fields?.[fieldId(type, key)];
  /** §2.3: hidden when every reading role hides it; nothing is hidden without a reading role. */
  const hidden = (key: string) =>
    allowing('read').length > 0 && allowing('read').every((r) => marks(r, key) === 'hidden');
  const writers = rules.filter((r) => r.create?.allow === true || r.update?.allow === true);
  /** §2.4, §4: locked when hidden, or when every writing role marks it. */
  const locked = (key: string) =>
    hidden(key) || (writers.length > 0 && writers.every((r) => marks(r, key) !== undefined));
  return { may, hidden, locked, readable: (row: ModelRow) => may('read', row) };
}
type Model = ReturnType<typeof model>;

const keysOf = (v: KeyValues | undefined) => Object.keys(v ?? {});
const apply = (values: KeyValues, patch: KeyValues): KeyValues => ({ ...values, ...patch });
const unlocked = (m: Model, patch: KeyValues): KeyValues =>
  Object.fromEntries(Object.entries(patch).filter(([key]) => !m.locked(key)));
/** The fields of a saved row the case reports: the operation's field and `long_text`. */
const reported = (op: Operation) => [op.field, 'long_text'];
const shownOf = (m: Model, op: Operation, values: KeyValues) =>
  reported(op).filter((key) => !m.hidden(key) && values[key] !== undefined);
/** Field keys in the order of their ids, as `ConflictError.fields` is sorted (records.md §6.11). */
const byIdOrder = (type: RecordTypeDef, keys: string[]) =>
  [...keys].sort((a, b) => (fieldId(type, a) < fieldId(type, b) ? -1 : 1));

/**
 * records.md §6.13 with permissions.md §3.9: newest first; each entry keeps the fields the reader
 * sees now that the type still has; an update entry with nothing left is left out before paging.
 */
function historyOf(m: Model, type: RecordTypeDef, op: Operation): Outcome {
  const inType = (key: string) => key !== op.removed && type.fields.some((f) => f.key === key);
  const versions: { version: number; action: 'create' | 'update'; keys: string[] }[] = [
    { version: 1, action: 'create', keys: keysOf(op.base) },
  ];
  let values = op.base;
  for (const save of op.saves ?? []) {
    const keys = keysOf(save).filter((k) => !isDeepStrictEqual(values[k], save[k]));
    values = apply(values, save);
    versions.push({ version: versions.length + 1, action: 'update', keys });
  }
  const entries = versions
    .reverse()
    .map((v) => ({ ...v, keys: v.keys.filter((k) => inType(k) && !m.hidden(k)) }))
    .filter((v) => v.action === 'create' || v.keys.length > 0);
  if (op.removed === undefined && op.limit === undefined) {
    const named = entries.some((e) => e.keys.includes(op.field));
    return { named, valueSeen: named };
  }
  const limit = op.limit ?? 25;
  const page = entries.slice(0, limit).map((e) => e.version);
  if (op.removed === undefined) return { versions: page, more: entries.length > limit };
  return { versions: page, more: entries.length > limit, removedSeen: false };
}

/** permissions.md §4.3 with records.md §6.9 (merge) and design D10 (unique). */
function updateOf(m: Model, type: RecordTypeDef, op: Operation): Outcome {
  const base = op.base;
  const stored = apply(base, op.theirs ?? {});
  const row = (values: KeyValues): ModelRow => ({ ownerId: OTHER, values });
  if (!m.readable(row(stored))) return 'not_found';
  if (!m.may('update', row(stored))) return 'forbidden';
  const patch = unlocked(m, op.patch ?? {});
  // The save is stale when another user saved since: merged unless a field clashes.
  if (op.theirs) {
    const mine = keysOf(patch).filter((k) => !isDeepStrictEqual(stored[k], patch[k]));
    const clash = mine.filter((k) => keysOf(op.theirs).includes(k));
    if (clash.length > 0)
      return { conflict: byIdOrder(type, clash), shown: shownOf(m, op, stored) };
  }
  const merged = apply(stored, patch);
  if (!m.may('update', row(merged))) return 'forbidden';
  if (op.holder && keysOf(patch).some((k) => op.holder?.[k] === patch[k])) {
    return { refused: [{ field: op.field, code: 'not_unique' }], leaks: [] };
  }
  const version = op.theirs ? 3 : 2;
  const storedOrigins = Object.fromEntries(
    reported(op).map((k) => [k, originOf(op, k, merged[k])]),
  );
  return { saved: { version, stored: storedOrigins, shown: shownOf(m, op, merged) } };
}

function expectedOf(type: RecordTypeDef, roles: RoleDef[], op: Operation): Outcome {
  const m = model(roles, type);
  /** The records of the cases are another user's, except the target of a `link` case. */
  const theirs = (values: KeyValues): ModelRow => ({ ownerId: OTHER, values });
  switch (op.kind) {
    case 'history':
      return m.readable(theirs(op.base)) ? historyOf(m, type, op) : 'not_found';
    case 'update':
      return updateOf(m, type, op);
    case 'remove': {
      const stored = theirs(apply(op.base, op.theirs ?? {}));
      if (!m.readable(stored)) return 'not_found';
      if (!m.may('delete', stored)) return 'forbidden';
      // records.md §6.10: no merge for a remove; the conflict carries no `fields`.
      return { conflict: null, shown: shownOf(m, op, stored.values) };
    }
    case 'replay update': {
      // records.md §6.14: the record as `get` finds it for the caller now; nothing is written.
      const now = apply(apply(op.base, op.patch ?? {}), op.theirs ?? {});
      if (!m.readable(theirs(now))) return 'not_found';
      const shown = Object.fromEntries(
        shownOf(m, op, now).map((k) => [k, originOf(op, k, now[k])]),
      );
      return { replayed: { same: true, version: 3, shown } };
    }
    case 'replay create': {
      if (!m.readable({ ownerId: USER, values: op.base })) return 'not_found';
      const shown = Object.fromEntries(
        shownOf(m, op, op.base).map((k) => [k, originOf(op, k, op.base[k])]),
      );
      return { replayed: { same: true, version: 1, shown } };
    }
    case 'create': {
      // §4.2: the read rule does not limit `create`; locked values are dropped.
      const patch = unlocked(m, op.patch ?? {});
      if (!m.may('create', { ownerId: USER, values: patch })) return 'forbidden';
      if (op.holder && keysOf(patch).some((k) => op.holder?.[k] === patch[k])) {
        return { refused: [{ field: op.field, code: 'not_unique' }], leaks: [] };
      }
      const stored = Object.fromEntries(reported(op).map((k) => [k, originOf(op, k, patch[k])]));
      return { saved: { version: 1, stored, shown: shownOf(m, op, patch) } };
    }
    case 'link': {
      const target: ModelRow = { ownerId: USER, values: op.base };
      const pointing: ModelRow = { ownerId: OTHER, values: POINTING };
      const pointingSeen = m.readable(pointing);
      const pointingEditable = pointingSeen && m.may('update', pointing);
      const common = { pointingSeen, pointingEditable };
      if (!m.readable(target)) return { target: 'not_found', pointing: 'unchanged', ...common };
      if (!m.may('delete', target))
        return { target: 'forbidden', pointing: 'unchanged', ...common };
      // §4.3 step 5: every pointing record through a `block` field counts, seen or not.
      if (op.via === 'guard') return { target: 'referenced', pointing: 'unchanged', ...common };
      const pointingAfter = op.via === 'link' ? POINTING_STATES.cleared : POINTING_STATES.deleted;
      return { target: 'deleted', pointing: pointingAfter, ...common };
    }
  }
}

/** Every case of one storage setting: read rule × field mode × operation. */
export function part03Cases(type: RecordTypeDef): Part03Case[] {
  const cases: Part03Case[] = [];
  for (const op of OPERATIONS) {
    for (const read of READ_RULES) {
      for (const mode of FIELD_MODES) {
        const roles = [roleOf(type, read, mode, op)];
        cases.push({
          name: `read ${read}, ${op.field} ${mode}: ${op.title}`,
          read,
          mode,
          op,
          roles,
          expected: expectedOf(type, roles, op),
        });
      }
    }
  }
  return cases;
}

/** The values of `op`'s key-valued object, keyed by field id of `type`. */
export const valuesOf = (type: RecordTypeDef, values: KeyValues): Values =>
  Object.fromEntries(Object.entries(values).map(([key, v]) => [fieldId(type, key), v]));
