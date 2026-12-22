// The only place that writes a value into a query (Q41.609, OP11). A text stands in single quotes
// with `\` written `\\` and `'` written `\'`; a control character or a line break is refused. Ids
// are not quoted: whoever writes one into a condition checks it with `digits` (ids.ts).
import { checkDay } from './time.ts';

/** Control characters, the two Unicode line ends, and half a character pair: it is no character. */
const CONTROL = /[\p{Cc}\p{Surrogate}\u2028\u2029]/u;
const FIELD = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)*$/;
const ORDER = /^[a-z][a-z0-9_.]*(?: (?:ASC|DESC))?(?:, [a-z][a-z0-9_.]*(?: (?:ASC|DESC))?)*$/;

function plain(value: string, what: string): string {
  if (typeof value !== 'string' || CONTROL.test(value)) {
    throw new TypeError(`${what} is not a text without control characters`);
  }
  return value;
}

function escaped(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll("'", "\\'");
}

export function quoted(value: string): string {
  return `'${escaped(plain(value, 'value'))}'`;
}

/** The pattern for `LIKE` that finds texts holding `value` as it is. */
export function contains(value: string): string {
  // One pass, so a bracket that is added is not wrapped again.
  const literal = plain(value, 'value').replace(/[[\]%_]/g, '[$&]');
  return `'%${escaped(literal)}%'`;
}

export function dayText(day: string): string {
  return quoted(checkDay(day, 'day'));
}

/**
 * One line: `SELECT a, b FROM x WHERE c AND d ORDER BY e LIMIT n`. The fields, the resource and the
 * order are names from the code; each condition is built by the caller from names and checked
 * values.
 */
export function select({
  fields,
  from,
  where = [],
  orderBy,
  limit,
}: {
  fields: readonly string[];
  from: string;
  where?: readonly string[];
  orderBy?: string;
  limit?: number;
}): string {
  if (fields.length === 0 || !fields.every((field) => FIELD.test(field))) {
    throw new TypeError('fields are not field names');
  }
  if (!FIELD.test(from)) throw new TypeError('from is not a resource name');
  let query = `SELECT ${fields.join(', ')} FROM ${from}`;
  if (where.length > 0) {
    const conditions = where.map((condition) => plain(condition, 'where'));
    if (conditions.some((condition) => condition.trim() === '')) {
      throw new TypeError('where has an empty condition');
    }
    query += ` WHERE ${conditions.join(' AND ')}`;
  }
  if (orderBy !== undefined) {
    if (!ORDER.test(orderBy)) throw new TypeError('orderBy is not a list of field names');
    query += ` ORDER BY ${orderBy}`;
  }
  if (limit !== undefined) {
    if (!Number.isSafeInteger(limit) || limit < 1) {
      throw new TypeError('limit is not a whole number of 1 or more');
    }
    query += ` LIMIT ${limit}`;
  }
  return query;
}
