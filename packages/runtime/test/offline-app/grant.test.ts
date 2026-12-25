// The offline grant (T21CS02, docs/design/part-21.md 2.3, 2.5, 3.2, 4.3; Q21.34, Q21.35): enrolment
// keeps a non-extractable offline key and seals the device key (`wrap`) and the window (`stamp`)
// under it, each bound to its profile and slot; `saveStamp`, `noteSeen` and the clock guard of
// `windowOpen`. Over an in-memory IndexedDB (fake-indexeddb) on a fake clock that leaves
// `setImmediate` to fake-indexeddb.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEVICE_DB,
  enrollDevice,
  forgetGrant,
  importDeviceKey,
  loadGrant,
  noteSeen,
  OFFLINE_CLOCK_BACK_MS,
  OFFLINE_FORMAT,
  OFFLINE_SEEN_WRITE_MS,
  OFFLINE_STORE,
  type OfflineCheckAnswer,
  type OfflineEnrollApi,
  type OfflineGrantRow,
  type OfflineStamp,
  offlineQueueAad,
  offlineRowsAad,
  offlineStampAad,
  offlineWorksetAad,
  offlineWrapAad,
  saveStamp,
  seal,
  unseal,
  unwrapDeviceKey,
  windowOpen,
  wrapDeviceKey,
} from '../../src/index.ts';
import { closeWindow } from '../../src/offline-app/grant.ts';
import { openRaw, rawKey, rawStores } from '../device/fake-idb.ts';

const TENANT = '0190f400-0000-7000-8000-00000000000a';
const USER = '0190f400-0000-7000-8000-00000000000b';
const PROFILE = `${TENANT}:${USER}`;
const OTHER = `${TENANT}:0190f400-0000-7000-8000-00000000000c`;
const DEVICE_ID = '0190f400-0000-7000-8000-0000000000d1';
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const UNTIL = new Date(NOW + 3 * DAY).toISOString();
const ME = { user: { id: USER }, tenant: { id: TENANT }, permissionsVersion: 4, configVersion: 9 };
const SRC = join(import.meta.dirname, '../../src/offline-app');

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** An API whose `offline.enroll` answers the first window and records every call. */
function fakeApi() {
  const calls: unknown[][] = [];
  const api: OfflineEnrollApi = {
    offline: {
      enroll: async (...args: unknown[]) => {
        calls.push(args);
        return { deviceId: DEVICE_ID, until: UNTIL, maxDays: 3 };
      },
    },
  };
  return { api, calls };
}

let persist: ReturnType<typeof vi.fn>;
let hadStorage: PropertyDescriptor | undefined;

function setStorage(value: unknown): void {
  Object.defineProperty(navigator, 'storage', { value, configurable: true, writable: true });
}

async function rawOffline(profile = PROFILE): Promise<OfflineGrantRow | undefined> {
  const db = await openRaw();
  try {
    return await done(db.transaction([OFFLINE_STORE]).objectStore(OFFLINE_STORE).get(profile));
  } finally {
    db.close();
  }
}

async function putOffline(row: unknown): Promise<void> {
  const db = await openRaw();
  try {
    await done(db.transaction([OFFLINE_STORE], 'readwrite').objectStore(OFFLINE_STORE).put(row));
  } finally {
    db.close();
  }
}

/** The stored stamp, opened with the stored key. */
async function storedStamp(profile = PROFILE): Promise<OfflineStamp | null> {
  const row = await rawOffline(profile);
  if (!row) return null;
  return (await unseal(row.key, row.stamp, offlineStampAad(profile))) as OfflineStamp | null;
}

/** Whether a value or anything inside it is a `CryptoKey`. */
function holdsKey(value: unknown): boolean {
  if (value instanceof CryptoKey) return true;
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).some(holdsKey);
}

async function enrol(raw: string) {
  const { api, calls } = fakeApi();
  const grant = await enrollDevice(api, 'Chrome on Android', ME, raw);
  return { grant, calls };
}

function active(until: string, extra: Partial<OfflineCheckAnswer> = {}) {
  return {
    grant: { state: 'active' as const, reason: null, until, maxDays: 5 },
    permissionsVersion: 6,
    configVersion: 12,
    checkedAt: new Date(NOW + DAY).toISOString(),
    ...extra,
  };
}

beforeEach(async () => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
  vi.setSystemTime(NOW);
  await forgetGrant(PROFILE);
  await forgetGrant(OTHER);
  hadStorage = Object.getOwnPropertyDescriptor(navigator, 'storage');
  persist = vi.fn(async () => true);
  setStorage({ persist });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  if (hadStorage) Object.defineProperty(navigator, 'storage', hadStorage);
  else delete (navigator as unknown as Record<string, unknown>).storage;
});

describe('enrolment', () => {
  it('keeps a non-extractable offline key, sends no key material and asks to persist', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const { raw } = rawKey();
    const { grant, calls } = await enrol(raw);

    // One call, with the label only.
    expect(calls).toEqual([[{ label: 'Chrome on Android' }]]);
    expect(calls.some(holdsKey)).toBe(false);
    expect(JSON.stringify(calls)).not.toContain(raw);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(persist).toHaveBeenCalledTimes(1);

    // The stored key: AES-GCM 256, encrypt and decrypt, not extractable in any format.
    const row = await rawOffline();
    expect(row).toBeDefined();
    if (!row) return;
    expect(Object.keys(row).sort()).toEqual(
      ['deviceId', 'format', 'key', 'profile', 'stamp', 'wrap'].sort(),
    );
    expect(row).toMatchObject({ profile: PROFILE, deviceId: DEVICE_ID, format: OFFLINE_FORMAT });
    expect(row.key).toBeInstanceOf(CryptoKey);
    expect(row.key.extractable).toBe(false);
    expect(row.key.type).toBe('secret');
    expect(row.key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect([...row.key.usages].sort()).toEqual(['decrypt', 'encrypt']);
    await expect(crypto.subtle.exportKey('raw', row.key)).rejects.toThrow();
    await expect(crypto.subtle.exportKey('jwk', row.key)).rejects.toThrow();
    await expect(crypto.subtle.exportKey('raw', grant.key)).rejects.toThrow();
    expect(grant.key.extractable).toBe(false);

    // `wrap` is written at enrolment and opens, under its own slot, to the given device key.
    expect(row.wrap).not.toBeNull();
    if (!row.wrap) return;
    expect(await unseal(row.key, row.wrap, offlineWrapAad(PROFILE))).toBe(raw);
    expect(await unseal(row.key, row.wrap, offlineStampAad(PROFILE))).toBeNull();
    const unwrapped = await unwrapDeviceKey(PROFILE);
    expect(unwrapped).not.toBeNull();
    if (!unwrapped) return;
    expect(unwrapped.extractable).toBe(false);
    const sealed = await seal(await importDeviceKey(raw), { a: 1 }, 'probe');
    expect(await unseal(unwrapped, sealed, 'probe')).toEqual({ a: 1 });

    // The stamp: the answer's window, `me`'s versions, checked and seen now.
    const stamp: OfflineStamp = {
      checkedAt: new Date(NOW).toISOString(),
      until: UNTIL,
      maxDays: 3,
      seenAt: new Date(NOW).toISOString(),
      permissionsVersion: 4,
      configVersion: 9,
    };
    expect(grant).toEqual({ deviceId: DEVICE_ID, key: grant.key, wrap: row.wrap, stamp });
    expect((await loadGrant(PROFILE))?.stamp).toEqual(stamp);
    expect(await storedStamp()).toEqual(stamp);
  });

  it('keeps no plain window nor device key at rest', async () => {
    const { raw, bytes } = rawKey();
    await enrol(raw);
    const all = await rawStores();
    const text = JSON.stringify(all);
    expect(all[OFFLINE_STORE]).toHaveLength(1);
    expect(text).not.toContain(UNTIL);
    expect(text).not.toContain('until');
    expect(text).not.toContain('seenAt');
    expect(text).not.toContain('maxDays');
    expect(text).not.toContain(raw);
    expect(text).not.toContain(Buffer.from(bytes).toString('base64'));
    // Readable: the profile, the device id and the format only.
    const row = all[OFFLINE_STORE]?.[0] as Record<string, unknown>;
    expect(JSON.parse(JSON.stringify(row))).toEqual({
      profile: PROFILE,
      deviceId: DEVICE_ID,
      key: {},
      wrap: { iv: expect.any(String), data: expect.any(String) },
      stamp: { iv: expect.any(String), data: expect.any(String) },
      format: OFFLINE_FORMAT,
    });
  });

  it('enrols without persist() and when the browser refuses it', async () => {
    setStorage(undefined);
    await enrol(rawKey().raw);
    expect(await loadGrant(PROFILE)).not.toBeNull();
    setStorage({ persist: vi.fn(async () => Promise.reject(new Error('no'))) });
    await enrol(rawKey().raw);
    expect(await loadGrant(PROFILE)).not.toBeNull();
  });

  it('does not wait for the answer to persist(): a browser may ask the user first', async () => {
    const never = vi.fn(() => new Promise<boolean>(() => undefined));
    setStorage({ persist: never });
    const { grant } = await enrol(rawKey().raw);
    expect(never).toHaveBeenCalledTimes(1);
    expect((await loadGrant(PROFILE))?.stamp).toEqual(grant.stamp);
  });

  it('forgetGrant does not wait for a running enrolment, which then writes nothing', async () => {
    await enrol(rawKey().raw);
    let answer: (value: Awaited<ReturnType<OfflineEnrollApi['offline']['enroll']>>) => void = () =>
      undefined;
    const enroll = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<OfflineEnrollApi['offline']['enroll']>>>((resolve) => {
          answer = resolve;
        }),
    );
    const { raw } = rawKey();
    const running = enrollDevice({ offline: { enroll } }, 'x', ME, raw).catch((e: unknown) => e);
    await vi.waitFor(() => expect(enroll).toHaveBeenCalledTimes(1));
    // The server has not answered yet: the older grant still works, and a wipe goes through.
    expect(await noteSeen(PROFILE, NOW + 2 * MINUTE)).toBe(true);
    await forgetGrant(PROFILE);
    expect(await rawOffline()).toBeUndefined();
    // The late answer brings no key and no device key back.
    answer({ deviceId: DEVICE_ID, until: UNTIL, maxDays: 3 });
    const failure = await running;
    expect(failure).toBeInstanceOf(Error);
    expect(String((failure as Error).message)).not.toContain(raw);
    expect(await rawOffline()).toBeUndefined();
    // A new enrolment afterwards works.
    await enrol(rawKey().raw);
    expect(await loadGrant(PROFILE)).not.toBeNull();
  });

  it('refuses a device key that is not 32 bytes before calling the server, without its text', async () => {
    const { api, calls } = fakeApi();
    const bad = 'not-a-key_but-secret';
    const failure = await enrollDevice(api, 'x', ME, bad).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TypeError);
    expect(String((failure as Error).message)).not.toContain(bad);
    expect(calls).toEqual([]);
    expect(await rawOffline()).toBeUndefined();
  });

  it('enrolling again replaces the key, the wrap and the stamp', async () => {
    const first = await enrol(rawKey().raw);
    const { raw } = rawKey();
    const second = await enrol(raw);
    expect(second.grant.key).not.toBe(first.grant.key);
    const row = await rawOffline();
    expect(row?.wrap && (await unseal(row.key, row.wrap, offlineWrapAad(PROFILE)))).toBe(raw);
    if (first.grant.wrap) {
      expect(await unseal(second.grant.key, first.grant.wrap, offlineWrapAad(PROFILE))).toBeNull();
    }
  });
});

describe('binding to profile and slot', () => {
  it('a stamp and a wrap do not open under another profile', async () => {
    const { raw } = rawKey();
    await enrol(raw);
    const row = await rawOffline();
    if (!row) throw new Error('no row');
    expect(await unseal(row.key, row.stamp, offlineStampAad(OTHER))).toBeNull();
    expect(row.wrap && (await unseal(row.key, row.wrap, offlineWrapAad(OTHER)))).toBeNull();
    // The whole row copied under another profile is no grant there.
    await putOffline({ ...row, profile: OTHER });
    expect(await loadGrant(OTHER)).toBeNull();
    expect(await unwrapDeviceKey(OTHER)).toBeNull();
    expect(await noteSeen(OTHER, NOW + DAY)).toBe(false);
    expect(await saveStamp(OTHER, active(UNTIL), NOW)).toBeNull();
    // Slots swapped within the profile do not open either.
    await putOffline({ ...row, stamp: row.wrap, wrap: row.stamp });
    expect(await loadGrant(PROFILE)).toBeNull();
    expect(await unwrapDeviceKey(PROFILE)).toBeNull();
  });

  it('the additional data names each place', () => {
    expect(offlineWrapAad(PROFILE)).toBe(`erp-offline-wrap-v1|${PROFILE}`);
    expect(offlineStampAad(PROFILE)).toBe(`erp-offline-stamp-v1|${PROFILE}`);
    expect(offlineQueueAad(PROFILE, 7)).toBe(`erp-offline-queue-v1|${PROFILE}|7`);
    expect(offlineWorksetAad(PROFILE, 'deal')).toBe(`erp-offline-workset-v1|${PROFILE}|deal`);
    expect(offlineRowsAad(PROFILE, 'deal', 2)).toBe(`erp-offline-rows-v1|${PROFILE}|deal|2`);
  });

  it('loadGrant is null when absent, of another format, or with an extractable key', async () => {
    expect(await loadGrant(PROFILE)).toBeNull();
    await enrol(rawKey().raw);
    const row = await rawOffline();
    if (!row) throw new Error('no row');
    await putOffline({ ...row, format: OFFLINE_FORMAT + 1 });
    expect(await loadGrant(PROFILE)).toBeNull();
    expect(await unwrapDeviceKey(PROFILE)).toBeNull();
    const open = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ]);
    const stamp = await storedStamp();
    await putOffline({
      ...row,
      key: open,
      stamp: await seal(open, stamp, offlineStampAad(PROFILE)),
    });
    expect(await loadGrant(PROFILE)).toBeNull();
  });
});

describe('the window', () => {
  const stamp: OfflineStamp = {
    checkedAt: new Date(NOW).toISOString(),
    until: UNTIL,
    maxDays: 3,
    seenAt: new Date(NOW + DAY).toISOString(),
    permissionsVersion: 1,
    configVersion: 1,
  };
  const until = Date.parse(UNTIL);
  const seenAt = NOW + DAY;

  it('is open until `until` and closes at it', () => {
    expect(windowOpen(stamp, until - 1)).toBe(true);
    expect(windowOpen(stamp, until)).toBe(false);
    expect(windowOpen(stamp, until + 1)).toBe(false);
  });

  it('the clock guard: 10 minutes behind seenAt is open, 1 ms more is closed', () => {
    expect(OFFLINE_CLOCK_BACK_MS).toBe(10 * MINUTE);
    expect(windowOpen(stamp, seenAt)).toBe(true);
    expect(windowOpen(stamp, seenAt - 10 * MINUTE)).toBe(true);
    expect(windowOpen(stamp, seenAt - 10 * MINUTE - 1)).toBe(false);
    expect(windowOpen(stamp, NOW)).toBe(false);
  });

  it('is closed for a stamp or a clock that is not a time', () => {
    expect(windowOpen({ ...stamp, until: 'never' }, NOW)).toBe(false);
    expect(windowOpen({ ...stamp, seenAt: 'x' }, seenAt)).toBe(false);
    expect(windowOpen(stamp, Number.NaN)).toBe(false);
  });
});

describe('saveStamp', () => {
  it('takes the window and the versions of an active answer and keeps the larger seenAt', async () => {
    await enrol(rawKey().raw);
    const later = new Date(NOW + 6 * DAY).toISOString();
    const saved = await saveStamp(PROFILE, active(later), NOW + DAY);
    const expected: OfflineStamp = {
      checkedAt: new Date(NOW + DAY).toISOString(),
      until: later,
      maxDays: 5,
      seenAt: new Date(NOW + DAY).toISOString(),
      permissionsVersion: 6,
      configVersion: 12,
    };
    expect(saved).toEqual(expected);
    expect(await storedStamp()).toEqual(expected);
    // A clock behind the stored seenAt does not lower it.
    const back = await saveStamp(PROFILE, active(later), NOW);
    expect(back?.seenAt).toBe(new Date(NOW + DAY).toISOString());
    expect((await storedStamp())?.seenAt).toBe(new Date(NOW + DAY).toISOString());
  });

  it('writes nothing for an answer that is not active, or without a grant', async () => {
    expect(await saveStamp(PROFILE, active(UNTIL), NOW)).toBeNull();
    await enrol(rawKey().raw);
    const before = await rawOffline();
    for (const state of ['revoked', 'not_eligible', 'unknown'] as const) {
      const answer = active(UNTIL);
      const refused = { ...answer, grant: { ...answer.grant, state, until: null } };
      expect(await saveStamp(PROFILE, refused, NOW + DAY)).toBeNull();
    }
    expect((await rawOffline())?.stamp).toEqual(before?.stamp);
  });

  it('keeps the wrap', async () => {
    const { raw } = rawKey();
    await enrol(raw);
    await saveStamp(PROFILE, active(UNTIL), NOW + MINUTE);
    const key = await unwrapDeviceKey(PROFILE);
    const sealed = await seal(await importDeviceKey(raw), 'x', 'p');
    expect(key && (await unseal(key, sealed, 'p'))).toBe('x');
  });
});

describe('the window on a device whose clock is behind the server’s', () => {
  // `until` is the server's time: against a clock 300 days behind it would stay open for 303 days.
  const behind = NOW - 300 * DAY;

  it('ends maxDays after the enrolment by the device’s own clock', async () => {
    vi.setSystemTime(behind);
    const { grant } = await enrol(rawKey().raw);
    expect(grant.stamp.until).toBe(new Date(behind + 3 * DAY).toISOString());
    expect(windowOpen(grant.stamp, behind + 3 * DAY - 1)).toBe(true);
    expect(windowOpen(grant.stamp, behind + 3 * DAY)).toBe(false);
    expect((await storedStamp())?.until).toBe(grant.stamp.until);
  });

  it('ends maxDays after a re-check too; a clock ahead makes it shorter, never longer', async () => {
    vi.setSystemTime(behind);
    await enrol(rawKey().raw);
    const until = new Date(NOW + 5 * DAY).toISOString();
    const saved = await saveStamp(PROFILE, active(until), behind + DAY);
    expect(saved?.until).toBe(new Date(behind + 6 * DAY).toISOString());
    expect((await saveStamp(PROFILE, active(until), NOW + 4 * DAY))?.until).toBe(until);
  });

  it('a clock set back before a re-check opens nothing', async () => {
    await enrol(rawKey().raw);
    const stamp = await saveStamp(PROFILE, active(UNTIL), NOW - DAY);
    expect(stamp && windowOpen(stamp, NOW - DAY)).toBe(false);
  });
});

describe('closeWindow', () => {
  it('closes the window until the next active answer; the key, the wrap and the rest stay', async () => {
    await closeWindow(PROFILE);
    expect(await rawOffline()).toBeUndefined();
    await enrol(rawKey().raw);
    const before = await storedStamp();
    const { wrap } = (await rawOffline()) as OfflineGrantRow;
    await closeWindow(PROFILE);
    const closed = (await storedStamp()) as OfflineStamp;
    expect(closed).toEqual({ ...before, until: new Date(0).toISOString() });
    expect(windowOpen(closed, NOW)).toBe(false);
    expect((await rawOffline())?.wrap).toEqual(wrap);
    await noteSeen(PROFILE, NOW + 5 * MINUTE);
    expect((await storedStamp())?.until).toBe(closed.until);
    expect((await saveStamp(PROFILE, active(UNTIL), NOW + 5 * MINUTE))?.until).toBe(UNTIL);
  });
});

describe('noteSeen', () => {
  it('writes at most once a minute and never lowers seenAt', async () => {
    expect(OFFLINE_SEEN_WRITE_MS).toBe(MINUTE);
    await enrol(rawKey().raw);
    let stamp = (await rawOffline())?.stamp;
    let writes = 0;
    const seenAts: string[] = [];
    // Every 10 seconds for five minutes.
    for (let t = NOW + 10_000; t <= NOW + 5 * MINUTE; t += 10_000) {
      vi.setSystemTime(t);
      const wrote = await noteSeen(PROFILE, t);
      const now = (await rawOffline())?.stamp;
      const changed = JSON.stringify(now) !== JSON.stringify(stamp);
      expect(changed).toBe(wrote);
      if (changed) {
        writes++;
        seenAts.push((await storedStamp())?.seenAt ?? '');
      }
      stamp = now;
    }
    expect(writes).toBe(5);
    expect(seenAts).toEqual([1, 2, 3, 4, 5].map((m) => new Date(NOW + m * MINUTE).toISOString()));

    // A clock that went back never lowers it, also after a minute's wait in memory.
    const top = (await storedStamp())?.seenAt;
    expect(await noteSeen(PROFILE, NOW)).toBe(false);
    expect(await noteSeen(PROFILE, NOW - DAY)).toBe(false);
    expect((await storedStamp())?.seenAt).toBe(top);
  });

  it('reads the stored seenAt: another tab’s larger seenAt is not lowered', async () => {
    await enrol(rawKey().raw);
    const row = await rawOffline();
    const stored = await storedStamp();
    if (!row || !stored) throw new Error('no row');
    const ahead = { ...stored, seenAt: new Date(NOW + DAY).toISOString() };
    await putOffline({ ...row, stamp: await seal(row.key, ahead, offlineStampAad(PROFILE)) });
    expect(await noteSeen(PROFILE, NOW + 2 * MINUTE)).toBe(false);
    expect((await storedStamp())?.seenAt).toBe(ahead.seenAt);
    expect(await noteSeen(PROFILE, NOW + DAY + MINUTE)).toBe(true);
    expect((await storedStamp())?.seenAt).toBe(new Date(NOW + DAY + MINUTE).toISOString());
  });

  it('keeps a wrap another tab writes while the stamp is being sealed', async () => {
    await enrol(rawKey().raw);
    const row = await rawOffline();
    if (!row) throw new Error('no row');
    const { raw } = rawKey();
    const wrap = await seal(row.key, raw, offlineWrapAad(PROFILE));
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const spy = vi.spyOn(crypto.subtle, 'encrypt').mockImplementationOnce(async (...args) => {
      await putOffline({ ...row, wrap });
      return encrypt(...args);
    });
    expect(await noteSeen(PROFILE, NOW + 2 * MINUTE)).toBe(true);
    // Sealed twice: the first write found another row and read it again.
    expect(spy).toHaveBeenCalledTimes(2);
    expect((await rawOffline())?.wrap).toEqual(wrap);
    expect((await storedStamp())?.seenAt).toBe(new Date(NOW + 2 * MINUTE).toISOString());
  });

  it('keeps the other fields of the stamp', async () => {
    await enrol(rawKey().raw);
    const before = await storedStamp();
    await noteSeen(PROFILE, NOW + 2 * MINUTE);
    expect(await storedStamp()).toEqual({
      ...before,
      seenAt: new Date(NOW + 2 * MINUTE).toISOString(),
    });
  });

  it('writes nothing without a grant', async () => {
    expect(await noteSeen(PROFILE, NOW + DAY)).toBe(false);
    expect(await rawOffline()).toBeUndefined();
  });
});

describe('wrap, unwrap and forget', () => {
  it('wrapDeviceKey seals the new device key; unwrap opens it', async () => {
    await enrol(rawKey().raw);
    const { raw } = rawKey();
    expect(await wrapDeviceKey(PROFILE, raw)).toBe(true);
    const row = await rawOffline();
    expect(row?.wrap && (await unseal(row.key, row.wrap, offlineWrapAad(PROFILE)))).toBe(raw);
    const key = await unwrapDeviceKey(PROFILE);
    const sealed = await seal(await importDeviceKey(raw), [1, 2], 'p');
    expect(key && (await unseal(key, sealed, 'p'))).toEqual([1, 2]);
    expect(JSON.stringify(await rawStores())).not.toContain(raw);
  });

  it('wrapDeviceKey without a grant writes nothing; a bad key throws without its text', async () => {
    expect(await wrapDeviceKey(PROFILE, rawKey().raw)).toBe(false);
    expect(await rawOffline()).toBeUndefined();
    await enrol(rawKey().raw);
    const bad = 'AAAA';
    expect(() => wrapDeviceKey(PROFILE, bad)).toThrow(TypeError);
    expect(await unwrapDeviceKey(OTHER)).toBeNull();
  });

  it('unwrapDeviceKey is null without a wrap', async () => {
    await enrol(rawKey().raw);
    const row = await rawOffline();
    await putOffline({ ...row, wrap: null });
    expect(await unwrapDeviceKey(PROFILE)).toBeNull();
    expect((await loadGrant(PROFILE))?.wrap).toBeNull();
  });

  it('forgetGrant deletes the row of the profile only', async () => {
    await enrol(rawKey().raw);
    await enrollDevice(
      fakeApi().api,
      'x',
      { ...ME, user: { id: OTHER.split(':')[1] ?? '' } },
      rawKey().raw,
    );
    await forgetGrant(PROFILE);
    expect(await loadGrant(PROFILE)).toBeNull();
    expect(await rawOffline()).toBeUndefined();
    expect(await loadGrant(OTHER)).not.toBeNull();
  });

  it('uses the page’s one connection: no second open of the database', async () => {
    const open = vi.spyOn(indexedDB, 'open');
    await enrol(rawKey().raw);
    await loadGrant(PROFILE);
    await noteSeen(PROFILE, NOW + DAY);
    await wrapDeviceKey(PROFILE, rawKey().raw);
    await forgetGrant(PROFILE);
    expect(open.mock.calls.filter(([name]) => name === DEVICE_DB)).toEqual([]);
  });
});

describe('the source of src/offline-app', () => {
  it('never reads the key out, never makes it extractable, never logs, never opens IndexedDB', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(join(SRC, file), 'utf8');
      for (const word of ['exportKey', 'extractable: true', 'console.', 'openDb(', 'indexedDB']) {
        expect(text.includes(word), `${file} contains ${word}`).toBe(false);
      }
    }
  });
});
