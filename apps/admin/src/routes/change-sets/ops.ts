// The operations of a change set as the form makes them: pasted as JSON or built one at a time,
// both checked the way the server checks them (`draftOpSchema`, and nothing the schema would drop).
// JSON is parsed as data and never run. No React and no API here.
import { schemas } from '@erp/api-contract';
import type { ChangeSetEntry } from '@erp/api-contract-admin';

export type Op = ChangeSetEntry['ops'][number];

export const NAME_MAX = 200;
export const OPS_MAX = 200;
export const TEMPLATES_MAX = 50;

/** Not `restore`: it brings back what a layer below holds, and a template has none below it. */
export const OP_TYPES = ['add', 'update', 'remove'] as const;
export type OpType = (typeof OP_TYPES)[number];
export const KINDS = [
  'record_type',
  'field',
  'nav_item',
  'page',
  'role',
  'theme',
  'workflow',
  'view',
  'data_source',
] as const;
export type Kind = (typeof KINDS)[number];

/** The first place where `kept` no longer holds what `sent` holds, or null. */
function lost(sent: unknown, kept: unknown, at: string): string | null {
  if (sent === null || typeof sent !== 'object') return Object.is(sent, kept) ? null : at;
  if (kept === null || typeof kept !== 'object') return at;
  for (const [key, value] of Object.entries(sent)) {
    const place = at === '' ? key : `${at}.${key}`;
    if (!Object.hasOwn(kept, key)) return place;
    const found = lost(value, (kept as Record<string, unknown>)[key], place);
    if (found !== null) return found;
  }
  return null;
}

/** `value` as an operation, or the member that is not right ('' for the whole). */
export function checkOp(value: unknown): { op: Op } | { at: string } {
  const result = schemas.draftOpSchema.safeParse(value);
  if (result.success) {
    const at = lost(value, result.data, '');
    return at === null ? { op: result.data as Op } : { at };
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { at: '' };
  const type = (value as { op?: unknown }).op;
  const member = schemas.draftOpSchema.options.find((option) => option.shape.op.value === type);
  if (!member) return { at: 'op' };
  return { at: member.safeParse(value).error?.issues[0]?.path.join('.') ?? '' };
}

export type Pasted =
  | { ops: Op[] }
  | { problem: 'broken' | 'none' | 'too_many' }
  | { problem: 'shape'; number: number; at: string }
  /** An operation that the server would take and never carry out on a template. */
  | { problem: 'restore'; number: number };

/** A pasted list of operations, or one; `have` is how many the list already holds. */
export function parsePasted(text: string, have: number): Pasted {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problem: 'broken' };
  }
  const list: unknown[] = Array.isArray(value) ? value : [value];
  if (list.length === 0) return { problem: 'none' };
  if (have + list.length > OPS_MAX) return { problem: 'too_many' };
  const ops: Op[] = [];
  for (const [index, entry] of list.entries()) {
    const checked = checkOp(entry);
    if ('at' in checked) return { problem: 'shape', number: index + 1, at: checked.at };
    if (checked.op.op === 'restore') return { problem: 'restore', number: index + 1 };
    ops.push(checked.op);
  }
  return { ops };
}

export interface Builder {
  op: OpType;
  kind: Kind;
  key: string;
  /** The object that is changed or removed. */
  id: string;
  /** The id a new object gets. */
  newId: string;
  body: string;
}

export type BuilderField = 'key' | 'id' | 'body';
export type Built =
  | { op: Op }
  | { field: BuilderField; problem: 'required' | 'broken' }
  | { field: BuilderField; problem: 'shape'; at: string };

/** The operation of the builder's fields, or what is wrong and where. */
export function buildOp(builder: Builder): Built {
  const { op, kind } = builder;
  const key = builder.key.trim();
  const id = builder.id.trim();
  const needsBody = op === 'add' || op === 'update';
  if (op === 'add' && key === '') return { field: 'key', problem: 'required' };
  if (op !== 'add' && id === '') return { field: 'id', problem: 'required' };
  let body: unknown;
  if (needsBody) {
    if (builder.body.trim() === '') return { field: 'body', problem: 'required' };
    try {
      body = JSON.parse(builder.body);
    } catch {
      return { field: 'body', problem: 'broken' };
    }
  }
  const made =
    op === 'add'
      ? { op, object: { id: builder.newId, kind, key, body } }
      : op === 'update'
        ? { op, id, body }
        : { op, id };
  const checked = checkOp(made);
  if ('op' in checked) return checked;
  const field: BuilderField = /(^|\.)body(\.|$)/.test(checked.at)
    ? 'body'
    : checked.at.endsWith('key')
      ? 'key'
      : 'id';
  return { field, problem: 'shape', at: checked.at.replace(/^(object\.)?body\.?/, '') };
}
