// The expression editor: `react-querybuilder` over the fields of a record type, producing an
// expression of `@erp/records/expr`. An expression the rule editor cannot show faithfully (a page
// variable, say) is kept as it is and offered as JSON, never rewritten.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Textarea } from '@erp/ui';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Field,
  QueryBuilder,
  type RuleGroupType,
  ValueEditor,
  type ValueEditorProps,
  ValueSelector,
  type ValueSelectorProps,
} from 'react-querybuilder';
import { useLookups, useTypeScope } from './context.tsx';
import {
  exprToQuery,
  type Group,
  operatorsOf,
  parseExprText,
  queryToExpr,
  type RuleField,
  type RuleOp,
} from './expr-rules.ts';
import { ErrorList } from './parts.tsx';

export interface ExprEditorProps {
  value: Expr | undefined;
  /** `undefined` when no rule is left. */
  onChange(value: Expr | undefined): void;
  /** The record type whose fields the rules name; the nearest `typeId` above when absent. */
  typeId?: string | undefined;
  label?: string | undefined;
  errors?: readonly string[];
  /** Ids of fields that are not offered. Keep it the same object while its content is. */
  omit?: ReadonlySet<string> | undefined;
}

const EMPTY: RuleGroupType = { combinator: 'and', rules: [] };

/** The library names its controls with a `title` alone, which not every screen reader reads. */
function Named({ title, children }: { title: string | undefined; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="contents">
      <span className="sr-only">{title}</span>
      {children}
    </label>
  );
}
const NamedSelector = (props: ValueSelectorProps) => (
  <Named title={props.title}>
    <ValueSelector {...props} />
  </Named>
);
const NamedValue = (props: ValueEditorProps) => (
  <Named title={props.title}>
    <ValueEditor {...props} />
  </Named>
);
/** The text of a button that shows a cross: its name is what it does, not the sign. */
const remove = (title: string) => ({
  label: (
    <>
      <span aria-hidden="true">×</span>
      <span className="sr-only">{title}</span>
    </>
  ),
  title,
});
const CONTROLS = {
  combinatorSelector: NamedSelector,
  fieldSelector: NamedSelector,
  operatorSelector: NamedSelector,
  valueEditor: NamedValue,
};

function inputTypeOf(type: string): string {
  return type === 'number'
    ? 'number'
    : type === 'date'
      ? 'date'
      : type === 'dateTime'
        ? 'datetime-local'
        : 'text';
}

export function ExprEditor({ value, onChange, typeId, label, errors = [], omit }: ExprEditorProps) {
  const { t, i18n } = useTranslation('builder');
  const { t: tr } = useTranslation('records');
  const lang = i18n.language;
  const { recordTypes } = useLookups();
  const scope = useTypeScope();
  const found = recordTypes.find((r) => r.id === (typeId ?? scope));
  const type = useMemo(
    () => found && { ...found, fields: found.fields.filter((f) => !omit?.has(f.id)) },
    [found, omit],
  );

  const ruleFields: RuleField[] = useMemo(
    () =>
      (type?.fields ?? []).map((f) => ({
        id: f.id,
        type: f.type,
        ...(f.options ? { options: f.options.map((o) => o.id) } : {}),
      })),
    [type],
  );
  const qbFields: Field[] = useMemo(
    () =>
      (type?.fields ?? []).map((f) => {
        const options = (f.options ?? []).map((o) => ({
          name: o.id,
          value: o.id,
          label: o.label ? pickText(o.label, lang) || o.id : o.id,
        }));
        const operators = operatorsOf(f.type).map((op: RuleOp) => ({
          name: op,
          value: op,
          label: tr(`list.op.${op}`),
          ...(op === 'empty' || op === 'notEmpty' ? { arity: 'unary' as const } : {}),
        }));
        const base = { name: f.id, value: f.id, label: pickText(f.name, lang) || f.id, operators };
        if (f.type === 'boolean')
          return { ...base, valueEditorType: 'checkbox', defaultValue: false };
        if (f.type === 'choice') return { ...base, valueEditorType: 'select', values: options };
        if (f.type === 'multiChoice')
          return { ...base, valueEditorType: 'multiselect', values: options };
        return { ...base, inputType: inputTypeOf(f.type) };
      }),
    [type, lang, tr],
  );

  // What the editor last handed on: a value that equals it is the editor's own echo.
  const sent = useRef<string | undefined>(JSON.stringify(value));
  const [query, setQuery] = useState<RuleGroupType>(
    () => (exprToQuery(value, ruleFields) as RuleGroupType | null) ?? EMPTY,
  );
  const [json, setJson] = useState(() => (value ? JSON.stringify(value, null, 2) : ''));
  const [jsonError, setJsonError] = useState<string | undefined>();
  // JSON mode is decided when a value arrives from outside, not while the user types in it.
  const [asJson, setAsJson] = useState(
    () => value !== undefined && exprToQuery(value, ruleFields) === null,
  );

  // A value that did not come from this editor (a reset, another record type) replaces the rules.
  const seenFields = useRef(ruleFields);
  useEffect(() => {
    const key = JSON.stringify(value);
    const fieldsChanged = seenFields.current !== ruleFields;
    seenFields.current = ruleFields;
    if (key === sent.current && !fieldsChanged) return;
    sent.current = key;
    const shown = exprToQuery(value, ruleFields) as RuleGroupType | null;
    setAsJson(value !== undefined && shown === null);
    setQuery(shown ?? EMPTY);
    setJson(value ? JSON.stringify(value, null, 2) : '');
  }, [value, ruleFields]);

  const emit = (next: Expr | undefined) => {
    sent.current = JSON.stringify(next);
    onChange(next);
  };

  const translations = useMemo(
    () => ({
      addRule: { label: tr('list.editor.addRule'), title: tr('list.editor.addRule') },
      addGroup: { label: tr('list.editor.addGroup'), title: tr('list.editor.addGroup') },
      removeRule: remove(tr('list.editor.removeRule')),
      removeGroup: remove(tr('list.editor.removeGroup')),
      fields: { title: tr('list.editor.fields') },
      operators: { title: tr('list.editor.operators') },
      value: { title: tr('list.editor.value') },
      combinators: { title: tr('list.editor.combinators') },
      notToggle: { label: tr('list.editor.not'), title: tr('list.editor.not') },
    }),
    [tr],
  );
  const combinators = useMemo(
    () => [
      { name: 'and', value: 'and', label: tr('list.editor.and') },
      { name: 'or', value: 'or', label: tr('list.editor.or') },
    ],
    [tr],
  );

  return (
    <fieldset
      data-slot="expr-editor"
      aria-label={label}
      className="m-0 min-w-0 flex flex-col gap-2 rounded-md border p-2 text-sm"
    >
      {asJson ? (
        <>
          <p data-slot="expr-json-notice" className="text-muted-foreground">
            {t('forms.expr.asJson')}
          </p>
          <Textarea
            aria-label={t('forms.expr.json')}
            value={json}
            className="font-mono"
            onChange={(e) => {
              setJson(e.target.value);
              if (e.target.value.trim() === '') {
                setJsonError(undefined);
                emit(undefined);
                return;
              }
              const parsed = parseExprText(e.target.value);
              if ('error' in parsed) {
                setJsonError(parsed.error);
              } else {
                setJsonError(undefined);
                emit(parsed.expr);
              }
            }}
          />
          {jsonError ? <ErrorList errors={[jsonError]} /> : null}
        </>
      ) : (
        <QueryBuilder
          fields={qbFields}
          query={query}
          onQueryChange={(q) => {
            setQuery(q);
            const next = queryToExpr(q as Group, ruleFields);
            if (JSON.stringify(next) !== sent.current) emit(next);
          }}
          combinators={combinators}
          translations={translations}
          controlElements={CONTROLS}
        />
      )}
      <ErrorList errors={errors} />
    </fieldset>
  );
}
