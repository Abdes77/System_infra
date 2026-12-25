// The form of one data source: its name and key, the connection and what is asked of it, the
// parameters, how the answer is read, how long it is kept and who may see it. It draws and hands
// on; what the form stands for and what is wrong with it come from `model.ts` and `mistakes.ts`.
import {
  DATA_SOURCE_CACHE_DEFAULT,
  DATA_SOURCE_COLUMNS_MAX,
  DATA_SOURCE_PARAMS_MAX,
  type DataSourceBody,
} from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button, Input } from '@erp/ui';
import { type FocusEvent, type RefObject, useEffect, useId, useRef } from 'react';
import { LocalizedTextEditor, RolePicker, type RolePickerRole } from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { slug } from '../schema-editor/model.ts';
import type { ConnectionsState } from './connections.ts';
import { ColumnRow, KeyInput, ParamRow, Part, Place, Rows } from './fields.tsx';
import {
  type Connection,
  type ConnectorType,
  cacheChoices,
  cacheOf,
  drawnInput,
  emptyColumn,
  emptyParam,
  type SourceForm as Form,
  fullKey,
  rowOf,
  rowOperations,
  withConnection,
  withFields,
  withOperation,
} from './model.ts';
import { type InputField, type InputIssue, OperationInputs } from './OperationInputs.tsx';

/** A mistake at its place in the form: an entry of a list is named by its `uid`, not its index. */
export interface Found {
  place: string;
  code: string;
  names?: readonly string[];
}

/** The one field an input is typed in as JSON while its operation's fields are not known. */
const WHOLE_INPUT: readonly InputField[] = [
  { name: 'input', type: 'json', labelKey: 'datasources:editor.inputJson' },
];

export interface SourceFormProps {
  form: Form;
  onChange(change: (form: Form) => Form): void;
  stored: DataSourceBody | null;
  /** The key can still be chosen: the source is new or was never published. */
  keyOpen: boolean;
  prefix: string;
  connections: ConnectionsState;
  onRetry(): void;
  fields: readonly InputField[] | undefined;
  roles: readonly RolePickerRole[];
  rolesMax: number;
  /** The mistakes to show now. */
  found: readonly Found[];
  title: string;
  heading: RefObject<HTMLHeadingElement | null>;
  dirty: boolean;
  busy: boolean;
  refusal: string | null;
  notice: string | null;
  /** Rises with every refused "Save": the first field with a mistake takes the focus. */
  attempt: number;
  onFocusPlace(place: string | null): void;
  onLeavePlace(place: string): void;
  onSave(): void;
  onClose(): void;
}

/** The place in the form an element stands in. */
function placeOf(target: EventTarget | null, wholeInput: boolean): string | null {
  if (!(target instanceof Element)) return null;
  const at = target.closest<HTMLElement>('[data-input],[data-place]');
  if (!at) return null;
  if (at.dataset.input === undefined) return at.dataset.place ?? null;
  return wholeInput ? 'input' : `input.${at.dataset.input}`;
}

export function SourceForm({
  form,
  onChange,
  stored,
  keyOpen,
  prefix,
  connections,
  onRetry,
  fields,
  roles,
  rolesMax,
  found,
  title,
  heading,
  dirty,
  busy,
  refusal,
  notice,
  attempt,
  onFocusPlace,
  onLeavePlace,
  onSave,
  onClose,
}: SourceFormProps) {
  const { t } = useTranslation('datasources');
  const { t: tb } = useTranslation('builder');
  const base = useId();
  const root = useRef<HTMLFormElement>(null);
  const set = (part: Partial<Form>) => onChange((f) => ({ ...f, ...part }));

  // A refused save moves the focus
  useEffect(() => {
    if (attempt === 0) return;
    const first = root.current?.querySelector('[data-slot="field-errors"]');
    first
      ?.closest('[data-input],[data-place]')
      ?.querySelector<HTMLElement>('input, select, textarea, button')
      ?.focus();
  }, [attempt]);

  const wordsOf = (m: Found): string => {
    const code = m.code === 'pointer_invalid' && form.format === 'csv' ? 'head_missing' : m.code;
    return t(`editor.mistake.${code}`, {
      defaultValue: t('editor.mistake.other'),
      names: m.names?.join('", "') ?? '',
      max: DATA_SOURCE_COLUMNS_MAX,
    });
  };
  const at = (place: string) => found.filter((m) => m.place === place).map(wordsOf);

  const drawn = drawnInput(form, fields);
  const params = [...new Set(form.params.map((p) => p.value.name).filter((n) => n.trim() !== ''))];
  const issues: Record<string, InputIssue> = {};
  for (const m of found) {
    const name =
      drawn.as === 'json' ? 'input' : m.place.startsWith('input.') ? m.place.slice(6) : null;
    if (name === null || (drawn.as === 'json' && !/^input(\.|$)/.test(m.place))) continue;
    issues[name] ??= { code: m.code, ...(m.names ? { names: m.names } : {}) };
  }
  /** Mistakes no field here can show. */
  const elsewhere = [
    ...at(''),
    ...(drawn.as === 'fields'
      ? found
          .filter(
            (m) =>
              m.place.startsWith('input.') &&
              !drawn.fields.some((f) => `input.${f.name}` === m.place),
          )
          .map(wordsOf)
      : []),
  ];

  const ready = connections.status === 'ready' ? connections : undefined;
  const connection = ready?.items.find((c) => c.key === form.connectionKey);
  const type = typeOf(ready?.types, connection);
  const note = ready && connectionNote(ready.items, connection, type, form.connectionKey);
  // While they load the stored key and operation stand in the same selects, which keep the focus.
  const loading = connections.status === 'loading';
  const choosesConnection = ready !== undefined || loading;
  const choosesOperation =
    type !== undefined || loading || (ready !== undefined && form.connectionKey === '');
  // Before a connection and its operation are chosen there is nothing to fill in.
  const asksInput = drawn.as === 'fields' || (!loading && (form.operation !== '' || !ready));

  const focusEvents = {
    onFocus: (e: FocusEvent) => onFocusPlace(placeOf(e.target, drawn.as === 'json')),
    onBlur: (e: FocusEvent) => {
      const place = placeOf(e.target, drawn.as === 'json');
      if (place === null || place === placeOf(e.relatedTarget, drawn.as === 'json')) return;
      onLeavePlace(place);
    },
  };

  return (
    <form
      ref={root}
      noValidate
      data-slot="data-source-form"
      aria-labelledby={`${base}-title`}
      className="flex min-w-0 flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        onSave();
      }}
      {...focusEvents}
    >
      <h3
        ref={heading}
        id={`${base}-title`}
        tabIndex={-1}
        className="m-0 text-lg font-bold outline-none"
      >
        {title}
      </h3>

      <div className="flex flex-col gap-4">
        <div data-place="name">
          <LocalizedTextEditor
            label={t('editor.name')}
            value={form.name}
            errors={at('name')}
            onChange={(name) =>
              onChange((f) => ({
                ...f,
                name,
                ...(f.keyTouched ? {} : { shortKey: slug(name.en ?? '') }),
              }))
            }
          />
        </div>
        {keyOpen ? (
          <Place place="key" label={t('editor.key')} hint={t('editor.keyHint')} errors={at('key')}>
            {(control) => (
              <div dir="ltr" className="flex items-center gap-1">
                {prefix ? (
                  <span className="text-sm text-muted-foreground" aria-hidden="true">
                    {fullKey('', prefix)}
                  </span>
                ) : null}
                <Input
                  {...control}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={form.shortKey}
                  onChange={(e) => set({ shortKey: e.target.value, keyTouched: true })}
                />
              </div>
            )}
          </Place>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">
            {t('editor.key')}:{' '}
            <code data-slot="data-source-key">{fullKey(form.shortKey, prefix)}</code>
          </p>
        )}
      </div>

      <Part title={t('editor.connectionPart')}>
        {connections.status === 'off' ? (
          <p data-slot="connections-off" className="m-0 text-sm text-muted-foreground">
            {t(`editor.typed.${connections.why}`)}
          </p>
        ) : null}
        {connections.status === 'failed' ? (
          <Alert variant="destructive" data-slot="connections-failed">
            <AlertDescription>
              <p className="m-0">{t('editor.connectionsFailed')}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-disabled={connections.retrying || undefined}
                onClick={() => (connections.retrying ? undefined : onRetry())}
              >
                {t('table.tryAgain')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
        {loading ? (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {t('editor.connectionsLoading')}
          </p>
        ) : null}
        <Place
          place="connectionKey"
          label={choosesConnection ? t('editor.connection') : t('editor.connectionKey')}
          hint={note ? t(`editor.${note}`) : null}
          errors={at('connectionKey')}
        >
          {(control) =>
            choosesConnection ? (
              <select
                {...control}
                className={selectClass}
                value={form.connectionKey}
                onChange={(e) => {
                  const key = e.target.value;
                  const next = typeOf(
                    ready?.types,
                    ready?.items.find((c) => c.key === key),
                  );
                  onChange((f) => withConnection(f, key, type, next, stored));
                }}
              >
                <option value="">{t('editor.choose')}</option>
                {form.connectionKey !== '' && !connection ? (
                  <option value={form.connectionKey}>
                    {loading
                      ? form.connectionKey
                      : t('editor.unknown', { key: form.connectionKey })}
                  </option>
                ) : null}
                {(ready?.items ?? []).map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <KeyInput
                {...control}
                value={form.connectionKey}
                onChange={(connectionKey) => set({ connectionKey })}
              />
            )
          }
        </Place>
        <Place
          place="operation"
          label={choosesOperation ? t('editor.operation') : t('editor.operationKey')}
          hint={type && rowOperations(type).length === 0 ? t('editor.noOperation') : null}
          errors={at('operation')}
        >
          {(control) =>
            choosesOperation ? (
              <select
                {...control}
                className={selectClass}
                value={form.operation}
                onChange={(e) => onChange((f) => withOperation(f, e.target.value, stored))}
              >
                <option value="">{t('editor.choose')}</option>
                {form.operation !== '' &&
                !rowOperations(type).some((o) => o.key === form.operation) ? (
                  <option value={form.operation}>
                    {loading ? form.operation : t('editor.unknown', { key: form.operation })}
                  </option>
                ) : null}
                {rowOperations(type).map((o) => (
                  <option key={o.key} value={o.key}>
                    {t(o.labelKey)}
                  </option>
                ))}
              </select>
            ) : (
              <KeyInput
                {...control}
                value={form.operation}
                onChange={(operation) => set({ operation })}
              />
            )
          }
        </Place>
        {asksInput ? (
          <div data-place="input" className="flex flex-col gap-1.5">
            {drawn.as === 'fields' ? (
              <OperationInputs
                fields={drawn.fields}
                value={drawn.values}
                issues={issues}
                params={params}
                onChange={(values) => onChange((f) => withFields(f, drawn.fields, values))}
              />
            ) : (
              <OperationInputs
                fields={WHOLE_INPUT}
                value={{ input: drawn.text }}
                issues={issues}
                params={params}
                onChange={(values) => set({ typed: { as: 'json', text: String(values.input) } })}
              />
            )}
            {drawn.as === 'fields' ? <ErrorList errors={at('input')} /> : null}
          </div>
        ) : null}
      </Part>

      <Part
        title={t('editor.params')}
        hint={t('editor.paramsHint', { max: DATA_SOURCE_PARAMS_MAX })}
      >
        <Rows
          label={t('editor.params')}
          items={form.params}
          max={DATA_SOURCE_PARAMS_MAX}
          make={() => rowOf(emptyParam())}
          onChange={(next) => set({ params: next })}
        >
          {(row, onRow) => (
            <ParamRow row={row} errors={at(`params.${row.uid}.name`)} onChange={onRow} />
          )}
        </Rows>
      </Part>

      <Part title={t('editor.answer')}>
        <Place place="format" label={t('editor.format')} errors={[]}>
          {(control) => (
            <select
              {...control}
              className={selectClass}
              value={form.format}
              onChange={(e) => set({ format: e.target.value === 'csv' ? 'csv' : 'json' })}
            >
              <option value="json">{t('editor.formats.json')}</option>
              <option value="csv">{t('editor.formats.csv')}</option>
            </select>
          )}
        </Place>
        {form.format === 'json' ? (
          <Place
            place="rows.pointer"
            label={t('editor.pointer')}
            hint={t('editor.pointerHint')}
            errors={at('rows.pointer')}
          >
            {(control) => (
              <Input
                {...control}
                dir="ltr"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={form.pointer}
                onChange={(e) => set({ pointer: e.target.value })}
              />
            )}
          </Place>
        ) : null}
        <div data-place="columns" className="flex flex-col gap-1.5">
          <Rows
            label={t('editor.columns')}
            items={form.columns}
            min={1}
            max={DATA_SOURCE_COLUMNS_MAX}
            make={() => rowOf(emptyColumn())}
            onChange={(next) => set({ columns: next })}
            errors={at('columns')}
          >
            {(row, onRow) => (
              <ColumnRow row={row} csv={form.format === 'csv'} errorsAt={at} onChange={onRow} />
            )}
          </Rows>
        </div>
      </Part>

      <Part title={t('editor.use')}>
        <Place place="cacheSeconds" label={t('editor.cache')} errors={[]}>
          {(control) => (
            <select
              {...control}
              className={selectClass}
              value={form.cacheSeconds ?? DATA_SOURCE_CACHE_DEFAULT}
              onChange={(e) =>
                set({ cacheSeconds: cacheOf(Number(e.target.value), stored?.cacheSeconds) })
              }
            >
              {cacheChoices(stored?.cacheSeconds).map((s) => (
                <option key={s} value={s}>
                  {s === 0
                    ? t('editor.cacheNone')
                    : s % 60 === 0
                      ? t('editor.cacheMinutes', { count: s / 60 })
                      : t('editor.cacheSeconds', { count: s })}
                </option>
              ))}
            </select>
          )}
        </Place>
        <div className="flex flex-col gap-1.5">
          <RolePicker
            label={t('editor.roles')}
            roles={roles}
            value={form.roles}
            max={rolesMax}
            describedBy={`${base}-roles`}
            onChange={(next) => set({ roles: next })}
          />
          <p id={`${base}-roles`} className="m-0 text-xs text-muted-foreground">
            {t('editor.rolesHint')}
          </p>
        </div>
      </Part>

      <div className="flex flex-col gap-3">
        {elsewhere.length > 0 ? <ErrorList errors={[...new Set(elsewhere)]} /> : null}
        {refusal ? (
          <Alert variant="destructive" data-slot="data-source-refusal">
            <AlertDescription>{refusal}</AlertDescription>
          </Alert>
        ) : null}
        <p role="status" data-slot="data-source-notice" className="m-0 text-sm empty:hidden">
          {notice}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" aria-disabled={busy || undefined}>
            {busy ? tb('saving') : t('editor.save')}
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-disabled={busy || undefined}
            onClick={() => (busy ? undefined : onClose())}
          >
            {dirty ? t('editor.cancel') : t('editor.close')}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** The connector type of a connection, as `connections.types` gives it. */
export const typeOf = (
  types: readonly ConnectorType[] | undefined,
  connection: Connection | undefined,
): ConnectorType | undefined => types?.find((x) => x.key === connection?.connector);

/** What to say beside the connection (a key under `editor`): gone, switched off, or none there. */
function connectionNote(
  items: readonly Connection[],
  chosen: Connection | undefined,
  type: ConnectorType | undefined,
  key: string,
): string | null {
  if (key === '') return items.length === 0 ? 'noConnections' : null;
  if (!chosen) return 'connectionGone';
  if (chosen.status === 'disabled') return 'connectionDisabled';
  return type?.enabled ? null : 'connectorOff';
}
