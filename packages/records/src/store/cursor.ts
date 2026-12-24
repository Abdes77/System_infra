// Keyset cursors of `list` (docs/contracts/records.md §6.4):
// `base64url(JSON.stringify({ v: 1, q, k, id }))`.
import { createHash } from 'node:crypto';
import { ValidationError } from '@erp/db';
import type { Expr, Sort } from '../contract.ts';
import { UUID } from './get.ts';

/** Where a page ended: the sort key values of its last row in stored form, and its id. */
export interface CursorPosition {
  k: unknown[];
  id: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const CURSOR_MEMBERS = ['id', 'k', 'q', 'v'];

export const invalidCursor = () =>
  new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);

/** JSON with object members in key order, so equal queries give equal text. */
function canonical(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(canonical).join(',')}]`;
  if (typeof x === 'object' && x !== null) {
    const entries = Object.entries(x)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(x) ?? 'null';
}

/**
 * `q` of a cursor: a fingerprint of the type, the parsed filter, the checked sort and the list's
 * named action (absent for a read list, so its cursors are as before; records.md §6.2).
 */
export function queryFingerprint(
  typeId: string,
  filter: Expr | null,
  sort: Sort[],
  action?: string,
): string {
  const text = canonical({
    typeId,
    filter,
    sort: sort.map(({ field, dir }) => ({ field, dir })),
    action,
  });
  return createHash('sha256').update(text).digest('base64url').slice(0, 22);
}

export function encodeCursor(q: string, at: CursorPosition): string {
  return Buffer.from(JSON.stringify({ v: 1, q, k: at.k, id: at.id }), 'utf8').toString('base64url');
}

/**
 * The position of a cursor made for the query with fingerprint `q` and `keys` sort keys; a
 * cursor that does not decode or belongs to another query is `invalid_cursor`. The values in
 * `k` are checked by the caller, which knows their types.
 */
export function decodeCursor(cursor: unknown, q: string, keys: number): CursorPosition {
  if (typeof cursor !== 'string' || !BASE64URL.test(cursor)) throw invalidCursor();
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) throw invalidCursor();
  const members = Object.keys(data).sort();
  const c = data as Record<string, unknown>;
  if (
    members.join() !== CURSOR_MEMBERS.join() ||
    c.v !== 1 ||
    c.q !== q ||
    !Array.isArray(c.k) ||
    c.k.length !== keys ||
    typeof c.id !== 'string' ||
    !UUID.test(c.id)
  ) {
    throw invalidCursor();
  }
  return { k: c.k, id: c.id };
}
