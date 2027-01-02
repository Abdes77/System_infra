// What a signup would give and cost (`signup.terms`), read for what the form says now: at once when
// the form is entered or a field is left, else after the entries rested. A question with a code
// counts as a try on the server, so nothing is asked at a key press; a late answer to older entries
// is dropped.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';

export type Terms = Awaited<ReturnType<typeof api.signup.terms>>;
export type TermsInput = { planKey?: string; offer?: string; seats: number; withoutOffer?: true };

/** How long the entries rest before they are asked about. */
export const REST_MS = 600;

type Answer = { key: string } & ({ terms: Terms } | { error: unknown });

/** What `signup.start` is told the visitor saw: the terms on the screen, nulls included. */
export const seenOf = ({ offer, price }: Terms) => ({
  offerId: offer?.id ?? null,
  days: offer?.days ?? null,
  amount: price?.amount ?? null,
  currency: price?.currency ?? null,
  interval: price?.interval ?? null,
  tax: price?.tax ?? null,
});

/**
 * Whether these terms can be agreed to: whoever has to pay or give a card has read a price, and the
 * offer's own price, if it has one, can be charged.
 */
export const mayConfirm = ({ offer, price, unsold }: Terms): boolean =>
  price !== null || (offer !== null && !offer.cardRequired && !unsold);

/**
 * The terms for `input`, asked while `active`; `input` null: the entries cannot be asked about.
 * `terms` and `error` belong to `input` as it is now, and are both absent while it is read.
 */
export function useTerms(input: TermsInput | null, active: boolean) {
  const key = input ? JSON.stringify(input) : null;
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [turn, setTurn] = useState(0);
  const latest = useRef(input);
  latest.current = input;
  /** The entries asked about last, and the number of that question. */
  const asked = useRef<{ key: string | null; planKey?: string | undefined; number: number }>({
    key: null,
    number: 0,
  });
  const entered = useRef(false);

  const ask = useCallback(() => {
    const now = latest.current;
    if (!now) return;
    const mine = asked.current.number + 1;
    const its = JSON.stringify(now);
    asked.current = { key: its, planKey: now.planKey, number: mine };
    // A failure of before is not said while it is asked again.
    setAnswer((found) => (found && 'error' in found ? null : found));
    const take = (found: Answer) => {
      if (asked.current.number === mine) setAnswer(found);
    };
    void (async () => {
      try {
        take({ key: its, terms: await api.signup.terms(now) });
      } catch (error) {
        take({ key: its, error });
      }
    })();
  }, []);

  useEffect(() => {
    if (!active) {
      // The form was left: back in it the terms are read anew, and until then those of before are
      // neither shown nor agreed to, nor is an answer that is still on its way.
      entered.current = false;
      asked.current = { ...asked.current, number: asked.current.number + 1 };
      setAnswer(null);
      return;
    }
    if (key === null) return;
    if (!entered.current || asked.current.key === null) {
      entered.current = true;
      ask();
      return;
    }
    if (asked.current.key === key) return;
    // The plan changes by a button, not by typing: there is nothing to wait for.
    if (latest.current?.planKey !== asked.current.planKey) {
      ask();
      return;
    }
    const timer = window.setTimeout(ask, REST_MS);
    return () => window.clearTimeout(timer);
  }, [active, key, turn, ask]);

  /** A field was left: what was not asked about yet is asked now. */
  const askNow = useCallback(() => {
    const now = latest.current;
    if (now && JSON.stringify(now) !== asked.current.key) ask();
  }, [ask]);

  /** Read again, and nothing of before is shown meanwhile. On the way into the form that asks. */
  const reload = useCallback(() => {
    if (!active) return;
    setAnswer(null);
    ask();
  }, [active, ask]);

  /** Another user: their terms are others. */
  const reset = useCallback(() => {
    asked.current = { key: null, number: asked.current.number + 1 };
    setAnswer(null);
    setTurn((n) => n + 1);
  }, []);

  const current = answer !== null && answer.key === key ? answer : null;
  return {
    terms: current && 'terms' in current ? current.terms : undefined,
    error: current && 'error' in current ? current.error : undefined,
    askNow,
    reload,
    reset,
  };
}
