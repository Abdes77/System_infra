// The secret values of one request and the cleaning of its answer (autobuild/SPEC.md Q41.421, step
// TADHS12): no network, no database. All values are invented.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import {
  appSecretProof,
  cleanAnswer,
  secretForms,
  wireSecrets,
} from '../../../src/advertising/transport/secrets.ts';
import type { WireSecretName } from '../../../src/advertising/transport/wire-types.ts';
import { SAMPLES } from './requests.ts';

const TOKEN = 'marked-access/token+one~"x"';
const PLATFORMS = Object.keys(ADS_PLATFORMS) as BuiltAdsPlatform[];
const env = (name: string) => `marked-${name.toLowerCase()}`;
const ALL_NAMES = PLATFORMS.flatMap((p) => ADS_PLATFORMS[p].env);

beforeEach(() => {
  for (const name of ALL_NAMES) vi.stubEnv(name, env(name));
});
afterEach(() => vi.unstubAllEnvs());

const failure = (run: () => unknown): string => {
  try {
    run();
    return '';
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).cause).toBeUndefined();
    return `${(error as Error).message}\n${(error as Error).stack}`;
  }
};

describe('appSecretProof', () => {
  it('is the hex HMAC-SHA256 of the token with the app secret as key', () => {
    // RFC 4231, test case 2.
    expect(appSecretProof('what do ya want for nothing?', 'Jefe')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });
});

describe('wireSecrets', () => {
  it('gives the gate exactly the values a request names', () => {
    for (const platform of PLATFORMS)
      for (const { request } of SAMPLES[platform]) {
        const { gate, all } = wireSecrets(platform, request.secrets, TOKEN);
        expect(Object.keys(gate).sort()).toEqual([...request.secrets].sort());
        expect(all).toEqual(expect.arrayContaining(Object.values(gate)));
        for (const value of Object.values(gate)) {
          expect(value).not.toContain('_secret');
          expect(value).not.toBe('');
        }
      }
  });

  it('knows what each value was made from', () => {
    const secret = env('OAUTH_META_ADS_SECRET');
    const proof = appSecretProof(TOKEN, secret);
    expect(wireSecrets('meta', ['oauthAccessToken', 'appSecretProof'], TOKEN)).toEqual({
      gate: { oauthAccessToken: TOKEN, appSecretProof: proof },
      all: [TOKEN, secret, proof],
    });
    expect(wireSecrets('microsoft', ['developerToken'], TOKEN)).toEqual({
      gate: { developerToken: env('ADS_MICROSOFT_DEVELOPER_TOKEN') },
      all: [TOKEN, env('ADS_MICROSOFT_DEVELOPER_TOKEN')],
    });
    expect(wireSecrets('tiktok', ['clientId'], TOKEN).gate).toEqual({
      clientId: env('OAUTH_TIKTOK_ADS_ID'),
    });
    expect(wireSecrets('google', [], TOKEN)).toEqual({ gate: {}, all: [TOKEN] });
  });

  it('reads the environment at each use', () => {
    vi.stubEnv('OAUTH_META_ADS_SECRET', 'another');
    expect(wireSecrets('meta', ['appSecretProof'], TOKEN).gate.appSecretProof).toBe(
      appSecretProof(TOKEN, 'another'),
    );
  });

  it('refuses with a fixed text what it cannot give', () => {
    const names: [BuiltAdsPlatform, WireSecretName, string][] = [
      ['meta', 'appSecretProof', 'OAUTH_META_ADS_SECRET'],
      ['microsoft', 'developerToken', 'ADS_MICROSOFT_DEVELOPER_TOKEN'],
      ['tiktok', 'clientId', 'OAUTH_TIKTOK_ADS_ID'],
    ];
    for (const [platform, name, variable] of names) {
      for (const blank of ['', '  ']) {
        vi.stubEnv(variable, blank);
        const text = failure(() => wireSecrets(platform, [name], TOKEN));
        expect(text).toContain('advertising secrets: not configured');
        expect(text).not.toContain('marked');
      }
      vi.stubEnv(variable, env(variable));
      const text = failure(() => wireSecrets('google', [name], TOKEN));
      expect(text).toContain('advertising secrets: not a secret of the platform');
      expect(text).not.toContain('marked');
    }
    expect(failure(() => wireSecrets('google', ['oauthAccessToken'], ''))).toContain(
      'advertising secrets: no access token',
    );
  });
});

describe('secretForms', () => {
  it('has every form a value comes back in', () => {
    const value = 'a/b+c "ü" \\?>';
    const forms = secretForms(value);
    const base64 = Buffer.from(value).toString('base64');
    const json = JSON.stringify(value).slice(1, -1);
    for (const form of [
      value,
      encodeURI(value),
      encodeURIComponent(value),
      encodeURIComponent(value).replace(/%[0-9A-F]{2}/g, (x) => x.toLowerCase()),
      json,
      json.replaceAll('/', '\\/'),
      base64,
      base64.replace(/=+$/, ''),
      encodeURIComponent(base64),
      Buffer.from(value).toString('base64url'),
      Buffer.from(value).toString('latin1'),
    ])
      expect(forms).toContain(form);
    expect(new Set(forms).size).toBe(forms.length);
  });

  it('has what the JSON of Google and Microsoft makes of a value, and its base64 in a longer text', () => {
    const forms = secretForms('a/b+c="ü"&<x>');
    for (const form of [
      // Gson; System.Text.Json; an encoder that keeps to ASCII, with and without `\/`.
      'a/b+c\\u003d\\"ü\\"\\u0026\\u003cx\\u003e',
      'a/b\\u002Bc=\\u0022\\u00FC\\u0022\\u0026\\u003Cx\\u003E',
      'a/b+c=\\"\\u00fc\\"&<x>',
      'a\\/b+c=\\"\\u00fc\\"&<x>',
    ])
      expect(forms, form).toContain(form);
    const token = 'ya29.marked-token_1';
    const all = secretForms(token);
    for (const before of ['', 'B', 'Bearer ', 'id:'])
      for (const after of ['', '\n', ':x', '"}']) {
        const text = Buffer.from(`${before}${token}${after}`).toString('base64');
        expect(
          all.some((form) => text.includes(form)),
          text,
        ).toBe(true);
      }
  });

  it('has none for nothing, and does not stumble over half a character', () => {
    expect(secretForms('')).toEqual([]);
    expect(secretForms('x\ud800')).toContain('x\ud800');
  });
});

describe('cleanAnswer', () => {
  const secret = env('OAUTH_META_ADS_SECRET');
  const proof = appSecretProof(TOKEN, secret);
  const values = [TOKEN, secret, proof];
  const answer = (headers: Record<string, string>, body: string | Uint8Array) => ({
    status: 400,
    headers,
    body: typeof body === 'string' ? new TextEncoder().encode(body) : body,
  });

  it('takes every form of every value out of headers and bytes', () => {
    for (const form of values.flatMap(secretForms)) {
      const bytes = Buffer.from(`before ${form} after`, 'latin1');
      const clean = cleanAnswer(answer({ 'x-debug': `is ${form}!` }, bytes), values);
      expect(clean.status).toBe(400);
      expect(clean.headers['x-debug']).toBe('is [secret]!');
      expect(Buffer.from(clean.body).toString('latin1')).toBe('before [secret] after');
    }
  });

  it('cleans an answer in which the vendor sends the token and the proof back', () => {
    const body = JSON.stringify({
      error: { message: `Bad token ${TOKEN}`, url: `/me?p=${proof}` },
    });
    const { body: clean } = cleanAnswer(answer({}, body), values);
    const text = new TextDecoder().decode(clean);
    expect(JSON.parse(text)).toEqual({
      error: { message: 'Bad token [secret]', url: '/me?p=[secret]' },
    });
  });

  it('drops the cookies and leaves everything else as it was', () => {
    const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
    const whole = Buffer.concat([Buffer.from('skip'), bytes]);
    const headers = { 'Set-Cookie': 'a=b', 'set-cookie': 'c=d', 'retry-after': '3' };
    const clean = cleanAnswer(answer(headers, whole.subarray(4)), values);
    expect(clean.headers).toEqual({ 'retry-after': '3' });
    expect([...clean.body]).toEqual([...bytes]);
    expect(cleanAnswer(answer({}, ''), []).body).toHaveLength(0);
  });
});
