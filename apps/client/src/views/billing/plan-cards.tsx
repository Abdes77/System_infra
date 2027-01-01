// The plans of `/billing` as radio cards (TUI08, QU08.9, board 28): name, description in the
// user's language, price per seat as the server sends it, seat range. The workspace's own plan says
// when its price is kept from before (TOF2S09). A plan without a price, a plan in another currency
// than the subscription and a present plan that the server does not list (it was retired) cannot be
// chosen and say why. The one amount worked out here is a total of `ToPayLines`.
import { formatMoney } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { cn } from '@erp/ui';
import type { api } from '../../api';

export type Plans = Awaited<ReturnType<typeof api.billing.plans>>;
export type ToPay = NonNullable<Awaited<ReturnType<typeof api.billing.status>>['toPay']>;
type Plan = Plans['plans'][number];

/** The name of a plan; its key when it is not in the public list. */
export const planNameOf = (plans: Plans, key: string): string =>
  plans.plans.find((plan) => plan.key === key)?.name || key;

const choosable = (plan: Plan | undefined): boolean =>
  plan !== undefined && plan.price !== null && !plan.otherCurrency;

export const mayChoose = (plans: Plans, key: string): boolean =>
  choosable(plans.plans.find((plan) => plan.key === key));

export const mayChooseAny = (plans: Plans): boolean => plans.plans.some(choosable);

/**
 * The plan `key` does not include everything the workspace's plan has now (for a plan that is not
 * listed: everything the workspace can use). Only said; the server decides what works.
 */
export const lacksFeatures = (plans: Plans, key: string, usable: readonly string[]): boolean => {
  const featuresOf = (planKey: string) =>
    plans.plans.find((plan) => plan.key === planKey)?.features;
  const after = featuresOf(key) ?? [];
  return (featuresOf(plans.current.planKey) ?? usable).some((name) => !after.includes(name));
};

function Card({
  plan,
  planKey,
  current,
  unread,
  checked,
  onChoose,
}: {
  /** `undefined`: the workspace's plan, which is not in the public list. */
  plan: Plan | undefined;
  planKey: string;
  current: boolean;
  /** No price can also mean that the one on the workspace's subscription cannot be read now. */
  unread: boolean;
  checked: boolean;
  onChoose: () => void;
}) {
  const { t, i18n } = useTranslation('billing');
  const id = `billing-plan-${planKey}`;
  const price = plan?.price;
  const open = choosable(plan);
  const description = plan
    ? (plan.description[i18n.language] ?? plan.description.en ?? '')
    : undefined;
  return (
    <label
      htmlFor={id}
      data-plan={planKey}
      className={cn(
        'flex min-h-11 min-w-0 flex-[1_1_220px] items-start gap-2.5 rounded-xl bg-card p-3.5 text-card-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
        checked ? 'border-2 border-primary' : 'm-px border border-border',
        open ? 'cursor-pointer' : '',
      )}
    >
      <input
        id={id}
        type="radio"
        name="billing-plan"
        className="mt-0.5 size-4 shrink-0 accent-primary"
        checked={checked}
        disabled={!open}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-detail`}
        onChange={onChoose}
      />
      <span className="flex min-w-0 flex-col gap-0.5 break-words">
        <span id={`${id}-name`} className="text-[15px] font-bold">
          {plan?.name || planKey}
        </span>
        <span id={`${id}-detail`} className="flex flex-col gap-0.5 text-[13px] leading-snug">
          {current ? <span className="font-semibold">{t('change.yourPlan')}</span> : null}
          {description ? <span className="text-muted-foreground">{description}</span> : null}
          {price ? (
            <span data-slot="plan-price">
              {t(price.interval === 'year' ? 'change.perYear' : 'change.perMonth', {
                price: formatMoney(
                  { amount: price.unitAmount, currency: price.currency.toUpperCase() },
                  i18n.language,
                ),
              })}
            </span>
          ) : (
            <span className="text-muted-foreground">
              {t(!plan ? 'change.notAnew' : unread ? 'change.priceUnread' : 'change.noPrice')}
            </span>
          )}
          {price && plan?.held ? <span data-slot="plan-held">{t('change.held')}</span> : null}
          {price && !open ? (
            <span className="text-muted-foreground">{t('change.otherCurrency')}</span>
          ) : null}
          {plan ? (
            <span className="text-muted-foreground">
              {plan.seatMax === null
                ? t('change.seatsFrom', { min: plan.seatMin })
                : t('change.seatRange', { min: plan.seatMin, max: plan.seatMax })}
            </span>
          ) : null}
        </span>
      </span>
    </label>
  );
}

/**
 * What paying would cost, beside the button that pays, for a company without a subscription: the
 * price per seat, the total for the seats in the field and what the signup says about tax and the
 * seller. All of it is `toPay` of `billing.status`; for another number of seats the total follows by
 * `unitAmount`, and the payment page has the last word. Without a number in the field there is no
 * total.
 */
export function ToPayLines({ id, toPay, seats }: { id: string; toPay: ToPay; seats: number }) {
  const { t, i18n } = useTranslation('billing');
  const { unitAmount, currency, interval, tax, seller } = toPay;
  const money = (amount: number) =>
    formatMoney({ amount, currency: currency.toUpperCase() }, i18n.language);
  const total = seats === toPay.seats ? toPay.total : unitAmount * seats;
  const countable = Number.isInteger(seats) && seats >= 1 && Number.isSafeInteger(total);
  return (
    <div id={id} data-slot="billing-to-pay" className="flex flex-col gap-1 break-words text-sm">
      <p className="m-0">
        {t(interval === 'year' ? 'change.perYear' : 'change.perMonth', {
          price: money(unitAmount),
        })}
      </p>
      {countable ? (
        <p className="m-0 font-medium" data-slot="billing-to-pay-total">
          {t(interval === 'year' ? 'signup.totalYear' : 'signup.totalMonth', {
            count: seats,
            price: money(total),
          })}
        </p>
      ) : null}
      {tax !== 'inclusive' ? (
        <p className="m-0 text-muted-foreground">{t('signup.taxAdded')}</p>
      ) : null}
      {seller ? (
        <p className="m-0 text-muted-foreground">{t('signup.seller', { seller })}</p>
      ) : null}
    </div>
  );
}

export function PlanCards({
  plans,
  chosen,
  onChoose,
}: {
  plans: Plans;
  chosen: string | undefined;
  onChoose: (planKey: string) => void;
}) {
  const { t } = useTranslation('billing');
  const own = plans.current.planKey;
  const listed = plans.plans.some((plan) => plan.key === own);
  return (
    <fieldset className="m-0 flex min-w-0 flex-wrap gap-3 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-medium">{t('change.plans')}</legend>
      {listed ? null : (
        <Card
          plan={undefined}
          planKey={own}
          current
          unread={false}
          checked={false}
          onChoose={() => {}}
        />
      )}
      {plans.plans.map((plan) => (
        <Card
          key={plan.key}
          plan={plan}
          planKey={plan.key}
          current={plan.key === own}
          // Without a subscription there is none to read: the plan then has no price.
          unread={plan.key === own && plan.price === null && plans.current.seats !== null}
          checked={plan.key === chosen}
          onChoose={() => onChoose(plan.key)}
        />
      ))}
    </fieldset>
  );
}
