// The settings form of a block, generated from its settings schema (docs/BLOCKS.md "Settings
// with labels"): a widget per schema type, chosen by the `x-widget` hint where the type is not
// enough, labelled by the catalog text of `x-label`. A new block type needs no editor code.
import { type AnyBlockDefinition, settingsJsonSchema } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { Expr, Operand } from '@erp/records/expr';
import type { FieldTypeKey } from '@erp/records/model';
import { Input, Switch, Textarea } from '@erp/ui';
import { type ReactNode, useId, useMemo } from 'react';
import type { ZodError } from 'zod';
import { ActionEditor, OperandMap } from './ActionEditor.tsx';
import {
  DataSourceScopeProvider,
  type ErrorMap,
  ErrorsProvider,
  FieldTypesProvider,
  type FormLookups,
  FormLookupsProvider,
  type PickerView,
  PlaceScopeProvider,
  TypeScopeProvider,
  useErrors,
  useFieldTypes,
  useLookups,
  usePlaceScope,
  useTypeScope,
} from './context.tsx';
import { DataSourceColumns, DataSourceParams, DataSourcePicker } from './data-source.tsx';
import { ExprWithFormula } from './ExprWithFormula.tsx';
import { ListEditor } from './ListEditor.tsx';
import { LocalizedTextEditor } from './LocalizedTextEditor.tsx';
import { type LiteralKind, OperandEditor, type OperandKindOption } from './OperandEditor.tsx';
import { Group, Row, selectClass, useLabelOf } from './parts.tsx';
import {
  FieldListPicker,
  FieldPicker,
  PagePicker,
  RecordPanelListPicker,
  RecordTypePicker,
  reachedType,
  ViaPicker,
  ViewPicker,
} from './pickers.tsx';
import {
  defaultValueOf,
  itemsOf,
  labelTail,
  memberOf,
  operandBranches,
  operandMapOf,
  type Path,
  propertiesOf,
  type Schema,
  typeOf,
  type Union,
  unionOf,
  widgetOf,
  withKind,
} from './schema.ts';

/**
 * The field types a field picker offers where the schema does not say (`x-field-types`), by the
 * tail of the property's `x-label`: the standard blocks' board and measures.
 */
export const STANDARD_FIELD_TYPES: Readonly<Record<string, readonly FieldTypeKey[]>> = {
  columnFieldId: ['choice'],
  sumFieldId: ['money'],
  measureField: ['number', 'money'],
  // The parameter bar leaves out a choice whose field has no options.
  'records:report.params.settings.items.fieldId': ['choice', 'multiChoice'],
};

/**
 * The settings of the report blocks by which the store groups, sorts, bounds and totals: a field
 * that is calculated when shown does not exist for it (records.md, `unknown_field`). The columns of
 * a report list are a list of fields, which are only shown, and the bar asks for no totals.
 */
const ASKED_OF_THE_STORE = /^records:report\.(?!params\.)/;

/** Field settings, by the tail of their `x-label`, that the server sorts, groups or totals by. */
const QUERIED: ReadonlySet<string> = new Set([
  'columnFieldId',
  'sumFieldId',
  'measureField',
  'groupField',
  'startFieldId',
  'endFieldId',
]);

export interface SettingsFormProps {
  /** The block whose settings are edited; its Zod schema validates, its JSON Schema generates. */
  def: AnyBlockDefinition;
  /** The settings as they are now. */
  value: Record<string, unknown>;
  /**
   * Every edit. `valid` says whether the block's schema accepts the settings as they stand; an
   * invalid state is still handed on, so that the user can finish a change in several steps.
   */
  onChange(value: Record<string, unknown>, state: { valid: boolean }): void;
  lookups: FormLookups;
  /** Field types per property, by the tail of its `x-label` or the whole key; adds to `STANDARD_FIELD_TYPES`. */
  fieldTypes?: Readonly<Record<string, readonly FieldTypeKey[]>>;
  /** True when a form of the page already surrounds this one (the visual editor's field panel): a `div` is drawn, not a nested `form`. */
  withinForm?: boolean;
}

/** The messages of a Zod error by path (`columns.0.field`). */
export function errorMap(error: ZodError | undefined): ErrorMap {
  const map = new Map<string, string[]>();
  for (const issue of error?.issues ?? []) {
    const key = issue.path.join('.');
    map.set(key, [...(map.get(key) ?? []), issue.message]);
  }
  return map;
}

interface NodeProps {
  schema: Schema;
  name: string;
  path: Path;
  value: unknown;
  /** `undefined` removes the property. */
  onChange(value: unknown): void;
  required: boolean;
  /** An item of a list has no label of its own beyond its parent's. */
  bare?: boolean;
}

const asObject = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

function SelectNode({
  schema,
  value,
  onChange,
  required,
  label,
  id,
  errors,
}: NodeProps & { label: string; id: string; errors: readonly string[] }) {
  const { t } = useTranslation('builder');
  const options = schema.enum as (string | number)[];
  const shown = (value ?? schema.default) as string | number | undefined;
  return (
    <select
      id={id}
      aria-label={label}
      aria-invalid={errors.length > 0 || undefined}
      className={selectClass}
      value={shown ?? ''}
      onChange={(e) => onChange(options.find((o) => String(o) === e.target.value))}
    >
      {shown === undefined || !required ? <option value="">{t('forms.none')}</option> : null}
      {options.map((o) => (
        <option key={o} value={o}>
          {t(`forms.option.${o}`, { defaultValue: o })}
        </option>
      ))}
    </select>
  );
}

/** A schema type the form has no widget for: the value as JSON text, with a notice. */
function JsonNode({
  value,
  onChange,
  label,
  id,
  errors,
}: {
  value: unknown;
  onChange(v: unknown): void;
  label: string;
  id: string;
  errors: readonly string[];
}) {
  const { t } = useTranslation('builder');
  const text = value === undefined ? '' : JSON.stringify(value, null, 2);
  return (
    <div data-slot="unsupported-schema" className="flex flex-col gap-1.5">
      <p className="text-sm text-muted-foreground">{t('forms.unsupported')}</p>
      <textarea
        id={id}
        aria-label={label}
        aria-invalid={errors.length > 0 || undefined}
        className="min-h-20 w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm"
        defaultValue={text}
        key={text}
        onChange={(e) => {
          if (e.target.value.trim() === '') return onChange(undefined);
          try {
            onChange(JSON.parse(e.target.value));
          } catch {
            // Not JSON yet: keep what was there until it is.
          }
        }}
      />
    </div>
  );
}

function Node(props: NodeProps) {
  const { schema, name, path, value, onChange, required } = props;
  const labelOf = useLabelOf();
  const label = labelOf(schema, name);
  const id = useId();
  const widget = widgetOf(schema);
  const errors = useErrors(
    path,
    widget === 'operandMap' ||
      ['expression', 'operand', 'action', 'dataSource'].includes(String(schema['x-widget'])),
  );
  const fieldTypes = useFieldTypes();
  const errorId = `${id}-errors`;
  const clear = (v: unknown) => onChange(v === '' && !required ? undefined : v);
  const fieldTypesOf = (): readonly FieldTypeKey[] | undefined => {
    const own = schema['x-field-types'];
    if (Array.isArray(own)) return own as FieldTypeKey[];
    const key = typeof schema['x-label'] === 'string' ? schema['x-label'] : '';
    return fieldTypes[key] ?? fieldTypes[labelTail(schema) ?? ''];
  };
  // A field reference that is not an id may also name a system field.
  const systemFields = (s: Schema) => !('pattern' in s);
  const queryable = String(path[0]).startsWith('sort') || QUERIED.has(labelTail(schema) ?? '');

  let control: ReactNode;
  let composite = false;
  switch (widget) {
    case 'text':
      control = (
        <Input
          id={id}
          aria-invalid={errors.length > 0 || undefined}
          aria-describedby={errors.length > 0 ? errorId : undefined}
          value={typeof value === 'string' ? value : ''}
          {...(typeof schema.maxLength === 'number' ? { maxLength: schema.maxLength } : {})}
          onChange={(e) => clear(e.target.value)}
        />
      );
      break;
    case 'longText':
      control = (
        <Textarea
          id={id}
          aria-invalid={errors.length > 0 || undefined}
          aria-describedby={errors.length > 0 ? errorId : undefined}
          value={typeof value === 'string' ? value : ''}
          {...(typeof schema.maxLength === 'number' ? { maxLength: schema.maxLength } : {})}
          onChange={(e) => clear(e.target.value)}
        />
      );
      break;
    case 'number':
      control = (
        <Input
          id={id}
          type="number"
          aria-invalid={errors.length > 0 || undefined}
          aria-describedby={errors.length > 0 ? errorId : undefined}
          {...(typeof schema.minimum === 'number' ? { min: schema.minimum } : {})}
          {...(typeof schema.maximum === 'number' ? { max: schema.maximum } : {})}
          {...(typeOf(schema) === 'integer' ? { step: 1 } : {})}
          value={
            typeof value === 'number'
              ? value
              : typeof schema.default === 'number' && value === undefined
                ? schema.default
                : ''
          }
          onChange={(e) =>
            onChange(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : undefined)
          }
        />
      );
      break;
    case 'switch':
      control = (
        <Switch
          id={id}
          checked={typeof value === 'boolean' ? value : schema.default === true}
          onCheckedChange={(on) => onChange(on)}
        />
      );
      break;
    case 'select':
      control = <SelectNode {...props} label={label} id={id} errors={errors} />;
      break;
    case 'recordType':
      control = (
        <RecordTypePicker
          id={id}
          label={label}
          errors={errors}
          optional={!required}
          value={typeof value === 'string' ? value : undefined}
          onChange={onChange}
        />
      );
      break;
    case 'dataSource': {
      const kind = typeOf(schema);
      composite = kind !== 'string';
      control =
        kind === 'object' ? (
          <DataSourceParams label={label} path={path} value={asObject(value)} onChange={onChange} />
        ) : kind === 'array' ? (
          <DataSourceColumns
            label={label}
            errors={errors}
            value={Array.isArray(value) ? (value as string[]) : []}
            onChange={onChange}
          />
        ) : (
          <DataSourcePicker
            id={id}
            label={label}
            errors={errors}
            optional={!required}
            value={typeof value === 'string' ? value : undefined}
            onChange={onChange}
          />
        );
      break;
    }
    case 'page':
      control = (
        <PagePicker
          id={id}
          label={label}
          errors={errors}
          optional={!required}
          value={typeof value === 'string' ? value : undefined}
          onChange={onChange}
        />
      );
      break;
    case 'view':
      control = (
        <ViewPicker
          id={id}
          label={label}
          errors={errors}
          optional={!required}
          value={typeof value === 'string' ? value : undefined}
          onChange={onChange}
        />
      );
      break;
    case 'field':
      control = (
        <FieldPicker
          id={id}
          label={label}
          errors={errors}
          optional={!required}
          types={fieldTypesOf()}
          system={systemFields(schema)}
          queryable={queryable || ASKED_OF_THE_STORE.test(String(schema['x-label']))}
          value={typeof value === 'string' ? value : undefined}
          onChange={onChange}
        />
      );
      break;
    case 'fieldList': {
      composite = true;
      if (labelTail(schema) === 'via') {
        control = (
          <ViaPicker
            label={label}
            errors={errors}
            value={Array.isArray(value) ? (value as string[]) : []}
            // No step is no member, as the settings are stored.
            onChange={(v) => onChange(v.length === 0 && !required ? undefined : v)}
            {...(typeof schema.maxItems === 'number' ? { max: schema.maxItems } : {})}
          />
        );
        break;
      }
      const items =
        widgetOf(schema) === 'fieldList' && typeOf(schema) === 'array'
          ? itemsOf(schema)
          : undefined;
      control = (
        <FieldListPicker
          label={label}
          errors={errors}
          types={fieldTypesOf()}
          system={items ? systemFields(items) : false}
          queryable={queryable}
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange as (v: string[]) => void}
          {...(typeof schema.minItems === 'number' ? { min: schema.minItems } : {})}
          {...(typeof schema.maxItems === 'number' ? { max: schema.maxItems } : {})}
        />
      );
      break;
    }
    case 'recordPanelList':
      composite = true;
      control = (
        <RecordPanelListPicker
          label={label}
          errors={errors}
          value={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange}
          {...(typeof schema.minItems === 'number' ? { min: schema.minItems } : {})}
          {...(typeof schema.maxItems === 'number' ? { max: schema.maxItems } : {})}
        />
      );
      break;
    case 'expression':
      composite = true;
      control = (
        <ExprWithFormula
          label={label}
          errors={errors}
          value={value as Expr | undefined}
          onChange={onChange}
        />
      );
      break;
    case 'action':
      composite = true;
      control = (
        <ActionEditor label={label} errors={errors} value={value as never} onChange={onChange} />
      );
      break;
    case 'operand':
      composite = true;
      control = <OperandNode {...props} label={label} errors={errors} />;
      break;
    case 'operandMap':
      composite = true;
      control = <OperandMapNode {...props} label={label} errors={errors} />;
      break;
    case 'localizedText':
    case 'markdown':
      composite = true;
      control = (
        <LocalizedTextEditor
          label={label}
          errors={errors}
          markdown={widget === 'markdown'}
          value={value as Record<string, string> | undefined}
          onChange={onChange}
        />
      );
      break;
    case 'object':
      composite = true;
      control = (
        <Group label={props.bare ? undefined : label} errors={errors}>
          <Members of={propertiesOf(schema)} path={path} value={value} onChange={onChange} />
        </Group>
      );
      break;
    case 'union':
      composite = true;
      control = <UnionNode {...props} label={label} errors={errors} />;
      break;
    case 'list': {
      composite = true;
      const items = itemsOf(schema) as Schema;
      control = (
        <ListEditor
          label={label}
          errors={errors}
          items={Array.isArray(value) ? value : []}
          onChange={onChange}
          makeItem={() => defaultValueOf(items)}
          wrap={widgetOf(items) === 'union' || widgetOf(items) === 'object'}
          {...(typeof schema.minItems === 'number' ? { min: schema.minItems } : {})}
          {...(typeof schema.maxItems === 'number' ? { max: schema.maxItems } : {})}
          renderItem={(item, i, onItem) => (
            <Node
              schema={items}
              name={name}
              path={[...path, i]}
              value={item}
              required
              bare
              onChange={onItem}
            />
          )}
        />
      );
      break;
    }
    default:
      control = (
        <JsonNode value={value} onChange={onChange} label={label} id={id} errors={errors} />
      );
  }

  if (composite || props.bare) return <>{control}</>;
  // The pickers show their own errors; the other editors get theirs from the row.
  const own = ['recordType', 'dataSource', 'page', 'view', 'field'].includes(widget);
  return (
    <Row label={label} htmlFor={id} errors={own ? [] : errors} errorId={errorId}>
      {control}
    </Row>
  );
}

/**
 * The field of an object that goes through references (`via` beside `fieldId`) is one of the type
 * those reach, not of the type around the form.
 */
function ThroughScope({
  name,
  of,
  via,
  children,
}: {
  name: string;
  of: ReturnType<typeof propertiesOf>;
  via: unknown;
  children: ReactNode;
}) {
  const scope = useTypeScope();
  const { recordTypes } = useLookups();
  if (name !== 'fieldId' || !of.some((p) => p.name === 'via')) return children;
  const reached = reachedType(recordTypes, scope, Array.isArray(via) ? (via as string[]) : []);
  return <TypeScopeProvider value={reached}>{children}</TypeScopeProvider>;
}

/** The editors of an object's properties; the type and the place it names hold for those inside. */
function Members({
  of,
  path,
  value,
  onChange,
}: Pick<NodeProps, 'path' | 'value' | 'onChange'> & { of: ReturnType<typeof propertiesOf> }) {
  const typeScope = useTypeScope();
  const placeScope = usePlaceScope();
  const own = asObject(value);
  return (
    <PlaceScopeProvider value={typeof own.on === 'string' ? own.on : placeScope}>
      <TypeScopeProvider value={typeof own.typeId === 'string' ? own.typeId : typeScope}>
        {of.map((p) => (
          <ThroughScope key={p.name} name={p.name} of={of} via={own.via}>
            <Node
              schema={p.schema}
              name={p.name}
              path={[...path, p.name]}
              value={own[p.name]}
              required={p.required}
              onChange={(v) => {
                const next = { ...own };
                if (v === undefined) delete next[p.name];
                else next[p.name] = v;
                onChange(next);
              }}
            />
          </ThroughScope>
        ))}
      </TypeScopeProvider>
    </PlaceScopeProvider>
  );
}

/** A union of objects one member tells apart: a select of the kinds, then the chosen one's fields. */
function UnionNode({
  schema,
  path,
  value,
  onChange,
  required,
  bare,
  label,
  errors,
}: NodeProps & { label: string; errors: readonly string[] }) {
  const { t } = useTranslation('builder');
  const labelOf = useLabelOf();
  const id = useId();
  const union = unionOf(schema) as Union;
  const { by, kinds } = union;
  const kindErrors = useErrors([...path, by]);
  const own = asObject(value);
  const kind = typeof own[by] === 'string' ? own[by] : '';
  const chosen = kinds.find((k) => k.kind === kind);
  const kindLabel = labelOf(memberOf((chosen ?? kinds[0])?.schema ?? {}, by) ?? {}, by);
  return (
    <Group label={bare ? undefined : label} errors={errors}>
      <Row label={kindLabel} htmlFor={id} errors={kindErrors} errorId={`${id}-errors`}>
        <select
          id={id}
          aria-invalid={kindErrors.length > 0 || undefined}
          aria-describedby={kindErrors.length > 0 ? `${id}-errors` : undefined}
          className={selectClass}
          value={kind}
          onChange={(e) =>
            onChange(e.target.value === '' ? undefined : withKind(union, own, e.target.value))
          }
        >
          {kind === '' || !required ? (
            <option value="">{t(required ? 'forms.choose' : 'forms.none')}</option>
          ) : null}
          {kind !== '' && !chosen ? (
            <option value={kind}>{t('forms.unknownOption', { id: kind })}</option>
          ) : null}
          {kinds.map((k) => (
            <option key={k.kind} value={k.kind}>
              {t(`forms.union.${k.kind}`, { defaultValue: k.kind })}
            </option>
          ))}
        </select>
      </Row>
      {chosen ? (
        <Members
          of={propertiesOf(chosen.schema).filter((p) => p.name !== by)}
          path={path}
          value={own}
          onChange={onChange}
        />
      ) : null}
    </Group>
  );
}

/**
 * A setting the chosen view supplies: its name, and no editor. A value the block still holds for it
 * can be refused and hold the page back, so its errors are shown.
 */
function FromView({ schema, name }: { schema: Schema; name: string }) {
  const { t } = useTranslation('builder');
  const labelOf = useLabelOf();
  const errors = useErrors([name], true);
  return (
    <Row label={labelOf(schema, name)} errors={errors}>
      <p data-slot="from-view" className="text-sm text-muted-foreground">
        {t('forms.view.fromView')}
      </p>
    </Row>
  );
}

/** Whether the view holds the member a setting names with `x-from-view`. */
function supplies(view: PickerView | undefined, schema: Schema): boolean {
  const member = schema['x-from-view'];
  return typeof member === 'string' && view?.body[member as keyof PickerView['body']] !== undefined;
}

/** The branches of an operand's union as the operand editor offers them. */
function useKinds(schema: Schema): OperandKindOption[] {
  const labelOf = useLabelOf();
  return (operandBranches(schema) ?? []).map((b) => {
    const types = Array.isArray(b.schema.type) ? (b.schema.type as string[]) : [typeOf(b.schema)];
    const literals: LiteralKind[] = [];
    if (types.includes('string')) literals.push('text');
    if (types.includes('number')) literals.push('number');
    if (types.includes('boolean')) literals.push('boolean');
    return {
      kind: b.kind,
      label: labelOf(b.schema, b.kind),
      ...(b.kind === 'value' && literals.length > 0 ? { literals } : {}),
    };
  });
}

/** Operands by name. Without a row it is no setting. */
function OperandMapNode({
  schema,
  value,
  onChange,
  required,
  label,
  errors,
}: NodeProps & { label: string; errors: readonly string[] }) {
  return (
    <OperandMap
      label={label}
      keys="name"
      kinds={useKinds(operandMapOf(schema) ?? {})}
      errors={errors}
      value={asObject(value) as Record<string, Operand>}
      onChange={(next) => onChange(Object.keys(next).length === 0 && !required ? undefined : next)}
    />
  );
}

/** A union of single-property objects: each branch with its own label, one at a time. */
function OperandNode({
  schema,
  value,
  onChange,
  required,
  label,
  errors,
}: NodeProps & { label: string; errors: readonly string[] }) {
  const kinds = useKinds(schema);
  return (
    <Row label={label} errors={[]}>
      <OperandEditor
        label={label}
        kinds={kinds}
        errors={errors}
        value={
          typeof value === 'object' && value !== null
            ? (value as Record<string, unknown>)
            : undefined
        }
        // Emptied, an optional value is no setting, as a text is (`clear`): not an id that is empty.
        onChange={(v) => onChange(v.value === '' && !required ? undefined : v)}
      />
    </Row>
  );
}

export function SettingsForm({
  def,
  value,
  onChange,
  lookups,
  fieldTypes,
  withinForm = false,
}: SettingsFormProps) {
  const schema = useMemo(() => settingsJsonSchema(def) as Schema, [def]);
  const errors = useMemo(() => errorMap(def.settings.safeParse(value).error), [def, value]);
  const types = useMemo(() => ({ ...STANDARD_FIELD_TYPES, ...fieldTypes }), [fieldTypes]);
  // A block without a record type of its own picks from the one around it (a template's).
  const outer = useTypeScope();
  const sourceId = typeof value.dataSourceId === 'string' ? value.dataSourceId : undefined;
  const properties = propertiesOf(schema);
  const viewOf = (id: unknown) => lookups.views?.find((v) => v.id === id);
  const chosen = viewOf(value.viewId);
  // A view of another record type supplies nothing: the block shows no data with it.
  const view = chosen?.typeId === value.typeId ? chosen : undefined;
  const change = (name: string, v: unknown) => {
    const next = { ...value };
    if (v === undefined) delete next[name];
    else next[name] = v;
    if (name === 'viewId' || name === 'typeId') {
      const held = viewOf(next.viewId);
      if (held && held.typeId !== next.typeId) {
        // Of another record type. A view that is not known stays, for a person to see and replace.
        delete next.viewId;
      } else {
        // Chosen now, or of the record type chosen now: from here on it supplies these.
        for (const p of properties) if (supplies(held, p.schema)) delete next[p.name];
      }
    }
    onChange(next, { valid: def.settings.safeParse(next).success });
  };
  // Without saved views there is a row only for a view the block already holds.
  const hidden = (p: { name: string; schema: Schema }) =>
    widgetOf(p.schema) === 'view' && lookups.views === undefined && value[p.name] === undefined;
  const fields = (
    <TypeScopeProvider value={typeof value.typeId === 'string' ? value.typeId : outer}>
      {properties.map((p) =>
        hidden(p) ? null : supplies(view, p.schema) ? (
          <FromView key={p.name} schema={p.schema} name={p.name} />
        ) : (
          <ThroughScope key={p.name} name={p.name} of={properties} via={value.via}>
            <Node
              schema={p.schema}
              name={p.name}
              path={[p.name]}
              value={value[p.name]}
              required={p.required}
              onChange={(v) => change(p.name, v)}
            />
          </ThroughScope>
        ),
      )}
    </TypeScopeProvider>
  );
  const placed = (
    <PlaceScopeProvider value={typeof value.on === 'string' ? value.on : undefined}>
      {fields}
    </PlaceScopeProvider>
  );
  return (
    <FormLookupsProvider lookups={lookups}>
      <FieldTypesProvider value={types}>
        <DataSourceScopeProvider value={sourceId}>
          <ErrorsProvider value={errors}>
            {withinForm ? (
              <div data-slot="settings-form" data-block={def.type} className="flex flex-col gap-3">
                {placed}
              </div>
            ) : (
              <form
                data-slot="settings-form"
                data-block={def.type}
                onSubmit={(e) => e.preventDefault()}
                className="flex flex-col gap-3"
              >
                {placed}
              </form>
            )}
          </ErrorsProvider>
        </DataSourceScopeProvider>
      </FieldTypesProvider>
    </FormLookupsProvider>
  );
}
