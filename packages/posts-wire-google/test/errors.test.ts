// @vitest-environment node
// Each row of the table of classes, each rule about what is believed, and what must never appear in an error.
import type { WireError, WireResponse } from '@erp/posts';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { CODES, errorOf, failed, readAnswer } from '../src/errors.ts';
import { google as wire } from '../src/index.ts';

const bytes = (text: string) => new TextEncoder().encode(text);
const answer = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): WireResponse => ({
  status,
  headers,
  body: bytes(typeof body === 'string' ? body : JSON.stringify(body)),
});
const google = (
  status: number,
  word: unknown,
  extra: object = {},
  headers: Record<string, string> = {},
) => answer(status, { error: { code: status, status: word, ...extra } }, headers);
const noQuota = (value: unknown = '0') => ({
  details: [
    { '@type': 'type.googleapis.com/google.rpc.ErrorInfo' },
    { metadata: { quota_limit_value: value } },
  ],
});
const is = (kind: WireError['class'], code: string, retryAfterMs: number | null = null) => ({
  class: kind,
  code,
  retryAfterMs,
});
const UNKNOWN = is('unclear', 'unknown');
const UNREADABLE = is('unclear', 'unreadable');

const WORDS = [
  'UNAUTHENTICATED',
  'PERMISSION_DENIED',
  'NOT_FOUND',
  'RESOURCE_EXHAUSTED',
  'INVALID_ARGUMENT',
  'FAILED_PRECONDITION',
];

describe('the rows', () => {
  it.each([
    [401, 'UNAUTHENTICATED', is('sign_in', 'signed_out')],
    [403, 'PERMISSION_DENIED', is('refused', 'no_right')],
    [404, 'NOT_FOUND', is('not_found', 'gone')],
    [429, 'RESOURCE_EXHAUSTED', is('later', 'rate')],
    [400, 'INVALID_ARGUMENT', is('refused', 'invalid')],
    [400, 'FAILED_PRECONDITION', is('refused', 'invalid')],
  ])('%i %s', (status, word, expected) => {
    expect(errorOf(google(status, word, { message: 'x', details: [] }))).toEqual(expected);
  });

  it.each([
    [403, 'PERMISSION_DENIED'],
    [403, 'RESOURCE_EXHAUSTED'],
    [429, 'PERMISSION_DENIED'],
    [429, 'RESOURCE_EXHAUSTED'],
  ])('%i %s with a quota of 0 is not approved', (status, word) => {
    const r = google(status, word, noQuota(), { 'retry-after': '60' });
    expect(errorOf(r)).toEqual(is('refused', 'not_approved'));
  });

  it.each(['300', 0, '00', null, ''])('a quota of %j changes nothing', (value) => {
    expect(errorOf(google(429, 'RESOURCE_EXHAUSTED', noQuota(value)))).toEqual(is('later', 'rate'));
    expect(errorOf(google(403, 'PERMISSION_DENIED', noQuota(value)))).toEqual(
      is('refused', 'no_right'),
    );
  });

  it('never reads the quota from a sentence or from another place', () => {
    const message = 'Quota exceeded: quota_limit_value "0"';
    expect(errorOf(google(429, 'RESOURCE_EXHAUSTED', { message }))).toEqual(is('later', 'rate'));
    const elsewhere = { quota_limit_value: '0', metadata: { quota_limit_value: '0' } };
    expect(errorOf(google(429, 'RESOURCE_EXHAUSTED', elsewhere))).toEqual(is('later', 'rate'));
    expect(errorOf(google(429, 'RESOURCE_EXHAUSTED', { details: {} }))).toEqual(
      is('later', 'rate'),
    );
  });

  it('a quota of 0 needs the word of its row and does not move other rows', () => {
    expect(errorOf(google(403, 'ABORTED', noQuota()))).toEqual(UNREADABLE);
    expect(errorOf(google(401, 'UNAUTHENTICATED', noQuota()))).toEqual(is('sign_in', 'signed_out'));
  });

  it.each([400, 401, 404, 409, 499])('a quota of 0 under %i is in no row', (status) => {
    for (const word of ['PERMISSION_DENIED', 'RESOURCE_EXHAUSTED']) {
      expect(errorOf(google(status, word, noQuota()))).toEqual(UNREADABLE);
    }
  });

  it.each([403, 429])(
    'a quota of 0 under %i counts only when the body repeats the status',
    (status) => {
      for (const code of [status + 1, String(status), undefined]) {
        for (const word of ['PERMISSION_DENIED', 'RESOURCE_EXHAUSTED']) {
          expect(errorOf(google(status, word, { ...noQuota(), code }))).toEqual(UNREADABLE);
        }
      }
    },
  );

  it('a 403 RESOURCE_EXHAUSTED without the 0 and OUT_OF_RANGE are in no row', () => {
    expect(errorOf(google(403, 'RESOURCE_EXHAUSTED'))).toEqual(UNREADABLE);
    expect(errorOf(google(400, 'OUT_OF_RANGE'))).toEqual(UNREADABLE);
  });

  it.each([
    ['0', null],
    ['00', null],
    ['01', 1000],
    ['60', 60_000],
    ['86400', 86_400_000],
    ['86401', null],
    ['99999999999999999999', null],
    ['-1', null],
    ['1.5', null],
    ['1e3', null],
    ['', null],
    [' 60', null],
    ['Fri, 25 Dec 2026 10:00:00 GMT', null],
  ])('waits after retry-after %j: %j', (value, wait) => {
    const r = google(429, 'RESOURCE_EXHAUSTED', {}, { 'retry-after': value });
    expect(errorOf(r)).toEqual(is('later', 'rate', wait));
  });

  it('takes a wait from no other row', () => {
    const headers = { 'retry-after': '60' };
    expect(errorOf(google(403, 'PERMISSION_DENIED', {}, headers))?.retryAfterMs).toBeNull();
    expect(errorOf(google(404, 'NOT_FOUND', {}, headers))?.retryAfterMs).toBeNull();
    expect(errorOf(google(400, 'INVALID_ARGUMENT', {}, headers))?.retryAfterMs).toBeNull();
    expect(errorOf(google(401, 'UNAUTHENTICATED', {}, headers))?.retryAfterMs).toBeNull();
  });

  it('compares the word as it stands', () => {
    for (const word of ['NOT_FOUND ', ' NOT_FOUND', 'NOT_FOUND\n', 'not_found']) {
      expect(errorOf(google(404, word))).toEqual(UNREADABLE);
    }
  });

  it.each([
    ['details that is one object', { details: { metadata: { quota_limit_value: '0' } } }],
    ['the member directly on the detail', { details: [{ quota_limit_value: '0' }] }],
  ])('%s is no quota of 0', (_name, extra) => {
    expect(errorOf(google(429, 'RESOURCE_EXHAUSTED', extra))).toEqual(is('later', 'rate'));
    expect(errorOf(google(403, 'PERMISSION_DENIED', extra))).toEqual(is('refused', 'no_right'));
  });

  it('the table is closed: no other pair of a 4xx and a word is more than unclear', () => {
    const rpc = [
      'OK',
      'CANCELLED',
      'UNKNOWN',
      'INVALID_ARGUMENT',
      'DEADLINE_EXCEEDED',
      'NOT_FOUND',
      'ALREADY_EXISTS',
      'PERMISSION_DENIED',
      'RESOURCE_EXHAUSTED',
      'FAILED_PRECONDITION',
      'ABORTED',
      'OUT_OF_RANGE',
      'UNIMPLEMENTED',
      'INTERNAL',
      'UNAVAILABLE',
      'DATA_LOSS',
      'UNAUTHENTICATED',
      'DELETED',
      'UNAUTHORIZED',
      'CUSTOMER_WORDS',
    ];
    const believed: Record<string, WireError> = {};
    for (let status = 400; status <= 499; status += 1) {
      for (const word of rpc) {
        const error = errorOf(google(status, word, {}, { 'retry-after': '60' }));
        expect(error).not.toBeNull();
        if (error && error.class !== 'unclear') believed[`${status} ${word}`] = error;
      }
    }
    expect(believed).toStrictEqual({
      '400 FAILED_PRECONDITION': is('refused', 'invalid'),
      '400 INVALID_ARGUMENT': is('refused', 'invalid'),
      '401 UNAUTHENTICATED': is('sign_in', 'signed_out'),
      '403 PERMISSION_DENIED': is('refused', 'no_right'),
      '404 NOT_FOUND': is('not_found', 'gone'),
      '429 RESOURCE_EXHAUSTED': is('later', 'rate', 60_000),
    });
  });
});

describe('the rules', () => {
  it.each([100, 101, 199, 300, 302, 304, 399, 408, 500, 503, 599, 0, 600])(
    '%i is unknown whatever its body says',
    (status) => {
      for (const body of ['', '<html>', '{}', { error: { code: status, status: 'UNAVAILABLE' } }]) {
        expect(errorOf(answer(status, body))).toEqual(UNKNOWN);
      }
      for (const word of WORDS) {
        expect(errorOf(google(status, word, noQuota()))).toEqual(UNKNOWN);
      }
    },
  );

  it('every status from 500 to 599 with every word of the table is unknown', () => {
    for (let status = 500; status <= 599; status += 1) {
      for (const word of WORDS) expect(errorOf(google(status, word))).toEqual(UNKNOWN);
    }
  });

  it.each([200])('%i without a member error is a success', (status) => {
    expect(errorOf(answer(status, {}))).toBeNull();
    expect(errorOf(answer(status, { name: 'x' }))).toBeNull();
  });

  describe.each([201, 202, 204, 206, 299])('another 2xx, %i, is unknown', (status) => {
    it.each([
      ['an empty object', {}],
      ['a member', { name: 'x' }],
      ['a member error', { error: { code: status, status: 'NOT_FOUND' } }],
      ['a page of HTML', '<html></html>'],
    ])('with %s', (_name, body) => {
      expect(errorOf(answer(status, body))).toEqual(UNKNOWN);
    });
  });

  it.each([
    { error: { code: 404, status: 'NOT_FOUND' } },
    { error: null },
    { name: 'x', error: '' },
  ])('2xx with a member error %j is unknown', (body) => {
    expect(errorOf(answer(200, body))).toEqual(UNKNOWN);
  });

  it.each(['', 'null', '[]', '1', '"ok"', '<html></html>', '{"name":', '[{}]'])(
    '2xx with no JSON object (%j) is unreadable',
    (body) => {
      expect(errorOf(answer(200, body))).toEqual(UNREADABLE);
    },
  );

  it('2xx whose body is no UTF-8 is unreadable', () => {
    expect(errorOf({ status: 200, headers: {}, body: new Uint8Array([0xff, 0xfe]) })).toEqual(
      UNREADABLE,
    );
  });

  const rows: [number, string][] = [
    [400, 'INVALID_ARGUMENT'],
    [401, 'UNAUTHENTICATED'],
    [403, 'PERMISSION_DENIED'],
    [404, 'NOT_FOUND'],
    [409, 'ABORTED'],
    [429, 'RESOURCE_EXHAUSTED'],
  ];
  it.each(rows)('%i is not believed by its status alone (%s)', (status, word) => {
    const bodies = [
      '',
      '<!DOCTYPE html><title>Error</title>',
      {},
      [],
      { error: 'blocked' },
      { error: null },
      { error: [] },
      { error: { status: word } },
      { error: { code: status } },
      { error: { code: status + 1, status: word } },
      { error: { code: String(status), status: word } },
      { error: { code: status, status: 'UNKNOWN' } },
      { error: { code: status, status: word.toLowerCase() } },
      { error: { code: status, status: [word] } },
      { code: status, status: word },
    ];
    for (const body of bodies) {
      expect(errorOf(answer(status, body, { 'retry-after': '1' }))).toEqual(UNREADABLE);
    }
  });

  it('the word of one row under the status of another is unreadable', () => {
    for (const [status] of rows) {
      for (const word of WORDS) {
        const isRow = rows.some(([s, w]) => s === status && w === word);
        const alsoFailed = status === 400 && word === 'FAILED_PRECONDITION';
        if (!isRow && !alsoFailed) expect(errorOf(google(status, word))).toEqual(UNREADABLE);
      }
    }
  });

  it.each(['ABORTED', 'ALREADY_EXISTS'])('409 %s and 499 are unreadable', (word) => {
    expect(errorOf(google(409, word))).toEqual(UNREADABLE);
    expect(errorOf(google(499, 'CANCELLED'))).toEqual(UNREADABLE);
  });
});

describe('readAnswer', () => {
  const read = (json: unknown) => (json as { name?: string }).name ?? null;

  it('gives the value of a success', () => {
    expect(readAnswer(answer(200, { name: 'n' }), read)).toEqual({ ok: true, value: 'n' });
  });

  it('keeps values that are false or empty', () => {
    expect(readAnswer(answer(200, {}), () => 0)).toEqual({ ok: true, value: 0 });
    expect(readAnswer(answer(200, {}), () => '')).toEqual({ ok: true, value: '' });
  });

  it('is unreadable when the reader finds nothing', () => {
    expect(readAnswer(answer(200, {}), read)).toEqual(failed('unclear', 'unreadable'));
  });

  it('asks errorOf first and never the reader', () => {
    const never = () => {
      throw new Error('was asked');
    };
    expect(readAnswer(google(403, 'PERMISSION_DENIED'), never)).toEqual(
      failed('refused', 'no_right'),
    );
    expect(readAnswer(answer(503, { name: 'n' }), never)).toEqual(failed('unclear', 'unknown'));
  });

  it.each([
    ['400 with a good body', answer(400, { name: 'n' })],
    ['404 with a good body', answer(404, { name: 'n' })],
    ['409 with a good body', answer(409, { name: 'n' })],
    ['429 with a good body', answer(429, { name: 'n' })],
    ['404 NOT_FOUND', google(404, 'NOT_FOUND')],
    ['200 with a good body and a member error', answer(200, { name: 'n', error: {} })],
  ])('never asks the reader for %s', (_name, r) => {
    const takes = vi.fn(() => 'n');
    const error = errorOf(r);
    expect(error).not.toBeNull();
    expect(readAnswer(r, takes)).toStrictEqual({ ok: false, error });
    expect(takes).not.toHaveBeenCalled();
  });

  it('failed takes a wait and has none by itself', () => {
    expect(failed('later', 'rate', 5)).toEqual({ ok: false, error: is('later', 'rate', 5) });
    expect(failed('refused', 'rejected').error.retryAfterMs).toBeNull();
  });
});

describe('every answer', () => {
  const statuses = fc.oneof(
    fc.constantFrom(200, 400, 401, 403, 404, 409, 429, 500),
    fc.integer({ min: 0, max: 700 }),
  );
  const word = fc.oneof(fc.constantFrom(...WORDS), fc.string(), fc.constant(undefined));
  const shaped = (status: number) =>
    fc
      .record({
        error: fc.oneof(
          fc.record({
            code: fc.oneof(fc.constant(status), fc.integer(), fc.string()),
            status: word,
            message: fc.string(),
            details: fc.oneof(fc.jsonValue(), fc.constant(noQuota().details)),
          }),
          fc.jsonValue(),
        ),
      })
      .map((value) => bytes(JSON.stringify(value)));
  const generated = statuses.chain((status) =>
    fc.record({
      status: fc.constant(status),
      headers: fc.dictionary(fc.constantFrom('retry-after', 'x'), fc.string()),
      body: fc.oneof(shaped(status), fc.uint8Array(), fc.json().map(bytes)),
    }),
  );

  it('never throws and gives a code of CODES (2000 generated answers)', async () => {
    let count = 0;
    await fc.assert(
      fc.property(generated, (r) => {
        count += 1;
        const error = errorOf(r);
        if (error === null) expect(r.status).toBe(200);
        else {
          expect(CODES).toContain(error.code);
          expect(Object.keys(error).sort()).toEqual(['class', 'code', 'retryAfterMs']);
        }
      }),
      { seed: 20261225, numRuns: 2000 },
    );
    expect(count).toBe(2000);
  });

  it('holds nothing of Google or the customer', () => {
    const planted = [
      'ya29.PLANTED-TOKEN',
      'https://example.test/upload?sig=PLANTED-SIGNATURE',
      'PLANTED customer words',
    ];
    const text = planted.join(' ');
    const headers = { 'retry-after': text, location: text, authorization: text };
    const extra = {
      message: text,
      details: [{ reason: text, metadata: { quota_limit_value: text, url: text } }],
    };
    const answers = [200, 302, 400, 401, 403, 404, 409, 429, 503].flatMap((status) => [
      ...[...WORDS, text].map((w) => google(status, w, extra, headers)),
      answer(status, text, headers),
    ]);
    answers.push(google(429, 'RESOURCE_EXHAUSTED', { ...extra, ...noQuota() }, headers));
    for (const r of answers) {
      const found = JSON.stringify([errorOf(r), readAnswer(r, () => null)]);
      expect(found).not.toMatch(/PLANTED/i);
    }
  });
});

describe('CODES', () => {
  it.each([...CODES])('%s has the form of the contract', (code) => {
    expect(code).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  });

  it('holds each code once', () => {
    expect(new Set(CODES).size).toBe(CODES.length);
  });

  it('is the closed list', () => {
    expect([...CODES].sort()).toEqual(
      [
        'unknown',
        'unreadable',
        'not_approved',
        'signed_out',
        'no_right',
        'gone',
        'rate',
        'invalid',
        'place_gone',
        'rejected',
        'not_verified',
      ].sort(),
    );
  });
});

describe('an answer that is missing or no object', () => {
  const account = {
    externalId: 'locations/71',
    parentExternalId: 'accounts/72',
    facts: { paying: null, textMax: null, perDay: null, postedToday: null, options: {} },
  } as unknown as Parameters<NonNullable<typeof wire.remove>>[0];
  const plan = { account, externalId: null } as unknown as Parameters<typeof wire.readPublish>[1];
  const nothing = {} as Parameters<typeof wire.readLook>[2];
  const sent = wire.remove?.(account, 'accounts/72/locations/71/localPosts/73');

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 5],
    ['a text', '200'],
    ['a list', []],
  ])('is unclear and throws nothing: %s', (_name, value) => {
    const r = value as unknown as WireResponse;
    expect(errorOf(r)).toEqual(UNREADABLE);
    expect(errorOf(r, sent)).toEqual(UNREADABLE);
    for (const said of [
      wire.readPublish(r, plan, nothing),
      wire.readLook(r, plan, nothing, null),
      wire.readAccounts(r, null),
      wire.readFacts?.(r, account),
    ]) {
      expect(said).toEqual({ ok: false, error: UNREADABLE });
    }
  });
});

describe('a GET or POST at an address the wire does not ask', () => {
  const ask = (method: string, url: unknown) =>
    ({ method, url, headers: {}, secrets: [] }) as unknown as Parameters<typeof errorOf>[1];
  const gone = google(404, 'NOT_FOUND');
  const place = {
    externalId: 'locations/71',
    parentExternalId: 'accounts/72',
  } as unknown as Parameters<NonNullable<typeof wire.facts>>[0];

  it.each([
    'https://example.com/v4/accounts/72/locations/71/localPosts',
    'https://mybusiness.googleapis.com/v4/accounts/72/locations/71',
    'https://mybusiness.googleapis.com/v1/accounts',
    'https://mybusinessaccountmanagement.googleapis.com/v1/accounts/72',
    'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/-/locations',
    'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/72/locations/71',
    undefined,
  ])('is never done and never gone: %s', (url) => {
    for (const method of ['GET', 'POST']) {
      expect(errorOf(answer(200, {}), ask(method, url))).toEqual(UNREADABLE);
      expect(errorOf(gone, ask(method, url))).toEqual(UNREADABLE);
    }
  });

  it('is so for a POST at a list that is only read', () => {
    const url = 'https://mybusinessaccountmanagement.googleapis.com/v1/accounts';
    expect(errorOf(answer(200, {}), ask('POST', url))).toEqual(UNREADABLE);
  });

  it('is not so for any request the wire writes', () => {
    const next = JSON.stringify({ open: ['accounts/72'], places: 't', accounts: null });
    for (const request of [
      wire.accounts(null),
      wire.accounts(next),
      wire.facts?.(place),
      wire.look({ account: place, externalId: null } as never, {} as never, 'n2'),
      wire.look(
        { account: place, externalId: 'accounts/72/locations/71/localPosts/73' } as never,
        {} as never,
        null,
      ),
    ]) {
      expect(errorOf(answer(200, {}), request)).toBeNull();
      expect(errorOf(gone, request)?.class).toBe('not_found');
    }
  });
});
