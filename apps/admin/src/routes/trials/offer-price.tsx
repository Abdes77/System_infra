// The price of an offer (TOF3S05, Q42.303): the field "Price" of the drawer and what the list says of it. An
// offer names the plan's price in use, or one of the plan's finished prices of this server's mode; prices are
// made on the plan's page. What can be chosen is always the answer for the plan that stands in the form, never
// a late one for the plan before. The price an offer has stays chosen, and is sent back as it is, also where
// the prices cannot be read or it is not sold any more.
import type { TrialOffer } from '@erp/api-contract-admin';
import { Badge, Button } from '@erp/ui';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useRef } from 'react';
import { ChoiceRow } from '../../views/page-parts';
import { everInUse, presentLines, soldTo, unsoldWhy, usePriceWords } from '../plans/price-words';
import { pricesQuery } from '../plans/queries';
import { Group } from './offer-fields';
import { offerState } from './queries';

const HELP = 'm-0 break-words text-[13px] text-muted-foreground';
const WARN = 'm-0 break-words text-[13px] text-destructive';

export function OfferPriceField({
  open,
  planKey,
  value,
  own,
  planChanged,
  newest,
  error,
  onChange,
}: {
  open: boolean;
  /** The plan that stands in the form; '' is none yet. */
  planKey: string;
  /** The id of a price; '' is the plan's price in use. */
  value: string;
  /** What the offer says of the price it was opened with. */
  own: TrialOffer['price'];
  /** A price was chosen, and went with another plan. */
  planChanged: boolean;
  newest: string | undefined;
  error: string | undefined;
  onChange: (id: string) => void;
}) {
  const { t, price, todays } = usePriceWords();
  const box = useRef<HTMLDivElement>(null);
  const query = useQuery({
    ...pricesQuery(planKey),
    enabled: open && planKey !== '',
    refetchOnMount: 'always',
    // A price made on the plan's page, in the tab beside this one, is here when staff come back.
    refetchOnWindowFocus: 'always',
  });
  const { data } = query;
  const lines = data ? presentLines(data).filter((line) => line.state !== 'making') : [];
  const line = lines.find(({ id }) => id === value);
  const kept = !line && own?.id === value ? own : undefined;
  const priced = line ?? kept;
  const why = value === '' ? null : unsoldWhy(data, value);

  const says = (): string => {
    if (priced) return t('trialsPage.price.pays', { price: price(priced) });
    // Never the plan's price in place of one that is chosen.
    if (value !== '') return t('trialsPage.price.unread');
    const sold = data && soldTo(presentLines(data), data.saleCurrency);
    if (sold) return t('trialsPage.price.paysPlan', { price: price(sold) });
    const unsaid = t('trialsPage.price.paysPlanUnsaid');
    if (!data?.mode) return unsaid;
    return `${unsaid} ${everInUse(data) ? t('plansPage.prices.noneInUse') : todays(data)}`;
  };
  const option = (id: string, text: string, more: React.ReactNode = null) => (
    <ChoiceRow
      key={id}
      control={
        <input
          type="radio"
          name="offer-price"
          value={id}
          className="size-4 accent-primary"
          checked={value === id}
          onChange={() => onChange(id)}
        />
      }
    >
      {text}
      {more}
    </ChoiceRow>
  );
  return (
    <Group id="offer-priceId" label={t('trialsPage.field.price')} help={newest} error={error}>
      {option('', t('trialsPage.price.plans'))}
      {lines.map((l) => {
        const unsold = unsoldWhy(data, l.id);
        return option(
          l.id,
          price(l),
          <>
            {' '}
            <Badge variant={l.state === 'in_use' ? 'secondary' : 'outline'}>
              {t(`plansPage.prices.state.${l.state}`)}
            </Badge>
            {unsold ? (
              <span className="block text-[13px] text-destructive">{t(unsold)}</span>
            ) : null}
          </>,
        );
      })}
      {kept
        ? option(
            kept.id,
            price(kept),
            why ? <span className="block text-[13px] text-destructive">{t(why)}</span> : null,
          )
        : null}
      <div ref={box} tabIndex={-1} className="flex min-w-0 flex-col items-start gap-1 outline-none">
        {/* Always there, so that a reader is told when it gets its text. */}
        <p role="status" data-slot="price-plan-changed" className={planChanged ? HELP : 'sr-only'}>
          {planChanged ? t('trialsPage.price.planChanged') : ''}
        </p>
        {planKey === '' ? (
          <p className={HELP}>{t('trialsPage.price.choosePlan')}</p>
        ) : (
          <>
            {query.isError ? (
              <>
                <p role="alert" className={WARN}>
                  {t('plansPage.prices.failed')}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    // The button goes away while they are read again; the focus stays at its place.
                    box.current?.focus();
                    void query.refetch();
                  }}
                >
                  {t('pageParts.retry')}
                </Button>
              </>
            ) : !data ? (
              <p role="status" className={HELP}>
                {t('plansPage.prices.loading')}
              </p>
            ) : data.mode === null ? (
              <p className={HELP}>{t('trialsPage.price.noKey')}</p>
            ) : lines.length === 0 ? (
              <p className={HELP}>{t('trialsPage.price.noLines')}</p>
            ) : null}
            <p role="status" data-slot="price-pays" className={HELP}>
              {says()}
            </p>
            {why ? <p className={WARN}>{t('trialsPage.price.nobody')}</p> : null}
            <Link
              to="/plans/$planKey"
              params={{ planKey }}
              target="_blank"
              rel="noopener"
              className="text-[13px] font-medium underline underline-offset-4 max-md:flex max-md:min-h-11 max-md:items-center"
            >
              {t('trialsPage.price.toPlan')}
            </Link>
          </>
        )}
      </div>
    </Group>
  );
}

/**
 * Why the own price of a running offer is not sold, by the price's id. One question for each plan that has
 * such an offer; the list does not wait for the answers, and says nothing where there is none.
 */
export function useUnsold(offers: readonly TrialOffer[]): (offer: TrialOffer) => string | null {
  const runs = (offer: TrialOffer) =>
    Boolean(offer.priceId) && offerState(offer, Date.now()) === 'active';
  const plans = [...new Set(offers.filter(runs).map((offer) => offer.planKey))];
  const answers = useQueries({ queries: plans.map((key) => pricesQuery(key)) });
  return (offer) =>
    runs(offer) && offer.priceId
      ? unsoldWhy(answers[plans.indexOf(offer.planKey)]?.data, offer.priceId)
      : null;
}

/** The own price of an offer in its row, and why it is not sold, if so; nothing for the plan's price. */
export function OfferPrice({ offer, unsold }: { offer: TrialOffer; unsold: string | null }) {
  const { t, price } = usePriceWords();
  if (!offer.price) return null;
  return (
    <>
      <span data-slot="offer-price" className="block text-[13px] text-muted-foreground">
        {price(offer.price)}
      </span>
      {unsold ? (
        <span data-slot="offer-unsold" className="block text-[13px] text-destructive">
          {t(unsold)}
        </span>
      ) : null}
    </>
  );
}
