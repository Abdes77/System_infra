// @vitest-environment node
// KRG1 (design part 31, 5.2): every tampering, replay-window and key case refused with its code,
// in the order of contract section 5: size, header, key id, signature, and only then the body.
import { createPrivateKey, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createEnvelope,
  DEFAULT_MAX_BYTES,
  ENVELOPE_KEYS,
  generateKeyPair,
  isEnvelope,
  loadPrivateKey,
  loadPublicKeys,
  REGION_MESSAGE_CODES,
  type RegionEnvelope,
  type RegionMessageCode,
  RegionMessageError,
  SIGNATURE_HEADER,
  SIGNED_PREFIX,
  type SignedEnvelope,
  signEnvelope,
  type VerifyOptions,
  verifyEnvelope,
} from '../src/index.ts';

const A = generateKeyPair({ kid: 'cp1' });
const B = generateKeyPair({ kid: 'cp2' });
const C = generateKeyPair({ kid: 'zz9' });
const keys = loadPublicKeys(`${A.publicKey},${B.publicKey}`, 'CONTROL_PLANE_PUBLIC_KEYS');
const pA = loadPrivateKey(A.privateKey, 'CONTROL_PLANE_SIGNING_KEY');
const pB = loadPrivateKey(B.privateKey);
const pC = loadPrivateKey(C.privateKey);
const now = new Date('2026-12-17T12:00:00.000Z');
const later = (s: number): Date => new Date(now.getTime() + s * 1000);
const tenantId = '0193c4a2-7b1e-7c3d-8e4f-5a6b7c8d9e0f';
const env = createEnvelope(
  { from: 'eu', to: 'na', kind: 'tenant', tenantId, body: { name: 'Å', n: 1 } },
  now,
);
const hdr = (s: SignedEnvelope): string => s.headers[SIGNATURE_HEADER];
const signed = signEnvelope(env, pA);
const header = hdr(signed);
const sig = header.slice(header.indexOf('sig=') + 4);
const opts: VerifyOptions = { expectTo: 'na', now };
const flip = (text: string): string => text.replace('"n":1', '"n":2');

/** A signature made with node:crypto alone, so a case does not depend on signEnvelope. */
function rawHeader(pair: { kid: string; privateKey: string }, bytes: Uint8Array): string {
  const der = Buffer.from(pair.privateKey.slice(pair.privateKey.indexOf(':') + 1), 'base64url');
  const key = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const s = sign(null, Buffer.concat([Buffer.from(SIGNED_PREFIX, 'utf8'), bytes]), key);
  return `v1;kid=${pair.kid};sig=${s.toString('base64url')}`;
}

function codeOf(fn: () => unknown): RegionMessageCode | 'accepted' {
  try {
    fn();
    return 'accepted';
  } catch (e) {
    expect(e).toBeInstanceOf(RegionMessageError);
    const error = e as RegionMessageError;
    expect(error.name).toBe('RegionMessageError');
    expect(error.message).toBe(`region message refused: ${error.code}`);
    return error.code;
  }
}

const verifyCode = (
  body: string | Uint8Array,
  h: string | null | undefined,
  o: VerifyOptions = opts,
) => codeOf(() => verifyEnvelope(body, h, keys, o));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createEnvelope and isEnvelope', () => {
  it('sets v, a UUID v7 id from newId and issuedAt, keys in order', () => {
    expect(env.v).toBe(1);
    expect(env.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(env.issuedAt).toBe('2026-12-17T12:00:00.000Z');
    expect(Object.keys(env)).toEqual([...ENVELOPE_KEYS]);
    expect(Object.isFrozen(ENVELOPE_KEYS)).toBe(true);
    expect(isEnvelope(env)).toBe(true);
    expect(createEnvelope({ from: 'eu', to: 'na', kind: 'tenant', tenantId, body: 1 }).id).not.toBe(
      env.id,
    );
  });

  it('accepts a null tenantId (a region-wide message)', () => {
    const e = createEnvelope(
      { from: 'na', to: 'eu', kind: 'usage', tenantId: null, body: [] },
      now,
    );
    expect(e.tenantId).toBeNull();
    const s = signEnvelope(e, pA);
    expect(verifyEnvelope(s.body, hdr(s), keys, { expectTo: 'eu', expectFrom: 'na', now })).toEqual(
      e,
    );
  });

  it('refuses inputs that give the wrong shape as malformed', () => {
    const base = { from: 'eu', to: 'na', kind: 'tenant', tenantId, body: {} };
    for (const input of [
      { ...base, from: 'EU' },
      { ...base, to: '' },
      { ...base, kind: '1tenant' },
      { ...base, kind: 'k'.repeat(65) },
      { ...base, tenantId: 'acme' },
      { ...base, body: undefined },
    ]) {
      expect(codeOf(() => createEnvelope(input, now))).toBe('malformed');
    }
    expect(codeOf(() => createEnvelope(base, new Date(Number.NaN)))).toBe('malformed');
    expect(codeOf(() => createEnvelope(null as never, now))).toBe('malformed');
  });

  it('checks every rule of the shape', () => {
    const bad: unknown[] = [
      null,
      [],
      'x',
      { ...env, v: 2 },
      { ...env, extra: 1 },
      Object.fromEntries(
        ENVELOPE_KEYS.filter((k) => k !== 'body').map((k) => [
          k,
          (env as Record<string, unknown>)[k],
        ]),
      ),
      { ...env, id: env.id.toUpperCase() },
      { ...env, issuedAt: '2026-12-17T12:00:00Z' },
      { ...env, issuedAt: '2026-02-30T12:00:00.000Z' },
      { ...env, issuedAt: '2026-12-17T13:00:00.000+01:00' },
      { ...env, to: 'a'.repeat(33) },
      Object.assign(Object.create({ inherited: 1 }), env),
    ];
    for (const value of bad) expect(isEnvelope(value)).toBe(false);
    expect(isEnvelope({ ...env, kind: 'usage.batch-1_x' })).toBe(true);
  });
});

describe('signEnvelope', () => {
  it('writes the body in key order and signs prefix plus body bytes', () => {
    const shuffled = Object.fromEntries(
      [...ENVELOPE_KEYS].reverse().map((k) => [k, (env as Record<string, unknown>)[k]]),
    );
    const s = signEnvelope(shuffled as RegionEnvelope, pA);
    expect(s.body).toBe(JSON.stringify(env));
    expect(s.headers).toEqual({ 'content-type': 'application/json', [SIGNATURE_HEADER]: header });
    expect(header).toBe(rawHeader(A, Buffer.from(signed.body, 'utf8')));
    expect(header).toMatch(/^v1;kid=cp1;sig=[A-Za-z0-9_-]{86}$/);
  });

  it('is deterministic', () => {
    expect(hdr(signEnvelope(env, pA))).toBe(header);
  });

  it('refuses a bad shape or a body JSON cannot write as malformed', () => {
    expect(codeOf(() => signEnvelope({ ...env, to: 'NA' }, pA))).toBe('malformed');
    expect(codeOf(() => signEnvelope({ ...env, body: 10n }, pA))).toBe('malformed');
    expect(codeOf(() => signEnvelope({ ...env, body: () => 1 }, pA))).toBe('malformed');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(codeOf(() => signEnvelope({ ...env, body: circular }, pA))).toBe('malformed');
  });

  it('refuses a key that is not a private Ed25519 key of loadPrivateKey', () => {
    expect(() => signEnvelope(env, { kid: 'cp1', key: keys.get('cp1') } as never)).toThrow(
      TypeError,
    );
    expect(() => signEnvelope(env, { kid: 'CP1', key: pA.key })).toThrow(TypeError);
  });

  it('never caps the size', () => {
    const big = signEnvelope({ ...env, body: 'x'.repeat(DEFAULT_MAX_BYTES) }, pA);
    expect(big.body.length).toBeGreaterThan(DEFAULT_MAX_BYTES);
  });
});

describe('verifyEnvelope accepts', () => {
  it('a signed envelope, as text and as bytes, returning it', () => {
    const got = verifyEnvelope(signed.body, header, keys, opts);
    expect(JSON.stringify(got)).toBe(signed.body);
    expect(verifyEnvelope(new TextEncoder().encode(signed.body), header, keys, opts)).toEqual(got);
    expect(verifyEnvelope(signed.body, header, keys, { ...opts, expectFrom: 'eu' })).toEqual(got);
  });

  it('a byte view into a larger buffer, as given (only the view is signed and read)', () => {
    const inner = Buffer.from(signed.body, 'utf8');
    const outer = new Uint8Array(inner.length + 8);
    outer.fill(0x20);
    outer.set(inner, 4);
    const view = outer.subarray(4, 4 + inner.length);
    expect(view.byteOffset).toBe(4);
    expect(verifyEnvelope(view, header, keys, opts)).toEqual(env);
    expect(verifyCode(outer.subarray(3, 4 + inner.length), header)).toBe('bad_signature');
  });

  it('exactly the skew, both directions, by default and for a smaller one', () => {
    expect(verifyCode(signed.body, header, { expectTo: 'na', now: later(300) })).toBe('accepted');
    expect(verifyCode(signed.body, header, { expectTo: 'na', now: later(-300) })).toBe('accepted');
    expect(
      verifyCode(signed.body, header, { expectTo: 'na', now: later(10), maxSkewSeconds: 10 }),
    ).toBe('accepted');
    expect(verifyCode(signed.body, header, { expectTo: 'na', now, maxSkewSeconds: 0 })).toBe(
      'accepted',
    );
  });

  it('a body of exactly maxBytes', () => {
    expect(
      verifyCode(signed.body, header, { ...opts, maxBytes: Buffer.byteLength(signed.body) }),
    ).toBe('accepted');
  });

  it('a rotated key list: either key, then only the new ones', () => {
    const sB = signEnvelope(env, pB);
    expect(verifyCode(sB.body, hdr(sB))).toBe('accepted');
    const D = generateKeyPair({ kid: 'cp3' });
    const rotated = loadPublicKeys(`${B.publicKey},${D.publicKey}`);
    const sD = signEnvelope(env, loadPrivateKey(D.privateKey));
    expect(codeOf(() => verifyEnvelope(sD.body, hdr(sD), rotated, opts))).toBe('accepted');
    expect(codeOf(() => verifyEnvelope(sB.body, hdr(sB), rotated, opts))).toBe('accepted');
    expect(codeOf(() => verifyEnvelope(signed.body, header, rotated, opts))).toBe('unknown_key');
  });
});

describe('verifyEnvelope refuses each case of design 5.2 with its code', () => {
  it('the codes are the frozen list', () => {
    expect(REGION_MESSAGE_CODES).toEqual([
      'malformed',
      'too_large',
      'unknown_key',
      'bad_signature',
      'stale',
      'wrong_recipient',
      'wrong_sender',
    ]);
    expect(Object.isFrozen(REGION_MESSAGE_CODES)).toBe(true);
  });

  it('a changed byte in the body, or a byte added', () => {
    expect(verifyCode(flip(signed.body), header)).toBe('bad_signature');
    expect(verifyCode(`${signed.body} `, header)).toBe('bad_signature');
    const bytes = Buffer.from(signed.body, 'utf8');
    bytes.writeUInt8((bytes.at(-2) as number) ^ 1, bytes.length - 2);
    expect(verifyCode(bytes, header)).toBe('bad_signature');
  });

  it('a changed byte in the signature', () => {
    const other = sig[0] === 'A' ? 'B' : 'A';
    expect(verifyCode(signed.body, `v1;kid=cp1;sig=${other}${sig.slice(1)}`)).toBe('bad_signature');
  });

  it('a body signed by an unknown key', () => {
    const sC = signEnvelope(env, pC);
    expect(verifyCode(sC.body, hdr(sC))).toBe('unknown_key');
  });

  it('a key id that names another key', () => {
    expect(verifyCode(signed.body, `v1;kid=cp2;sig=${sig}`)).toBe('bad_signature');
  });

  it('an envelope for another region', () => {
    const toCa = signEnvelope({ ...env, to: 'ca' }, pA);
    expect(verifyCode(toCa.body, hdr(toCa))).toBe('wrong_recipient');
  });

  it('from another sender (design 2.29), recipient checked first', () => {
    expect(verifyCode(signed.body, header, { ...opts, expectFrom: 'na' })).toBe('wrong_sender');
    const toCa = signEnvelope({ ...env, to: 'ca' }, pA);
    expect(verifyCode(toCa.body, hdr(toCa), { ...opts, expectFrom: 'na' })).toBe('wrong_recipient');
  });

  it('outside the skew, both ways, and outside a smaller one', () => {
    expect(verifyCode(signed.body, header, { expectTo: 'na', now: later(301) })).toBe('stale');
    expect(verifyCode(signed.body, header, { expectTo: 'na', now: later(-301) })).toBe('stale');
    expect(verifyCode(signed.body, header, { expectTo: 'na', now: later(300.001) })).toBe('stale');
    expect(
      verifyCode(signed.body, header, { expectTo: 'na', now: later(11), maxSkewSeconds: 10 }),
    ).toBe('stale');
    expect(
      verifyCode(signed.body, header, { expectTo: 'na', now: later(-11), maxSkewSeconds: 10 }),
    ).toBe('stale');
    expect(
      verifyCode(signed.body, header, { expectTo: 'na', now: later(0.001), maxSkewSeconds: 0 }),
    ).toBe('stale');
  });

  it('a signed body over 1 MiB, and garbage over 1 MiB before any parsing', () => {
    const big = JSON.stringify({ ...env, body: 'x'.repeat(DEFAULT_MAX_BYTES) });
    expect(verifyCode(big, rawHeader(A, Buffer.from(big, 'utf8')))).toBe('too_large');
    expect(verifyCode(Buffer.from(big, 'utf8'), rawHeader(A, Buffer.from(big, 'utf8')))).toBe(
      'too_large',
    );
    expect(verifyCode('{'.repeat(DEFAULT_MAX_BYTES + 1), 'garbage')).toBe('too_large');
    expect(verifyCode('{'.repeat(DEFAULT_MAX_BYTES + 1), undefined)).toBe('too_large');
  });

  it('a body over a smaller maxBytes', () => {
    const size = Buffer.byteLength(signed.body);
    expect(verifyCode(signed.body, header, { ...opts, maxBytes: size - 1 })).toBe('too_large');
    expect(verifyCode(Buffer.from(signed.body), header, { ...opts, maxBytes: 64 })).toBe(
      'too_large',
    );
  });

  it('a string over the limit by length, before it is encoded', () => {
    const from = vi.spyOn(Buffer, 'from');
    expect(verifyCode('x'.repeat(11), header, { ...opts, maxBytes: 10 })).toBe('too_large');
    expect(from).not.toHaveBeenCalled();
  });

  it('a string within the limit in characters but over it in UTF-8 bytes', () => {
    expect('ÅÅÅÅÅÅ'.length).toBe(6);
    expect(verifyCode('ÅÅÅÅÅÅ', header, { ...opts, maxBytes: 10 })).toBe('too_large');
    expect(verifyCode('ÅÅÅÅÅ', 'garbage', { ...opts, maxBytes: 10 })).toBe('malformed');
  });

  it('a header with two signatures, or two headers joined', () => {
    const sB = signEnvelope(env, pB);
    expect(verifyCode(signed.body, `${header};sig=${sig}`)).toBe('malformed');
    expect(verifyCode(signed.body, `${header}, ${hdr(sB)}`)).toBe('malformed');
    expect(verifyCode(signed.body, `${header},${hdr(sB)}`)).toBe('malformed');
  });

  it('malformed headers', () => {
    const cases: Array<string | null | undefined> = [
      undefined,
      null,
      '',
      header.replace(/^v1/, 'v2'),
      `v1;kid=CP1;sig=${sig}`,
      `v1;kid=${'a'.repeat(33)};sig=${sig}`,
      `v1;kid=cp1;sig=${sig.slice(1)}`,
      `v1;kid=cp1;sig=${sig}A`,
      `v1;kid=cp1;sig=${sig.slice(0, 85)}+`,
      `v1;kid=cp1;sig=${sig.slice(0, 84)}==`,
      `v1;kid=cp1;sig=${sig}${';x'.repeat(5000)}`,
      `v1; kid=cp1; sig=${sig}`,
      ` ${header}`,
      `${header}\n`,
      `kid=cp1;v1;sig=${sig}`,
      `v1;sig=${sig};kid=cp1`,
    ];
    for (const h of cases) expect(verifyCode(signed.body, h)).toBe('malformed');
    expect(verifyCode(signed.body, 42 as never)).toBe('malformed');
  });

  it('a signature whose last character is not canonical', () => {
    // 64 bytes in 86 characters leave 4 unused bits: only 0, 16, 32, 48 of the last value are canonical.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(sig.at(-1) as string);
    const altered = `${sig.slice(0, 85)}${alphabet[last ^ 1]}`;
    expect(Buffer.from(altered, 'base64url').toString('base64url')).not.toBe(altered);
    expect(verifyCode(signed.body, `v1;kid=cp1;sig=${altered}`)).toBe('malformed');
  });

  it('signed bytes of a bad shape: not JSON, not UTF-8, or not an envelope', () => {
    const shapes: string[] = [
      'not json',
      '[]',
      'null',
      JSON.stringify({ ...env, v: 2 }),
      JSON.stringify({ ...env, extra: 1 }),
      JSON.stringify(
        Object.fromEntries(
          ENVELOPE_KEYS.filter((k) => k !== 'body').map((k) => [
            k,
            (env as Record<string, unknown>)[k],
          ]),
        ),
      ),
      JSON.stringify({ ...env, id: 'x' }),
      JSON.stringify({ ...env, tenantId: 'acme' }),
      JSON.stringify({ ...env, issuedAt: '2026-12-17T12:00:00Z' }),
      JSON.stringify({ ...env, issuedAt: '2026-12-17T13:00:00.000+01:00' }),
      JSON.stringify({ ...env, to: 'NA' }),
      JSON.stringify({ ...env, kind: '' }),
      `\uFEFF${signed.body}`,
    ];
    for (const text of shapes) {
      const bytes = Buffer.from(text, 'utf8');
      expect(verifyCode(text, rawHeader(A, bytes))).toBe('malformed');
    }
    const invalid = Buffer.concat([
      Buffer.from(signed.body.slice(0, -2), 'utf8'),
      Buffer.from([0xff]),
      Buffer.from('}}'),
    ]);
    expect(verifyCode(invalid, rawHeader(A, invalid))).toBe('malformed');
    expect(verifyCode(42 as never, header)).toBe('malformed');
  });
});

describe('the order of the checks', () => {
  const toCa = signEnvelope({ ...env, to: 'ca' }, pA);

  it('the signature before anything in the body, also when the body is valid JSON', () => {
    expect(verifyCode('not json', `v1;kid=zz9;sig=${sig}`)).toBe('unknown_key');
    expect(verifyCode('not json', header)).toBe('bad_signature');
    expect(verifyCode(flip(toCa.body), hdr(toCa))).toBe('bad_signature');
    expect(verifyCode(flip(signed.body), header, { expectTo: 'na', now: later(301) })).toBe(
      'bad_signature',
    );
    expect(verifyCode(flip(signed.body), header, { ...opts, expectFrom: 'na' })).toBe(
      'bad_signature',
    );
    expect(verifyCode(JSON.stringify({ ...env, v: 2 }), header)).toBe('bad_signature');
    expect(verifyCode(toCa.body, `v1;kid=zz9;sig=${sig}`)).toBe('unknown_key');
  });

  it('the size before the header, the header before the key id', () => {
    expect(verifyCode(signed.body, `v1;kid=zz9;sig=${sig}`, { ...opts, maxBytes: 10 })).toBe(
      'too_large',
    );
    expect(verifyCode(signed.body, `v1;kid=zz9;sig=${sig.slice(1)}`)).toBe('malformed');
  });

  it('nothing of the body is parsed before the signature', () => {
    const parse = vi.spyOn(JSON, 'parse');
    expect(verifyCode(flip(signed.body), header)).toBe('bad_signature');
    expect(verifyCode(signed.body, `v1;kid=zz9;sig=${sig}`)).toBe('unknown_key');
    expect(parse).not.toHaveBeenCalled();
  });
});

describe('options and messages', () => {
  it('wrong options are a TypeError, not a refusal', () => {
    const wrong: VerifyOptions[] = [
      { expectTo: 'NA', now },
      { expectTo: '', now },
      { ...opts, expectFrom: 'EU' },
      { ...opts, expectFrom: null as never },
      { ...opts, maxSkewSeconds: -1 },
      { ...opts, maxSkewSeconds: Number.POSITIVE_INFINITY },
      { ...opts, maxSkewSeconds: Number.NaN },
      { ...opts, maxBytes: 0 },
      { ...opts, maxBytes: 1.5 },
      { ...opts, maxBytes: -1 },
      { ...opts, now: new Date(Number.NaN) },
      { ...opts, now: '2026-12-17T12:00:00.000Z' as never },
    ];
    for (const o of wrong)
      expect(() => verifyEnvelope(signed.body, header, keys, o)).toThrow(TypeError);
    expect(() => verifyEnvelope(signed.body, header, keys, undefined as never)).toThrow(TypeError);
    expect(() => verifyEnvelope(signed.body, header, null as never, opts)).toThrow(TypeError);
  });

  it('a refusal carries the code only: no header, body, key or value', () => {
    const texts = [sig, '"n":2', 'cp1', 'zz9', A.publicKey.slice(4, 30), signed.body.slice(0, 20)];
    const cases: Array<() => unknown> = [
      () => verifyEnvelope(flip(signed.body), header, keys, opts),
      () => verifyEnvelope(signed.body, `v1;kid=zz9;sig=${sig}`, keys, opts),
      () => verifyEnvelope(signed.body, header, keys, { ...opts, expectFrom: 'na' }),
      () => verifyEnvelope(signed.body, header, keys, { expectTo: 'ca', now }),
      () => verifyEnvelope(signed.body, `${header}x`, keys, opts),
    ];
    for (const fn of cases) {
      try {
        fn();
        expect.unreachable();
      } catch (e) {
        const message = String((e as Error).message);
        for (const t of texts) expect(message).not.toContain(t);
        expect(Object.keys(e as object).sort()).toEqual(['code', 'name']);
      }
    }
  });
});
