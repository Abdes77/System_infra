// The browser's sealed index opens on the server (T13AS04, docs/design/part-13.md 2.3, 4.1): an
// index written by the runtime's device store, or sealed with its `seal` under
// `erp-device-index-v1`, opens with `openIndex` under the same raw key and gives the same items.
// The runtime's files are imported by relative path; `fake-idb.ts` installs fake-indexeddb, which
// resolves from @erp/runtime (a development dependency of that package only).
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import '../../../runtime/test/device/fake-idb.ts';
import { DEVICE_ENTRY_AAD, importDeviceKey, seal } from '../../../runtime/src/device/crypto.ts';
import { DEVICE_INDEX_AAD as BROWSER_INDEX_AAD } from '../../../runtime/src/device/format.ts';
import { openDeviceStore, wipeAllDeviceCopies } from '../../../runtime/src/device/store.ts';
import { DEVICE_INDEX_AAD, type IndexItem, openIndex } from '../../src/device/key.ts';

const PROFILE = '0190f400-0000-7000-8000-00000000000a:0190f400-0000-7000-8000-00000000000b';

let raw: Buffer;
let key: CryptoKey;
beforeEach(async () => {
  await wipeAllDeviceCopies();
  raw = randomBytes(32);
  key = await importDeviceKey(raw.toString('base64url'));
});

const versions = (items: IndexItem[]) => ({
  permissionsVersion: 1,
  configVersion: 1,
  items,
  digest: null,
});

describe('the sealed index between browser and server', () => {
  it('uses the same additional data on both sides', () => {
    expect(BROWSER_INDEX_AAD).toBe(DEVICE_INDEX_AAD);
  });

  it('opens an index written by the store’s writeIndex', async () => {
    const store = await openDeviceStore(PROFILE, key);
    await store.setProfile({ storeId: 'AAAAAAAAAAAAAAAAAAAAAA', branding: null });
    await store.put(
      ['list', 'type-a'],
      'list',
      'type-a',
      [],
      versions([
        { t: 'type-a', i: '0190f400-0000-7000-8000-000000000101', v: 1 },
        { t: 'type-a', i: '0190f400-0000-7000-8000-000000000102', v: 4 },
      ]),
    );
    await store.put(
      ['record', 'type-b', 'x'],
      'record',
      'type-b',
      {},
      versions([{ t: 'type-b', i: '0190f400-0000-7000-8000-000000000201', v: 0 }]),
    );
    await store.put(['me'], 'me', null, { userId: 'u' }, versions([]));
    const items = await store.writeIndex();
    expect(items).toHaveLength(3);
    const sealed = (await store.profile())?.index;
    expect(sealed).toBeTruthy();
    expect(openIndex(raw, sealed as never)).toEqual(items);
    expect(openIndex(randomBytes(32), sealed as never)).toBeNull();
  });

  it('opens an index sealed with seal(…, DEVICE_INDEX_AAD), and not one of another context', async () => {
    const items: IndexItem[] = [
      { t: 'type-a', i: 'r1', v: 2 },
      { t: 'type-c', i: 'r2', v: 9 },
    ];
    expect(openIndex(raw, await seal(key, { v: 1, items }, DEVICE_INDEX_AAD))).toEqual(items);
    expect(openIndex(raw, await seal(key, { v: 1, items: [] }, DEVICE_INDEX_AAD))).toEqual([]);
    expect(openIndex(raw, await seal(key, { v: 1, items }))).toBeNull();
    expect(openIndex(raw, await seal(key, { v: 1, items }, DEVICE_ENTRY_AAD))).toBeNull();
  });
});
