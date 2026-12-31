// The entry of the script a customer's website loads (tools/build/widget.mjs), and
// `@erp/inbox-widget-client/browser` for the chat that bundles the client: the client with the
// page's own storage, fetch, timers, clock and chance. It is the only file of the package that
// names a global, and it does nothing until the page calls `createClient`.

import { createWidgetClient, type WidgetClient } from './client.ts';
import type { ClockPort, FetchPort, PutPort, StoragePort } from './ports.ts';
import type { UploadPorts } from './upload.ts';

type PutInit = Parameters<PutPort>[1] & {
  method: 'PUT';
  credentials: 'omit';
  mode: 'cors';
  redirect: 'error';
};

/** What of the page is used; each is called as a member, so `this` is the page's global object. */
interface Page {
  localStorage: StoragePort | null | undefined;
  fetch: FetchPort & ((url: string, init: PutInit) => ReturnType<PutPort>);
  setTimeout: ClockPort['setTimeout'];
  clearTimeout: ClockPort['clearTimeout'];
  /** `subtle` is absent on a page that is not secure. */
  crypto?: { subtle?: { digest(name: 'SHA-256', bytes: Uint8Array): Promise<ArrayBuffer> } };
}

const page = globalThis as unknown as Page;

/** The page's `localStorage`; where even reading the property is refused, a storage in memory. */
function pageStorage(): StoragePort {
  try {
    const storage = page.localStorage;
    if (storage) return storage;
  } catch {
    // Blocked site data: the conversation then lasts as long as the page.
  }
  const entries = new Map<string, string>();
  return {
    getItem: (k) => entries.get(k) ?? null,
    setItem: (k, v) => void entries.set(k, v),
    removeItem: (k) => void entries.delete(k),
  };
}

/** Sends files to their signed addresses; undefined where the page cannot hash them. */
function pageUpload(): UploadPorts | undefined {
  const subtle = page.crypto?.subtle;
  if (!subtle) return undefined;
  return {
    put: (url, { headers, body, signal }) =>
      page.fetch(url, {
        method: 'PUT',
        headers,
        body,
        // The address alone lets the file in: nothing of the visitor goes with it, nor elsewhere.
        credentials: 'omit',
        mode: 'cors',
        redirect: 'error',
        signal,
      }),
    async sha256(bytes) {
      const digest = await subtle.digest('SHA-256', bytes);
      let hex = '';
      for (const byte of new Uint8Array(digest)) hex += (byte + 256).toString(16).slice(1);
      return hex;
    },
  };
}

export interface CreateClientOptions {
  baseUrl: string;
  key: string;
  /** No conversation begins without a name (`WidgetClientOptions`). */
  nameRequired?: boolean;
}

export function createClient({ baseUrl, key, nameRequired }: CreateClientOptions): WidgetClient {
  const upload = pageUpload();
  return createWidgetClient({
    baseUrl,
    key,
    nameRequired: nameRequired === true,
    ...(upload ? { upload } : {}),
    storage: pageStorage(),
    fetch: (url, init) => page.fetch(url, init),
    clock: {
      // Not `performance.now()`: that one can stand still while the computer sleeps.
      now: () => Date.now(),
      setTimeout: (run, ms) => page.setTimeout(run, ms),
      clearTimeout: (handle) => page.clearTimeout(handle),
    },
    random: () => Math.random(),
  });
}
