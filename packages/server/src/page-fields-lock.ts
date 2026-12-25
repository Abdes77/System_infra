// One lock per Facebook Page around its list of webhook fields (`subscribed_apps`).
//
// Meta keeps one list per Page and app, and a write replaces it. Lead forms add `leadgen`, the inbox
// `messages`, comments `feed`, so two writers that read before either wrote lose a field. The list
// belongs to the Page and our one app, not to a tenant, and so does the lock.
//
// How a caller works, all inside `run`:
//   1. read the fields with the Page's token, with `held.signal` on the request;
//   2. decide; when the own field is there already, nothing is written;
//   3. `await held.confirm()`, directly before the write;
//   4. write what was read plus the own field, in one request with a limit under 20 s.
// `busy` is tried again later. The list is never written without the lock.
import { type HeldPlatformLock, withPlatformLock } from '@erp/db';

/** What must be left of the lock when a write starts, in milliseconds. */
export const PAGE_WRITE_LEFT_MS = 20_000;

/** The name of a Page's lock. No other advisory lock of the repository begins like this. */
export const PAGE_FIELDS_LOCK_PREFIX = 'platform.page_fields:';

export type PageFieldsLock<T> = { got: true; value: T } | { got: false; why: 'busy' };

export interface HeldPage {
  /** Call directly before the write. Throws PageLockLostError when the lock is gone or too little of its time is left. */
  confirm(): Promise<void>;
  /** Ends when the time of the lock is over: hand it to the requests. */
  signal: AbortSignal;
}

/** The lock of the Page is gone or nearly over: nothing may be written; begin again later. */
export class PageLockLostError extends Error {
  constructor() {
    super('the lock of the Page is gone or too little of its time is left');
    this.name = 'PageLockLostError';
  }
}

const PAGE_ID = /^[0-9]{1,30}$/;

/**
 * Runs `run` while no other process, app or tenant works on the webhook fields of this Page.
 *
 * - **How long**: the lock is held for 45 s at most; then `signal` aborts and the next one gets it.
 *   `confirm()` refuses when less than 20 s are left, so a write that starts after it and has a
 *   limit under 20 s ends inside the lock.
 * - **No tenant transaction is open across the calls to Meta**: read what is needed before, store
 *   what came of it after. A transaction held that long would keep a connection of the tenant's
 *   pool and its row locks, and it is ended by the limit for tenant transactions.
 * - **Two tenants of one Page** wait for one another and learn nothing about each other, neither
 *   from the wait nor from the refusal: `busy` is the same whoever holds the lock, a writer of the
 *   same tenant and a process with too much to do included.
 * - `busy` comes when the lock was not free within `waitMs` (10 s, at most 30 s); `run` was not
 *   called. A platform database that cannot be reached throws, and `run` was not called either.
 * - A call inside `run` for the same Page is `busy` after its wait: there is no re-entry.
 * - What `run` throws comes out unchanged, and the lock is given back on every way out.
 */
export function withPageFieldsLock<T>(
  pageId: string,
  run: (held: HeldPage) => Promise<T>,
  opts: { waitMs?: number } = {},
): Promise<PageFieldsLock<T>> {
  return pageFieldsLockTimed(pageId, run, { waitMs: opts.waitMs });
}

/** `withPageFieldsLock` with other times. For tests only: callers use `withPageFieldsLock`. */
export async function pageFieldsLockTimed<T>(
  pageId: string,
  run: (held: HeldPage) => Promise<T>,
  times: { waitMs?: number; holdMs?: number; writeLeftMs?: number },
): Promise<PageFieldsLock<T>> {
  if (typeof pageId !== 'string' || !PAGE_ID.test(pageId)) {
    throw new TypeError('the id of a Page is 1 to 30 digits');
  }
  const { waitMs, holdMs, writeLeftMs = PAGE_WRITE_LEFT_MS } = times;
  const held = (lock: HeldPlatformLock): HeldPage => ({
    async confirm() {
      if (!(await lock.stands(writeLeftMs))) throw new PageLockLostError();
    },
    signal: lock.signal,
  });
  return withPlatformLock(PAGE_FIELDS_LOCK_PREFIX + pageId, (lock) => run(held(lock)), {
    waitMs,
    holdMs,
  });
}
