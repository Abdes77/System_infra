// The run over recorded answers: it measures the KPI TPO11-K1 and judges every request of the package.
// Pure: the files of `test/recorded/<key>/` come in as text by name, the cases go out. A case throws
// when something is not as recorded.
//
//   request.json        { page, read, confirmed, note, request }
//     request           { method, url, headers, body, bodyOf, account, uploadOf }, the last ones where set.
//                       The authorization header is left out: the run looks for it and for `secrets`
//                       itself, and for `maxRequestBytes` beside `bodyOf`.
//   answer[-<case>]     { page, read, confirmed, note, answer, value }; `value` is what the reader returns
//   error[-<case>]      { page, read, confirmed, note, answer, error }; `error` is the `WireError`
//     answer            { status, headers, body } or, as it is sent, `text`; neither is an answer without
//                       a body. A notice has no status.
import type { WireAnswer, WireRequest, WireResponse } from '@erp/posts';
import { expect } from 'vitest';
import { HOST, UPLOAD_HOST } from '../../src/constants.ts';
import { msOf } from '../../src/time.ts';
import { STATUS_ONLY } from './keys.ts';
import type { Recorded } from './requests.ts';

/** The text of each file of one key, by its name (`answer.json`). */
export type Files = Readonly<Record<string, string>>;
export interface Case {
  name: string;
  /** Throws when the case fails. */
  run(): void;
}

type Members = Record<string, unknown>;

// Written out, not taken from `src`: a wrong one there has to fail here.
const TOKEN = 'Bearer {{secret:oauthAccessToken}}';
/** Its page forbids the token: the address alone lets the part in. */
const WITHOUT_TOKEN = 'video.part';
/** Of the requests that promise only a status, the one whose status is that of an ordinary 200. */
const PROMISES_200 = 'video.finish';
/** The contract's limit for the bytes of a file. */
const MAX_UPLOAD = 6_291_456;
const FACTS = ['page', 'read', 'confirmed', 'note'];
const REQUEST = ['method', 'url', 'headers', 'body', 'bodyOf', 'account', 'uploadOf'];
const CLASSES = ['refused', 'later', 'sign_in', 'not_found', 'unclear'];
const HTML = '<!DOCTYPE html><html><body><h1>Sorry, something went wrong.</h1></body></html>';
const NO_JSON = ['OK', HTML];
/** Whole JSON in which no member can stand. */
const NO_OBJECT = ['null', 'true', '0', '"OK"', '[]', '[{}]', '[null]'];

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
    typeof page === 'string' &&
      /^https:\/\/(?:learn\.microsoft\.com|www\.linkedin\.com)\/[\x21-\x7e]+$/.test(page),
    `${name}: "page" is no address of learn.microsoft.com or www.linkedin.com`,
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

/** The answer of a file as it is sent: status, headers and the text of the body, `''` without one. */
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
  const hasBody = Object.hasOwn(answer, 'body');
  check(!(hasBody && Object.hasOwn(answer, 'text')), `${name}: "body" and "text" at once`);
  const text = hasBody ? JSON.stringify(answer.body) : (answer.text ?? '');
  check(typeof text === 'string', `${name}: "text" is no text`);
  return { status: status as number, headers: headers as Record<string, string>, text, file };
}

const isObject = (text: string): boolean => {
  try {
    return isMembers(readExact(text));
  } catch {
    return false;
  }
};

/**
 * Whether an answer says nothing about what was done: a 1xx, 3xx, 408 or 5xx, whatever stands in the
 * body, and any other 4xx whose body is no whole JSON object.
 */
const isLost = ({ status, text }: Sent) =>
  status < 200 ||
  (status >= 300 && status <= 399) ||
  status === 408 ||
  status >= 500 ||
  (status >= 400 && !isObject(text));

const encoder = new TextEncoder();
const response = ({ status, headers, text }: Sent): WireResponse => ({
  status,
  headers,
  body: encoder.encode(text),
});

// ---------- the request ----------

/** What a request says, in the form of the file; throws when its frame is not the one of every request. */
function saidBy(key: string, r: WireRequest): Members {
  const members = Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined));
  onlyKnown(members, [...REQUEST, 'secrets', 'maxRequestBytes'], 'the request');
  const start = `https://${r.uploadOf === undefined ? HOST : UPLOAD_HOST}/`;
  check(r.url.startsWith(start), `the address does not begin with ${start}`);
  check(!r.url.includes('#'), 'the address has a fragment');

  const hasToken = key !== WITHOUT_TOKEN;
  const { authorization, ...headers } = r.headers;
  check(
    authorization === (hasToken ? TOKEN : undefined),
    hasToken ? `the header authorization is not ${TOKEN}` : 'the token stands where none belongs',
  );
  for (const name of Object.keys(headers)) {
    check(name === name.toLowerCase(), `the header ${name} is not in small letters`);
  }
  check(
    ![r.url, ...Object.values(headers)].some((text) => text.includes('{{')),
    'a placeholder stands where none belongs',
  );
  expect(r.secrets, 'secrets').toStrictEqual(hasToken ? ['oauthAccessToken'] : []);

  check(r.body === undefined || r.bodyOf === undefined, 'the request has two bodies');
  if (r.bodyOf === undefined) {
    check(r.maxRequestBytes === undefined, 'maxRequestBytes stands beside no file');
  } else {
    const { from, to, before = '', after = '' } = r.bodyOf;
    const bytes = to - from + before.length + after.length;
    const most = r.maxRequestBytes ?? 0;
    check(
      bytes <= most && most <= MAX_UPLOAD,
      `maxRequestBytes does not hold the file, or is over ${MAX_UPLOAD}`,
    );
  }
  const body = r.body instanceof Uint8Array ? new TextDecoder().decode(r.body) : r.body;
  return {
    method: r.method,
    url: r.url,
    headers,
    body: body === undefined ? undefined : readExact(body),
    bodyOf: r.bodyOf,
    account: r.account,
    uploadOf: r.uploadOf,
  };
}

function checkRequest(key: string, files: Files, built: WireRequest | null): void {
  const { request } = open(files, 'request.json', [...FACTS, 'request']);
  check(isMembers(request), 'request.json has no "request"');
  onlyKnown(request, REQUEST, 'request.json: request');
  check(built !== null, 'build() writes no request');
  const recorded = Object.fromEntries(REQUEST.map((name) => [name, request[name]]));
  expect(saidBy(key, built), 'what build() writes').toStrictEqual({
    ...recorded,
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

/**
 * The same JSON with a member nobody knows at the head and at the end of every object. JavaScript puts
 * names that are numbers first, whatever the text says; before those (`results` by number) only `0` is the
 * head.
 */
function withUnknown(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(withUnknown);
  if (!isMembers(x)) return x;
  const members = Object.entries(x).map(([name, inner]) => [name, withUnknown(inner)] as const);
  const head = members.some(([name]) => /^\d+$/.test(name)) ? '0' : 'a_new_member';
  return Object.fromEntries([[head, NEW], ...members, ['z_new_member', NEW]]);
}

/** Puts something else in the place of `name`, or takes it away. */
type Change = (holder: Members | unknown[], name: string) => void;

const CHANGES: readonly (readonly [string, Change])[] = [
  [
    'without',
    (holder, name) => {
      if (Array.isArray(holder)) holder.splice(Number(name), 1);
      else Reflect.deleteProperty(holder, name);
    },
  ],
  ['with null at', (holder, name) => Reflect.set(holder, name, null)],
  ['with an empty text at', (holder, name) => Reflect.set(holder, name, '')],
];

/** The answer changed at `path`, `body.…` or `headers.<name>`; throws when nothing stands there. */
function changedAt(sent: Sent, path: string, change: Change): Sent {
  const [part, ...names] = path.split('.');
  const root: unknown =
    part === 'body' ? readExact(sent.text) : part === 'headers' ? { ...sent.headers } : undefined;
  const last = names.pop() ?? '';
  const holds = (x: unknown, name: string): x is Members | unknown[] =>
    (isMembers(x) || (Array.isArray(x) && /^\d+$/.test(name))) && Object.hasOwn(x, name);
  let holder = root;
  for (const name of names) {
    holder = holds(holder, name) ? (holder as Members)[name] : undefined;
  }
  check(holds(holder, last), `answer.json does not hold ${path}, which "needs" names`);
  change(holder, last);
  return part === 'body'
    ? { ...sent, text: JSON.stringify(root) }
    : { ...sent, headers: root as Record<string, string> };
}

/**
 * A body cut in the middle, and one that lacks its last sign alone, where every id can still be found:
 * neither is whole JSON, for that ends with the bracket it began with.
 */
const cutsOf = (text: string): readonly string[] => {
  const whole = text.trim();
  return whole === ''
    ? ['{"a":']
    : [whole.slice(0, Math.floor(whole.length / 2)), whole.slice(0, -1)];
};

/** In the place of the good status: lost ones, and a 2xx that no page of LinkedIn's promises. */
const NOT_PROMISED = [500, 503, 302, 408, 202];

/** Answers of a 4xx that nobody can read, each as tempting as it can be made. */
const UNREADABLE: readonly (readonly [string, (status: number) => readonly string[]])[] = [
  ['an empty body', () => ['']],
  ['a cut body', (status) => [`{"message":"Not found","status":${status},"serviceErrorCode":1`]],
  ['a body that is no JSON', () => NO_JSON],
];

// ---------- the cases ----------

/** `key` ends with `.notice` exactly where `entry.build` answers null. */
export function casesOf(key: string, entry: Recorded, files: Files): Case[] {
  const isNotice = key.endsWith('.notice');
  const isStatusOnly = (STATUS_ONLY as readonly string[]).includes(key);
  const names = Object.keys(files).sort();
  const errors = names.filter(isError);
  // `answer.json` stands here also when it is missing: its cases fail then.
  const good = ['answer.json', ...names.filter((n) => isAnswer(n) && n !== 'answer.json')];
  const cases: Case[] = [];
  const add = (name: string, run: () => void) => cases.push({ name: `[${key}] ${name}`, run });
  const sent = (name: string) => sentIn(files, name, isNotice);
  const read = (answer: Sent) => entry.read(response(answer));
  /** Every good answer changed in the same way, or in several, must be unclear. */
  const allUnclear = (change: (s: Sent) => Sent | readonly Sent[]) => {
    for (const name of good) {
      for (const changed of [change(sent(name))].flat()) checkUnclear(read(changed), name);
    }
  };
  /** A good answer with another body: without the headers that alone could prove it. */
  const withBody = (s: Sent, text: string): Sent => ({
    status: isStatusOnly ? 200 : s.status,
    headers: {},
    text,
  });

  add('has its files', () => {
    const isKnown = (n: string) => n === 'request.json' || isAnswer(n) || isError(n);
    for (const name of names) check(isKnown(name), `${name} is no file of a recorded answer`);
    check(names.includes('answer.json'), 'there is no answer.json');
    check(
      (entry.needs.length === 0) === isStatusOnly,
      isStatusOnly
        ? '"needs" names something, but the page promises a status alone'
        : '"needs" names nothing that must be there',
    );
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
    const { status, text } = sent('answer.json');
    check(status >= 200 && status <= 299, 'the ordinary good answer has a status of 200 to 299');
    check(!isStatusOnly || text === '', 'answer.json has a body that the page does not show');
  });

  for (const name of names) add(`${name} names its page and day`, () => checkFacts(files, name));

  if (!isNotice)
    add('request.json is what is built', () => checkRequest(key, files, entry.build()));

  /** Also true for a file that cannot be read: its case fails then. */
  const hasBody = (name: string) => {
    try {
      return sent(name).text !== '';
    } catch {
      return true;
    }
  };
  for (const name of good) {
    add(`${name} is read as recorded`, () => {
      const { file, ...answer } = sent(name);
      check(Object.hasOwn(file, 'value'), `${name} has no "value"`);
      check(!isLost(answer), `${name}: such an answer (${answer.status}) is never a good one`);
      expect(read(answer), name).toStrictEqual({ ok: true, value: file.value });
    });
    if (!isNotice && !hasBody(name)) continue;
    add(`${name} with unknown members is read the same`, () => {
      const { file, ...answer } = sent(name);
      const json = readExact(answer.text);
      check(isMembers(json) || Array.isArray(json), `${name}: the answer is no object or list`);
      const text = JSON.stringify(withUnknown(json));
      expect(read({ ...answer, text }), name).toStrictEqual({ ok: true, value: file.value });
    });
  }

  for (const name of errors) {
    add(`${name} is read as recorded`, () => {
      const { file, ...answer } = sent(name);
      const isUnclear = isMembers(file.error) && file.error.class === 'unclear';
      check(!isLost(answer) || isUnclear, `${name}: such an answer (${answer.status}) is unclear`);
      expect(read(answer), name).toStrictEqual({ ok: false, error: file.error });
    });
  }

  for (const path of entry.needs) {
    for (const [how, change] of CHANGES) {
      add(`answer.json ${how} ${path} is unclear`, () =>
        checkUnclear(read(changedAt(sent('answer.json'), path, change)), `${how} ${path}`),
      );
    }
  }

  add('half a body is unclear', () =>
    allUnclear((s) => cutsOf(s.text).map((text) => withBody(s, text))),
  );
  add('a body that is no JSON is unclear', () => {
    // Nothing at all beside the promised 200 is the good answer itself.
    const texts = key === PROMISES_200 ? NO_JSON : ['', ...NO_JSON];
    for (const text of texts) allUnclear((s) => withBody(s, text));
  });
  if (key === PROMISES_200) {
    // The page promises no more than the status, so whole JSON beside it takes nothing away.
    add('a body of {} is read as the good answer', () => {
      const { file, ...answer } = sent('answer.json');
      expect(read(withBody(answer, '{}'))).toStrictEqual({ ok: true, value: file.value });
    });
  } else {
    add('a body of {} is unclear', () => allUnclear((s) => withBody(s, '{}')));
    add('whole JSON that is no object is unclear', () => {
      for (const text of NO_OBJECT) allUnclear((s) => withBody(s, text));
      // Everything that must be there, in a list around it.
      allUnclear((s) => (isObject(s.text) ? withBody(s, `[${s.text}]`) : []));
    });
  }
  if (isNotice) return cases;

  for (const status of NOT_PROMISED) {
    add(`a good answer with status ${status} is unclear`, () =>
      allUnclear((s) => ({ ...s, status })),
    );
  }
  add('a status 400 with a page of HTML is unclear', () => {
    const headers = { 'content-type': 'text/html' };
    checkUnclear(read({ status: 400, headers, text: HTML }), '400');
  });
  for (const status of [401, 403, 404, 409, 422, 429]) {
    const headers: Record<string, string> = status === 429 ? { 'retry-after': '60' } : {};
    for (const [what, texts] of UNREADABLE) {
      add(`a status ${status} with ${what} is unclear`, () => {
        for (const text of texts(status)) checkUnclear(read({ status, headers, text }), text);
      });
    }
  }
  return cases;
}
