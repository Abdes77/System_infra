// What the reply box shares with the buttons in the timeline ("Try again", "Send again"), which
// stand inside memoized messages: whether the member may answer, the sentence at the box, and the
// way to answer in a message's conversation.
// Nothing that is typed goes through here, so typing draws none of them.
import {
  createContext,
  type RefObject,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { InboxAccess } from '../../inbox.ts';

/** Why a press did not go out, as it stands at the box. */
interface ReplyProblem {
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
  /** Whether nothing but an approved message can go out there, as far as it is known. */
  isShut(conversationId: string): boolean;
  /** Keeps what the options of a conversation said. */
  learn(conversationId: string, maySend: boolean, isShut?: boolean): void;
  /** `nth` differs for each, so that the same sentence is read out again. */
  problem: (ReplyProblem & { nth: number }) | null;
  setProblem(problem: ReplyProblem | null): void;
  /** The text field, while there is one. */
  box: RefObject<HTMLTextAreaElement | null>;
  /** The search of the approved messages, while it stands in the box's place. */
  search: RefObject<HTMLInputElement | null>;
  /** Moves "Answer on" to a conversation and goes there; set by the reply box. */
  pick: RefObject<((conversationId: string) => void) | null>;
}

/**
 * The sentence at the box, for each lead beside what is typed for it: a press may be refused after
 * the member went on to another lead, and the text that came back has its reason when they return.
 * Kept with the inbox of the signed-in member, and gone with it.
 */
const problems = new WeakMap<InboxAccess, Map<string, NonNullable<Reply['problem']>>>();
const listeners = new Set<() => void>();
const onProblem = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
let count = 0;

const Context = createContext<Reply | null>(null);
export const ReplyProvider = Context.Provider;

export function useReply(): Reply {
  const reply = useContext(Context);
  if (!reply) throw new Error('useReply needs <ReplyProvider> around the conversation');
  return reply;
}

/** The lead whose conversation this is; null outside of one. */
export const useOpenLead = (): string | null => useContext(Context)?.leadId ?? null;

/** What the options of a conversation said. */
interface Known {
  maySend: boolean;
  isShut: boolean;
}

/** The value for `ReplyProvider`. */
export function useReplyState(inbox: InboxAccess, leadId: string, mayAnswer: boolean): Reply {
  const problem = useSyncExternalStore(onProblem, () => problems.get(inbox)?.get(leadId) ?? null);
  const [known, setKnown] = useState<ReadonlyMap<string, Known>>(() => new Map());
  const learn = useCallback<Reply['learn']>(
    (id, maySend, isShut = false) =>
      setKnown((all) => {
        const before = all.get(id);
        return before?.maySend === maySend && before.isShut === isShut
          ? all
          : new Map(all).set(id, { maySend, isShut });
      }),
    [],
  );
  const box = useRef<HTMLTextAreaElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const pick = useRef<Reply['pick']['current']>(null);
  return useMemo(
    () => ({
      ...{ inbox, leadId, mayAnswer, learn, problem, box, search, pick },
      maySend: (id) => mayAnswer && (known.get(id)?.maySend ?? true),
      isShut: (id) => known.get(id)?.isShut ?? false,
      setProblem(next) {
        const kept = problems.get(inbox) ?? new Map();
        problems.set(inbox, kept);
        count += 1;
        if (next) kept.set(leadId, { ...next, nth: count });
        else kept.delete(leadId);
        for (const listener of [...listeners]) listener();
      },
    }),
    [inbox, leadId, mayAnswer, learn, problem, known],
  );
}

/**
 * Calls `onLost` when the element is taken away while the focus is on it or in it, just before it
 * goes: the browser would leave a keyboard at the top of the page.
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
      if (el?.contains(document.activeElement)) lost.current(el);
    };
  }, [element]);
}

/** For a button in the timeline: the keyboard stays there. */
export const focusLog = (button: HTMLElement): void =>
  button.closest<HTMLElement>('[role="log"]')?.focus({ preventScroll: true });
