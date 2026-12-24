// What `/upgrades/waves` draws: the upgrades in waves with the filter by state, and the form of a
// new one. Everything comes by props (QU19.20): this file and what it imports know neither the
// staff API nor the router, so that it can become the block `console.rollouts`.
import type { RolloutEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button, cn, inAppHref } from '@erp/ui';
import type { ReactNode } from 'react';
import { PageState } from '../../views/page-parts';
import { useFormat } from '../operations/format';
import { WaveForm, type WaveFormProps } from './form';

export interface WaveItem {
  rollout: RolloutEntry;
  /** The template's name, or its id for a reader who may not read templates. */
  template: string;
  /** Who made it, in words. */
  createdBy: string;
  href: string;
}

export interface WavesViewProps {
  state: RolloutEntry['state'] | null;
  states: readonly RolloutEntry['state'][];
  onState: (state: RolloutEntry['state'] | null) => void;
  list: {
    data: readonly WaveItem[] | undefined;
    error: unknown;
    isError: boolean;
    refetch: () => unknown;
  };
  /** Another page of the list; null when there is none. */
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  /** Opens the form; null for a reader who cannot create. */
  onNew: (() => void) | null;
  /** The permission's name when the role may not read templates, else null. */
  noTemplates: string | null;
  form: WaveFormProps | null;
  /** Opens an address of the app; other clicks on a link stay with the browser. */
  onNavigate: (href: string) => void;
}

export function WavesView(props: WavesViewProps) {
  const { t } = useTranslation('admin');
  const { state, list, more, onNew } = props;
  return (
    <>
      {props.noTemplates === null ? null : (
        <p data-slot="read-only" className="m-0 text-sm text-muted-foreground">
          {t('waves.noTemplates', { permission: props.noTemplates })}
        </p>
      )}
      <label className="flex w-fit max-w-full flex-col gap-1 text-sm">
        {t('waves.filter')}
        <select
          className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={state ?? ''}
          onChange={(e) =>
            props.onState(props.states.find((known) => known === e.target.value) ?? null)
          }
        >
          <option value="">{t('waves.allStates')}</option>
          {props.states.map((known) => (
            <option key={known} value={known}>
              {t(`waves.state.${known}`)}
            </option>
          ))}
        </select>
      </label>
      <PageState
        query={list}
        loading={t('waves.loading')}
        failed={t('waves.failed')}
        empty={(items) =>
          items.length > 0
            ? null
            : state
              ? {
                  title: t('waves.empty.filtered'),
                  text: t('waves.empty.filteredText'),
                  action: { label: t('waves.empty.showAll'), onSelect: () => props.onState(null) },
                }
              : {
                  title: t('waves.empty.none'),
                  text: t('waves.empty.noneText'),
                  ...(onNew ? { action: { label: t('waves.new'), onSelect: onNew } } : {}),
                }
        }
      >
        {(items) => (
          <ul aria-label={t('waves.listLabel')} className="m-0 flex list-none flex-col gap-3 p-0">
            {items.map((item) => (
              <Row key={item.rollout.id} item={item} onNavigate={props.onNavigate} />
            ))}
          </ul>
        )}
      </PageState>
      {more && list.data ? (
        <div className="flex flex-col items-center gap-2">
          {more.failed ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('waves.moreFailed')}
            </p>
          ) : null}
          <Button
            type="button"
            variant="outline"
            aria-disabled={more.busy || undefined}
            aria-busy={more.busy}
            onClick={() => (more.busy ? undefined : more.onLoad())}
          >
            {t('waves.more')}
          </Button>
        </div>
      ) : null}
      {props.form ? <WaveForm {...props.form} /> : null}
    </>
  );
}

/** A value with its label. */
function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-sm break-words">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

function Row({
  item: { rollout, template, createdBy, href },
  onNavigate,
}: {
  item: WaveItem;
  onNavigate: (href: string) => void;
}) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const { planKeys, regions, tenantIds, excludeTenantIds } = rollout.selector;
  const whom = [
    ...(planKeys ? [t('waves.whom.plans', { names: planKeys.join(', ') })] : []),
    ...(regions ? [t('waves.whom.regions', { names: regions.join(', ') })] : []),
    ...(tenantIds ? [t('waves.whom.chosen', { count: tenantIds.length })] : []),
  ];
  return (
    <li
      data-rollout={rollout.id}
      className="grid min-w-0 gap-3 rounded-[14px] border bg-card p-4 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))] xl:items-center"
    >
      <a
        href={href}
        className="flex min-h-11 min-w-0 items-center rounded-md text-sm font-semibold break-words underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        onClick={(event) => {
          const path = inAppHref(event);
          if (path === null) return;
          event.preventDefault();
          onNavigate(path);
        }}
      >
        {t('waves.name', { template, version: rollout.targetVersion })}
      </a>
      <Cell label={t('waves.column.state')}>
        <Badge variant="outline" className={cn('w-fit', 'whitespace-normal')}>
          {t(`waves.state.${rollout.state}`)}
        </Badge>
      </Cell>
      <Cell label={t('waves.column.customers')}>
        <span>{whom.length > 0 ? whom.join('; ') : t('waves.whom.everybody')}</span>
        {excludeTenantIds?.length ? (
          <span className="text-muted-foreground">
            {t('waves.whom.excluded', { count: excludeTenantIds.length })}
          </span>
        ) : null}
      </Cell>
      <Cell label={t('waves.column.wave')}>
        <span>
          {rollout.currentWave === null
            ? t('waves.noWave')
            : t('waves.waveN', { wave: rollout.currentWave })}
        </span>
      </Cell>
      <Cell label={t('waves.column.made')}>
        <span>{t('waves.madeBy', { who: createdBy })}</span>
        <span className="text-muted-foreground">{when(rollout.createdAt)}</span>
      </Cell>
    </li>
  );
}
