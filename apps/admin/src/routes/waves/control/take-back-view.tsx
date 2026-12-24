// Taking an upgrade in waves back: from whom (all, one wave, chosen customers), how far it is, and
// whom the server refused. Everything comes by props (QU19.20).
import type { RolloutDetail, RolloutTargetEntry } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox } from '@erp/ui';
import { useEffect, useState } from 'react';
import { ChoiceRow, PageState } from '../../../views/page-parts';
import { type Read, Stale } from '../wave/targets-view';
import { waveName } from '../wave/words';
import type { Whom } from './questions';
import { BUSY_REPEATS, BUSY_WAIT_MS, type TakeBackEnd, type TakeBackProgress } from './take-back';

export interface TakeBackViewProps {
  rollout: RolloutDetail;
  /** The customers who have the version, read while `onChoosing(true)` holds. */
  applied: {
    list: Read<readonly RolloutTargetEntry[]>;
    more: { busy: boolean; failed: boolean; onLoad: () => void } | null;
  };
  onChoosing: (choosing: boolean) => void;
  onAsk: (whom: Whom) => void;
}

const FROM = ['all', 'wave', 'chosen'] as const;

export function TakeBackView({ rollout, applied, onChoosing, onAsk }: TakeBackViewProps) {
  const { t } = useTranslation('admin');
  // Nothing is chosen beforehand, also after a taking back: "everybody" is only sent when somebody
  // said so, never because an earlier choice was gone.
  const [from, setFrom] = useState<Whom['from'] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const { list, more } = applied;
  // The list is read only while this stands and asks for it.
  useEffect(() => {
    onChoosing(from === 'chosen');
    return () => onChoosing(false);
  }, [from, onChoosing]);

  const waves = rollout.waves.filter((wave) => wave.applied > 0).map((wave) => wave.wave);
  const wave = picked !== null && waves.includes(picked) ? picked : null;
  // Who no longer has the version is no longer in the list, and so not chosen either.
  const customers = (list.data ?? []).filter((customer) => ticked.has(customer.tenantId));
  const whom: Whom | null =
    from === 'all'
      ? { from }
      : from === 'wave'
        ? wave === null
          ? null
          : { from, wave }
        : from === null || customers.length === 0
          ? null
          : { from, customers };
  return (
    <section
      aria-labelledby="take-back-title"
      data-slot="take-back"
      className="flex min-w-0 flex-col gap-3 rounded-[14px] border bg-card p-4"
    >
      <h2 id="take-back-title" className="m-0 text-lg font-bold">
        {t('wavesRun.takeBack.title')}
      </h2>
      <p className="m-0 text-sm">
        {t('wavesRun.takeBack.intro', { count: rollout.counts.applied })}
      </p>
      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">{t('wavesRun.takeBack.whom')}</legend>
        {FROM.map((one) => (
          <ChoiceRow
            key={one}
            control={
              <input
                type="radio"
                name="take-back-from"
                value={one}
                checked={from === one}
                onChange={() => setFrom(one)}
              />
            }
          >
            {t(`wavesRun.takeBack.from.${one}`)}
          </ChoiceRow>
        ))}
      </fieldset>
      {from === 'wave' ? (
        <label className="flex w-fit max-w-full flex-col gap-1 text-sm">
          {t('wave.targets.byWave')}
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={wave ?? ''}
            onChange={(event) =>
              setPicked(event.target.value === '' ? null : Number(event.target.value))
            }
          >
            <option value="">{t('wavesRun.takeBack.pickWave')}</option>
            {waves.map((one) => (
              <option key={one} value={one}>
                {waveName(one, t)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {from === 'chosen' ? (
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-1.5 p-0 text-sm font-semibold">
            {t('wavesRun.takeBack.customers')}
          </legend>
          <Stale read={list} />
          <PageState
            query={list}
            loading={t('wave.targets.loading')}
            failed={t('wave.targets.failed')}
          >
            {(items) => (
              // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls must be reachable by keyboard
              <div className="max-h-80 overflow-y-auto" tabIndex={0}>
                {items.map((customer) => (
                  <ChoiceRow
                    key={customer.tenantId}
                    control={
                      <Checkbox
                        checked={ticked.has(customer.tenantId)}
                        onCheckedChange={(on) =>
                          setTicked((now) => {
                            const next = new Set(now);
                            if (on === true) next.add(customer.tenantId);
                            else next.delete(customer.tenantId);
                            return next;
                          })
                        }
                      />
                    }
                  >
                    {customer.name ?? t('wave.targets.deleted')}{' '}
                    <span className="text-muted-foreground">
                      {customer.subdomain ?? customer.tenantId}
                    </span>
                  </ChoiceRow>
                ))}
              </div>
            )}
          </PageState>
          {more && list.data ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                aria-disabled={more.busy || undefined}
                aria-busy={more.busy}
                onClick={() => (more.busy ? undefined : more.onLoad())}
              >
                {t('wavesRun.takeBack.more')}
              </Button>
              {more.failed ? (
                <p role="alert" className="m-0 text-sm text-destructive">
                  {t('wave.targets.moreFailed')}
                </p>
              ) : null}
            </div>
          ) : null}
          <p role="status" className="m-0 text-sm">
            {t('wavesRun.takeBack.chosen', { count: customers.length })}
          </p>
        </fieldset>
      ) : null}
      <Button
        type="button"
        variant="outline"
        className="w-fit"
        disabled={whom === null}
        onClick={() => (whom === null ? undefined : onAsk(whom))}
      >
        {t('wavesRun.takeBack.ask')}
      </Button>
    </section>
  );
}

/** How far the taking back is, or how it ended, with every refused customer once. */
export function Taking({
  taking,
  onStop,
}: {
  taking: TakeBackProgress | TakeBackEnd;
  onStop: () => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const number = new Intl.NumberFormat(i18n.language);
  const { total, done, rolledBack, refused, waiting } = taking;
  const end = 'end' in taking ? taking.end : null;
  const left = total === null ? 0 : total - done;
  // Asked for, and neither taken back nor refused: somebody else had been there.
  const others = done - rolledBack - refused.length;
  const code = (is: string) =>
    t([`wavesRun.refused.${is}`, `wave.code.${is}`], { defaultValue: is });
  return (
    <section
      aria-labelledby="taking-title"
      data-slot="taking"
      className="flex min-w-0 flex-col gap-3 rounded-[14px] border bg-card p-4 text-sm"
    >
      <h2 id="taking-title" className="m-0 text-lg font-bold">
        {t(end === null ? 'wavesRun.taking.title' : 'wavesRun.taking.ended')}
      </h2>
      <div role="status" data-slot="taking-said" className="flex flex-col gap-1">
        {total === null ? (
          end === null ? (
            <p className="m-0">{t('wavesRun.taking.reading')}</p>
          ) : null
        ) : (
          <>
            <p data-slot="taking-done" className="m-0 font-medium">
              {t('wavesRun.taking.done', {
                done: number.format(done),
                total: number.format(total),
              })}
            </p>
            <p data-slot="taking-sums" className="m-0">
              {t('wavesRun.taking.sums', {
                back: number.format(rolledBack),
                refused: number.format(refused.length),
              })}
            </p>
            {others > 0 ? (
              <p className="m-0">{t('wavesRun.taking.others', { count: others })}</p>
            ) : null}
          </>
        )}
        {waiting ? (
          <p data-slot="taking-waits" className="m-0">
            {t('wavesRun.taking.waits', { seconds: BUSY_WAIT_MS / 1000, times: BUSY_REPEATS })}
          </p>
        ) : null}
        {end === null || end === 'finished' ? null : (
          <p data-slot="taking-end" className="m-0 font-medium">
            {t(`wavesRun.taking.end.${end}`)}
          </p>
        )}
        {end !== null && left > 0 ? (
          <p data-slot="taking-left" className="m-0">
            {t('wavesRun.taking.left', { count: left })}
          </p>
        ) : null}
      </div>
      {end === null ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="m-0 text-muted-foreground">{t('wavesRun.taking.stay')}</p>
          <Button type="button" variant="outline" onClick={onStop}>
            {t('wavesRun.taking.stop')}
          </Button>
        </div>
      ) : null}
      {refused.length > 0 ? (
        <ul
          aria-label={t('wavesRun.taking.refusedList')}
          className="m-0 flex list-none flex-col gap-2 p-0"
        >
          {refused.map((customer) => (
            <li key={customer.tenantId} data-refused={customer.tenantId} className="break-words">
              <span className="font-semibold">{customer.name ?? t('wave.targets.deleted')}</span>{' '}
              <span className="text-muted-foreground">
                {customer.subdomain ?? customer.tenantId}
              </span>
              {': '}
              {code(customer.code)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
