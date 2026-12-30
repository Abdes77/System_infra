// The customers of one upgrade in waves with the filters by state and wave, and the small parts
// that the report above them draws too. Everything comes by props (QU19.20).
import type { RolloutTargetEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { type ReactNode, useRef } from 'react';
import { LoadMore, useKeepFocus } from '../../../views/care/keep-focus';
import type { WaveSearch } from '../../../views/care/routes';
import { PageState } from '../../../views/page-parts';
import { useFormat } from '../../operations/format';
import { targetReason, waveName } from './words';

export interface TargetsViewProps {
  filter: WaveSearch;
  /** The states of a customer, as the server names them. */
  states: readonly RolloutTargetEntry['state'][];
  onFilter: (filter: WaveSearch) => void;
  /** The waves of the upgrade, to filter by. */
  waves: readonly number[];
  planning: boolean;
  list: Read<readonly RolloutTargetEntry[]>;
  /** Another page of the list; null when there is none. */
  more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
}

const SELECT =
  'h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function TargetsView(props: TargetsViewProps) {
  const { filter, states, onFilter, waves, planning, list, more } = props;
  const { t } = useTranslation('admin');
  const rows = useRef<HTMLUListElement>(null);
  const keepFocus = useKeepFocus();
  const filtered = filter.state !== undefined || filter.wave !== undefined;
  // A wave of the address that the upgrade does not have stays chosen, so that it can be left.
  const offered =
    filter.wave === undefined || waves.includes(filter.wave)
      ? waves
      : [...waves, filter.wave].sort((a, b) => a - b);
  return (
    <section
      {...keepFocus}
      aria-labelledby="wave-targets-title"
      tabIndex={-1}
      className="flex min-w-0 flex-col gap-3 outline-none"
    >
      <h2 id="wave-targets-title" className="m-0 text-lg font-bold">
        {t('wave.targets.title')}
      </h2>
      <div className="flex flex-wrap gap-3">
        <label className="flex w-fit max-w-full flex-col gap-1 text-sm">
          {t('wave.targets.byState')}
          <select
            className={SELECT}
            value={filter.state ?? ''}
            onChange={(event) => {
              const state = states.find((known) => known === event.target.value);
              const { state: _, ...rest } = filter;
              onFilter(state ? { ...rest, state } : rest);
            }}
          >
            <option value="">{t('waves.allStates')}</option>
            {states.map((state) => (
              <option key={state} value={state}>
                {t(`wave.targetState.${state}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex w-fit max-w-full flex-col gap-1 text-sm">
          {t('wave.targets.byWave')}
          <select
            className={SELECT}
            value={filter.wave ?? ''}
            onChange={(event) => {
              const { wave: _, ...rest } = filter;
              const { value } = event.target;
              onFilter(value === '' ? rest : { ...rest, wave: Number(value) });
            }}
          >
            <option value="">{t('wave.targets.allWaves')}</option>
            {offered.map((wave) => (
              <option key={wave} value={wave}>
                {waveName(wave, t)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Stale read={list} />
      <PageState
        query={withoutOld(list)}
        loading={t('wave.targets.loading')}
        failed={t('wave.targets.failed')}
        empty={(items) =>
          items.length > 0
            ? null
            : filtered
              ? {
                  title: t('wave.targets.noneFiltered'),
                  text: t('wave.targets.noneFilteredText'),
                  action: { label: t('wave.targets.showAll'), onSelect: () => onFilter({}) },
                }
              : {
                  title: t('wave.targets.none'),
                  text: t(planning ? 'wave.targets.nonePlanning' : 'wave.targets.noneText'),
                }
        }
      >
        {(items) => (
          <ul
            ref={rows}
            aria-label={t('wave.targets.listLabel')}
            className="m-0 flex list-none flex-col gap-3 p-0"
          >
            {items.map((target) => (
              <Row key={target.tenantId} target={target} />
            ))}
          </ul>
        )}
      </PageState>
      <LoadMore
        more={list.data ? more : null}
        label={t('waves.more')}
        failed={t('wave.targets.moreFailed')}
        rows={rows}
      />
    </section>
  );
}

const CHANGES = ['added', 'changed', 'removed', 'kept', 'merged'] as const;

function Row({ target }: { target: RolloutTargetEntry }) {
  const { t } = useTranslation('admin');
  const { reason, issues, message } = targetReason(target, t);
  const { summary } = target;
  return (
    <li
      data-target={target.tenantId}
      // Holds no control: "Load more" hands the focus to the first new customer by program.
      tabIndex={-1}
      className="grid min-w-0 gap-3 rounded-[14px] border bg-card p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_minmax(0,2fr)]"
    >
      <Cell label={t('wave.targets.customer')}>
        <span className="font-semibold">{target.name ?? t('wave.targets.deleted')}</span>
        <span className="text-muted-foreground">{target.subdomain ?? target.tenantId}</span>
      </Cell>
      <Cell label={t('waves.column.state')}>
        <Badge variant="outline" className="w-fit whitespace-normal">
          {t(`wave.targetState.${target.state}`)}
        </Badge>
        <span>{target.wave === null ? t('wave.targets.noWave') : waveName(target.wave, t)}</span>
      </Cell>
      <Cell label={t('wave.targets.from')}>
        <span>
          {target.fromVersion === null
            ? t('wave.targets.unknownVersion')
            : t('waves.versionN', { version: target.fromVersion })}
        </span>
      </Cell>
      <Cell label={t('wave.targets.changes')}>
        {summary ? (
          CHANGES.map((change) => (
            <span key={change}>
              {t(`wave.targets.change.${change}`, { count: summary[change] })}
            </span>
          ))
        ) : (
          <span className="text-muted-foreground">{t('wave.targets.noChangeList')}</span>
        )}
      </Cell>
      {reason === null && issues.length === 0 && message === null ? null : (
        <Cell label={t('wave.targets.why')}>
          {reason === null ? null : <span>{reason}</span>}
          {message === null ? null : <span className="text-muted-foreground">{message}</span>}
          {issues.length > 0 ? (
            <ul className="m-0 ps-5">
              {issues.map((issue, at) => (
                <li key={at}>
                  {issue.path === '' ? null : (
                    <>
                      <code dir="ltr" className="break-all">
                        {issue.path}
                      </code>
                      {': '}
                    </>
                  )}
                  {issue.text}
                </li>
              ))}
            </ul>
          ) : null}
        </Cell>
      )}
    </li>
  );
}

/** One read of the server: its states, and since when it could not be read again. */
export interface Read<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  refetch: () => unknown;
  /** The time (ms) of the answer that is shown when the newest read failed, else null. */
  staleSince: number | null;
  /** The newest read was refused: the page says so, this file asks no error what it is. */
  refused: boolean;
}

/** An older answer stands there. A refusal is none: `PageState` takes the answer away and says why. */
const isOld = (read: Read<unknown>) => read.staleSince !== null && !read.refused;

/** For the `PageState` below a `Stale`: what that one says is not said once more. */
export const withoutOld = <T,>(read: Read<T>): Read<T> =>
  isOld(read) ? { ...read, isError: false } : read;

/** Says of when the answer is that is still drawn, because the newest read failed. */
export function Stale({ read }: { read: Read<unknown> }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  if (read.staleSince === null || !isOld(read)) return null;
  return (
    <div role="alert" data-slot="stale" className="flex flex-wrap items-center gap-3">
      <p className="m-0 text-sm">
        {t('wave.stale', { time: when(new Date(read.staleSince).toISOString()) })}
      </p>
      <Button type="button" variant="outline" onClick={() => void read.refetch()}>
        {t('pageParts.retry')}
      </Button>
    </div>
  );
}

/** A value with its label. */
export function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-sm break-words">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
