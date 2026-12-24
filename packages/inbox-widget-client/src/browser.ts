// The entry of the script a customer's website loads (tools/build/widget.mjs), and
// `@erp/inbox-widget-client/browser` for the chat that bundles the client: the client with the
// page's own storage, fetch, timers, clock and chance. It is the only file of the package that
// names a global, and it does nothing until the page calls `createClient`.

import { createWidgetClient, type WidgetClient } from './client.ts';
import type { ClockPort, FetchPort, StoragePort } from './ports.ts';

/** What of the page is used; each is called as a member, so `this` is the page's global object. */
interface Page {
  localStorage: StoragePort | null | undefined;
  fetch: FetchPort;
  setTimeout: ClockPort['setTimeout'];
  clearTimeout: ClockPort['clearTimeout'];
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

export interface CreateClientOptions {
  baseUrl: string;
  key: string;
  /** No conversation begins without a name (`WidgetClientOptions`). */
  nameRequired?: boolean;
}

export function createClient({ baseUrl, key, nameRequired }: CreateClientOptions): WidgetClient {
  return createWidgetClient({
    baseUrl,
    key,
    nameRequired: nameRequired === true,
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
