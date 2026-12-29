// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  boolFrom,
  campaignRequest,
  customerRequest,
  dayFrom,
  dayObject,
  downloadRequest,
  flags,
  idFrom,
  idText,
  readJson,
  refusal,
  refuse,
  reportingRequest,
} from '../src/request.ts';
import type { WireContext, WireRequest } from '../src/wire.ts';
import { BASE_CONTEXT, refusalProblems } from './fixtures.ts';

const refuses = (code: string, field: string | null, run: () => unknown) =>
  expect(refusalProblems({ code, field }, run)).toEqual([]);
const answer = (body: string | Uint8Array) => ({
  status: 200,
  headers: {},
  body: typeof body === 'string' ? new TextEncoder().encode(body) : body,
});

const CREDENTIALS = {
  Authorization: 'Bearer {{secret:oauthAccessToken}}',
  DeveloperToken: '{{secret:developerToken}}',
  'Content-Type': 'application/json',
};
const IDS = { CustomerId: '9000000201', CustomerAccountId: '9000000101' };

describe('requests with JSON', () => {
  it('sends Campaign Management exactly five headers and the secrets by name', () => {
    expect(
      campaignRequest(BASE_CONTEXT, 'POST', 'Campaigns/QueryByIds', { CampaignIds: ['1'] }),
    ).toStrictEqual({
      method: 'POST',
      url: 'https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/Campaigns/QueryByIds',
      headers: { ...CREDENTIALS, ...IDS },
      body: '{"CampaignIds":["1"]}',
      secrets: ['oauthAccessToken', 'developerToken'],
    });
  });

  it('sends Reporting the same headers', () => {
    expect(reportingRequest(BASE_CONTEXT, 'POST', 'GenerateReport/Submit', {}, 5000)).toStrictEqual(
      {
        method: 'POST',
        url: 'https://reporting.api.bingads.microsoft.com/Reporting/v13/GenerateReport/Submit',
        headers: { ...CREDENTIALS, ...IDS },
        body: '{}',
        secrets: ['oauthAccessToken', 'developerToken'],
        maxResponseBytes: 5000,
      },
    );
  });

  it('sends Customer Management no id in a header, with or without a manager', () => {
    for (const managerId of ['9000000201', null]) {
      expect(
        customerRequest({ ...BASE_CONTEXT, managerId }, 'POST', 'User/Query', { UserId: null }),
      ).toStrictEqual({
        method: 'POST',
        url: 'https://clientcenter.api.bingads.microsoft.com/CustomerManagement/v13/User/Query',
        headers: CREDENTIALS,
        body: '{"UserId":null}',
        secrets: ['oauthAccessToken', 'developerToken'],
      });
    }
  });

  it.each([
    ['campaignRequest', campaignRequest],
    ['reportingRequest', reportingRequest],
  ])('%s refuses a missing or a broken id', (_name, build) => {
    const run = (ctx: Partial<WireContext>) => () =>
      build({ ...BASE_CONTEXT, ...ctx }, 'POST', 'Campaigns', {});
    refuses('missing_field', 'managerId', run({ managerId: null }));
    refuses('bad_id', 'managerId', run({ managerId: '9\r\nX-Other: 1' }));
    for (const accountId of ['', '9/1', '9?a=1', '9\n', '{{secret:developerToken}}', '٣', '1e3']) {
      refuses('bad_id', 'accountId', run({ accountId }));
    }
  });

  it('refuses a path that is no plain path', () => {
    for (const path of [
      '',
      '/Campaigns',
      '../Campaigns',
      'Campaigns?x=1',
      '{{secret:x}}',
      'a//b',
    ]) {
      refuses('bad_path', null, () => campaignRequest(BASE_CONTEXT, 'POST', path, {}));
    }
  });

  it('counts the bytes of the body, not its characters', () => {
    // {"a":"…"} has 8 bytes around the text.
    const send = (a: string) => campaignRequest(BASE_CONTEXT, 'POST', 'Media', { a });
    expect(send('x'.repeat(262_136)).body).toHaveLength(262_144);
    refuses('too_large', null, () => send('x'.repeat(262_137)));
    expect(send('é'.repeat(131_068)).body).toHaveLength(131_076);
    refuses('too_large', null, () => send('é'.repeat(131_069)));
  });

  it('leaves a placeholder in the body alone and names no further secret for it', () => {
    const request = campaignRequest(BASE_CONTEXT, 'POST', 'Ads', { a: '{{secret:clientId}}' });
    expect(request.secrets).toEqual(['oauthAccessToken', 'developerToken']);
    expect(request.headers).toStrictEqual({ ...CREDENTIALS, ...IDS });
  });
});

describe('downloadRequest', () => {
  const LINK = 'https://example.blob.core.windows.net/reports/1.zip?sv=1&sig=inv%2Bented%3D';

  it('sends no header and no secret, and the link unchanged', () => {
    const expected: WireRequest = {
      method: 'GET',
      url: LINK,
      headers: {},
      secrets: [],
      maxResponseBytes: 8_388_608,
    };
    expect(downloadRequest(LINK, 8_388_608)).toStrictEqual(expected);
    for (const url of [
      'https://a.b.blob.core.windows.net/x',
      'https://EXAMPLE.blob.core.windows.net:443/x',
    ]) {
      expect(downloadRequest(url, 1).url).toBe(url);
    }
  });

  it.each([
    'http://example.blob.core.windows.net/1.zip',
    'https://example.com/1.zip',
    'https://blob.core.windows.net/1.zip',
    'https://exampleblob.core.windows.net/1.zip',
    'https://example.blob.core.windows.net.example.com/1.zip',
    'https://example.com/.blob.core.windows.net/1.zip',
    'https://example.com?.blob.core.windows.net/',
    'https://example.com\\.blob.core.windows.net/1.zip',
    'https://example.blob.core.windows.net:8443/1.zip',
    'https://example.blob.core.windows.net./1.zip',
    'https://user@example.blob.core.windows.net/1.zip',
    'https://user:word@example.blob.core.windows.net/1.zip',
    'https://example.blob.core.windows.net@example.com/1.zip',
    'https://example.blob.core.windows.net\n.example.com/1.zip',
    ' https://example.blob.core.windows.net/1.zip',
    'https://example.blob.core.windows.net/a b',
    '',
  ])('refuses %j', (url) => {
    refuses('unexpected_host', null, () => downloadRequest(url, 1));
  });

  it.each([
    '{{secret:oauthAccessToken}}',
    '%7B%7Bsecret:oauthAccessToken}}',
    '%7b%7bsecret:oauthAccessToken%7d%7d',
    '{%7Bsecret:oauthAccessToken}}',
    '%257B%257Bsecret:oauthAccessToken}}',
    '%25257b{secret:oauthAccessToken}}',
    '{\n{secret:oauthAccessToken}}',
    '{\t{secret:oauthAccessToken}}',
  ])('refuses the placeholder %j in path and query', (text) => {
    for (const at of ['/', '/1.zip?a=']) {
      const url = `https://example.blob.core.windows.net${at}${text}`;
      refuses('unexpected_host', null, () => downloadRequest(url, 1));
    }
  });

  it('never quotes the refused link', () => {
    let thrown: unknown;
    try {
      downloadRequest('https://example.com/1.zip?sig=invented-signature', 1);
    } catch (error) {
      thrown = error;
    }
    const { message, stack, cause } = thrown as Error;
    expect(message).toMatch(/^unexpected_host: /);
    for (const text of [message, stack, JSON.stringify(cause)]) {
      expect(text).not.toMatch(/invented-signature|example\.com/);
    }
  });
});

describe('refuse and idText', () => {
  it('gives the same error thrown and as a value', () => {
    const error = refusal('bad_time', 'at', 'The time is wrong.');
    expect(error).toStrictEqual({
      class: 'invalid',
      code: 'bad_time',
      message: 'The time is wrong.',
      retryAfterMs: null,
      field: 'at',
      outcome: 'not_applied',
    });
    expect(() => refuse('bad_time', 'at', 'The time is wrong.')).toThrow(
      expect.objectContaining({ message: 'bad_time: The time is wrong.', cause: error }),
    );
  });

  it('throws a TypeError whose cause is the whole WireError', () => {
    refuses('missing_field', 'name', () => refuse('missing_field', 'name', 'The name is missing.'));
  });

  it('takes ids of 1 to 19 digits as text only', () => {
    expect(idText('9', 'id')).toBe('9');
    expect(idText('9'.repeat(19), 'id')).toBe('9'.repeat(19));
    for (const id of ['', '9'.repeat(20), ' 9', '9\n', '-9', '1.0', 9, null, undefined, ['9']]) {
      refuses('bad_id', 'id', () => idText(id, 'id'));
    }
  });
});

describe('reading values', () => {
  it('reads JSON, and gives undefined for what is none', () => {
    expect(readJson(answer('{"a":[1]}'))).toEqual({ a: [1] });
    expect(readJson(answer('null'))).toBeNull();
    for (const body of ['', '<html></html>', '{"a":', new Uint8Array([0x22, 0xff, 0x22])]) {
      expect(readJson(answer(body))).toBeUndefined();
    }
  });

  it('reads an id from text and from a number that lost no digit', () => {
    expect(idFrom('9007199254740993')).toBe('9007199254740993');
    expect(idFrom(9000000301)).toBe('9000000301');
    expect(idFrom(Number.MAX_SAFE_INTEGER)).toBe('9007199254740991');
    const none = [
      0,
      '0',
      '000',
      -1,
      1.5,
      2 ** 53,
      Number.NaN,
      '',
      'x',
      '1 ',
      '1'.repeat(20),
      null,
      true,
      {},
    ];
    for (const value of [...none, undefined, ['1']]) expect(idFrom(value)).toBeNull();
  });

  it('joins flags with a comma and a space', () => {
    expect(flags(['Search', 'Audience'])).toBe('Search, Audience');
    expect(flags(['Search'])).toBe('Search');
  });

  it('reads booleans and their words in any case', () => {
    for (const value of [true, 'true', 'True', 'TRUE']) expect(boolFrom(value)).toBe(true);
    for (const value of [false, 'false', 'False']) expect(boolFrom(value)).toBe(false);
    for (const value of [null, undefined, 0, 1, '', 'yes']) expect(boolFrom(value)).toBeNull();
  });

  it('writes and reads a day', () => {
    for (const [day, value] of [
      ['2027-01-31', { Day: 31, Month: 1, Year: 2027 }],
      ['2028-02-29', { Day: 29, Month: 2, Year: 2028 }],
      ['2027-12-01', { Day: 1, Month: 12, Year: 2027 }],
    ] as const) {
      expect(dayObject(day, 'endDay')).toStrictEqual(value);
      expect(dayFrom(value)).toBe(day);
    }
  });

  it('refuses and does not read a day that does not exist', () => {
    const days = [
      '2027-02-29',
      '2027-02-30',
      '2027-13-01',
      '2027-00-10',
      '2027-1-31',
      '0000-01-01',
    ];
    for (const day of [...days, '2027-01-31T00:00', '+002027-01-31', '']) {
      refuses('bad_day', 'endDay', () => dayObject(day, 'endDay'));
    }
    for (const value of [
      { Day: 29, Month: 2, Year: 2027 },
      { Day: 0, Month: 1, Year: 2027 },
      { Day: 1.5, Month: 1, Year: 2027 },
      { Day: -1, Month: 1, Year: 2027 },
      { Month: 1, Year: 2027 },
      null,
      '2027-01-31',
    ]) {
      expect(dayFrom(value)).toBeNull();
    }
  });
});

it('an address with the form of a host that no URL parser takes is refused', () => {
  refuses('unexpected_host', null, () =>
    downloadRequest('https://xn--a.blob.core.windows.net/x', 5),
  );
});
