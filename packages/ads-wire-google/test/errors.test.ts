// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_REASONS,
  cleanText,
  decidingViolation,
  ERROR_CLASSES,
  errorOf,
  failuresOf,
  TOO_NEW_REASON,
  unknownError,
  violationsOf,
} from '../src/errors.ts';
import type { WireResponse } from '../src/wire.ts';
import { fixturesOf, responseOf } from './fixtures.ts';

const FAILURE = 'type.googleapis.com/google.ads.googleads.v26.errors.GoogleAdsFailure';
const BAD_REQUEST = 'type.googleapis.com/google.rpc.BadRequest';

function response(status: number, body: unknown, headers = {}): WireResponse {
  return { status, headers, body: new TextEncoder().encode(JSON.stringify(body)) };
}
/** An answer whose errors have the codes, each as `group.CODE`. */
function failed(status: number, ...codes: string[]): WireResponse {
  const errors = codes.map((code) => {
    const [group = '', name] = code.split('.');
    return { errorCode: { [group]: name }, message: code };
  });
  return response(status, { error: { details: [{ '@type': FAILURE, errors }] } });
}

describe('errorOf', () => {
  const fixtures = fixturesOf('errors');

  it('has all fixtures', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(76);
  });

  it.each(fixtures.map((f) => [f.file, f] as const))('%s', (_file, f) => {
    expect({ ok: false, error: errorOf(responseOf(f)) }).toEqual(f.answer);
  });

  it('has a class for each code of a full manager account (C17)', () => {
    for (const code of ['TOO_MANY_ACCOUNTS', 'TOO_MANY_ACCOUNTS_AT_MANAGER']) {
      expect(errorOf(failed(400, `managerLinkError.${code}`))).toMatchObject({
        class: 'quota',
        code: `managerLinkError.${code}`,
        outcome: 'not_applied',
      });
    }
  });

  it('gives each row of the table its class', () => {
    for (const [group, code, wanted] of ERROR_CLASSES) {
      const name = `${group === '*' ? 'someError' : group}.${code === '*' ? 'SOME_CODE' : code}`;
      const error = errorOf(failed(400, name));
      expect([error.class, error.code], name).toEqual([wanted, name]);
    }
  });

  it.each([
    [400, 'invalid'],
    [401, 'auth'],
    [403, 'permission'],
    [404, 'notFound'],
    [408, 'transient'],
    [409, 'conflict'],
    [413, 'invalid'],
    [429, 'rate'],
    [499, 'transient'],
    [500, 'transient'],
    [504, 'transient'],
    [100, 'unknown'],
    [304, 'unknown'],
    [418, 'unknown'],
    [600, 'unknown'],
  ])('a status %s without a known code is %s', (status, wanted) => {
    const outcome = ['transient', 'unknown'].includes(wanted) ? 'unknown' : 'not_applied';
    const plain = errorOf({ status, headers: {}, body: new Uint8Array() });
    expect(plain).toMatchObject({ class: wanted, code: `http_${status}`, message: '', outcome });
    expect(errorOf(failed(status, 'newError.NEW'))).toMatchObject({ class: wanted, outcome });
  });

  it('a status that leaves the outcome open wins over the code', () => {
    for (const status of [302, 499, 500, 503]) {
      const error = errorOf(failed(status, 'campaignError.DUPLICATE_CAMPAIGN_NAME'));
      expect(error).toMatchObject({
        code: 'campaignError.DUPLICATE_CAMPAIGN_NAME',
        outcome: 'unknown',
      });
    }
  });

  it('one error decides: the first that is not invalid, else the first', () => {
    const codes = ['fieldError.REQUIRED', 'internalError.INTERNAL_ERROR', 'idError.NOT_FOUND'];
    expect(errorOf(failed(400, ...codes))).toMatchObject({
      class: 'transient',
      code: codes[1],
      message: codes[1],
    });
    expect(errorOf(failed(400, 'fieldError.REQUIRED', 'rangeError.TOO_LOW')).code).toBe(
      'fieldError.REQUIRED',
    );
  });

  it('reads waiting times', () => {
    const waiting = (retryDelay: unknown, header?: string) =>
      errorOf(
        response(
          429,
          {
            error: {
              details: [
                { '@type': FAILURE, errors: [{ details: { quotaErrorDetails: { retryDelay } } }] },
              ],
            },
          },
          header === undefined ? {} : { 'retry-after': header },
        ),
      ).retryAfterMs;
    expect(waiting('30s')).toBe(30_000);
    expect(waiting('2.0010001s', '60')).toBe(2_002);
    expect(waiting('0s', '60')).toBe(0);
    expect(waiting(undefined, ' 60 ')).toBe(60_000);
    for (const wrong of ['-1s', '30', 's', '1e3s', 30, null, '9999999999s']) {
      expect(waiting(wrong), String(wrong)).toBeNull();
    }
    for (const wrong of ['', '-1', '1.5', 'Mon, 21 Dec 2026 15:00:00 GMT']) {
      expect(waiting(undefined, wrong), wrong).toBeNull();
    }
  });

  it('reads any body without throwing, in short time', () => {
    const deep = `${'{"error":'.repeat(100_000)}1${'}'.repeat(100_000)}`;
    const odd: unknown[] = [null, 1, 'x', [], {}, [null], { errors: 1 }, { __proto__: null }];
    const values = odd.flatMap((value) => [
      { error: value },
      { error: { details: value, message: [value], status: [value] } },
      { error: { details: [{ '@type': FAILURE, errors: value }] } },
      { error: { details: [{ '@type': FAILURE, errors: [{ errorCode: value }] }] } },
      {
        error: {
          details: [
            { '@type': FAILURE, errors: [{ location: value, details: value, message: value }] },
            { '@type': FAILURE, errors: [{ location: { fieldPathElements: value } }] },
          ],
        },
      },
    ]);
    const bodies = values.map((value) => JSON.stringify(value));
    bodies.push(deep, '{"error":{"__proto__":{"message":"x"},"constructor":1}}');
    for (const body of bodies) {
      const got = errorOf({ status: 400, headers: {}, body: new TextEncoder().encode(body) });
      expect(got, body.slice(0, 100)).toMatchObject({ class: 'invalid', code: 'http_400' });
      expect(got.field).toBeNull();
    }
  });

  it('never gives on what was sent, nor a token', () => {
    const errors = [
      {
        errorCode: { [`Bearer ya29.invented${'g'.repeat(200)}`]: 'x'.repeat(200) },
        message: 'Bearer ya29.invented',
        trigger: { stringValue: 'jane@example.com' },
        location: { fieldPathElements: [{ fieldName: 'access_token=invented', index: 1 }, {}] },
        details: { policyViolationDetails: { key: { violatingText: 'jane@example.com' } } },
      },
    ];
    const error = errorOf(response(400, { error: { details: [{ '@type': FAILURE, errors }] } }));
    expect(JSON.stringify(error)).not.toMatch(/ya29|invented|jane|Bearer|access_token/);
    expect(error.code.length).toBeLessThanOrEqual(100);
  });
});

describe('field violations of Data Manager', () => {
  const refused = (status: number, ...violations: unknown[]) =>
    response(status, {
      error: {
        message: 'There was a problem with the request.',
        details: [
          { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'INVALID_ARGUMENT' },
          { '@type': BAD_REQUEST, fieldViolations: violations },
        ],
      },
    });
  const wrong = { field: 'events.events[0].currency', description: 'Wrong.', reason: 'WRONG' };
  const tooNew = { field: 'destinations[0]', description: 'New.', reason: TOO_NEW_REASON };

  it('gives a conversion that is too new six hours, whatever the status (C15)', () => {
    for (const status of [400, 412, 429, 503]) {
      for (const answer of [refused(status, tooNew), refused(status, wrong, tooNew)]) {
        expect(errorOf(answer), `${status}`).toEqual({
          class: 'rate',
          code: TOO_NEW_REASON,
          message: 'New.',
          retryAfterMs: 21_600_000,
          field: 'destinations[0]',
          outcome: 'not_applied',
        });
      }
    }
  });

  it('is `permission` where a person must act in the account, whatever the status (C16)', () => {
    for (const reason of ACCOUNT_REASONS) {
      for (const status of [400, 403, 429, 503]) {
        const error = { class: 'permission', code: reason, outcome: 'not_applied' };
        expect(errorOf(refused(status, { reason })), reason).toMatchObject(error);
        expect(errorOf(refused(status, wrong, { reason })), reason).toMatchObject(error);
        const alone = { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason };
        expect(errorOf(response(status, { error: { details: [alone] } }))).toMatchObject(error);
      }
    }
    expect(
      decidingViolation(violationsOf(refused(400, { reason: 'NOT_ALLOWLISTED' }, tooNew))),
    ).toMatchObject({ code: TOO_NEW_REASON });
  });

  it('gives each one, in order, filled in from the whole answer', () => {
    expect(violationsOf(refused(400, wrong, {}, tooNew))).toMatchObject([
      { class: 'invalid', code: 'WRONG', message: 'Wrong.', field: wrong.field },
      {
        class: 'invalid',
        code: 'INVALID_ARGUMENT',
        message: 'There was a problem with the request.',
        field: null,
      },
      { class: 'rate', code: TOO_NEW_REASON },
    ]);
    expect(decidingViolation([])).toBeUndefined();
    for (const status of [400, 503]) {
      expect(violationsOf(response(status, {}))).toEqual([]);
      expect(violationsOf({ status, headers: {}, body: new Uint8Array([255]) })).toEqual([]);
    }
  });
});

describe('entries that say nothing', () => {
  const about = { message: 'Wrong.' };
  const nothing = [{}, { other: 1 }, { message: null, errorCode: null, field: null }];
  const answer = (type: string, list: unknown[]) =>
    response(400, {
      error: {
        message: 'All.',
        details: [
          { '@type': type, ...{ [type === FAILURE ? 'errors' : 'fieldViolations']: list } },
        ],
      },
    });

  it('stand once among the violations, where the first of them is', () => {
    const wrong = { reason: 'WRONG', field: 'events[0]' };
    const got = violationsOf(answer(BAD_REQUEST, [wrong, ...nothing, wrong, ...nothing]));
    expect(got.map(({ code, field }) => [code, field])).toEqual([
      ['WRONG', 'events[0]'],
      ['http_400', null],
      ['WRONG', 'events[0]'],
    ]);
  });

  it('each stand for themselves in a partial failure', () => {
    const errors = [...nothing, about, ...nothing];
    const got = failuresOf({ code: 3, message: 'All.', details: [{ '@type': FAILURE, errors }] });
    expect(got.map(({ index, error }) => [index, error.code, error.message])).toEqual([
      ...nothing.map(() => [null, 'grpc_3', 'All.']),
      [null, 'grpc_3', 'Wrong.'],
      ...nothing.map(() => [null, 'grpc_3', 'All.']),
    ]);
  });

  it('do not hide an error behind them, in one list or in several', () => {
    const last = { errorCode: { internalError: 'INTERNAL_ERROR' } };
    const wanted = { code: 'internalError.INTERNAL_ERROR', class: 'transient', outcome: 'unknown' };
    expect(errorOf(answer(FAILURE, [...nothing, 'x', last]))).toMatchObject(wanted);
    const details = [[{}], [], 7, [last]].map((errors) => ({ '@type': FAILURE, errors }));
    expect(errorOf(response(400, { error: { details } }))).toMatchObject(wanted);
    expect(failuresOf({ code: 3, details })).toHaveLength(2);
  });

  it('are found in any number of lists', () => {
    // More than a call takes arguments.
    const details = Array(300_000).fill({ '@type': FAILURE, errors: [{}] });
    expect(failuresOf({ code: 3, details })).toHaveLength(300_000);
  });
});

describe('failuresOf', () => {
  const partial = (errors: unknown, code: unknown = 3) => ({
    code,
    message: 'Request contains an invalid argument.',
    details: [{ '@type': FAILURE, errors }],
  });
  const at = (
    elements: unknown[],
    group = 'criterionError',
    code = 'KEYWORD_HAS_INVALID_CHARS',
  ) => ({
    errorCode: { [group]: code },
    message: 'Wrong.',
    location: { fieldPathElements: elements },
  });

  it('is empty without a partial failure', () => {
    expect([failuresOf(undefined), failuresOf(null)]).toEqual([[], []]);
  });

  it('gives each error with the place of its operation', () => {
    const errors = [
      at([{ fieldName: 'operations', index: 1 }, { fieldName: 'create' }]),
      at([{ fieldName: 'mutateOperations', index: 0 }], 'campaignError', 'DUPLICATE_CAMPAIGN_NAME'),
      at([{ fieldName: 'mutate_operations', index: 7 }], 'internalError', 'TRANSIENT_ERROR'),
      at([{ fieldName: 'partial_failure' }, { fieldName: 'operations', index: 2 }]),
      { errorCode: { quotaError: 'RESOURCE_EXHAUSTED' }, message: 'Wrong.' },
    ];
    const got = failuresOf(partial(errors));
    expect(got.map(({ index, error }) => [index, error.class, error.outcome])).toEqual([
      [1, 'invalid', 'not_applied'],
      [0, 'conflict', 'not_applied'],
      [7, 'transient', 'unknown'],
      [null, 'invalid', 'not_applied'],
      [null, 'quota', 'not_applied'],
    ]);
    expect(got[0]?.error).toEqual({
      class: 'invalid',
      code: 'criterionError.KEYWORD_HAS_INVALID_CHARS',
      message: 'Wrong.',
      retryAfterMs: null,
      field: 'operations[1].create',
      outcome: 'not_applied',
    });
  });

  it.each([-1, 1.5, '1', null, 2 ** 53])('takes no index %s', (index) => {
    expect(failuresOf(partial([at([{ fieldName: 'operations', index }])]))[0]?.index).toBeNull();
  });

  it('never hides a failure it cannot read', () => {
    const message = 'Request contains an invalid argument.';
    expect(failuresOf(partial([]))).toMatchObject([
      { index: null, error: { class: 'invalid', code: 'grpc_3', message } },
    ]);
    expect(failuresOf(partial([], 13))).toMatchObject([{ error: { class: 'transient' } }]);
    // `Number()` of the last one throws.
    const codes = [99, -1, 1.5, '3', [3], { toString: 1, valueOf: 1 }];
    for (const odd of ['x', 1, true, [], {}, ...codes.map((code) => ({ code }))]) {
      const [failure, ...more] = failuresOf(odd);
      expect(failure).toMatchObject({ index: null, error: { class: 'unknown' } });
      expect(more).toEqual([]);
    }
  });
});

describe('many errors under one long message', () => {
  it('are read in short time', () => {
    const message = 'a '.repeat(10_000);
    const errors = Array.from({ length: 20_000 }, () => ({}));
    const start = performance.now();
    const got = failuresOf({ code: 3, message, details: [{ '@type': FAILURE, errors }] });
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(got).toHaveLength(20_000);
    expect(got.at(-1)?.error).toMatchObject({ code: 'grpc_3', message: message.slice(0, 999) });
  });
});

describe('unknownError', () => {
  it('leaves the outcome open', () => {
    expect(unknownError('No\nid.')).toEqual({
      class: 'unknown',
      code: 'unreadable_answer',
      message: 'No id.',
      retryAfterMs: null,
      field: null,
      outcome: 'unknown',
    });
  });
});

describe('cleanText', () => {
  it.each([
    ['a Bearer ya29.invented b', 'a b'],
    ['a bearer: "opaque" b', 'a " b'],
    ['a ya29.invented, b', 'a , b'],
    ['a 1//invented b', 'a b'],
    ['a 1%2F%2Finvented b', 'a b'],
    ['https://example.com/?access_token=opaque&b=1', 'https://example.com/? &b=1'],
    ['{"access_token": "opaque"}', '{" "}'],
    ['access_token=Bearer opaque b', 'b'],
    ['ya29.inven\u0000ted b', 'b'],
    ['yaBearer invented 29.x', 'ya 29.x'],
  ])('cuts the token out of %j', (text, wanted) => {
    expect(cleanText(text, 1_000)).toBe(wanted);
  });

  it('gives one line of well-formed text within the length', () => {
    expect(cleanText(' a\r\n\tb\u2028c\u0007d \uD800e ', 99)).toBe('a b cd e');
    expect(cleanText('ab\u{1F600}', 3)).toBe('ab');
    expect(cleanText('ab cd', 3)).toBe('ab');
  });

  it('is quick on a huge text', () => {
    for (const part of [' ', 'Bearer ', 'access_token ', '1/', ':', '\u0000']) {
      const text = part.repeat(4_000_000 / part.length);
      const start = performance.now();
      cleanText(text, 1_000);
      expect(performance.now() - start, JSON.stringify(part)).toBeLessThan(200);
    }
  });
});
