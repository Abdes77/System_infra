// The parts the form of a data source is made of: a part under its heading, a control at its place
// with its hint and mistakes, and the lists of parameters and columns.
import {
  DATA_SOURCE_COLUMN_TYPES,
  DATA_SOURCE_PARAM_TYPES,
  type DataSourceColumn,
  type DataSourceParam,
} from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Checkbox, Input, Label } from '@erp/ui';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { ListEditor, LocalizedTextEditor } from '../forms/index.ts';
import { Row, selectClass } from '../forms/parts.tsx';
import type { Row as RowOf } from './model.ts';

/** A part of the form under a heading of its own. */
export function Part({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h4 id={id} className="m-0 text-base font-bold">
          {title}
        </h4>
        {hint ? <p className="m-0 text-sm text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

interface ControlProps {
  id: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

/** A labelled control at a place of the body, with its hint and the mistakes made there. */
export function Place({
  place,
  label,
  hint,
  errors,
  children,
}: {
  place: string;
  label: string;
  hint?: string | null;
  errors: readonly string[];
  children(control: ControlProps): ReactNode;
}) {
  const id = useId();
  const described = [
    ...(hint ? [`${id}-hint`] : []),
    ...(errors.length > 0 ? [`${id}-error`] : []),
  ].join(' ');
  return (
    <div data-place={place} className="min-w-0">
      <Row label={label} htmlFor={id} errors={errors} errorId={`${id}-error`}>
        {children({
          id,
          'aria-invalid': errors.length > 0 || undefined,
          'aria-describedby': described || undefined,
        })}
        {hint ? (
          <p id={`${id}-hint`} className="m-0 text-xs text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </Row>
    </div>
  );
}

/** A key typed by hand, where there is nothing to choose from. */
export function KeyInput({
  onChange,
  ...props
}: ControlProps & { value: string; onChange(value: string): void }) {
  return (
    <Input
      {...props}
      dir="ltr"
      autoComplete="off"
      autoCapitalize="none"
      spellCheck={false}
      onChange={(e) => onChange(e.target.value.trim())}
    />
  );
}

/**
 * The list of parameters or columns. A new entry takes the focus; when a removed or moved entry
 * takes the button away that held it, the list does.
 */
export function Rows<T>({
  label,
  items,
  min = 0,
  max,
  make,
  errors = [],
  onChange,
  children,
}: {
  label: string;
  items: readonly RowOf<T>[];
  min?: number;
  max: number;
  make(): RowOf<T>;
  errors?: readonly string[];
  onChange(items: RowOf<T>[]): void;
  children(row: RowOf<T>, onRow: (row: RowOf<T>) => void): ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const count = useRef(items.length);
  /** The list was changed by one of its buttons, not by the form around it. */
  const moved = useRef(false);
  const order = items.map((r) => r.uid).join();

  // A changed order moves the focus
  useEffect(() => {
    const added = items.length > count.current;
    count.current = items.length;
    if (!moved.current) return;
    moved.current = false;
    if (added) {
      const rows = list.current?.querySelectorAll('[data-slot="settings-list-item"]');
      rows?.[rows.length - 1]?.querySelector<HTMLElement>('input')?.focus();
      return;
    }
    const active = document.activeElement;
    const lost = active instanceof HTMLButtonElement && active.disabled;
    if (active === document.body || lost) list.current?.focus();
  }, [order]);

  return (
    <div ref={list} tabIndex={-1} className="min-w-0 outline-none">
      <ListEditor
        label={label}
        items={items}
        min={min}
        max={max}
        errors={errors}
        wrap
        makeItem={make}
        onChange={(next) => {
          moved.current = true;
          onChange(next);
        }}
        renderItem={(row, _i, onRow) => children(row, onRow)}
      />
    </div>
  );
}

export function ParamRow({
  row,
  errors,
  onChange,
}: {
  row: RowOf<DataSourceParam>;
  errors: readonly string[];
  onChange(row: RowOf<DataSourceParam>): void;
}) {
  const { t } = useTranslation('datasources');
  const id = useId();
  const set = (value: DataSourceParam) => onChange({ ...row, value });
  return (
    <div data-slot="data-source-param-row" className="grid gap-3 sm:grid-cols-2">
      <Place place={`params.${row.uid}.name`} label={t('editor.param.name')} errors={errors}>
        {(control) => (
          <Input
            {...control}
            dir="ltr"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={row.value.name}
            onChange={(e) => set({ ...row.value, name: e.target.value })}
          />
        )}
      </Place>
      <Place place={`params.${row.uid}.type`} label={t('editor.type')} errors={[]}>
        {(control) => (
          <select
            {...control}
            className={selectClass}
            value={row.value.type}
            onChange={(e) => set({ ...row.value, type: e.target.value as DataSourceParam['type'] })}
          >
            {DATA_SOURCE_PARAM_TYPES.map((x) => (
              <option key={x} value={x}>
                {t(`editor.types.${x}`)}
              </option>
            ))}
          </select>
        )}
      </Place>
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={row.value.required === true}
          onCheckedChange={(on) => {
            const { required: _was, ...rest } = row.value;
            set(on === true ? { ...rest, required: true } : rest);
          }}
        />
        <Label htmlFor={id}>{t('editor.param.required')}</Label>
      </div>
    </div>
  );
}

export function ColumnRow({
  row,
  csv,
  errorsAt,
  onChange,
}: {
  row: RowOf<DataSourceColumn>;
  csv: boolean;
  errorsAt(place: string): string[];
  onChange(row: RowOf<DataSourceColumn>): void;
}) {
  const { t } = useTranslation('datasources');
  const place = (member: string) => `columns.${row.uid}.${member}`;
  const set = (value: DataSourceColumn) => onChange({ ...row, value });
  return (
    <div data-slot="data-source-column-row" className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Place place={place('key')} label={t('editor.column.key')} errors={errorsAt(place('key'))}>
          {(control) => (
            <Input
              {...control}
              dir="ltr"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={row.value.key}
              onChange={(e) => set({ ...row.value, key: e.target.value })}
            />
          )}
        </Place>
        <Place place={place('type')} label={t('editor.type')} errors={[]}>
          {(control) => (
            <select
              {...control}
              className={selectClass}
              value={row.value.type}
              onChange={(e) =>
                set({ ...row.value, type: e.target.value as DataSourceColumn['type'] })
              }
            >
              {DATA_SOURCE_COLUMN_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`editor.types.${x}`)}
                </option>
              ))}
            </select>
          )}
        </Place>
      </div>
      <div data-place={place('name')}>
        <LocalizedTextEditor
          label={t('editor.column.name')}
          value={row.value.name}
          errors={errorsAt(place('name'))}
          onChange={(name) => set({ ...row.value, name })}
        />
      </div>
      <Place
        place={place('from')}
        label={csv ? t('editor.column.head') : t('editor.column.pointer')}
        hint={csv ? t('editor.column.headHint') : t('editor.column.pointerHint')}
        errors={errorsAt(place('from'))}
      >
        {(control) => (
          <Input
            {...control}
            dir={csv ? 'auto' : 'ltr'}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={row.value.from}
            onChange={(e) => set({ ...row.value, from: e.target.value })}
          />
        )}
      </Place>
    </div>
  );
}
