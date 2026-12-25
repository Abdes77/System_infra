// The widgets of a setting that names a data source: the source, a value for each of its
// parameters, and its columns. What they offer comes from the draft's data sources; a parameter or
// a column the source no longer has stays visible until it is removed.
import type { DataSourceParam } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { type ReactNode, useId, useRef, useState } from 'react';
import { type PickerDataSource, useDataSourceScope, useErrors, useLookups } from './context.tsx';
import { type LiteralKind, OperandEditor } from './OperandEditor.tsx';
import { ErrorList, Group, SmallButton, selectClass } from './parts.tsx';
import { type PickerProps, Unknown } from './pickers.tsx';
import type { Path } from './schema.ts';

const NO_SOURCES: readonly PickerDataSource[] = [];

function useSource(): PickerDataSource | undefined {
  const { dataSources = NO_SOURCES } = useLookups();
  const chosen = useDataSourceScope();
  return dataSources.find((d) => d.id === chosen);
}

export function DataSourcePicker({
  value,
  onChange,
  optional,
  id,
  label,
  errors = [],
}: PickerProps) {
  const { t, i18n } = useTranslation('builder');
  const { dataSources = NO_SOURCES } = useLookups();
  const errorId = useId();
  const noneId = useId();
  const described = [
    ...(dataSources.length === 0 ? [noneId] : []),
    ...(errors.length > 0 ? [errorId] : []),
  ].join(' ');
  return (
    <>
      <select
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={described || undefined}
        className={selectClass}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : e.target.value)}
      >
        {value === undefined || value === '' || optional ? (
          <option value="">{t('forms.choose')}</option>
        ) : null}
        <Unknown value={value} known={dataSources.some((d) => d.id === value)} />
        {dataSources.map((d) => (
          <option key={d.id} value={d.id}>
            {text(d.name, i18n.language) || d.id}
          </option>
        ))}
      </select>
      {dataSources.length === 0 ? (
        <p id={noneId} className="m-0 text-muted-foreground text-sm">
          {t('forms.dataSource.none')}
        </p>
      ) : null}
      <ErrorList id={errorId} errors={errors} />
    </>
  );
}

/** Names the source no longer has, each with a button that removes it. */
function Unused({ names, onRemove }: { names: readonly string[]; onRemove(name: string): void }) {
  const { t } = useTranslation('builder');
  const list = useRef<HTMLUListElement>(null);
  return (
    // The removed row takes its button along: the list takes the focus it held.
    <ul ref={list} tabIndex={-1} className="m-0 flex list-none flex-col gap-2 p-0 outline-none">
      {names.map((name) => (
        <li key={name} data-slot="data-source-unused" className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1 break-words text-muted-foreground">
            {t('forms.dataSource.unused', { name })}
          </span>
          <SmallButton
            label={t('forms.dataSource.remove', { name })}
            onClick={() => {
              list.current?.focus();
              onRemove(name);
            }}
          >
            {t('forms.removeShort')}
          </SmallButton>
        </li>
      ))}
    </ul>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="m-0 text-muted-foreground text-sm">{children}</p>;
}

type Operand = Record<string, unknown>;

/** The value a literal of the type starts with; the operand editor hands on an empty text. */
const LITERAL: Record<DataSourceParam['type'], { kind: LiteralKind; start: unknown }> = {
  text: { kind: 'text', start: '' },
  number: { kind: 'number', start: 0 },
  boolean: { kind: 'boolean', start: false },
  date: { kind: 'date', start: '' },
};

/** Whether the parameter has nothing that could be a value; a page variable may hold one. */
const isUnset = (operand: Operand | undefined): boolean =>
  operand === undefined ||
  (Object.hasOwn(operand, 'value') && (operand.value === null || operand.value === ''));

/** The kind a stored literal is edited as: a parameter of `type` may still hold one of another. */
function storedKind(type: DataSourceParam['type'], value: unknown): LiteralKind {
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'string') return type === 'date' ? 'date' : 'text';
  return LITERAL[type].kind;
}

/** One parameter: its name, type and whether it is required, and the operand that gives it. */
function ParamRow({
  param,
  path,
  value,
  onChange,
}: {
  param: DataSourceParam;
  path: Path;
  value: Operand | undefined;
  /** `undefined` takes the value away. */
  onChange(value: Operand | undefined): void;
}) {
  const { t } = useTranslation('builder');
  const errors = useErrors(path, true);
  const { kind, start } = LITERAL[param.type];
  // A stored value of another type (the source's parameter changed) is shown as it is, never as 0
  // or "no"; its kind stays on offer, so that the choice of the right one keeps the focus.
  const stored = storedKind(param.type, value?.value);
  const [other, setOther] = useState<LiteralKind | null>(null);
  if (stored !== kind && stored !== other) setOther(stored);
  return (
    <div data-slot="data-source-param" data-param={param.name} className="flex flex-col gap-1.5">
      <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-medium">{param.name}</span>
        <span className="text-muted-foreground">{t(`pages.page.type_${param.type}`)}</span>
        {param.required ? (
          <span className="text-muted-foreground">{t('pages.page.required')}</span>
        ) : null}
      </p>
      <OperandEditor
        label={param.name}
        kinds={[
          { kind: 'none', label: t('forms.dataSource.noValue'), bare: true },
          {
            kind: 'value',
            label: t('forms.operand.value'),
            literals: other ? [kind, other] : [kind],
          },
          { kind: 'var', label: t('forms.operand.var') },
        ]}
        errors={errors}
        value={value?.value === null ? undefined : value}
        onChange={(next) => {
          if (Object.hasOwn(next, 'none')) onChange(undefined);
          else onChange(next.value === '' ? { value: start } : next);
        }}
      />
      {param.required && isUnset(value) ? <Hint>{t('forms.dataSource.missing')}</Hint> : null}
    </div>
  );
}

/** The values of the chosen source's parameters, by name. */
export function DataSourceParams({
  label,
  path,
  value,
  onChange,
}: {
  label: string;
  path: Path;
  value: Readonly<Record<string, unknown>>;
  onChange(value: Record<string, unknown>): void;
}) {
  const { t } = useTranslation('builder');
  const source = useSource();
  const declared = source?.params ?? [];
  const set = (name: string, operand: Operand | undefined) => {
    const { [name]: _, ...rest } = value;
    onChange(operand === undefined ? rest : { ...value, [name]: operand });
  };
  return (
    <Group label={label} errors={[]}>
      {!source ? (
        <Hint>{t('forms.dataSource.choose')}</Hint>
      ) : declared.length === 0 ? (
        <Hint>{t('forms.dataSource.noParams')}</Hint>
      ) : null}
      {declared.map((p) => (
        <ParamRow
          key={`${source?.id}:${p.name}:${p.type}`}
          param={p}
          path={[...path, p.name]}
          value={Object.hasOwn(value, p.name) ? (value[p.name] as Operand) : undefined}
          onChange={(operand) => set(p.name, operand)}
        />
      ))}
      <Unused
        names={Object.keys(value).filter((name) => !declared.some((p) => p.name === name))}
        onRemove={(name) => set(name, undefined)}
      />
    </Group>
  );
}

/** Which columns of the chosen source are shown, in the source's order; none chosen means all. */
export function DataSourceColumns({
  label,
  errors,
  value,
  onChange,
}: {
  label: string;
  errors: readonly string[];
  value: readonly string[];
  /** `undefined` when no column is chosen. */
  onChange(value: string[] | undefined): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const source = useSource();
  const offered = source?.columns ?? [];
  const unused = value.filter((key) => !offered.some((c) => c.key === key));
  const set = (next: string[]) => onChange(next.length > 0 ? next : undefined);
  const toggle = (key: string, on: boolean) => {
    if (!on) return set(value.filter((k) => k !== key));
    const chosen = offered.map((c) => c.key).filter((k) => k === key || value.includes(k));
    set([...chosen, ...unused]);
  };
  return (
    <Group label={label} errors={errors}>
      <Hint>{t(source ? 'forms.dataSource.allColumns' : 'forms.dataSource.choose')}</Hint>
      {offered.map((c) => (
        <label key={c.key} className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            data-column={c.key}
            checked={value.includes(c.key)}
            onChange={(e) => toggle(c.key, e.target.checked)}
          />
          {text(c.name, i18n.language) || c.key}
        </label>
      ))}
      <Unused names={unused} onRemove={(key) => toggle(key, false)} />
    </Group>
  );
}
