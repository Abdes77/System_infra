// The speaker's check, checked (Q41.2204). One mistake after another is put into every member of what is
// sent, answered and refused: a member renamed, an amount times 10 and times 100, the next page dropped,
// an id exchanged for another of the same form. A mistake is noticed when `hearingProblems` or
// `sayingProblems` finds something it did not find before (a speaker that throws is one of those). One that
// nobody notices is named, unless `unread` names its member. Which number is an amount, which text a cursor
// or an id, is told by comparing input or value with the text, never by a member's name alone.
//
// Where a mistake goes: into the request the wire builds; into the text the speaker says, as the wire gets
// it (the form of the speaker's own text is compared by `sayingProblems` itself, so it is left as it is);
// and into what the wire reads of an error. Paths: `request.<place>`, `answer.<place>` and
// `error.<code>.<member>`, with places `body.a[].b`, `query.a`, `path.1`, `header.a`; a CSV, packed or not,
// is `body.<column>`.
//
// Two things it cannot see: a `findByMarker` that no longer compares (the marker does not leave: the fault
// `marker_not_compared` of TADRS07b), and whose object an exchanged id is (a world with two tenants:
// TADRS06b and KAD27). A body that is neither JSON, a form nor CSV (a file of bytes) is not spoiled. A next
// page the answer tells by a count alone (page 2 of 3) has no cursor to drop: there the renames count.
import { parse } from 'csv-parse/sync';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type {
  WireContext,
  WireError,
  WireRequest,
  WireResponse,
} from '../../../../src/advertising/transport/wire-types.ts';
import { expectedOf } from './check/lists.ts';
import { formsOf, isRawJSON, parsed, rawJSON } from './check/request.ts';
import { errorsIn, firstBuild, isRefusal } from './check/said.ts';
import { asJson, type Branch, isBranch, isObject, textsOf, wholesOf } from './check/values.ts';
import type { AnyOperation } from './kit.ts';
import { hearingProblems, type SayingSubject, sayingProblems } from './speaker-check.ts';

export interface BlindSpotSubject extends SayingSubject {
  /** Members of a request or an answer that nothing of ours reads: by operation, with the reason. */
  unread: Readonly<Record<string, readonly { path: string; reason: string }[]>>;
}

export interface BlindSpotReport {
  problems: string[];
  /** The mistakes tried, by operation, and by `<operation> error <code>` for each error. */
  tried: ReadonlyMap<string, number>;
}

type Kind =
  | 'renamed'
  | 'times 10'
  | 'times 100'
  | 'next page dropped'
  | 'id exchanged'
  /** The second id of one text (`customers/1/campaigns/2`), and so on. */
  | `id ${number} exchanged`
  | 'id in the name exchanged';

/** What the texts of one exchange are compared with. */
interface Refs {
  amounts: ReadonlySet<string>;
  ids: ReadonlySet<string>;
  cursors: ReadonlySet<string>;
}

/** Told of every mistake a text can have, at its path; true: make it now. */
type Spoil = (path: string, kind: Kind) => boolean;

const SUFFIX = '_x';
const GONE = Symbol('the member is gone');

const numbersIn = (value: unknown): number[] => {
  if (isBranch(value)) return Object.values(value).flatMap(numbersIn);
  return typeof value === 'number' && value !== 0 ? [value] : [];
};

const hasDigit = (text: string): boolean => /\d/.test(text);

/** The ids of a text one by one: `customers/1/campaigns/2` has two, an instant or an address is one whole. */
function idsOf(text: string): string[] {
  const parts = /^\d{4}-\d\d-\d\dT/.test(text) ? [] : wholesOf(text).slice(1).filter(hasDigit);
  return parts.length > 0 ? parts : [text];
}

/** What of a cursor may be the platform's own: our wires wrap it (`manual:2`), Google's in base64. */
function partsOfCursor(cursor: string): string[] {
  const inside = Buffer.from(cursor, 'base64url').toString();
  return [cursor, ...(/^[ -~]+$/.test(inside) ? [inside] : [])]
    .flatMap((text) => [
      ...text.split(/[^A-Za-z0-9-]+/),
      ...[...text.matchAll(/[.:]/g)].map(({ index }) => text.slice(index + 1)),
    ])
    .filter(hasDigit);
}

function refsOf({ currencyDigits, ...ctx }: WireContext, ...of: unknown[]): Refs {
  const amounts = new Set<string>();
  for (const number of numbersIn(of)) {
    for (const form of formsOf(String(number), { timeZone: 'UTC' })) amounts.add(form);
    // Millionths of the unit, as some platforms write money.
    amounts.add(String(number * 10 ** (6 - currencyDigits)));
  }
  const cursorsOf = (one: unknown): string[] =>
    isObject(one)
      ? [one.cursor, one.nextCursor].filter((x): x is string => typeof x === 'string')
      : [];
  const whole = of.flatMap(cursorsOf);
  const others = of.map((one) =>
    isObject(one) ? { ...one, cursor: null, nextCursor: null } : one,
  );
  // A part that is also something else (the account whose turn it is) says nothing of the page.
  const elsewhere = new Set(textsOf([...others, ctx]).flatMap(wholesOf));
  const parts = whole.flatMap(partsOfCursor).filter((part) => !elsewhere.has(part));
  const ids = [...textsOf([...of, ctx]).flatMap(idsOf), ...parts];
  return {
    amounts,
    ids: new Set(ids.filter((one) => hasDigit(one) && !/\s/.test(one))),
    cursors: new Set([...whole, ...parts]),
  };
}

/**
 * Every id that stands in a text, the longest at each place, also between words (`act_1`, Google's
 * queries); there one or two characters are no evidence.
 */
function idsIn(text: string, ids: ReadonlySet<string>): { at: number; id: string }[] {
  if (ids.has(text)) return [{ at: 0, id: text }];
  const wholes = new Set(wholesOf(text));
  const words = [...text.matchAll(/[A-Za-z0-9]+/g)].map((word) => ({
    at: word.index,
    end: word.index + word[0].length,
  }));
  const found: { at: number; id: string }[] = [];
  let free = 0;
  for (const [first, { at }] of words.entries()) {
    if (at < free) continue;
    const id = words
      .slice(first, first + 8)
      .map(({ end }) => text.slice(at, end))
      .findLast((one) => ids.has(one) && (one.length > 2 || wholes.has(one)));
    if (id === undefined) continue;
    found.push({ at, id });
    free = at + id.length;
  }
  return found;
}

/** Another id of the same form: each digit one further, and none becomes a leading zero. */
const otherId = (id: string): string => id.replace(/\d/g, (d) => String(d === '9' ? 1 : +d + 1));

/** A number or the text of one, `factor` times as large and written as before. */
function times(text: string, factor: number): string {
  const decimals = /\.(\d+)$/.exec(text)?.[1]?.length ?? 0;
  return (Number(text) * factor).toFixed(decimals);
}

/** One text or number at a path, with the one mistake asked for; `GONE` for a dropped page. */
function leaf(value: unknown, path: string, refs: Refs, spoil: Spoil): unknown {
  const raw = isRawJSON(value);
  if (!raw && typeof value !== 'string' && typeof value !== 'number') return value;
  const text = raw ? String((value as { rawJSON: string }).rawJSON) : String(value);
  let out: unknown = value;
  if (refs.cursors.has(text) && spoil(path, 'next page dropped')) return GONE;
  if (refs.amounts.has(text) && Number.isFinite(Number(text)) && Number(text) !== 0) {
    for (const factor of [10, 100] as const) {
      if (!spoil(path, `times ${factor}`)) continue;
      if (typeof value === 'number') out = value * factor;
      else out = raw ? rawJSON(times(text, factor)) : times(text, factor);
    }
  }
  // A number that is an amount is not also taken for an id.
  if (typeof value === 'number' && refs.amounts.has(text)) return out;
  for (const [nth, { at, id }] of idsIn(text, refs.ids).entries()) {
    if (!spoil(path, nth === 0 ? 'id exchanged' : `id ${nth + 1} exchanged`)) continue;
    const next = `${text.slice(0, at)}${otherId(id)}${text.slice(at + id.length)}`;
    out = raw ? rawJSON(next) : typeof value === 'number' ? Number(next) : next;
  }
  return out;
}

/** A JSON value with the mistake: every member of every object, every text and number. */
function inJson(value: unknown, path: string, refs: Refs, spoil: Spoil): unknown {
  if (Array.isArray(value)) {
    return value.flatMap((part) => {
      const out = inJson(part, `${path}[]`, refs, spoil);
      return out === GONE ? [] : [out];
    });
  }
  if (!isObject(value) || isRawJSON(value)) return leaf(value, path, refs, spoil);
  return Object.fromEntries(
    Object.entries(value).map(([name, part]) => {
      // A name that holds data (an id as a member) counts as one member.
      const here = `${path}.${/^\d+$|^act_\d+$|^urn:/.test(name) ? '<id>' : name}`;
      let newName = spoil(here, 'renamed') ? `${name}${SUFFIX}` : name;
      const [named] = idsIn(name, refs.ids);
      if (named && spoil(here, 'id in the name exchanged')) {
        newName = name.replace(named.id, () => otherId(named.id));
      }
      const out = inJson(part, here, refs, spoil);
      return [newName, out === GONE ? null : out];
    }),
  );
}

/** A text in place of another in an address: encoded where that one was, or where it must be. */
function asWritten(text: string, before: string): string {
  if (text === decodeURIComponent(before)) return before;
  return before.includes('%') || /[^\w.,:~-]/.test(text) ? encodeURIComponent(text) : text;
}

const RECORD = /^(List)?\(/;
/**
 * LinkedIn's records, (year:2026,month:1,day:5) and List(a,b), as they are written: their signs stand bare
 * and what is between them is encoded, so a record that was encoded whole would be refused for that alone.
 */
function inRecord(written: string, path: string, refs: Refs, spoil: Spoil): string {
  let here = path;
  return written.replace(/([^(),:]+)(:?)/g, (all, atom: string, colon: string) => {
    if (colon) {
      here = `${path}.${atom}`;
      return spoil(here, 'renamed') ? `${atom}${SUFFIX}:` : all;
    }
    if (atom === 'List') return all;
    const text = decodeURIComponent(atom);
    const out = leaf(text, here, refs, spoil);
    if (out === GONE) return '';
    return asWritten(String(out), atom);
  });
}

/** A query or a form body: names, texts, and the JSON and records that stand in a text. */
function inQuery(query: string, place: string, refs: Refs, spoil: Spoil): string {
  return query
    .split('&')
    .flatMap((part) => {
      const [name = ''] = part.split('=', 1);
      const written = part.slice(name.length + 1);
      const value = decodeURIComponent(written.replaceAll('+', ' '));
      const here = `${place}.${decodeURIComponent(name)}`;
      let changed = false;
      const marked: Spoil = (path, kind) => {
        const make = spoil(path, kind);
        changed ||= make;
        return make;
      };
      const newName = marked(here, 'renamed') ? `${name}${SUFFIX}` : name;
      if (RECORD.test(written)) return [`${newName}=${inRecord(written, here, refs, marked)}`];
      const inner = /^[[{]/.test(value) ? parsed(value, rawJSON) : undefined;
      const out =
        inner === undefined
          ? leaf(value, here, refs, marked)
          : JSON.stringify(inJson(inner, here, refs, marked));
      if (out === GONE) return [];
      return changed ? [`${newName}=${asWritten(String(out), written)}`] : [part];
    })
    .join('&');
}

function inRequest(request: WireRequest, refs: Refs, spoil: Spoil): WireRequest {
  const [address = '', ...rest] = request.url.split('?');
  const [, origin = '', path = ''] = /^(https?:\/\/[^/]*\/?)(.*)$/.exec(address) ?? [];
  const parts = path.split('/').map((part, at) => {
    const here = `path.${at}`;
    if (spoil(here, 'renamed')) return `${part}${SUFFIX}`;
    if (RECORD.test(part)) return inRecord(part, here, refs, spoil);
    const out = leaf(decodeURIComponent(part), here, refs, spoil);
    return out === GONE ? '' : asWritten(String(out), part);
  });
  const query = rest.length > 0 ? inQuery(rest.join('?'), 'query', refs, spoil) : '';
  const headers = Object.fromEntries(
    Object.entries(request.headers).map(([name, value]) => {
      // The header of the token is the door's.
      if (value.includes('{{secret:')) return [name, value];
      const here = `header.${name}`;
      const renamed = spoil(here, 'renamed');
      const out = leaf(value, here, refs, spoil);
      return [renamed ? `${name}${SUFFIX}` : name, out === GONE ? '' : String(out)];
    }),
  );
  const out: WireRequest = {
    ...request,
    url: `${origin}${parts.join('/')}${query ? `?${query}` : ''}`,
    headers,
  };
  const { body } = request;
  if (typeof body !== 'string') return out;
  if (Object.values(request.headers).some((one) => one.includes('x-www-form-urlencoded'))) {
    return { ...out, body: inQuery(body, 'body', refs, spoil) };
  }
  const value = parsed(body, rawJSON);
  if (value === undefined) return out;
  return { ...out, body: JSON.stringify(inJson(value, 'body', refs, spoil)) };
}

/** A CSV by its columns: the header's names and every cell below them. Untouched text stays as it was. */
function inCsv(text: string, refs: Refs, spoil: Spoil): string {
  let rows: string[][];
  try {
    rows = parse(text, { bom: true, relax_column_count: true, relax_quotes: true });
  } catch {
    return text;
  }
  const [head = [], ...lines] = rows;
  let changed = false;
  const marked: Spoil = (path, kind) => {
    const make = spoil(path, kind);
    changed ||= make;
    return make;
  };
  const names = head.map((name) => (marked(`body.${name}`, 'renamed') ? `${name}${SUFFIX}` : name));
  const cells = lines.map((line) =>
    line.map((cell, at) => {
      const out = leaf(cell, `body.${head[at] ?? at}`, refs, marked);
      return out === GONE ? '' : String(out);
    }),
  );
  if (!changed) return text;
  const quoted = (cell: string) =>
    /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
  const end = text.includes('\r\n') ? '\r\n' : '\n';
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const lineOf = (line: string[]) => line.map(quoted).join(',');
  return `${bom}${[names, ...cells].map(lineOf).join(end)}${/\n$/.test(text) ? end : ''}`;
}

/** The answer with the mistake; the very same object where none was made. */
function inAnswer(response: WireResponse, refs: Refs, spoil: Spoil): WireResponse {
  let changed = false;
  const marked: Spoil = (path, kind) => {
    const make = spoil(path, kind);
    changed ||= make;
    return make;
  };
  const headers = Object.fromEntries(
    Object.entries(response.headers).map(([name, value]) => {
      if (name === 'content-type') return [name, value];
      const renamed = marked(`header.${name}`, 'renamed');
      const out = leaf(value, `header.${name}`, refs, marked);
      return [renamed ? `${name}${SUFFIX}` : name, out === GONE ? '' : String(out)];
    }),
  );
  const inText = (text: string): string => {
    const value = parsed(text, rawJSON);
    if (value === undefined) return inCsv(text, refs, marked);
    let here = false;
    const out = inJson(value, 'body', refs, (path, kind) => {
      const make = marked(path, kind);
      here ||= make;
      return make;
    });
    return here ? JSON.stringify(out === GONE ? null : out) : text;
  };
  let { body } = response;
  if (body[0] === 0x50 && body[1] === 0x4b) {
    const files = Object.entries(unzipSync(body));
    const packed = files.map(([name, bytes]) => [name, strToU8(inText(strFromU8(bytes)))]);
    if (changed) body = zipSync(Object.fromEntries(packed));
  } else if (body.length > 0) {
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(body);
    const out = inText(text);
    if (out !== text) body = new TextEncoder().encode(out);
  }
  return changed ? { ...response, headers, body } : response;
}

// ---------- errors ----------

const ERROR_MEMBERS = ['class', 'outcome', 'message', 'field', 'retryAfterMs'] as const;
type ErrorMember = (typeof ERROR_MEMBERS)[number];

/** Which error it is; its message is one of the members that are spoiled, so it is not part of this. */
const errorKey = ({
  code,
  class: kind,
  outcome,
  field,
  retryAfterMs,
}: Partial<WireError>): string => JSON.stringify([code, kind, outcome, field, retryAfterMs]);

const isError = (x: unknown): boolean => isObject(x) && 'class' in x && 'outcome' in x;

/** `isTheirs`: the message is the platform's; one of the wire's own may be any text, but not none. */
function wrongError(error: WireError, member: ErrorMember, isTheirs: boolean): WireError {
  if (member === 'class') {
    return { ...error, class: error.class === 'invalid' ? 'unknown' : 'invalid' };
  }
  if (member === 'outcome') {
    return { ...error, outcome: error.outcome === 'unknown' ? 'not_applied' : 'unknown' };
  }
  if (member === 'message')
    return { ...error, message: isTheirs ? `${error.message}${SUFFIX}` : '' };
  if (member === 'field') return { ...error, field: `${error.field}${SUFFIX}` };
  return { ...error, retryAfterMs: (error.retryAfterMs ?? 0) * 10 };
}
/** A member that is null cannot be read wrongly by one of the mistakes. */
const canHave = (error: WireError, member: ErrorMember): boolean =>
  (member !== 'field' || error.field !== null) &&
  (member !== 'retryAfterMs' || !!error.retryAfterMs);

// ---------- one operation ----------

/** The operations that share a request: one is heard as the other, so they are looked at together. */
function groupsOf({ kit }: SayingSubject): string[][] {
  const groups = new Map([...kit.operations.keys()].map((name) => [name, [name]]));
  for (const [from, to] of Object.entries(kit.sameRequest)) {
    const [one, two] = [from.split('/')[0] ?? from, to.split('/')[0] ?? to].map((x) =>
      groups.get(x),
    );
    if (!one || !two || one === two) continue;
    one.push(...two);
    for (const name of two) groups.set(name, one);
  }
  return [...new Set(groups.values())];
}

/** The subject with nothing but these operations, so that one mistake is not paid for with all the others. */
export function subjectOf<Subject extends SayingSubject>(
  subject: Subject,
  operations: readonly string[],
): Subject {
  const names = new Set(operations);
  const isOurs = (key: string) => names.has(key) || names.has(key.split('/')[0] ?? key);
  const ofKeys = <Value>(record: Readonly<Record<string, Value>>): Record<string, Value> =>
    Object.fromEntries(Object.entries(record).filter(([key]) => isOurs(key)));
  const { kit, lists } = subject;
  return {
    ...subject,
    kit: { ...kit, operations: new Map([...kit.operations].filter(([name]) => names.has(name))) },
    fixtures: subject.fixtures.filter(({ operation }) => names.has(operation)),
    lists: {
      unheard: ofKeys(lists.unheard),
      changed: ofKeys(lists.changed),
      alike: ofKeys(lists.alike),
    },
    namedIds: ofKeys(subject.namedIds),
    notHeld: ofKeys(subject.notHeld),
    malformed: [],
    given: subject.given.filter(({ operation }) => names.has(operation)),
    lost: ofKeys(subject.lost),
    errors: subject.errors.filter(({ operation }) => names.has(operation)),
    ...('unread' in subject
      ? { unread: ofKeys((subject as unknown as BlindSpotSubject).unread) }
      : {}),
  };
}

/** One mistake: at which operation, where, at which path, which. `spoils` it in the wire or the speaker. */
interface Mistake {
  operation: string;
  where: 'request' | 'answer' | 'error';
  path: string;
  kind: Kind | ErrorMember;
  /** For an error: which one (`errorKey`). */
  error?: string;
}

/** The group with `act` between the check and its wire: it sees every text, and spoils the mistake's. */
function between(
  subject: BlindSpotSubject,
  mistake: Mistake | null,
  seen: (one: Mistake) => void,
  read: (operation: string, error: WireError) => void = () => {},
): BlindSpotSubject {
  // What the speaker said: each value by its answer, and every answer, a refusal too.
  const said = new WeakMap<WireResponse, unknown>();
  const answers = new WeakSet<WireResponse>();
  const spoilAt =
    (operation: string, where: 'request' | 'answer'): Spoil =>
    (path, kind) => {
      if (mistake === null) seen({ operation, where, path, kind });
      return (
        mistake?.operation === operation &&
        mistake.where === where &&
        mistake.path === path &&
        mistake.kind === kind
      );
    };
  const wrap = (operation: string, good: AnyOperation): AnyOperation => ({
    ...good,
    build(ctx, input) {
      const request = good.build(ctx, input);
      const given = asJson(input) as Branch;
      // Which fixture this is nobody says here, so rules for one fixture alone count for each.
      const names = Object.keys(subject.lists.changed).filter((key) =>
        key.startsWith(`${operation}/`),
      );
      const wanted = ['', ...names].map(
        (name) => expectedOf({ operation, name, ctx }, given, subject).wanted,
      );
      const refs = refsOf(ctx, given, ...wanted);
      let changed = false;
      const spoil = spoilAt(operation, 'request');
      const out = inRequest(request, refs, (path, kind) => {
        const make = spoil(path, kind);
        changed ||= make;
        return make;
      });
      // Where nothing is wrong, the wire's own request, byte for byte.
      return changed ? out : request;
    },
    parse(ctx, input, response) {
      let answer = response;
      if (said.has(response) && response.status < 400) {
        const refs = refsOf(ctx, asJson(input), asJson(said.get(response)));
        answer = inAnswer(response, refs, spoilAt(operation, 'answer'));
      }
      const result = good.parse(ctx, input, answer);
      const misread = (error: WireError): WireError => {
        // A record read with another context (is it a replay?) is no reading of an error.
        if (answers.has(response)) read(operation, error);
        const isIt =
          mistake?.where === 'error' &&
          mistake.operation === operation &&
          mistake.error === errorKey(error);
        if (!isIt) return error;
        const words = JSON.stringify(error.message).slice(1, -1);
        const isTheirs = new TextDecoder().decode(response.body).includes(words);
        return wrongError(error, mistake.kind as ErrorMember, isTheirs);
      };
      if (!result.ok) return { ok: false, error: misread(result.error) };
      // A batch has an error for each entry that failed, be it one or all.
      if (!Array.isArray(result.value)) return result;
      const entries = result.value.map((one: unknown) =>
        isObject(one) && isError(one.error)
          ? { ...one, error: misread(one.error as unknown as WireError) }
          : one,
      );
      return { ok: true, value: entries };
    },
  });
  return {
    ...subject,
    kit: {
      ...subject.kit,
      operations: new Map(
        [...subject.kit.operations].map(([name, good]) => [name, wrap(name, good)]),
      ),
    },
    speakerFor(fixture, foreign) {
      const speaker = subject.speakerFor(fixture, foreign);
      return {
        ...speaker,
        say(heard, result) {
          const response = speaker.say(heard, result);
          answers.add(response);
          if (result.ok) said.set(response, result.value);
          return response;
        },
      };
    },
  };
}

interface Tried extends Mistake {
  noticed: boolean;
}

function tryGroup(group: BlindSpotSubject, refusals: SayingSubject['fixtures']): Tried[] {
  // The recorded errors of every operation show the form of an error, so saying has them all.
  const forSaying = (one: BlindSpotSubject): BlindSpotSubject => ({
    ...one,
    fixtures: [...new Set([...one.fixtures, ...refusals])],
    notHeld: group.notHeld,
  });
  const sites = new Map<string, Mistake>();
  const seen = (one: Mistake) => sites.set(JSON.stringify(one), one);
  const errors = new Map<string, { operation: string; error: WireError }>();
  const read = (operation: string, error: WireError) =>
    errors.set(`${operation} ${errorKey(error)}`, { operation, error });

  const plain = between(group, null, seen, read);
  // Without the errors other things are wrong ("has no error"), and those are not a mistake's doing.
  const valuesOnly = (one: BlindSpotSubject): SayingSubject => ({ ...forSaying(one), errors: [] });
  const before = new Set([
    ...hearingProblems(plain),
    ...sayingProblems(forSaying(plain)),
    ...sayingProblems(valuesOnly(plain)),
  ]);
  // What a record holds is read, whether a speaker says it or not.
  for (const fixture of group.fixtures) {
    const { operation, ctx, input, response } = fixture;
    const wired = group.kit.operations.get(operation);
    if (!response || !wired || !isRefusal(fixture)) continue;
    const result = wired.parse(ctx, structuredClone(input), response);
    const all = result.ok ? errorsIn(result.value) : [result.error];
    for (const error of all) read(operation, error as unknown as WireError);
  }
  for (const { operation, error } of errors.values()) {
    for (const member of ERROR_MEMBERS.filter((one) => canHave(error, one))) {
      const path = `${error.code}.${member}`;
      seen({ operation, where: 'error', path, kind: member, error: errorKey(error) });
    }
  }

  const isNew = (problems: readonly string[]) => problems.some((one) => !before.has(one));
  return [...sites.values()].map((mistake): Tried => {
    const spoiled = between(group, mistake, seen);
    const noticed =
      (mistake.where === 'request' && isNew(hearingProblems(spoiled))) ||
      // Only a mistake in an error shows at the errors alone; the others are not paid for with them.
      isNew(sayingProblems((mistake.where === 'error' ? forSaying : valuesOnly)(spoiled)));
    return { ...mistake, noticed };
  });
}

// ---------- what nobody probed ----------

const isHeld = (value: unknown): boolean =>
  !(value === null || value === 0 || value === '' || (Array.isArray(value) && value.length === 0));

/** Each member of a value, and whether it holds something. An error's members are for `errors`. */
function* members(value: unknown, path: string): Generator<[path: string, held: boolean]> {
  if (path !== '' || value !== null) yield [path, isHeld(value)];
  if (Array.isArray(value)) {
    for (const part of value) yield* members(part, `${path}[]`);
  } else if (isObject(value) && !isError(value)) {
    for (const [name, part] of Object.entries(value)) {
      yield* members(part, [path, name].filter(Boolean).join('.'));
    }
  }
}

function* unprobed(subject: SayingSubject): Generator<string> {
  for (const operation of subject.kit.operations.keys()) {
    const values = [
      ...subject.fixtures
        .filter((one) => one.operation === operation && one.response && !isRefusal(one))
        // Nobody compares what is not held.
        .filter(({ name }) => !Object.hasOwn(subject.notHeld, name))
        .map(({ value }) => value),
      ...subject.given
        .filter((one) => one.operation === operation)
        .map(({ value, reads }) => (reads === undefined ? value : reads)),
    ];
    if (values.length === 0 || !firstBuild(subject, operation)) {
      yield `${operation}: nobody probed it: it needs a build, and an answer or a \`given\` value`;
      continue;
    }
    const held = new Map<string, boolean>();
    for (const value of values) {
      for (const [path, is] of members(asJson(value ?? null), '')) {
        held.set(path, is || held.get(path) === true);
      }
    }
    const lost = Object.hasOwn(subject.lost, operation) ? (subject.lost[operation] ?? []) : [];
    for (const [path, is] of held) {
      if (is || lost.includes(path)) continue;
      yield `${operation}: nobody probed "${path || 'the value'}": every answer and every \`given\` has it as null, 0 or empty`;
    }
  }
}

// ---------- the whole ----------

export function blindSpotReport(subject: BlindSpotSubject): BlindSpotReport {
  const problems: string[] = [];
  const tried = new Map<string, number>();
  const count = (key: string) => tried.set(key, (tried.get(key) ?? 0) + 1);
  const refusals = subject.fixtures.filter((one) => one.response !== null && isRefusal(one));
  const all = groupsOf(subject).flatMap((operations) =>
    tryGroup(
      subjectOf(subject, operations),
      refusals.filter((one) => !Object.hasOwn(subject.notHeld, one.name)),
    ),
  );

  const listed = new Map<string, Tried[]>();
  for (const [operation, entries] of Object.entries(subject.unread)) {
    if (!subject.kit.operations.has(operation)) {
      problems.push(`unread: ${operation} is no operation`);
      continue;
    }
    for (const { path, reason } of entries) {
      if (!reason.trim()) problems.push(`unread: ${operation} "${path}" has no reason`);
      listed.set(`${operation} ${path}`, []);
    }
  }
  for (const one of all) {
    const { operation, where, path, kind, noticed } = one;
    count(operation);
    if (where === 'error') count(`${operation} error ${path.slice(0, path.lastIndexOf('.'))}`);
    const entry = listed.get(`${operation} ${where}.${path}`);
    if (entry) entry.push(one);
    else if (!noticed) {
      problems.push(`${operation}, ${where}: ${path}, ${kind}: nobody notices it`);
    }
  }
  for (const [key, its] of listed) {
    if (its.length === 0) problems.push(`unread: ${key} fits no member`);
    else if (its.every(({ noticed }) => noticed)) {
      problems.push(`unread: ${key} is noticed all the same`);
    }
  }
  for (const operation of subject.kit.operations.keys()) {
    if (!tried.has(operation)) problems.push(`${operation}: no mistake was tried`);
  }
  problems.push(...unprobed(subject));
  return { problems: [...new Set(problems)], tried };
}

/** One sentence for each: operation, where (request, answer, error), path, which mistake. None: every mistake is noticed or listed. */
export function blindSpots(subject: BlindSpotSubject): string[] {
  return blindSpotReport(subject).problems;
}
