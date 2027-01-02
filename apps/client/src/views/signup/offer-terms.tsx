// What a signup gives and costs, read before anything is paid or confirmed: the answer of
// `signup.terms`, and nothing of an offer is written into the page. After `signup.start`, `trial`
// holds what that answer says of the days and the card; where it differs from the terms read
// before, the page says so. The days and the unpaid end are worded otherwise before `start` than
// after it, so that the form is not taken for the step that follows it.
import { formatMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { Terms } from './terms';

/** The catalog names of what an offer can leave out of the standard plan; a key is never shown. */
export const FEATURE_NAMES: Readonly<Record<string, string>> = {
  core: 'core',
  builder: 'builder',
  'editor.visual': 'visualEditor',
  'records.csv': 'csv',
  'ai.chat': 'aiChat',
  'domains.custom': 'ownDomain',
  'records.pdf': 'pdf',
  'records.search': 'search',
};

/** The names of feature keys that are left out, each once, in the words of the catalog. */
const leftOutNames = (keys: readonly string[], t: (key: string) => string): string[] => [
  ...new Set(keys.map((key) => t(`signup.feature.${FEATURE_NAMES[key] ?? 'other'}`))),
];

export function TermsView({
  id,
  terms,
  trial,
}: {
  id: string;
  terms: Terms;
  /** What `signup.start` answered. */
  trial?: { days: number | null; card: boolean };
}) {
  const { t, i18n } = useTranslation('billing');
  const { plan, offer, price, seats, total, seller } = terms;
  const inLanguage = (map: Record<string, string> | undefined) =>
    map?.[i18n.language] ?? map?.en ?? '';
  const differs =
    trial !== undefined &&
    (offer === null || offer.days !== trial.days || offer.cardRequired !== trial.card);
  const free = trial !== undefined || offer !== null;
  const days = trial ? trial.days : (offer?.days ?? null);
  const card = trial ? trial.card : (offer?.cardRequired ?? true);
  // No end and no card: nothing is charged and nothing follows, so a price is that of a later choice.
  const endless = free && days === null && !card;
  // What follows depends on the card and on the end: where the answer has another rule, it counts.
  const otherRule =
    trial !== undefined &&
    (trial.card !== offer?.cardRequired || (trial.days === null) !== (offer.days === null));
  const after = endless
    ? null
    : otherRule
      ? { kind: card ? 'charged' : 'read_only', title: undefined }
      : terms.after;
  const leftOut = leftOutNames(offer?.featuresOff ?? [], t);
  const money = (amount: number, currency: string) =>
    formatMoney({ amount, currency: currency.toUpperCase() }, i18n.language);
  const perSeat =
    price &&
    t(price.interval === 'year' ? 'change.perYear' : 'change.perMonth', {
      price: money(price.amount, price.currency),
    });
  const next = after?.kind === 'next_offer' ? inLanguage(after.title) : '';
  const description = inLanguage(plan.description);
  const title = inLanguage(offer?.title);
  const text = inLanguage(offer?.description);

  return (
    <div id={id} className="flex min-w-0 flex-col gap-2 break-words text-sm">
      {differs ? (
        <p role="alert" className="font-medium text-destructive">
          {t('signup.startDiffers')}
        </p>
      ) : null}
      <div>
        <p className="font-medium">{t('signup.planLine', { plan: plan.name || plan.key })}</p>
        {description ? <p className="text-muted-foreground">{description}</p> : null}
      </div>
      {title || text ? (
        <div>
          {title ? <p className="font-medium">{title}</p> : null}
          {text ? <p className="text-muted-foreground">{text}</p> : null}
        </div>
      ) : null}
      <p className="font-medium">
        {!free
          ? t('signup.noFreeDays')
          : days === null
            ? t('signup.termsNoEnd')
            : t(trial ? 'signup.termsDays' : 'signup.freeFor', { count: days })}
      </p>
      <p>{t(card ? 'signup.cardNeeded' : 'signup.cardNotNeeded')}</p>
      {leftOut.length > 0 ? (
        <div>
          <p>{t('signup.leftOut')}</p>
          <ul className="list-disc ps-5 text-muted-foreground">
            {leftOut.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {offer && offer.limits.seats !== null ? (
        <p>{t('signup.limitSeats', { count: offer.limits.seats })}</p>
      ) : null}
      {offer && offer.limits.records !== null ? (
        <p>{t('signup.limitRecords', { count: offer.limits.records })}</p>
      ) : null}
      {offer?.kinds ? <p>{t('signup.limitKinds')}</p> : null}
      {price ? (
        <div data-slot="signup-terms-price">
          <p>{endless ? t('signup.priceLater', { price: perSeat }) : perSeat}</p>
          {total !== null && !endless ? (
            <p className="font-medium" data-slot="signup-terms-total">
              {t(price.interval === 'year' ? 'signup.totalYear' : 'signup.totalMonth', {
                count: seats,
                price: money(total, price.currency),
              })}
            </p>
          ) : null}
          {price.tax !== 'inclusive' ? (
            <p className="text-muted-foreground">{t('signup.taxAdded')}</p>
          ) : null}
        </div>
      ) : terms.unsold ? (
        <p className="text-destructive">{t('signup.offerUnsold')}</p>
      ) : endless ? null : terms.priceUnknown ? (
        <p>{t('signup.priceUnknown')}</p>
      ) : card ? (
        <p className="text-destructive">{t('signup.planUnpayable')}</p>
      ) : (
        <p>{t('signup.noPriceNow')}</p>
      )}
      {/* Without a price where one is needed nothing can be confirmed: what would follow is not said. */}
      {after && !(price === null && (card || terms.unsold)) ? (
        <div className="text-muted-foreground">
          <p>
            {next
              ? t('signup.nextOffer', { title: next })
              : t(
                  after.kind === 'read_only'
                    ? trial
                      ? 'signup.termsUnpaid'
                      : 'signup.unpaidLater'
                    : after.kind !== 'charged'
                      ? 'signup.termsAfterOther'
                      : days === null
                        ? 'signup.termsCharged'
                        : 'signup.termsCard',
                )}
          </p>
          {after.title && !next ? <p>{inLanguage(after.title)}</p> : null}
        </div>
      ) : null}
      {seller ? <p className="text-muted-foreground">{t('signup.seller', { seller })}</p> : null}
    </div>
  );
}
