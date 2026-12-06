// Shared by the frozen tests of this folder. Frozen with them.
import { type Actor, ValidationError } from '@erp/db';
import type {
  AccessPolicy,
  AccessRule,
  Expr,
  ExprNode,
  Operand,
  RecordRow,
  RecordTypeDef,
  TypePolicy,
} from '@erp/records';
import { OWN_RECORDS } from '../../src/index.ts';

export {
  fieldId,
  STORAGES,
  sampleType,
  tableOf,
  valuesById,
} from '../../../records/test/contract/support.ts';

export const USER = '018f3c00-0000-7000-8000-000000000001';
export const OTHER = '018f3c00-0000-7000-8000-000000000002';
/** A well-formed id that names no field, type or record. */
export const UNKNOWN = '018f3c00-0000-7000-8000-0000000000ff';

export const ALLOW: AccessRule = { allow: true };
export const DENY: AccessRule = { allow: false };
export const expr = (root: ExprNode): Expr => ({ v: 1, root });
export const when = (root: ExprNode): AccessRule => ({ allow: true, when: expr(root) });
export const eq = (field: string, right: Operand): ExprNode => ({
  op: 'eq',
  left: { field },
  right,
});
/** "Own records only" (permissions.md §1.5). */
export const OWN: AccessRule = { allow: true, when: OWN_RECORDS };

/** A policy for one type that allows everything, except what `over` says. */
export const policyOf = (type: RecordTypeDef, over: Partial<TypePolicy> = {}): AccessPolicy => ({
  types: {
    [type.id]: {
      read: ALLOW,
      create: ALLOW,
      update: ALLOW,
      delete: ALLOW,
      hidden: [],
      readonly: [],
      ...over,
    },
  },
});
export const actorOf = (userId: string): Actor => ({
  userId,
  staffId: null,
  requestId: `permissions-${userId}`,
});

/** The error `fn` rejects with, or a text that says it did not. */
export const errorOf = (fn: () => Promise<unknown>): Promise<unknown> =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );
/** `{ path, code }` of every issue of a ValidationError; any other value as it is. */
export const issuesIn = (e: unknown): unknown =>
  e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e;
/** The row without the values of the given fields: what a caller sees when they are hidden. */
export const without = (row: RecordRow, hidden: string[]): RecordRow => ({
  ...row,
  values: Object.fromEntries(Object.entries(row.values).filter(([id]) => !hidden.includes(id))),
});
export const idsOf = (rows: RecordRow[]): string[] => rows.map((r) => r.id);
