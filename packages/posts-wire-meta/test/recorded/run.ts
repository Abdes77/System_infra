// The run over recorded answers: it measures the KPI TPO10-K1 and judges every request of the package.
// Pure: the files of `test/recorded/<key>/` come in as text by name, the cases go out. A case throws
// when something is not as recorded.
//
//   request.json        { page, read, confirmed, note, request }
//     request           { method, path, query, headers, body, account, uploadOf }, the last ones where set.
//                       `path` is what stands behind the version; with `uploadOf` the whole path on the
//                       upload host. The proof and the token are left out: the run looks for both itself.
//   answer[-<case>]     { page, read, confirmed, note, answer, value }; `value` is what the reader returns
//   error[-<case>]      { page, read, confirmed, note, answer, error }; `error` is the `WireError`
//     answer            { status, headers, body } or, as it is sent, `text`; a notice has no status
import type { WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import { expect } from 'vitest';
import { API_VERSION, HOST, UPLOAD_HOST } from '../../src/constants.ts';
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

const PROOF = 'appsecret_proof={{secret:appSecretProof}}';
const GRAPH_TOKEN = 'Bearer {{secret:oauthAccessToken}}';
const UPLOAD_TOKEN = 'OAuth {{secret:oauthAccessToken}}';
const FACTS = ['page', 'read', 'confirmed', 'note'];
const REQUEST = ['method', 'path', 'query', 'headers', 'body', 'account', 'uploadOf'];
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
  check(
    typeof page === 'string' && /^https:\/\/developers\.facebook\.com\/[\x21-\x7e]+$/.test(page),
    `${name}: "page" is no address of developers.facebook.com`,
  );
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
  if (isError(name)) checkError(file.error, name);
}

/** The answer of a file as it is sent: status, headers and the text of the body. */
interface Sent {
  status: number;
  headers: Record<string, string>;
  text: string;
}

function sentIn(files: Files, name: string, isNotice: boolean): Sent & { file: Members } {
  const file = open(files, name, [...FACTS, ...kindOf(name)]);
  const { answer } = file;
  check(isMembers(answer), `${name} has no "answer"`);
  onlyKnown(
    answer,
    [...(isNotice ? [] : ['status']), 'headers', 'body', 'text'],
    `${name}: answer`,
  );
  const status = isNotice ? 200 : answer.status;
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

/** A 1xx, 3xx, 408 or 5xx says nothing about what was done, whatever stands in the body. */
const isLost = (status: number) =>
  status < 200 || (status >= 300 && status <= 399) || status === 408 || status >= 500;

const encoder = new TextEncoder();
const response = ({ status, headers, text }: Sent, body = encoder.encode(text)): WireResponse => ({
  status,
  headers,
  body,
});

// ---------- the request ----------

/** What a request says, in the form of the file; throws when its frame is not the one of every request. */
function saidBy(r: WireRequest): Members {
  const members = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
  onlyKnown(
    members,
    ['method', 'url', 'headers', 'body', 'secrets', 'uploadOf', 'account'],
    'the request',
  );
  const isUpload = r.uploadOf !== undefined;
  const start = isUpload ? `https://${UPLOAD_HOST}` : `https://${HOST}/${API_VERSION}`;
  check(r.url.startsWith(`${start}/`), `the address does not begin with ${start}/`);
  const [path = '', ...search] = r.url.slice(start.length).split('?');
  check(search.length <= 1 && !r.url.includes('#'), 'the address has more than path and query');
  const parts = search[0] === undefined ? [] : search[0].split('&');
  if (!isUpload) check(parts.pop() === PROOF, `the address does not end with ${PROOF}`);
  const query: Members = {};
  for (const part of parts) {
    const cut = part.indexOf('=');
    check(cut > 0, 'the query has a member without a name or a value');
    const [name = '', value = ''] = [part.slice(0, cut), part.slice(cut + 1)].map((t) =>
      decodeURIComponent(t.replaceAll('+', ' ')),
    );
    check(!Object.hasOwn(query, name), `the query names ${name} twice`);
    query[name] = value;
  }
  const { authorization, ...headers } = r.headers;
  const token = isUpload ? UPLOAD_TOKEN : GRAPH_TOKEN;
  check(authorization === token, `the header authorization is not ${token}`);
  const rest = [path, ...parts, ...Object.values(headers)];
  check(!rest.some((text) => text.includes('{{')), 'a placeholder stands where none belongs');
  expect([...r.secrets].sort(), 'secrets').toStrictEqual(
    isUpload ? ['oauthAccessToken'] : ['appSecretProof', 'oauthAccessToken'],
  );
  const body = r.body instanceof Uint8Array ? new TextDecoder().decode(r.body) : r.body;
  return {
    method: r.method,
    path,
    query,
    headers,
    body: body === undefined ? undefined : readExact(body),
    account: r.account,
    uploadOf: r.uploadOf,
  };
}

function checkRequest(files: Files, built: WireRequest | null): void {
  const { request } = open(files, 'request.json', [...FACTS, 'request']);
  check(isMembers(request), 'request.json has no "request"');
  onlyKnown(request, REQUEST, 'request.json: request');
  check(built !== null, 'build() writes no request');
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
    typeof code === 'string' && /^[a-z][a-z0-9_]{0,39}$/.test(code),
    `${where}: the code of the error is none of ours`,
  );
  check(
    retryAfterMs === null || (Number.isSafeInteger(retryAfterMs) && (retryAfterMs as number) >= 0),
    `${where}: retryAfterMs is neither null nor a time`,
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

/** The first half of the bytes: never whole JSON, for that ends with the bracket it began with. */
const half = (text: string): Uint8Array<ArrayBuffer> => {
  const bytes = encoder.encode(text.trim());
  return bytes.slice(0, Math.floor(bytes.length / 2));
};

// ---------- the cases ----------

/** `key` ends with `.notice` exactly where `entry.build` answers null. */
export function casesOf(key: string, entry: Recorded, files: Files): Case[] {
  const isNotice = key.endsWith('.notice');
  const names = Object.keys(files).sort();
  const errors = names.filter(isError);
  // `answer.json` stands here also when it is missing: its cases fail then.
  const good = ['answer.json', ...names.filter((n) => isAnswer(n) && n !== 'answer.json')];
  const cases: Case[] = [];
  const add = (name: string, run: () => void) => cases.push({ name: `[${key}] ${name}`, run });
  const sent = (name: string) => sentIn(files, name, isNotice);
  const ordinary = () => sent('answer.json');
  /** Every good answer changed in the same way must be unclear. */
  const allUnclear = (change: (s: Sent) => WireResponse) => {
    for (const name of good) checkUnclear(entry.read(change(sent(name))), name);
  };

  add('has its files', () => {
    const isKnown = (n: string) => n === 'request.json' || isAnswer(n) || isError(n);
    for (const name of names) check(isKnown(name), `${name} is no file of a recorded answer`);
    check(names.includes('answer.json'), 'there is no answer.json');
    check(entry.needs.length > 0, '"needs" names nothing that must be there');
    check((entry.build() === null) === isNotice, 'only a notice, and every notice, builds null');
    if (isNotice) {
      check(!names.includes('request.json'), 'a notice has no request.json');
      return;
    }
    check(names.includes('request.json'), 'there is no request.json');
    check(
      errors.some((name) => name.startsWith('error-')),
      'there is no error-<case>.json',
    );
    const { status } = ordinary();
    check(status >= 200 && status <= 299, 'the ordinary good answer has a status of 200 to 299');
  });

  for (const name of names) add(`${name} names its page and day`, () => checkFacts(files, name));

  if (!isNotice) add('request.json is what is built', () => checkRequest(files, entry.build()));

  for (const name of good) {
    add(`${name} is read as recorded`, () => {
      const { file, ...answer } = sent(name);
      check(Object.hasOwn(file, 'value'), `${name} has no "value"`);
      check(!isLost(answer.status), `${name}: a status ${answer.status} is never a good answer`);
      expect(entry.read(response(answer)), name).toStrictEqual({ ok: true, value: file.value });
    });
    add(`${name} with unknown members is read the same`, () => {
      const { file, ...answer } = sent(name);
      const json = readExact(answer.text);
      check(typeof json === 'object' && json !== null, `${name}: the answer is no object or list`);
      const text = JSON.stringify(withUnknown(json));
      expect(entry.read(response({ ...answer, text })), name).toStrictEqual({
        ok: true,
        value: file.value,
      });
    });
  }

  for (const name of errors) {
    add(`${name} is read as recorded`, () => {
      const { file, ...answer } = sent(name);
      const isUnclear = isMembers(file.error) && file.error.class === 'unclear';
      check(
        !isLost(answer.status) || isUnclear,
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
  add('a body of {} is unclear', () => {
    checkUnclear(entry.read(response({ ...ordinary(), text: '{}' })), '{}');
  });
  if (isNotice) return cases;

  for (const status of [500, 302, 408]) {
    add(`a good body with status ${status} is unclear`, () =>
      allUnclear((s) => response({ ...s, status })),
    );
  }
  add('a status 400 with a page of HTML is unclear', () => {
    const headers = { 'content-type': 'text/html' };
    checkUnclear(entry.read(response({ status: 400, headers, text: HTML })), '400');
  });
  return cases;
}
