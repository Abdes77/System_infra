// The condition editor of roles, workflows and rules
// (autobuild/steps/TUI02-CONDITION.md, "Components"). Three views: the lines, a condition kept
// as it is (words), and the text. It never hands on a part of a condition: what is not finished is
// `incomplete`, and a `ConditionChange` of that status has no expression.
import { useTranslation } from '@erp/i18n';
import { type Expr, parseExpr } from '@erp/records/expr';
import { FIELD_TYPES } from '@erp/records/model';
import { Button, Textarea } from '@erp/ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ErrorList } from '../forms/parts.tsx';
import { ConditionLines, LineOptions, wordsOfLines } from './ConditionLines.tsx';
import { ConditionWords, ReachAll, WordsVariables } from './ConditionWords.tsx';
import { fromLines, linesIn, toLines } from './model.ts';
import type {
  ConditionChange,
  ConditionField,
  ConditionLookups,
  ConditionNames,
  ConditionVariable,
  Lines,
  WordsNode,
} from './types.ts';
import { treeOf } from './words.ts';

export interface ConditionEditorProps {
  value: Expr | undefined;
  onChange(change: ConditionChange): void;
  fields: readonly ConditionField[];
  variables?: readonly ConditionVariable[] | undefined; // default: none
  lookups?: ConditionLookups | undefined; // default: {}
  /** Throws for what the caller's server refuses; default `parseExpr`. */
  check?(raw: unknown): void;
  names: ConditionNames;
  label: string;
  readOnly?: boolean | undefined; // words only
  errors?: readonly string[] | undefined;
  /** The caller says itself whom the condition reaches every record for. */
  noReachAll?: boolean | undefined;
}

type View =
  | { kind: 'lines'; lines: Lines }
  | { kind: 'kept' }
  | { kind: 'text'; text: string; expr: Expr | undefined; reason: string | undefined };

const NONE: readonly ConditionVariable[] = [];
const keyOf = (value: Expr | undefined): string => JSON.stringify(value) ?? '';
const keyOfChange = (c: ConditionChange): string =>
  c.status === 'complete' ? keyOf(c.value) : c.status;
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function ConditionEditor({
  value,
  onChange,
  fields,
  variables = NONE,
  lookups,
  check = parseExpr,
  names,
  label,
  readOnly = false,
  errors = [],
  noReachAll = false,
}: ConditionEditorProps) {
  const { t, i18n } = useTranslation('builder');
  const lang = i18n.language;
  const legend = useId();
  const refused = useId();
  const failed = useId();
  const lineOptions = useMemo(() => ({ names }), [names]);

  const load = (): View => {
    const lines = toLines(value, fields, variables, lang);
    return lines ? { kind: 'lines', lines } : { kind: 'kept' };
  };
  const [view, setView] = useState<View>(load);

  // A view is chosen when a value arrives from outside, never while the person types. The fields
  // and variables count by what they are, not by the identity of the arrays.
  const shape = JSON.stringify([
    fields.map((f) => [f.id, f.type, f.options?.map((o) => o.id)]),
    variables.map((v) => v.name),
  ]);
  const key = keyOf(value);
  const seen = useRef({ key, shape, lang });
  const sent = useRef(key);
  useEffect(() => {
    const before = seen.current;
    seen.current = { key, shape, lang };
    if (before.shape !== shape || (before.key !== key && key !== sent.current)) {
      sent.current = key;
      setView(load());
      return;
    }
    if (before.lang === lang || view.kind !== 'lines') return;
    // Another language: the amounts are written with its decimal sign. A text that stays as it was
    // typed may be readable now, or no longer; the caller hears of that.
    const lines = linesIn(view.lines, fields, before.lang, lang);
    if (lines !== view.lines) setView({ kind: 'lines', lines });
    const { change } = read(lines);
    const was = fromLines(view.lines, fields, variables, before.lang);
    if (keyOfChange(change) !== keyOfChange(was)) emit(change);
  }, [key, shape, lang]);

  const refusal = (expr: Expr): string | undefined => {
    try {
      check(expr);
      return undefined;
    } catch (e) {
      return reasonOf(e);
    }
  };
  const emit = (change: ConditionChange) => {
    if (change.status === 'complete') sent.current = keyOf(change.value);
    if (change.status === 'empty') sent.current = keyOf(undefined);
    onChange(change);
  };

  /** What the lines stand for, and why the caller's check refuses it. */
  const read = (lines: Lines): { change: ConditionChange; reason?: string | undefined } => {
    const change = fromLines(lines, fields, variables, lang);
    if (change.status !== 'complete') return { change };
    const reason = refusal(change.value);
    return reason === undefined
      ? { change }
      : { change: { status: 'incomplete', open: 1 }, reason };
  };
  const setLines = (lines: Lines) => {
    setView({ kind: 'lines', lines });
    emit(read(lines).change);
  };

  const setText = (text: string) => {
    let reason: string | undefined;
    let change: ConditionChange = { status: 'empty' };
    if (text.trim() !== '') {
      let raw: unknown;
      try {
        raw = JSON.parse(text);
      } catch (e) {
        reason = reasonOf(e);
      }
      reason ??= refusal(raw as Expr);
      change =
        reason === undefined
          ? { status: 'complete', value: raw as Expr }
          : { status: 'incomplete', open: 1 };
    }
    const expr = change.status === 'complete' ? change.value : undefined;
    setView({ kind: 'text', text, expr, reason });
    emit(change);
  };

  // "Replace" takes the buttons away: the focus goes into the new line.
  const box = useRef<HTMLFieldSetElement>(null);
  const focusLine = useRef(false);
  useEffect(() => {
    if (!focusLine.current || view.kind !== 'lines') return;
    focusLine.current = false;
    box.current?.querySelector<HTMLElement>('.rule select')?.focus();
  }, [view]);
  const replace = () => {
    const field = fields.find((f) => FIELD_TYPES[f.type].ops.length > 0);
    focusLine.current = true;
    setLines({
      combinator: 'and',
      rules: field
        ? [{ field: field.id, operator: FIELD_TYPES[field.type].ops[0] as string, value: '' }]
        : [],
    });
  };

  const words = (
    <WordsVariables.Provider value={variables}>
      <ConditionWords node={treeOf(value)} names={names} noReachAll={noReachAll} />
    </WordsVariables.Provider>
  );

  /** The note about people the condition reaches every record for. */
  const reach = (node: WordsNode) =>
    noReachAll ? null : <ReachAll node={node} variables={variables} />;

  let body: React.ReactNode;
  if (readOnly) {
    body =
      value === undefined ? <p className="text-muted-foreground">{t('condition.none')}</p> : words;
  } else if (view.kind === 'kept') {
    body = (
      <div data-slot="condition-kept" className="flex flex-col gap-3">
        {words}
        <p className="text-muted-foreground">{t('condition.kept')}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setView({
                kind: 'text',
                text: JSON.stringify(value, null, 2),
                expr: value,
                reason: undefined,
              })
            }
          >
            {t('condition.editText')}
          </Button>
          <Button type="button" variant="outline" onClick={replace}>
            {t('condition.replace')}
          </Button>
        </div>
      </div>
    );
  } else if (view.kind === 'text') {
    body = (
      <>
        <Textarea
          aria-label={t('condition.text')}
          aria-invalid={view.reason !== undefined}
          aria-describedby={view.reason !== undefined ? refused : undefined}
          autoFocus
          className="font-mono"
          value={view.text}
          onChange={(e) => setText(e.target.value)}
        />
        {view.reason !== undefined ? (
          <ErrorList id={refused} errors={[t('condition.refused', { reason: view.reason })]} />
        ) : null}
        {view.expr !== undefined ? reach(treeOf(view.expr)) : null}
      </>
    );
  } else {
    const { change, reason } = read(view.lines);
    body = (
      <>
        <LineOptions.Provider value={lineOptions}>
          <ConditionLines
            lines={view.lines}
            onLines={setLines}
            fields={fields}
            variables={variables}
            lookups={lookups}
            label=""
          />
        </LineOptions.Provider>
        <p role="status" data-slot="condition-open" className="text-muted-foreground">
          {change.status === 'incomplete' && reason === undefined
            ? t('condition.open', { count: change.open })
            : ''}
        </p>
        {reason !== undefined ? <ErrorList errors={[t('condition.refused', { reason })]} /> : null}
        {reach(wordsOfLines(view.lines))}
      </>
    );
  }

  return (
    <fieldset
      ref={box}
      data-slot="condition-editor"
      aria-labelledby={legend}
      aria-describedby={errors.length > 0 ? failed : undefined}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0 text-sm"
    >
      <legend id={legend} className="mb-2 p-0 text-sm font-semibold">
        {label}
      </legend>
      {body}
      <ErrorList id={failed} errors={errors} />
    </fieldset>
  );
}
