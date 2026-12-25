// What `/personal-switch` shows; everything comes by props (`page.tsx` reads and writes). Every
// button and the question say that it is about ALL companies, and no staff id is shown.
import type { PersonalSwitch } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Textarea,
} from '@erp/ui';
import { type ReactNode, useRef } from 'react';
import { useFormat } from '../operations/format';
import {
  REASON_MAX,
  REASON_MIN,
  SWITCH_PARTS,
  type SwitchChange,
  type SwitchValues,
} from './queries';

/** An open question: the change, and the state it was asked about. */
export type SwitchQuestion = { change: SwitchChange; seen: SwitchValues };
/** The change that was just made, or that the state had changed meanwhile. */
export type SwitchNotice = SwitchChange | 'changed';

export interface PersonalSwitchViewProps {
  state: 'loading' | 'failed' | 'notAllowed' | PersonalSwitch;
  notice: SwitchNotice | null;
  question: SwitchQuestion | null;
  reason: string;
  sending: boolean;
  /** Why the last attempt failed; stands in the open question. */
  problem: string | null;
  onAsk: (change: SwitchChange) => void;
  onReason: (reason: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  onRetry: () => void;
}

export function PersonalSwitchView(props: PersonalSwitchViewProps) {
  const { t } = useTranslation('admin');
  const { state } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  /** The button the open question came from: it gets the focus back. */
  const asked = useRef<HTMLButtonElement | null>(null);
  const page = (content: ReactNode) => (
    <div className="flex max-w-4xl flex-col gap-6" data-slot="personal-switch-page">
      <h1 ref={heading} tabIndex={-1} className="m-0 text-xl font-semibold outline-none">
        {t('personalSwitch.title')}
      </h1>
      {content}
    </div>
  );

  if (state === 'loading') {
    return page(
      <p role="status" className="m-0 text-sm text-muted-foreground">
        {t('personalSwitch.loading')}
      </p>,
    );
  }
  if (state === 'notAllowed') {
    return page(
      <p role="alert" className="m-0 text-sm">
        {t('personalSwitch.notAllowed')}
      </p>,
    );
  }
  if (state === 'failed') {
    return page(
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('personalSwitch.loadFailed')}
        </p>
        <Button variant="outline" onClick={props.onRetry}>
          {t('common:tryAgain')}
        </Button>
      </div>,
    );
  }

  const ask = (change: SwitchChange) => (event: { currentTarget: HTMLButtonElement }) => {
    asked.current = event.currentTarget;
    props.onAsk(change);
  };
  const { notice } = props;
  return page(
    <>
      <div className="flex flex-col gap-2 text-sm">
        <p className="m-0 font-medium">{t('personalSwitch.intro')}</p>
        <p className="m-0">{t('personalSwitch.kept')}</p>
        <p className="m-0 text-muted-foreground">{t('personalSwitch.timing')}</p>
        <p className="m-0 text-muted-foreground">{t('personalSwitch.allowedMeans')}</p>
      </div>

      <p role="status" data-slot="personal-switch-done" className="m-0 min-h-5 text-sm">
        {notice && notice !== 'changed' ? <ChangeText of="done" change={notice} /> : null}
      </p>
      {notice === 'changed' ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('personalSwitch.changed')}
        </p>
      ) : null}

      <Button
        variant="destructive"
        className="w-fit"
        disabled={SWITCH_PARTS.every((part) => !state[part])}
        onClick={ask({ part: 'all', allow: false })}
      >
        {t('personalSwitch.stopAll')}
      </Button>
      <ul className="m-0 flex list-none flex-col divide-y rounded-lg border p-0">
        {SWITCH_PARTS.map((part) => {
          const allowed = state[part];
          const name = t(`personalSwitch.parts.${part}`);
          const action = t(allowed ? 'personalSwitch.stop' : 'personalSwitch.allow');
          return (
            <li
              key={part}
              data-part={part}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4"
            >
              <div className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{name}</span>
                  <Badge variant={allowed ? 'secondary' : 'destructive'}>
                    {t(allowed ? 'personalSwitch.state.allowed' : 'personalSwitch.state.stopped')}
                  </Badge>
                </span>
                <span className="text-sm text-muted-foreground">
                  {t(`personalSwitch.help.${part}`)}
                </span>
              </div>
              <Button
                variant="outline"
                aria-label={`${action}: ${name}`}
                onClick={ask({ part, allow: !allowed })}
              >
                {action}
              </Button>
            </li>
          );
        })}
      </ul>

      <LastChange state={state} />

      <Question
        {...props}
        onClosed={() => {
          // After a stop of all four its button has nothing left to do and takes no focus.
          const button = asked.current;
          if (button?.isConnected && !button.disabled) button.focus();
          else heading.current?.focus();
        }}
      />
    </>,
  );
}

function LastChange({ state }: { state: PersonalSwitch }) {
  const { t } = useTranslation('admin');
  const { when } = useFormat();
  return (
    <section aria-labelledby="personal-switch-last" className="flex flex-col gap-1 text-sm">
      <h2 id="personal-switch-last" className="m-0 text-base font-semibold">
        {t('personalSwitch.last')}
      </h2>
      {state.setAt === null ? (
        <p className="m-0 text-muted-foreground">{t('personalSwitch.never')}</p>
      ) : (
        <>
          <p className="m-0">
            <time dateTime={state.setAt}>
              {t('personalSwitch.lastAt', { when: when(state.setAt) })}
            </time>
          </p>
          {state.reason === null ? null : (
            <p className="m-0 break-words">
              {t('personalSwitch.lastReason', { reason: state.reason })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** The sentence about a change: the question's title (`ask`), or that it was made (`done`). */
function ChangeText({ of, change }: { of: 'ask' | 'done'; change: SwitchChange }) {
  const { t } = useTranslation('admin');
  if (change.part === 'all') return t(`personalSwitch.${of}.stopAll`);
  return t(`personalSwitch.${of}.${change.allow ? 'allow' : 'stop'}`, {
    part: t(`personalSwitch.parts.${change.part}`),
  });
}

function Question(props: PersonalSwitchViewProps & { onClosed: () => void }) {
  const { t } = useTranslation('admin');
  const { reason, sending, problem } = props;
  // While the dialog fades out it still shows the question it closes.
  const last = useRef(props.question);
  if (props.question) last.current = props.question;
  const question = last.current;
  const allow = question?.change.allow === true;
  return (
    <Dialog
      open={props.question !== null}
      onOpenChange={(open) => (open ? undefined : props.onCancel())}
    >
      <DialogContent
        closeLabel={t('common:close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          props.onClosed();
        }}
      >
        {question ? (
          <>
            <DialogHeader>
              <DialogTitle className="leading-snug">
                <ChangeText of="ask" change={question.change} />
              </DialogTitle>
              <DialogDescription>
                {t(allow ? 'personalSwitch.ask.allowText' : 'personalSwitch.ask.stopText')}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="personal-switch-reason">{t('personalSwitch.ask.reason')}</Label>
              <Textarea
                id="personal-switch-reason"
                aria-describedby="personal-switch-reason-help"
                required
                maxLength={REASON_MAX}
                disabled={sending}
                value={reason}
                onChange={(e) => props.onReason(e.target.value)}
              />
              <p id="personal-switch-reason-help" className="m-0 text-sm text-muted-foreground">
                {t('personalSwitch.ask.reasonHelp', { least: REASON_MIN })}
              </p>
            </div>
            {problem ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {problem}
              </p>
            ) : null}
            <DialogFooter>
              <Button variant="outline" disabled={sending} onClick={props.onCancel}>
                {t('personalSwitch.ask.cancel')}
              </Button>
              <Button
                variant={allow ? 'default' : 'destructive'}
                disabled={sending || reason.trim().length < REASON_MIN}
                onClick={props.onConfirm}
              >
                {t(
                  sending
                    ? 'personalSwitch.ask.sending'
                    : allow
                      ? 'personalSwitch.ask.confirmAllow'
                      : 'personalSwitch.ask.confirmStop',
                )}
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
