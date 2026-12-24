// The figure block in the page: the number of `useTotals`, one figure per currency for money.
import { text as pickText, useTranslation } from '@erp/i18n';
import { FIELD_TYPES } from '@erp/records/model';
import type { BlockProps, TotalsQuery } from '../../contract.ts';
import { ConvertedNote } from '../../fields/ConvertedNote.tsx';
import { ConvertGate } from '../../fields/ConvertGate.tsx';
import { shownAmounts } from '../../fields/convertedTotal.ts';
import { formatMoney, formatNumber } from '../../fields/format.ts';
import { useConvertedTotals } from '../../fields/useConvertedTotals.ts';
import { usePageScope } from '../../hooks.ts';
import { figureQuery } from './query.ts';
import type { FigureSettings } from './settings.ts';

export default function FigureBlock({ id, settings, children }: BlockProps<FigureSettings>) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope, recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === settings.typeId);
  const field = type?.fields.find((f) => f.id === settings.measure.field);
  const unavailable =
    !type || (settings.measure.fn !== 'count' && (!field || !FIELD_TYPES[field.type].totalable));
  if (unavailable) {
    return (
      <section data-slot="figure-block" data-block-id={id} className="text-muted-foreground">
        {t('figure.unavailable')}
      </section>
    );
  }
  const caption =
    pickText(settings.label ?? {}, lang) ||
    (field ? pickText(field.name, lang) : t('figure.count'));
  const query = figureQuery(settings, scope);

  return (
    <section data-slot="figure-block" data-block-id={id} className="flex flex-col gap-1">
      <span className="text-muted-foreground text-sm">{caption}</span>
      <ConvertGate on={settings.convertMoney} pending={<FigureNumbers shown={['…']} />}>
        {(convert) => <FigureValue settings={settings} query={query} convert={convert} />}
      </ConvertGate>
      {children}
    </section>
  );
}

function FigureValue({
  settings,
  query,
  convert,
}: {
  settings: FigureSettings;
  query: TotalsQuery;
  convert: boolean;
}) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const totals = useConvertedTotals(query, convert);
  const value = totals.groups[0]?.values[0];
  const compact = settings.format === 'compact';
  const num = (n: number) =>
    compact
      ? new Intl.NumberFormat(lang, { notation: 'compact' }).format(n)
      : formatNumber(n, lang);
  if (totals.status === 'error') {
    return (
      <p role="alert" className="text-destructive text-sm">
        {t('figure.loadFailed')}
      </p>
    );
  }
  let shown: string[];
  if (totals.status === 'pending') shown = ['…'];
  else if (Array.isArray(value)) {
    const amounts = shownAmounts(value, totals.conversion);
    shown = amounts.length === 0 ? ['—'] : amounts.map((m) => formatMoney(m, lang));
  } else if (value === null || value === undefined) shown = ['—'];
  else if (totals.capped && settings.measure.fn === 'count') {
    shown = [t('count.capped', { count: num(value) })];
  } else shown = [num(value)];

  return (
    <>
      <FigureNumbers shown={shown} />
      <ConvertedNote conversion={totals.conversion} refused={totals.refused} />
    </>
  );
}

function FigureNumbers({ shown }: { shown: readonly string[] }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4">
      {shown.map((s) => (
        <span key={s} data-slot="figure-value" className="font-semibold text-3xl">
          {s}
        </span>
      ))}
    </div>
  );
}
