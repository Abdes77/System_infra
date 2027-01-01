// Scrubbing of free text (F-12): the patterns the platform took from the owner's customer-support
// code (phone numbers, bearer/basic/token credentials, key=value credentials, long opaque keys).
// The older patterns are tested by packages/server/test/security/F-12-scrub.test.ts.
import { describe, expect, it } from 'vitest';
import { scrubError, scrubSecrets } from '../../src/adapters/scrub.ts';
import { cleanText } from '../../src/middleware/stack.ts';
import { newWebhookSecret } from '../../src/webhooks/sign.ts';

const PNPM_FRAME =
  '/app/node_modules/.pnpm/@opentelemetry+api@1.9.0_f945e731a61c1a37cecbbe15b9dc65df/node_modules/@opentelemetry/api/build/src/index.js';
const CHUNK = '/app/assets/WorkflowBuilderCanvas-DkQ7f2Ra.js';
const HEX32 = 'a1b2c3d4a1b2c3d4a1b2c3d4a1b2c3d4';
const UUID = '550e8400-e29b-41d4-a716-446655440000';
const READABLE =
  'turn 550e8400-e29b-41d4-a716-446655440000 failed at 2026-11-13T10:00:00.000Z with code 131047 in pipeline-send-message-failed';

describe('scrubSecrets: patterns taken from the owner’s code', () => {
  it('removes emails, phone numbers, tokens and URL queries', () => {
    const text =
      'Send to jane.doe@example.com or call (303) 555-0142, +1 720-555-0199 or +447700900123; Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc; token=sk-ant-api03-AbCdEf123456; https://graph.facebook.com/v27.0/me?access_token=EAAB123secret&x=1';
    for (const out of [scrubSecrets(text), cleanText(text), scrubError(new Error(text))]) {
      for (const leak of [
        'jane.doe',
        '555-0142',
        '720-555-0199',
        '447700900123',
        'eyJhbGci',
        'sk-ant',
        'EAAB123secret',
      ]) {
        expect([leak, out.includes(leak)]).toEqual([leak, false]);
      }
      expect(out).toContain('[email]');
      expect(out).toContain('[phone]');
      expect(out).toContain('Bearer [secret]');
    }
    // The query part of a URL is cut by cleanText (stripQueries), not by scrubSecrets.
    expect(cleanText(text)).toContain('https://graph.facebook.com/v27.0/me');
    expect(cleanText(text)).not.toContain('access_token');
    expect(cleanText(text)).not.toContain('x=1');
  });

  it('keeps ids, dates, codes and event names readable', () => {
    expect(scrubSecrets(READABLE)).toBe(READABLE);
    expect(cleanText(READABLE)).toBe(READABLE);
    expect(scrubSecrets('nothing to hide: 12345 abcdef')).toBe('nothing to hide: 12345 abcdef');
  });

  it('removes long opaque strings such as API keys and widget keys', () => {
    expect(scrubSecrets('key hsrb_1a2b3c4d_Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2Ji1Hg0Fe9Dc8Ba7')).toBe(
      'key [secret]',
    );
    expect(scrubSecrets('wpk_a1b2c3d4e5f6g7h8i9j0k1l2')).toBe('[secret]');
    expect(cleanText('wpk_a1b2c3d4e5f6g7h8i9j0k1l2')).toBe('[secret]');
  });

  it('removes phone numbers in their usual spellings', () => {
    expect(scrubSecrets('call (303) 555-0142 now')).toBe('call [phone] now');
    expect(scrubSecrets('call 303.555.0142.')).toBe('call [phone].');
    expect(scrubSecrets('+1 720-555-0199')).toBe('[phone]');
    expect(scrubSecrets('x +447700900123 y')).toBe('x [phone] y');
    expect(scrubSecrets('+44 7700 900 123')).toBe('[phone]');
  });

  it('turns bare runs of 10 and 11 digits into a phone marker', () => {
    expect(scrubSecrets('id 3035550142 done')).toBe('id [phone] done');
    expect(scrubSecrets('id 13035550142 done')).toBe('id [phone] done');
    // Other lengths stay.
    expect(scrubSecrets('code 131047 and 123456789 and 303555014299')).toBe(
      'code 131047 and 123456789 and 303555014299',
    );
  });

  it('keeps the scheme word of bearer, basic and token credentials', () => {
    expect(scrubSecrets('Authorization: Bearer abc.def-123_456')).toBe(
      'Authorization: Bearer [secret]',
    );
    expect(scrubSecrets('basic dXNlcjpwYXNzd29yZA==')).toBe('basic [secret]');
    expect(scrubSecrets('TOKEN abcdefgh12345')).toBe('TOKEN [secret]');
    // A short word after the scheme is not a credential.
    expect(scrubSecrets('a token expired')).toBe('a token expired');
  });

  it('keeps the name and separator of key=value credentials', () => {
    expect(scrubSecrets('api_key=sk-ant-api03-AbCd123456 next')).toBe('api_key=[secret] next');
    expect(scrubSecrets('password: hunter2x')).toBe('password: [secret]');
    expect(scrubSecrets('{"client_secret":"abc123","x":1}')).toBe(
      '{"client_secret":"[secret]","x":1}',
    );
    expect(scrubSecrets('access-token = abc&x=1')).toBe('access-token = [secret]&x=1');
    expect(scrubSecrets('signature=abcd; other=1')).toBe('signature=[secret]; other=1');
    // A value an older pattern already replaced keeps its marker.
    const token = 'a1b2c3d4'.repeat(8);
    expect(scrubSecrets(`GET /x?token=${token}&a=1`)).toBe('GET /x?token=[token]&a=1');
    expect(scrubSecrets('password: jane@example.com')).toBe('password: [email]');
    expect(scrubSecrets('{"secret":"sk_live_abc123"}')).toBe('{"secret":"[secret]"}');
    // A value that only starts with a marker is still replaced whole.
    expect(scrubSecrets(`token=${token}x9`)).toBe('token=[secret]');
  });

  it('leaves a 32-character hex string, UUIDs, frame paths and chunk names as they are', () => {
    for (const keep of [
      HEX32,
      UUID,
      PNPM_FRAME,
      CHUNK,
      `at ${CHUNK}:1:2`,
      '/app/node_modules/pkg/i.js',
    ]) {
      expect([keep, scrubSecrets(keep)]).toEqual([keep, keep]);
      expect([keep, cleanText(keep)]).toEqual([keep, keep]);
    }
    // Letters followed by a 32-character hex id (job and tenant names) stay too.
    for (const keep of [
      'job jobreport.t01a283c8541b717483e6be68a3768f77 failed',
      'staff.jobreport01a283c82d717672a1f87a36a8ada177',
    ]) {
      expect([keep, scrubSecrets(keep)]).toEqual([keep, keep]);
    }
    // 64 hex is still a token; 128 hex is not.
    expect(scrubSecrets('a1b2c3d4'.repeat(8))).toBe('[token]');
    expect(scrubSecrets('a1b2c3d4'.repeat(16))).toBe('a1b2c3d4'.repeat(16));
  });

  it('removes a whole whsec_ signing secret, with its +, / and = characters', () => {
    const secrets = [
      'whsec_ab+cd/efGH+ij/klMN+op/qrST+uv/wxYZ0123456=',
      'whsec_+/abc/+def==',
      'whsec_/x',
      newWebhookSecret(),
    ];
    for (const secret of secrets) {
      expect(scrubSecrets(`signing with ${secret} failed`)).toBe('signing with [secret] failed');
      expect(scrubSecrets(`{"current":"${secret}"}`)).toBe('{"current":"[secret]"}');
      expect(scrubSecrets(`secret=${secret}&x=1`)).toBe('secret=[secret]&x=1');
      expect(cleanText(`old ${secret}, new ${secret}`)).toBe('old [secret], new [secret]');
      expect(scrubError(new Error(secret))).not.toContain(secret.slice('whsec_'.length));
    }
  });

  it('removes a whole whsec_ signing secret also when a letter, a digit or an escape touches it', () => {
    const secrets = Array.from({ length: 200 }, () => newWebhookSecret());
    for (const secret of ['whsec_ab+cd/efGH+ij/klMN+op/qrST+uv/wxYZ0123456=', ...secrets]) {
      expect(scrubSecrets(`x${secret}`)).toBe('x[secret]');
      expect(scrubSecrets(`id_${secret}`)).toBe('id_[secret]');
      expect(scrubSecrets(`7${secret}`)).toBe('7[secret]');
      expect(scrubSecrets(`%20${secret}`)).toBe('%20[secret]');
      expect(scrubSecrets(JSON.stringify({ message: `bad\n${secret}` }))).toBe(
        '{"message":"bad\\n[secret]"}',
      );
    }
  });

  it('leaves the output of the older patterns as it was', () => {
    const token = 'a1b2c3d4'.repeat(8);
    expect(
      scrubSecrets(
        `failed for a@b.co with ${token} at postgres://erp_client:pw@db/x using sk_test_abc123 and whsec_xyz`,
      ),
    ).toBe(
      'failed for [email] with [token] at postgres://[credentials]@db/x using [secret] and [secret]',
    );
  });
});

describe('scrubSecrets and scrubError take linear time', () => {
  const N = 2 * 1024 * 1024;
  const repeated = (unit: string) => `${unit.repeat(Math.ceil(N / unit.length))}!`;
  const inputs: Array<[string, string]> = [
    ['bearer + a', `Bearer ${'a'.repeat(N)}`],
    ['api_key= + A', `api_key=${'A'.repeat(N)}`],
    ['a', 'a'.repeat(N)],
    ['1-1.1 1(1)', repeated('1-1.1 1(1)')],
    ['+1 (1', repeated('+1 (1')],
    ...['1', '1-', '+1', '(1', 'bearer ', 'token=', 'a1', 'api_key: ', '1 ', 'whsec_/+'].map(
      (unit): [string, string] => [unit, repeated(unit)],
    ),
  ];
  for (const [name, text] of inputs) {
    it(`2 MiB of ${JSON.stringify(name)} in under 2 s`, { timeout: 30_000 }, () => {
      for (const run of [() => scrubSecrets(text), () => scrubError(new Error(text))]) {
        const started = performance.now();
        run();
        expect(performance.now() - started).toBeLessThan(2000);
      }
    });
  }
});
