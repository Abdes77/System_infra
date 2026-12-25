// What `/billing` keeps in this tab while the browser is at the payment page (TUI08, QU08.9): the
// terms it asked for, so that "Check again" after the way back asks for the same ones (other terms
// would end a session that is not paid yet), and how the status stood. No address and no secret.
// They are the terms of the user who asked for them: for another one there are none.
const KEY = 'billing.checkout';

/** Longer than any payment page lives (an hour); what was kept longer ago is a bookmark, not a way back. */
const KEPT_MS = 24 * 60 * 60 * 1000;

/**
 * How long the page only waits after the way back, before it offers "Check again". The payment's
 * event is normally here within seconds, so three minutes of the page's polling means it is late.
 * Asking is harmless at any time, and the server attaches the payment itself after ten minutes.
 */
export const CHECK_AFTER_MS = 3 * 60 * 1000;

export interface Terms {
  planKey: string;
  seats: number;
  /** `signatureOf` the status when the page was left. */
  signature: string;
}

export function keepTerms(user: string, terms: Terms): void {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...terms, user, at: Date.now() }));
  } catch {
    // No storage: after the way back the form is offered instead of "Check again".
  }
}

/**
 * The kept terms; `'old'` when they are from too long ago; `undefined` when there are none. What
 * another user kept is dropped.
 */
export function readTerms(user: string): Terms | 'old' | undefined {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null') as
      | (Partial<Terms> & { user?: unknown; at?: unknown })
      | null;
    if (kept && kept.user !== user) {
      forgetTerms();
      return undefined;
    }
    const { planKey, seats, signature, at } = kept ?? {};
    if (typeof planKey !== 'string' || typeof signature !== 'string') return undefined;
    if (!Number.isInteger(seats) || typeof at !== 'number') return undefined;
    return Date.now() - at > KEPT_MS ? 'old' : { planKey, seats: seats as number, signature };
  } catch {
    return undefined;
  }
}

export function forgetTerms(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}
