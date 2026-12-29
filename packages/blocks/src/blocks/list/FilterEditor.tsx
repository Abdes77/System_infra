// The filter editor of the list block: `react-querybuilder` over the fields of the record type,
// with the operators each field type allows. Every change is turned into an expression
// (filter.ts) and handed on after a short pause, so typing does not send a request per key.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { type ComponentType, useEffect, useMemo, useRef, useState } from 'react';
import {
  type CombinatorSelectorProps,
  type Field,
  type FieldSelectorProps,
  type OperatorSelectorProps,
  QueryBuilder,
  type RuleGroupType,
  ValueEditor,
  type ValueEditorProps,
  ValueSelector,
} from 'react-querybuilder';
import { decimalSign, FieldInput, moneyWithTwoReadings, named } from '../../fields/index.ts';
import {
  type FilterField,
  type FilterGroup,
  type FilterOp,
  filterToExpr,
  operatorsOf,
} from './filter.ts';
import type { ListField } from './query.ts';

/** How long the editor waits after the last change before the list asks the server. */
export const FILTER_DELAY_MS = 300;

const EMPTY_QUERY: RuleGroupType = { combinator: 'and', rules: [] };

/** The value of a unit rule is chosen from the tree of units; every other value by `Control`. */
function valueWithUnits(Control: ComponentType<ValueEditorProps>) {
  return function FilterValue(props: ValueEditorProps) {
    const widget = (props.fieldData as { unitField?: ListField['field'] }).unitField;
    if (!widget) return <Control {...props} />;
    if (props.operator === 'empty' || props.operator === 'notEmpty') return null;
    return (
      <FieldInput
        field={{ ...widget, readonly: false, required: false }}
        value={typeof props.value === 'string' && props.value !== '' ? props.value : null}
        onChange={(value) => props.handleOnChange(value ?? '')}
        {...(props.title ? { label: props.title } : {})}
      />
    );
  };
}

/** Every control says its name to a screen reader. */
const CONTROLS = {
  combinatorSelector: named<CombinatorSelectorProps>(ValueSelector),
  fieldSelector: named<FieldSelectorProps>(ValueSelector),
  operatorSelector: named<OperatorSelectorProps>(ValueSelector),
  valueEditor: valueWithUnits(named<ValueEditorProps>(ValueEditor)),
};

export interface FilterEditorProps {
  fields: readonly ListField[];
  onChange(filter: Expr | undefined): void;
}

function inputTypeOf(type: ListField['field']['type']): string {
  switch (type) {
    case 'number':
      return 'number';
    case 'date':
      return 'date';
    case 'dateTime':
      return 'datetime-local';
    default:
      return 'text';
  }
}

export function FilterEditor({ fields, onChange }: FilterEditorProps) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const [query, setQuery] = useState<RuleGroupType>(EMPTY_QUERY);

  const filterFields: FilterField[] = useMemo(
    () =>
      fields.map((f) => ({
        id: f.ref,
        type: f.field.type,
        ...(f.field.options ? { options: f.field.options.map((o) => o.id) } : {}),
      })),
    [fields],
  );

  const qbFields: Field[] = useMemo(
    () =>
      fields.map((f) => {
        const type = f.field.type;
        const options = (f.field.options ?? []).map((o) => ({
          name: o.id,
          value: o.id,
          label: o.label ? pickText(o.label, lang) || o.id : o.id,
        }));
        const operators = operatorsOf(type).map((op: FilterOp) => ({
          name: op,
          value: op,
          label: t(`list.op.${op}`),
          ...(op === 'empty' || op === 'notEmpty' ? { arity: 'unary' as const } : {}),
        }));
        const label = f.system ? t(`list.system.${f.ref}`) : pickText(f.name ?? {}, lang) || f.ref;
        const base = { name: f.ref, value: f.ref, label, operators };
        if (type === 'boolean')
          return { ...base, valueEditorType: 'checkbox', defaultValue: false };
        if (type === 'choice') {
          return { ...base, valueEditorType: 'select', values: options };
        }
        if (type === 'multiChoice') {
          return { ...base, valueEditorType: 'multiselect', values: options };
        }
        if (type === 'orgUnit') return { ...base, unitField: f.field };
        return { ...base, inputType: inputTypeOf(type) };
      }),
    [fields, lang, t],
  );

  // Hand the expression on once the user pauses; only when it changed.
  const sent = useRef<string | undefined>(undefined);
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const expr = filterToExpr(query, filterFields, lang);
    const key = JSON.stringify(expr);
    if (key === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = key;
      latest.current(expr);
    }, FILTER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, filterFields, lang]);

  const translations = useMemo(
    () => ({
      addRule: { label: t('list.editor.addRule'), title: t('list.editor.addRule') },
      addGroup: { label: t('list.editor.addGroup'), title: t('list.editor.addGroup') },
      removeRule: { label: '×', title: t('list.editor.removeRule') },
      removeGroup: { label: '×', title: t('list.editor.removeGroup') },
      fields: { title: t('list.editor.fields') },
      operators: { title: t('list.editor.operators') },
      value: { title: t('list.editor.value') },
      combinators: { title: t('list.editor.combinators') },
      notToggle: { label: t('list.editor.not'), title: t('list.editor.not') },
    }),
    [t],
  );
  const combinators = useMemo(
    () => [
      { name: 'and', value: 'and', label: t('list.editor.and') },
      { name: 'or', value: 'or', label: t('list.editor.or') },
    ],
    [t],
  );

  return (
    <div data-slot="list-filter" className="flex flex-col gap-2 rounded-md border p-2 text-sm">
      <QueryBuilder
        fields={qbFields}
        query={query}
        onQueryChange={setQuery}
        combinators={combinators}
        controlElements={CONTROLS}
        translations={translations}
      />
      {moneyWithTwoReadings(query as FilterGroup, filterFields, lang) ? (
        <p role="alert" className="text-destructive text-xs">
          {t('field.twoReadings', { sign: decimalSign(lang) })}
        </p>
      ) : null}
      {query.rules.length > 0 ? (
        <div>
          <button
            type="button"
            className="text-muted-foreground underline"
            onClick={() => setQuery(EMPTY_QUERY)}
          >
            {t('list.clearFilter')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
