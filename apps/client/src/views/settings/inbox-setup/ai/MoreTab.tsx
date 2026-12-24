// How a conversation runs (`conversation`) and the words that stop and start the AI (`optOut`).
// Also the input for a whole number, which the "Hand-over" tab uses too.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { useState } from 'react';
import type { Refusal } from '../parts/error-text';
import { Field } from '../parts/field';
import { parseAmount } from './BusinessTab';
import { ChoiceField, KeptNote, SwitchField, type TabProps } from './fields';
import type { AiForm, EditedKey } from './form';
import { ListField } from './LimitsTab';

/**
 * A whole number as typed: the number, or the text itself when it is none, which the form keeps
 * and holds "Save" back for. The yen has no decimals, so its amounts are the whole numbers.
 */
export function wholeNumber(text: string, language: string): number | string {
  return parseAmount(text, language, 'JPY') ?? text;
}

/** Why the form does not send these numbers: they are not whole numbers. */
export function numberProblems(form: AiForm, keys: readonly EditedKey[]): Refusal[] {
  return keys
    .filter((key) => typeof form.values[key] === 'string')
    .map((key) => ({ code: 'whole_number', path: `settings.${key}` }));
}

const NUMBERS = [
  'conversation.replyWaitSeconds',
  'conversation.maxWaitSeconds',
  'conversation.maxBotReplies',
  'conversation.historyMessages',
] as const;
export const moreProblems = (form: AiForm): Refusal[] => numberProblems(form, NUMBERS);

export function NumberField({
  of,
  name,
  label,
  help,
}: {
  of: TabProps;
  name: EditedKey;
  label: string;
  help: string;
}) {
  const { i18n } = useTranslation('channels');
  const value = of.form.values[name];
  // The text as typed, for as long as the form holds what it made.
  const [typed, setTyped] = useState<{ text: string; value: unknown } | null>(null);
  const text = typed && typed.value === value ? typed.text : String(value ?? '');
  return (
    <div data-setting={name}>
      <Field
        label={label}
        required
        refusal={of.refusalOf(name)}
        help={
          <>
            {help}
            <KeptNote of={of} name={name} />
          </>
        }
      >
        {(control) => (
          <Input
            {...control}
            autoComplete="off"
            inputMode="numeric"
            dir="ltr"
            className="max-w-32 max-md:h-11"
            readOnly={of.readOnlyId !== undefined}
            value={text}
            onChange={(event) => {
              const next = wholeNumber(event.target.value, i18n.language);
              setTyped({ text: event.target.value, value: next });
              of.edit(name, next);
            }}
          />
        )}
      </Field>
    </div>
  );
}

export function MoreTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const words = (key: string) => ({
    of: props,
    label: t(`more.${key}.label`),
    help: t(`more.${key}.help`),
  });
  const choice = (key: string, values: readonly string[]) => ({
    of: props,
    label: t(`more.${key}.label`),
    choices: values.map((value) => ({
      value,
      label: t(`more.${key}.${value}.label`),
      help: t(`more.${key}.${value}.help`),
    })),
  });
  const list = (key: string) => ({
    ...words(key),
    addLabel: t(`more.${key}.add`),
    min: 1,
    max: 40,
    maxLength: 40,
  });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <NumberField name="conversation.replyWaitSeconds" {...words('replyWaitSeconds')} />
      <NumberField name="conversation.maxWaitSeconds" {...words('maxWaitSeconds')} />
      <SwitchField name="conversation.typingIndicator" {...words('typingIndicator')} />
      <SwitchField name="conversation.markAsRead" {...words('markAsRead')} />
      <NumberField name="conversation.maxBotReplies" {...words('maxBotReplies')} />
      <NumberField name="conversation.historyMessages" {...words('historyMessages')} />
      <ChoiceField
        name="conversation.offTopic"
        {...choice('offTopic', ['redirect', 'brief_answer_then_redirect'])}
      />
      <ChoiceField name="conversation.spam" {...choice('spam', ['no_reply', 'one_polite_reply'])} />
      <ChoiceField
        name="conversation.existingCustomerRequests"
        {...choice('existingCustomerRequests', ['take_message', 'handoff'])}
      />
      <ChoiceField
        name="conversation.otherLanguage"
        {...choice('otherLanguage', ['reply_in_english', 'handoff'])}
      />
      <ChoiceField
        name="conversation.profanity"
        {...choice('profanity', ['stay_calm', 'warn_then_end'])}
      />
      <section className="flex flex-col gap-4">
        <h2 className="m-0 text-base font-bold">{t('more.optOut.title')}</h2>
        <p data-slot="stop-rule" className="m-0 text-sm">
          {t('more.optOut.stop')}
        </p>
        <p data-slot="start-rule" className="m-0 text-sm">
          {t('more.optOut.start')}
        </p>
        <ListField name="optOut.stopWords" {...list('stopWords')} />
        <ListField name="optOut.startWords" {...list('startWords')} />
      </section>
    </div>
  );
}
