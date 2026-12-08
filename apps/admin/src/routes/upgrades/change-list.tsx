// The change list of one tenant (configuration.md §10.2): what the upgrade changes, adds and
// removes, what is kept because the tenant changed, hid or relies on it, and what is merged (a
// tenant's patch and the template's change, unit by unit; design part 4, 3.4).
import type { ChangeItem, UpgradePlanResult } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Link } from '@tanstack/react-router';

export const GROUPS = ['changed', 'added', 'removed', 'kept', 'merged'] as const;

type Planned = Extract<UpgradePlanResult, { ok: true }>;

export function ChangeGroup({
  group,
  items,
}: {
  group: (typeof GROUPS)[number];
  items: ChangeItem[];
}) {
  const { t } = useTranslation('admin');
  return (
    <section data-slot="change-group" data-group={group} className="flex flex-col gap-1">
      <h4 className="m-0 text-sm font-semibold">
        {t(`upgradesPage.group.${group}`)} ({items.length})
      </h4>
      {items.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('upgradesPage.groupNone')}</p>
      ) : (
        <ul className="m-0 flex flex-col gap-0.5 ps-5 text-sm">
          {items.map((item) => (
            <li key={item.id} data-slot="change-item" data-kind={item.kind} data-key={item.key}>
              <span className="font-medium">{t(`upgradesPage.kind.${item.kind}`, item.kind)}</span>{' '}
              <code>{item.key}</code>
              {item.reason ? (
                <span className="text-muted-foreground">
                  {' '}
                  – {t(`upgradesPage.reason.${item.reason}`)}
                </span>
              ) : null}
              {item.draft ? (
                <span className="text-muted-foreground">
                  {' '}
                  ({t(`upgradesPage.draft.${item.draft}`)})
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The tenant and target of a plan: with them, a plan that has merged items links to its review. */
export interface ReviewLink {
  tenantId: string;
  templateId: string;
  version: number;
}

/** The five groups of one tenant's plan, with what refuses the upgrade, if anything. */
export function ChangeList({ plan, review }: { plan: Planned; review?: ReviewLink }) {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-col gap-3">
      {plan.issues.length > 0 ? (
        <div role="alert" data-slot="plan-issues" className="text-sm text-destructive">
          <p className="m-0 font-medium">{t('upgradesPage.refused')}</p>
          <ul className="m-0 ps-5">
            {plan.issues.map((i) => (
              <li key={`${i.path}:${i.code}`}>
                {i.path}: {i.code}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {plan.items.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{t('upgradesPage.noChanges')}</p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <ChangeGroup
            key={group}
            group={group}
            items={plan.items.filter((i) => i.change === group)}
          />
        ))}
      </div>
      {review && plan.items.some((i) => i.change === 'merged') ? (
        <p className="m-0 text-sm">
          <Link to="/upgrades/review" search={review} data-slot="review-link" className="underline">
            {t('upgradesPage.review')}
          </Link>
        </p>
      ) : null}
      {plan.hasDraft ? (
        <p className="m-0 text-sm text-muted-foreground">{t('upgradesPage.hasDraft')}</p>
      ) : null}
    </div>
  );
}
