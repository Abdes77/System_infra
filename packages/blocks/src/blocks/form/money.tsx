// The currency of the amounts a person types into the form. Until `money.context` has answered,
// the input of an empty money field reports its amount in `DEFAULT_CURRENCY`, which nobody chose.
// The form remembers such an amount as guessed, reads it again in the workspace's base currency
// once that is known, and holds a save back that still has one. The currency of a stored, copied
// or default value and one the person chose are never guesses.
import type { Money, FieldValue as StoredValue } from '@erp/records/model';
import { type ReactNode, useLayoutEffect, useMemo, useState } from 'react';
import { minorDigits } from '../../fields/format.ts';
import { DEFAULT_CURRENCY, majorToMinor, minorToMajor } from '../../fields/index.ts';
import { type MoneyState, useMoney } from '../../hooks.ts';
import type { ListField } from '../list/query.ts';
import type { Draft } from './model.ts';

/** One reason a save may have to wait for: an answer the form asked for and does not have yet. */
export interface SaveHold {
  /** The save as it stands now cannot go without the answer. */
  needed: boolean;
  /** The answer may still come; when it is neither there nor open, a needed one refuses the save. */
  open: boolean;
}

/**
 * What the form knows of an input that was used before the base currency was known: `amount`, the
 * draft holds its amount in the guessed currency; `text`, its text was refused in the guessed
 * currency and is not in the draft; `refused`, its text was refused in the known one.
 */
type Guess = 'amount' | 'text' | 'refused';

interface Answer {
  status: MoneyState['status'];
  /** The first base currency this form was told: the one every guess is read in. */
  first: string | null;
  /** The newest one: an empty field starts with it. A read that fails later does not remove it. */
  latest: string | null;
}

const ASKED: Answer = { status: 'loading', first: null, latest: null };

function moneyOf(value: StoredValue | null | undefined): Money | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
}
const currencyOf = (value: StoredValue | null | undefined) => moneyOf(value)?.currency;

/**
 * An amount of the guessed currency read in `currency` by its major units: 12.50 is 12.500 in a
 * currency with three decimals. `null` when it has more decimals than the currency: never rounded.
 */
export function readAgain(value: Money, currency: string): Money | null {
  // Written and read here alone, so in one language, whichever the person's is: with the point.
  const major = minorToMajor(value.amount, value.currency, 'en');
  // 12.00 is 12, which a currency without decimals has.
  const plain = major.includes('.') ? major.replace(/\.?0+$/, '') : major;
  const amount = majorToMinor(plain, currency, 'en');
  return Number.isSafeInteger(amount) ? { amount: amount as number, currency } : null;
}

/** Asks for the money context (`useMoney` always does) and hands on what it says. */
function MoneyWatch({ report }: { report(status: Answer['status'], base: string | null): void }) {
  const { status, context } = useMoney();
  const base = context?.baseCurrency ?? null;
  // Before the paint, so that a currency read earlier stands in the field from the start.
  useLayoutEffect(() => report(status, base), [report, status, base]);
  return null;
}

export interface FormMoney {
  /** To be rendered in the form (it has a key of its own); nothing is asked when no money field can be edited. */
  watch: ReactNode;
  /** What was typed, with every guessed amount in the base currency as soon as that is known. */
  draft: Draft;
  /** The base currency for the fields to be entered again; those keep a save back. */
  again: ReadonlyMap<string, string>;
  hold: SaveHold;
  /** The `currency` of the field's input; `undefined` leaves it to the value or the input. */
  currencyFor(field: ListField, value: StoredValue | null | undefined): string | undefined;
  /** An edit of the field, a refused one, all edits gone. */
  typed(ref: string, value: StoredValue | null): void;
  refused(ref: string): void;
  clear(): void;
  /** Asks for a context that failed once more. */
  askAgain(): void;
}

/**
 * `typed` is what the inputs reported; `known` the values beneath it (the saved record, or the
 * copied and default values), whose currency a field keeps when it is emptied and filled again.
 */
export function useFormMoney(
  fields: readonly ListField[],
  canWrite: boolean,
  typed: Draft,
  known: Draft | undefined,
): FormMoney {
  const [answer, setAnswer] = useState(ASKED);
  const [guesses, setGuesses] = useState<Readonly<Record<string, Guess>>>({});
  const [asked, setAsked] = useState(0);
  const [report] = useState(() => (status: Answer['status'], base: string | null) => {
    setAnswer((a) => ({ status, first: a.first ?? base, latest: base ?? a.latest }));
  });
  const { status, first, latest } = answer;
  const watching =
    canWrite && fields.some(({ field }) => field.type === 'money' && !field.readonly);

  const { draft, again } = useMemo(() => {
    const again = new Map<string, string>();
    if (first === null) return { draft: typed, again };
    const read: Record<string, StoredValue | null> = { ...typed };
    for (const [ref, guess] of Object.entries(guesses)) {
      const amount = guess === 'amount' ? moneyOf(typed[ref]) : null;
      if (amount) {
        const value = readAgain(amount, first);
        if (value) read[ref] = value;
        else again.set(ref, first);
      } else if (guess === 'text' && minorDigits(first) > minorDigits(DEFAULT_CURRENCY)) {
        // Refused for its decimals perhaps, which this currency has.
        again.set(ref, first);
      }
    }
    return { draft: read, again };
  }, [typed, guesses, first]);

  /** Whether the base currency is still to come; never so with a client that has no money. */
  const unknown = first === null && status !== 'ready';
  const mark = (ref: string, guess: Guess | null) =>
    setGuesses((all) => {
      if (guess) return all[ref] === guess ? all : { ...all, [ref]: guess };
      if (!(ref in all)) return all;
      const { [ref]: _gone, ...rest } = all;
      return rest;
    });

  return {
    watch: watching ? <MoneyWatch key={`money-${asked}`} report={report} /> : null,
    draft,
    again,
    hold: {
      needed: unknown && Object.values(guesses).includes('amount'),
      open: watching && first === null && status === 'loading',
    },
    currencyFor({ ref, field }, value) {
      if (field.type !== 'money') return undefined;
      if (ref in guesses) return first ?? undefined;
      if (currencyOf(value)) return undefined;
      return currencyOf(known?.[ref]) ?? latest ?? undefined;
    },
    typed(ref, value) {
      // An amount that is a guess already stays one when a copied value arrives under it.
      const guessed =
        unknown &&
        currencyOf(value) === DEFAULT_CURRENCY &&
        (ref in guesses || !currencyOf(known?.[ref]));
      mark(ref, guessed ? 'amount' : null);
    },
    refused(ref) {
      if (fields.find((f) => f.ref === ref)?.field.type !== 'money') return;
      if (ref in guesses) mark(ref, unknown ? 'text' : 'refused');
      else if (unknown && !currencyOf(typed[ref]) && !currencyOf(known?.[ref])) mark(ref, 'text');
    },
    clear: () => setGuesses({}),
    askAgain: () => setAsked((n) => n + 1),
  };
}
