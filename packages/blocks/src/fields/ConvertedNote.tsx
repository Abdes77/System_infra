// What a block says beside a total it asked to have converted: "converted", with the rates used
// for the pointer (tooltip) and for a screen reader (hidden text), the day of an old rate, or that
// the amounts could not be converted.
import { useTranslation } from '@erp/i18n';
import type { TotalsConversion } from '../hooks.ts';
import { conversionSummary } from './convertedTotal.ts';
import { formatDate } from './format.ts';

export function ConvertedNote({
  conversion,
  refused,
}: {
  conversion: TotalsConversion | undefined;
  /** The server refused to convert these amounts. */
  refused: boolean;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  if (refused) {
    return (
      <p data-slot="convert-refused" role="status" className="text-muted-foreground text-xs">
        {t('totals.refused')}
      </p>
    );
  }
  const summary = conversionSummary(conversion);
  if (!summary) return null;
  // The rate is a decimal text: formatted from the text, never as a floating number.
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 20 });
  const rates = summary.rates
    .map((r) =>
      t('totals.rate', {
        code: r.code,
        rate: number.format(r.rate as `${number}`),
        currency: summary.currency,
        day: formatDate(r.day, lang),
      }),
    )
    .join('; ');
  const used = t('totals.ratesUsed', { rates });
  return (
    <p data-slot="converted-note" className="text-muted-foreground text-xs">
      <span title={used}>{t('totals.converted')}</span>
      <span className="sr-only"> {used}</span>
      {summary.staleDay ? (
        <span data-slot="money-rate-day" className="ms-1 inline-block">
          {' '}
          {t('rateFrom', { day: formatDate(summary.staleDay, lang) })}
        </span>
      ) : null}
    </p>
  );
}
