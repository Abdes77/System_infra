// The measures of a view (QU05.58): one to ten of count, sum and average, sum and average over a
// field that can be totalled; and, below them, the roles a view is kept to (QU05.59).

import { VIEW_MEASURES_MAX, type ViewBody, type ViewMeasure } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { FIELD_TYPE_KEYS, FIELD_TYPES, SYSTEM_FIELDS } from '@erp/records/model';
import { useId, useMemo } from 'react';
import { useBuilder } from '../context.tsx';
import { useLookups } from '../forms/context.tsx';
import { ListEditor } from '../forms/ListEditor.tsx';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { FieldPicker } from '../forms/pickers.tsx';
import { RolePicker } from '../forms/RolePicker.tsx';
import { PortalNote, rolePickerRoles, useNamedNote } from '../portal-notes.tsx';
import { limitsOf } from '../source.ts';

const TOTALABLE = FIELD_TYPE_KEYS.filter((k) => FIELD_TYPES[k].totalable);
// On a narrow screen the buttons of a list's row go under its controls, which would be cut off.
const partClass =
  'm-0 flex min-w-0 flex-col gap-1.5 border-0 p-0 max-sm:[&_[data-slot=settings-list-item]]:flex-col max-sm:[&_[data-slot=settings-list-item]]:items-stretch';

export function MeasuresEditor({
  body,
  errors,
  onChange,
}: {
  body: ViewBody;
  errors: readonly string[];
  onChange(measures: ViewMeasure[] | undefined): void;
}) {
  const { t } = useTranslation('views');
  const { t: tb } = useTranslation('builder');
  const { recordTypes } = useLookups();
  const errorId = useId();
  const type = recordTypes.find((r) => r.id === body.typeId);
  const measures = body.measures ?? [];
  /** Not offered; a stored one keeps its name whatever its type is. */
  const unfit = [
    ...Object.keys(SYSTEM_FIELDS),
    ...(type?.fields ?? []).flatMap((f) => (TOTALABLE.includes(f.type) ? [] : [f.id])),
  ];
  /** The field a new sum or average starts with; '' is reported as "Choose a field". */
  const firstTotal = () =>
    type?.fields.find((f) => !f.hidden && f.mode !== 'read' && TOTALABLE.includes(f.type))?.id ??
    '';

  return (
    <fieldset data-part="measures" className={partClass} aria-describedby={errorId}>
      <ListEditor<ViewMeasure>
        label={t('measures')}
        items={measures}
        // A grouping keeps at least one.
        min={body.groupBy ? 1 : 0}
        max={VIEW_MEASURES_MAX}
        onChange={(next) => onChange(next.length === 0 ? undefined : next)}
        makeItem={() => ({ fn: 'count' })}
        renderItem={(item, _i, onItem) => (
          <div className="flex flex-wrap gap-2">
            <div className="min-w-0 flex-1 basis-32">
              <select
                aria-label={t('measureFn')}
                className={selectClass}
                value={item.fn}
                onChange={(e) => {
                  const fn = e.target.value as ViewMeasure['fn'];
                  onItem(
                    fn === 'count'
                      ? { fn }
                      : { fn, field: item.fn === 'count' ? firstTotal() : item.field },
                  );
                }}
              >
                <option value="count">{t('count')}</option>
                <option value="sum">{tb('forms.option.sum')}</option>
                <option value="avg">{tb('forms.option.avg')}</option>
              </select>
            </div>
            {item.fn === 'count' ? null : (
              <div className="min-w-0 flex-1 basis-32">
                <FieldPicker
                  label={t('measureField')}
                  typeId={body.typeId}
                  queryable
                  system={Object.hasOwn(SYSTEM_FIELDS, item.field)}
                  exclude={unfit}
                  value={item.field}
                  onChange={(field) => onItem({ fn: item.fn, field: field ?? '' })}
                />
              </div>
            )}
          </div>
        )}
      />
      <ErrorList id={errorId} errors={errors} />
    </fieldset>
  );
}

/** The roles that get the view; none chosen is everyone, and the member goes. */
export function ViewRoles({
  value,
  errors,
  onChange,
}: {
  value: readonly string[] | undefined;
  errors: readonly string[];
  onChange(roles: string[] | undefined): void;
}) {
  const { t } = useTranslation('views');
  const { store } = useBuilder();
  const base = useId();
  const roles = useMemo(() => rolePickerRoles(store.objects), [store.objects]);
  const note = useNamedNote(roles, value ?? []);
  return (
    <div data-part="roles" className="flex min-w-0 flex-col gap-1">
      <RolePicker
        label={t('roles')}
        roles={roles}
        value={value ?? []}
        max={limitsOf(store.state).rolesPerItem}
        describedBy={`${note ? `${base}-portal ` : ''}${base}-hint ${base}-error`}
        onChange={(next) => onChange(next.length === 0 ? undefined : next)}
      />
      {note ? <PortalNote id={`${base}-portal`}>{note}</PortalNote> : null}
      <p id={`${base}-hint`} className="m-0 text-xs text-muted-foreground">
        {t('rolesHint')}
      </p>
      <ErrorList id={`${base}-error`} errors={errors} />
    </div>
  );
}
