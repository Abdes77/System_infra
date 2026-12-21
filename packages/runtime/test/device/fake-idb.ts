// Installs an in-memory IndexedDB (fake-indexeddb, Apache-2.0, a development dependency of
// @erp/runtime) for the device store tests. The server's seal-compat test imports this file by
// relative path so that `fake-indexeddb` resolves from this package.
import 'fake-indexeddb/auto';
import { DEVICE_DB } from '../../src/device/format.ts';

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Opens `erp-device` with plain IndexedDB calls (no version: the one the store created). */
export function openRaw(): Promise<IDBDatabase> {
  return done(indexedDB.open(DEVICE_DB));
}

/** Every raw value of both stores, read with plain IndexedDB calls. */
export async function rawRows(): Promise<{ profiles: unknown[]; entries: unknown[] }> {
  const db = await openRaw();
  try {
    const tx = db.transaction(['profiles', 'entries'], 'readonly');
    const profiles = await done(tx.objectStore('profiles').getAll());
    const entries = await done(tx.objectStore('entries').getAll());
    return { profiles, entries };
  } finally {
    db.close();
  }
}

/** Writes raw rows with plain IndexedDB calls (to stage what another build or tab left). */
export async function putRaw(store: 'profiles' | 'entries', rows: unknown[]): Promise<void> {
  const db = await openRaw();
  try {
    const tx = db.transaction([store], 'readwrite');
    for (const row of rows) await done(tx.objectStore(store).put(row));
  } finally {
    db.close();
  }
}

/** A fresh device key: the raw base64url text `device.open` hands out, and its bytes. */
export function rawKey(): { raw: string; bytes: Uint8Array } {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  const raw = btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { raw, bytes };
}

/** Every raw value of every store of `erp-device`, by store name, read with plain IndexedDB calls. */
export async function rawStores(): Promise<Record<string, unknown[]>> {
  const db = await openRaw();
  try {
    const names = [...db.objectStoreNames];
    if (names.length === 0) return {};
    const tx = db.transaction(names, 'readonly');
    const all: Record<string, unknown[]> = {};
    for (const name of names) all[name] = await done(tx.objectStore(name).getAll());
    return all;
  } finally {
    db.close();
  }
}
