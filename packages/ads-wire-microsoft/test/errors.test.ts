// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  changeResult,
  ERROR_CLASSES,
  faultOf,
  nestedErrors,
  partialErrors,
  unreadable,
} from '../src/errors.ts';
import type { WireErrorClass, WireResponse } from '../src/wire.ts';
import { answerProblems, loadChangeCases, loadErrorCases } from './fixtures.ts';

const answer = (status: number, body: unknown, headers = {}): WireResponse => ({
  status,
  headers,
  body: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)),
});
const fault = (entry: object) => ({ Type: 'ApiFaultDetail', OperationErrors: [entry] });
/** The class of one entry in a fault under a status that does not decide. */
const classOf = (entry: object, status = 400) => faultOf(answer(status, fault(entry)))?.class;
const messageOf = (Message: unknown) =>
  faultOf(answer(400, fault({ Code: 1102, Message })))?.message ?? '';

describe('cases of errors', () => {
  for (const c of loadErrorCases()) {
    it(c.name, () => expect(answerProblems(c.error, faultOf(c.response))).toEqual([]));
  }
});

describe('cases of changes', () => {
  for (const c of loadChangeCases()) {
    it(c.name, () => {
      expect(answerProblems(c.result, changeResult(c.response, c.member, c.count))).toEqual([]);
    });
  }
});

describe('the classes of the codes', () => {
  const file = '../../../docs/research/advertising-wire-microsoft.md';
  const doc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), file), 'utf8');
  const section = doc.split(/^## /m).find((part) => part.startsWith('Error codes')) ?? '';
  /** [class, number, name or null] of every table row; a row with several numbers gives several. */
  const rows = section.split('\n').flatMap((line): [WireErrorClass, number, string | null][] => {
    const cells = line.split('|').map((cell) => cell.trim().replace(/^`|`$/g, ''));
    const [, errorClass = '', codes = '', third = ''] = cells;
    if (!/^[a-zA-Z]+$/.test(errorClass) || !/^[0-9]/.test(codes)) return [];
    // The tables with names have four columns, the one of Customer Management three.
    const name = cells.length === 6 ? third : null;
    return codes.split(', ').flatMap((text) => {
      const [from = 0, to = from] = text.split(' to ').map(Number);
      const all = Array.from({ length: to - from + 1 }, (_, i) => from + i);
      return all.map((code): [WireErrorClass, number, string | null] => [
        errorClass as WireErrorClass,
        code,
        name,
      ]);
    });
  });

  it('reads the tables of the research document', () => {
    expect(rows.length).toBeGreaterThan(130);
    expect(rows).toContainEqual(['auth', 105, 'InvalidCredentials']);
    expect(rows).toContainEqual(['permission', 1001, null]);
    expect(rows).toContainEqual(['invalid', 1148, null]);
  });

  it('are those of the document, by number and name', () => {
    for (const [errorClass, Code, ErrorCode] of rows) {
      if (Code === 1143 && errorClass === 'invalid') continue; // "1143 excepted"
      const entry = ErrorCode === null ? { Code } : { Code, ErrorCode };
      for (const status of [400, 500]) {
        expect([Code, ErrorCode, classOf(entry, status)]).toEqual([Code, ErrorCode, errorClass]);
      }
      expect(partialErrors([{ Index: 0, ...entry }], 1)[0]?.class).toBe(errorClass);
    }
  });

  it('are those of the document by the name alone and by the number alone', () => {
    for (const [errorClass, Code, ErrorCode] of rows) {
      if (ErrorCode === null) continue;
      expect([ErrorCode, classOf({ ErrorCode })]).toEqual([ErrorCode, errorClass]);
      if (Code !== 207) expect([Code, classOf({ Code })]).toEqual([Code, errorClass]);
    }
  });

  it('come from the document only, but for two names without a number of their own', () => {
    const known = new Set(rows.map((row) => row.join()));
    expect(ERROR_CLASSES.filter((row) => !known.has(row.join()))).toEqual([
      ['rate', null, 'ConcurrentRequestOverLimit'],
      ['invalid', null, 'CampaignServiceDuplicateMetroAreaLocationTarget'],
      ['policy', null, 'PoliticalCampaignsAreNotSupported'],
    ]);
  });

  it('read the name before the number', () => {
    expect(classOf({ Code: 1102, ErrorCode: 'CampaignServiceInvalidCampaignId' })).toBe('notFound');
    expect(classOf({ Code: 1102, ErrorCode: 'SomethingNew' })).toBe('invalid');
    expect(classOf({ Code: 1100, ErrorCode: 'SomethingNew' })).toBe('notFound');
    expect(classOf({ Code: 1100, ErrorCode: 'NewPilotNotEnabledForCustomer' })).toBe('permission');
  });

  it('take 205, 207 and 209 for an address only without a name', () => {
    for (const Code of [205, 207, 209]) {
      expect(classOf({ Code }, 500)).toBe('invalid');
      expect(classOf({ Code, ErrorCode: 'SomethingNew' }, 500)).toBe('transient');
    }
  });
});

describe('faults', () => {
  it('gives the class of the status without a readable error', () => {
    const classes = { 302: 'unknown', 400: 'unknown', 401: 'auth', 403: 'permission' };
    for (const [status, errorClass] of Object.entries({
      ...classes,
      404: 'unknown',
      408: 'transient',
      429: 'rate',
      500: 'transient',
      502: 'transient',
    })) {
      for (const body of ['', '<html></html>', '[]', 'null', '{}', { Errors: [{}, null, 'x'] }]) {
        expect(faultOf(answer(Number(status), body))).toMatchObject({
          class: errorClass,
          code: `http_${status}`,
          outcome: ['unknown', 'transient'].includes(errorClass) ? 'unknown' : 'not_applied',
        });
      }
    }
  });

  it('sees a fault behind a good status, also one it cannot read', () => {
    for (const body of [
      { ApplicationFault: {} },
      { Errors: [null] },
      { OperationErrors: 'x' },
      { Type: 'ApiFaultDetail' },
      { Type: 'SomethingNewFault', TrackingId: '1' },
    ]) {
      expect(faultOf(answer(200, body))).toEqual(unreadable(null));
    }
    for (const body of [{}, { Errors: [], OperationErrors: null }, { Type: 'Campaign' }]) {
      expect(faultOf(answer(200, body))).toBeNull();
    }
  });

  it('reads the whole seconds of retry-after, 1 to 3,600, for the class rate only', () => {
    const wait = (status: number, header: string) =>
      faultOf(answer(status, '', { 'retry-after': header }))?.retryAfterMs;
    expect([wait(429, '1'), wait(429, '3600')]).toEqual([1000, 3_600_000]);
    for (const header of ['0', '3601', '-5', '1.5', '', 'soon']) {
      expect(wait(429, header)).toBe(60_000);
    }
    expect(wait(503, '5')).toBeNull();
  });

  it('takes a code and an index that come as text', () => {
    expect(faultOf(answer(400, fault({ Code: '1100' })))).toMatchObject({
      class: 'notFound',
      code: '1100',
    });
    expect(partialErrors([{ Code: '1100', Index: '1' }], 2)[0]).toBeNull();
  });

  it('gives our own message where Microsoft sends none', () => {
    for (const Message of [undefined, null, '', 5]) expect(messageOf(Message)).toMatch(/1102/);
  });
});

describe('texts of Microsoft', () => {
  const part = (n: number) => `Invented${n}`.repeat(4);

  it.each([
    ['three parts', `${part(1)}.${part(2)}.${part(3)}`],
    ['two parts', `${part(1)}.${part(2)}`],
    ['parts with a short end', `${part(1)}.${part(2)}.abc`],
    ['one long part', 'Invented1+/'.repeat(10)],
    ['wrapped over two lines', `${part(1)}\r\n${part(1)}.${part(2)}`],
    ['with a control character inside', `${part(1)}.Inv\u0000${part(2)}`],
    ['with line separators inside', 'Invented1+Invented2/Inv\u2028'.repeat(8)],
    ['one URL-encoded part', 'Invented1%2BInvented2%2F'.repeat(8)],
  ])('cuts out a token of %s', (_name, token) => {
    expect(messageOf(`The token ${token} is bad.`)).toBe('The token  is bad.');
  });

  it('cuts out what follows the word Bearer, however short', () => {
    for (const text of ['Bearer abc', 'bearer  a.b~c', 'BEARER\u0000ab\u0000c', 'Bearer: abc=']) {
      expect(messageOf(`"${text}" is bad`)).toBe('"" is bad');
    }
  });

  it('cuts the whole token after Bearer when it is quoted or URL-encoded', () => {
    for (const text of [
      'Bearer ab%2Bcd%2Fef%3D',
      'Bearer%20ab%2Bcd',
      'Bearer "ab+cd',
      "Bearer: 'ab",
    ]) {
      expect(messageOf(`(${text}) is bad`)).toBe('() is bad');
    }
  });

  it('keeps names, addresses and ids', () => {
    for (const text of [
      'CampaignServiceKeywordAndMatchTypeCombinationAlreadyExists.',
      'See https://learn.microsoft.com/en-us/advertising/guides/operation-error-codes?view=x.',
      'Call 00000000-0000-4000-8000-000000000001 failed.',
    ]) {
      expect(messageOf(text)).toBe(text);
    }
  });

  it('cleans the field, the name and the refused text too', () => {
    const token = `${part(1)}.${part(2)}`;
    const [error] = partialErrors(
      [
        {
          ErrorCode: `New\u0007${'x'.repeat(75)} ${'y'.repeat(75)}`,
          Message: 'Refused.',
          FieldPath: `Url\n[0]${token}`,
          DisapprovedText: `Bearer abc`,
          Type: 'EditorialError',
        },
      ],
      1,
    );
    expect(error?.code).toHaveLength(100);
    expect(error).toMatchObject({ field: 'Url[0]', message: 'Refused.: ', class: 'policy' });
  });

  it('does not cut a character in half', () => {
    const words = 'word '.repeat(200).slice(0, 999);
    expect(messageOf(`${words}😀`)).toBe(words);
  });
});

describe('partial errors', () => {
  const bad = { Code: 1100, Message: 'Bad.' };

  it('has a place for every item, also without a list', () => {
    for (const list of [undefined, null, [], [null, null, null]]) {
      expect(partialErrors(list, 2)).toEqual([null, null]);
      expect(nestedErrors(list, 2)).toEqual([null, null]);
    }
  });

  it('puts an error without a usable Index on every item without an error of its own', () => {
    for (const Index of [undefined, null, -1, 3, 1.5, 'x']) {
      const errors = partialErrors(
        [
          { ...bad, Index },
          { Code: 1115, Index: 1 },
        ],
        3,
      );
      expect(errors.map((error) => error?.code)).toEqual(['1100', '1115', '1100']);
    }
  });

  it('doubts every item when the list or an entry cannot be read', () => {
    for (const list of ['none', 5, {}, ['refused'], [{}], [{ Message: 'Something.' }]]) {
      expect(partialErrors(list, 2)).toEqual(Array(2).fill(unreadable('PartialErrors')));
      expect(nestedErrors(list, 2)).toEqual(Array(2).fill(unreadable('NestedPartialErrors')));
    }
  });

  it('takes the first inner error of a nested entry, at the outer Index', () => {
    const entry = { Index: 1, Code: 0, BatchErrors: [null, { ...bad, Index: 0 }, { Code: 1115 }] };
    expect(nestedErrors([entry], 2).map((error) => error?.code ?? null)).toEqual([null, '1100']);
    const named = { Index: 0, Code: 0, ErrorCode: 'InternalError', BatchErrors: [bad] };
    expect(nestedErrors([named], 1)[0]).toMatchObject({ class: 'transient', code: '0' });
  });

  it('waits as long as the header of the answer says', () => {
    const list = [{ Index: 0, Code: 117 }];
    expect(partialErrors(list, 1)[0]?.retryAfterMs).toBe(60_000);
    const result = changeResult(
      answer(200, { PartialErrors: list }, { 'retry-after': '7' }),
      'PartialErrors',
      1,
    );
    expect(result).toMatchObject({ ok: true, errors: [{ class: 'rate', retryAfterMs: 7000 }] });
  });
});

describe('a change', () => {
  it('is not done by {}, whatever its headers', () => {
    for (const headers of [{}, { trackingid: '00000000-0000-4000-8000-000000000001' }]) {
      for (const member of ['PartialErrors', 'NestedPartialErrors'] as const) {
        expect(changeResult(answer(200, {}, headers), member, 1)).toEqual({
          ok: false,
          error: unreadable(member),
        });
      }
    }
  });

  it('is not done when a fault stands beside an empty list', () => {
    const body = { PartialErrors: [], OperationErrors: [{ Code: 1100 }] };
    expect(changeResult(answer(200, body), 'PartialErrors', 1)).toMatchObject({
      ok: false,
      error: { class: 'notFound' },
    });
    expect(changeResult(answer(302, { PartialErrors: [] }), 'PartialErrors', 1).ok).toBe(false);
  });
});

describe('what the attack of TADBS13b found', () => {
  it('reads the beginning of a text of megabytes, without half a word at its end', () => {
    expect(messageOf('a.'.repeat(4_000_000))).toBe('Microsoft gave no message for the error 1102.');
    // The cut falls into the token: its beginning is too short to be known as one.
    const long = `${'word '.repeat(13_100)}${'A1b2'.repeat(400)}`;
    expect(messageOf(long)).toBe('word '.repeat(200));
    const spaces = `Sorry.${' '.repeat(65_500)}Bearer ${'A1b2'.repeat(20)}`;
    expect(messageOf(spaces)).not.toContain('A1b2');
  });

  it('cuts a short token out by its name, and leaves a sentence about tokens', () => {
    expect(messageOf('Bad DeveloperToken: BBD37VB98XYZ, sorry.')).toBe('Bad , sorry.');
    expect(messageOf(String.raw`Bad \"DeveloperToken\":\"BBD37VB98XYZ\"`)).not.toContain('BBD37');
    expect(messageOf("The developer token 'BBD37VB98XYZ' is bad.")).not.toContain('BBD37');
    expect(messageOf('The developer token is not valid.')).toBe(
      'The developer token is not valid.',
    );
  });

  it('takes an error in a list that nobody reads for an unreadable answer', () => {
    const entry = { Code: 1100 };
    for (const name of ['NestedPartialErrors', 'BatchErrors', 'EditorialErrors']) {
      expect(faultOf(answer(200, { PartialErrors: [], [name]: [entry] }))).toEqual(
        unreadable(name),
      );
      expect(faultOf(answer(200, { PartialErrors: [], [name]: [null] }))).toBeNull();
    }
    // `null`: the operation reads no list of errors, so an entry in any of them is unreadable.
    expect(faultOf(answer(200, { PartialErrors: [entry] }), null)).toEqual(
      unreadable('PartialErrors'),
    );
    expect(faultOf(answer(200, { PartialErrors: [] }), null)).toBeNull();
    const both = answer(200, { NestedPartialErrors: [entry], PartialErrors: [entry] });
    expect(faultOf(both, 'NestedPartialErrors')).toEqual(unreadable('PartialErrors'));
  });

  it('leaves open what a fault beside the list of a change did', () => {
    const body = { ...fault({ Code: 1100 }), PartialErrors: [] };
    expect(changeResult(answer(200, body), 'PartialErrors', 1)).toMatchObject({
      ok: false,
      error: { class: 'notFound', outcome: 'unknown' },
    });
  });
});
