// @vitest-environment node
// The pure part of `pnpm regions:keygen` (contract section 10).
import { createPublicKey, sign, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { defaultKid, keygen, USAGE } from '../scripts/keygen.ts';
import { loadPrivateKey, loadPublicKeys } from '../src/index.ts';

const DATE = new Date('2026-12-17T23:59:59.000Z');

describe('keygen', () => {
  it('prints the two lines, with the default kid from the UTC date', () => {
    expect(defaultKid(DATE)).toBe('key-20261217');
    const result = keygen([], DATE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]?.startsWith('private=key-20261217:')).toBe(true);
    expect(result.lines[1]?.startsWith('public=key-20261217:')).toBe(true);
  });

  it('prints a pair that loads, signs and verifies; two runs differ', () => {
    const a = keygen(['--kid', 'eu-1'], DATE);
    const b = keygen(['--kid', 'eu-1'], DATE);
    if (!a.ok || !b.ok) throw new Error('keygen failed');
    const privateText = a.lines[0]?.slice('private='.length);
    const publicText = a.lines[1]?.slice('public='.length);
    const priv = loadPrivateKey(privateText);
    const pubs = loadPublicKeys(publicText);
    expect(priv.kid).toBe('eu-1');
    const pub = pubs.get('eu-1');
    if (!pub) throw new Error('no public key');
    const signature = sign(null, Buffer.from('x'), priv.key);
    expect(verify(null, Buffer.from('x'), pub, signature)).toBe(true);
    expect(createPublicKey(priv.key).equals(pub)).toBe(true);
    expect(a.lines[0]).not.toBe(b.lines[0]);
  });

  it('refuses a bad kid with the key error message', () => {
    const result = keygen(['--kid', 'Bad!'], DATE);
    expect(result).toEqual({ ok: false, message: expect.stringContaining('kid') });
  });

  it('refuses an unknown or incomplete argument with the usage', () => {
    for (const args of [['--size', '9'], ['--kid'], ['--kid', 'a', 'b'], ['eu-1']]) {
      expect(keygen(args, DATE)).toEqual({ ok: false, message: USAGE });
    }
  });
});
