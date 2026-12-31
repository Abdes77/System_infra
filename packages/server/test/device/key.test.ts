// `deriveDevice` and `openIndex` (T13AS02, docs/design/part-13.md §2.2, §2.3, §3): the key and the
// store id come from HKDF-SHA256 over `authSecret()` and the session; the sealed index is opened
// exactly as the browser seals it (Web Crypto AES-GCM, 12-byte IV, 128-bit tag at the end of the
// data, additional data `erp-device-index-v1`, base64url) and anything else gives `null`.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { offDeviceFields, typeDigest } from '../../src/device/digest.ts';
import {
  DEVICE_CHANGED_MAX,
  DEVICE_INDEX_AAD,
  DEVICE_INDEX_MAX,
  DEVICE_INDEX_TYPES_MAX,
  deriveDevice,
  type IndexItem,
  openIndex,
  type Sealed,
} from '../../src/device/key.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const SESSION = '0190f400-0000-7000-8000-000000000001';
const USER = '0190f400-0000-7000-8000-000000000002';
const TENANT = '0190f400-0000-7000-8000-000000000003';
const SECRET = 'device-key-test-secret-0123456789abcdef0123456789';

const subtle = globalThis.crypto.subtle;
const b64u = (bytes: Uint8Array | ArrayBuffer) =>
  Buffer.from(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes).toString('base64url');

/** Seals `plain` the way the browser's `seal` does. */
async function seal(
  key: Buffer,
  plain: string | Uint8Array,
  options: { aad?: string; iv?: Uint8Array } = {},
): Promise<Sealed> {
  const cryptoKey = await subtle.importKey('raw', new Uint8Array(key), 'AES-GCM', false, [
    'encrypt',
  ]);
  const iv = options.iv ?? globalThis.crypto.getRandomValues(new Uint8Array(12));
  const data = await subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      tagLength: 128,
      additionalData: new TextEncoder().encode(options.aad ?? DEVICE_INDEX_AAD),
    },
    cryptoKey,
    typeof plain === 'string' ? new TextEncoder().encode(plain) : plain,
  );
  return { iv: b64u(iv), data: b64u(data) };
}

const ITEMS: IndexItem[] = [
  { t: '0190f400-0000-7000-8000-0000000000a1', i: '0190f400-0000-7000-8000-0000000000b1', v: 0 },
  { t: '0190f400-0000-7000-8000-0000000000a1', i: '0190f400-0000-7000-8000-0000000000b2', v: 7 },
  { t: '0190f400-0000-7000-8000-0000000000a2', i: '0190f400-0000-7000-8000-0000000000b3', v: 12 },
];
const indexText = (items: unknown = ITEMS) => JSON.stringify({ v: 1, items });

const saved = { secret: process.env.AUTH_SECRET };
beforeEach(() => {
  vi.stubEnv('AUTH_SECRET', SECRET);
});
afterEach(() => {
  vi.stubEnv('AUTH_SECRET', saved.secret);
  vi.restoreAllMocks();
});

describe('constants', () => {
  it('are those of the design', () => {
    expect(DEVICE_INDEX_MAX).toBe(1000);
    expect(DEVICE_INDEX_TYPES_MAX).toBe(20);
    expect(DEVICE_CHANGED_MAX).toBe(200);
    expect(DEVICE_INDEX_AAD).toBe('erp-device-index-v1');
  });
});

describe('deriveDevice', () => {
  it('gives the same key and store id for the same inputs', () => {
    const a = deriveDevice(SESSION, USER, TENANT);
    const b = deriveDevice(SESSION, USER, TENANT);
    expect(a.key.equals(b.key)).toBe(true);
    expect(a.storeId).toBe(b.storeId);
  });

  it('gives a 32-byte key and a 22-character base64url store id', () => {
    const { key, storeId } = deriveDevice(SESSION, USER, TENANT);
    expect(Buffer.isBuffer(key)).toBe(true);
    expect(key.length).toBe(32);
    expect(storeId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(Buffer.from(storeId, 'base64url').length).toBe(16);
  });

  it('is HKDF-SHA256 over AUTH_SECRET with the salt and the info texts of the design', async () => {
    const base = await subtle.importKey('raw', new TextEncoder().encode(SECRET), 'HKDF', false, [
      'deriveBits',
    ]);
    const bits = async (info: string, length: number) =>
      Buffer.from(
        await subtle.deriveBits(
          {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new TextEncoder().encode('erp-device-copy'),
            info: new TextEncoder().encode(info),
          },
          base,
          length * 8,
        ),
      );
    const { key, storeId } = deriveDevice(SESSION, USER, TENANT);
    expect(key.equals(await bits(`v1|key|${TENANT}|${USER}|${SESSION}`, 32))).toBe(true);
    expect(storeId).toBe(
      (await bits(`v1|store|${TENANT}|${USER}|${SESSION}`, 16)).toString('base64url'),
    );
  });

  it('changes both the key and the store id when any one input or AUTH_SECRET changes', () => {
    const base = deriveDevice(SESSION, USER, TENANT);
    const other = '0190f400-0000-7000-8000-0000000000ff';
    const variants = [
      deriveDevice(other, USER, TENANT),
      deriveDevice(SESSION, other, TENANT),
      deriveDevice(SESSION, USER, other),
    ];
    vi.stubEnv('AUTH_SECRET', `${SECRET}-rotated`);
    variants.push(deriveDevice(SESSION, USER, TENANT));
    const keys = new Set([base, ...variants].map((d) => d.key.toString('hex')));
    const stores = new Set([base, ...variants].map((d) => d.storeId));
    expect(keys.size).toBe(5);
    expect(stores.size).toBe(5);
    for (const v of variants) {
      expect(v.key.equals(base.key)).toBe(false);
      expect(v.storeId).not.toBe(base.storeId);
    }
  });

  it('refuses an id holding the separator of the info text, so no two triples share one', () => {
    for (const call of [
      () => deriveDevice(`${SESSION}|x`, USER, TENANT),
      () => deriveDevice(SESSION, `x|${USER}`, TENANT),
      () => deriveDevice(SESSION, USER, `${TENANT}|`),
    ]) {
      let message = '';
      try {
        call();
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain('holds a "|"');
      for (const value of [SESSION, USER, TENANT]) expect(message).not.toContain(value);
    }
  });

  it('never gives the key bytes as the store id', () => {
    const { key, storeId } = deriveDevice(SESSION, USER, TENANT);
    expect(key.subarray(0, 16).toString('base64url')).not.toBe(storeId);
  });

  it.each([
    ['session', () => deriveDevice('', USER, TENANT)],
    ['user', () => deriveDevice(SESSION, '', TENANT)],
    ['tenant', () => deriveDevice(SESSION, USER, '')],
  ])('throws for an empty %s id with a message that names no argument value', (_, call) => {
    let message = '';
    try {
      call();
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      message = (error as Error).message;
    }
    expect(message).not.toBe('');
    for (const value of [SESSION, USER, TENANT]) expect(message).not.toContain(value);
  });

  it('throws when AUTH_SECRET is missing outside a local environment', () => {
    vi.stubEnv('AUTH_SECRET', undefined);
    const env = process.env.APP_ENV;
    vi.stubEnv('APP_ENV', 'production');
    try {
      expect(() => deriveDevice(SESSION, USER, TENANT)).toThrow('AUTH_SECRET is not set');
    } finally {
      vi.stubEnv('APP_ENV', env);
    }
  });
});

describe('openIndex', () => {
  it('opens an index sealed with Web Crypto the way the browser seals it', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const sealed = await seal(key, indexText());
    expect(Buffer.from(sealed.iv, 'base64url').length).toBe(12);
    expect(openIndex(key, sealed)).toEqual(ITEMS);
  });

  it('opens an empty index', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    expect(openIndex(key, await seal(key, indexText([])))).toEqual([]);
  });

  it('does not count the items', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const many = Array.from({ length: DEVICE_INDEX_MAX + 1 }, (_, n) => ({
      t: 'x',
      i: `${n}`,
      v: n,
    }));
    expect(openIndex(key, await seal(key, indexText(many)))).toHaveLength(DEVICE_INDEX_MAX + 1);
  });

  it('returns null for an IV that is not 12 bytes', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const sealed = await seal(key, indexText(), { iv: new Uint8Array(16).fill(3) });
    expect(openIndex(key, sealed)).toBeNull();
    const good = await seal(key, indexText());
    expect(
      openIndex(key, { ...good, iv: b64u(Buffer.from(good.iv, 'base64url').subarray(0, 11)) }),
    ).toBeNull();
  });

  it('returns null for data shorter than the tag', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const good = await seal(key, indexText());
    const data = Buffer.from(good.data, 'base64url');
    expect(openIndex(key, { ...good, data: b64u(data.subarray(data.length - 15)) })).toBeNull();
    expect(openIndex(key, { ...good, data: '' })).toBeNull();
  });

  it('returns null for text that is not base64url', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const good = await seal(key, indexText());
    const std = (s: string) => Buffer.from(s, 'base64url').toString('base64');
    // Standard base64 with padding or `+` and `/`, stray characters, a broken length.
    const bad: Sealed[] = [
      { ...good, iv: `${good.iv}==` },
      { ...good, data: `${good.data}!` },
      { ...good, data: `${good.data} ` },
      { ...good, data: `${good.data}A` },
      { iv: std(good.iv).replace(/[A-Za-z0-9]/g, '+'), data: good.data },
      { ...good, data: std(good.data).replace(/=+$/, '=').concat('/') },
      { iv: 12 as unknown as string, data: good.data },
      null as unknown as Sealed,
    ];
    for (const sealed of bad) expect(openIndex(key, sealed)).toBeNull();
  });

  it('returns null for base64url that is padded or has unused bits set', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    // Trailing spaces keep the JSON valid and give data of each length modulo 3.
    const tails = new Set<number>();
    for (const spaces of ['', ' ', '  ']) {
      const good = await seal(key, `${indexText()}${spaces}`);
      expect(openIndex(key, good)).toEqual(ITEMS);
      const bytes = Buffer.from(good.data, 'base64url');
      tails.add(bytes.length % 3);
      if (bytes.length % 3 === 0) continue;
      // The same bytes with the padding of standard base64.
      const padded = `${good.data}${'='.repeat(3 - (bytes.length % 3))}`;
      expect(Buffer.from(padded, 'base64url').equals(bytes)).toBe(true);
      expect(openIndex(key, { ...good, data: padded })).toBeNull();
      // The same bytes for a lenient decoder: only an unused low bit of the last character set.
      const last = alphabet.indexOf(good.data.slice(-1));
      expect(last & 1).toBe(0);
      const loose = `${good.data.slice(0, -1)}${alphabet[last | 1]}`;
      expect(Buffer.from(loose, 'base64url').equals(bytes)).toBe(true);
      expect(openIndex(key, { ...good, data: loose })).toBeNull();
    }
    expect([...tails].sort()).toEqual([0, 1, 2]);
  });

  it('returns null for a wrong key', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const other = deriveDevice(`${SESSION}-other`, USER, TENANT).key;
    const sealed = await seal(key, indexText());
    expect(openIndex(other, sealed)).toBeNull();
    expect(openIndex(key.subarray(0, 16), sealed)).toBeNull();
  });

  it('returns null when any byte of the IV, the ciphertext or the tag is changed', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    const good = await seal(key, indexText());
    for (const part of ['iv', 'data'] as const) {
      const bytes = Buffer.from(good[part], 'base64url');
      for (let n = 0; n < bytes.length; n++) {
        const changed = Buffer.from(bytes);
        changed[n] = (changed[n] ?? 0) ^ 0x01;
        expect(openIndex(key, { ...good, [part]: b64u(changed) })).toBeNull();
      }
    }
  });

  it('returns null for other additional data', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    expect(openIndex(key, await seal(key, indexText(), { aad: 'erp-device-index-v2' }))).toBeNull();
    expect(openIndex(key, await seal(key, indexText(), { aad: '' }))).toBeNull();
  });

  it('returns null for text that is not JSON or not UTF-8', async () => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    expect(openIndex(key, await seal(key, '{"v":1,"items":['))).toBeNull();
    expect(openIndex(key, await seal(key, ''))).toBeNull();
    expect(openIndex(key, await seal(key, new Uint8Array([0xff, 0xfe, 0x7b])))).toBeNull();
  });

  it.each([
    ['v is not 1', { v: 2, items: ITEMS }],
    ['v is missing', { items: ITEMS }],
    ['items is missing', { v: 1 }],
    ['items is not an array', { v: 1, items: {} }],
    ['the top level is an array', [ITEMS]],
    ['the top level is null', null],
    ['an item version is negative', { v: 1, items: [{ t: 'a', i: 'b', v: -1 }] }],
    ['an item version is not an integer', { v: 1, items: [{ t: 'a', i: 'b', v: 1.5 }] }],
    ['an item version is a string', { v: 1, items: [{ t: 'a', i: 'b', v: '1' }] }],
    ['an item type id is not a string', { v: 1, items: [{ t: 1, i: 'b', v: 1 }] }],
    ['an item id is missing', { v: 1, items: [{ t: 'a', v: 1 }] }],
    ['an item is null', { v: 1, items: [null] }],
    // Read strictly (docs/DECISIONS.md, T13AS02): an unknown member is a wrong shape.
    ['an unknown member at the top level', { v: 1, items: ITEMS, more: true }],
    ['an unknown member in an item', { v: 1, items: [{ t: 'a', i: 'b', v: 1, more: true }] }],
  ])('returns null for a wrong shape: %s', async (_, value) => {
    const { key } = deriveDevice(SESSION, USER, TENANT);
    expect(openIndex(key, await seal(key, JSON.stringify(value)))).toBeNull();
  });
});

describe('nothing leaks', () => {
  it('writes nothing to the console and no thrown message carries the key or the store id', async () => {
    const spies = Object.entries(console)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) =>
        vi.spyOn(console, name as keyof Console).mockImplementation(() => undefined),
      );
    expect(spies.length).toBeGreaterThan(5);

    const { key, storeId } = deriveDevice(SESSION, USER, TENANT);
    const secrets = [
      key.toString('base64url'),
      key.toString('base64'),
      key.toString('hex'),
      storeId,
    ];
    const messages: string[] = [];
    const capture = (call: () => unknown) => {
      try {
        call();
      } catch (error) {
        messages.push(String((error as Error)?.message), String((error as Error)?.stack));
      }
    };

    const good = await seal(key, indexText());
    capture(() => openIndex(key, good));
    capture(() => openIndex(key, { ...good, iv: 'AAAA' }));
    capture(() => openIndex(key, { ...good, data: '!!' }));
    const notJson = await seal(key, 'not json');
    capture(() => openIndex(key, notJson));
    capture(() => openIndex(Buffer.alloc(32), good));
    capture(() => deriveDevice('', USER, TENANT));
    capture(() => deriveDevice(SESSION, '', TENANT));
    capture(() => deriveDevice(SESSION, USER, ''));
    const type = {
      id: 't',
      key: 't',
      storage: 'json' as const,
      fields: [{ id: 'f', key: 'f', type: 'text' as const }],
    };
    const allow = { allow: true };
    capture(() =>
      typeDigest(type, {
        read: allow,
        create: allow,
        update: allow,
        delete: allow,
        hidden: [],
        readonly: [],
      }),
    );
    capture(() => offDeviceFields(type));
    // A thrown value from the digest: a read rule that is not JSON.
    capture(() =>
      typeDigest(type, {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: 'f' }, right: { value: Number.NaN } } },
        },
        create: allow,
        update: allow,
        delete: allow,
        hidden: [],
        readonly: [],
      }),
    );

    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(messages.length).toBeGreaterThan(0);
    for (const message of messages) {
      for (const secret of secrets) expect(message).not.toContain(secret);
    }
  });
});
