// The strip above the list of `/sites`: whether the websites of all companies are shown, and the
// question before that changes. Everything comes by props (QU19.20).
import type { SiteSwitch } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, cn } from '@erp/ui';
import { ConfirmCare } from '../../views/care/confirm';
import { useKeepFocus } from '../../views/care/keep-focus';
import { PageState } from '../../views/page-parts';
import { type Read, Stale, Told, type ToldMessage } from '../catalogue/parts';
import { useFormat } from '../operations/format';
import { reasonRule } from './words';

export interface SiteSwitchViewProps {
  current: Read<SiteSwitch>;
  told: ToldMessage | null;
  /** Opens the question about the other state; null for a reader who may not change it. */
  onAsk: ((seen: SiteSwitch) => void) | null;
  question: {
    open: boolean;
    /** What it would become, as it was when the question opened. */
    on: boolean;
    busy: boolean;
    problem: string | undefined;
    reasonProblem: string | undefined;
    onClose: () => void;
    onConfirm: (reason: string) => void;
  };
}

export function SiteSwitchView({ current, told, onAsk, question }: SiteSwitchViewProps) {
  const { t } = useTranslation('admin');
  const keepFocus = useKeepFocus();
  return (
    <div {...keepFocus} data-slot="site-switch" className="flex min-w-0 flex-col gap-3">
      <Told told={told} />
      <PageState
        query={current}
        ownNotice
        loading={t('sites.switch.loading')}
        failed={t('sites.switch.failed')}
      >
        {(state) => (
          <>
            <Stale read={current} />
            <Strip state={state} onAsk={onAsk} />
          </>
        )}
      </PageState>
      <Question {...question} />
    </div>
  );
}

function Strip({ state, onAsk }: { state: SiteSwitch; onAsk: SiteSwitchViewProps['onAsk'] }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  const key = state.on ? 'on' : 'off';
  return (
    <div
      // Off is nobody's ordinary day: it is read out, and drawn as a warning. Its colour is the
      // border's and the ground's alone: as a text it is too dark to read in a dark design.
      role={state.on ? undefined : 'alert'}
      data-slot="switch-strip"
      data-on={state.on}
      className={cn(
        'flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-[14px] border bg-card p-4',
        state.on ? null : 'border-2 border-destructive bg-destructive/10',
      )}
    >
      <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5 text-sm">
        <p className={cn('m-0 font-semibold', state.on ? null : 'text-base')}>
          {t(`sites.switch.${key}`)}
        </p>
        {state.on ? null : <p className="m-0">{t('sites.switch.offText')}</p>}
        <p className="m-0 text-muted-foreground">
          {state.changedAt === null
            ? t('sites.switch.never')
            : t('sites.switch.since', { time: when(state.changedAt) })}
        </p>
      </div>
      {onAsk ? (
        <Button
          type="button"
          variant={state.on ? 'outline' : 'default'}
          onClick={() => onAsk(state)}
        >
          {t(state.on ? 'sites.switch.turnOff' : 'sites.switch.turnOn')}
        </Button>
      ) : null}
    </div>
  );
}

function Question({
  open,
  on,
  busy,
  problem,
  reasonProblem,
  onClose,
  onConfirm,
}: SiteSwitchViewProps['question']) {
  const { t } = useTranslation('admin');
  const key = on ? 'askOn' : 'askOff';
  return (
    <ConfirmCare
      open={open}
      onClose={onClose}
      title={t(`sites.switch.${key}.title`)}
      subject={t(`sites.switch.${key}.text`)}
      reason={reasonRule(t, reasonProblem)}
      confirm={t(`sites.switch.${key}.confirm`)}
      destructive={!on}
      busy={busy}
      problem={problem}
      onConfirm={onConfirm}
    />
  );
}
