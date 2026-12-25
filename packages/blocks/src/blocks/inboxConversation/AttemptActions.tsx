// "Try again" for a press nobody answered: the same id with the same input, so nothing goes out
// twice. A refusal gives the text back to the box, where its sentence stands.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRef } from 'react';
import { refusalKey } from '../../inbox/refusals.ts';
import type { InboxAttempt } from '../../inbox.ts';
import { focusLog, useFocusLost, useReply } from './reply-context.ts';

export function AttemptActions({
  attempt,
  channel,
}: {
  attempt: InboxAttempt;
  channel: string | null;
}) {
  const { t } = useTranslation('inbox');
  const { inbox, leadId, mayAnswer, setProblem, box, search } = useReply();
  // It goes while the message is under way.
  const button = useRef<HTMLButtonElement>(null);
  useFocusLost(button, focusLog);
  // Without the right the sentence stands where the box was.
  if (!mayAnswer) return null;

  const repeat = async () => {
    const log = button.current?.closest('[role="log"]');
    setProblem(null);
    const answer = await inbox.repeat(leadId, attempt.commandId);
    if (answer.result !== 'refused') return;
    setProblem({
      text: refusalKey(answer.error, { channel }),
      conversationId: attempt.input.conversationId,
    });
    // To the text that came back, unless the member went elsewhere meanwhile.
    if (log && document.activeElement === log) (box.current ?? search.current)?.focus();
  };
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      size="sm"
      className="max-md:h-11"
      onClick={() => void repeat()}
    >
      {t('reply.repeat')}
    </Button>
  );
}
