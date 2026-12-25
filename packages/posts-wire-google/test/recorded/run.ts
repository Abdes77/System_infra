// The run over recorded answers: it measures the KPI TPO12-K1 and judges every request of the package.
// Pure: the files of `test/recorded/<key>/` come in as text by name, the cases go out. A case throws
// when something is not as recorded. Taken over from packages/posts-wire-meta (track TPO10).
//
//   request.json        { page, read, confirmed, note, request }
//     request           { method, host, path, query, headers, body }, `body` where there is one. `path` is
//                       the whole path. `headers` leaves the token out: the run looks for it itself.
//   answer[-<case>]     { page, read, confirmed, note, answer, value }; `value` is what the reader returns.
//                       A variant `answer-<case>` is made up and never confirmed.
//   error[-<case>]      { page, read, confirmed, note, answer, error }; `error` is the `WireError`
//     answer            { status, headers, body } or, as it is sent, `text`
//
// What the run cannot see: a builder that ignores its arguments and writes the recorded address as a fixed
// text. The test of each building step sees it, with an account, a place and a post that are not the
// recorded ones (TPO12S03, TPO12S05), and `test/whole.test.ts` (TPO12S06b) for every builder at once.
import type { WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import { expect } from 'vitest';
import { ACCOUNTS_HOST, PLACES_HOST, POSTS_HOST } from '../../src/constants.ts';
import { CODES } from '../../src/errors.ts';
import { msOf } from '../../src/time.ts';
import type { Recorded } from './requests.ts';

/** The text of each file of one key, by its name (`answer.json`). */
export type Files = Readonly<Record<string, string>>;
export interface Case {
  name: string;
  /** Throws when the case fails. */
  run(): void;
}

type Members = Record<string, unknown>;

const HOSTS: readonly string[] = [POSTS_HOST, ACCOUNTS_HOST, PLACES_HOST];
const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const PAGE =
  /^https:\/\/(?:developers\.google\.com|support\.google\.com|docs\.cloud\.google\.com|google\.aip\.dev)\/[\x21-\x7e]+$/;
const FACTS = ['page', 'read', 'confirmed', 'note'];
const REQUEST = ['method', 'host', 'path', 'query', 'headers', 'body'];
const CLASSES = ['refused', 'later', 'sign_in', 'not_found', 'unclear'];
const HTML = '<!DOCTYPE html><html><body><h1>Sorry, something went wrong.</h1></body></html>';

function check(holds: boolean, problem: string): asserts holds {
  if (!holds) throw new Error(problem);
}

// ---------- JSON that keeps every digit ----------

const parse = JSON.parse as (
  text: string,
  reviver: (key: string, value: unknown, context: { source?: string }) => unknown,
) => unknown;
const { rawJSON, isRawJSON } = JSON as unknown as {
  rawJSON(text: string): object;
  isRawJSON(value: unknown): boolean;
};

/** A bare whole number too long for JavaScript stays as it is written, and is written so again. */
const readExact = (text: string): unknown =>
  parse(text, (_key, value, { source }) =>
    typeof value === 'number' &&
    source !== undefined &&
    (Number.isInteger(value) || !Number.isFinite(value)) &&
    !Number.isSafeInteger(value)
      ? rawJSON(source)
      : value,
  );

const isMembers = (x: unknown): x is Members =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && !isRawJSON(x);

// ---------- the files ----------

const isAnswer = (name: string) => /^answer(?:-[\w.-]+)?\.json$/.test(name);
const isError = (name: string) => /^error(?:-[\w.-]+)?\.json$/.test(name);

/** The members of one file, each of them known. */
function open(files: Files, name: string, may: readonly string[]): Members {
  const text = Object.hasOwn(files, name) ? files[name] : undefined;
  check(text !== undefined, `there is no ${name}`);
  const file = readExact(text);
  check(isMembers(file), `${name} is no object`);
  onlyKnown(file, may, name);
  return file;
}

function onlyKnown(x: Members, may: readonly string[], where: string): void {
  for (const name of Object.keys(x)) check(may.includes(name), `${where} has an unknown "${name}"`);
}

const kindOf = (name: string) =>
  name === 'request.json' ? ['request'] : ['answer', isAnswer(name) ? 'value' : 'error'];

function checkFacts(files: Files, name: string): void {
  const file = open(files, name, [...FACTS, ...kindOf(name)]);
  const { page, read, confirmed, note } = file;
  check(typeof page === 'string' && PAGE.test(page), `${name}: "page" is no page of Google`);
  check(
    typeof read === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(read),
    `${name}: "read" is no day such as 2026-12-24`,
  );
  // Throws on a day that does not exist.
  msOf(`${read}T00:00:00Z`);
  check(typeof confirmed === 'boolean', `${name}: "confirmed" is neither true nor false`);
  check(
    confirmed || (typeof note === 'string' && note.trim() !== ''),
    `${name} is not confirmed and has no "note" that says what is not`,
  );
  check(
    !(confirmed && name.startsWith('answer-')),
    `${name}: a variant made up here is never confirmed`,
  );
  if (isError(name)) checkError(file.error, name);
}

/** The answer of a file as it is sent: status, headers and the text of the body. */
interface Sent {
  status: number;
  headers: Record<string, string>;
  text: string;
}

function sentIn(files: Files, name: string): Sent & { file: Members } {
  const file = open(files, name, [...FACTS, ...kindOf(name)]);
  const { answer } = file;
  check(isMembers(answer), `${name} has no "answer"`);
  onlyKnown(answer, ['status', 'headers', 'body', 'text'], `${name}: answer`);
  const { status } = answer;
  check(
    Number.isInteger(status) && (status as number) >= 100 && (status as number) <= 599,
    `${name}: "status" is no status`,
  );
  const headers = answer.headers ?? {};
  check(
    isMembers(headers) &&
      Object.entries(headers).every(([k, v]) => k === k.toLowerCase() && typeof v === 'string'),
    `${name}: "headers" are texts under names in small letters`,
  );
  const hasText = Object.hasOwn(answer, 'text');
  check(hasText !== Object.hasOwn(answer, 'body'), `${name}: either "body" or "text"`);
  const text = hasText ? answer.text : JSON.stringify(answer.body);
  check(typeof text === 'string', `${name}: "text" is no text`);
  return { status: status as number, headers: headers as Record<string, string>, text, file };
}

/** Only a 4xx other than 408 may say that nothing was done; any other status but 200 says nothing. */
const isRefusal = (status: number) => status >= 400 && status <= 499 && status !== 408;

/** Every status at which a good body proves nothing. */
const NOT_GOOD = [500, 302, 408, 201, 202, 204, 206, 400, 401, 403, 404, 409, 410, 429];
/** Bodies of a 4xx that hold no error of Google. */
const NO_ERROR = ['', HTML, 'null', '[]', '{}', '{"error":null}', '{"error":"gone"}'];
/** Errors as Google writes them, each with the status it belongs to. */
const ELSEWHERE = [
  [404, 'NOT_FOUND'],
  [401, 'UNAUTHENTICATED'],
  [429, 'RESOURCE_EXHAUSTED'],
] as const;
const errorBody = (code: number | undefined, status: string) =>
  JSON.stringify({ error: { code, status } });

const encoder = new TextEncoder();
const response = ({ status, headers, text }: Sent, body = encoder.encode(text)): WireResponse => ({
  status,
  headers,
  body,
});

// ---------- the request ----------

/** Bytes are read as they are: no replaced sign, and a mark of the byte order stays. */
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/**
 * An object literal whose members can all be listed: nothing inherited, hidden or under a symbol, and
 * nothing computed, which could say something else when it is sent.
 */
function isPlain(x: object): boolean {
  return (
    Object.getPrototypeOf(x) === Object.prototype &&
    Reflect.ownKeys(x).length === Object.keys(x).length &&
    Object.values(Object.getOwnPropertyDescriptors(x)).every((one) => Object.hasOwn(one, 'value'))
  );
}

/** What a request says, in the form of the file; throws when its frame is not the one of every request. */
function saidBy(r: WireRequest): Members {
  check(isPlain(r), 'the request is no plain object');
  check(isPlain(r.headers), 'the headers are no plain object');
  const members = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
  onlyKnown(members, ['method', 'url', 'headers', 'body', 'secrets'], 'the request');
  check(typeof r.url === 'string', 'the address is no text');
  const address = /^https:\/\/([^/?#]+)(\/[^?#]*)(?:\?([^#]*))?$/.exec(r.url);
  check(address !== null, 'the address is not https, host, path and query');
  const [, host = '', path = '', search] = address;
  check(HOSTS.includes(host), `the host ${host} is none of the three`);
  const parts = search === undefined ? [] : search.split('&');
  // A map: in an object a member `__proto__` would vanish.
  const query = new Map<string, string>();
  for (const part of parts) {
    const cut = part.indexOf('=');
    check(cut > 0, 'the query has a member without a name or a value');
    const [name = '', value = ''] = [part.slice(0, cut), part.slice(cut + 1)].map((t) => {
      const read = decodeURIComponent(t);
      check(encodeURIComponent(read) === t, 'the query is not written as encodeURIComponent does');
      return read;
    });
    check(!query.has(name), `the query names ${name} twice`);
    query.set(name, value);
  }
  const { authorization, ...headers } = r.headers;
  check(authorization === TOKEN, `the header authorization is not ${TOKEN}`);
  const rest = [host, path, ...parts, ...Object.values(headers)];
  check(!rest.some((text) => text.includes('{{')), 'a placeholder stands where none belongs');
  expect(r.secrets, 'secrets').toStrictEqual(['oauthAccessToken']);
  const body = r.body instanceof Uint8Array ? strict.decode(r.body) : r.body;
  const json = body === undefined ? undefined : readExact(body);
  // Finds a member given twice, blanks and another spelling of the same JSON.
  check(body === JSON.stringify(json), 'the body is not written as JSON.stringify writes it');
  return {
    method: r.method,
    host,
    path,
    query: Object.fromEntries(query),
    headers,
    body: json,
  };
}

function checkRequest(files: Files, built: WireRequest): void {
  const { request } = open(files, 'request.json', [...FACTS, 'request']);
  check(isMembers(request), 'request.json has no "request"');
  onlyKnown(request, REQUEST, 'request.json: request');
  const query = request.query ?? {};
  check(isMembers(query), 'request.json: "query" is no object');
  for (const value of Object.values(query)) {
    check(
      ['string', 'number', 'boolean'].includes(typeof value),
      'request.json: "query" holds more than texts, numbers, true and false',
    );
  }
  const recorded = Object.fromEntries(REQUEST.map((name) => [name, request[name]]));
  expect(saidBy(built), 'what build() writes').toStrictEqual({
    ...recorded,
    query: Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)])),
    headers: request.headers ?? {},
  });
}

// ---------- the answers ----------

function checkError(error: unknown, where: string): void {
  check(isMembers(error), `${where}: there is no error`);
  const { class: kind, code, retryAfterMs } = error;
  expect(Object.keys(error).sort(), `${where}: the members of the error`).toStrictEqual(
    ['class', 'code', 'retryAfterMs'].sort(),
  );
  check(CLASSES.includes(kind as string), `${where}: the class of the error is unknown`);
  check(
    (CODES as readonly unknown[]).includes(code),
    `${where}: the code of the error is none of ours`,
  );
  check(
    retryAfterMs === null ||
      (kind === 'later' && Number.isSafeInteger(retryAfterMs) && (retryAfterMs as number) > 0),
    `${where}: retryAfterMs is neither null nor the wait of a "later"`,
  );
}

function checkUnclear(answer: WireAnswer<unknown>, where: string): void {
  check(answer.ok === false, `${where}: read as a good answer`);
  checkError(answer.error, where);
  check(answer.error.class === 'unclear', `${where}: class ${answer.error.class}, not unclear`);
}

const NEW = { id: '1', new: [{ id: '2' }] };

/** The same JSON with a member nobody knows at the head and at the end of every object. */
function withUnknown(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(withUnknown);
  if (!isMembers(x)) return x;
  const members = Object.entries(x).map(([name, inner]) => [name, withUnknown(inner)] as const);
  return Object.fromEntries([['a_new_member', NEW], ...members, ['z_new_member', NEW]]);
}

/** The JSON of `text` without what stands at `path`; throws when nothing stands there. */
function without(text: string, path: string): string {
  const json = readExact(text);
  const names = path.split('.');
  const last = names.pop() as string;
  const isThere = (x: unknown, name: string): x is Members =>
    (isMembers(x) || (Array.isArray(x) && /^\d+$/.test(name))) && Object.hasOwn(x, name);
  let x = json;
  for (const name of names) x = isThere(x, name) ? x[name] : undefined;
  check(isThere(x, last), `answer.json does not hold ${path}, which "needs" names`);
  if (Array.isArray(x)) x.splice(Number(last), 1);
  else Reflect.deleteProperty(x, last);
  return JSON.stringify(json);
}

type Path = readonly (string | number)[];

/** The path of every member of `x`, at every depth and in every list. */
function pathsIn(x: unknown, above: Path = []): Path[] {
  const inner: [string | number, unknown][] = Array.isArray(x)
    ? x.map((one, index) => [index, one])
    : isMembers(x)
      ? Object.entries(x)
      : [];
  return inner.flatMap(([name, one]) => [[...above, name], ...pathsIn(one, [...above, name])]);
}

/** What a member is turned into; `undefined`: it is taken out. */
const OTHER_KINDS: readonly unknown[] = [undefined, null, 0, 'x', [], {}, true];

/** The JSON of `text` with the member at `path` changed to `value`. */
function changedAt(text: string, path: Path, value: unknown): string {
  const json = readExact(text);
  let holder = json as Record<string | number, unknown>;
  for (const name of path.slice(0, -1)) holder = holder[name] as Record<string | number, unknown>;
  const last = path.at(-1) as string | number;
  if (value !== undefined) holder[last] = value;
  else if (Array.isArray(holder)) holder.splice(Number(last), 1);
  else Reflect.deleteProperty(holder, last);
  return JSON.stringify(json);
}

/** The rows of the table of `src/errors.ts`, written out once more: a run that imports them sees nothing. */
const GOOGLE_ERRORS = [
  [401, 'UNAUTHENTICATED'],
  [403, 'PERMISSION_DENIED'],
  [404, 'NOT_FOUND'],
  [429, 'RESOURCE_EXHAUSTED'],
  [400, 'INVALID_ARGUMENT'],
  [400, 'FAILED_PRECONDITION'],
] as const;
/** Stands for what Google or a customer wrote; it may reach no result, in any spelling. */
const THEIR_WORDS = 'CUSTOMER_WORDS';

/** The first half of the bytes: never whole JSON, for that ends with the bracket it began with. */
const half = (text: string): Uint8Array<ArrayBuffer> => {
  const bytes = encoder.encode(text.trim());
  return bytes.slice(0, Math.floor(bytes.length / 2));
};

// ---------- the cases ----------

export function casesOf(key: string, entry: Recorded, files: Files): Case[] {
  const names = Object.keys(files).sort();
  const errors = names.filter(isError);
  // `answer.json` stands here also when it is missing: its cases fail then.
  const good = ['answer.json', ...names.filter((n) => isAnswer(n) && n !== 'answer.json')];
  // Both count by being there: at `remove` the value of `emptyIs` is null.
  const hasEmpty = Object.hasOwn(entry, 'emptyIs');
  const isEmptyOnly = Object.hasOwn(entry, 'emptyOnly');
  const cases: Case[] = [];
  const add = (name: string, run: () => void) => cases.push({ name: `[${key}] ${name}`, run });
  const sent = (name: string) => sentIn(files, name);
  const ordinary = () => sent('answer.json');
  /** Every good answer changed in the same way must be unclear. */
  const allUnclear = (change: (s: Sent) => WireResponse) => {
    for (const name of good) checkUnclear(entry.read(change(sent(name))), name);
  };

  add('has its files', () => {
    const isKnown = (n: string) => n === 'request.json' || isAnswer(n) || isError(n);
    for (const name of names) check(isKnown(name), `${name} is no file of a recorded answer`);
    check(names.includes('answer.json'), 'there is no answer.json');
    check(entry.needs.length > 0 || hasEmpty, '"needs" names nothing that must be there');
    check(!isEmptyOnly || hasEmpty, '"emptyOnly" stands only beside "emptyIs"');
    check(names.includes('request.json'), 'there is no request.json');
    check(
      errors.some((name) => name.startsWith('error-')),
      'there is no error-<case>.json',
    );
    const { status } = ordinary();
    check(status === 200, 'the ordinary good answer has the status 200');
  });

  for (const name of names) add(`${name} names its page and day`, () => checkFacts(files, name));

  add('request.json is what is built', () => checkRequest(files, entry.build()));

  for (const name of good) {
    add(`${name} is read as recorded`, () => {
      const { file, ...answer } = sent(name);
      check(Object.hasOwn(file, 'value'), `${name} has no "value"`);
      check(answer.status === 200, `${name}: a good answer has the status 200`);
      expect(entry.read(response(answer)), name).toStrictEqual({ ok: true, value: file.value });
    });
    const unknown = () => {
      const { file, ...answer } = sent(name);
      const json = readExact(answer.text);
      check(typeof json === 'object' && json !== null, `${name}: the answer is no object or list`);
      const text = JSON.stringify(withUnknown(json));
      return { value: file.value, read: entry.read(response({ ...answer, text })) };
    };
    if (isEmptyOnly) {
      add(`${name} with unknown members is unclear`, () => checkUnclear(unknown().read, name));
    } else {
      add(`${name} with unknown members is read the same`, () => {
        const { value, read } = unknown();
        expect(read, name).toStrictEqual({ ok: true, value });
      });
    }
  }

  for (const name of errors) {
    add(`${name} is read as recorded`, () => {
      const { file, ...answer } = sent(name);
      const isUnclear = isMembers(file.error) && file.error.class === 'unclear';
      check(
        isRefusal(answer.status) || isUnclear,
        `${name}: a status ${answer.status} is always unclear`,
      );
      expect(entry.read(response(answer)), name).toStrictEqual({ ok: false, error: file.error });
    });
  }

  for (const path of entry.needs) {
    add(`answer.json without ${path} is unclear`, () => {
      const answer = ordinary();
      const text = without(answer.text, path);
      checkUnclear(entry.read(response({ ...answer, text })), `without ${path}`);
    });
  }

  add('half a body is unclear', () => allUnclear((s) => response(s, half(s.text))));
  add('a body that is no JSON is unclear', () => {
    for (const text of ['', 'OK', HTML]) {
      checkUnclear(entry.read(response({ ...ordinary(), text })), JSON.stringify(text));
    }
  });
  const empty = () => entry.read(response({ ...ordinary(), text: '{}' }));
  if (hasEmpty) {
    add('a body of {} is read as emptyIs', () => {
      expect(empty(), '{}').toStrictEqual({ ok: true, value: entry.emptyIs });
    });
  } else {
    add('a body of {} is unclear', () => checkUnclear(empty(), '{}'));
  }

  for (const status of NOT_GOOD) {
    add(`a good body with status ${status} is unclear`, () => {
      allUnclear((s) => response({ ...s, status }));
      // Also where `{}` is no answer: a reader may ask for it before it looks at the status.
      checkUnclear(entry.read(response({ ...ordinary(), status, text: '{}' })), '{}');
    });
  }
  /** An answer of our own, without headers. */
  const isUnclearAt = (status: number, text: string) =>
    checkUnclear(entry.read(response({ status, headers: {}, text })), `${status} ${text}`);
  add("a 4xx without Google's error is unclear", () => {
    for (const status of [400, 401, 403, 404, 409, 410, 429]) {
      for (const text of NO_ERROR) isUnclearAt(status, text);
    }
  });
  add("Google's error under another status is unclear", () => {
    for (const status of [200, 500, 502, 400, 401, 403, 404, 408, 409, 410, 429]) {
      for (const [own, word] of ELSEWHERE) {
        // Under its own status the body names another one, or none.
        const codes = status === own ? [500, undefined] : [own, status];
        for (const code of codes) isUnclearAt(status, errorBody(code, word));
      }
    }
    // A reader may believe the good body before it asks for an error.
    allUnclear((s) => {
      const error = { code: 404, status: 'NOT_FOUND' };
      const text = JSON.stringify({ ...(readExact(s.text) as object), error });
      return response({ ...s, status: 200, text });
    });
  });
  add('a 200 that is no object is unclear', () => {
    for (const text of ['""', '0', 'false', '[]', 'null', `{}${HTML}`]) isUnclearAt(200, text);
  });
  add('a word nobody named is unclear', () => {
    for (const status of [400, 401, 403, 404, 409, 429]) {
      isUnclearAt(status, errorBody(status, 'CUSTOMER_WORDS'));
    }
  });
  add('a status 400 with a page of HTML is unclear', () => {
    const headers = { 'content-type': 'text/html' };
    checkUnclear(entry.read(response({ status: 400, headers, text: HTML })), '400');
  });
  // A throw of a reader would read as "nothing was sent", and a post that stands there is sent again.
  add('no member of another kind makes it throw', () => {
    for (const name of good) {
      const answer = sent(name);
      for (const path of pathsIn(readExact(answer.text))) {
        for (const value of OTHER_KINDS) {
          const text = changedAt(answer.text, path, value);
          const where = `${name}: ${path.join('.')} as ${value === undefined ? 'gone' : JSON.stringify(value)}`;
          let read: WireAnswer<unknown>;
          try {
            read = entry.read(response({ ...answer, text }));
          } catch {
            throw new Error(`${where}: the reader threw`);
          }
          check(read.ok === true || read.ok === false, `${where}: neither good nor an error`);
          if (read.ok === false) checkError(read.error, where);
        }
      }
    }
  });
  add("Google's own errors are errors", () => {
    for (const [status, word] of GOOGLE_ERRORS) {
      const detail = {
        reason: THEIR_WORDS,
        metadata: { [THEIR_WORDS]: THEIR_WORDS, service: THEIR_WORDS },
      };
      const error = { code: status, status: word, message: THEIR_WORDS, details: [detail] };
      const text = JSON.stringify({ error });
      const where = `${status} ${word}`;
      const read = entry.read(response({ status, headers: {}, text }));
      check(read.ok === false, `${where}: read as a good answer`);
      checkError(read.error, where);
      const said = JSON.stringify(read)
        .toLowerCase()
        .replace(/[^a-z]/g, '');
      check(
        !said.includes(THEIR_WORDS.toLowerCase().replace('_', '')),
        `${where}: holds words of Google`,
      );
    }
  });
  return cases;
}
