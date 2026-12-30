// The expression editor: `react-querybuilder` over the fields of a record type, producing an
// expression of `@erp/records/expr`. An expression the rule editor cannot show faithfully (a page
// variable, say) is kept as it is and offered as JSON, never rewritten.
import { useTranslation } from '@erp/i18n';
import type { Expr } from '@erp/records/expr';
import { Textarea } from '@erp/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RuleGroupType } from 'react-querybuilder';
import { ConditionLines, LineOptions } from '../condition/ConditionLines.tsx';
import { linesIn } from '../condition/model.ts';
import type { ConditionField, Lines } from '../condition/types.ts';
import { useLookups, useTypeScope } from './context.tsx';
import {
  exprToQuery,
  type Group,
  literalOf,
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
  /** Ids of fields that are not offered. Keep it the same object while its content is. */
  omit?: ReadonlySet<string> | undefined;
}

const EMPTY: RuleGroupType = { combinator: 'and', rules: [] };

/** A line that has held a value: an amount emptied again is still one the person began. */
type Line = Group['rules'][number] & { begun?: boolean };

const marked = (group: Group): Group => ({
  ...group,
  rules: group.rules.map((r: Line) => {
    if ('rules' in r) return marked(r);
    return r.value === undefined || r.value === '' ? r : { ...r, begun: true };
  }),
});

/**
 * Whether a line compares with an amount that cannot be read, for want of a currency or otherwise.
 * Nothing is handed on then: an expression without the line would give more than the person means.
 */
const amountOpen = (group: Group, fields: readonly RuleField[], lang: string): boolean =>
  group.rules.some((r: Line) => {
    if ('rules' in r) return amountOpen(r, fields, lang);
    const field = fields.find((f) => f.id === r.field);
    if (field?.type !== 'money' || r.operator === 'empty' || r.operator === 'notEmpty')
      return false;
    return r.begun === true && literalOf(field, r.value, lang) === undefined;
  });

/** The lines of a stored expression; `null` when they cannot show it. */
const linesOf = (value: Expr | undefined, fields: readonly RuleField[], lang: string) => {
  const group = exprToQuery(value, fields, lang);
  return group && (marked(group) as RuleGroupType);
};

/** A filter offers what its own conversion reads; a new yes or no stands at "no", as before. */
const LINE_OPTIONS = { operators: operatorsOf, booleanDefault: false };

export function ExprEditor({ value, onChange, typeId, label, errors = [], omit }: ExprEditorProps) {
  const { t, i18n } = useTranslation('builder');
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
  const conditionFields: ConditionField[] = useMemo(() => [...(type?.fields ?? [])], [type]);

  // What the editor last handed on: a value that equals it is the editor's own echo.
  const sent = useRef<string | undefined>(JSON.stringify(value));
  const [query, setQuery] = useState<RuleGroupType>(
    () => linesOf(value, ruleFields, lang) ?? EMPTY,
  );
  const [json, setJson] = useState(() => (value ? JSON.stringify(value, null, 2) : ''));
  const [jsonError, setJsonError] = useState<string | undefined>();
  // JSON mode is decided when a value arrives from outside, not while the user types in it.
  const [asJson, setAsJson] = useState(
    () => value !== undefined && exprToQuery(value, ruleFields, lang) === null,
  );

  // A value that did not come from this editor (a reset, another record type) replaces the rules.
  const seenFields = useRef(ruleFields);
  const seenLang = useRef(lang);
  useEffect(() => {
    const key = JSON.stringify(value);
    const fieldsChanged = seenFields.current !== ruleFields;
    const before = seenLang.current;
    seenFields.current = ruleFields;
    seenLang.current = lang;
    if (key !== sent.current || fieldsChanged) {
      sent.current = key;
      const shown = linesOf(value, ruleFields, lang);
      setAsJson(value !== undefined && shown === null);
      setQuery(shown ?? EMPTY);
      setJson(value ? JSON.stringify(value, null, 2) : '');
      return;
    }
    // Another language: the amounts are written with its decimal sign. What was typed and is not
    // handed on yet stays as it is; an amount that can be read now is handed on.
    if (before === lang || asJson) return;
    take(linesIn(query as unknown as Lines, conditionFields, before, lang));
  }, [value, ruleFields, lang]);

  const waits = !asJson && amountOpen(query as unknown as Group, ruleFields, lang);

  const emit = (next: Expr | undefined) => {
    sent.current = JSON.stringify(next);
    onChange(next);
  };

  /** Shows the lines, and hands on what they stand for unless an amount in them waits. */
  const take = (lines: Lines) => {
    const group = marked(lines as Group);
    setQuery(group as RuleGroupType);
    if (amountOpen(group, ruleFields, lang)) return;
    const next = queryToExpr(group, ruleFields, lang);
    if (JSON.stringify(next) !== sent.current) emit(next);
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
            onLines={take}
          />
        </LineOptions.Provider>
      )}
      <ErrorList errors={waits ? [...errors, t('forms.amountWaits')] : errors} />
    </fieldset>
  );
}
