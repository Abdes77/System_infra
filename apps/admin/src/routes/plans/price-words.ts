// What the prices of a plan (`plans.prices`) say, and in which words: for the section on the plan's page
// (./prices.tsx) and for the price of an offer (../trials/offer-price.tsx).
import type { PlanPriceLine, PlanPrices } from '@erp/api-contract-admin';
import { formatMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';

export type Amount = { amountMinor: number; currency: string };
export type Priced = Amount & { interval: 'month' | 'year'; tax: PlanPriceLine['tax'] };

/** The lines of the server's mode; none without a key. */
export const presentLines = (data: PlanPrices): PlanPriceLine[] =>
  data.lines.filter((line) => line.livemode === data.mode?.livemode);

/** While no line was ever in use in this mode, the plan is sold by its lookup key. */
export const everInUse = (data: PlanPrices): boolean =>
  presentLines(data).some((line) => line.usedFrom !== null);

/**
 * Of these lines the one a new customer gets, by the rule of the server (`salePrice` in
 * packages/server/src/billing/prices.ts): in the plan's sale currency, else in the currency of the line
 * put in use first; by the month before by the year.
 */
export function soldTo(
  lines: readonly PlanPriceLine[],
  saleCurrency: string | null,
): PlanPriceLine | undefined {
  const inUse = lines
    .filter((l) => l.state === 'in_use')
    .sort((a, b) => (a.usedFrom ?? '').localeCompare(b.usedFrom ?? '') || (a.id < b.id ? -1 : 1));
  const currency = inUse.some((l) => l.currency === saleCurrency)
    ? saleCurrency
    : inUse[0]?.currency;
  const offered = inUse.filter((l) => l.currency === currency);
  return offered.find((l) => l.interval === 'month') ?? offered[0];
}

/**
 * Why nothing is sold at this price on this server, as a catalog key; null: it is, or nobody can say now.
 * Without a payment key nothing at all is sold, which is no fault of the price.
 */
export function unsoldWhy(data: PlanPrices | undefined, id: string): string | null {
  const line = data?.lines.find((l) => l.id === id);
  if (!line || !data?.mode) return null;
  if (line.livemode !== data.mode.livemode) return 'trialsPage.price.otherMode';
  const { check } = line;
  return check === 'archived' || check === 'differs' || check === 'missing'
    ? `plansPage.prices.check.${check}`
    : null;
}

export function usePriceWords() {
  const { t, i18n } = useTranslation('admin');
  /** With the currency's code where its sign alone is written: "$" is many currencies. */
  const money = ({ amountMinor, currency }: Amount): string => {
    const shown = formatMoney({ amount: amountMinor, currency }, i18n.language);
    return shown.includes(currency) ? shown : `${shown} (${currency})`;
  };
  const price = (line: Priced): string =>
    t('plansPage.prices.price', {
      amount: money(line),
      interval: t(`plansPage.prices.interval.${line.interval}`),
      tax: t(`plansPage.prices.tax.${line.tax}`),
    });
  /** What is known of the price by the lookup key; only while no line was ever in use. */
  const todays = ({ key, today, todayProblem }: PlanPrices): string => {
    if (!today) return t(`plansPage.prices.today.${todayProblem ?? 'none'}`, { key });
    const short = {
      amount: money(today),
      interval: t(`plansPage.prices.interval.${today.interval}`),
    };
    const { tax } = today;
    if (tax === 'unspecified') return t('plansPage.prices.today.unspecified', short);
    if (today.amountMinor < 1) return t('plansPage.prices.today.zero', short);
    return t('plansPage.prices.today.sold', { price: price({ ...today, tax }) });
  };
  return { t, lang: i18n.language, money, price, todays };
}
