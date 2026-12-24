// The inputs of the AI replies page. Each stands for one key of the form: it shows what is entered,
// why the server refused it, and, after a conflict, that it was kept.
import { useTranslation } from '@erp/i18n';
import { cn, Input, Switch, Textarea } from '@erp/ui';
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import type { PageMe } from '../../../../page-chunk';
import { ActionButton } from '../parts/action-button';
import { type Refusal, useErrorText } from '../parts/error-text';
import { Field } from '../parts/field';
import type { SetupPage } from '../routes';
import type { AiForm, EditedKey, Kept, Value } from './form';

/** What every tab is drawn with: the one form of the page, and the way to change it. */
export interface TabProps {
  me: PageMe;
  /** The setup pages, for a tab that links to one of them. */
  pages: readonly SetupPage[];
  form: AiForm;
  edit: (key: EditedKey, value: Value) => void;
  /** Why the server refused this field as it stands now. */
  refusalOf: (key: EditedKey) => Refusal | undefined;
  /** The same for one input inside a list, by its path (`settings.prices.0.label`). */
  refusalAt: (path: string) => Refusal | undefined;
  /** Every refusal at or below a field. */
  refusalsUnder: (key: EditedKey) => Refusal[];
  /** Opens another tab and gives the focus to what `selector` finds there. */
  openTab: (id: string, selector: string) => void;
  /** The fields a conflict kept as the person entered them. */
  kept: Partial<Record<EditedKey, Kept>>;
  /** The id of the sentence on why nothing can be changed; undefined where it can. */
  readOnlyId: string | undefined;
}

interface FieldProps {
  of: TabProps;
  name: EditedKey;
  label: string;
}

/** The look of a native select beside an input. */
export const SELECT =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 max-md:h-11 md:text-sm';

/** Gives the focus to what `selector` finds, once the change that draws it is on the screen. */
export function useFocusSoon(): (selector: string) => void {
  const [wanted, setWanted] = useState<{ selector: string } | null>(null);
  useLayoutEffect(() => {
    if (wanted !== null) document.querySelector<HTMLElement>(wanted.selector)?.focus();
  }, [wanted]);
  return (selector) => setWanted({ selector });
}

const idsOf = (...ids: (string | undefined)[]) => ids.filter(Boolean).join(' ') || undefined;

export function KeptNote({ of, name }: Pick<FieldProps, 'of' | 'name'>) {
  const { t } = useTranslation('channels');
  const kept = of.kept[name];
  if (kept === undefined) return null;
  return (
    <span data-slot="kept" data-kept={kept} className="block font-semibold text-foreground">
      {t(`ai.kept.${kept}`)}
    </span>
  );
}

/** The words of a refusal under a field that `Field` does not draw. */
function RefusalNote({ id, refusal }: { id: string; refusal: Refusal | undefined }) {
  const errorText = useErrorText();
  return refusal === undefined ? null : (
    <p id={id} role="alert" className="m-0 text-[13px] text-destructive">
      {errorText(refusal.code, refusal.path)}
    </p>
  );
}

/** The refusals of a field or a list that none of its inputs shows. */
export function Rest({
  of,
  name,
  drawn = new Set(),
}: {
  of: TabProps;
  name: EditedKey;
  drawn?: ReadonlySet<string>;
}) {
  const errorText = useErrorText();
  return of
    .refusalsUnder(name)
    .filter(({ path }) => !drawn.has(path ?? ''))
    .map(({ code, path }) => (
      <p key={`${path}-${code}`} role="alert" className="m-0 text-[13px] text-destructive">
        {errorText(code, path)}
      </p>
    ));
}

export type Variable = 'bot_name' | 'business_name';

/** A text, required unless `optional`. `rows` makes it an area; `variables` are offered as buttons that insert them. */
export function TextField({
  of,
  name,
  label,
  help,
  rows,
  variables,
  optional = false,
  maxLength,
}: FieldProps & {
  help: string;
  rows?: number;
  variables?: readonly Variable[];
  optional?: boolean;
  maxLength?: number;
}) {
  const { t } = useTranslation('channels');
  const area = useRef<HTMLTextAreaElement>(null);
  const value = String(of.form.values[name] ?? '');
  // Whether the person has set a caret in the area, and where it goes once an insertion is drawn.
  const visited = useRef(false);
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current === null) return;
    area.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  /** Puts the variable where the caret is, in place of what is selected, or at the end. */
  const insert = (variable: Variable) => {
    const input = area.current;
    if (input === null) return;
    const text = `{{${variable}}}`;
    const start = visited.current ? input.selectionStart : value.length;
    const end = visited.current ? input.selectionEnd : value.length;
    caret.current = start + text.length;
    input.focus();
    of.edit(name, value.slice(0, start) + text + value.slice(end));
  };

  return (
    <div data-setting={name} className="flex flex-col gap-2">
      <Field
        label={label}
        required={!optional}
        refusal={of.refusalOf(name)}
        help={
          <>
            {help}
            <KeptNote of={of} name={name} />
          </>
        }
      >
        {(control) =>
          rows === undefined ? (
            <Input
              {...control}
              autoComplete="off"
              maxLength={maxLength}
              className="max-md:h-11"
              readOnly={of.readOnlyId !== undefined}
              value={value}
              onChange={(event) => of.edit(name, event.target.value)}
            />
          ) : (
            <Textarea
              {...control}
              ref={area}
              rows={rows}
              maxLength={maxLength}
              onFocus={() => {
                visited.current = true;
              }}
              readOnly={of.readOnlyId !== undefined}
              value={value}
              onChange={(event) => of.edit(name, event.target.value)}
            />
          )
        }
      </Field>
      {variables === undefined ? null : (
        <div className="flex flex-wrap gap-2">
          {variables.map((variable) => (
            <ActionButton
              key={variable}
              variant="outline"
              size="sm"
              data-variable={variable}
              aria-label={t('ai.variables.insertNamed', {
                variable: t(`ai.variables.${variable}`),
                field: label,
              })}
              offBecause={of.readOnlyId}
              onClick={() => insert(variable)}
            >
              {t(`ai.variables.${variable}`)}
            </ActionButton>
          ))}
        </div>
      )}
    </div>
  );
}

/** One of a few choices, each with a sentence on what it means. */
export function ChoiceField({
  of,
  name,
  label,
  choices,
}: FieldProps & { choices: readonly { value: string; label: string; help: string }[] }) {
  const id = useId();
  const refusal = of.refusalOf(name);
  return (
    <div data-setting={name} className="flex flex-col gap-2">
      <span id={`${id}-label`} className="text-sm leading-none font-semibold">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby={`${id}-label`}
        aria-describedby={idsOf(refusal && `${id}-error`, of.kept[name] && `${id}-kept`)}
        aria-invalid={refusal !== undefined || undefined}
        aria-readonly={of.readOnlyId !== undefined || undefined}
        tabIndex={-1}
        className="flex flex-col gap-3 outline-none"
      >
        {choices.map((choice) => (
          <div key={choice.value} className="flex items-start gap-3">
            <input
              type="radio"
              id={`${id}-${choice.value}`}
              name={id}
              value={choice.value}
              checked={of.form.values[name] === choice.value}
              aria-describedby={`${id}-${choice.value}-help`}
              aria-disabled={of.readOnlyId !== undefined || undefined}
              className="mt-0.5 size-4 shrink-0 accent-primary"
              onChange={() => {
                if (of.readOnlyId === undefined) of.edit(name, choice.value);
              }}
            />
            <div className="flex flex-col gap-0.5">
              <label htmlFor={`${id}-${choice.value}`} className="text-sm font-medium">
                {choice.label}
              </label>
              <p
                id={`${id}-${choice.value}-help`}
                className="m-0 text-[13px] text-muted-foreground"
              >
                {choice.help}
              </p>
            </div>
          </div>
        ))}
      </div>
      <div id={`${id}-kept`} className="text-[13px] empty:hidden">
        <KeptNote of={of} name={name} />
      </div>
      <RefusalNote id={`${id}-error`} refusal={refusal} />
    </div>
  );
}

/** Something that is on or off. */
export function SwitchField({ of, name, label, help }: FieldProps & { help: ReactNode }) {
  const id = useId();
  const refusal = of.refusalOf(name);
  return (
    <div data-setting={name} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-3 max-md:min-h-11">
        <Switch
          id={id}
          checked={of.form.values[name] === true}
          aria-describedby={idsOf(`${id}-help`, refusal && `${id}-error`)}
          aria-invalid={refusal !== undefined || undefined}
          aria-disabled={of.readOnlyId !== undefined || undefined}
          className={cn(
            'aria-disabled:opacity-50',
            of.readOnlyId !== undefined && 'cursor-not-allowed',
          )}
          onCheckedChange={(on) => {
            if (of.readOnlyId === undefined) of.edit(name, on);
          }}
        />
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
      </div>
      <div id={`${id}-help`} className="flex flex-col gap-1 text-[13px] text-muted-foreground">
        {help}
        <KeptNote of={of} name={name} />
      </div>
      <RefusalNote id={`${id}-error`} refusal={refusal} />
    </div>
  );
}
