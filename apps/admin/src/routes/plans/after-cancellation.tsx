// "After a cancellation" of a plan (TOF3S11, Q42.306): the offer a company can go on with once its last paid day is
// over. The offers that can be named, how the named one is called, and what is wrong with it now; for the form of
// a plan and for the line on its page. Which offer may be named is the server's answer (`plans.save`); this only
// leaves out of the choice what it would refuse.
import type { Plan, TrialOffer } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { useOfferName } from '../trials/offer-fields';
import { offerState, offersQuery } from '../trials/queries';
import { familyOf, rowsOf } from '../trials/versions';
import { plansListQuery } from './queries';

/** The feature without which no company is told of an offer, nor can take one. */
const FEATURE = 'billing.offers';

/** `gone`: nobody can take it, its own plan may be retired too. `full`: nobody new can. Null: it can be taken. */
function problemOf(offer: TrialOffer | undefined, plans: readonly Plan[]): 'gone' | 'full' | null {
  if (!offer || offer.offered === false || offer.cardRequired || offer.days !== undefined) {
    return 'gone';
  }
  // (One that is not known is not judged: the list may still be on its way.)
  if (plans.some((plan) => plan.key === offer.planKey && plan.status !== 'active')) return 'gone';
  const state = offerState(offer, Date.now());
  return state === 'usedUp' ? 'full' : state === 'active' ? null : 'gone';
}

/** The offers a plan can name, and the words for one; read while `enabled`. */
export function useAfterCancellation(enabled: boolean) {
  const { t } = useTranslation('admin');
  const nameOf = useOfferName();
  const offers = useQuery({ ...offersQuery({}), enabled, refetchOnMount: 'always' });
  // For the plans the offers are on, which may be retired.
  const plans = useQuery({ ...plansListQuery(), enabled, refetchOnMount: false }).data?.plans ?? [];
  const listed = rowsOf(offers.data?.offers ?? []).map((row) => row.offer);
  const find = (family: string) => listed.find((offer) => familyOf(offer) === family);
  const known = offers.data !== undefined;
  // Nor of one that an older list lacks, while the last reading failed: it may have been made since.
  const unread = (family: string) => !known || (offers.isError && !find(family));
  return {
    /** The list is here; without it nothing is said of the offer that is named. */
    known,
    listed: (family: string) => find(family) !== undefined,
    failed: !known && offers.isError,
    choices: listed
      .filter((offer) => problemOf(offer, plans) !== 'gone')
      .map((offer) => ({ family: familyOf(offer), name: nameOf(offer, plans) })),
    /** Without the list nothing is known of it, and nothing is said against it. */
    nameOf: (family: string): string => {
      if (unread(family)) return t('plansPage.after.chosen');
      const offer = find(family);
      return offer ? nameOf(offer, plans) : t('trialsPage.unknownOffer');
    },
    problem: (family: string) => (unread(family) ? null : problemOf(find(family), plans)),
    unread,
  };
}

/** What the page of a plan says of it. An older server does not say what follows, and nothing is claimed. */
export function AfterCancellation({ plan }: { plan: Plan }) {
  const { t } = useTranslation('admin');
  const family = plan.nextFamily;
  const after = useAfterCancellation(typeof family === 'string');
  if (family === undefined) return null;
  const said = () => {
    if (family === null) return [t('plansPage.after.saysNone')];
    if (after.unread(family)) {
      return after.known || after.failed ? [t('plansPage.after.saysUnread')] : [];
    }
    const problem = after.problem(family);
    const offer = after.nameOf(family);
    if (problem === 'gone') {
      return [
        after.listed(family)
          ? t('plansPage.after.saysGone', { offer })
          : t('plansPage.after.saysGonePlain'),
      ];
    }
    return [
      t('plansPage.after.says', { offer }),
      ...(problem ? [t(`plansPage.after.${problem}`)] : []),
      ...(lacksFeature(plan) ? [t('plansPage.after.noFeature')] : []),
    ];
  };
  return (
    <p className="m-0 break-words text-sm" data-slot="plan-after">
      {said().join(' ')}
    </p>
  );
}

/** Of a new plan too: it has no feature yet. */
export const lacksFeature = (plan: Plan | null): boolean => !plan?.features.includes(FEATURE);
