// The expression editor: `react-querybuilder` over the fields of a record type, producing an
// expression of `@erp/records/expr`. An expression the rule editor cannot show faithfully (a page
// variable, say) is kept as it is and offered as JSON, never rewritten.
import { useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Textarea } from '@erp/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RuleGroupType } from 'react-querybuilder';
import { ConditionLines, LineOptions } from '../condition/ConditionLines.tsx';
import type { ConditionField, Lines } from '../condition/types.ts';
import { useLookups, useTypeScope } from './context.tsx';
import {
  exprToQuery,
  type Group,
  operatorsOf,
  parseExprText,
  queryToExpr,
  type RuleField,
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
}

const EMPTY: RuleGroupType = { combinator: 'and', rules: [] };

/** A filter offers what its own conversion reads; a new yes or no stands at "no", as before. */
const LINE_OPTIONS = { operators: operatorsOf, booleanDefault: false };

export function ExprEditor({ value, onChange, typeId, label, errors = [] }: ExprEditorProps) {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  const { recordTypes } = useLookups();
  const scope = useTypeScope();
  const type = recordTypes.find((r) => r.id === (typeId ?? scope));

  const ruleFields: RuleField[] = useMemo(
    () =>
      (type?.fields ?? []).map((f) => ({
        id: f.id,
        type: f.type,
        ...(f.options ? { options: f.options.map((o) => o.id) } : {}),
      })),
    [type],
  );
  const conditionFields: ConditionField[] = useMemo(() => [...(type?.fields ?? [])], [type]);

  // What the editor last handed on: a value that equals it is the editor's own echo.
  const sent = useRef<string | undefined>(JSON.stringify(value));
  const [query, setQuery] = useState<RuleGroupType>(
    () => (exprToQuery(value, ruleFields, lang) as RuleGroupType | null) ?? EMPTY,
  );
  const [json, setJson] = useState(() => (value ? JSON.stringify(value, null, 2) : ''));
  const [jsonError, setJsonError] = useState<string | undefined>();
  // JSON mode is decided when a value arrives from outside, not while the user types in it.
  const [asJson, setAsJson] = useState(
    () => value !== undefined && exprToQuery(value, ruleFields, lang) === null,
  );

  // A value that did not come from this editor (a reset, another record type) replaces the rules; so
  // does another language, whose decimal sign the amounts in the rules are then written with.
  const seenFields = useRef(ruleFields);
  const seenLang = useRef(lang);
  useEffect(() => {
    const key = JSON.stringify(value);
    const fieldsChanged = seenFields.current !== ruleFields || seenLang.current !== lang;
    seenFields.current = ruleFields;
    seenLang.current = lang;
    if (key === sent.current && !fieldsChanged) return;
    sent.current = key;
    const shown = exprToQuery(value, ruleFields, lang) as RuleGroupType | null;
    setAsJson(value !== undefined && shown === null);
    setQuery(shown ?? EMPTY);
    setJson(value ? JSON.stringify(value, null, 2) : '');
  }, [value, ruleFields, lang]);

  const emit = (next: Expr | undefined) => {
    sent.current = JSON.stringify(next);
    onChange(next);
  };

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
        <LineOptions.Provider value={LINE_OPTIONS}>
          <ConditionLines
            lines={query as unknown as Lines}
            fields={conditionFields}
            label=""
            onLines={(lines) => {
              setQuery(lines as unknown as RuleGroupType);
              const next = queryToExpr(lines as Group, ruleFields, lang);
              if (JSON.stringify(next) !== sent.current) emit(next);
            }}
          />
        </LineOptions.Provider>
      )}
      <ErrorList errors={errors} />
    </fieldset>
  );
}
