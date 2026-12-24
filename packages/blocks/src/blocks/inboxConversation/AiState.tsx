// Whether the AI answers this lead (TUI17, QU17.15), under the header's second line, with "Take
// over" and "Give back". The state is that of the conversation chosen in "Answer on", from its
// reply options and never from the record's `ai_state`, which may be missing or old. A hold is for
// the whole lead, and the texts say so.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import {
  type ComponentProps,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { refusalKey } from '../../inbox/refusals.ts';
import { useChangeRight } from '../../inbox/rights.tsx';
import type {
  InboxAccess,
  InboxConversationItem,
  InboxRefusal,
  InboxReplyOptions,
} from '../../inbox.ts';
import { type AiAction, aiView } from './ai-model.ts';
import { Note, Problem } from './ConversationState.tsx';
import { useFocusLost } from './reply-context.ts';

/** The longest a browser's timer waits. */
const TIMER_MAX = 2 ** 31 - 1;

/** Reads the state again just after a hold has run out; the server's clock decides. */
function useAtEnd(until: number | null, refetch: () => void): void {
  const latest = useRef(refetch);
  latest.current = refetch;
  useEffect(() => {
    const wait = until === null ? 0 : until - Date.now() + 1_000;
    if (wait <= 0 || wait > TIMER_MAX) return;
    const timer = setTimeout(() => latest.current(), wait);
    return () => clearTimeout(timer);
  }, [until]);
}

/** A button that tells `onLost` when it is taken away with the focus on it. */
function Act({ onLost, ...props }: ComponentProps<typeof Button> & { onLost(): void }) {
  const button = useRef<HTMLButtonElement>(null);
  useFocusLost(button, onLost);
  return (
    <Button
      ref={button}
      type="button"
      variant="outline"
      className="font-semibold aria-disabled:opacity-50 max-md:h-11"
      {...props}
    />
  );
}

export interface AiStateProps {
  inbox: InboxAccess;
  leadId: string;
  conversations: readonly InboxConversationItem[];
  /** The record type of a conversation. */
  typeId: string;
  /** The header says already that the member may not change this conversation. */
  isSaid: boolean;
  /** The server refused the right just now. */
  onRefused(): void;
}

/** What a press came to, when that is worth a sentence. */
interface Answer {
  text: string;
  /** Differs for each, so that the same sentence is read out again. */
  nth: number;
  /** The sentence goes when the state read next is another than this one. */
  seen: InboxReplyOptions['ai'] | undefined;
  isProblem: boolean;
}

function Chosen({
  inbox,
  leadId,
  item,
  typeId,
  isSaid,
  onRefused,
}: Omit<AiStateProps, 'conversations'> & { item: InboxConversationItem }): ReactNode {
  const { t, i18n } = useTranslation('inbox');
  const { id } = item.row;
  const { options, refetch } = inbox.useReplyOptions(id);
  const ai = options?.ai;
  const view = aiView(ai);
  useAtEnd(view?.until ?? null, refetch);
  const right = useChangeRight(typeId, item.row);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [isBusy, setBusy] = useState(false);
  const [wasRefused, setRefused] = useState(false);
  const count = useRef(0);
  const wholeId = useId();

  // The pressed button makes room for another one: the keyboard goes on there.
  const place = useRef<HTMLDivElement>(null);
  const isLost = useRef(false);
  useLayoutEffect(() => {
    if (!isLost.current) return;
    isLost.current = false;
    if (document.activeElement === document.body) place.current?.querySelector('button')?.focus();
  });

  if (!view) return null;

  const call = (action: AiAction) => {
    if (action === 'giveBack') return inbox.release?.(leadId, id);
    return action === 'takeOver'
      ? inbox.takeOver?.(leadId, id)
      : inbox.takeOver?.(leadId, id, 'released');
  };
  const press = async (action: AiAction) => {
    if (isBusy) return;
    setBusy(true);
    setAnswer(null);
    const say = (text: string, over: Pick<Answer, 'seen' | 'isProblem'>) => {
      count.current += 1;
      setAnswer({ text, nth: count.current, ...over });
    };
    try {
      const state = await call(action);
      if (action === 'giveBack' && state?.aiState === 'paused') {
        say('ai.stillPaused', { seen: undefined, isProblem: false });
      }
    } catch (error) {
      const refusal = error as InboxRefusal;
      if (refusal.code === 'FORBIDDEN') {
        setRefused(true);
        right.refused();
        onRefused();
      } else {
        // Without an answer the state is read again; a new one tells that it was done.
        say(refusalKey(refusal), { seen: refusal.noAnswer ? ai : undefined, isProblem: true });
      }
    }
    setBusy(false);
  };

  const time =
    view.until === null
      ? ''
      : new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
          view.until,
        );
  const actions = right.may ? view.actions : [];
  const isStale = answer?.isProblem
    ? answer.seen !== undefined && answer.seen !== ai
    : ai?.state !== 'paused';
  return (
    <div
      ref={place}
      data-slot="inbox-ai"
      data-ai-state={ai?.state}
      className="flex min-w-0 flex-col gap-1.5 text-sm"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <p role="status" className="min-w-0 wrap-anywhere">
          {t(view.text, { time })}
        </p>
        {actions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Act
                key={action}
                aria-describedby={wholeId}
                // Not `disabled`: the focus stays.
                aria-disabled={isBusy}
                onLost={() => {
                  isLost.current = true;
                }}
                onClick={() => void press(action)}
              >
                {t(`ai.${action}`)}
              </Act>
            ))}
          </div>
        ) : null}
      </div>
      {actions.length > 0 ? (
        <p id={wholeId} className="text-muted-foreground">
          {t('ai.wholeLead')}
        </p>
      ) : null}
      {answer && !isStale ? (
        answer.isProblem ? (
          <Problem problem={answer} />
        ) : (
          <p key={answer.nth} role="alert">
            {t(answer.text)}
          </p>
        )
      ) : null}
      {view.actions.length > 0 && !right.may && !isSaid ? <Note isNew={wasRefused} /> : null}
    </div>
  );
}

export function AiState({ conversations, ...props }: AiStateProps) {
  const [{ conversationId }] = props.inbox.useDraft(props.leadId);
  // One that is not there any more is not chosen.
  const item = conversations.find((c) => c.row.id === conversationId);
  if (!props.inbox.ai || !item) return null;
  return <Chosen key={item.row.id} item={item} {...props} />;
}
