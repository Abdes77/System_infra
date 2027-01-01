// What the form and the kept rules share: a card, a problem at its field and the rules in words.
import { useTranslation } from '@erp/i18n';
import { type ReactNode, useId } from 'react';
import { type Field, type Part, type Policy, periodOf, type Unit, type unitsOf } from './model';

/** Inputs are 36 px high, 44 px on a phone. */
export const CONTROL = 'h-9 max-md:h-11';

export const fieldId = (field: Field): string => `sign-in-${field}`;
const problemId = (field: Field): string => `${fieldId(field)}-problem`;

/** What a control names as its description: its help, and its problem while there is one. */
export const describedBy = (field: Field, keys: string[] | undefined, help?: string) =>
  [help, keys ? problemId(field) : undefined].filter(Boolean).join(' ') || undefined;

export function Problem({ field, keys }: { field: Field; keys: string[] | undefined }) {
  const { t } = useTranslation('signin');
  if (!keys) return null;
  return (
    <div id={problemId(field)} role="alert" className="text-sm text-destructive">
      {keys.map((key) => (
        <p key={key}>{t(`problem.${key}`)}</p>
      ))}
    </div>
  );
}

export function Card(props: { title: string; help?: string; children: ReactNode }) {
  const { title, help, children } = props;
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div>
        <h2 id={id} className="text-base font-bold">
          {title}
        </h2>
        {help ? <p className="text-sm text-muted-foreground">{help}</p> : null}
      </div>
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-4 text-card-foreground md:p-5">
        {children}
      </div>
    </section>
  );
}

const SINGULAR: Record<Unit, string> = { minutes: 'minute', hours: 'hour', days: 'day' };

/** The rules in the words of the page and the language of the reader. */
export function useWords() {
  const { t, i18n } = useTranslation('signin');
  const lang = i18n.language;
  /** A way to sign in; one this version does not know by its own name. */
  const way = (method: string) => t(`method.${method}`, { defaultValue: method });
  const lasting = (amount: number, unit: Unit) =>
    Number.isNaN(amount)
      ? t('value.none')
      : new Intl.NumberFormat(lang, {
          style: 'unit',
          unit: SINGULAR[unit],
          unitDisplay: 'long',
          maximumFractionDigits: 20,
        }).format(amount);
  /** In the largest unit it is a whole number of, as the form shows it. */
  const period = (field: Parameters<typeof unitsOf>[0], value: number) => {
    const { amount, unit } = periodOf(field, value);
    return lasting(Number(amount), unit);
  };
  const value = (policy: Policy, part: Part): string => {
    switch (part) {
      case 'methods':
        return policy.methods.length > 0
          ? new Intl.ListFormat(lang, { type: 'conjunction' }).format(policy.methods.map(way))
          : t('value.none');
      case 'secondFactor':
        return t(`value.${policy.secondFactor}`);
      case 'rememberIdleDays':
        return policy.rememberIdleDays === null
          ? t('value.notOffered')
          : lasting(policy.rememberIdleDays, 'days');
      default:
        return period(part, policy[part]);
    }
  };
  return { way, lasting, period, value };
}
