// The input of a money value: the amount as typed and its currency. With more than one usable
// currency (`money.context`) the currency is a select, else a text. Another currency reads the
// typed amount again in its own minor units and rounds nothing: an amount with too many decimals
// is refused and stays as typed. Only the money context is asked here, never the rates.
//
// Until the context has answered, a new value is read in `DEFAULT_CURRENCY`, which nobody chose:
// when the answer comes, the typed text is read again in the workspace's base currency.
import { useTranslation } from '@erp/i18n';
import type { FieldValue as StoredValue, ValueIssueCode } from '@erp/records/model';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMoney } from '../hooks.ts';
import { DraftControl, type Parse, type Reread } from './DraftControl.tsx';
import type { FieldInputProps } from './FieldInput.tsx';
import { decimalSign, hasTwoReadings, majorToMinor, minorToMajor, sameValue } from './format.ts';
import { isMoney } from './MoneyValue.tsx';

/** The currency of a new value when neither the field nor the workspace names one. */
export const DEFAULT_CURRENCY = 'USD';

const NONE: readonly string[] = [];

/** Writes a stored amount as a person of the language `lang` types it. */
const formatIn = (lang: string) => (v: StoredValue | null | undefined) =>
  isMoney(v) ? minorToMajor(v.amount, v.currency, lang) : '';

/** Reads an amount typed in the language `lang` in the minor units of `currency`. */
const parseIn =
  (currency: string, lang: string): Parse =>
  (s) => {
    const amount = majorToMinor(s, currency, lang);
    return amount === null ? null : { amount, currency };
  };

/** The names of currencies in a language; the code itself for one without a name. */
function currencyNames(lang: string): (code: string) => string {
  let names: Intl.DisplayNames | undefined;
  return (code) => {
    try {
      names ??= new Intl.DisplayNames(lang, { type: 'currency' });
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
}

export function MoneyControl(props: FieldInputProps) {
  const { value } = props;
  const { t, i18n } = useTranslation('money');
  const { t: tr } = useTranslation('records');
  const lang = i18n.language;
  const format = useMemo(() => formatIn(lang), [lang]);
  // A context that was read stays in use when a later read of it fails.
  const { context } = useMoney();
  const usable = context?.currencies ?? NONE;
  const several = usable.length > 1;
  const stored = isMoney(value) ? value.currency : undefined;
  // The currency the person works in when the value does not say it (an amount that is empty or
  // refused), with the value it belongs to: a value changed from outside ends it.
  const [held, setHeld] = useState<{ currency: string; value: typeof value } | null>(null);
  useEffect(() => {
    // Dropped, not only passed over: the same value may come back (another record and back).
    setHeld((h) => (h && sameValue(h.value, value) ? h : null));
  }, [value]);
  const holding = held && sameValue(held.value, value) ? held.currency : undefined;
  const fallback = holding ?? props.currency ?? context?.baseCurrency ?? DEFAULT_CURRENCY;
  const currency = several
    ? (holding ?? stored ?? fallback)
    : (props.currency ?? holding ?? stored ?? fallback);
  // The value this input reported last, and the newest one that came from outside.
  const own = useRef<{ value: typeof value } | null>(null);
  const outside = useRef(value);
  // Something was typed for a new value before the context was there to name its currency.
  const waited = useRef(false);
  useEffect(() => {
    if (own.current && sameValue(own.current.value, value)) return;
    own.current = null;
    outside.current = value;
    waited.current = false;
  }, [value]);
  // `holding` without `waited`: the person works in a currency named before the context was lost
  // (it is read anew after a change of rights); that one stays.
  const isNew = () =>
    props.currency === undefined &&
    !context &&
    (outside.current ?? null) === null &&
    (holding === undefined || waited.current);

  // Codes that are not usable but were selected here, so that the person can go back to them.
  const [kept, setKept] = useState<readonly string[]>([]);
  const reread = useRef<Reread>(null);

  // The newly chosen currency while the amount is read in it; else the edit is in `currency`.
  const reading = useRef<string | null>(null);

  const names = useMemo(() => currencyNames(lang), [lang]);
  const codes = [...new Set([...usable, ...kept, currency])];

  const report = {
    onChange(next: StoredValue | null) {
      // Without a select, a cleared amount starts again with the currency of a new value.
      setHeld(
        next === null && !several ? null : { currency: reading.current ?? currency, value: next },
      );
      own.current = { value: next };
      waited.current = next !== null && isNew();
      props.onChange(next);
    },
    onIssue(issue: ValueIssueCode | null) {
      if (issue) {
        setHeld({ currency: reading.current ?? currency, value });
        waited.current = isNew();
      }
      props.onIssue?.(issue);
    },
  };
  const readIn = (next: string) => {
    setHeld({ currency: next, value });
    reading.current = next;
    reread.current?.(parseIn(next, lang));
    reading.current = null;
  };
  const choose = (next: string) => {
    if (!usable.includes(currency)) setKept((k) => [...new Set([...k, currency])]);
    readIn(next);
  };
  // The text typed while waiting is read again; the codes offered do not get the one it leaves.
  const arrived = useRef(readIn);
  arrived.current = readIn;
  const base = context?.baseCurrency;
  useEffect(() => {
    if (base === undefined || !waited.current) return;
    waited.current = false;
    if (base !== DEFAULT_CURRENCY) arrived.current(base);
  }, [base]);

  return (
    <span
      className={several ? 'flex items-start gap-2' : 'flex items-center gap-2'}
      data-slot="money-input"
    >
      <DraftControl
        {...props}
        {...report}
        kind="input"
        inputMode="decimal"
        dir="ltr"
        format={format}
        parse={parseIn(currency, lang)}
        explain={(s) =>
          hasTwoReadings(s, lang) ? tr('field.twoReadings', { sign: decimalSign(lang) }) : null
        }
        reread={reread}
      />
      {several ? (
        <select
          data-slot="money-currency"
          aria-label={t('currency')}
          className="border-input bg-background w-28 shrink-0 rounded-md border px-2 py-1.5 text-sm"
          disabled={props.disabled}
          value={currency}
          onChange={(e) => choose(e.target.value)}
        >
          {codes.map((code) => {
            const name = names(code);
            return (
              <option key={code} value={code}>
                {name === code ? code : t('currencyOption', { code, name })}
              </option>
            );
          })}
        </select>
      ) : (
        <span className="text-muted-foreground text-sm">{currency}</span>
      )}
    </span>
  );
}
