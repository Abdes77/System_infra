// Whether a mailbox is proven to be the workspace's, in words, and the one button that checks or
// sends the proof again (`inbox.channels.verify`). Its label follows the last answer. The list is
// read again after every answer, a refusal too.
import { useTranslation } from '@erp/i18n';
import { cn } from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api } from '../../../../api';
import type { Channel } from '../kinds';
import { ActionButton } from '../parts/action-button';
import { refusalsOf, useErrorText } from '../parts/error-text';
import { refreshInbox } from '../parts/queries';
import { useFocusAfter } from '../parts/use-focus-after';
import { useSend } from '../parts/use-send';

/** The answers and refusals after which the next press sends a new message. */
const SENDS_AGAIN = new Set(['suppressed', 'rate_limited', 'send_failed']);

export function VerifyState({
  channel,
  offBecause,
  named = false,
}: {
  channel: Channel;
  /** The id of the text that says why the button is off (a read-only workspace). */
  offBecause?: string | undefined;
  /** In the list the button's name says which channel it belongs to. */
  named?: boolean;
}) {
  const { t } = useTranslation('channels');
  const errorText = useErrorText();
  const runtime = useQueryClient();
  const area = useRef<HTMLDivElement>(null);
  const sending = useSend({
    mutationFn: (id: string) => api.inbox.channels.verify({ id }),
    onSettled: () => refreshInbox(runtime),
  });
  useFocusAfter(sending.working, area);

  // A proven mailbox that was sent back to `unverified`: the old answer says nothing about it.
  const unproven = channel.status === 'unverified';
  const was = useRef(unproven);
  const clear = sending.clear;
  useEffect(() => {
    if (unproven && !was.current) clear();
    was.current = unproven;
  }, [unproven, clear]);

  const refused = refusalsOf(sending.error)[0];
  const state = sending.data?.state;
  const last = sending.error ? refused?.code : (state ?? channel.lastErrorCode ?? undefined);
  const label = t(last !== undefined && SENDS_AGAIN.has(last) ? 'mailbox.send' : 'mailbox.check');
  const answer = !unproven
    ? null
    : refused !== undefined
      ? errorText(refused.code, refused.path)
      : state === undefined
        ? null
        : t(`mailbox.answer.${state}`);
  const proven = !unproven || state === 'verified';

  return (
    <div
      ref={area}
      tabIndex={-1}
      data-slot="verify-state"
      data-proven={proven || undefined}
      className="flex min-w-0 flex-col items-start gap-1.5 whitespace-normal outline-none"
    >
      <div role="status" className="flex flex-col gap-1 text-[13px] break-words">
        {state === 'verified' && unproven ? null : (
          <p data-slot="proof" className="m-0 text-muted-foreground">
            {t(unproven ? 'mailbox.unproven' : 'mailbox.proven')}
          </p>
        )}
        {answer === null ? null : (
          <p
            data-slot="proof-answer"
            className={cn('m-0', refused !== undefined && 'text-destructive')}
          >
            {answer}
          </p>
        )}
      </div>
      {proven ? null : (
        <ActionButton
          variant="outline"
          size="sm"
          data-verify=""
          aria-label={named ? t('list.actionNamed', { action: label, name: channel.name }) : label}
          working={sending.working}
          workingLabel={t('mailbox.checking')}
          offBecause={offBecause}
          onClick={() => sending.send(channel.id)}
        >
          {label}
        </ActionButton>
      )}
    </div>
  );
}
