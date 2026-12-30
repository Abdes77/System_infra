// @vitest-environment node
// What `src/errors.ts` makes of an answer: every row of the table of docs/research/posting-meta.md, the
// rules around it in their order, the wait, and that nothing of an answer gets into an error.

import { readFileSync } from 'node:fs';
import type { WireErrorClass, WireRequest, WireResponse } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { errorOf, failed, questionAs, readAnswer } from '../src/errors.ts';
import { errorOfInstagram } from '../src/instagram/change.ts';
import { del, get, post } from '../src/request.ts';
import { REQUESTS } from './recorded/requests.ts';

const encoder = new TextEncoder();
const answer = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): WireResponse => ({
  status,
  headers,
  body: encoder.encode(typeof body === 'string' ? body : JSON.stringify(body)),
});
const meta = (code: number, subcode?: number, more: object = {}, status = 400) =>
  answer(status, {
    error: {
      message: 'Text',
      type: 'OAuthException',
      code,
      ...(subcode === undefined ? {} : { error_subcode: subcode }),
      ...more,
    },
  });
const REMOVAL = del('/3001_9001', '3001');
const is = (kind: WireErrorClass, code: string, retryAfterMs: number | null = null) => ({
  class: kind,
  code,
  retryAfterMs,
});
const UNKNOWN = is('unclear', 'unknown');

/** `code/subcode`, class, our code, then what a `DELETE` gets where it differs, then the wait. */
type Line = [string, WireErrorClass, string, ([WireErrorClass, string] | null)?, number?];
const BY_HAND: [WireErrorClass, string] = ['refused', 'by_hand'];
const STANDS: [WireErrorClass, string] = ['refused', 'gone_or_no_right'];
const lines = (codes: string, kind: WireErrorClass, ours: string, onDelete?: typeof BY_HAND) =>
  codes.split(' ').map((c): Line => [c, kind, ours, onDelete]);

const TABLE: Line[] = [
  ...lines('4 4/1 17 32 613 613/1996 80001 80002', 'later', 'rate'),
  ...lines('4/2207051', 'refused', 'blocked'),
  ...lines('9/2207042', 'later', 'quota'),
  ['9007/2207027', 'later', 'not_ready', null, 60_000],
  ...lines('102 190 459 463 464 467 483 102/458 102/460', 'sign_in', 'signed_out'),
  ...lines('190/458 190/460 190/463 102/2069032', 'sign_in', 'signed_out'),
  ...lines('102/492 190/492', 'refused', 'role_missing', BY_HAND),
  ...lines('190/2069032', 'refused', 'wrong_token'),
  ...lines('104', 'refused', 'wrong_proof'),
  ...lines('3 10 200 201 210 299 200/1 1/2853006', 'refused', 'no_right', BY_HAND),
  ...lines('200/2069030 200/2069031 200/2069033', 'refused', 'not_supported', BY_HAND),
  ...lines('25/2207050', 'refused', 'account_restricted'),
  ...lines('368', 'refused', 'blocked'),
  ...lines('506', 'refused', 'duplicate'),
  ...lines('1609005', 'refused', 'link'),
  ...lines('324 352 352/2207026 382 389 6000 9004 9004/2207052', 'refused', 'media'),
  ...lines('36000/2207004 36001/2207005 36003/2207009', 'refused', 'media'),
  ...lines('36000 1363040 1363127 1363128 1363129', 'refused', 'media'),
  ...lines('36004/2207010 100/2207040', 'refused', 'text'),
  ...lines('-1/2207073', 'refused', 'not_supported', BY_HAND),
  ['803', 'not_found', 'gone_or_no_right', STANDS],
  ['100/33', 'not_found', 'gone_or_no_right', STANDS],
  ['-2/2207020', 'not_found', 'draft_gone', STANDS],
  ...lines('100 100/2207023 100/2207028 2500 3001 3001/1504028', 'refused', 'invalid'),
  ...lines('2874008 2932001 2932004 2932010', 'refused', 'no_figures'),
  ...lines('1 1/2207057 2 341 1705 6001 24 24/2207006 24/2207008', 'unclear', 'unknown'),
  ...lines('-1 -1/2207001 -1/2207032 -2 -2/2207003 -7', 'unclear', 'unknown'),
  // Rows that hold with their subcode alone, and codes that no row names.
  ...lines('9 9007 25 458 460 492 36002 80000 80003 105 7 199 300', 'unclear', 'unknown'),
];

describe('the table', () => {
  it.each(TABLE)('%s is %s %s', (pair, kind, ours, onDelete, wait) => {
    const [code = 0, subcode] = pair.split('/').map(Number);
    for (const status of [400, 403]) {
      const r = meta(code, subcode, {}, status);
      expect(errorOf(r)).toStrictEqual(is(kind, ours, wait ?? null));
      const [removed, removedCode] = onDelete ?? [kind, ours];
      expect(errorOf(r, REMOVAL)).toStrictEqual(is(removed, removedCode, wait ?? null));
    }
  });

  it('100 without a subcode is refused whatever its text says, on a removal too', () => {
    const message =
      'Unsupported get request. Object with ID 3001_9001 does not exist, cannot be loaded due to missing permissions, or does not support this operation.';
    const r = meta(100, undefined, { message });
    expect(errorOf(r)).toStrictEqual(is('refused', 'invalid'));
    expect(errorOf(r, REMOVAL)).toStrictEqual(is('refused', 'invalid'));
  });

  it.each([401, 404, 400])('a status %i with a code of no row or no code is unclear', (status) => {
    expect(errorOf(meta(424242, undefined, {}, status))).toStrictEqual(UNKNOWN);
    expect(errorOf(answer(status, { error: { message: 'x' } }))).toStrictEqual(UNKNOWN);
    expect(errorOf(answer(status, {}))).toStrictEqual(UNKNOWN);
  });

  it('a code or a subcode that is no number is not believed', () => {
    expect(errorOf(answer(400, { error: { code: '190' } }))).toStrictEqual(UNKNOWN);
    expect(errorOf(answer(400, { error: 'code 190' }))).toStrictEqual(UNKNOWN);
    const text = { error: { code: 4, error_subcode: '2207051' } };
    expect(errorOf(answer(400, text))).toStrictEqual(UNKNOWN);
    const none = { error: { code: 190, error_subcode: null } };
    expect(errorOf(answer(400, none))).toStrictEqual(is('sign_in', 'signed_out'));
  });
});

describe('the role on one Page is lost (492)', () => {
  it.each([102, 190])('%i/492 is refused, on a removal by hand, whatever the 4xx', (code) => {
    for (const status of [400, 401, 403]) {
      const r = meta(code, 492, {}, status);
      expect(errorOf(r)).toStrictEqual(is('refused', 'role_missing'));
      expect(errorOf(r, REMOVAL)).toStrictEqual(is('refused', 'by_hand'));
      const passing = meta(code, 492, { is_transient: true }, status);
      expect(errorOf(passing)).toStrictEqual(UNKNOWN);
      expect(errorOf(passing, REMOVAL)).toStrictEqual(UNKNOWN);
    }
  });

  it('492 as a code of its own stays unclear', () => {
    expect(errorOf(meta(492))).toStrictEqual(UNKNOWN);
    expect(errorOf(meta(492), REMOVAL)).toStrictEqual(UNKNOWN);
  });

  it.each([undefined, 458, 460, 463])('190/%s stays a dead sign-in', (subcode) => {
    for (const status of [400, 401, 403]) {
      expect(errorOf(meta(190, subcode, {}, status))).toStrictEqual(is('sign_in', 'signed_out'));
      expect(errorOf(meta(190, subcode, {}, status), REMOVAL)).toStrictEqual(
        is('sign_in', 'signed_out'),
      );
    }
  });
});

describe('is_transient', () => {
  it.each([
    [100, undefined],
    [352, undefined],
    [100, 33],
    [803, undefined],
    [-2, 2207020],
  ])('makes %i/%s unclear', (code, subcode) => {
    const r = meta(code, subcode, { is_transient: true });
    expect(errorOf(r)).toStrictEqual(UNKNOWN);
    expect(errorOf(r, REMOVAL)).toStrictEqual(UNKNOWN);
  });

  it('leaves later, with its wait', () => {
    for (const is_transient of [true, 'true']) {
      expect(errorOf(meta(4, undefined, { is_transient }))).toStrictEqual(is('later', 'rate'));
      expect(errorOf(meta(4, undefined, { is_transient }), REMOVAL)).toStrictEqual(
        is('later', 'rate'),
      );
      expect(errorOf(meta(9007, 2207027, { is_transient }))).toStrictEqual(
        is('later', 'not_ready', 60_000),
      );
    }
  });

  // One failure that passes must not sign a customer out of every channel.
  it.each([
    ...[102, 190, 463].flatMap((code) => [
      [code, true, UNKNOWN] as const,
      [code, 'true', UNKNOWN] as const,
      [code, false, is('sign_in', 'signed_out')] as const,
    ]),
  ])('%i with is_transient %j', (code, is_transient, expected) => {
    const r = meta(code, undefined, { is_transient });
    expect(errorOf(r)).toStrictEqual(expected);
    expect(errorOf(r, REMOVAL)).toStrictEqual(expected);
  });

  it('a sign-in that may pass keeps the wait a header names', () => {
    const r = { ...meta(190, undefined, { is_transient: true }), headers: { 'retry-after': '7' } };
    expect(errorOf(r)).toStrictEqual(is('unclear', 'unknown', 7_000));
  });

  it('counts as the text "true" too', () => {
    expect(errorOf(meta(100, 33, { is_transient: 'true' }))).toStrictEqual(UNKNOWN);
  });

  it('false changes nothing', () => {
    expect(errorOf(meta(352, undefined, { is_transient: false }))).toStrictEqual(
      is('refused', 'media'),
    );
  });
});

describe('the status comes first', () => {
  it('429 with a body of JSON is later, whatever it says', () => {
    for (const r of [meta(190, undefined, {}, 429), meta(424242, undefined, {}, 429)]) {
      expect(errorOf(r)).toStrictEqual(is('later', 'rate'));
    }
    expect(errorOf(answer(429, {}))).toStrictEqual(is('later', 'rate'));
    expect(errorOf(answer(429, { error: 'x' }))).toStrictEqual(is('later', 'rate'));
  });

  it.each([401, 404, 429])('a %i whose body cannot be read is unclear', (status) => {
    for (const body of ['', '<html><body>Sorry</body></html>', '{"error":{"code":190,"mess']) {
      expect(errorOf(answer(status, body))).toStrictEqual(UNKNOWN);
      expect(errorOf(answer(status, body), REMOVAL)).toStrictEqual(UNKNOWN);
    }
  });

  it.each([100, 101, 199, 300, 301, 302, 399, 408, 500, 502, 503, 599])(
    '%i is unclear, whatever the body says',
    (status) => {
      for (const code of [4, 190, 100, 803]) {
        expect(errorOf(meta(code, undefined, {}, status))).toStrictEqual(UNKNOWN);
      }
      const upload = { debug_info: { retriable: false } };
      expect(errorOf(answer(status, upload))).toStrictEqual(UNKNOWN);
      expect(errorOf(answer(status, { success: true }), REMOVAL)).toStrictEqual(UNKNOWN);
    },
  );

  it('half a body of a 400 is unclear', () => {
    expect(errorOf(answer(400, '{"error":{"code":190,"mess'))).toStrictEqual(UNKNOWN);
  });
});

describe('a 2xx', () => {
  const HIDE = post('/3001_77', { is_hidden: true }, { account: '3001' });

  it('with an error or without JSON is unclear', () => {
    for (const body of [{ error: { code: 190 } }, { id: '1', error: null }, '', 'OK', '{"id":']) {
      expect(errorOf(answer(200, body))).toStrictEqual(UNKNOWN);
      expect(errorOf(answer(200, body), HIDE)).toStrictEqual(UNKNOWN);
    }
    expect(errorOf(answer(200, { success: true, error: {} }), REMOVAL)).toStrictEqual(UNKNOWN);
  });

  it('else is a success, without a request and for one that has a reader', () => {
    expect(errorOf(answer(200, {}))).toBeNull();
    expect(errorOf(answer(201, { success: false }))).toBeNull();
    for (const sent of [
      post('/3001/feed', { message: 'Hi' }),
      post('/3001_9001/comments', { message: 'Hi' }, { account: '3001' }),
      post('/3001_9001', { is_published: true }, { account: '3001' }),
      get('/9001', { message: 'Hi' }, '3001'),
    ]) {
      expect(errorOf(answer(200, { id: '5' }), sent)).toBeNull();
    }
  });

  const UNREAD: [string, WireRequest][] = [
    ['a DELETE', REMOVAL],
    ['a changed message', post('/3001_9001', { message: 'Hi' }, { account: '3001' })],
    ['a changed description', post('/9001', { description: '' }, { account: '3001' })],
    ['a hidden comment', HIDE],
    ['hide in the query', post('/77', null, { account: '3001', query: { hide: true } })],
    ['the fields', post('/3001/subscribed_apps', null, { query: { subscribed_fields: 'feed' } })],
  ];

  it('reads a body of bytes like one of text', () => {
    const sent = { ...HIDE, body: encoder.encode(String(HIDE.body)) };
    expect(errorOf(answer(200, {}), sent)).toStrictEqual(UNKNOWN);
    expect(errorOf(answer(200, { success: true }), sent)).toBeNull();
  });

  it.each(UNREAD)('%s needs success', (_, sent) => {
    expect(errorOf(answer(200, { success: true }), sent)).toBeNull();
    expect(errorOf(answer(200, { success: 'true' }), sent)).toBeNull();
    for (const body of [{}, { success: false }, { success: 'false' }, { success: 1 }, true, null]) {
      expect(errorOf(answer(200, body), sent)).toStrictEqual(UNKNOWN);
    }
  });
});

describe('the upload host', () => {
  const debug = (info: object) =>
    ({ debug_info: { type: 'ProcessingFailedError', message: 'x', ...info } }) as const;

  it('retriable false with a 4xx is refused', () => {
    expect(errorOf(answer(400, debug({ retriable: false })))).toStrictEqual(
      is('refused', 'upload'),
    );
  });

  it.each([{ retriable: true }, {}, { retriable: 'false' }])('%o is unclear', (info) => {
    expect(errorOf(answer(400, debug(info)))).toStrictEqual(UNKNOWN);
  });

  it('an error beside it decides', () => {
    const body = { ...debug({ retriable: false }), error: { code: 190 } };
    expect(errorOf(answer(400, body))).toStrictEqual(is('sign_in', 'signed_out'));
  });
});

describe('the wait', () => {
  const usage = (...minutes: unknown[]) =>
    JSON.stringify({
      '3001': minutes.map((m) => ({ type: 'pages', estimated_time_to_regain_access: m })),
    });
  const waited = (headers: Record<string, string>, code = 80001, subcode?: number) =>
    errorOf({ ...meta(code, subcode), headers })?.retryAfterMs;

  it('is retry-after in seconds, before all else', () => {
    expect(waited({ 'retry-after': '30', 'x-business-use-case-usage': usage(5) })).toBe(30_000);
    expect(waited({ 'retry-after': '30' }, 9007, 2207027)).toBe(30_000);
  });

  it('is the longest time of the usage header', () => {
    expect(waited({ 'x-business-use-case-usage': usage(2, 0, 7) })).toBe(420_000);
    expect(waited({ 'x-business-use-case-usage': usage(3) }, 9007, 2207027)).toBe(180_000);
  });

  it('a time of 0 says nothing', () => {
    expect(waited({ 'x-business-use-case-usage': usage(0) })).toBeNull();
    expect(waited({ 'x-business-use-case-usage': usage(0) }, 9007, 2207027)).toBe(60_000);
  });

  it('is null where nothing readable is said', () => {
    const unread: Record<string, string>[] = [
      {},
      { 'retry-after': 'Thu, 24 Dec 2026 18:00:00 GMT' },
      { 'retry-after': '-5' },
      { 'x-business-use-case-usage': '{' },
      { 'x-business-use-case-usage': usage('soon', null) },
    ];
    for (const headers of unread) expect(waited(headers)).toBeNull();
  });

  it('counts a number too long for JavaScript in the usage header', () => {
    const header = '{"1":[{"estimated_time_to_regain_access":12345678901234567890}]}';
    expect(waited({ 'x-business-use-case-usage': header })).toBe(86_400_000);
  });

  it('a number of 500 digits is a day at once, with a sign before it nothing', () => {
    const header = (sign: string) =>
      `{"1":[{"estimated_time_to_regain_access":${sign}${'9'.repeat(500)}}]}`;
    expect(waited({ 'x-business-use-case-usage': header('') })).toBe(86_400_000);
    expect(waited({ 'x-business-use-case-usage': header('-') })).toBeNull();
  });

  it('is at most a day', () => {
    expect(waited({ 'retry-after': '9'.repeat(400) })).toBe(86_400_000);
    expect(waited({ 'x-business-use-case-usage': usage(100_000) })).toBe(86_400_000);
  });

  it('stands also beside a 429, a 503 and a 200 that is no success', () => {
    const headers = { 'retry-after': '2' };
    expect(errorOf(answer(429, {}, headers))).toStrictEqual(is('later', 'rate', 2000));
    expect(errorOf(answer(429, '', headers))).toStrictEqual(is('unclear', 'unknown', 2000));
    expect(errorOf(answer(503, '', headers))).toStrictEqual(is('unclear', 'unknown', 2000));
    expect(errorOf(answer(200, '', headers))).toStrictEqual(is('unclear', 'unknown', 2000));
  });
});

describe('readAnswer and failed', () => {
  const id = (json: unknown) => (json as { id?: string }).id ?? null;

  it('gives what the reader takes from a success', () => {
    expect(readAnswer(answer(200, { id: '5' }), id)).toStrictEqual({ ok: true, value: '5' });
  });

  it('asks errorOf first and never the reader then', () => {
    const never = () => {
      throw new Error('was asked');
    };
    expect(readAnswer(meta(190), never)).toStrictEqual(failed('sign_in', 'signed_out'));
  });

  it('is unclear where the reader finds nothing or throws', () => {
    expect(readAnswer(answer(200, {}), id)).toStrictEqual(failed('unclear', 'unknown'));
    expect(readAnswer(answer(200, 'null'), id)).toStrictEqual(failed('unclear', 'unknown'));
  });

  it('does not believe a success that says no, whatever stands beside it', () => {
    for (const success of [false, 'false']) {
      expect(readAnswer(answer(200, { id: '5', success }), id)).toStrictEqual(
        failed('unclear', 'unknown'),
      );
      const waiting = { ...answer(200, { id: '5', success }), headers: { 'retry-after': '7' } };
      expect(readAnswer(waiting, id)).toStrictEqual(failed('unclear', 'unknown', 7_000));
      // The status alone still says that something was answered.
      expect(errorOf(answer(200, { id: '5', success }))).toBeNull();
    }
    for (const success of [true, 'true', null, 0, 'no']) {
      expect(readAnswer(answer(200, { id: '5', success }), id).ok).toBe(true);
    }
  });

  it('a question that is refused is unclear once a sending has begun', () => {
    const SENT_AT = '2027-01-04T08:00:00.000Z';
    const refused = failed('refused', 'no_right', 5);
    const missing = failed('not_found', 'gone_or_no_right', 5);
    const unclear = failed('unclear', 'unknown', 5);
    expect(questionAs(null, refused)).toStrictEqual(refused);
    expect(questionAs(SENT_AT, refused)).toStrictEqual(unclear);
    for (const sentAt of [null, SENT_AT]) {
      expect(questionAs(sentAt, missing)).toStrictEqual(unclear);
      for (const same of [
        failed('later', 'rate', 5),
        failed('sign_in', 'signed_out'),
        unclear,
        { ok: true, value: 1 } as const,
      ]) {
        expect(questionAs(sentAt, same)).toStrictEqual(same);
      }
    }
  });

  it('failed writes the error', () => {
    expect(failed('later', 'rate', 5)).toStrictEqual({ ok: false, error: is('later', 'rate', 5) });
  });
});

describe('the body of an answer', () => {
  type Key = keyof typeof REQUESTS;
  const KEYS = Object.keys(REQUESTS) as Key[];
  const recorded = (key: Key): { status: number; body?: unknown } =>
    JSON.parse(readFileSync(new URL(`./recorded/${key}/answer.json`, import.meta.url), 'utf8'))
      .answer;
  const reader = (key: Key) => (REQUESTS[key] as NonNullable<(typeof REQUESTS)[Key]>).read;
  const parses = (run: () => void, text: string): number => {
    const spy = vi.spyOn(JSON, 'parse');
    try {
      run();
      return spy.mock.calls.filter(([one]) => one === text).length;
    } finally {
      spy.mockRestore();
    }
  };

  // A removal on Instagram has no reader of its own: `change.ts` looks for `deleted_id` once more.
  it.each(KEYS.filter((key) => key !== 'ig.remove'))('%s is parsed once', (key) => {
    const { status, body } = recorded(key);
    // As it is, and with a number that sends it the long way.
    for (const more of [{}, { more: 1e21 }]) {
      for (const r of [
        answer(status, { ...(body as object), ...more }),
        meta(100, undefined, more),
        meta(4, undefined, more, 429),
      ]) {
        const text = new TextDecoder().decode(r.body);
        expect(parses(() => reader(key)(r), text)).toBe(1);
      }
    }
  });

  const DEEP = `${'['.repeat(100_000)}${']'.repeat(100_000)}`;
  const DEEP_OBJECT = `${'{"id":'.repeat(100_000)}1${'}'.repeat(100_000)}`;
  /** Every body in which one member of `body` is such a nesting, as text. */
  function nested(body: unknown, deep: string): string[] {
    const texts: string[] = [];
    const walk = (value: unknown, around: (inner: string) => string) => {
      texts.push(around(deep));
      if (typeof value !== 'object' || value === null) return;
      for (const name of Object.keys(value)) {
        const mark = 'here it stands';
        const copy = Array.isArray(value) ? [...value] : { ...value };
        (copy as Record<string, unknown>)[name] = mark;
        const [before = '', after = ''] = JSON.stringify(copy).split(JSON.stringify(mark));
        walk((value as Record<string, unknown>)[name], (inner) =>
          around(`${before}${inner}${after}`),
        );
      }
    };
    walk(body, (inner) => inner);
    return texts;
  }
  /** Neither throws nor hands on the nesting: a value that holds it cannot be written. */
  const survives = (run: () => unknown) => expect(() => JSON.stringify(run())).not.toThrow();

  it.each(KEYS)('%s: no nesting makes its reader throw', (key) => {
    const { status, body } = recorded(key);
    const texts = [
      ...[DEEP, DEEP_OBJECT].flatMap((deep) => [deep, `{"success":true,"x":${deep}}`]),
      ...nested(body ?? {}, DEEP),
    ];
    for (const text of texts) survives(() => reader(key)(answer(status, text)));
  });

  it.each([200, 400, 429, 500])('no nesting makes errorOf throw, status %i', (status) => {
    const bodies = [
      ...[DEEP, `{"success":true,"x":${DEEP}}`, `{"success":true,"deleted_id":${DEEP}}`],
      ...[DEEP_OBJECT, `{"success":true,"x":${DEEP_OBJECT}}`, `{"success":${DEEP}}`],
      `{"debug_info":{"retriable":${DEEP}}}`,
      ...nested({ error: { code: 100, error_subcode: 33, is_transient: true } }, DEEP),
    ];
    for (const body of bodies) {
      const r = answer(status, body);
      survives(() => [errorOf(r), errorOf(r, REMOVAL), errorOfInstagram(r, REMOVAL)]);
    }
  });

  it('beside a nesting an answer still says what it says', () => {
    expect(errorOf(answer(200, `{"success":true,"x":${DEEP}}`), REMOVAL)).toBeNull();
    expect(errorOf(answer(400, `{"error":{"code":190,"x":${DEEP}}}`))).toStrictEqual(
      is('sign_in', 'signed_out'),
    );
    const usage = `{"1":[${DEEP},{"estimated_time_to_regain_access":2}]}`;
    const headers = { 'retry-after': DEEP, 'x-business-use-case-usage': usage };
    expect(errorOf({ ...meta(4), headers })).toStrictEqual(is('later', 'rate', 120_000));
  });

  it('an id of 1 MiB of digits is unclear at once', () => {
    const long = '9'.repeat(2 ** 20);
    const from = performance.now();
    for (const id of [long, `"${long}"`]) {
      const r = answer(200, `{"id":${id}}`);
      expect(reader('fb.post')(r)).toStrictEqual(failed('unclear', 'unknown'));
      expect(reader('ig.publish')(r)).toStrictEqual(failed('unclear', 'unknown'));
      const listed = answer(200, `{"data":[{"id":${id}}]}`);
      expect(reader('fb.look.feed')(listed)).toStrictEqual(failed('unclear', 'unknown'));
    }
    expect(performance.now() - from).toBeLessThan(1000);
  });
});

describe('whatever comes back', () => {
  const PLANTED = 'EAAplantedtoken';
  const CODES = [...new Set(TABLE.map(([, , code]) => code)), 'by_hand', 'upload'];
  const codeOf = fc.oneof(
    fc.constantFrom(...TABLE.map(([pair]) => Number(pair.split('/')[0]))),
    fc.integer(),
    fc.string(),
  );
  const shaped = fc.record(
    {
      error: fc.record(
        {
          code: codeOf,
          error_subcode: fc.oneof(fc.constantFrom(33, 2069032, 2207027, 2207051), fc.jsonValue()),
          is_transient: fc.jsonValue(),
          message: fc.constant(PLANTED),
          error_user_title: fc.constant(PLANTED),
          href: fc.constant(`https://example.test/?access_token=${PLANTED}`),
        },
        { requiredKeys: ['message'] },
      ),
      debug_info: fc.record({ retriable: fc.boolean(), message: fc.constant(PLANTED) }),
      success: fc.jsonValue(),
    },
    { requiredKeys: [] },
  );
  const body = fc.oneof(
    shaped.map((x) => encoder.encode(JSON.stringify(x))),
    fc.jsonValue().map((x) => encoder.encode(JSON.stringify([PLANTED, x]))),
    fc.uint8Array(),
  );
  const header = fc.oneof(fc.string(), fc.json(), fc.nat().map(String));
  const response = fc.record({
    status: fc.integer({ min: 100, max: 599 }),
    headers: fc.record(
      { 'retry-after': header, 'x-business-use-case-usage': header },
      { requiredKeys: [] },
    ),
    body,
  });
  const sent = fc.constantFrom(
    undefined,
    REMOVAL,
    post('/77', { hide: true }, { account: '3001' }),
  );

  it('5,000 answers: no throw, a code of ours, nothing of the answer', async () => {
    // Awaited: a failure comes back as a rejected promise, and the test would pass beside it.
    await fc.assert(
      fc.property(response, sent, (r, request) => {
        const found = errorOf(r, request);
        if (found === null) return r.status >= 200 && r.status < 300;
        expect(Object.keys(found)).toStrictEqual(['class', 'code', 'retryAfterMs']);
        expect(found.code).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
        expect([...CODES, 'unknown', 'rate']).toContain(found.code);
        expect(JSON.stringify(found)).not.toContain(PLANTED);
        const wait = found.retryAfterMs;
        expect(wait === null || (Number.isSafeInteger(wait) && wait >= 0)).toBe(true);
        if (r.status >= 500) expect(found.class).toBe('unclear');
        return true;
      }),
      { numRuns: 5000, seed: 20261224 },
    );
  });

  it('a request that cannot be read is unclear, not a throw', () => {
    expect(errorOf(answer(200, {}), { method: 'POST' } as WireRequest)).toStrictEqual(UNKNOWN);
  });
});
