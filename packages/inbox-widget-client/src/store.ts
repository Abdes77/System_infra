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
  /**
   * The list ends at this cursor, which is stored when the visitor saw all of it (`shown`). The token
   * stays the stored one, also another tab's, but only of the same conversation.
   */
  see(cursor: string, shown?: boolean): void;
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

const SEEN_PATTERN = /^[\w-]+$/;
/** `value` when it can be a cursor; anything else is dropped. */
const seenOf = (value: unknown): string | null =>
  typeof value === 'string' && value.length <= AFTER_MAX && SEEN_PATTERN.test(value) ? value : null;

function entryOf(stored: string): Entry | null {
  try {
    // Of `null` nothing can be taken: that throws too.
    const { v, token, seen }: Record<string, unknown> = JSON.parse(stored);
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
  /**
   * The tokens and places of this page's conversation. An entry with none of them is another one,
   * begun in another tab: a place of this one would hide what is new there.
   */
  const ours = new Set<string | null>();

  const change = (entry: Entry | null, store: () => void): void => {
    memory = entry;
    stale = false;
    try {
      store();
    } catch {
      stale = true;
    }
  };

  const clear = (): void => change(null, () => storage.removeItem(name));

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
    if (!seen) ours.clear();
    ours.add(token).add(seen ?? token);
    change({ token, seen }, () =>
      storage.setItem(name, JSON.stringify({ v: 1, token, ...(seen && { seen }) })),
    );
  };

  return {
    read: () => load()?.token ?? null,
    seen: () => load()?.seen ?? null,
    write,
    see(cursor, shown = true) {
      const entry = load();
      if (!entry || !seenOf(cursor)) return;
      ours.add(cursor);
      // Another tab renewed the session: its token is known before it reads on.
      if (ours.has(entry.seen)) ours.add(entry.token);
      if (!shown || entry.seen === cursor) return;
      if (ours.has(entry.token)) write(entry.token, cursor);
    },
    clear,
  };
}
