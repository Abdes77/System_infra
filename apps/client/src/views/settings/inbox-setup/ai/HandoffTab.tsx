// When the AI passes a conversation to a person (`handoff`), what it tells the customer then, and
// how long it stays quiet after a person has stepped in.
import { DEFAULT_CURRENCY } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES } from '@erp/money';
import { Checkbox, Input } from '@erp/ui';
import { useId, useRef, useState } from 'react';
import type { Refusal } from '../parts/error-text';
import { useErrorText } from '../parts/error-text';
import { Field } from '../parts/field';
import { SELECT } from '../parts/looks';
import { formatAmount, typedAmount, useAmountWords } from './BusinessTab';
import { ChoiceField, KeptNote, Rest, SwitchField, type TabProps, TextField } from './fields';
import type { AiForm, Value } from './form';
import { NumberField, numberProblems, wholeNumber } from './MoreTab';

/**
 * The server's `HANDOFF_TRIGGERS`, in its order. Not imported: it would bring the server's schema
 * into the page. A test compares the two.
 */
export const TRIGGERS = [
  'customer_asks_for_person',
  'angry_customer',
  'complaint_about_past_work',
  'legal_threat',
  'billing_dispute',
  'bot_is_stuck',
  'high_value_job',
] as const;

type Amount = { amountMinor: number | null; currency: string };

const UNIT_MINUTES = { minutes: 1, hours: 60, days: 1440 } as const;
type Unit = keyof typeof UNIT_MINUTES | 'never';
const UNITS: readonly Unit[] = ['minutes', 'hours', 'days', 'never'];

/** What the form cannot send: a number that is none, an amount that is none. */
export function handoffProblems(form: AiForm): Refusal[] {
  const problems = numberProblems(form, [
    'handoff.stuckAfterTurns',
    'handoff.calmAttempts',
    'handoff.autoReleaseMinutes',
  ]);
  const value = form.values['handoff.highValue'] as Amount | null | undefined;
  if (value && value.amountMinor === null) {
    problems.push({ code: 'amount_invalid', path: 'settings.handoff.highValue.amountMinor' });
  }
  return problems;
}

function Triggers({ of }: { of: TabProps }) {
  const { t } = useTranslation('channels');
  const errorText = useErrorText();
  const id = useId();
  const chosen = (of.form.values['handoff.triggers'] ?? []) as string[];
  const refusals = of.refusalsUnder('handoff.triggers');
  const readOnly = of.readOnlyId !== undefined;
  return (
    <fieldset
      data-setting="handoff.triggers"
      aria-invalid={refusals.length > 0 || undefined}
      aria-describedby={refusals.length > 0 ? `${id}-errors` : undefined}
      tabIndex={-1}
      className="m-0 flex min-w-0 flex-col border-0 p-0 outline-none"
    >
      <legend className="mb-2 p-0 text-sm font-semibold">{t('handoff.triggers.label')}</legend>
      <div className="flex flex-col gap-3">
        {TRIGGERS.map((trigger) => (
          <div key={trigger} data-trigger={trigger} className="flex items-start gap-3">
            <Checkbox
              id={`${id}-${trigger}`}
              className="mt-0.5"
              checked={chosen.includes(trigger)}
              aria-disabled={readOnly || undefined}
              onCheckedChange={(on) => {
                if (readOnly) return;
                const next = new Set(chosen);
                if (on === true) next.add(trigger);
                else next.delete(trigger);
                // One this version does not know stays, as every setting no tab shows.
                const known = TRIGGERS.filter((id) => next.delete(id));
                of.edit('handoff.triggers', [...known, ...next]);
              }}
            />
            <label htmlFor={`${id}-${trigger}`} className="text-sm max-md:min-h-11">
              {t(`handoff.triggers.${trigger}`)}
            </label>
          </div>
        ))}
      </div>
      {chosen.length === 0 ? (
        <p data-slot="no-triggers" role="status" className="m-0 mt-3 text-sm font-semibold">
          {t('handoff.triggers.none')}
        </p>
      ) : null}
      <div id={`${id}-errors`}>
        {refusals.map(({ code, path }) => (
          <p key={`${path}-${code}`} role="alert" className="m-0 text-[13px] text-destructive">
            {errorText(code, path)}
          </p>
        ))}
      </div>
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name="handoff.triggers" />
      </div>
    </fieldset>
  );
}

function HighValue({ of }: { of: TabProps }) {
  const { t, i18n } = useTranslation('channels');
  const amountWords = useAmountWords();
  const value = (of.form.values['handoff.highValue'] ?? null) as Amount | null;
  // The amount as typed, by the value it made; the currency chosen while there is no amount.
  const typed = useRef(new WeakMap<Amount, string>()).current;
  const [picked, setPicked] = useState<string>(DEFAULT_CURRENCY);
  const currency = value?.currency ?? picked;
  const textOf = (amount: Amount) =>
    typed.get(amount) ??
    (amount.amountMinor === null
      ? ''
      : formatAmount(amount.amountMinor, i18n.language, amount.currency));
  const text = value === null ? '' : textOf(value);
  const readOnly = of.readOnlyId !== undefined;
  const change = (nextText: string, code: string) => {
    setPicked(code);
    if (nextText.trim() === '') {
      of.edit('handoff.highValue', null);
      return;
    }
    const next = { amountMinor: typedAmount(nextText, i18n.language, code), currency: code };
    typed.set(next, nextText);
    of.edit('handoff.highValue', next as Value);
  };
  const path = 'settings.handoff.highValue';
  return (
    <fieldset
      data-setting="handoff.highValue"
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="mb-2 p-0 text-sm font-semibold">{t('handoff.highValue.label')}</legend>
      <p className="m-0 text-[13px] text-muted-foreground">{t('handoff.highValue.help')}</p>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Field
            label={t('handoff.highValue.amount')}
            refusal={of.refusalAt(`${path}.amountMinor`)}
            words={amountWords(text)}
          >
            {(control) => (
              <Input
                {...control}
                data-field="amount"
                autoComplete="off"
                inputMode="decimal"
                dir="ltr"
                className="max-md:h-11"
                readOnly={readOnly}
                value={text}
                onChange={(event) => change(event.target.value, currency)}
              />
            )}
          </Field>
        </div>
        <div className="w-24">
          <Field label={t('handoff.highValue.currency')} refusal={of.refusalAt(`${path}.currency`)}>
            {(control) => (
              <select
                {...control}
                data-field="currency"
                className={SELECT}
                value={currency}
                aria-disabled={readOnly || undefined}
                onChange={(event) => {
                  if (!readOnly) change(text, event.target.value);
                }}
              >
                {[...new Set([...CURRENCY_CODES, currency])].map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </div>
      <Rest
        of={of}
        name="handoff.highValue"
        drawn={new Set([`${path}.amountMinor`, `${path}.currency`])}
      />
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name="handoff.highValue" />
      </div>
    </fieldset>
  );
}

/** The minutes as the largest unit that holds them without a rest. */
function asUnit(value: unknown): { unit: Unit; text: string } {
  if (value === null) return { unit: 'never', text: '' };
  if (typeof value !== 'number') return { unit: 'minutes', text: String(value ?? '') };
  const unit = value % 1440 === 0 ? 'days' : value % 60 === 0 ? 'hours' : 'minutes';
  return { unit, text: String(value / UNIT_MINUTES[unit]) };
}

function AutoRelease({ of }: { of: TabProps }) {
  const { t, i18n } = useTranslation('channels');
  const value = of.form.values['handoff.autoReleaseMinutes'] as number | string | null;
  // The unit and the text as entered, for as long as the form holds what they made.
  const [typed, setTyped] = useState<{ unit: Unit; text: string; value: unknown } | null>(null);
  const shown = typed && typed.value === value ? typed : asUnit(value);
  const readOnly = of.readOnlyId !== undefined;
  const change = (unit: Unit, text: string) => {
    let next: number | string | null = null;
    if (unit !== 'never') {
      const count = wholeNumber(text, i18n.language);
      next = typeof count === 'number' ? count * UNIT_MINUTES[unit] : count;
    }
    setTyped({ unit, text, value: next });
    of.edit('handoff.autoReleaseMinutes', next);
  };
  const refusal = of.refusalOf('handoff.autoReleaseMinutes');
  return (
    <fieldset
      data-setting="handoff.autoReleaseMinutes"
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="mb-2 p-0 text-sm font-semibold">{t('handoff.autoRelease.label')}</legend>
      <p className="m-0 text-[13px] text-muted-foreground">{t('handoff.autoRelease.help')}</p>
      <div className="flex flex-wrap items-start gap-2">
        {shown.unit === 'never' ? null : (
          <Field label={t('handoff.autoRelease.amount')} required refusal={refusal}>
            {(control) => (
              <Input
                {...control}
                data-field="duration"
                autoComplete="off"
                inputMode="numeric"
                dir="ltr"
                className="w-32 max-md:h-11"
                readOnly={readOnly}
                value={shown.text}
                onChange={(event) => change(shown.unit, event.target.value)}
              />
            )}
          </Field>
        )}
        <Field
          label={t('handoff.autoRelease.unit')}
          refusal={shown.unit === 'never' ? refusal : undefined}
        >
          {(control) => (
            <select
              {...control}
              data-field="unit"
              className={SELECT}
              value={shown.unit}
              aria-disabled={readOnly || undefined}
              onChange={(event) => {
                if (!readOnly) change(event.target.value as Unit, shown.text);
              }}
            >
              {UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {t(`handoff.autoRelease.${unit}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name="handoff.autoReleaseMinutes" />
      </div>
    </fieldset>
  );
}

export function HandoffTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const words = (key: string) => ({
    of: props,
    label: t(`handoff.${key}.label`),
    help: t(`handoff.${key}.help`),
  });
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <Triggers of={props} />
      <ChoiceField
        of={props}
        name="handoff.personRequest"
        label={t('handoff.personRequest.label')}
        choices={['immediately', 'after_contact_details'].map((value) => ({
          value,
          label: t(`handoff.personRequest.${value}.label`),
          help: t(`handoff.personRequest.${value}.help`),
        }))}
      />
      <NumberField name="handoff.stuckAfterTurns" {...words('stuckAfterTurns')} />
      <NumberField name="handoff.calmAttempts" {...words('calmAttempts')} />
      <HighValue of={props} />
      <div className="flex flex-col gap-4">
        <TextField name="handoff.message" {...words('message')} rows={3} />
        <TextField name="handoff.afterHoursMessage" {...words('afterHoursMessage')} rows={3} />
        {props.me.features.includes('schedule.core') ? (
          <p data-slot="handoff-meeting" className="m-0 text-[13px] text-muted-foreground">
            {t('handoff.meeting')}
          </p>
        ) : null}
      </div>
      <AutoRelease of={props} />
      <SwitchField name="handoff.providerInboxTakeover" {...words('providerInboxTakeover')} />
    </div>
  );
}
