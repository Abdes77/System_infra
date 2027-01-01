// Keyset cursors of `list` (docs/contracts/records.md §6.4):
// `base64url(JSON.stringify({ v: 1, q, k, id }))`.
import { createHash } from 'node:crypto';
import { ValidationError } from '@erp/db';
import type { Expr, Sort } from '../contract.ts';
import { fits } from '../expr/check.ts';
import { UUID } from './get.ts';

/**
 * Where a page ended: the sort key values of its last row, and its id. A value is in stored form,
 * except a time, which is `exactTime`: what the cursor carries is what `afterSql` compares.
 */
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
 * named action (absent for a read list, so its cursors are as before; records.md §6.2). A module
 * view gives its full name as the type and its `params` beside it; no list has any.
 */
export function queryFingerprint(
  typeId: string,
  filter: Expr | null,
  sort: Sort[],
  action?: string,
  params?: Readonly<Record<string, unknown>>,
): string {
  const text = canonical({
    typeId,
    filter,
    sort: sort.map(({ field, dir }) => ({ field, dir })),
    action,
    params,
  });
  return createHash('sha256').update(text).digest('base64url').slice(0, 22);
}

export function encodeCursor(q: string, at: CursorPosition): string {
  return Buffer.from(JSON.stringify({ v: 1, q, k: at.k, id: at.id }), 'utf8').toString('base64url');
}

/**
 * The position of a cursor made for the query with fingerprint `q` and `keys` sort keys; a
 * cursor that does not decode or belongs to another query is `invalid_cursor`. The values in
 * `k` are checked by the caller, which knows their types. `id` tells what an id is where it is no
 * record's (a module view); by default it is a UUID.
 */
export function decodeCursor(
  cursor: unknown,
  q: string,
  keys: number,
  { id = (text) => UUID.test(text) }: { id?: ((text: string) => boolean) | undefined } = {},
): CursorPosition {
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
    !id(c.id)
  ) {
    throw invalidCursor();
  }
  return { k: c.k, id: c.id };
}

const EXACT_TIME = /^(.{19}\.\d{3})\d{3}Z$/;

/**
 * Whether `k` is a time as a cursor carries it: `utcText(sql, 'US')`, six decimals. A cursor made
 * before cursors held the whole value has three and cannot say which rows of its millisecond the
 * page had, so it is no position (`invalid_cursor`): the caller starts the list again.
 */
export function exactTime(k: unknown): k is string {
  const shown = typeof k === 'string' ? EXACT_TIME.exec(k)?.[1] : undefined;
  return shown !== undefined && fits('dateTime', `${shown}Z`);
}

/** One column of the order: a sort key is one, a money key two (currency, then amount). */
export interface Atom {
  sql: string;
  cast: string;
  dir: 'asc' | 'desc';
  /** The database allows no null here, so the position needs no branch for one. */
  notNull?: boolean;
}

/** The id that ends the order, where it is not `r.id` of a record, ascending. */
export interface IdOrder {
  idSql?: string;
  idCast?: string;
  idDir?: 'asc' | 'desc';
}

const beyond = (dir: 'asc' | 'desc') => (dir === 'asc' ? '>' : '<');

/**
 * The rows strictly after a cursor position in the order of the atoms, then the id (`r.id`
 * ascending unless `IdOrder` says otherwise). Each value must be the whole value of its column
 * (`exactTime` for a time): a rounded one is never equal to the column, and rows would come twice
 * or be left out.
 *
 * Where every atom is `notNull` and all directions are equal, that of the id too, it is one row
 * comparison: PostgreSQL starts an index over the same columns there, while it reads every row
 * before the page to test the long form.
 */
export function afterSql(
  atoms: Atom[],
  values: unknown[],
  id: string,
  params: unknown[],
  { idSql = 'r.id', idCast = 'uuid', idDir = 'asc' }: IdOrder = {},
): string {
  // A column that is never null has no place "at no value": only a changed cursor names one.
  if (atoms.some((a, i) => a.notNull && (values[i] ?? null) === null)) throw invalidCursor();
  if (atoms.length > 0 && atoms.every((a) => a.notNull && a.dir === idDir)) {
    const columns = [...atoms.map((a) => a.sql), idSql].join(', ');
    const position = [...atoms.map((a) => a.cast), idCast].map((cast, i) => {
      params.push(i < atoms.length ? values[i] : id);
      return `$${params.length}::${cast}`;
    });
    return `(${columns}) ${beyond(idDir)} (${position.join(', ')})`;
  }
  params.push(id);
  let tail = `${idSql} ${beyond(idDir)} $${params.length}::${idCast}`;
  for (let i = atoms.length - 1; i >= 0; i--) {
    const { sql, cast, dir, notNull } = atoms[i] as Atom;
    const value = values[i];
    if (value === null || value === undefined) {
      // No value sorts last in both directions: only rows without a value can follow.
      tail = `(${sql} is null and ${tail})`;
      continue;
    }
    params.push(value);
    const p = `$${params.length}::${cast}`;
    const orNull = notNull ? '' : `${sql} is null or `;
    tail = `(${orNull}${sql} ${beyond(dir)} ${p} or (${sql} = ${p} and ${tail}))`;
  }
  return tail;
}
