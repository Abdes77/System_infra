// The chosen template: a field per value, the text as it goes out, and "Send". What is typed is
// kept in the draft by whoever draws this; what is wrong with a value is said at its field, and
// nothing is sent with it.
import { useTranslation } from '@erp/i18n';
import { Button, Label, Textarea } from '@erp/ui';
import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from 'react';
import type { InboxTemplate } from '../../inbox.ts';
import { useFocusLost } from './reply-context.ts';
import {
  fillTemplate,
  paramKeys,
  type TemplateOption,
  type TemplateValues,
  templateToSend,
  valueFor,
  valueProblem,
} from './template-model.ts';

interface TemplateFormProps {
  template: TemplateOption;
  values: TemplateValues;
  onChange(values: TemplateValues): void;
  onSend(template: InboxTemplate): void;
  /** Set by each choice of the member, and taken by the form, which then takes the focus. */
  wanted: RefObject<boolean>;
  /** Grows with each choice, also of the same template again. */
  choices: number;
  /** Called with a key on "Send"; stops one that belongs to the press before it. */
  onKey(event: KeyboardEvent): void;
  /** Where the focus goes when the form is taken away under the member's hands. */
  search: RefObject<HTMLInputElement | null>;
}

export function TemplateForm(props: TemplateFormProps) {
  const { template, values, onChange, onSend, wanted, choices, onKey, search } = props;
  const { t, i18n } = useTranslation('inbox');
  const keys = paramKeys(template);
  // An empty field is named once "Send" asked for it; what cannot be sent at all, at once.
  const [isAsked, setAsked] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  useFocusLost(form, () => search.current?.focus());
  // Not when the form is only drawn again, as after a refusal: the focus stays where it is then.
  useEffect(() => {
    if (!wanted.current) return;
    wanted.current = false;
    form.current?.querySelector<HTMLElement>('textarea, button')?.focus();
  }, [choices, wanted]);

  const send = () => {
    const ready = templateToSend(template, values);
    if (ready) {
      onSend(ready);
      return;
    }
    setAsked(true);
    const at = keys.findIndex((key) => valueProblem(valueFor(values, key)) !== null);
    form.current?.querySelectorAll('textarea')[at]?.focus();
  };

  const id = useId();
  return (
    <div ref={form} data-slot="inbox-template-form" className="flex min-w-0 flex-col gap-4">
      {keys.map((key) => {
        const value = valueFor(values, key);
        const found = valueProblem(value);
        const problem = found === 'valueRequired' && !isAsked ? null : found;
        const fieldId = `${id}value-${key}`;
        const problemId = `${fieldId}-problem`;
        return (
          <div key={key} className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={fieldId} className="font-semibold">
              {t('templates.value', { name: key })}
            </Label>
            {/* One line, as a text area: an input would drop a pasted line break unsaid. */}
            <Textarea
              id={fieldId}
              rows={1}
              value={value}
              dir="auto"
              aria-required="true"
              aria-invalid={problem !== null}
              aria-describedby={problem ? problemId : undefined}
              className="min-h-9 resize-none rounded-[8px] py-[7px] max-md:min-h-11 max-md:py-[9px]"
              onChange={(event) => onChange({ ...values, [key]: event.target.value })}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                // Safari ends an input method's word before the key that ended it, with code 229.
                const isWord = event.keyCode === 229;
                if ((event.ctrlKey || event.metaKey) && !event.repeat && !isWord) send();
              }}
            />
            {problem ? (
              <p id={problemId} role="alert" className="text-[13px] text-destructive">
                {t(`templates.${problem}`)}
              </p>
            ) : null}
          </div>
        );
      })}
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="text-sm font-semibold">{t('templates.preview')}</p>
        <div
          data-slot="inbox-template-frame"
          className="flex min-w-0 flex-col gap-1.5 rounded-[12px] bg-muted px-3.5 py-2.5 text-sm leading-[1.45] wrap-anywhere whitespace-pre-wrap text-foreground"
        >
          {template.header ? (
            <p dir="auto" className="font-semibold">
              {template.header}
            </p>
          ) : null}
          <p data-slot="inbox-template-preview" dir="auto">
            {template.body === null ? t('templates.noBody') : fillTemplate(template.body, values)}
          </p>
          {template.footer ? (
            <p dir="auto" className="text-[13px] text-muted-foreground">
              {template.footer}
            </p>
          ) : null}
          {template.buttons ? (
            <p className="text-[13px]">
              {t('templates.buttons', {
                names: new Intl.ListFormat(i18n.language, { type: 'unit' }).format(
                  template.buttons,
                ),
              })}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex justify-end">
        <Button
          type="button"
          className="font-semibold max-md:h-11"
          onKeyDown={onKey}
          onClick={send}
        >
          {t('templates.send')}
        </Button>
      </div>
    </div>
  );
}
