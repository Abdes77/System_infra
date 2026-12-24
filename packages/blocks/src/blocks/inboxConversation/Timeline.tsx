// The messages of a lead on every channel, oldest first (TUI17, QU17.8). `scroll.ts` keeps the
// place; the log says new messages to a screen reader, and only these: while it is filled or older
// messages are put in it is silent, and a changed state is no addition.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePageScope, usePeopleNames } from '../../hooks.ts';
import { LoadError } from '../../inbox/States.tsx';
import type { InboxConversationItem, InboxTimelineState } from '../../inbox.ts';
import { DaySeparator, useToday } from './DaySeparator.tsx';
import { AttemptItem, MessageItem } from './MessageItem.tsx';
import { useTimelineScroll } from './scroll.ts';
import {
  attemptRows,
  type ConversationFields,
  channelsOf,
  timelineRows,
} from './timeline-model.ts';

/** How long the log stays silent after it was filled: the browser tells of a change later. */
const SILENT_MS = 500;

/**
 * Whether the log is silent: until its first rows stand, while older ones are read, and after the
 * oldest message became another one (rows were put in above). The first message of an empty log is
 * a new one and is said.
 */
function useSilent(oldest: string, loadingOlder: boolean): boolean {
  /** The oldest message the log has settled with; null: it has not yet. */
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(oldest), SILENT_MS);
    return () => clearTimeout(timer);
  }, [oldest]);
  return loadingOlder || settled === null || (settled !== '' && settled !== oldest);
}

export interface TimelineProps {
  /** Read at least once. */
  timeline: InboxTimelineState;
  conversations: readonly InboxConversationItem[];
  fields: ConversationFields;
}

export function Timeline({ timeline, conversations, fields }: TimelineProps) {
  const { t } = useTranslation('inbox');
  const { messages, attempts, hasOlder, loadingOlder, loadOlder, error, refetch } = timeline;
  const userId = usePageScope().scope.user.id;
  const today = useToday();

  const { message, conversation } = fields;
  const rows = useMemo(() => timelineRows(messages, message), [messages, message]);
  const pressed = useMemo(() => attemptRows(attempts, rows), [attempts, rows]);
  const ids = useMemo(() => messages.map((m) => m.row.id), [messages]);
  const oldest = ids[0] ?? '';
  const silent = useSilent(oldest, loadingOlder);
  const channels = useMemo(
    () => channelsOf(conversations, conversation),
    [conversations, conversation],
  );
  const authorUser = message.field('author_user') ?? '';
  const names = usePeopleNames(
    useMemo(() => {
      const wanted = new Set<string>();
      for (const { row } of messages) {
        const id = row.values[authorUser];
        if (typeof id === 'string') wanted.add(id);
      }
      if (attempts.length > 0 && userId) wanted.add(userId);
      return [...wanted];
    }, [messages, attempts, authorUser, userId]),
  );

  /** The oldest message when older ones were asked for last. */
  const askedAbove = useRef<string>(null);
  const askOlder = () => {
    askedAbove.current = oldest;
    loadOlder();
  };
  const scroll = useTimelineScroll({
    ids,
    attempt: attempts.at(-1)?.commandId ?? null,
    hasOlder,
    loadOlder: askOlder,
  });

  // The button goes when the oldest message is there: the focus stays in the timeline.
  const wasPressed = useRef(false);
  useEffect(() => {
    if (loadingOlder || !wasPressed.current) return;
    wasPressed.current = false;
    if (!hasOlder && document.activeElement === document.body) {
      scroll.view.current?.focus({ preventScroll: true });
    }
  }, [loadingOlder, hasOlder, scroll.view]);

  // `error` is that of the newest page or of the older ones; the latter when they never came.
  const retry = () => {
    refetch();
    if (askedAbove.current === oldest) askOlder();
  };

  const nothing = messages.length === 0 && attempts.length === 0 && !hasOlder;
  return (
    // On a desktop at least 12rem high, however many messages there are, and the rest of the block.
    <div data-slot="inbox-timeline" className="flex min-w-0 flex-col gap-3 md:flex-[1_0_12rem]">
      {nothing ? <p className="text-sm text-muted-foreground">{t('conversation.empty')}</p> : null}
      <div className="relative min-w-0 md:min-h-0 md:flex-1">
        <div
          ref={scroll.view}
          role="log"
          aria-label={t('conversation.log')}
          aria-live={silent ? 'off' : 'polite'}
          aria-busy={silent}
          aria-relevant="additions"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard scrolls it.
          tabIndex={0}
          onScroll={scroll.onScroll}
          className="relative max-h-[min(70svh,45rem)] overflow-x-hidden overflow-y-auto rounded-md p-1 outline-none [overflow-anchor:none] md:absolute md:inset-0 md:max-h-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {hasOlder ? (
            <div className="flex justify-center pb-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-disabled={loadingOlder}
                className="aria-disabled:opacity-50"
                onClick={() => {
                  wasPressed.current = true;
                  askOlder();
                }}
              >
                {t(loadingOlder ? 'loading' : 'conversation.older')}
              </Button>
            </div>
          ) : null}
          <ol ref={scroll.list} className="flex flex-col gap-2.5">
            {[...rows, ...pressed].map((row) =>
              row.day !== undefined ? (
                <DaySeparator key={row.day} day={row.day} iso={row.iso} today={today} />
              ) : 'attempt' in row ? (
                <AttemptItem
                  key={row.attempt.commandId}
                  attempt={row.attempt}
                  channel={channels.get(row.attempt.input.conversationId) ?? null}
                  name={userId ? names[userId] : undefined}
                />
              ) : (
                <MessageItem
                  key={row.item.row.id}
                  item={row.item}
                  message={message}
                  channel={row.item.channel ?? channels.get(row.item.conversationId) ?? null}
                  name={names[String(row.item.row.values[authorUser] ?? '')]}
                />
              ),
            )}
          </ol>
        </div>
        {scroll.behind ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              type="button"
              // Bubbles of both colours pass below it.
              variant="secondary"
              size="sm"
              className="pointer-events-auto rounded-full border border-border shadow-md"
              onClick={scroll.toEnd}
            >
              {t('conversation.newMessages')}
            </Button>
          </div>
        ) : null}
      </div>
      {error ? <LoadError onRetry={retry} /> : null}
    </div>
  );
}
