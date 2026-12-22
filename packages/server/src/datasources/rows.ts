// Rows of an outside system (docs/design/part-09.md 2.41, 2.45 and 4.6), the one helper of data
// sources and scheduled imports. `substituteParams` puts the params of a data source into an
// operation's input; `connectorRows` calls the operation once through `callConnector` and turns the
// answer, JSON or CSV, into rows of cells. The answer is hostile: what cannot be read is
// `upstream_invalid`, never an exception, and `callConnector` cleans the cells of its secrets.
import {
  type DataSourceColumn,
  type DataSourceRows,
  type Json,
  type JsonObject,
  PARAM_PLACEHOLDER,
} from '@erp/config';
import type { Actor, TenantDb } from '@erp/db';
import {
  CONNECTOR_BODY_MAX_BYTES,
  callConnector,
  convertOutput,
  readConnection,
  readPointer,
  usableConnection,
} from '../connectors/index.ts';
import { parseCsv } from '../procedures/csv-import.ts';

export type ParamValues = Readonly<Record<string, string | number | boolean | null>>;

/** The value of the param `param` cannot be put where the input names it; never holds the value. */
export class ParamValueError extends Error {
  readonly param: string;
  constructor(param: string) {
    super(`the value of the param ${param} cannot be used`);
    this.name = 'ParamValueError';
    this.param = param;
  }
}

const CONTROL = /\p{Cc}/u;
/** What a value may not complete together with the text around it: a placeholder of the gate. */
const SECRET = /\{\{secret:[^{}]*\}\}/g;
/** The same in a path, and a parent segment. */
const SECRET_OR_PARENT = /\{\{secret:[^{}]*\}\}|\.\./g;

/** The text of a param; in a path, encoded so that it is exactly one segment. */
function paramText(name: string, params: ParamValues, inPath: boolean): string {
  const value = Object.hasOwn(params, name) ? params[name] : null;
  const text = value === null || value === undefined ? '' : String(value);
  if (text.includes('{{') || CONTROL.test(text)) throw new ParamValueError(name);
  if (!inPath) return text;
  if (text === '' || text === '.' || /\.\.|[/\\]/.test(text)) throw new ParamValueError(name);
  try {
    return encodeURIComponent(text);
  } catch {
    // Half of a surrogate pair has no encoded form.
    throw new ParamValueError(name);
  }
}

function fillLeaf(leaf: string, params: ParamValues, inPath: boolean): string {
  let last: string | undefined;
  const filled = leaf.replace(PARAM_PLACEHOLDER, (_m, name: string) => {
    last = name;
    return paramText(name, params, inPath);
  });
  if (last === undefined) return leaf;
  // Two harmless values side by side, or a value beside a brace of the text, can still complete
  // what each alone may not hold: `{` and `{secret:token}}`.
  const refused = inPath ? SECRET_OR_PARENT : SECRET;
  const count = (text: string): number => text.match(refused)?.length ?? 0;
  const own = leaf.split(PARAM_PLACEHOLDER).reduce((sum, part) => sum + count(part), 0);
  if (count(filled) > own) throw new ParamValueError(last);
  return filled;
}

/**
 * A copy of `input` in which each `{{param:<name>}}` of a string leaf is the param's value as text
 * (null or absent: empty). One pass: a value is never read for placeholders. Throws
 * `ParamValueError` for a text that holds `{{` or a control character, and, in the top-level member
 * `path`, for a value that would not be exactly one path segment.
 */
export function substituteParams(input: JsonObject, params: ParamValues): JsonObject {
  const out: JsonObject = {};
  // No recursion: `input` may be nested as deep as its size allows.
  const open: [from: JsonObject | Json[], to: JsonObject | Json[], inPath: boolean][] = [
    [input, out, false],
  ];
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const [from, to, below] = next;
    for (const [name, value] of Object.entries(from) as [string, Json][]) {
      const inPath = below || (from === input && name === 'path');
      let copy = value;
      if (typeof value === 'string') copy = fillLeaf(value, params, inPath);
      else if (typeof value === 'object' && value !== null) {
        const inner: JsonObject | Json[] = Array.isArray(value) ? [] : {};
        open.push([value, inner, inPath]);
        copy = inner;
      }
      // An own member even for a name like `__proto__`.
      Object.defineProperty(to, name, {
        value: copy,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
  }
  return out;
}

export interface RowsColumn {
  key: string;
  /** `raw` (imports): a scalar or a list of scalars as it is, anything else its JSON text. */
  type: DataSourceColumn['type'] | 'raw';
  /** A JSON pointer inside a row (`json`), the name of a header (`csv`). */
  from: string;
}

export interface ConnectorRowsInput {
  connectionId: string;
  operation: string;
  /** With its params already substituted. */
  input: JsonObject;
  rows: DataSourceRows;
  columns: RowsColumn[];
  maxRows: number;
  source: 'datasource' | 'import';
  /** The tenant's feature keys that are on. */
  features: readonly string[];
}

export type ConnectorRowsResult =
  | { ok: true; rows: Json[][]; truncated: boolean }
  | { ok: false; code: string; status?: number; transient: boolean };

const isScalar = (value: Json): boolean => value === null || typeof value !== 'object';
/** `JSON.parse` reads `1e999` as Infinity, which JSON cannot hold. */
const finite = (value: Json): Json =>
  typeof value === 'number' && !Number.isFinite(value) ? null : value;

/**
 * Whether `text` is a day of the calendar written `YYYY-MM-DD`. `Date` turns 30 February into
 * 2 March, so only a date that comes back as it went in is one.
 */
export function isCalendarDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const iso = convertOutput(`${text}T00:00:00Z`, 'date');
  return typeof iso === 'string' && iso.startsWith(text);
}

/** One cell; what does not convert is null, and only `raw` can be a list. */
function cellOf(value: Json | undefined, type: RowsColumn['type']): Json {
  if (value === undefined || value === null) return null;
  switch (type) {
    case 'raw':
      if (isScalar(value)) return finite(value);
      return Array.isArray(value) && value.every(isScalar)
        ? value.map(finite)
        : JSON.stringify(value);
    case 'datetime':
      return convertOutput(value, 'date');
    case 'date': {
      // The calendar date as written, never moved by a time zone.
      const day = typeof value === 'string' ? value.slice(0, 10) : '';
      return isCalendarDay(day) ? day : null;
    }
    default:
      return convertOutput(value, type);
  }
}

/**
 * The most characters the cells of one answer hold together. What is no text counts 8, and so does
 * the place of each item of a list.
 */
const MAX_CELL_CHARS = 4 * CONNECTOR_BODY_MAX_BYTES;

const sizeOf = (cell: Json): number => {
  if (typeof cell === 'string') return cell.length;
  return Array.isArray(cell) ? cell.reduce<number>((sum, item) => sum + 8 + sizeOf(item), 0) : 8;
};

/**
 * `cellOf` for the cells of one answer. Many columns may name one value, or values inside each
 * other, so 5 MB can become gigabytes of cells; past `MAX_CELL_CHARS` it throws.
 */
function boundedCells(): typeof cellOf {
  let size = 0;
  return (value, type) => {
    const cell = cellOf(value, type);
    size += sizeOf(cell);
    if (size > MAX_CELL_CHARS) throw new Error('the cells are too large');
    return cell;
  };
}

/** The first `maxRows` rows of a JSON document, and whether there are more; throws when it has none. */
function jsonRows(text: string, pointer: string, columns: RowsColumn[], maxRows: number): Json {
  const list = readPointer(JSON.parse(text) as Json, pointer);
  if (!Array.isArray(list)) throw new Error('the pointer names no list');
  const cell = boundedCells();
  const rows = list.slice(0, maxRows).map((row) => {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      throw new Error('a row is no object');
    }
    return columns.map((c) => cell(readPointer(row, c.from), c.type));
  });
  return [list.length > maxRows, rows];
}

/** The same of a CSV text, whose first line is the header; throws when it lacks a column. */
function csvRows(text: string, columns: RowsColumn[], maxRows: number): Json {
  // The header, the rows and one more, which tells whether there are more.
  const [header = [], ...lines] = parseCsv(text, maxRows + 2);
  const names = header.map((name) => name.trim());
  const at = columns.map((c) => names.indexOf(c.from));
  if (at.includes(-1)) throw new Error('the header lacks a column');
  const cell = boundedCells();
  const rows = lines
    .slice(0, maxRows)
    .map((cells) => columns.map((c, i) => cell(cells[at[i] as number], c.type)));
  return [lines.length > maxRows, rows];
}

/**
 * The rows an operation of a tenant's connection answers. Refused before any call:
 * `connection_missing`, `connection_disabled`, `connector_off` and, for an operation that may do
 * more than read, `operation_not_allowed`. Codes of the answer: `upstream_status` (with `status`),
 * `upstream_invalid`, `too_large`; the other codes are `callConnector`'s.
 */
export async function connectorRows(
  db: TenantDb,
  actor: Actor,
  c: ConnectorRowsInput,
): Promise<ConnectorRowsResult> {
  const refused = (code: string): ConnectorRowsResult => ({ ok: false, code, transient: false });
  const found = usableConnection(await readConnection(db, c.connectionId), c.features);
  if ('refusal' in found) return refused(found.refusal);
  const op = found.def.operations.find((o) => o.key === c.operation);
  if (op?.rows?.(c.input) !== true) return refused('operation_not_allowed');

  const res = await callConnector(db, actor, {
    connectionId: c.connectionId,
    operation: c.operation,
    input: c.input,
    source: c.source,
    features: c.features,
    body: {
      maxBytes: CONNECTOR_BODY_MAX_BYTES,
      // A pair, not an object: `callConnector` cleans member names too, and a secret may be `rows`.
      read: (body) => {
        // Drops a byte order mark; bytes that are not UTF-8 throw.
        const text = new TextDecoder('utf-8', { fatal: true }).decode(body);
        return c.rows.format === 'json'
          ? jsonRows(text, c.rows.pointer, c.columns, c.maxRows)
          : csvRows(text, c.columns, c.maxRows);
      },
    },
  });
  // A redirect is not followed, so its status is a success of the call but no answer with rows.
  if (res.status !== undefined && (res.status < 200 || res.status > 299)) {
    const transient = !res.ok && res.transient;
    return { ok: false, code: 'upstream_status', status: res.status, transient };
  }
  if (!res.ok) {
    if (res.code === 'response_unreadable') return refused('upstream_invalid');
    const code = res.code === 'response_too_large' ? 'too_large' : res.code;
    return { ok: false, code, transient: res.transient };
  }
  const [truncated, rows] = res.data as [boolean, Json[][]];
  return { ok: true, rows, truncated };
}
