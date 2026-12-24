// The visitor's token in the storage the caller gives and, beside it, `seen`: the list's own opaque
// cursor up to which the visitor was shown the conversation. Never a name, e-mail, phone or message.
// A storage that throws (private mode, blocked, full) never fails anything; both then live in memory.
//
// Ported from the owner's repository Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, packages/widget-embed/src/browser/main.ts (`load` and
// `save` in `boot`).

import { isToken } from './input.ts';
import type { StoragePort } from './ports.ts';
import { AFTER_MAX } from './wire.ts';

export interface TokenStore {
  read(): string | null;
  /** The cursor kept with the token. */
  seen(): string | null;
  /** Another token, with the cursor that goes on with it; without one, none is kept. */
  write(token: string, seen?: string | null): void;
  /** The conversation was shown up to this cursor. The token stays the stored one, also another tab's. */
  see(cursor: string): void;
  clear(): void;
}

export interface TokenStoreOptions {
  storage: StoragePort;
  /** The origin of the API. */
  origin: string;
  /** The widget key. */
  key: string;
}

interface Entry {
  token: string;
  seen: string | null;
}

const SEEN_PATTERN = new RegExp(`^[A-Za-z0-9_-]{1,${AFTER_MAX}}$`);
/** `value` when it can be a cursor; anything else is dropped. */
const seenOf = (value: unknown): string | null =>
  typeof value === 'string' && SEEN_PATTERN.test(value) ? value : null;

function entryOf(stored: string): Entry | null {
  try {
    const value: unknown = JSON.parse(stored);
    if (typeof value !== 'object' || value === null) return null;
    const { v, token, seen } = value as { v?: unknown; token?: unknown; seen?: unknown };
    return v === 1 && isToken(token) ? { token, seen: seenOf(seen) } : null;
  } catch {
    return null;
  }
}

export function createTokenStore({ storage, origin, key }: TokenStoreOptions): TokenStore {
  const name = `vanyre-widget:${origin}:${key}`;
  let memory: Entry | null = null;
  // Set while the storage could not take the last change: what it holds is then out of date.
  let stale = false;

  const clear = (): void => {
    memory = null;
    try {
      storage.removeItem(name);
      stale = false;
    } catch {
      stale = true;
    }
  };

  const load = (): Entry | null => {
    if (stale) return memory;
    let stored: string | null;
    try {
      stored = storage.getItem(name);
    } catch {
      return memory;
    }
    memory = stored === null ? null : entryOf(stored);
    if (stored !== null && !memory) clear();
    return memory;
  };

  const write = (token: string, given: string | null = null): void => {
    if (!isToken(token)) {
      clear();
      return;
    }
    const seen = seenOf(given);
    memory = { token, seen };
    try {
      storage.setItem(name, JSON.stringify({ v: 1, token, ...(seen === null ? {} : { seen }) }));
      stale = false;
    } catch {
      stale = true;
    }
  };

  return {
    read: () => load()?.token ?? null,
    seen: () => load()?.seen ?? null,
    write,
    see(cursor) {
      const entry = load();
      if (entry && seenOf(cursor) !== null && entry.seen !== cursor) write(entry.token, cursor);
    },
    clear,
  };
}
