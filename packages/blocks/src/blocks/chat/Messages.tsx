// The messages of the conversation: questions at the end side, answers at the start side. The list
// is no live region: an answer that arrives is said once by the block's own (`useSaid`).
import { useTranslation } from '@erp/i18n';
import { useEffect, useRef } from 'react';
import { AnswerParts } from './AnswerParts.tsx';
import { type Decisions, UNKNOWN_KEY } from './decisions.ts';
import { textOf } from './shown.ts';
import type { ConversationView } from './useConversation.ts';

export interface MessagesProps {
  view: ConversationView;
  decisions: Decisions | null;
}

/** What was decided in an answer that is withheld since; it names nothing. */
const DECIDED = {
  confirmed: 'proposal.state.confirmed',
  dismissed: 'proposal.state.dismissed',
  unknown: UNKNOWN_KEY,
} as const;

export function Messages({ view, decisions }: MessagesProps) {
  const { t } = useTranslation('records');
  const { messages, arrived, kept, pending, status, state } = view;
  const newest = useRef<HTMLLIElement>(null);

  useEffect(() => {
    if (!arrived) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    newest.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [arrived]);

  let question: string | null = null;
  return (
    <div
      role="log"
      aria-live="off"
      aria-label={t('chat.messages')}
      className="flex min-h-24 flex-col gap-2.5"
    >
      {status === 'loading' ? (
        <p className="text-muted-foreground text-sm">{t('chat.history.loading')}</p>
      ) : null}
      {status === 'ready' && state === 'open' && messages.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('chat.empty')}</p>
      ) : null}
      {messages.length > 0 ? (
        <ol className="flex flex-col gap-2.5">
          {messages.map((m) => {
            if (m.role === 'user') {
              question = textOf(m.parts);
              return (
                <li key={m.key} data-role="user" className="relative flex justify-end">
                  <div className="bg-primary text-primary-foreground max-w-[85%] min-w-0 rounded-xl rounded-ee-sm px-3.5 py-2.5 text-sm wrap-anywhere">
                    <span className="sr-only">{t('chat.you')}</span>
                    <p dir="auto" className="whitespace-pre-wrap">
                      {question}
                    </p>
                  </div>
                </li>
              );
            }
            const decided = m.withheld && m.seq !== null ? (decisions?.settledIn(m.seq) ?? []) : [];
            return (
              <li
                key={m.key}
                // A card that goes with its answer leaves the focus here.
                tabIndex={-1}
                ref={m.key === arrived?.key ? newest : undefined}
                data-role="assistant"
                className="relative flex flex-col items-start gap-2"
              >
                <span className="sr-only">{t('chat.assistant')}</span>
                <AnswerParts message={m} question={question} decisions={decisions} kept={kept} />
                {decided.map((what, i) => (
                  // One for each decided proposal, in the order they were decided.
                  <p key={`${i}`} data-slot="proposal-decided" className="text-sm font-medium">
                    {t(`chat.${DECIDED[what]}`)}
                  </p>
                ))}
              </li>
            );
          })}
        </ol>
      ) : null}
      {pending ? <p className="text-muted-foreground text-sm">{t('chat.thinking')}</p> : null}
    </div>
  );
}
