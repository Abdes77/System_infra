// The form of an answer: the names of its members and their types, without what it says.
import { parse } from 'csv-parse/sync';
import type { WireResponse } from '../../../../../src/advertising/transport/wire-types.ts';
import { isBranch, isObject } from './values.ts';

/** The names of the header row, in order; `own`: how many are the platform's, the rest are the customer's questions. */
export function csvForm(text: string, own?: number): { columns: string[] } {
  // One record, not one line: a customer's question may go over two.
  const [columns = []] = parse(text, { bom: true, to: 1, relax_column_count: true });
  return { columns: columns.slice(0, own) };
}

/** What stands for a body that is neither JSON nor CSV (the page of a front server, a file cut off). */
const OTHER = Symbol('neither JSON nor CSV');
export const OTHER_BODY = 'neither JSON nor CSV';

export const textOf = ({ body }: WireResponse): string =>
  new TextDecoder('utf-8', { ignoreBOM: true }).decode(body);
export const isCsv = ({ headers }: WireResponse): boolean =>
  /\bcsv\b/.test(headers['content-type'] ?? '');

/** The body as a value; undefined for none. `own`: what the platform makes of one that is no JSON. */
export function bodyOf(response: WireResponse, own?: () => unknown): unknown {
  const text = textOf(response);
  if (text === '') return undefined;
  if (!isCsv(response)) {
    try {
      return JSON.parse(text);
    } catch {
      // No JSON: asked below.
    }
  }
  return own?.() ?? (isCsv(response) ? csvForm(text) : OTHER);
}

export interface Form {
  type: string;
  /** Of an object by name, of a list all its elements under '[]'. */
  members: ReadonlyMap<string, readonly Form[]>;
}
/** An id that is a member's name; there may be any number of them. */
const ID = '<id>';

/**
 * Whether a member's name is data: digits, LinkedIn's `urn:`, Meta's `act_<id>`, words for people, or a
 * text of the request or the value that no platform would take for a member (`spring.jpg`).
 */
const isData = (name: string, texts: ReadonlySet<string>): boolean =>
  /^\d+$|^act_\d+$|^urn:|\s/.test(name) || (!/^[\w@$-]+$/.test(name) && texts.has(name));

function typeOf(value: unknown): string {
  if (value === undefined) return 'nothing';
  if (value === null) return 'null';
  if (value === OTHER) return OTHER_BODY;
  if (Array.isArray(value)) return 'a list';
  if (isObject(value)) {
    const { columns } = value;
    // The columns of a file count by name and order.
    const isFile = Array.isArray(columns) && Object.keys(value).length === 1;
    return isFile ? `the columns ${columns.join(',')}` : 'an object';
  }
  // What an id names stands in front of it at LinkedIn; a bare id is another form.
  const urn = typeof value === 'string' ? /^urn:[a-z]+:[A-Za-z]+(?=:)/.exec(value)?.[0] : undefined;
  return urn ?? `a ${typeof value}`;
}

/** `texts`: those of the request and the value the answer belongs to. */
export function formOf(value: unknown, texts: ReadonlySet<string>): Form {
  const type = typeOf(value);
  const members = new Map<string, Form[]>();
  if (isBranch(value) && !type.startsWith('the columns')) {
    for (const [name, part] of Object.entries(value)) {
      const key = Array.isArray(value) ? '[]' : isData(name, texts) ? ID : name;
      members.set(key, [...(members.get(key) ?? []), formOf(part, texts)]);
    }
  }
  return { type, members };
}

/**
 * What `said` has that no form of `known` has, and what it lacks that all of them have. An empty list says
 * nothing of its elements, and no batch needs an id. A `content-type` nobody recorded is no finding.
 */
export function* formProblems(said: Form, known: readonly Form[], path = ''): Generator<string> {
  const like = known.filter(({ type }) => type === said.type);
  if (like.length === 0) {
    const types = [...new Set(known.map(({ type }) => type))].join(' or ');
    yield `${path || 'the answer'} is ${said.type}, not ${types}`;
    return;
  }
  const at = (name: string) =>
    name === '[]' ? `${path}[]` : [path, name].filter(Boolean).join('.');
  for (const [name, parts] of said.members) {
    const there = like.flatMap(({ members }) => members.get(name) ?? []);
    if (there.length === 0) {
      if (at(name) !== 'headers.content-type') yield `${at(name)} is in none that is recorded`;
      continue;
    }
    for (const part of parts) yield* formProblems(part, there, at(name));
  }
  for (const name of like[0]?.members.keys() ?? []) {
    if (name === '[]' || name === ID || said.members.has(name)) continue;
    if (like.every(({ members }) => members.has(name))) yield `${at(name)} is missing`;
  }
}
