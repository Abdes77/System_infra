// The rules of a record type (QU05.30): a record is saved only when the formula of every rule is
// true. Who has no formula tools sees the rules and cannot change them.

import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@erp/ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { LazyFormulaEditor } from '../formulas/LazyFormulaEditor.tsx';
import { formulaNames } from '../formulas/names.ts';
import { useShownTypes } from '../formulas/shown.ts';
import { type FormulaTools, useFormulaTools } from '../formulas/tools.tsx';
import { type RuleDraft, rebasedRule, TEXT_MAX, type TypeView, textValid } from './model.ts';
import { useRebased } from './useRebased.ts';

export const RULES_MAX = 50;

type Rule = NonNullable<TypeView['body']['rules']>[number];

/** The draft issues that are about a formula; they are told at their field or record type. */
const FORMULA_PROBLEMS = [
  'invalid_formula',
  'formula_type',
  'formula_cycle',
  'too_many_formulas',
  'needs_index',
  'invalid_setting',
] as const;

/** The formula problems of the draft at one object, in words. */
export function useFormulaProblems(): (objectId: string) => string[] {
  const { t } = useTranslation('builder');
  const { store } = useBuilder();
  return (objectId) => {
    const at = (store.state?.issues ?? []).filter((i) => i.path === `objects.${objectId}`);
    return FORMULA_PROBLEMS.filter((code) => at.some((i) => i.code === code)).map((code) =>
      t(`data.formulaIssue.${code}`),
    );
  };
}

export function RulesEditor({ type }: { type: TypeView }) {
  const { t, i18n } = useTranslation('builder');
  const { store } = useBuilder();
  const tools = useFormulaTools();
  const problems = useFormulaProblems()(type.id);
  const headingId = useId();
  /** The rule in the form: its id, `new`, or none. */
  const [form, setForm] = useState<string | null>(null);
  const [removing, setRemoving] = useState<{ id: string; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [toAdd, setToAdd] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  /** The button that opened the form or the dialog; null once its work is done. */
  const opener = useRef<HTMLElement | null>(null);
  const rules = type.body.rules ?? [];
  const full = rules.length >= RULES_MAX;
  const locked = busy || store.saving;

  // After Save or Remove the focus goes to the Add button; when the list is full that button is
  // disabled and the heading takes it.
  useEffect(() => {
    if (!toAdd) return;
    setToAdd(false);
    (add.current?.disabled ? heading.current : add.current)?.focus();
  }, [toAdd]);

  if (!tools && rules.length === 0 && problems.length === 0) return null;

  async function write(next: Rule[]): Promise<boolean> {
    const { rules: _old, ...body } = type.body;
    setBusy(true);
    try {
      return await store.applyOps([
        { op: 'update', id: type.id, body: next.length ? { ...body, rules: next } : body },
      ]);
    } finally {
      setBusy(false);
    }
  }

  const fieldName = (fieldId: string | undefined) => {
    if (fieldId === undefined) return t('data.rules.wholeRecord');
    const field = type.fields.find((f) => f.id === fieldId);
    return field
      ? text(field.body.name, i18n.language) || field.key
      : t('forms.unknownOption', { id: fieldId });
  };
  const open = (id: string, button: HTMLElement) => {
    opener.current = button;
    setForm(id);
  };

  return (
    <section
      data-slot="rules-editor"
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-2 border-t pt-3"
    >
      <h3 id={headingId} ref={heading} tabIndex={-1} className="m-0 text-base font-medium">
        {t('data.rules.title')}
      </h3>
      <p className="m-0 text-xs text-muted-foreground">{t('data.rules.hint')}</p>
      <ErrorList errors={problems} />
      {rules.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('data.rules.none')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {rules.map((rule, at) => (
            <li
              key={rule.id}
              data-slot="rule"
              className="flex min-w-0 flex-col gap-1 rounded-md border p-3 text-sm"
            >
              <span className="font-medium break-words">{text(rule.message, i18n.language)}</span>
              <code dir="ltr" className="block text-start break-all whitespace-pre-wrap">
                {rule.check}
              </code>
              <span className="text-muted-foreground">{fieldName(rule.fieldId)}</span>
              {tools ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={t('data.rules.edit', { n: at + 1 })}
                    aria-expanded={form === rule.id}
                    onClick={(e) => open(rule.id, e.currentTarget)}
                  >
                    {t('data.field.editShort')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={t('data.rules.remove', { n: at + 1 })}
                    disabled={locked}
                    onClick={(e) => {
                      opener.current = e.currentTarget;
                      setRemoving({ id: rule.id, n: at + 1 });
                    }}
                  >
                    {t('forms.removeShort')}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {tools ? (
        <>
          <Button
            ref={add}
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            aria-expanded={form === 'new'}
            disabled={full}
            onClick={(e) => open('new', e.currentTarget)}
          >
            {t('data.rules.add')}
          </Button>
          {full ? (
            <p className="m-0 text-xs text-muted-foreground">{t('data.rules.full')}</p>
          ) : null}
          {form !== null ? (
            <RuleForm
              key={form}
              type={type}
              tools={tools}
              initial={rules.find((r) => r.id === form)}
              n={rules.findIndex((r) => r.id === form) + 1}
              // A rule somebody else removed meanwhile is added again, if there is room.
              locked={locked || (full && !rules.some((r) => r.id === form))}
              onCancel={() => {
                setForm(null);
                // The rule, and its button with it, may have been removed by somebody else.
                if (opener.current?.isConnected) opener.current.focus();
                else setToAdd(true);
              }}
              onSave={async (rule) => {
                const next = rules.some((r) => r.id === rule.id)
                  ? rules.map((r) => (r.id === rule.id ? rule : r))
                  : [...rules, rule];
                // A refused write keeps the form and what was typed.
                if (next.length > RULES_MAX || !(await write(next))) return;
                setForm(null);
                setToAdd(true);
              }}
            />
          ) : null}
        </>
      ) : null}
      <Dialog open={removing !== null} onOpenChange={(on) => (on ? null : setRemoving(null))}>
        {removing ? (
          <DialogContent
            showCloseButton={false}
            data-slot="rule-remove"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (opener.current) opener.current.focus();
              else setToAdd(true);
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('data.rules.remove', { n: removing.n })}</DialogTitle>
              <DialogDescription>{t('data.rules.confirmRemove')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
                {t('data.cancel')}
              </Button>
              <Button
                type="button"
                disabled={locked}
                onClick={async () => {
                  if (await write(rules.filter((r) => r.id !== removing.id))) {
                    if (form === removing.id) setForm(null);
                    opener.current = null;
                  }
                  setRemoving(null);
                }}
              >
                {t('forms.removeShort')}
              </Button>
            </DialogFooter>
          </DialogContent>
        ) : null}
      </Dialog>
    </section>
  );
}

function RuleForm({
  type,
  tools,
  initial,
  n,
  locked,
  onSave,
  onCancel,
}: {
  type: TypeView;
  tools: FormulaTools;
  initial: Rule | undefined;
  /** The place of the rule in the list, from 1; 0 for a new one. */
  n: number;
  locked: boolean;
  onSave(rule: Rule): void;
  onCancel(): void;
}) {
  const { t, i18n } = useTranslation(['builder', 'records']);
  const id = useId();
  // `initial` is always the newest state of the rule; the draft stays when somebody removed it.
  const [{ check, message, fieldId }, set] = useRebased<RuleDraft>(
    initial && { check: initial.check, message: initial.message, fieldId: initial.fieldId ?? '' },
    () => ({ check: '', message: { en: '' }, fieldId: '' }),
    rebasedRule,
  );
  /** Whether the present text of the formula was checked and found correct. */
  const [ok, setOk] = useState(false);
  // The form stands under the list, which can be long: it takes the focus, and so comes into view.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const messageErrors = Object.values(message).some((v) => v.length > TEXT_MAX)
    ? [t('theme.tooLong', { max: TEXT_MAX })]
    : [];
  const types = useShownTypes(type.id, true);
  // The field the rule names already stays among them, whoever may see it.
  const shown = new Set(types?.find((x) => x.id === type.id)?.fields.map((f) => f.id));
  const fields = type.fields.filter((f) => shown.has(f.id) || f.id === fieldId);
  const names = useMemo(
    () =>
      formulaNames(types ?? [], type.id, {
        cross: true,
        lang: i18n.language,
        systemLabel: (field) => t(`records:list.system.${field}`),
      }),
    [types, type.id, i18n.language, t],
  );
  return (
    <div data-slot="rule-form" className="flex min-w-0 flex-col gap-3 rounded-md border p-3">
      <h4 ref={heading} tabIndex={-1} className="m-0 text-sm font-medium">
        {n > 0 ? t('data.rules.edit', { n }) : t('data.rules.add')}
      </h4>
      <LazyFormulaEditor
        label={t('data.rules.formula')}
        value={check}
        onChange={(value) => set({ check: value })}
        names={names}
        functions={tools.functions}
        check={(formula) => tools.check({ typeId: type.id, formula, purpose: 'rule' })}
        onResult={(result) => setOk(result?.ok === true)}
      />
      <LocalizedTextEditor
        label={t('data.rules.message')}
        value={message}
        onChange={(value) => set({ message: value })}
        errors={messageErrors}
      />
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-field`}>{t('data.rules.field')}</Label>
        <select
          id={`${id}-field`}
          className={selectClass}
          value={fieldId}
          onChange={(e) => set({ fieldId: e.target.value })}
        >
          <option value="">{t('data.rules.wholeRecord')}</option>
          {fields.map((f) => (
            <option key={f.id} value={f.id}>
              {text(f.body.name, i18n.language) || f.key}
            </option>
          ))}
          {/* A field that was removed is still named by the rule until another is chosen. */}
          {fieldId !== '' && !fields.some((f) => f.id === fieldId) ? (
            <option value={fieldId}>{t('forms.unknownOption', { id: fieldId })}</option>
          ) : null}
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!ok || !textValid(message) || locked}
          onClick={() =>
            onSave({
              id: initial?.id ?? newId(),
              check,
              message,
              ...(fieldId === '' ? {} : { fieldId }),
            })
          }
        >
          {t('data.rules.save')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t('data.cancel')}
        </Button>
      </div>
    </div>
  );
}
