// The parts of the offer's drawer that are more than one field (docs/design/part-42.md 4.5): a group
// with its refusal, the kinds of record an offer gives, and the earlier versions of an offer.
import type { Plan, TrialOffer } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ChoiceRow, Field } from '../../views/page-parts';
import { limitName } from '../plans/limit-names';
import { usePriceWords } from '../plans/price-words';
import { type Content, earlierOf, familyOf, type OfferRow } from './versions';

const HELP = 'm-0 break-words text-[13px] text-muted-foreground';

/** Fields that are one question: its name, a help and a refusal, which takes the focus. */
export function Group({
  id,
  label,
  help,
  error,
  children,
}: {
  id: string;
  label: string;
  help?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}) {
  const told = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <fieldset
      data-field={id}
      data-invalid={error ? true : undefined}
      tabIndex={error ? -1 : undefined}
      aria-describedby={told || undefined}
      className="flex min-w-0 flex-col gap-1"
    >
      <legend className="mb-1.5 text-sm leading-none font-semibold">{label}</legend>
      {help ? (
        <p id={`${id}-help`} className={HELP}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="m-0 text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      {children}
    </fieldset>
  );
}

/** One of a few answers, as radio buttons. */
export function Choices<T extends string>({
  name,
  value,
  options,
  onChange,
}: {
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return options.map((option) => (
    <ChoiceRow
      key={option.value}
      control={
        <input
          type="radio"
          name={name}
          value={option.value}
          className="size-4 accent-primary"
          checked={value === option.value}
          onChange={() => onChange(option.value)}
        />
      }
    >
      {option.label}
    </ChoiceRow>
  ));
}

/** All kinds of record, or a list of their keys: typed one by one, each with "Remove". */
export function RecordKinds({
  all,
  keys,
  typed,
  newest,
  error,
  onChange,
}: {
  all: boolean;
  keys: string[];
  /** What stands in the field for one more. */
  typed: string;
  newest: string | undefined;
  error: string | undefined;
  onChange: (change: { allKinds?: boolean; recordTypes?: string[]; newKind?: string }) => void;
}) {
  const { t } = useTranslation('admin');
  const box = useRef<HTMLDivElement>(null);
  /** The field for one more gets the focus after a kind was added or removed. */
  const [again, setAgain] = useState(false);
  useEffect(() => {
    if (!again) return;
    box.current?.querySelector('input')?.focus();
    setAgain(false);
  }, [again]);
  const add = () => {
    const key = typed.trim();
    if (key !== '') {
      onChange({ recordTypes: [...new Set([...keys, key])].sort(), newKind: '' });
    }
    setAgain(true);
  };
  return (
    <Group id="offer-recordTypes" label={t('trialsPage.kinds')} help={newest} error={error}>
      <Choices
        name="offer-kinds"
        value={all ? 'all' : 'some'}
        options={[
          { value: 'all', label: t('trialsPage.allKinds') },
          { value: 'some', label: t('trialsPage.someKinds') },
        ]}
        onChange={(value) => onChange({ allKinds: value === 'all' })}
      />
      {all ? null : (
        <div className="flex min-w-0 flex-col gap-2">
          {keys.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {keys.map((key) => (
                <li key={key} data-kind={key} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-all text-sm">{key}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t('trialsPage.removeKind', { name: key })}
                    onClick={() => {
                      onChange({ recordTypes: keys.filter((other) => other !== key) });
                      setAgain(true);
                    }}
                  >
                    {t('trialsPage.remove')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <div ref={box} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Field
                id="offer-newKind"
                label={t('trialsPage.newKind')}
                help={t('trialsPage.newKindHelp')}
              >
                {(control) => (
                  <Input
                    {...control}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={typed}
                    onChange={(event) => onChange({ newKind: event.target.value })}
                    onKeyDown={(event) => {
                      // Enter adds the kind that is typed; it would send the form.
                      if (event.key !== 'Enter' || typed.trim() === '') return;
                      event.preventDefault();
                      add();
                    }}
                  />
                )}
              </Field>
            </div>
            <Button type="button" variant="outline" className="mt-5" onClick={add}>
              {t('trialsPage.addKind')}
            </Button>
          </div>
          <p data-slot="kinds-note" className={HELP}>
            {t('trialsPage.kindsNote')}
          </p>
        </div>
      )}
    </Group>
  );
}

/** How an offer is called: its code, its address, or everyone on its plan. */
export function useWho() {
  const { t } = useTranslation('admin');
  return (offer: TrialOffer, plans: readonly Plan[]): string =>
    offer.code ??
    offer.email ??
    t('trialsPage.everyone', {
      plan: plans.find((plan) => plan.key === offer.planKey)?.name || offer.planKey,
    });
}

/** The name of an offer in a list of offers: its title in the language of the page, and for whom. */
export function useOfferName() {
  const { i18n } = useTranslation('admin');
  const whoIs = useWho();
  return (offer: TrialOffer, plans: readonly Plan[]): string => {
    const title = offer.title?.[i18n.language] ?? Object.values(offer.title ?? {})[0];
    return title ? `${title} (${whoIs(offer, plans)})` : whoIs(offer, plans);
  };
}

/**
 * The earlier versions of an offer: when each was made and what it gives differently from the next.
 * `onReoffer`: offers one of them again; without it they are only read.
 */
export function EarlierVersions({
  row,
  nameOfNext,
  onReoffer,
  blocked,
}: {
  row: OfferRow;
  /** The name of the offer that follows, by its `family`. */
  nameOfNext: (family: string) => string;
  onReoffer?: ((version: TrialOffer) => void) | undefined;
  /** Something is typed, which offering another version would drop. */
  blocked: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const { price } = usePriceWords();
  const number = new Intl.NumberFormat(i18n.language);
  const moment = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
  const earlier = earlierOf(row);
  if (earlier.length === 0) return null;
  /** What a version gives in one of the fields in which it differs, in words. */
  const given = (field: Content, version: TrialOffer, next: TrialOffer): string => {
    const words = (texts: Record<string, string> | null | undefined) =>
      Object.values(texts ?? {}).join(' / ') || t('pageParts.nothing');
    switch (field) {
      case 'priceId':
        return version.price ? price(version.price) : t('trialsPage.price.plans');
      case 'days':
        return version.days === undefined
          ? t('trialsPage.noEndShort')
          : number.format(version.days);
      case 'cardRequired':
        return t(version.cardRequired ? 'trialsPage.cardNeeded' : 'trialsPage.noCard');
      case 'featuresOff':
        return version.featuresOff.join(', ') || t('pageParts.nothing');
      case 'limits':
        return [...new Set([...Object.keys(version.limits), ...Object.keys(next.limits)])]
          .filter((key) => version.limits[key] !== next.limits[key])
          .sort()
          .map((key) => {
            const amount = version.limits[key];
            const shown = amount === undefined ? t('pageParts.none') : number.format(amount);
            return `${limitName(t, key)}: ${shown}`;
          })
          .join(', ');
      case 'recordTypes':
        return version.recordTypes?.join(', ') ?? t('trialsPage.allKinds');
      case 'nextFamily':
        return version.nextFamily ? nameOfNext(version.nextFamily) : t('trialsPage.noNext');
      case 'perPerson':
        return number.format(version.perPerson ?? 1);
      default:
        return words(version[field]);
    }
  };
  return (
    <section data-slot="earlier-versions" aria-labelledby="offer-earlier" className="flex flex-col">
      <h3 id="offer-earlier" className="m-0 text-sm font-semibold">
        {t('trialsPage.earlier')}
      </h3>
      <p className={HELP}>
        {t(onReoffer && blocked ? 'trialsPage.earlierBlocked' : 'trialsPage.earlierHelp')}
      </p>
      <ol className="m-0 flex list-none flex-col p-0">
        {earlier.map(({ version, next, differs }) => {
          const date = moment.format(new Date(version.createdAt));
          return (
            <li
              key={version.id}
              data-version={version.id}
              className="flex flex-col items-start gap-1 border-b py-3 text-sm last:border-b-0"
            >
              <span className="font-medium">{date}</span>
              <ul className="m-0 flex min-w-0 list-none flex-col gap-0.5 p-0 text-[13px]">
                {differs.map((field) => (
                  <li key={field} data-differs={field} className="break-words">
                    {t('trialsPage.differs', {
                      field: t(`trialsPage.content.${field}`),
                      value: given(field, version, next),
                    })}
                  </li>
                ))}
                {differs.length === 0 ? <li>{t('trialsPage.sameContent')}</li> : null}
              </ul>
              {onReoffer ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={blocked}
                  aria-label={t('trialsPage.reofferName', { date })}
                  onClick={() => onReoffer(version)}
                >
                  {t('trialsPage.reoffer')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The offers that can follow another one: published, not ended, and not that one itself. */
export const nextOffers = (rows: readonly OfferRow[], own: TrialOffer | null): TrialOffer[] =>
  rows
    .map((row) => row.offer)
    .filter(
      (offer) => offer.status === 'active' && (own === null || familyOf(offer) !== familyOf(own)),
    );
