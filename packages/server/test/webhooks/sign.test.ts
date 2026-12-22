// The Standard Webhooks signature of both directions (design part 9, 3.2). The cases of the block
// "webhook signatures" are taken from the owner's customer-support code and rewritten for this
// format (THIRD_PARTY.md). No database and no network.
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  newWebhookSecret,
  SVIX_HEADERS,
  signWebhook,
  verifySignature,
  verifyWebhookSignature,
  WEBHOOK_HEADERS,
} from '../../src/webhooks/sign.ts';

const KEY = Buffer.from('erp-webhooks-own-vector-key-0001');
const SECRET = `whsec_${KEY.toString('base64')}`;
const OTHER = `whsec_${Buffer.from('erp-webhooks-own-vector-key-0002').toString('base64')}`;
const ID = 'msg_vector_1';
const NOW = 1_794_495_600;
const BODY = '{"type":"record.created"}';

/** The three headers of a call signed with `secrets` at `timestamp`. */
function signed(secrets: string[] = [SECRET], body = BODY, timestamp = NOW) {
  return {
    'webhook-id': ID,
    'webhook-timestamp': String(timestamp),
    'webhook-signature': signWebhook(secrets, ID, timestamp, body),
  };
}

const verify = (headers: Record<string, string>, body = BODY, now = NOW, secret = SECRET) =>
  verifyWebhookSignature(secret, headers, body, now);

describe('the format', () => {
  it('names the headers of Standard Webhooks and of Svix', () => {
    expect(WEBHOOK_HEADERS).toEqual({
      id: 'webhook-id',
      timestamp: 'webhook-timestamp',
      signature: 'webhook-signature',
    });
    expect(SVIX_HEADERS).toEqual({
      id: 'svix-id',
      timestamp: 'svix-timestamp',
      signature: 'svix-signature',
    });
  });

  it('makes whsec_ secrets of 32 random bytes in standard base64', () => {
    const secrets = Array.from({ length: 50 }, newWebhookSecret);
    for (const secret of secrets) {
      expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
      expect(Buffer.from(secret.slice('whsec_'.length), 'base64')).toHaveLength(32);
    }
    expect(new Set(secrets).size).toBe(secrets.length);
  });

  it('is the HMAC-SHA256 of "<id>.<timestamp>.<body>" under the decoded secret', () => {
    const own = createHmac('sha256', KEY).update(`${ID}.${NOW}.${BODY}`).digest('base64');
    expect(signWebhook([SECRET], ID, NOW, BODY)).toBe(`v1,${own}`);
    // Our own vector, fixed, so that a change of the format cannot pass unseen.
    expect(own).toBe('ETPsUtiMygUVfy/2mGP8OznOWFHPMspm5hsnlvql9sA=');
    // The text of the secret is not the key: only the bytes its base64 stands for.
    const wrongKey = createHmac('sha256', SECRET).update(`${ID}.${NOW}.${BODY}`).digest('base64');
    expect(verify({ ...signed(), 'webhook-signature': `v1,${wrongKey}` })).toBe(false);
  });

  it('refuses to sign with no secret or an unusable one, without naming it', () => {
    expect(() => signWebhook([], ID, NOW, BODY)).toThrow('webhooks: no signing secret');
    for (const secrets of [[''], ['whsec_'], ['whsec_not base64!'], [SECRET, 'whsec_bad!']]) {
      expect(() => signWebhook(secrets, ID, NOW, BODY)).toThrow(
        /^webhooks: the signing secret is not a whsec_ base64 key$/,
      );
    }
  });
});

describe('webhook signatures', () => {
  it('verifies its own signature over the raw body', () => {
    const secret = newWebhookSecret();
    const headers = signed([secret]);
    expect(headers['webhook-signature']).toMatch(/^v1,[A-Za-z0-9+/]{43}=$/);
    expect(verifyWebhookSignature(secret, headers, BODY, NOW)).toBe(true);
    const upper = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toUpperCase(), v]));
    expect(verifyWebhookSignature(secret, upper, BODY, NOW)).toBe(true);
  });

  it('refuses a changed body, another secret, a replay after five minutes and junk', () => {
    const headers = signed();
    expect(verify(headers)).toBe(true);
    expect(verify(headers, `${BODY} `)).toBe(false);
    expect(verify(headers, BODY, NOW, OTHER)).toBe(false);
    expect(verify(headers, BODY, NOW + 300)).toBe(true);
    expect(verify(headers, BODY, NOW + 301)).toBe(false);
    expect(verify(headers, BODY, NOW - 301)).toBe(false);
    // The timestamp is signed: moving it forward breaks the signature.
    const later = NOW + 301;
    expect(verify({ ...headers, 'webhook-timestamp': String(later) }, BODY, later)).toBe(false);
    // So is the id.
    expect(verify({ ...headers, 'webhook-id': 'msg_vector_2' })).toBe(false);
  });

  it('refuses missing, oversized and junk headers, and never throws', () => {
    const good = signed();
    const junk: Record<string, string>[] = [
      {},
      { 'webhook-timestamp': good['webhook-timestamp'], 'webhook-signature': 'v1,AAAA' },
      { ...good, 'webhook-id': '' },
      { ...good, 'webhook-id': 'x'.repeat(10_000) },
      { ...good, 'webhook-id': 'with space' },
      { ...good, 'webhook-id': 123 as unknown as string },
      { ...good, 'webhook-timestamp': '' },
      { ...good, 'webhook-timestamp': 'yesterday' },
      { ...good, 'webhook-timestamp': `${NOW}.5` },
      { ...good, 'webhook-signature': '' },
      { ...good, 'webhook-signature': 'v1' },
      { ...good, 'webhook-signature': 'v1=abc' },
      { ...good, 'webhook-signature': good['webhook-signature'].slice(3) },
      { ...good, 'webhook-signature': `${'v1,AAAA '.repeat(1000)}${good['webhook-signature']}` },
    ];
    for (const name of Object.keys(good)) {
      junk.push(Object.fromEntries(Object.entries(good).filter(([key]) => key !== name)));
    }
    for (const headers of junk) expect(verify(headers)).toBe(false);
    expect(verify(null as unknown as Record<string, string>)).toBe(false);
    expect(verifyWebhookSignature(SECRET, good, undefined as unknown as string, NOW)).toBe(false);
    expect(verify(good, BODY, Number.NaN)).toBe(false);
    expect(verifyWebhookSignature('', good, BODY, NOW)).toBe(false);
    expect(verifyWebhookSignature('whsec_not base64!', good, BODY, NOW)).toBe(false);
    expect(verifySignature(WEBHOOK_HEADERS, undefined, good, BODY, NOW)).toBe(false);
  });

  it('signs with two secrets while one is rotated, and either of them verifies', () => {
    const headers = signed([SECRET, OTHER]);
    expect(headers['webhook-signature']).toBe(
      `${signWebhook([SECRET], ID, NOW, BODY)} ${signWebhook([OTHER], ID, NOW, BODY)}`,
    );
    expect(verify(headers, BODY, NOW, SECRET)).toBe(true);
    expect(verify(headers, BODY, NOW, OTHER)).toBe(true);
    expect(verify(headers, BODY, NOW, newWebhookSecret())).toBe(false);
  });

  it('reads only the headers of the names it is given', () => {
    const headers = signed();
    expect(verifySignature(WEBHOOK_HEADERS, SECRET, headers, BODY, NOW)).toBe(true);
    expect(verifySignature(SVIX_HEADERS, SECRET, headers, BODY, NOW)).toBe(false);
    const svix = {
      'svix-id': headers['webhook-id'],
      'svix-timestamp': headers['webhook-timestamp'],
      'svix-signature': headers['webhook-signature'],
    };
    expect(verifySignature(SVIX_HEADERS, SECRET, svix, BODY, NOW)).toBe(true);
    expect(verify(svix)).toBe(false);
  });
});
