// @vitest-environment node
// Q41.1008: each error answer in its class, nothing thrown and nothing quoted.
import { describe, expect, it } from 'vitest';
import { createdId, parsing, readError, unreadable } from '../src/errors.ts';
import type { WireError, WireResponse } from '../src/wire.ts';
import { BASE_CONTEXT as ctx } from './fixtures.ts';
import { mulberry32 } from './random.ts';

type Headers = WireResponse['headers'];
const answer = (status: number, body: unknown = '', headers: Headers = {}): WireResponse => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, headers, body: new TextEncoder().encode(text) };
};
const readAny = parsing<null, string>([200], () => ({ ok: true, value: 'read' }));
const errorOf = (response: WireResponse): WireError => {
  const parsed = readAny(ctx, null, response);
  if (parsed.ok) throw new Error('was ok');
  return parsed.error;
};

/** 14 hours after `ctx.now` it is midnight UTC. */
const MIDNIGHT = 50_400_000;
const NO_LEADS = "The member doesn't have lead access permission.";
type Row = [status: number, body: unknown, kind: WireError['class'], code: string];

describe('a status', () => {
  it.each<Row>([
    [400, { code: 'VERSION_MISSING', serviceErrorCode: 7 }, 'invalid', 'VERSION_MISSING'],
    [400, { serviceErrorCode: 10007 }, 'invalid', '10007'],
    [401, { message: 'Empty oauth2_access_token', serviceErrorCode: 401 }, 'auth', '401'],
    [401, { message: 'Malformed requests' }, 'auth', '401'],
    [401, { message: 'Member is not authorized to create it', code: 'A' }, 'permission', 'A'],
    [401, { message: NO_LEADS }, 'permission', '401'],
    [402, {}, 'invalid', '402'],
    [403, { code: 'NO_PERMISSION_ON_ENTITY' }, 'permission', 'NO_PERMISSION_ON_ENTITY'],
    [404, { message: 'Not Found.' }, 'notFound', '404'],
    [401, { message: 'Member is not\r\nauthorized' }, 'permission', '401'],
    [401, { message: 'No lead access\u0000 permission' }, 'permission', '401'],
    [408, { code: 'TIMEOUT' }, 'transient', 'TIMEOUT'],
    // After a timeout nothing is certain, whatever the text says.
    [408, { message: 'BILLING_HOLD', code: 'BILLING_HOLD' }, 'transient', 'BILLING_HOLD'],
    [409, { code: 'CONFLICT' }, 'conflict', 'CONFLICT'],
    [412, { code: 'PRECONDITION_FAILED' }, 'invalid', 'PRECONDITION_FAILED'],
    [413, { code: 'REQUEST_ENTITY_TOO_LARGE' }, 'invalid', 'REQUEST_ENTITY_TOO_LARGE'],
    [414, {}, 'invalid', '414'],
    [422, { message: 'x' }, 'invalid', '422'],
    [426, { code: 'NONEXISTENT_VERSION' }, 'invalid', '426'],
    [429, { message: 'Resource level throttle limit is reached.' }, 'rate', '429'],
    [429, { message: 'The DAY limit is reached.' }, 'quota', '429'],
    [429, { message: 'Your daily limit is reached.' }, 'quota', '429'],
    [429, { message: 'Your daily\nlimit is reached.' }, 'quota', '429'],
    [429, { message: 'The limit of the holidays.' }, 'rate', '429'],
    [400, { code: 'ACCOUNT_BILLING_HOLD' }, 'billing', 'BILLING_HOLD'],
    [401, { message: 'BILLING_HOLD' }, 'billing', 'BILLING_HOLD'],
    [403, { message: `${'x'.repeat(2_000)} BILLING_HOLD` }, 'billing', 'BILLING_HOLD'],
    [429, { message: 'daily BILLING_HOLD' }, 'billing', 'BILLING_HOLD'],
    [500, { message: 'BILLING_HOLD' }, 'transient', '500'],
    [501, {}, 'transient', '501'],
    [503, { code: 'X' }, 'transient', 'X'],
    [504, {}, 'transient', '504'],
    [599, {}, 'transient', '599'],
    // An empty body keeps the class of its status.
    [400, '', 'invalid', '400'],
    [401, '', 'auth', '401'],
    [403, '', 'permission', '403'],
    [404, '', 'notFound', '404'],
    [408, '', 'transient', '408'],
    [409, '', 'conflict', '409'],
    [412, '', 'invalid', '412'],
    [413, '', 'invalid', '413'],
    [426, '', 'invalid', '426'],
    [429, '', 'rate', '429'],
    [500, '', 'transient', '500'],
    [503, '', 'transient', '503'],
    // JSON without the members of an error does too; a body that is no JSON does not.
    [403, [], 'permission', '403'],
    [403, 'null', 'permission', '403'],
    [403, { message: {}, code: [], serviceErrorCode: null }, 'permission', '403'],
    [400, '<html>Bad Request</html>', 'unknown', 'unreadable'],
    [503, 'upstream error', 'unknown', 'unreadable'],
    // Statuses that no request here can have.
    [100, {}, 'unknown', 'unreadable'],
    [201, {}, 'unknown', 'unreadable'],
    [204, '', 'unknown', 'unreadable'],
    [302, '', 'unknown', 'unreadable'],
    [600, {}, 'unknown', 'unreadable'],
    [Number.NaN, {}, 'unknown', 'unreadable'],
  ])('%s with %j is %s, %s', (status, body, kind, code) => {
    const error = errorOf(answer(status, body));
    const applied = kind === 'transient' || kind === 'unknown' ? 'unknown' : 'not_applied';
    expect(error).toMatchObject({ class: kind, code, field: null, outcome: applied });
    expect(error.retryAfterMs).toBe(kind === 'quota' ? MIDNIGHT : null);
    expect(error.message).not.toBe('');
  });
});

describe('the members of an error', () => {
  it('cleans and cuts the texts, never inside a pair', () => {
    const message = `a\u0000b\r\n\u0085\ud83dc${'x'.repeat(995)}🏠🏠`;
    const error = errorOf(answer(400, { message, code: `${'k'.repeat(99)}🏠` }));
    expect(error.message).toBe(`ab\ufffdc${'x'.repeat(995)}`);
    expect(error.code).toBe('k'.repeat(99));
    expect(errorOf(answer(400, { message: 'y'.repeat(1_001) })).message).toHaveLength(1_000);
    expect(errorOf(answer(400, { code: '\n', serviceErrorCode: 5 })).code).toBe('5');
    expect(errorOf(answer(400, '{"serviceErrorCode":6755260984438374400}')).code).toBe(
      '6755260984438374400',
    );
  });

  const path = (inputPath: object) => ({ input: { inputPath } });
  it.each<[object, string | null]>([
    [{ inputErrors: [path({ fieldPath: '/a' }), path({ fieldPath: '/b' })] }, '/a'],
    [{ inputErrors: [path({ parameterPath: 'q' })] }, 'q'],
    [{ conditionalInputErrors: [path({ fieldPath: '/c' })] }, '/c'],
    [{ inputErrors: [], conditionalInputErrors: [path({ parameterPath: 'd' })] }, 'd'],
    [{ inputErrors: [{ input: null }] }, null],
    [{ inputErrors: {} }, null],
  ])('field from %j', (errorDetails, field) => {
    expect(errorOf(answer(400, { errorDetails })).field).toBe(field);
  });

  it.each<[string, number | null]>([
    ['30', 30_000],
    ['0', 0],
    ['Mon, 21 Dec 2026 10:01:00 GMT', 60_000],
    ['Mon, 21 Dec 2026 09:00:00 GMT', 0],
    ['Mon, 99 Dec 2026 99:00:00 GMT', null],
    ...['-5', '1.5', 'soon', '', '9'.repeat(20)].map((x): [string, null] => [x, null]),
  ])('retry-after %j', (text, wait) => {
    const headers = { 'retry-after': text };
    for (const body of ['', '{}', '<html>']) {
      expect(errorOf(answer(503, body, headers)).retryAfterMs).toBe(wait);
    }
    const daily = { message: 'daily limit' };
    expect(errorOf(answer(429, daily, headers)).retryAfterMs).toBe(MIDNIGHT);
  });

  it('waits a whole day at midnight, and does not fail on a wrong clock', () => {
    const at = (now: string) =>
      readError({ ...ctx, now }, answer(429, { message: 'daily' })).retryAfterMs;
    expect(at('2026-12-21T00:00:00.000Z')).toBe(86_400_000);
    expect(at('2026-12-21T23:59:59.999Z')).toBe(1);
    expect(at('?')).toBeNull();
  });
});

describe('parsing', () => {
  it('reads the named statuses only, and turns any exception into a text of ours', () => {
    expect(readAny(ctx, null, answer(200))).toEqual({ ok: true, value: 'read' });
    const failing = parsing([200], () => {
      throw new Error('someone@example.com');
    });
    const cut = parsing([200], (_, __, { body }) => JSON.parse(new TextDecoder().decode(body)));
    const broken = '{"email": someone@example.com}';
    const answers = [
      ...[failing, cut].map((parse) => parse(ctx, null, answer(200, broken))),
      ...[400, 500, 302].map((status) => readAny(ctx, null, answer(status, broken))),
      readAny(ctx, null, null as never),
    ];
    for (const parsed of answers) {
      expect(parsed).toMatchObject({ ok: false, error: { class: 'unknown', outcome: 'unknown' } });
      expect(JSON.stringify(parsed)).not.toMatch(/someone|example/);
    }
    expect(unreadable('Ours', 'x').error).toMatchObject({
      code: 'x',
      message: 'Ours',
      field: null,
    });
  });

  it('holds 2,000 broken answers: no exception, and an error the contract allows', () => {
    const random = mulberry32(410_427);
    const pick = <T>(from: readonly T[]) => from[Math.floor(random() * from.length)] as T;
    const odd = [null, 0, 1e300, true, '', 'x\u0000', '\ud83d', [], {}, [[]], { input: 5 }];
    const statuses = [0, 200, 201, 304, 400, 401, 403, 404, 408, 409, 429, 500, 503, 700];
    for (let i = 0; i < 2_000; i += 1) {
      const text = JSON.stringify({
        ...{ message: pick(odd), code: pick(odd), serviceErrorCode: pick(odd) },
        errorDetails: pick([...odd, { inputErrors: pick([...odd, [pick(odd)]]) }]),
      });
      const response = answer(pick(statuses), pick([text, text.slice(0, random() * text.length)]));
      if (random() < 0.3) response.body[Math.floor(random() * response.body.length)] = 0xff;
      const parsed = readAny(ctx, null, response);
      expect(parsed.ok).toBe(response.status === 200);
      if (parsed.ok) continue;
      const { class: kind, code, message, field, outcome } = parsed.error;
      const open = kind === 'transient' || kind === 'unknown';
      expect(outcome).toBe(open ? 'unknown' : 'not_applied');
      expect([code !== '', message !== '', field !== '']).toEqual([true, true, true]);
      expect(`${code}${message}${field}`).not.toMatch(/[\p{Cc}\p{Cs}]/u);
    }
  });

  it('takes the created id bare or as a URN, plain or encoded, and nothing else', () => {
    const id = (header?: string) =>
      createdId(answer(201, '', header === undefined ? {} : { 'x-restli-id': header }), 'image');
    const text = 'urn:li:image:C4E_1-x';
    for (const form of ['C4E_1-x', text, encodeURIComponent(text)]) {
      expect(id(form)).toEqual({ ok: true, value: { id: 'C4E_1-x' } });
    }
    for (const form of [undefined, '', 'a b', '%', '%zz', 'urn:li:person:C4E', `${text},1`]) {
      expect(id(form)).toMatchObject({
        ok: false,
        error: { class: 'unknown', code: 'unreadable' },
      });
    }
  });
});
