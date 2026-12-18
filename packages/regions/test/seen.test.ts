// @vitest-environment node
// MemorySeenStore (contract section 9) and the replay case of design 5.2.
import { describe, expect, it } from 'vitest';
import {
  createEnvelope,
  generateKeyPair,
  loadPrivateKey,
  loadPublicKeys,
  MemorySeenStore,
  signEnvelope,
  verifyEnvelope,
} from '../src/index.ts';

describe('MemorySeenStore', () => {
  it('refuses a replay: false, then true', async () => {
    const pair = generateKeyPair({ kid: 'na1' });
    const now = new Date();
    const signed = signEnvelope(
      createEnvelope({ from: 'na', to: 'eu', kind: 'usage', tenantId: null, body: {} }, now),
      loadPrivateKey(pair.privateKey),
    );
    const store = new MemorySeenStore();
    const header = signed.headers['x-erp-region-signature'];
    const keys = loadPublicKeys(pair.publicKey);
    const options = { expectTo: 'eu', expectFrom: 'na', now };
    const first = verifyEnvelope(signed.body, header, keys, options);
    expect(await store.seen(first.id)).toBe(false);
    const again = verifyEnvelope(signed.body, header, keys, options);
    expect(again.id).toBe(first.id);
    expect(await store.seen(again.id)).toBe(true);
  });

  it('sees an id once for two concurrent calls', async () => {
    const store = new MemorySeenStore();
    const results = await Promise.all([store.seen('same'), store.seen('same')]);
    expect(results.filter((v) => v === false)).toHaveLength(1);
    expect(results.filter((v) => v === true)).toHaveLength(1);
    expect(await store.seen('other')).toBe(false);
  });
});
