// The grouping of a view (QU05.57): up to two levels on different fields. A period is offered
// where the field's type has periods and is required where the type cannot be grouped by itself.
// Nothing is changed by showing a stored grouping.

import { VIEW_PERIODS, type ViewBody, type ViewGroupBy, type ViewPeriod } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { FIELD_TYPE_KEYS, FIELD_TYPES, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import { useId } from 'react';
import { useLookups } from '../forms/context.tsx';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { FieldPicker } from '../forms/pickers.tsx';
import type { ViewChanges } from './model.ts';

const GROUPING = FIELD_TYPE_KEYS.filter((k) => FIELD_TYPES[k].groupable || FIELD_TYPES[k].periods);
const levelClass = 'm-0 flex min-w-0 flex-col gap-1.5 border-0 p-0';

export function GroupingEditor({
  body,
  errors,
  onChange,
}: {
  body: ViewBody;
  errors: readonly string[];
  onChange(patch: ViewChanges): void;
}) {
  const { t } = useTranslation('views');
  const errorId = useId();
  const { groupBy, thenBy } = body;

  /** A first level brings "Number of records" with it; without one there is no second. */
  function first(next: ViewGroupBy | undefined) {
    if (!next) onChange({ groupBy: undefined, thenBy: undefined });
    else if (body.measures) onChange({ groupBy: next });
    else onChange({ groupBy: next, measures: [{ fn: 'count' }] });
  }

  return (
    <div data-part="groupBy" className="flex min-w-0 flex-col gap-2">
      <Level
        label={t('groupBy')}
        typeId={body.typeId}
        level={groupBy}
        other={thenBy?.field}
        errorId={errors.length > 0 ? errorId : undefined}
        onChange={first}
      />
      {groupBy || thenBy ? (
        <Level
          label={t('thenBy')}
          typeId={body.typeId}
          level={thenBy}
          other={groupBy?.field}
          errorId={errors.length > 0 ? errorId : undefined}
          onChange={(next) => onChange({ thenBy: next })}
        />
      ) : null}
      <ErrorList id={errorId} errors={errors} />
    </div>
  );
}

/** One level: the field and, where it has one, its period. */
function Level({
  label,
  typeId,
  level,
  other,
  errorId,
  onChange,
}: {
  label: string;
  typeId: string;
  level: ViewGroupBy | undefined;
  /** The field of the other level, which is not offered again. */
  other: string | undefined;
  errorId: string | undefined;
  onChange(next: ViewGroupBy | undefined): void;
}) {
  const { t } = useTranslation('views');
  const { t: tb } = useTranslation('builder');
  const { recordTypes } = useLookups();
  const fields = recordTypes.find((r) => r.id === typeId)?.fields;
  /** `undefined` for a field that is gone; a type this build does not know has no flags. */
  const kindOf = (field: string): FieldTypeKey | undefined =>
    Object.hasOwn(SYSTEM_FIELDS, field)
      ? SYSTEM_FIELDS[field as keyof typeof SYSTEM_FIELDS].type
      : fields?.find((f) => f.id === field)?.type;
  const infoOf = (kind: FieldTypeKey | undefined) =>
    kind !== undefined && Object.hasOwn(FIELD_TYPES, kind) ? FIELD_TYPES[kind] : undefined;

  const kind = level ? kindOf(level.field) : undefined;
  const info = infoOf(kind);
  const period = level?.period;
  // The stored field keeps its name whatever its type is; no other of such a type is offered.
  const unfit = (fields ?? []).flatMap((f) => (GROUPING.includes(f.type) ? [] : [f.id]));

  function choose(field: string | undefined) {
    if (field === undefined) return onChange(undefined);
    onChange(kindOf(field) === 'dateTime' ? { field, period: 'month' } : { field });
  }

  return (
    <fieldset className={levelClass} aria-describedby={errorId}>
      <legend className="mb-1 p-0 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        <div className="min-w-0 flex-1 basis-32">
          <FieldPicker
            label={label}
            typeId={typeId}
            system
            queryable
            optional
            exclude={other === undefined ? ['id', ...unfit] : ['id', other, ...unfit]}
            value={level?.field}
            onChange={choose}
          />
        </div>
        {level && (info?.periods || period !== undefined) ? (
          <div className="min-w-0 flex-1 basis-32">
            <select
              aria-label={t('period')}
              className={selectClass}
              value={period ?? ''}
              onChange={(e) =>
                onChange(
                  e.target.value === ''
                    ? { field: level.field }
                    : { field: level.field, period: e.target.value as ViewPeriod },
                )
              }
            >
              {info?.groupable || !info ? (
                <option value="">{tb('forms.none')}</option>
              ) : period === undefined ? (
                // A stored level without the period it needs: shown as not chosen.
                <option value="" disabled>
                  {tb('forms.choose')}
                </option>
              ) : null}
              {VIEW_PERIODS.filter((p) => info?.periods || p === period).map((p) => (
                <option key={p} value={p}>
                  {tb(`forms.option.${p}`)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
    </fieldset>
  );
}
