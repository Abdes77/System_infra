// The display of a money value: the amount as stored and, beside it, about how much it is in the
// workspace's base currency. The converted part is a component of its own, mounted only when the
// workspace has exchange rates, because `useMoney` always asks the server.
import { useTranslation } from '@erp/i18n';
import { convertAmount } from '@erp/money';
import type { Money } from '@erp/records/model';
import { hasMoneyRates, type MoneyState, useMoney } from '../hooks.ts';
import { formatDate, formatMoney, minorDigits, minorToMajor } from './format.ts';

export function isMoney(v: unknown): v is Money {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'amount' in v;
}

export function MoneyValue({ value, converted }: { value: Money; converted: boolean }) {
  const { i18n } = useTranslation('money');
  const hasRates = hasMoneyRates();
  return (
    <>
      {formatMoney(value, i18n.language)}
      {converted && hasRates ? <ConvertedValue value={value} /> : null}
    </>
  );
}

/**
 * The value in the base currency and, for an old rate, its day. `null` when there is nothing
 * honest to show: the money data is not there, no default company (its base is a fallback), the
 * value is in the base currency, no rate, or an amount too large to convert exactly.
 */
function convert(value: Money, money: MoneyState): { amount: Money; staleDay?: string } | null {
  const { status, context, rates } = money;
  if (status !== 'ready' || !context || !rates || context.defaultEntityId === null) return null;
  const base = context.baseCurrency;
  // After a change of the base the two answers may differ for a moment.
  if (rates.base !== base || value.currency === base) return null;
  const rate = Object.hasOwn(rates.rates, value.currency) ? rates.rates[value.currency] : undefined;
  if (!rate) return null;
  try {
    const amount = convertAmount(value.amount, value.currency, base, rate.rate);
    return {
      amount: { amount, currency: base },
      ...(rate.stale && rate.day ? { staleDay: rate.day } : {}),
    };
  } catch {
    // `convertAmount` refuses what is not exact any more (above 2^53) and a text that is no rate.
    return null;
  }
}

/** "1,234.00 SEK": always with the code, from the exact decimal text and not a floating number. */
function amountText(m: Money, lang: string): string {
  // With the point, as `Intl.NumberFormat` reads a decimal text.
  const major = minorToMajor(m.amount, m.currency, 'en');
  const digits = minorDigits(m.currency);
  const number = new Intl.NumberFormat(lang, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(major as `${number}`);
  return `${number} ${m.currency}`;
}

function ConvertedValue({ value }: { value: Money }) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const found = convert(value, useMoney({ rates: true }));
  if (!found) return null;
  const amount = amountText(found.amount, lang);
  return (
    <>
      {' '}
      <bdi data-slot="money-converted" className="text-muted-foreground ms-1 text-xs">
        <span aria-hidden="true">{t('converted', { amount })}</span>
        <span className="sr-only">{t('convertedSpoken', { amount })}</span>
        {found.staleDay ? (
          <span data-slot="money-rate-day" className="ms-1 inline-block">
            {' '}
            {t('rateFrom', { day: formatDate(found.staleDay, lang) })}
          </span>
        ) : null}
      </bdi>
    </>
  );
}
