// The totals of the previewed view (QU05.61): one row for each group, one column for each level
// of the grouping and for each measure.
import {
  FieldValue,
  hasPeople,
  type TotalsState,
  useLabels,
  usePeopleNames,
  type WidgetField,
} from '@erp/blocks';
import type { ResolvedRecordType, ViewBody, ViewGroupBy, ViewMeasure } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { SYSTEM_FIELDS } from '@erp/records/model';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useId } from 'react';

/** The groups drawn at most. */
export const GROUPS_SHOWN = 50;

type Group = TotalsState['groups'][number];
type Key = Group['key'];
type Value = Group['values'][number];

const NONE: readonly string[] = [];
const NUMBER: WidgetField = { id: 'value', key: 'value', type: 'number' };
const MONEY: WidgetField = { id: 'value', key: 'value', type: 'money' };
const DAY: WidgetField = { id: 'period', key: 'period', type: 'date' };

function fieldOf(type: ResolvedRecordType, id: string): WidgetField {
  if (Object.hasOwn(SYSTEM_FIELDS, id)) {
    return { id, key: id, type: SYSTEM_FIELDS[id as keyof typeof SYSTEM_FIELDS].type };
  }
  return type.fields.find((f) => f.id === id) ?? { id, key: id, type: 'text' };
}

export function ViewTotals({
  body,
  type,
  totals,
}: {
  body: ViewBody;
  type: ResolvedRecordType;
  totals: TotalsState;
}) {
  const { t, i18n } = useTranslation('views');
  const { t: tb } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const lang = i18n.language;
  const heading = useId();
  const levels = body.groupBy ? [body.groupBy, ...(body.thenBy ? [body.thenBy] : [])] : [];
  const measures = body.measures ?? [];
  const groups = totals.groups.slice(0, GROUPS_SHOWN);

  const nameOf = (id: string) => {
    if (Object.hasOwn(SYSTEM_FIELDS, id)) return tr(`list.system.${id}`);
    const field = type.fields.find((f) => f.id === id);
    return (field && text(field.name, lang)) || id;
  };
  const levelName = ({ field, period }: ViewGroupBy) =>
    period ? `${nameOf(field)} (${tb(`forms.option.${period}`)})` : nameOf(field);
  const measureName = (m: ViewMeasure) =>
    m.fn === 'count' ? t('count') : `${tb(`forms.option.${m.fn}`)}: ${nameOf(m.field)}`;

  return (
    <div data-slot="view-totals" className="flex min-w-0 flex-col gap-2">
      <h4 id={heading} className="m-0 text-sm font-medium">
        {t('preview.totals')}
      </h4>
      {/* The box scrolls, not the page, and by the keyboard too. */}
      <section
        aria-labelledby={heading}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a region that scrolls must be focusable
        tabIndex={0}
        className="min-w-0 overflow-x-auto contain-inline-size [&_[data-slot=table-container]]:overflow-visible"
      >
        <Table>
          <TableHeader>
            <TableRow>
              {levels.map((level) => (
                <TableHead key={level.field} scope="col">
                  {levelName(level)}
                </TableHead>
              ))}
              {measures.map((m, i) => (
                <TableHead key={i} scope="col">
                  {measureName(m)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.length === 0 ? (
              <TableRow>
                <TableCell colSpan={levels.length + measures.length}>
                  {tr('chart.noData')}
                </TableCell>
              </TableRow>
            ) : null}
            {groups.map((group) => (
              <TableRow key={JSON.stringify([group.key, group.key2])}>
                {levels.map((level, i) => (
                  <TableCell key={level.field}>
                    <GroupKey
                      field={level.period ? DAY : fieldOf(type, level.field)}
                      value={(i === 0 ? group.key : group.key2) ?? null}
                      all={groups.map((g) => (i === 0 ? g.key : g.key2) ?? null)}
                    />
                  </TableCell>
                ))}
                {measures.map((m, i) => (
                  <TableCell key={i}>
                    <MeasureValue
                      value={group.values[i] ?? null}
                      capped={totals.capped === true && m.fn === 'count'}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      {totals.groups.length > groups.length || totals.truncated ? (
        <p className="m-0 text-sm text-muted-foreground">
          {t('preview.moreGroups', { count: groups.length })}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The key of a group as its field shows a value. The names of records and people are asked for
 * all groups in one call: `FieldValue` alone would make one call for each.
 */
function GroupKey({ field, value, all }: { field: WidgetField; value: Key; all: readonly Key[] }) {
  const { t } = useTranslation('records');
  const people = hasPeople();
  const ids = all.filter((key) => typeof key === 'string');
  const target = field.type === 'reference' ? field.targetTypeId : undefined;
  const { labels } = useLabels(target ?? '', target ? ids : NONE);
  const names = usePeopleNames(field.type === 'user' ? ids : NONE);
  if (typeof value === 'string') {
    if (target) return <span>{labels[value] || value}</span>;
    if (field.type === 'user' && people) {
      if (!(value in names)) return <span>{t('user.unknown')}</span>;
      return names[value] ? <span>{names[value]}</span> : <span dir="ltr">{value}</span>;
    }
  }
  return <FieldValue field={field} value={value} />;
}

/** The one place where a total becomes text: a number, or one line for each currency. */
function MeasureValue({ value, capped }: { value: Value; capped: boolean }) {
  const { t, i18n } = useTranslation('records');
  if (Array.isArray(value) && value.length > 0) {
    return (
      <span className="flex flex-col">
        {value.map((money) => (
          <FieldValue key={money.currency} field={MONEY} value={money} />
        ))}
      </span>
    );
  }
  if (typeof value !== 'number') return <FieldValue field={NUMBER} value={null} />;
  // The server stopped counting: the real number is larger.
  if (capped) {
    return (
      <span>{t('count.capped', { count: value.toLocaleString(i18n.language) as never })}</span>
    );
  }
  return <FieldValue field={NUMBER} value={value} />;
}
