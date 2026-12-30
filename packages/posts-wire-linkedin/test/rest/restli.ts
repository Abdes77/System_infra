// An address as LinkedIn reads it under protocol 2.0.0 (docs/research/posting-linkedin.md, "Common to every
// request"): a key in the path is encoded whole; in the query the commas and brackets of `List(…)` and of
// a record stay plain, and every value between them is encoded. Anything else is a request LinkedIn refuses.
export type Value = string | Value[] | { [key: string]: Value };

export interface Address {
  host: string;
  /** Decoded. */
  path: readonly string[];
  query: ReadonlyMap<string, Value>;
  /** The query as it was written, for the link to a next page. */
  pairs: readonly (readonly [string, string])[];
}

const PLAIN = /^(?:[A-Za-z0-9\-._~]|%[0-9A-Fa-f]{2})+$/;

function decoded(text: string): string | null {
  if (!PLAIN.test(text)) return null;
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The end of the piece that begins at `from`: the next of `signs` outside of brackets. */
function endOf(text: string, from: number, signs: string): number {
  let depth = 0;
  for (let at = from; at < text.length; at += 1) {
    const sign = text.charAt(at);
    if (depth === 0 && signs.includes(sign)) return at;
    if (sign === '(') depth += 1;
    if (sign === ')') depth -= 1;
  }
  return text.length;
}
function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  for (let at = 0; at <= text.length; ) {
    const end = endOf(text, at, ',');
    pieces.push(text.slice(at, end));
    at = end + 1;
  }
  return pieces;
}

/** null: LinkedIn would not read it. */
export function readValue(text: string): Value | null {
  const inside = /^(List)?\((.*)\)$/s.exec(text);
  if (inside === null) return decoded(text);
  const pieces = inside[2] === '' ? [] : piecesOf(inside[2] ?? '');
  if (inside[1] === 'List') {
    const values = pieces.map(readValue);
    return values.every((one) => one !== null) ? values : null;
  }
  const record: Record<string, Value> = {};
  for (const piece of pieces) {
    const colon = piece.indexOf(':');
    const value = colon < 1 ? null : readValue(piece.slice(colon + 1));
    if (value === null) return null;
    record[piece.slice(0, colon)] = value;
  }
  return record;
}

export type Misread = 'address' | 'path' | 'query';

export function readAddress(url: string): Address | Misread {
  const [, host, path = '', search] =
    /^https:\/\/([^/?#]+)\/([^?#]*)(?:\?([^#]*))?$/.exec(url) ?? [];
  if (host === undefined) return 'address';
  const keys = path.split('/').map(decoded);
  if (!keys.every((one) => one !== null)) return 'path';
  const query = new Map<string, Value>();
  const pairs: [string, string][] = [];
  for (const pair of search === undefined ? [] : search.split('&')) {
    const at = pair.indexOf('=');
    const key = pair.slice(0, at);
    const value = at < 1 ? null : readValue(pair.slice(at + 1));
    if (value === null || query.has(key)) return 'query';
    query.set(key, value);
    pairs.push([key, pair.slice(at + 1)]);
  }
  return { host, path: keys, query, pairs };
}
