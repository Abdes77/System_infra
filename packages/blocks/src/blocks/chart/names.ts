// What a chart calls its groups: the text the cell of the grouped field would show, and never an
// id as it is. Records, people and owners are named through the hooks the cells use.
import { text as pickText, useTranslation } from '@erp/i18n';
import { formatDate, formatNumber, type WidgetField } from '../../fields/format.ts';
import { hasPeople, type TotalsGroupState, useLabels, usePeopleNames } from '../../hooks.ts';
import { UUID } from '../figure/settings.ts';
import type { ChartSettings } from './settings.ts';

type Key = TotalsGroupState['key'];
type Period = NonNullable<ChartSettings['groupBy']>['period'];

const NONE: readonly string[] = Object.freeze([]);
/** The most ids one `records.labels` call takes. */
const LABEL_BATCH = 200;

/** A date of a period, `YYYY-MM-DD`: its month or year by name, else the day it starts on. */
export function periodName(day: string, period: Period, lang: string): string {
  if (period !== 'month' && period !== 'year') return formatDate(day, lang);
  const at = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return day;
  const month = period === 'month' ? ({ month: 'long' } as const) : {};
  // The server cuts periods by the Gregorian calendar, whatever calendar the language prefers.
  const how = { calendar: 'gregory', year: 'numeric', ...month, timeZone: 'UTC' } as const;
  return new Intl.DateTimeFormat(lang, how).format(at);
}

/**
 * The labels of any number of records: a chart has at most 1,000 groups, so five calls with a
 * fixed place each, those without ids asking nothing.
 */
function useAllLabels(typeId: string, ids: readonly string[]) {
  const batch = (n: number) => ids.slice(n * LABEL_BATCH, (n + 1) * LABEL_BATCH);
  const all = [
    useLabels(typeId, batch(0)),
    useLabels(typeId, batch(1)),
    useLabels(typeId, batch(2)),
    useLabels(typeId, batch(3)),
    useLabels(typeId, batch(4)),
  ];
  return {
    labels: Object.assign({}, ...all.map((s) => s.labels)) as Record<string, string>,
    loading: all.some((s) => s.status === 'pending'),
  };
}

/** The name of each group of `groups` of `field`; `period` when they are periods of a date. */
export function useGroupNames(
  field: WidgetField | undefined,
  groups: readonly TotalsGroupState[],
  period: Period,
): (key: Key) => string {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const people = hasPeople();
  const keys = groups.flatMap((g) => (typeof g.key === 'string' ? [g.key] : []));
  const target = field?.type === 'reference' ? field.targetTypeId : undefined;
  const records = useAllLabels(target ?? '', target ? keys : NONE);
  const names = usePeopleNames(field?.type === 'user' ? keys : NONE);
  // Groups without a name are told apart by a number, in the order of the groups.
  const unnamed = (key: Key) => t('chart.unnamed', { number: keys.indexOf(String(key)) + 1 });

  return (key) => {
    if (key === null) return '—';
    if (period !== undefined) return periodName(String(key), period, lang);
    switch (field?.type) {
      case 'choice':
      case 'multiChoice': {
        const option = field.options?.find((o) => o.id === key);
        return (option?.label && pickText(option.label, lang)) || unnamed(key);
      }
      case 'boolean':
        return t(key === true || key === 'true' ? 'field.yes' : 'field.no');
      case 'number':
        return formatNumber(Number(key), lang);
      case 'date':
        return formatDate(String(key), lang);
      case 'reference':
        // The label is '' when its field is hidden from the reader.
        return records.labels[String(key)] || (records.loading ? '…' : unnamed(key));
      case 'user': {
        const id = String(key);
        if (!people) return unnamed(key);
        // A member without a name; an id the lookup leaves out is someone who left.
        return id in names ? names[id] || unnamed(key) : t('user.unknown');
      }
      // Units and companies have no name on screen yet.
      case 'orgUnit':
      case 'legalEntity':
        return unnamed(key);
      case 'text':
      case 'email':
      case 'phone':
      case 'url':
        return String(key);
      default:
        // A field type this code does not know shows its value, but no id.
        return UUID.test(String(key)) ? unnamed(key) : String(key);
    }
  };
}
