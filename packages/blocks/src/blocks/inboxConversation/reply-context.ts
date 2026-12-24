// What the reply box shares with the buttons in the timeline ("Try again", "Send again"), which
// stand inside memoized messages: whether the member may answer, and the sentence at the box.
// Nothing that is typed goes through here, so typing draws none of them.
import {
  createContext,
  type RefObject,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { InboxAccess } from '../../inbox.ts';

/** Why a press did not go out, as it stands at the box. */
export interface ReplyProblem {
  /** The key of the sentence in the namespace `inbox`. */
  text: string;
  /** The conversation it is about; null: about none. */
  conversationId: string | null;
}

export interface Reply {
  inbox: InboxAccess;
  leadId: string;
  /** The member's right to write messages at all; a condition counts as allowed. */
  mayAnswer: boolean;
  /** The same for one conversation: by its options when these were read, else by the right. */
  maySend(conversationId: string): boolean;
  /** Keeps what the options of a conversation said. */
  learn(conversationId: string, maySend: boolean): void;
  /** `nth` differs for each, so that the same sentence is read out again. */
  problem: (ReplyProblem & { nth: number }) | null;
  setProblem(problem: ReplyProblem | null): void;
  /** The text field, while there is one. */
  box: RefObject<HTMLTextAreaElement | null>;
}

const Context = createContext<Reply | null>(null);
export const ReplyProvider = Context.Provider;

export function useReply(): Reply {
  const reply = useContext(Context);
  if (!reply) throw new Error('useReply needs <ReplyProvider> around the conversation');
  return reply;
}

/** The value for `ReplyProvider`. */
export function useReplyState(inbox: InboxAccess, leadId: string, mayAnswer: boolean): Reply {
  const [problem, setProblem] = useState<Reply['problem']>(null);
  const [known, setKnown] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const box = useRef<HTMLTextAreaElement>(null);
  const count = useRef(0);
  return useMemo(
    () => ({
      ...{ inbox, leadId, mayAnswer, problem, box },
      maySend: (id) => mayAnswer && (known.get(id) ?? true),
      learn: (id, maySend) =>
        setKnown((all) => (all.get(id) === maySend ? all : new Map(all).set(id, maySend))),
      setProblem(next) {
        count.current += 1;
        setProblem(next && { ...next, nth: count.current });
      },
    }),
    [inbox, leadId, mayAnswer, problem, known],
  );
}

/**
 * Calls `onLost` when the element is taken away while it has the focus, just before it goes: the
 * browser would leave a keyboard at the top of the page.
 */
export function useFocusLost<T extends HTMLElement>(
  element: RefObject<T | null>,
  onLost: (element: T) => void,
): void {
  const lost = useRef(onLost);
  lost.current = onLost;
  useLayoutEffect(() => {
    const el = element.current;
    return () => {
      if (el && document.activeElement === el) lost.current(el);
    };
  }, [element]);
}

/** For a button in the timeline: the keyboard stays there. */
export const focusLog = (button: HTMLElement): void =>
  button.closest<HTMLElement>('[role="log"]')?.focus({ preventScroll: true });
