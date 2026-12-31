// What the AI knows about the company (`business`), its trade (`playbook`) and its prices.
import { DEFAULT_CURRENCY, hasTwoReadings, majorToMinor, minorToMajor } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { CURRENCY_CODES } from '@erp/money';
import { Input } from '@erp/ui';
import { useId, useRef, useState } from 'react';
import { ActionButton } from '../parts/action-button';
import type { Refusal } from '../parts/error-text';
import { Field } from '../parts/field';
import { SELECT } from '../parts/looks';
import { KeptNote, Rest, SwitchField, type TabProps, TextField, useFocusSoon } from './fields';
import type { AiForm } from './form';

/**
 * The trades with a built-in playbook. The server's list (`PLACEHOLDER_PLAYBOOK_SLUGS`) is not
 * imported: it would bring the documents into the page. A test compares the two.
 */
export const TRADES = ['roofing', 'hvac', 'plumbing', 'electrical', 'remodeling'] as const;
const isListed = (trade: string) => (TRADES as readonly string[]).includes(trade);

const LANGUAGES = (
  'en es fr de it pt nl pl ru uk ar he tr fa ur hi bn pa ta te vi th id ms fil zh ja ko sv nb da ' +
  'fi cs sk hu ro bg el hr sr lt lv et sl so am sw ht'
).split(' ');
const MAX_LANGUAGES = 10;
export const MAX_PRICES = 50;
export const MAX_AMOUNT = 1_000_000_000_000;

// `majorToMinor` and `minorToMajor` are given and asked the plain text of an amount, whose decimals
// follow a point: never a text as a person typed it, which they would read by its language.
const PLAIN = 'en';

/**
 * The currencies of a price's list, made once for all lists: 50 prices have 8,800 of them, and
 * React passes over an element it has drawn before.
 */
const CURRENCY_OPTIONS = (
  <>
    {CURRENCY_CODES.map((code) => (
      <option key={code} value={code}>
        {code}
      </option>
    ))}
  </>
);
const LISTED_CURRENCIES: ReadonlySet<string> = new Set(CURRENCY_CODES);

export type Price = { label: string; amountMinor: number | null; currency: string };

/** The signs `language` writes between the thousands and before the decimals. */
function signsOf(language: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(language).formatToParts(1234567.5);
  const sign = (type: string) => parts.find((part) => part.type === type)?.value;
  return { group: sign('group') ?? ',', decimal: sign('decimal') ?? '.' };
}

/** The text with the digits 0 to 9 for the language's own, without spaces and marks around it. */
function withPlainDigits(text: string, language: string): string {
  let plain = text.trim().replaceAll(/[\u061c\u200e\u200f]/g, '');
  const digit = new Intl.NumberFormat(language, { useGrouping: false });
  for (let i = 0; i < 10; i++) plain = plain.replaceAll(digit.format(i), String(i));
  return plain;
}

/**
 * An amount as written in `language` ("1,250.50", "1.250,50") in the currency's minor units; null
 * for anything else, a sign or more decimals than the currency has among it. No floating-point
 * arithmetic: the digits go to `majorToMinor` as text.
 */
export function parseAmount(text: string, language: string, currency: string): number | null {
  const { group, decimal } = signsOf(language);
  let plain = withPlainDigits(text, language);
  // A group mark that is a space is typed as any space.
  if (/\s/.test(group)) plain = plain.replaceAll(/(?<=\d)\s(?=\d)/g, group);
  // Nor is it which apostrophe stands between the thousands.
  if (/^['’]$/.test(group)) plain = plain.replaceAll(/['’]/g, group);
  const [whole = '', fraction = '', ...more] = plain.split(decimal);
  const g = group.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const grouped = new RegExp(`^(\\d*|\\d{1,3}(${g}\\d{3})+|\\d{1,2}(${g}\\d{2})*${g}\\d{3})$`);
  if (more.length > 0 || !grouped.test(whole) || !/^\d*$/.test(fraction)) return null;
  if (whole === '' && fraction === '') return null;
  const minor = majorToMinor(`${whole.replaceAll(group, '') || '0'}.${fraction}`, currency, PLAIN);
  return minor === null || Number.isNaN(minor) ? null : minor;
}

/**
 * True for an amount that can be read in two ways a thousand times apart, as the money field of a
 * record decides it (`hasTwoReadings`): "2,500" in English is 2500, or 2.5 as it is typed elsewhere.
 * No thousand begins with a zero, but `parseAmount` reads "0,500" as 500, so that text is one too.
 */
function inTwoWays(text: string, language: string): boolean {
  return hasTwoReadings(withPlainDigits(text, language).replace(/^0/, '1'), language);
}

/**
 * What an input for an amount stores: null for a text with two readings. `parseAmount` itself takes
 * such a text: the whole numbers of the other tabs are read with it, and they have no decimals.
 */
export const typedAmount = (text: string, language: string, currency: string): number | null =>
  inTwoWays(text, language) ? null : parseAmount(text, language, currency);

/** Why an amount's text is refused, where the refusal's own words do not say it. */
export function useAmountWords(): (text: string) => string | undefined {
  const { t, i18n } = useTranslation('channels');
  return (text) =>
    inTwoWays(text, i18n.language)
      ? t('records:field.twoReadings', { sign: signsOf(i18n.language).decimal })
      : undefined;
}

/**
 * Minor units as `language` writes the amount, without a sign between the thousands: the text is
 * read again when the currency changes, and "2,500" yen would then have two readings.
 */
export function formatAmount(minor: number, language: string, currency: string): string {
  const major = minorToMajor(minor, currency, PLAIN);
  const digits = major.split('.')[1]?.length ?? 0;
  return new Intl.NumberFormat(language, {
    useGrouping: false,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Number(major));
}

/** What cannot be sent: a price without a name, or an amount that is none. */
export function businessProblems(form: AiForm): Refusal[] {
  return ((form.values.prices ?? []) as Price[]).flatMap(({ label, amountMinor }, i) => {
    const at = `settings.prices.${i}`;
    const problems: Refusal[] = [];
    if (label === '') problems.push({ code: 'too_small', path: `${at}.label` });
    if (amountMinor === null) problems.push({ code: 'amount_invalid', path: `${at}.amountMinor` });
    else if (amountMinor > MAX_AMOUNT) {
      problems.push({ code: 'too_big', path: `${at}.amountMinor` });
    }
    return problems;
  });
}

function Languages({ of }: { of: TabProps }) {
  const { t, i18n } = useTranslation('channels');
  const id = useId();
  const focusSoon = useFocusSoon();
  const [picked, setPicked] = useState('');
  const chosen = (of.form.values['business.languages'] ?? []) as string[];
  const names = new Intl.DisplayNames([i18n.language], { type: 'language' });
  // The server takes tags that `Intl` refuses ("en-a1"): such a one is shown as it is.
  const nameOf = (tag: string) => {
    try {
      return names.of(tag) ?? tag;
    } catch {
      return tag;
    }
  };
  const offered = LANGUAGES.filter((tag) => !chosen.includes(tag)).sort((a, b) =>
    nameOf(a).localeCompare(nameOf(b), i18n.language),
  );
  const full = chosen.length >= MAX_LANGUAGES;
  const last = chosen.length <= 1;
  const readOnly = of.readOnlyId !== undefined;
  return (
    <fieldset
      data-setting="business.languages"
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <legend className="mb-2 p-0 text-sm font-semibold">{t('business.languages.label')}</legend>
      <p className="m-0 text-[13px] text-muted-foreground">{t('business.languages.help')}</p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {chosen.map((tag, i) => (
          <li
            key={tag}
            data-language={tag}
            className="flex items-center gap-1 rounded-md border ps-2"
          >
            <span className="text-sm">{nameOf(tag)}</span>
            <ActionButton
              variant="ghost"
              size="sm"
              className="max-md:size-11"
              data-remove-language={i}
              aria-label={t('business.languages.remove', { language: nameOf(tag) })}
              offBecause={of.readOnlyId ?? (last ? `${id}-last` : undefined)}
              onClick={() => {
                of.edit(
                  'business.languages',
                  chosen.filter((other) => other !== tag),
                );
                focusSoon(`[data-remove-language="${Math.min(i, chosen.length - 2)}"]`);
              }}
            >
              <span aria-hidden="true">×</span>
            </ActionButton>
          </li>
        ))}
      </ul>
      {last ? (
        <span id={`${id}-last`} className="text-[13px] text-muted-foreground">
          {t('business.languages.last')}
        </span>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t('business.languages.pick')}
          className={`${SELECT} max-w-64`}
          value={picked}
          aria-disabled={readOnly || full || undefined}
          onChange={(event) => {
            if (!readOnly && !full) setPicked(event.target.value);
          }}
        >
          <option value="">{t('business.languages.pick')}</option>
          {offered.map((tag) => (
            <option key={tag} value={tag}>
              {nameOf(tag)}
            </option>
          ))}
        </select>
        <ActionButton
          variant="outline"
          data-add="language"
          offBecause={of.readOnlyId ?? (full ? `${id}-full` : undefined)}
          onClick={() => {
            if (picked === '' || chosen.includes(picked)) return;
            of.edit('business.languages', [...chosen, picked]);
            setPicked('');
          }}
        >
          {t('business.languages.add')}
        </ActionButton>
        {full ? (
          <span id={`${id}-full`} className="text-[13px] text-muted-foreground">
            {t('business.languages.full')}
          </span>
        ) : null}
      </div>
      <Rest of={of} name="business.languages" />
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name="business.languages" />
      </div>
    </fieldset>
  );
}

function TimeZone({ of }: { of: TabProps }) {
  const { t } = useTranslation('channels');
  const zone = String(of.form.values['business.timeZone'] ?? '');
  // `Intl` does not list "UTC", the server's default.
  const zones = [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), zone])];
  return (
    <div data-setting="business.timeZone">
      <Field
        label={t('business.timeZone.label')}
        refusal={of.refusalOf('business.timeZone')}
        help={
          <>
            {t('business.timeZone.help')}
            <KeptNote of={of} name="business.timeZone" />
          </>
        }
      >
        {(control) => (
          <select
            {...control}
            className={SELECT}
            value={zone}
            aria-disabled={of.readOnlyId !== undefined || undefined}
            onChange={(event) => {
              if (of.readOnlyId === undefined) of.edit('business.timeZone', event.target.value);
            }}
          >
            {zones.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </Field>
    </div>
  );
}

function Trade({ of }: { of: TabProps }) {
  const { t } = useTranslation('channels');
  const trade = String(of.form.values['playbook.trade'] ?? '');
  const playbooks = of.me.features.includes('knowledge.playbooks');
  // What "another trade" wrote last: while the form holds it, the text input stays.
  const [typed, setTyped] = useState<string | null>(null);
  const other = typed === trade || (trade !== '' && !isListed(trade));
  const readOnly = of.readOnlyId !== undefined;
  const write = (value: string) => {
    setTyped(value);
    of.edit('playbook.trade', value);
  };
  return (
    <div data-setting="playbook.trade" className="flex flex-col gap-3">
      <Field
        label={t('business.trade.label')}
        refusal={other ? undefined : of.refusalOf('playbook.trade')}
        help={
          <>
            {t(`business.trade.${playbooks ? 'helpPublished' : 'help'}`)}
            <KeptNote of={of} name="playbook.trade" />
          </>
        }
      >
        {(control) => (
          <select
            {...control}
            className={SELECT}
            value={other ? 'other' : trade}
            aria-disabled={readOnly || undefined}
            onChange={(event) => {
              if (readOnly) return;
              const value = event.target.value;
              if (value === 'other') write('');
              else {
                setTyped(null);
                of.edit('playbook.trade', value);
              }
            }}
          >
            <option value="">{t('business.trade.none')}</option>
            {TRADES.map((slug) => (
              <option key={slug} value={slug}>
                {t(`business.trade.${slug}`)}
              </option>
            ))}
            <option value="other">{t('business.trade.other')}</option>
          </select>
        )}
      </Field>
      {other ? (
        <Field label={t('business.trade.name')} refusal={of.refusalOf('playbook.trade')}>
          {(control) => (
            <Input
              {...control}
              data-field="trade-name"
              autoComplete="off"
              maxLength={60}
              className="max-md:h-11"
              readOnly={readOnly}
              value={trade}
              onChange={(event) => write(event.target.value)}
            />
          )}
        </Field>
      ) : null}
    </div>
  );
}

function Prices({ of }: { of: TabProps }) {
  const { t, i18n } = useTranslation('channels');
  const amountWords = useAmountWords();
  const title = useId();
  const full = useId();
  const focusSoon = useFocusSoon();
  const prices = (of.form.values.prices ?? []) as Price[];
  // An amount as it was typed, by the price it made: "1,250.5" stays as written, and a text that
  // is no amount stays with its price, which has none.
  const typed = useRef(new WeakMap<Price, string>()).current;
  const textOf = (price: Price) =>
    typed.get(price) ??
    (price.amountMinor === null
      ? ''
      : formatAmount(price.amountMinor, i18n.language, price.currency));
  const readOnly = of.readOnlyId !== undefined;
  const atLimit = prices.length >= MAX_PRICES;

  const change = (i: number, next: Price, text: string | undefined) => {
    if (text !== undefined) typed.set(next, text);
    of.edit(
      'prices',
      prices.map((price, at) => (at === i ? next : price)),
    );
  };
  const remove = (i: number) => {
    of.edit(
      'prices',
      prices.filter((_, at) => at !== i),
    );
    const next = Math.min(i, prices.length - 2);
    focusSoon(next < 0 ? '[data-add="price"]' : `[data-remove-price="${next}"]`);
  };
  const drawn = new Set(
    prices.flatMap((_, i) =>
      ['label', 'amountMinor', 'currency'].map((key) => `settings.prices.${i}.${key}`),
    ),
  );

  return (
    <section aria-labelledby={title} data-setting="prices" className="flex flex-col gap-3">
      <h2 id={title} className="m-0 text-base font-bold">
        {t('business.prices.title')}
      </h2>
      <p className="m-0 text-[13px] text-muted-foreground">{t('business.prices.help')}</p>
      {prices.length === 0 ? (
        <p data-slot="no-prices" className="m-0 text-sm text-muted-foreground">
          {t('business.prices.empty')}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col rounded-xl border bg-card p-0 text-card-foreground">
          {prices.map((price, i) => (
            <li key={i} data-price={i} className="border-b px-4 py-3 last:border-b-0">
              <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0 md:grid-cols-[2fr_1fr_6rem_auto] items-start">
                <legend className="sr-only">{t('business.prices.row', { n: i + 1 })}</legend>
                <Field
                  label={t('business.prices.label')}
                  required
                  refusal={of.refusalAt(`settings.prices.${i}.label`)}
                >
                  {(control) => (
                    <Input
                      {...control}
                      data-field="label"
                      autoComplete="off"
                      maxLength={100}
                      className="max-md:h-11"
                      readOnly={readOnly}
                      value={price.label}
                      onChange={(event) =>
                        change(i, { ...price, label: event.target.value }, typed.get(price))
                      }
                    />
                  )}
                </Field>
                <Field
                  label={t('business.prices.amount')}
                  required
                  refusal={of.refusalAt(`settings.prices.${i}.amountMinor`)}
                  words={amountWords(textOf(price))}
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
                      value={textOf(price)}
                      onChange={(event) => {
                        const text = event.target.value;
                        const amountMinor = typedAmount(text, i18n.language, price.currency);
                        change(i, { ...price, amountMinor }, text);
                      }}
                    />
                  )}
                </Field>
                <Field
                  label={t('business.prices.currency')}
                  refusal={of.refusalAt(`settings.prices.${i}.currency`)}
                >
                  {(control) => (
                    <select
                      {...control}
                      data-field="currency"
                      className={SELECT}
                      value={price.currency}
                      aria-disabled={readOnly || undefined}
                      onChange={(event) => {
                        if (readOnly) return;
                        const currency = event.target.value;
                        // The amount means what its text says, in the new currency's units.
                        const text = textOf(price);
                        const amountMinor = typedAmount(text, i18n.language, currency);
                        change(i, { ...price, currency, amountMinor }, text);
                      }}
                    >
                      {CURRENCY_OPTIONS}
                      {LISTED_CURRENCIES.has(price.currency) ? null : (
                        <option value={price.currency}>{price.currency}</option>
                      )}
                    </select>
                  )}
                </Field>
                <ActionButton
                  variant="outline"
                  size="sm"
                  className="self-start md:mt-5"
                  data-remove-price={i}
                  aria-label={t('business.prices.removeNamed', { n: i + 1 })}
                  offBecause={of.readOnlyId}
                  onClick={() => remove(i)}
                >
                  {t('business.prices.remove')}
                </ActionButton>
              </fieldset>
            </li>
          ))}
        </ul>
      )}
      <Rest of={of} name="prices" drawn={drawn} />
      <div className="text-[13px] empty:hidden">
        <KeptNote of={of} name="prices" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <ActionButton
          variant="outline"
          data-add="price"
          offBecause={of.readOnlyId ?? (atLimit ? full : undefined)}
          onClick={() =>
            of.edit('prices', [
              ...prices,
              {
                label: '',
                amountMinor: null,
                currency: prices.at(-1)?.currency ?? DEFAULT_CURRENCY,
              },
            ])
          }
        >
          {t('business.prices.add')}
        </ActionButton>
        {atLimit ? (
          <span id={full} className="text-[13px] text-muted-foreground">
            {t('business.prices.full')}
          </span>
        ) : null}
      </div>
    </section>
  );
}

export function BusinessTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const playbooks = props.me.features.includes('knowledge.playbooks');
  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <TextField
        of={props}
        name="business.name"
        label={t('business.name.label')}
        help={t('business.name.help')}
        optional
        maxLength={100}
      />
      <TextField
        of={props}
        name="business.description"
        label={t('business.description.label')}
        help={t('business.description.help')}
        optional
        rows={5}
        maxLength={1200}
      />
      <Languages of={props} />
      <TimeZone of={props} />
      <Trade of={props} />
      <SwitchField
        of={props}
        name="playbook.usePriceNorms"
        label={t('business.priceNorms.label')}
        help={
          <span data-slot="price-norms-help">
            {t(`business.priceNorms.${playbooks ? 'published' : 'builtIn'}`)}
          </span>
        }
      />
      <Prices of={props} />
    </div>
  );
}
