// The shape of a finished request (autobuild/SPEC.md Q41.418, step TADHS12), over the samples of
// `requests.ts` and over each way to break it. Every refusal is a `TypeError` with a fixed text.
import { describe, expect, it } from 'vitest';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import {
  addressParts,
  checkBodyForSecrets,
  checkRequest,
  LINKEDIN_HEADERS,
} from '../../../src/advertising/transport/request.ts';
import { secretForms } from '../../../src/advertising/transport/secrets.ts';
import type { WireRequest, WireSecretName } from '../../../src/advertising/transport/wire-types.ts';
import { SAMPLES, type Sample } from './requests.ts';

const PLATFORMS: BuiltAdsPlatform[] = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];
const HOSTS = (platform: BuiltAdsPlatform) => ADS_PLATFORMS[platform].hosts;

const find = (platform: BuiltAdsPlatform, operation: string): Sample => {
  const hit = SAMPLES[platform].find((s) => s.operation === operation);
  if (!hit) throw new Error(`no sample ${platform} ${operation}`);
  return hit;
};

/** The text of the refusal; '' when the request passes. It never shows the request. */
function refusal(s: Sample, change: object = {}, hosts = HOSTS(s.platform)): string {
  const request = { ...s.request, ...change } as WireRequest;
  try {
    checkRequest(s.platform, hosts, request);
    return '';
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    const { message, cause } = error as TypeError;
    expect(message).toMatch(/^advertising request: [A-Za-z ]+$/);
    expect(cause).toBeUndefined();
    return message.replace('advertising request: ', '');
  }
}

describe.each(PLATFORMS)('checkRequest of %s', (platform) => {
  it('takes every sample, with the whole table and with its own host alone', () => {
    for (const s of SAMPLES[platform]) {
      expect(refusal(s), s.request.url).toBe('');
      expect(refusal(s, {}, [new URL(s.request.url).hostname]), s.request.url).toBe('');
    }
  });

  it('refuses every method override, whatever its letter case', () => {
    for (const s of SAMPLES[platform]) {
      const overrides = s.swapped.filter((w) => w.what.startsWith('method override'));
      expect(overrides.length).toBeGreaterThanOrEqual(3);
      for (const { what, request } of overrides)
        expect(refusal({ ...s, request }), what).toBe('method override');
      const headers = { ...s.request.headers, 'X-HTTP-Method-Override': 'DELETE' };
      expect(refusal(s, { headers })).toBe('method override');
    }
  });

  it('refuses a host outside the caller’s list, and a list outside the table', () => {
    const [s] = SAMPLES[platform];
    if (!s) throw new Error('no sample');
    const host = new URL(s.request.url).hostname;
    expect(refusal(s, {}, [])).toBe('host');
    expect(
      refusal(
        s,
        {},
        HOSTS(platform).filter((h) => h !== host),
      ),
    ).toBe('host');
    for (const wide of ['*', '*.com', 'example.test', `x.${host}`, `*.${host}`, `${host}.`, ''])
      expect(refusal(s, {}, [host, wide]), wide).toBe('a host outside the table');
    for (const other of PLATFORMS.filter((p) => p !== platform))
      expect(refusal(s, {}, HOSTS(other)), other).toBe('a host outside the table');
  });
});

describe('the address', () => {
  const s = find('google', 'getAccount');
  const at = (url: string) => refusal(s, { url });
  const PATH = '/v26/customers/1111111111/googleAds:search';

  it('is https on a plain host, without port, user or fragment', () => {
    for (const url of [
      `http://googleads.googleapis.com${PATH}`,
      `https://googleads.googleapis.com:443${PATH}`,
      `https://googleads.googleapis.com:8443${PATH}`,
      `https://me@googleads.googleapis.com${PATH}`,
      `https://me:word@googleads.googleapis.com${PATH}`,
      `https://googleads.googleapis.com.${PATH}`,
      `https://GoogleAds.googleapis.com${PATH}`,
      `https://googleads.googleapis.com${PATH}#x`,
      `https://googleads.googleapis.com${PATH}#`,
      'https://googleads.googleapis.com',
      'https://googleads.googleapis.com?x=1',
      `//googleads.googleapis.com${PATH}`,
      'https://[::1]/x',
      'https://',
      '',
    ])
      expect(at(url), url).toBe('address');
    expect(refusal(s, { url: undefined })).toBe('address');
  });

  it('has a path that nobody has to rewrite', () => {
    for (const path of ['/a/../b', '/a/%2e%2E/b', '/./b', '/a\\b', '/a b', '/a\tb', '/a\nb', '/ä'])
      expect(at(`https://googleads.googleapis.com${path}`), path).toBe('address');
  });

  it('is on a host of the platform, not on one that looks like it', () => {
    for (const host of [
      'evil.test',
      'googleads.googleapis.com.evil.test',
      'xgoogleads.googleapis.com',
      'x.googleads.googleapis.com',
    ])
      expect(at(`https://${host}${PATH}`), host).toBe('host');
    const download = find('microsoft', 'downloadReport');
    const blob = (host: string) => refusal(download, { url: `https://${host}/reports/x.zip` });
    expect(blob('a.b.blob.core.windows.net')).toBe('');
    expect(blob('blob.core.windows.net')).toBe('host');
    expect(blob('xblob.core.windows.net')).toBe('host');
    expect(refusal(download, {}, ['fakereports0001.blob.core.windows.net'])).toBe('');
    expect(refusal(download, {}, ['*.fakereports0001.blob.core.windows.net'])).toBe('host');
  });

  it('sends a body as the JSON it was read as, and as nothing else', () => {
    const { headers } = s.request;
    const typed = (type?: string) => {
      const { 'content-type': _, ...rest } = headers;
      return refusal(s, { headers: type === undefined ? rest : { ...rest, 'Content-Type': type } });
    };
    for (const type of ['application/json', 'application/json; charset=utf-8', 'Application/JSON'])
      expect(typed(type), type).toBe('');
    for (const type of [
      undefined,
      'application/x-www-form-urlencoded',
      'multipart/form-data; boundary=x',
      'text/plain',
      'application/json; charset=utf-16',
      'application/json, application/x-www-form-urlencoded',
      'application/jsonp',
    ])
      expect(typed(type), type).toBe('content type');
  });

  it('has no query at Google', () => {
    expect(at(`https://googleads.googleapis.com${PATH}?$httpMethod=DELETE`)).toBe('query');
    expect(at(`https://googleads.googleapis.com${PATH}?`)).toBe('query');
  });

  it('is taken apart as written', () => {
    expect(addressParts('https://a.test/b%2Fc/?d=%20&e')).toEqual({
      host: 'a.test',
      path: '/b%2Fc/',
      query: 'd=%20&e',
    });
    expect(addressParts('https://a.test/{{secret:clientId}}/x')?.query).toBeNull();
  });
});

describe('the placeholders', () => {
  const bearer = 'Bearer {{secret:oauthAccessToken}}';

  it('are exactly the listed ones', () => {
    const s = find('google', 'getAccount');
    const { url, headers } = s.request;
    expect(refusal(s, { secrets: [] })).toBe('placeholders');
    expect(refusal(s, { secrets: ['oauthAccessToken', 'oauthAccessToken'] })).toBe('placeholders');
    expect(refusal(s, { secrets: ['oauthAccessToken', 'clientId'] })).toBe('placeholders');
    expect(refusal(s, { secrets: ['clientId'] })).toBe('placeholders');
    expect(refusal(s, { headers: {} })).toBe('placeholders');
    for (const broken of [
      '{{secret:oauthAccessToken',
      '{{secret:}}',
      '{{secret:a b}}',
      '{{secret:{{x}}',
    ])
      expect(refusal(s, { headers: { ...headers, x: broken } }), broken).toBe('placeholders');
    expect(refusal(s, { url: `${url}?key={{secret:appSecretProof}}` })).toBe('placeholders');
  });

  it('are secrets the platform has', () => {
    const has: Record<BuiltAdsPlatform, WireSecretName[]> = {
      google: ['oauthAccessToken'],
      meta: ['oauthAccessToken', 'appSecretProof'],
      microsoft: ['oauthAccessToken', 'developerToken'],
      tiktok: ['oauthAccessToken', 'clientId'],
      linkedin: ['oauthAccessToken'],
    };
    const names = ['oauthAccessToken', 'developerToken', 'clientId', 'appSecretProof'] as const;
    for (const platform of PLATFORMS)
      for (const name of [...names, 'refreshToken', 'appSecret', 'constructor']) {
        const s = find(platform, 'getAccount');
        const url = s.request.url.split('?')[0];
        const headers = {
          ...(platform === 'linkedin' ? LINKEDIN_HEADERS : {}),
          x: `{{secret:${name}}}`,
          'content-type': 'application/json',
        };
        const answer = refusal(s, { url, headers, secrets: [name] });
        const known = (has[platform] as string[]).includes(name);
        expect(answer, `${platform} ${name}`).toBe(
          known ? '' : 'a secret the platform does not have',
        );
      }
  });

  it('never go to a download host', () => {
    const s = find('microsoft', 'downloadReport');
    const secrets = ['oauthAccessToken'];
    expect(refusal(s, { headers: { authorization: bearer }, secrets })).toBe(
      'a secret for a download host',
    );
    const url = 'https://x.blob.core.windows.net/{{secret:oauthAccessToken}}';
    expect(refusal(s, { url, secrets })).toBe('a secret for a download host');
  });

  it('go to www.linkedin.com only below /dms-uploads/', () => {
    const s = find('linkedin', 'uploadImage');
    const to = (path: string) =>
      refusal(s, {
        url: `https://www.linkedin.com${path}`,
        headers: { authorization: bearer },
        secrets: ['oauthAccessToken'],
      });
    expect(to('/dms-uploads/C5600FAKE/uploaded-image/0?ca=x')).toBe('');
    for (const path of [
      '/',
      '/dms-uploads',
      '/dms-uploadsx/1',
      '/DMS-uploads/1',
      '/x/dms-uploads/1',
      '/dms-uploads/..%2Fx',
      '/dms-uploads/%2e%2e%5cx',
    ])
      expect(to(path), path).toBe('a secret for this path');
    const bare = { url: 'https://www.linkedin.com/feed', headers: {}, secrets: [] };
    // No upload: the versions have to be there, and no wire builds such a request.
    expect(refusal(s, { ...bare, method: 'GET', body: undefined })).toBe('version');
  });

  it('do not stand in a body, as text or as bytes', () => {
    const s = find('tiktok', 'setEndDay');
    const body = '{"x":"{{secret:oauthAccessToken}}"}';
    expect(refusal(s, { body })).toBe('a placeholder in the body');
    expect(refusal(s, { body: Buffer.from(body) })).toBe('a placeholder in the body');
    expect(refusal(s, { body: '{"x":"{{secret:"}' })).toBe('a placeholder in the body');
  });
});

describe('headers, methods and sizes', () => {
  const s = find('linkedin', 'setStatus');
  const { headers } = s.request;

  it('refuses a header that is repeated or cannot be sent', () => {
    expect(refusal(s, { headers: { ...headers, 'linkedin-version': '1' } })).toBe(
      'header repeated',
    );
    expect(refusal(s, { headers: { ...headers, x: 'a\r\nb: c' } })).toBe('header');
    expect(refusal(s, { headers: { ...headers, 'a b': 'c' } })).toBe('header');
    expect(refusal(s, { headers: { ...headers, x: 1 } })).toBe('header');
  });

  it('takes the version of LinkedIn and of its notation only as its wire writes them', () => {
    const upload = find('linkedin', 'uploadImage');
    for (const [name, right] of Object.entries(LINKEDIN_HEADERS)) {
      const rest = Object.entries(headers).filter(([key]) => key.toLowerCase() !== name);
      const others = Object.fromEntries(rest);
      expect(refusal(s, { headers: others }), name).toBe('version');
      expect(refusal(s, { headers: { ...others, [name]: right } }), name).toBe('');
      const uploading = (value: string) => ({ ...upload.request.headers, [name]: value });
      expect(refusal(upload, { headers: uploading(right) }), name).toBe('');
      for (const value of ['', '1', `${right} `, `${right},${right}`, 'constructor']) {
        expect(refusal(s, { headers: { ...others, [name]: value } }), value).toBe('version');
        expect(refusal(upload, { headers: uploading(value) }), value).toBe('version');
      }
    }
    // Only an upload may have none, not every address of its host.
    for (const path of ['/rest/adAccounts/511111111', '/', '/dms-uploads', '/DMS-uploads/x']) {
      const bare = { url: `https://www.linkedin.com${path}`, headers: {}, secrets: [] };
      expect(refusal(s, { ...bare, method: 'GET', body: undefined }), path).toBe('version');
    }
    // The other platforms have no such header, and nobody looks for one there.
    expect(refusal(find('google', 'getAccount'))).toBe('');
  });

  it('takes LinkedIn’s own method header only as its wire sends it', () => {
    const name = 'X-RestLi-Method';
    for (const value of ['DELETE', 'BATCH_DELETE', 'BATCH_GET', 'partial_update', 'constructor'])
      expect(refusal(s, { headers: { ...headers, [name]: value } }), value).toBe('method override');
    expect(refusal(s, { headers: { ...headers, [name]: 'FINDER' } })).toBe('method override');
    expect(refusal(s, { method: 'GET', body: undefined })).toBe('method override');
    const google = find('google', 'getAccount');
    const plus = { ...google.request.headers, [name]: 'FINDER' };
    expect(refusal(google, { headers: plus })).toBe('method override');
  });

  it('takes exactly five pairs of that header and a method', () => {
    const name = 'X-RestLi-Method';
    const kinds = `GET BATCH_GET GET_ALL FINDER BATCH_FINDER CREATE BATCH_CREATE UPDATE BATCH_UPDATE
      PARTIAL_UPDATE BATCH_PARTIAL_UPDATE DELETE BATCH_DELETE ACTION OPTIONS`.split(/\s+/);
    const small = kinds.map((kind) => kind.toLowerCase());
    const values = [
      ...kinds,
      ...small,
      'Delete',
      ' DELETE',
      'DELETE ',
      'DELETE,GET',
      '',
      '__proto__',
    ];
    const taken: string[] = [];
    for (const value of values)
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        const answer = refusal(s, { method, headers: { ...headers, [name]: value } });
        if (answer === '') taken.push(`${value} ${method}`);
        else expect(answer, `${value} ${method}`).toBe('method override');
        // At another platform none, whatever the method.
        const google = find('google', 'getAccount');
        const plus = { ...google.request.headers, [name]: value };
        expect(refusal(google, { method, headers: plus }), value).toBe('method override');
      }
    expect(taken.sort()).toEqual([
      'BATCH_CREATE POST',
      'BATCH_PARTIAL_UPDATE POST',
      'DELETE DELETE',
      'FINDER GET',
      'PARTIAL_UPDATE POST',
    ]);
  });

  it('takes the five methods', () => {
    for (const method of ['HEAD', 'OPTIONS', 'TRACE', 'get', ''])
      expect(refusal(s, { method }), method).toBe('method');
  });

  it('holds body and limits to the contract', () => {
    const upload = find('google', 'uploadImage');
    const body = (bytes: number) => ({ body: new Uint8Array(bytes) });
    expect(refusal(s, body(262_144))).toBe('');
    expect(refusal(s, body(262_145))).toBe('body too large');
    expect(refusal(s, { body: 'ä'.repeat(131_073) })).toBe('body too large');
    expect(refusal(upload, body(6_291_456))).toBe('');
    expect(refusal(upload, body(6_291_457))).toBe('body too large');
    expect(refusal(s, { ...body(11), maxRequestBytes: 10 })).toBe('body too large');
    for (const size of [0, -1, 1.5, Number.NaN, '5', 6_291_457])
      expect(refusal(s, { maxRequestBytes: size }), String(size)).toBe('maxRequestBytes');
    for (const size of [0, 1.5, 8_388_609])
      expect(refusal(s, { maxResponseBytes: size }), String(size)).toBe('maxResponseBytes');
    expect(refusal(s, { maxResponseBytes: 8_388_608 })).toBe('');
    expect(refusal(s, { body: { a: 1 } })).toBe('body');
  });
});

describe('Meta’s own overrides', () => {
  const s = find('meta', 'setStatus');

  it('are found under every way to write the member', () => {
    for (const name of [
      'method',
      'METHOD',
      'm%65thod',
      'batch',
      'batch[0]',
      '+method',
      'batch%5B%5D',
    ])
      expect(refusal(s, { url: `${s.request.url}&${name}=delete` }), name).toBe('method override');
    expect(refusal(s, { url: `${s.request.url}&%ZZ=1` })).toBe('method override');
    for (const body of ['{"Method":"delete"}', '{"batch[0]":1}', '{"a":1,"batch":[]}'])
      expect(refusal(s, { body }), body).toBe('method override');
  });

  it('cannot hide in a body that is no JSON object', () => {
    for (const body of [
      'method=delete',
      '[{"method":"delete"}]',
      '',
      'null',
      new Uint8Array([255]),
    ])
      expect(refusal(s, { body })).toBe('body');
  });

  it('has no second credential', () => {
    const text = 'a second credential';
    expect(refusal(s, { url: `${s.request.url}&access_token=other` })).toBe(text);
    expect(refusal(s, { url: `${s.request.url}&Access%5FToken=other` })).toBe(text);
    expect(refusal(s, { body: '{"access_token":"other"}' })).toBe(text);
    // Reading the token of a Page (Q41.425) names it as a value.
    const read = { method: 'GET', body: undefined, url: `${s.request.url}&fields=access_token` };
    expect(refusal(s, read)).toBe('');
  });

  it('a value that is called so is none', () => {
    expect(refusal(s, { body: '{"name":"method","inner":{"batch":1}}' })).toBe('');
  });
});

describe('checkBodyForSecrets', () => {
  const value = 'EAAB+marked/token=="ü"~1';
  const s = find('meta', 'createCampaign');
  const refused = (body: WireRequest['body'], values = ['another-value', value]) => {
    try {
      checkBodyForSecrets({ ...s.request, body }, values);
      return false;
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toBe('advertising request: a credential in the body');
      return true;
    }
  };

  it('finds a value in every form, in text and in bytes', () => {
    const forms = secretForms(value);
    expect(forms.length).toBeGreaterThan(10);
    for (const form of forms) {
      // The UTF-8 bytes of a form, read one by one, are bytes only: as text they are another word.
      if (/^[ -~]*$/.test(form) || form === value)
        expect(refused(`{"x":"before${form}after"}`), form).toBe(true);
      expect(refused(Buffer.from(`before${form}after`, 'latin1')), form).toBe(true);
    }
    expect(refused(JSON.stringify({ x: value }))).toBe(true);
  });

  it('lets every sample pass, and a request without a body or a value', () => {
    for (const platform of PLATFORMS)
      for (const { request } of SAMPLES[platform]) checkBodyForSecrets(request, [value]);
    expect(refused(undefined)).toBe(false);
    expect(refused('{"x":1}', [''])).toBe(false);
  });
});
