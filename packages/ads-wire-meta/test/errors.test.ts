// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { AnswerError, member, needSuccess, readAnswer, refused } from '../src/errors.ts';
import type { WireError, WireErrorClass, WireResponse } from '../src/wire.ts';
import { brokenAnswers, FAKE_TOKEN } from './broken.ts';
import { fixtureFiles } from './fixture-files.ts';

const respond = (
  body: unknown,
  status = 400,
  headers: Record<string, string> = {},
): WireResponse => ({
  status,
  headers,
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});

function errorOf(response: WireResponse, read: (json: unknown) => unknown = (j) => j): WireError {
  const answer = readAnswer(response, read);
  if (answer.ok) throw new Error('the answer was taken for a success');
  return answer.error;
}
const fault = (code: unknown, subcode?: unknown, more: object = {}, status = 400) =>
  errorOf(respond({ error: { code, error_subcode: subcode, message: 'm', ...more } }, status));

const span = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The table "Error codes" of the research, row by row: class, codes, subcodes (none by default). */
const TABLE: [WireErrorClass, number[], (number | undefined)[]?][] = [
  ['auth', [102, 104, 457, 459, 483]],
  ['auth', [190], [undefined, 458, 459, 460, 463, 464, 467, 492]],
  ['quota', [17], [1885172]],
  ['quota', [3979]],
  ['rate', [4], [undefined, 1504022, 1504039, 7]],
  ['rate', [17], [undefined, 2446079, 7]],
  ['rate', [32, 341]],
  ['rate', [613], [undefined, 1487742, 5044001, 4841018, 1487632, 1487225, 1996, 7]],
  ['rate', span(80000, 80014), [undefined, 2446079]],
  ['permission', [3, 10, 415, 3980, ...span(200, 299)]],
  ['permission', [200], [...span(5258001, 5258007), 5258009]],
  ['permission', [100], [3191001]],
  ['permission', [1815694, 1815199, 2708008]],
  ['policy', [368, 500, 1404078, 2859015, 1404163, 2490427, 2490468]],
  ['billing', [23007]],
  ['notFound', [803]],
  ['notFound', [100], [33]],
  ['conflict', [506, 3936, 3944, 6200, 6202]],
  ['invalid', [1], [99]],
  ['invalid', [2], [1504041, 1504042]],
  ['transient', [1], [undefined, 98]],
  ['transient', [2], [undefined, 1504038, 1504043, 1504044, 7]],
  ['transient', [3902, 6001, -1]],
  ['transient', [-2], [2490547]],
  ['transient', [-3], [1504045]],
  ['unknown', [300, 1150, 5000, 3910001]],
  ['invalid', [100], [undefined, 1487534, 1504018, 1349016, 3858079, 3858081, 1815946, 7]],
  ['invalid', [3858152, 3858634, 3858636, 105, 2500, 2635, 2642, 3001, 3018]],
  ['invalid', [1885272, 1885650, 1487901, 2238055, 1885621, 1487007, 1487033]],
  ['invalid', [1487056, 1487566, 1885088, 1487990, 351, 352, 382, 389, 6000]],
  ['invalid', [1870199, 1885204, 4834002, 4834005, 4834006, 4834011]],
  ['invalid', [194, 2607, 2641, 2695]],
  ['invalid', [99999, 192, 0]],
];
const ROWS = TABLE.flatMap(([want, codes, subcodes = [undefined]]) =>
  codes.flatMap((code) => subcodes.map((sub) => [want, code, sub] as const)),
);

describe('the class of an error', () => {
  it.each(ROWS)('errors-order: %s for %s/%s, with its outcome', (want, code, sub) => {
    const error = fault(code, sub);
    expect(error.class).toBe(want);
    const open = want === 'transient' || want === 'unknown';
    expect(error.outcome).toBe(open ? 'unknown' : 'not_applied');
    const name = sub === undefined ? `${code}` : `${code}/${sub}`;
    expect(error.code).toBe(code === 3979 ? 'account_limit' : name);
  });

  it('errors-order: the mark is_transient goes after every named code and before the rest', () => {
    const marked = (code: number, sub?: number) => fault(code, sub, { is_transient: true }).class;
    const named = ROWS.slice(
      0,
      ROWS.findIndex(([want]) => want === 'transient'),
    );
    expect(named.length).toBeGreaterThan(150);
    for (const [want, code, sub] of named) expect(marked(code, sub), `${code}/${sub}`).toBe(want);
    expect(marked(17)).toBe('rate');
    expect(marked(80004)).toBe('rate');
    expect(marked(190)).toBe('auth');
    for (const code of [100, 300, 1487901, 99999]) expect(marked(code)).toBe('transient');
    expect(fault(100, undefined, { is_transient: false }).class).toBe('invalid');
    expect(fault(undefined, undefined, { is_transient: true }).class).toBe('transient');
  });

  it('errors-order: a long number counts as code and as subcode, a short one only as code', () => {
    const long = ROWS.filter(([, code, sub]) => sub === undefined && code >= 1_000_000);
    expect(long.length).toBeGreaterThan(25);
    for (const [want, code] of long) expect(fault(100, code).class, `100/${code}`).toBe(want);
    for (const [want, code] of long) expect(fault(99999, code, {}, 200).class).toBe(want);
    expect(fault(100, 190).class).toBe('invalid');
    expect(fault(100, 506).class).toBe('invalid');
    // The code goes before a long subcode of a later class.
    expect(fault(190, 1404078).class).toBe('auth');
    expect(fault(17, 1885650).class).toBe('rate');
  });

  it('errors-order: a code in no row is invalid only with a status 4xx', () => {
    expect(fault(99999, undefined, {}, 200).class).toBe('unknown');
    expect(fault(99999, undefined, {}, 503).class).toBe('unknown');
    expect(fault(100, undefined, {}, 200).class).toBe('invalid');
  });

  it('errors-order: numbers as text count, anything else is no code', () => {
    expect(fault('190', '463')).toMatchObject({ class: 'auth', code: '190/463' });
    for (const code of [null, 'x', 1.5, [], {}, true]) {
      expect(fault(code)).toMatchObject({ class: 'unknown', code: 'http_400' });
    }
  });

  const errors = fixtureFiles<{
    response: { status: number; headers: Record<string, string>; body: { error?: unknown } };
    error?: WireError;
  }>('error').filter(
    ([, { response, error }]) => response.body.error !== undefined && error !== undefined,
  );
  it('errors-order: the fixtures of an error of Meta are found', () => {
    expect(errors.length).toBeGreaterThan(30);
  });
  it.each(errors)('errors-order: %s', (_file, { response, error }) => {
    expect(errorOf(respond(response.body, response.status, response.headers))).toEqual(error);
  });
});

describe('the members of an error', () => {
  const blamed = (errorData: unknown) => fault(100, undefined, { error_data: errorData }).field;

  it('errors-field: error_data as object and as JSON text', () => {
    expect(blamed({ blame_field_specs: [['daily_budget']] })).toBe('daily_budget');
    expect(blamed('{"blame_field_specs":[["dsa_payor"]]}')).toBe('dsa_payor');
    const nested = { blame_field_specs: [['targeting_spec', 'interested_in'], ['name']] };
    expect(blamed(nested)).toBe('targeting_spec.interested_in');
    expect(blamed(JSON.stringify(nested))).toBe('targeting_spec.interested_in');
    expect(blamed({ blame_field_specs: ['name'] })).toBe('name');
  });

  it('errors-field: broken text and other shapes give null', () => {
    const shapes = ['{"blame_field_specs":[["a"', '', 'a', '"a"', 'null', 7, null, undefined, []];
    for (const shape of shapes) expect(blamed(shape)).toBeNull();
    for (const specs of [null, 'a', [], [[]], [null], [[{}]], {}]) {
      expect(blamed({ blame_field_specs: specs })).toBeNull();
    }
  });

  it('errors-5xx: status 500 with any code keeps the class and has outcome unknown', () => {
    for (const [want, code, sub] of ROWS.filter(([, code]) => ![99999, 192, 0].includes(code))) {
      const error = fault(code, sub, {}, 500);
      expect([error.class, error.outcome], `${code}/${sub}`).toEqual([want, 'unknown']);
    }
  });

  it('errors-5xx: a status 5xx without a readable error is transient, another one unknown', () => {
    for (const body of ['', '<html>', '{"id":"1"}', '{"error":"x"}', '{"error":{}}', '[]']) {
      expect(errorOf(respond(body, 503))).toMatchObject({
        class: 'transient',
        code: 'http_503',
        outcome: 'unknown',
      });
      for (const status of [302, 404]) {
        expect(errorOf(respond(body, status))).toMatchObject({
          class: 'unknown',
          code: `http_${status}`,
          outcome: 'unknown',
        });
      }
    }
  });

  const usage = (value: unknown) => ({
    'x-business-use-case-usage': typeof value === 'string' ? value : JSON.stringify(value),
  });
  const wait = (code: number, sub: number | undefined, headers: Record<string, string>) =>
    errorOf(respond({ error: { code, error_subcode: sub } }, 400, headers)).retryAfterMs;
  const minutes = (n: unknown) => ({ type: 'x', estimated_time_to_regain_access: n });

  it('errors-retry: the minutes of the header become milliseconds, the greatest wins', () => {
    expect(wait(80004, undefined, usage({ 1: [minutes(5)] }))).toBe(300_000);
    const many = usage({ 1: [minutes(5), minutes(19)], 2: [minutes(7)] });
    expect(wait(80004, undefined, many)).toBe(1_140_000);
    expect(wait(613, 4841018, many)).toBe(1_140_000);
  });

  it('errors-retry: the three fixed waits', () => {
    expect(wait(613, 1487632, {})).toBe(3_600_000);
    expect(wait(613, 4841018, {})).toBe(30_000);
    expect(wait(17, 2446079, {})).toBe(300_000);
    expect(wait(17, 2446079, usage({ 1: [minutes(0)] }))).toBe(300_000);
    expect(wait(80000, 2446079, {})).toBeNull();
    expect(wait(613, undefined, {})).toBeNull();
  });

  it('errors-retry: a broken header gives null', () => {
    const broken = ['', '{', 'null', '7', '[]', '{"1":7}', '{"1":[null,7]}'];
    for (const value of broken) expect(wait(4, undefined, usage(value))).toBeNull();
    for (const n of [0, -5, 'soon', null, 1e300, Number.MAX_SAFE_INTEGER]) {
      expect(wait(4, undefined, usage({ 1: [minutes(n)] }))).toBeNull();
    }
    expect(wait(4, undefined, usage({ 1: [minutes(1e300), minutes(2)] }))).toBe(120_000);
  });

  it('errors-retry: the seconds of x-ad-account-usage are never taken for minutes', () => {
    const seconds = JSON.stringify({ acc_id_util_pct: 100, reset_time_duration: 100 });
    expect(wait(17, undefined, { 'x-ad-account-usage': seconds })).toBeNull();
    const both = { 1: [{ reset_time_duration: 100 }] };
    expect(wait(17, undefined, { 'x-ad-account-usage': JSON.stringify(both) })).toBeNull();
    expect(wait(17, undefined, usage(both))).toBeNull();
  });
});

describe('broken answers', () => {
  const messageOf = (message: unknown) => fault(100, undefined, { message }).message;
  const holds = (error: WireError) => {
    expect(error.message.length).toBeLessThanOrEqual(1_000);
    expect(error.code.length).toBeLessThanOrEqual(100);
    for (const text of [error.message, error.code, error.field ?? '']) {
      expect(text).not.toMatch(/\p{Cc}|\p{Cs}/u);
      expect(text).not.toContain(FAKE_TOKEN.slice(0, 20));
    }
    const { retryAfterMs: ms } = error;
    expect(ms === null || (Number.isSafeInteger(ms) && ms > 0)).toBe(true);
  };

  it('errors-broken: 5,000 broken answers never throw and keep the shape of an error', () => {
    let wrong = 0;
    for (const response of brokenAnswers(4, 5_000)) {
      const answer = readAnswer(response, (json) => {
        needSuccess(json);
        return member(json, 'id');
      });
      if (answer.ok) {
        expect(response.status).toBeGreaterThanOrEqual(200);
        expect(response.status).toBeLessThan(300);
        continue;
      }
      wrong += 1;
      holds(answer.error);
      if (!(response.status < 500)) expect(answer.error.outcome).toBe('unknown');
    }
    expect(wrong).toBeGreaterThan(4_000);
  });

  it('errors-broken: the same seed gives the same answers', () => {
    expect(brokenAnswers(9, 200)).toEqual(brokenAnswers(9, 200));
    expect(brokenAnswers(9, 200)).not.toEqual(brokenAnswers(10, 200));
  });

  it('errors-broken: very deep JSON and missing members of the answer itself do not throw', () => {
    const deep = `${'['.repeat(200_000)}${']'.repeat(200_000)}`;
    holds(errorOf(respond(deep, 200), needSuccess));
    holds(errorOf({} as never));
    holds(errorOf(undefined as never));
    holds(errorOf({ status: 400, headers: null, body: null } as never));
  });

  it('errors-broken: a message has at most 1,000 characters and no control character', () => {
    expect(messageOf('a\u0000b\nc\u009bd  e')).toBe('abcd  e');
    expect(messageOf('word '.repeat(500))).toHaveLength(1_000);
    expect(messageOf(`${'a '.repeat(499)}a😀`)).toBe(`${'a '.repeat(499)}a\uFFFD`);
    expect(messageOf(7)).toBe('Meta answered with status 400 and no message');
  });

  const hex = '0123456789abcdef';
  it.each([
    ['a token', `Malformed access token ${FAKE_TOKEN}`, 'Malformed access token [secret]'],
    ['a short token', 'Bad EAABx7Qz01234.', 'Bad [secret].'],
    ['a token broken by a control character', 'Bad EAAB\u0000x7Qz01234', 'Bad [secret]'],
    ['a token in an address', `?access_token=${FAKE_TOKEN}&a=1`, '?access_token=[secret]&a=1'],
    ['a short value after its name', '{"access_token": "abc"}', '{"access_token": "[secret]"}'],
    ['a token of the app', 'Bad 1234567890|AbCdEf_gh', 'Bad [secret]'],
    ['a secret or proof', `Bad ${hex}${hex} and ${hex.repeat(4)}`, 'Bad [secret] and [secret]'],
    ['a secret after an encoded sign', `Bad client_secret%3D${hex}${hex}`, 'Bad [secret]'],
    ['a long word', `Bad ${'xY7'.repeat(20)}`, 'Bad [secret]'],
  ])('errors-broken: %s does not stand in a message', (_what, message, want) => {
    expect(messageOf(message)).toBe(want);
  });

  it('errors-broken: a token at the cut and in a field is hidden too', () => {
    expect(messageOf(`${'word '.repeat(198)}${FAKE_TOKEN}`)).not.toContain('EAA');
    const error = fault(100, undefined, { error_data: { blame_field_specs: [[FAKE_TOKEN]] } });
    expect(error.field).toBe('[secret]');
  });

  it('errors-broken: ordinary words, numbers and links stay', () => {
    const text =
      'Error validating access token: see https://developers.facebook.com/docs/graph-api/overview/rate-limiting. Object 910000000000099, is_adset_budget_sharing_enabled';
    expect(messageOf(text)).toBe(text);
  });
});

describe('what an operation wants of an answer', () => {
  const plain = { class: 'unknown', retryAfterMs: null, field: null, outcome: 'unknown' };

  it('a good answer gives the value; an error of null is none', () => {
    const read = (json: unknown) => member(json, 'id');
    expect(readAnswer(respond({ id: 7 }, 200), read)).toEqual({ ok: true, value: 7 });
    expect(readAnswer(respond({ id: 7, error: null }, 200), read).ok).toBe(true);
    expect(readAnswer(respond('{"id":12345678901234567}', 200), read)).toEqual({
      ok: true,
      value: '12345678901234567',
    });
  });

  it('whatever read throws is class unknown', () => {
    const thrown = (what: unknown) =>
      errorOf(respond({}, 200), () => {
        throw what;
      });
    expect(errorOf(respond({}, 200), (json) => member(json, 'id'))).toEqual({
      ...plain,
      code: 'unreadable',
      message: "Meta's answer cannot be read: id is missing",
    });
    expect(thrown(new AnswerError('list_truncated', 'The list goes on'))).toEqual({
      ...plain,
      code: 'list_truncated',
      message: 'The list goes on',
    });
    for (const what of [undefined, null, 'x', {}]) {
      expect(thrown(what)).toMatchObject({ ...plain, code: 'unreadable' });
    }
    expect(errorOf(respond('', 200))).toMatchObject({ ...plain, code: 'unreadable' });
  });

  it('needSuccess takes true and "true" and nothing else', () => {
    for (const success of [true, 'true']) expect(() => needSuccess({ success })).not.toThrow();
    for (const success of [false, 'false', 1, 'TRUE', null, undefined, {}, [true]]) {
      expect(() => needSuccess({ success })).toThrow(/^success is (missing|not true)$/);
    }
    for (const json of [true, null, 'true', [], undefined]) {
      expect(() => needSuccess(json)).toThrow('success is missing');
    }
  });

  it('refused is our own refusal: invalid, nothing was done', () => {
    expect(refused('too_old', 'Too\nold')).toEqual({
      ...plain,
      class: 'invalid',
      code: 'too_old',
      message: 'Tooold',
      outcome: 'not_applied',
    });
  });
});
