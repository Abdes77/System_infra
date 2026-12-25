// Reads the JSON of an answer. What is missing or has another form throws `Unreadable`, which names
// the member and never its value; `operation` (operation.ts) turns that into an error of class
// `unknown`. Only own members count, so `toString` or `__proto__` never answer for Google. `null`
// is the same as absent, as the JSON form of protocol buffers says.
import { digits } from './ids.ts';
import type { WireContext } from './wire.ts';

export type JsonObject = Record<string, unknown>;

export class Unreadable extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'Unreadable';
  }
}

const NUMERIC = /^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The object the bytes hold as JSON in UTF-8, or null for anything else. */
export function parseJson(bytes: Uint8Array): JsonObject | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

/** The own member of an object; undefined when it is absent, null, or `o` is no object. */
export function member(o: unknown, key: string): unknown {
  return isObject(o) && Object.hasOwn(o, key) ? (o[key] ?? undefined) : undefined;
}

export function optObject(o: JsonObject, key: string): JsonObject | null {
  const value = member(o, key);
  if (value === undefined) return null;
  if (!isObject(value)) throw new Unreadable(`${key} is not an object`);
  return value;
}

export function objectAt(o: JsonObject, key: string): JsonObject {
  const value = optObject(o, key);
  if (value === null) throw new Unreadable(`${key} is missing`);
  return value;
}

/** Google leaves an empty list out, so an absent one is `[]`. */
export function listAt(o: JsonObject, key: string): unknown[] {
  const value = member(o, key);
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Unreadable(`${key} is not a list`);
  return value;
}

/**
 * Every resource name of a row must be one of the account that was asked. A row of another account
 * would count its spending here. Names of Google's own things (`geoTargetConstants/…`) name none.
 */
function checkNames(account: string, row: unknown): void {
  if (!isObject(row)) return;
  const name = member(row, 'resourceName');
  if (typeof name === 'string' && name.startsWith('customers/')) {
    const own = `customers/${account}`;
    if (name !== own && !name.startsWith(`${own}/`)) {
      throw new Unreadable('resourceName names something of another account');
    }
  }
  for (const key in row) checkNames(account, row[key]);
}

/** One name of a mask. JSON writes `metrics.costMicros`; `metrics.cost_micros` is the same name. */
const plain = (field: string): string => field.trim().replaceAll('_', '').toLowerCase();

/**
 * The rows of a search on this account. Google writes `fieldMask` also when there are none, so an
 * answer without it is not one to our question, and must not read as "nothing is there". `asked` is
 * a field the question certainly named: a mask without it is of another question.
 */
export function rowsOf(account: string, json: JsonObject, asked?: string): JsonObject[] {
  const mask = optText(json, 'fieldMask');
  if (!mask) throw new Unreadable('fieldMask is missing');
  if (asked !== undefined && !mask.split(',').some((field) => plain(field) === plain(asked))) {
    throw new Unreadable(`fieldMask does not name ${asked}`);
  }
  const rows = listAt(json, 'results') as JsonObject[];
  for (const row of rows) checkNames(account, row);
  return rows;
}

/** The entry of the answer to a single operation. With a second one nobody knows which is ours. */
export function onlyAt(o: JsonObject, key: string): JsonObject {
  const [only, ...more] = listAt(o, key);
  if (more.length > 0) throw new Unreadable(`${key} has more than one entry`);
  return only as JsonObject;
}

export function optText(o: JsonObject, key: string): string | null {
  const value = member(o, key);
  if (value === undefined) return null;
  if (typeof value !== 'string') throw new Unreadable(`${key} is not a text`);
  return value;
}

export function textAt(o: JsonObject, key: string): string {
  const value = optText(o, key);
  if (value === null) throw new Unreadable(`${key} is missing`);
  return value;
}

/** An id: Google writes its 64-bit numbers as text. */
export function digitsAt(o: JsonObject, key: string): string {
  const value = textAt(o, key);
  try {
    return digits(value, key);
  } catch {
    throw new Unreadable(`${key} is not an id`);
  }
}

/** Throws unless the text is the name of an object of this kind in this account. */
export function checkOwn(
  { accountId }: Pick<WireContext, 'accountId'>,
  o: JsonObject,
  key: string,
  collection: string,
): void {
  if (!textAt(o, key).startsWith(`customers/${accountId}/${collection}/`)) {
    throw new Unreadable(`${key} does not name an object of this account`);
  }
}

function optNumber(o: JsonObject, key: string): number | null {
  const value = member(o, key);
  if (value === undefined) return null;
  const number = typeof value === 'string' && NUMERIC.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    throw new Unreadable(`${key} is not a number`);
  }
  return number;
}

/** A number, or the text of one. */
export function numberAt(o: JsonObject, key: string): number {
  const value = optNumber(o, key);
  if (value === null) throw new Unreadable(`${key} is missing`);
  return value;
}

/** As `numberAt`, but absent is 0. Never for a cost: a missing cost must not read as "free". */
export function numberOr0(o: JsonObject, key: string): number {
  return optNumber(o, key) ?? 0;
}

/** A count: whole and not negative; absent is 0. */
export function countOr0(o: JsonObject, key: string): number {
  const value = numberOr0(o, key);
  if (!Number.isSafeInteger(value) || value < 0) throw new Unreadable(`${key} is not a count`);
  return value;
}

export function flagAt(o: JsonObject, key: string): boolean {
  const value = member(o, key) ?? false;
  if (typeof value !== 'boolean') throw new Unreadable(`${key} is not true or false`);
  return value;
}
