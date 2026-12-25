// `/upgrades/review`: one tenant's upgrade to one target version, item by item (design part 4,
// 3.4). Every merged object lists its units with the three versions (the template before, the
// template after, the tenant's); staff keep the tenant's change (the start), take the template's
// value, or drop a unit whose place the template removed. "Apply" sends exactly the choices that
// differ from the start, for this tenant only. Needs the permission `upgrades.run`.
import type {
  ChangeItem,
  MergeUnit,
  UpgradeApplyResult,
  UpgradeNotice,
} from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorCode, issuesOf, meQuery, tenantQuery } from '../../api';
import { ChangeGroup, GROUPS } from './change-list';
import { allowedTakes, applyChoices, type Picks, setBackUnits, type Take, takeOf } from './choices';
import { planQuery } from './queries';
import { describeUnit, foldedHead, isFolded, valueText } from './unit-label';
import { UpgradeNotices } from './upgrade-notices';

export interface ReviewTarget {
  tenantId: string;
  templateId: string;
  version: number;
}

type Outcome =
  | {
      kind: 'done';
      version: number;
      config: number;
      setBack: ReturnType<typeof setBackUnits>;
      notices?: UpgradeNotice[];
    }
  | { kind: 'refused'; code: string; message: string; issues: { path: string; code: string }[] };

export function ReviewPage({ tenantId, templateId, version }: ReviewTarget) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const allowed = me.data?.permissions.includes('upgrades.run') ?? false;
  const canEdit = me.data?.permissions.includes('config.edit') ?? false;
  const complete = tenantId !== '' && templateId !== '' && version > 0;
  const tenant = useQuery({ ...tenantQuery(tenantId), enabled: allowed && complete });
  const plan = useQuery({
    ...planQuery(tenantId, templateId, version),
    enabled: allowed && complete,
  });
  const [picks, setPicks] = useState<Picks>({});
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const apply = useMutation({
    mutationFn: async (): Promise<Outcome> => {
      const planned = plan.data;
      const items = planned?.ok ? planned.items : [];
      const choices = applyChoices(tenantId, items, picks);
      try {
        const answer = await api.upgrades.apply({
          tenantIds: [tenantId],
          target: { templateId, version },
          ...(choices ? { choices } : {}),
        });
        return outcomeOf(answer.results[0]);
      } catch (error) {
        return {
          kind: 'refused',
          code: errorCode(error) ?? 'ERROR',
          message: t('upgradeReview.failed'),
          issues: issuesOf(error),
        };
      }
    },
    onSuccess: async (result) => {
      setOutcome(result);
      if (result.kind === 'done') {
        await queryClient.invalidateQueries({ queryKey: ['upgrades', 'candidates'] });
        await queryClient.invalidateQueries({ queryKey: ['tenants'] });
        await queryClient.invalidateQueries({ queryKey: ['templates'] });
      }
    },
  });

  if (me.data && !allowed) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-xl font-semibold">{t('upgradeReview.title')}</h1>
        <p role="alert" className="m-0 text-sm">
          {t('upgradesPage.notAllowed')}
        </p>
      </div>
    );
  }

  const planned = plan.data;
  const items = planned?.ok ? planned.items : [];
  const merged = items.filter((i) => i.change === 'merged');
  const issues = planned?.ok ? planned.issues : [];
  const done = outcome?.kind === 'done';
  const canApply = planned?.ok === true && issues.length === 0 && !apply.isPending && !done;
  const pick = (objectId: string, unit: string, take: Take) =>
    setPicks((all) => ({ ...all, [objectId]: { ...all[objectId], [unit]: take } }));

  return (
    <div className="flex flex-col gap-4" data-slot="upgrade-review">
      <p className="m-0 text-sm">
        <Link to="/upgrades" className="underline">
          {t('upgradeReview.back')}
        </Link>
      </p>
      <h1 className="text-xl font-semibold">
        {t('upgradeReview.title')}
        {tenant.data ? (
          <span className="ms-2 text-base font-normal text-muted-foreground">
            {tenant.data.name}
          </span>
        ) : null}
      </h1>

      {me.data && !complete ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('upgradeReview.missing')}
        </p>
      ) : null}
      {plan.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('upgradesPage.planFailed')}
        </p>
      ) : null}
      {planned && !planned.ok ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('upgradesPage.cannotPlan', { code: planned.code })}
        </p>
      ) : null}
      {planned?.ok ? (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            {t('upgradesPage.fromTo', { from: planned.from.version, to: planned.to.version })}
          </p>
          {issues.length > 0 ? (
            <div role="alert" data-slot="plan-issues" className="text-sm text-destructive">
              <p className="m-0 font-medium">{t('upgradesPage.refused')}</p>
              <ul className="m-0 ps-5">
                {issues.map((i) => (
                  <li key={`${i.path}:${i.code}`}>
                    {i.path}: {i.code}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <h2 className="m-0 text-lg font-semibold">{t('upgradeReview.merged')}</h2>
          {merged.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">{t('upgradeReview.noMerged')}</p>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">{t('upgradeReview.hint')}</p>
          )}
          {merged.map((item) => (
            <MergedItem key={item.id} item={item} picks={picks} onPick={pick} disabled={done} />
          ))}

          <h2 className="m-0 text-lg font-semibold">{t('upgradeReview.others')}</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {GROUPS.filter((g) => g !== 'merged').map((group) => (
              <ChangeGroup
                key={group}
                group={group}
                items={items.filter((i) => i.change === group)}
              />
            ))}
          </div>

          {outcome === null && issues.length === 0 ? (
            <UpgradeNotices
              tenantId={tenantId}
              notices={planned.notices}
              about="planned"
              canEdit={canEdit}
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={!canApply} onClick={() => apply.mutate()}>
              {t('upgradeReview.apply')}
            </Button>
          </div>
        </>
      ) : null}

      {outcome ? <OutcomeNote outcome={outcome} /> : null}
      {outcome?.kind === 'done' ? (
        <UpgradeNotices
          tenantId={tenantId}
          notices={outcome.notices}
          about="upgraded"
          canEdit={canEdit}
        />
      ) : null}
      {done ? (
        <p className="m-0 text-sm">
          <Link to="/upgrades" className="underline">
            {t('upgradeReview.back')}
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function outcomeOf(result: UpgradeApplyResult | undefined): Outcome {
  if (result?.ok) {
    return {
      kind: 'done',
      version: result.to.version,
      config: result.version,
      setBack: setBackUnits(result.items),
      ...(result.notices ? { notices: result.notices } : {}),
    };
  }
  return {
    kind: 'refused',
    code: result?.code ?? 'ERROR',
    message: result?.message ?? '',
    issues: result?.issues ?? [],
  };
}

function OutcomeNote({ outcome }: { outcome: Outcome }) {
  const { t } = useTranslation('admin');
  if (outcome.kind === 'done') {
    return (
      <div role="status" className="flex flex-col gap-1 text-sm">
        <p data-slot="review-result" data-status="ok" className="m-0 font-medium">
          {t('upgradesPage.upgraded', { version: outcome.version, config: outcome.config })}
        </p>
        {outcome.setBack.length > 0 ? (
          <div data-slot="review-set-back">
            <p className="m-0">{t('upgradeReview.setBack')}</p>
            <ul className="m-0 ps-5">
              {outcome.setBack.map(({ objectId, unit }) => {
                const name = describeUnit(unit);
                return (
                  <li key={`${objectId}:${unit}`}>
                    {t(`upgradeReview.unit.${name.key}`, name.values)}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </div>
    );
  }
  return (
    <div
      role="alert"
      data-slot="review-result"
      data-status="failed"
      className="flex flex-col gap-1 text-sm text-destructive"
    >
      <p className="m-0 font-medium">
        {t('upgradesPage.notUpgraded', { code: outcome.code, message: outcome.message })}
      </p>
      {outcome.issues.length > 0 ? (
        <ul className="m-0 ps-5">
          {outcome.issues.map((i) => (
            <li key={`${i.path}:${i.code}`}>
              {i.path}: {i.code}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function MergedItem({
  item,
  picks,
  onPick,
  disabled,
}: {
  item: ChangeItem;
  picks: Picks;
  onPick: (objectId: string, unit: string, take: Take) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation('admin');
  return (
    <section
      data-slot="review-item"
      data-kind={item.kind}
      data-key={item.key}
      className="flex flex-col gap-2 rounded-md border p-3"
    >
      <h3 className="m-0 text-base font-semibold">
        {t(`upgradesPage.kind.${item.kind}`, item.kind)} <code>{item.key}</code>
      </h3>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {(item.units ?? []).map((unit) => (
          <UnitRow
            key={unit.unit}
            objectId={item.id}
            unit={unit}
            take={takeOf(picks, item.id, unit)}
            onPick={onPick}
            disabled={disabled}
          />
        ))}
      </ul>
    </section>
  );
}

function UnitRow({
  objectId,
  unit,
  take,
  onPick,
  disabled,
}: {
  objectId: string;
  unit: MergeUnit;
  take: Take;
  onPick: (objectId: string, unit: string, take: Take) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation('admin');
  const name = describeUnit(unit.unit);
  const label = t(`upgradeReview.unit.${name.key}`, name.values);
  return (
    <li
      data-slot="review-unit"
      data-unit={unit.unit}
      data-status={unit.status}
      className="flex flex-col gap-2 border-t pt-2 first:border-t-0 first:pt-0"
    >
      <p className="m-0 text-sm">
        <span className="font-medium">{label}</span>{' '}
        <span className="text-muted-foreground">– {t(`upgradeReview.status.${unit.status}`)}</span>
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Value slot="base" label={t('upgradeReview.base')} value={unit.base} />
        <Value slot="template" label={t('upgradeReview.template')} value={unit.template} />
        <Value slot="tenant" label={t('upgradeReview.tenant')} value={unit.tenant} />
      </div>
      <fieldset className="m-0 flex flex-wrap gap-4 border-0 p-0 text-sm" disabled={disabled}>
        <legend className="sr-only">{t('upgradeReview.choiceFor', { unit: label })}</legend>
        {allowedTakes(unit.status).map((option) => (
          <label key={option} className="flex items-center gap-1">
            <input
              type="radio"
              name={`${objectId}:${unit.unit}`}
              value={option}
              checked={take === option}
              onChange={() => onPick(objectId, unit.unit, option)}
            />
            {t(`upgradeReview.take.${option}`)}
          </label>
        ))}
      </fieldset>
    </li>
  );
}

/** One of the three values: text only (it is tenant data), folded when long; "none" when missing. */
function Value({
  slot,
  label,
  value,
}: {
  slot: 'base' | 'template' | 'tenant';
  label: string;
  value: unknown;
}) {
  const { t } = useTranslation('admin');
  const text = valueText(value);
  const folded = text !== undefined && isFolded(text);
  return (
    <div data-slot="review-value" data-which={slot} className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {text === undefined ? (
        <span className="text-sm italic">{t('upgradeReview.none')}</span>
      ) : folded ? (
        <details className="text-sm">
          <summary className="cursor-pointer break-all">{foldedHead(text)}</summary>
          <pre className="m-0 whitespace-pre-wrap break-all text-xs">{text}</pre>
        </details>
      ) : (
        <code className="whitespace-pre-wrap break-all text-sm">{text}</code>
      )}
    </div>
  );
}
