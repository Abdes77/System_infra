// The pickers: record type, field (one or several, optionally of given types), page and the panels
// of a record. Each offers what the lookups (for panels, the registry) hold and keeps a value that is no longer there visible, so that it can
// be seen and replaced instead of silently dropped.
import { PANEL_PLACES, type RecordPanel, recordPanels } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import { FIELD_TYPE_KEYS, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import { useId } from 'react';
import {
  type PickerField,
  type PickerRecordType,
  TypeScopeProvider,
  useLookups,
  usePlaceScope,
  useTypeScope,
} from './context.tsx';
import { ListEditor } from './ListEditor.tsx';
import { ErrorList, selectClass } from './parts.tsx';

export interface PickerProps {
  value: string | undefined;
  onChange(value: string | undefined): void;
  /** An optional value can be cleared. */
  optional?: boolean;
  id?: string;
  label?: string;
  errors?: readonly string[];
  disabled?: boolean;
}

/** A value the lookups do not hold, kept visible in the select. */
export function Unknown({ value, known }: { value: string | undefined; known: boolean }) {
  const { t } = useTranslation('builder');
  if (value === undefined || value === '' || known) return null;
  return <option value={value}>{t('forms.unknownOption', { id: value })}</option>;
}

export function RecordTypePicker({
  value,
  onChange,
  optional,
  id,
  label,
  errors = [],
}: PickerProps) {
  const { t, i18n } = useTranslation('builder');
  const { recordTypes } = useLookups();
  const errorId = useId();
  return (
    <>
      <select
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        className={selectClass}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        {value === undefined || value === '' || optional ? (
          <option value="">{t('forms.choose')}</option>
        ) : null}
        <Unknown value={value} known={recordTypes.some((r) => r.id === value)} />
        {recordTypes.map((r) => (
          <option key={r.id} value={r.id}>
            {text(r.name, i18n.language) || r.id}
          </option>
        ))}
      </select>
      <ErrorList id={errorId} errors={errors} />
    </>
  );
}

export function PagePicker({ value, onChange, optional, id, label, errors = [] }: PickerProps) {
  const { t, i18n } = useTranslation('builder');
  const { pages } = useLookups();
  const errorId = useId();
  return (
    <>
      <select
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        className={selectClass}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        {value === undefined || value === '' || optional ? (
          <option value="">{t('forms.choose')}</option>
        ) : null}
        <Unknown value={value} known={pages.some((p) => p.id === value)} />
        {pages.map((p) => (
          <option key={p.id} value={p.id}>
            {text(p.title, i18n.language) || p.id}
          </option>
        ))}
      </select>
      <ErrorList id={errorId} errors={errors} />
    </>
  );
}

export type ViewPickerProps = Omit<PickerProps, 'disabled'>;

/**
 * A saved view of the record type chosen above, by name. A value that is not among them stays:
 * as "not found" when the view is gone, as "not available" where saved views are not on.
 */
export function ViewPicker({ value, onChange, optional, id, label, errors = [] }: ViewPickerProps) {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const { views, viewsNote } = useLookups();
  const typeId = useTypeScope();
  const errorId = useId();
  const offered = (views ?? []).filter((v) => v.typeId === typeId);
  const set = value !== undefined && value !== '';
  return (
    <>
      <select
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        className={selectClass}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        {!set || optional ? <option value="">{t('forms.choose')}</option> : null}
        {views === undefined && set ? (
          <option value={value}>{tr('view.unavailable')}</option>
        ) : (
          <Unknown value={value} known={offered.some((v) => v.id === value)} />
        )}
        {offered.map((v) => (
          <option key={v.id} value={v.id}>
            {text(v.name, i18n.language) || v.id}
          </option>
        ))}
      </select>
      {views !== undefined && typeId !== undefined && offered.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('forms.view.none')}</p>
      ) : null}
      {viewsNote ? (
        <p data-slot="views-note" className="text-sm text-muted-foreground">
          {viewsNote}
        </p>
      ) : null}
      <ErrorList id={errorId} errors={errors} />
    </>
  );
}

export interface FieldPickerProps extends PickerProps {
  /** The record type whose fields are offered; the nearest `typeId` above when absent. */
  typeId?: string | undefined;
  /** Offer only fields of these types. */
  types?: readonly FieldTypeKey[] | undefined;
  /** Offer the system fields (`createdAt`, …) besides the custom fields. */
  system?: boolean;
  /** Fields not to offer (those a list already holds), unless it is this picker's own value. */
  exclude?: readonly string[];
  /** Leave out fields the server cannot sort, filter or total by, unless it is the value. */
  queryable?: boolean;
}

export function FieldPicker({
  value,
  onChange,
  optional,
  id,
  label,
  errors = [],
  typeId,
  types,
  system = false,
  exclude = [],
  queryable = false,
}: FieldPickerProps) {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const { recordTypes } = useLookups();
  const scope = useTypeScope();
  const errorId = useId();
  const type = recordTypes.find((r) => r.id === (typeId ?? scope));
  const allowed = (kind: FieldTypeKey) => !types || types.includes(kind);
  const fields: PickerField[] = (type?.fields ?? []).filter((f) => allowed(f.type));
  const systems = system
    ? (Object.keys(SYSTEM_FIELDS) as (keyof typeof SYSTEM_FIELDS)[]).filter((n) =>
        allowed(SYSTEM_FIELDS[n].type),
      )
    : [];
  const known = fields.some((f) => f.id === value) || systems.some((s) => s === value);
  const taken = (ref: string) => ref !== value && exclude.includes(ref);
  const offered = (f: PickerField) =>
    f.id === value || (!f.hidden && !taken(f.id) && (!queryable || f.mode !== 'read'));
  return (
    <>
      <select
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        className={selectClass}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        {value === undefined || value === '' || optional ? (
          <option value="">{t('forms.choose')}</option>
        ) : null}
        <Unknown value={value} known={known} />
        {fields.filter(offered).map((f) => (
          <option key={f.id} value={f.id}>
            {text(f.name, i18n.language) || f.id}
          </option>
        ))}
        {systems
          .filter((s) => !taken(s))
          .map((s) => (
            <option key={s} value={s}>
              {tr(`list.system.${s}`, { defaultValue: s })}
            </option>
          ))}
      </select>
      <ErrorList id={errorId} errors={errors} />
    </>
  );
}

export interface FieldListPickerProps
  extends Omit<FieldPickerProps, 'value' | 'onChange' | 'optional' | 'id'> {
  value: readonly string[] | undefined;
  onChange(value: string[]): void;
  min?: number;
  max?: number;
}

/** Several fields, in order: a list of field pickers, each field at most once. */
export function FieldListPicker({
  value,
  onChange,
  label,
  errors = [],
  min,
  max,
  ...pick
}: FieldListPickerProps) {
  const items = value ?? [];
  const { recordTypes } = useLookups();
  const scope = useTypeScope();
  const type = recordTypes.find((r) => r.id === (pick.typeId ?? scope));
  const offered = (type?.fields ?? []).filter(
    (f) =>
      !f.hidden &&
      (!pick.types || pick.types.includes(f.type)) &&
      (!pick.queryable || f.mode !== 'read'),
  );
  return (
    <ListEditor
      label={label}
      items={items}
      onChange={onChange}
      errors={errors}
      {...(min !== undefined ? { min } : {})}
      {...(max !== undefined ? { max } : {})}
      makeItem={() => offered.find((f) => !items.includes(f.id))?.id ?? ''}
      renderItem={(item, _i, onItem) => (
        <FieldPicker
          {...pick}
          exclude={items}
          value={item}
          onChange={(v) => onItem(v ?? '')}
          label={label}
        />
      )}
    />
  );
}

/** The record type reached from `typeId` through the references `via`; undefined when one is none. */
export function reachedType(
  recordTypes: readonly PickerRecordType[],
  typeId: string | undefined,
  via: readonly string[],
): string | undefined {
  return via.reduce<string | undefined>((at, ref) => {
    const field = recordTypes.find((r) => r.id === at)?.fields.find((f) => f.id === ref);
    return field?.type === 'reference' ? field.targetTypeId : undefined;
  }, typeId);
}

export interface ViaPickerProps {
  value: readonly string[];
  onChange(value: string[]): void;
  label?: string;
  errors?: readonly string[];
  max?: number;
}

/** A path through references: each step offers the reference fields of the type reached so far. */
export function ViaPicker({ value, onChange, label, errors = [], max }: ViaPickerProps) {
  const { recordTypes } = useLookups();
  const scope = useTypeScope();
  const end = reachedType(recordTypes, scope, value);
  const next = recordTypes
    .find((r) => r.id === end)
    ?.fields.find((f) => f.type === 'reference' && f.targetTypeId)?.id;
  return (
    <ListEditor
      label={label}
      items={value}
      onChange={onChange}
      errors={errors}
      max={next === undefined ? value.length : (max ?? Number.POSITIVE_INFINITY)}
      makeItem={() => next}
      renderItem={(item, i, onItem) => (
        <TypeScopeProvider value={reachedType(recordTypes, scope, value.slice(0, i))}>
          <FieldPicker
            label={label}
            types={['reference']}
            value={item}
            onChange={(v) => onItem(v ?? '')}
          />
        </TypeScopeProvider>
      )}
    />
  );
}

export const ALL_FIELD_TYPES: readonly FieldTypeKey[] = FIELD_TYPE_KEYS;

/** Every panel registered for a place, also of features that are off: a page is made for everybody. */
function panelsOfPlace(place: string | undefined): readonly RecordPanel[] {
  const on = PANEL_PLACES.find((p) => p === place);
  return on ? recordPanels(on) : [];
}

export interface RecordPanelPickerProps extends PickerProps {
  /** The place whose panels are offered; the nearest `on` above when absent. */
  place?: string | undefined;
  /** Panels not to offer (those a list already holds), unless it is this picker's own value. */
  exclude?: readonly string[];
}

export function RecordPanelPicker({
  value,
  onChange,
  optional,
  id,
  label,
  errors = [],
  place,
  exclude = [],
}: RecordPanelPickerProps) {
  const { t } = useTranslation('builder');
  const scope = usePlaceScope();
  const errorId = useId();
  const panels = panelsOfPlace(place ?? scope);
  return (
    <>
      <select
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        className={selectClass}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        {value === undefined || value === '' || optional ? (
          <option value="">{t('forms.choose')}</option>
        ) : null}
        <Unknown value={value} known={panels.some((p) => p.key === value)} />
        {panels
          .filter((p) => p.key === value || !exclude.includes(p.key))
          .map((p) => (
            <option key={p.key} value={p.key}>
              {t(p.labelKey)}
            </option>
          ))}
      </select>
      <ErrorList id={errorId} errors={errors} />
    </>
  );
}

export interface RecordPanelListPickerProps
  extends Omit<RecordPanelPickerProps, 'value' | 'onChange' | 'optional' | 'id' | 'exclude'> {
  value: readonly string[] | undefined;
  onChange(value: string[]): void;
  min?: number;
  max?: number;
}

/** Several panels of a place, in order, each at most once. Nothing is added when none is left. */
export function RecordPanelListPicker({
  value,
  onChange,
  label,
  errors = [],
  min,
  max = Number.POSITIVE_INFINITY,
  ...pick
}: RecordPanelListPickerProps) {
  const { t } = useTranslation('builder');
  const items = value ?? [];
  const scope = usePlaceScope();
  const panels = panelsOfPlace(pick.place ?? scope);
  const next = panels.find((p) => !items.includes(p.key))?.key;
  return (
    <>
      <ListEditor
        label={label}
        items={items}
        onChange={onChange}
        errors={errors}
        {...(min !== undefined ? { min } : {})}
        max={next === undefined ? items.length : max}
        makeItem={() => next}
        renderItem={(item, _i, onItem) => (
          <RecordPanelPicker
            {...pick}
            exclude={items}
            value={item}
            onChange={(v) => onItem(v ?? '')}
            label={label}
          />
        )}
      />
      {panels.length === 0 ? (
        <p data-slot="no-record-panels" className="m-0 text-sm text-muted-foreground">
          {t('forms.noRecordPanels')}
        </p>
      ) : null}
    </>
  );
}
