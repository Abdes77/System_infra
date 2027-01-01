// The values a step writes into a record: rows of a field and its formula. Fields the record store
// gives a value by itself (computed, numbered) are not offered. A field that is gone stays with
// its value until the person removes the row, and so does one the person may not see, unnamed.
import type { LiveObject } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { type Formula, WORKFLOW_LIMITS } from '@erp/workflow';
import { useEffect, useRef, useState } from 'react';
import { useBuilder } from '../../context.tsx';
import { ErrorList } from '../../forms/parts.tsx';
import { FieldPicker } from '../../forms/pickers.tsx';
import { FormulaInput, type FormulaInputProps } from '../inputs/FormulaInput.tsx';
import { useOffered } from '../inputs/offered.tsx';
import { issueText } from '../issue-text.ts';
import { useIssues } from '../use-workflow-check.ts';

/** The most fields one step sets (`VALUES_MAX` of the format, which the package keeps inside). */
const VALUES_MAX = 200;

type FieldObject = LiveObject<'field'>;
export type Values = Record<string, Formula>;

/** Every field of the draft, and those of one record type by their order. */
export function useFields() {
  const { store } = useBuilder();
  const all = store.objects.filter((o): o is FieldObject => o.kind === 'field');
  return {
    byId: new Map(all.map((f) => [f.id, f])),
    of: (typeId: string) =>
      all.filter((f) => f.body.typeId === typeId).sort((a, b) => a.body.order - b.body.order),
  };
}

/** Whether a step can set the field: the store drops what is sent for a computed or numbered one. */
const writable = (f: FieldObject) => !f.body.computed && !f.body.autoNumber;

/** Whether a new record must be given the field by the step: nothing else would give it. */
const needed = (f: FieldObject) =>
  f.body.required === true && writable(f) && !f.body.defaultValue && !f.body.orgUnitDefault;

/** A formula of a step, with its limit said at the field. */
export function StepFormula(props: FormulaInputProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const max = WORKFLOW_LIMITS.formulaChars;
  const words = t('steps.formulaFull', { max: new Intl.NumberFormat(i18n.language).format(max) });
  // The text area takes no more; a longer text can only have been loaded.
  const over = [...props.value].length > max;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <FormulaInput {...props} />
      {over ? <ErrorList errors={[words]} /> : null}
      {!over && props.value.length >= max ? (
        <p data-slot="formula-full" role="status" className="m-0 text-sm text-muted-foreground">
          {words}
        </p>
      ) : null}
    </div>
  );
}

export interface ValuesEditorProps {
  /** The type of the record written to; absent while it is not known. */
  typeId: string | undefined;
  value: Values;
  onChange(value: Values): void;
  /** The place of a field's formula in the body. */
  pathOf(fieldId: string): string;
  /** The step it is in: which names its formulas may use. */
  stepId: string;
  /** A record is created: the fields it needs and lacks are named. */
  creating?: boolean;
}

export function ValuesEditor(props: ValuesEditorProps) {
  const { typeId, value, onChange, pathOf, stepId, creating = false } = props;
  const { t, i18n } = useTranslation('workflowEditor');
  const fields = useFields();
  const { objects, waiting, unnamed } = useOffered();
  const root = useRef<HTMLFieldSetElement>(null);
  /** The row the focus goes to after one was removed. */
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const whole = useIssues(pathOf('').replace(/\.$/, ''));

  const entries = Object.entries(value);
  const own = typeId ? fields.of(typeId) : [];
  const shown = new Set(objects.map((o) => o.id));
  const free = own.find((f) => shown.has(f.id) && writable(f) && !Object.hasOwn(value, f.id));
  const full = entries.length >= VALUES_MAX;
  const canAdd = free !== undefined && !full;
  const excluded = [...Object.keys(value), ...own.filter((f) => !writable(f)).map((f) => f.id)];
  const nameOf = (f: FieldObject) =>
    shown.has(f.id) ? text(f.body.name, i18n.language) || f.key : unnamed;
  const missing = new Set(
    creating && !waiting
      ? own.filter((f) => needed(f) && !value[f.id]?.formula.trim()).map(nameOf)
      : [],
  );
  const max = new Intl.NumberFormat(i18n.language).format(VALUES_MAX);

  useEffect(() => {
    if (focusRow === null) return;
    const rows = root.current?.querySelectorAll<HTMLElement>('[data-slot="value-row"]') ?? [];
    const row = rows[Math.min(focusRow, rows.length - 1)];
    const target = row
      ? row.querySelector<HTMLElement>('select, button')
      : root.current?.querySelector<HTMLElement>('[data-slot="value-add"]');
    target?.focus();
    setFocusRow(null);
  }, [focusRow]);

  const rebuild = (next: [string, Formula][]) => onChange(Object.fromEntries(next));

  return (
    <fieldset
      ref={root}
      data-slot="values-editor"
      className="m-0 flex min-w-0 flex-col gap-3 rounded-md border p-3"
    >
      <legend className="px-1 text-sm font-semibold">{t('steps.values.title')}</legend>
      {entries.map(([fieldId, formula], i) => {
        const field = fields.byId.get(fieldId);
        const known = field !== undefined && (!typeId || field.body.typeId === typeId);
        const name = known ? nameOf(field) : t('steps.values.unknownField');
        return (
          // The place is the key: choosing another field keeps the row and the focus in it.
          <div key={i} data-slot="value-row" data-field={fieldId} className="flex flex-col gap-1.5">
            {typeId ? (
              <FieldPicker
                typeId={typeId}
                value={fieldId}
                label={t('steps.values.field', { n: i + 1 })}
                exclude={excluded}
                onChange={(next) => {
                  if (next && !Object.hasOwn(value, next)) {
                    rebuild(entries.map((e, j) => (j === i ? [next, e[1]] : e)));
                  }
                }}
              />
            ) : (
              <p className="m-0 text-sm font-semibold">{name}</p>
            )}
            {known && !writable(field) ? (
              <p data-slot="value-unused" className="m-0 text-sm text-destructive">
                {t('steps.values.unwritable', { field: name })}
              </p>
            ) : null}
            <StepFormula
              label={t('steps.values.value', { field: name })}
              value={formula.formula}
              path={pathOf(fieldId)}
              stepId={stepId}
              onChange={(written) =>
                rebuild(
                  entries.map((e, j) => (j === i ? [fieldId, { ...e[1], formula: written }] : e)),
                )
              }
            />
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-slot="value-remove"
                aria-label={t('steps.values.remove', { field: name })}
                onClick={() => {
                  rebuild(entries.filter((_, j) => j !== i));
                  setFocusRow(i);
                }}
              >
                {t('steps.values.removeShort')}
              </Button>
            </div>
          </div>
        );
      })}
      {typeId ? null : (
        <p data-slot="values-no-type" className="m-0 text-sm text-muted-foreground">
          {t('steps.values.noType')}
        </p>
      )}
      <ErrorList errors={[...new Set(whole.map((issue) => issueText(t, issue)))]} />
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-slot="value-add"
          aria-disabled={!canAdd || undefined}
          onClick={() => {
            if (canAdd) onChange({ ...value, [free.id]: { formula: '' } });
          }}
        >
          {t('steps.values.add')}
        </Button>
      </div>
      {full ? (
        <p data-slot="values-full" role="status" className="m-0 text-sm text-muted-foreground">
          {t('steps.values.full', { max })}
        </p>
      ) : null}
      {missing.size > 0 ? (
        <p data-slot="values-missing" className="m-0 text-sm text-muted-foreground">
          {t('steps.values.missing', {
            fields: new Intl.ListFormat(i18n.language).format(missing),
          })}
        </p>
      ) : null}
    </fieldset>
  );
}

/**
 * A change that gives the step a record of another type. When the step holds values of fields the
 * new type lacks, it is asked first; `apply` gets the values that stay.
 */
export function useTypeChange(value: Values) {
  const { t } = useTranslation('workflowEditor');
  const fields = useFields();
  const [asked, setAsked] = useState<{ kept: Values; apply(values: Values): void } | null>(null);
  const opener = useRef<HTMLElement | null>(null);

  function change(
    from: string | undefined,
    to: string | undefined,
    apply: (values: Values) => void,
  ) {
    if (!to || to === from) return apply(value);
    const kept = Object.fromEntries(
      Object.entries(value).filter(([id]) => fields.byId.get(id)?.body.typeId === to),
    );
    if (Object.keys(kept).length === Object.keys(value).length) return apply(value);
    opener.current = document.activeElement as HTMLElement | null;
    setAsked({ kept, apply });
  }

  const count = asked ? Object.keys(value).length - Object.keys(asked.kept).length : 0;
  const dialog = asked ? (
    <Dialog open onOpenChange={(open) => !open && setAsked(null)}>
      <DialogContent
        closeLabel={t('editor.close')}
        data-slot="type-change"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          opener.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('steps.values.dropTitle')}</DialogTitle>
          <DialogDescription>{t('steps.values.dropText', { count })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setAsked(null)}>
            {t('steps.values.dropKeep')}
          </Button>
          <Button
            type="button"
            data-slot="type-change-confirm"
            onClick={() => {
              asked.apply(asked.kept);
              setAsked(null);
            }}
          >
            {t('steps.values.dropConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ) : null;

  return { change, dialog };
}
