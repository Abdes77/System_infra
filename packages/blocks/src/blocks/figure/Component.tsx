// The figure block in the page: the number of `useTotals`, one figure per currency for money.
import { text as pickText, useTranslation } from '@erp/i18n';
import { FIELD_TYPES } from '@erp/records/model';
import type { BlockProps } from '../../contract.ts';
import { formatMoney, formatNumber } from '../../fields/format.ts';
import { Filling, useFilling } from '../../fields/index.ts';
import { type TotalsState, usePageScope, useTotals } from '../../hooks.ts';
import { figureWithView } from '../view.ts';
import { figureQuery } from './query.ts';
import type { FigureSettings } from './settings.ts';
import { useWithView, ViewNotice } from './ViewGate.tsx';

/** The figure with its saved view, when it names one: the view's filter and first measure. */
export default function FigureBlock({
  id,
  settings,
  children,
  ...rest
}: BlockProps<FigureSettings>) {
  const { t } = useTranslation('records');
  const shown = useWithView(settings, figureWithView);
  if ('problem' in shown) {
    return (
      <ViewNotice
        slot="figure-block"
        id={id}
        problem={shown.problem}
        mismatch={t('figure.unavailable')}
      />
    );
  }
  return (
    <FigureView {...rest} id={id} settings={shown.settings}>
      {children}
    </FigureView>
  );
}

/** The texts of a figure's total: one per currency, `…` while read, none when it failed. */
function figureText(
  totals: TotalsState,
  settings: FigureSettings,
  lang: string,
  t: (key: 'count.capped', options: { count: string }) => string,
): string[] {
  const value = totals.groups[0]?.values[0];
  const compact = settings.format === 'compact';
  const num = (n: number) =>
    compact
      ? new Intl.NumberFormat(lang, { notation: 'compact' }).format(n)
      : formatNumber(n, lang);
  if (totals.status === 'pending') return ['…'];
  if (totals.status === 'error') return [];
  if (Array.isArray(value)) {
    return value.length === 0 ? ['—'] : value.map((m) => formatMoney(m, lang));
  }
  if (value === null || value === undefined) return ['—'];
  if (totals.capped && settings.measure.fn === 'count') {
    return [t('count.capped', { count: num(value) })];
  }
  return [num(value)];
}

function FigureView({ id, settings, children }: BlockProps<FigureSettings>) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope, recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === settings.typeId);
  const field = type?.fields.find((f) => f.id === settings.measure.field);
  const unavailable =
    !type || (settings.measure.fn !== 'count' && (!field || !FIELD_TYPES[field.type]?.totalable));
  const query = figureQuery(settings, scope);
  const totals = useTotals(query);
  const filling = useFilling(totals, JSON.stringify(query));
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
  const shown = figureText(totals, settings, lang, t);

  return (
    <section data-slot="figure-block" data-block-id={id} className="flex flex-col gap-1">
      <span className="text-muted-foreground text-sm">{caption}</span>
      {filling ? (
        <Filling onRetry={() => totals.refetch?.()} />
      ) : totals.status === 'error' ? (
        <p role="alert" className="text-destructive text-sm">
          {t('figure.loadFailed')}
        </p>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-4">
          {shown.map((s) => (
            <span key={s} data-slot="figure-value" className="font-semibold text-3xl">
              {s}
            </span>
          ))}
        </div>
      )}
      {children}
    </section>
  );
}
