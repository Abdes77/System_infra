// "Send again" beside the reason why a message was not sent. Whether it is there follows the
// message's own conversation, never the one chosen in "Answer on". Where the window of WhatsApp
// is closed it sends nothing: it moves "Answer on" to that conversation, to the approved messages.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRef, useState } from 'react';
import { refusalKey } from '../../inbox/refusals.ts';
import type { InboxMessageItem, InboxRefusal } from '../../inbox.ts';
import { focusLog, useFocusLost, useReply } from './reply-context.ts';

export function RetryButton({
  item,
  channel,
  isTooLate,
  isText,
}: {
  item: InboxMessageItem;
  channel: string | null;
  /** It failed because the window had closed. */
  isTooLate: boolean;
  /** It is known to be no approved message: a closed window would stop it again. */
  isText: boolean;
}) {
  const { t } = useTranslation('inbox');
  const { inbox, leadId, maySend, isShut, pick } = useReply();
  const [isBusy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  // It goes when the message is on its way again.
  const button = useRef<HTMLButtonElement>(null);
  useFocusLost(button, focusLog);
  if (!maySend(item.conversationId)) return null;
  // Also where the next one would fail for this: the window is known to be closed, or a retry was
  // refused for it.
  const toTemplates =
    channel === 'whatsapp' &&
    (isTooLate ||
      (isText && isShut(item.conversationId)) ||
      refused === refusalKey('inbox_window_closed'));

  const retry = async () => {
    // A second press meanwhile is the same call.
    setBusy(true);
    setRefused(null);
    try {
      await inbox.retry(leadId, item.row.id);
    } catch (error) {
      setRefused(refusalKey(error as InboxRefusal, { channel }));
    }
    setBusy(false);
  };
  return (
    <>
      <Button
        ref={button}
        type="button"
        variant="outline"
        size="sm"
        aria-disabled={isBusy}
        className="aria-disabled:opacity-50 max-md:h-11"
        onClick={() => {
          if (toTemplates) pick.current?.(item.conversationId);
          else void retry();
        }}
      >
        {t('reply.retry')}
      </Button>
      {refused ? (
        <p role="alert" className="text-end text-xs text-destructive">
          {t(refused)}
        </p>
      ) : null}
    </>
  );
}
