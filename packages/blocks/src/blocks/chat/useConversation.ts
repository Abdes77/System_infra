// The conversation the chat block shows, over `useAsk()`. With `converse` it is kept on the server:
// a question has an id of its own, so sending it again never asks it twice. Without, or once the
// server says that this session or preview keeps nothing, it is asked with `ask` and lives on
// screen only. The server's word on a conversation (closed, gone, withheld) always wins; nothing
// is kept on the device.
import { newId } from '@erp/db/id';
import { useEffect, useRef, useState } from 'react';
import { type AskRunner, type Conversation, type ConverseAnswer, useAsk } from '../../hooks.ts';
import { errorKey, MAX_MESSAGES, withQuestion } from './conversation.ts';
import {
  addExchange,
  asAskMessages,
  isEmpty,
  mergeRead,
  questionMessage,
  type ShownMessage,
  storedMessage,
  topOf,
} from './shown.ts';

export type { ShownMessage } from './shown.ts';

/** `closed`: the user's access changed. `gone`: deleted or expired. Both show no message. */
export type ConversationState = 'open' | 'full' | 'closed' | 'gone';

export interface ConversationView {
  /** False: asked with `ask`, held on screen only. */
  kept: boolean;
  id: string | null;
  title: string;
  state: ConversationState;
  /** Of opening a conversation: `error` when it could not be read. */
  status: 'ready' | 'loading' | 'error';
  messages: ShownMessage[];
  /** A question is on its way. */
  pending: boolean;
  /** Why the last question got no answer (a key under `records:chat.`). */
  failed: { errorKey: string; retry: (() => void) | null } | null;
  /** The newest answer that arrived while the conversation was open; for the announcement. */
  arrived: ShownMessage | null;
  /** Asks; nothing while a question is on its way or the conversation takes none. */
  send(text: string): void;
  open(id: string): void;
  startNew(): void;
  /** Reads the open conversation again; rejects when it could not be read. */
  reread(): Promise<void>;
  /** Counts answers and closings, so that the list knows when to read again. */
  changed: number;
  /** A call answered `HISTORY_UNAVAILABLE`: from now on nothing is kept. */
  notKept(): void;
}

/** The last question while it has no answer. */
interface Asked {
  messageId: string;
  conversationId: string | null;
  text: string;
  /** The highest number on screen when it was asked. */
  after: number;
  /** Null while it is on its way. */
  errorKey: string | null;
  /** Whether asking it again can help. */
  again: boolean;
}

interface Shown {
  id: string | null;
  title: string;
  state: ConversationState;
  status: ConversationView['status'];
  messages: ShownMessage[];
  asked: Asked | null;
  arrived: ShownMessage | null;
}

const EMPTY: Shown = {
  id: null,
  title: '',
  state: 'open',
  status: 'ready',
  messages: [],
  asked: null,
  arrived: null,
};

/** Refusals that would be the same again. */
const FINAL: ReadonlySet<string | undefined> = new Set([
  'DAILY_LIMIT',
  'FORBIDDEN',
  'TENANT_LOCKED',
  'TENANT_READ_ONLY',
  'CONVERSATION_CLOSED',
  'CONVERSATION_FULL',
  'AI_DECLINED',
]);

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;
const NOT_STORED = 'HISTORY_UNAVAILABLE';

/** `full` from the most messages on, before the server has to refuse; and it stays full. */
const fullOr = (state: ConversationState, messages: readonly ShownMessage[]): ConversationState =>
  state === 'open' && messages.length >= MAX_MESSAGES ? 'full' : state;

/** What the calls share between renders. */
interface Now {
  runner: AskRunner | null;
  shown: Shown;
  refused: boolean;
  mounted: boolean;
  /** The number of the view: an answer for an older one changes no message. */
  view: number;
  /** The readings started so far, and the newest one that is on screen. */
  reads: number;
  applied: number;
}

interface Tell {
  shown(next: Shown): void;
  refused(): void;
  changed(): void;
}

function conversationActions(now: Now, tell: Tell) {
  const put = (patch: Partial<Shown>) => {
    now.shown = { ...now.shown, ...patch };
    tell.shown(now.shown);
  };
  const kept = () => !now.refused && now.runner?.converse !== undefined;

  /** The conversation is over: nothing of it stays, and no answer on its way comes in. */
  const end = (state: 'closed' | 'gone') => {
    now.view += 1;
    put({ ...EMPTY, id: now.shown.id, state });
    tell.changed();
  };

  const notKept = () => {
    if (now.refused) return;
    now.refused = true;
    tell.refused();
    const { status, state } = now.shown;
    // What is on screen stays and goes on with `ask`; one that was being opened never comes.
    put(status === 'ready' ? { id: null, state: state === 'full' ? 'open' : state } : EMPTY);
  };

  /** What a reading that started as number `order` brought. */
  const take = (got: Conversation, order: number) => {
    if (got.closed) return end('closed');
    if (order < now.applied) return;
    now.applied = order;
    const { shown } = now;
    const messages = mergeRead(
      shown.messages,
      got.messages.map((m) => storedMessage(got.id, m)),
    );
    // An answer that was announced and is withheld since is not said any more.
    const arrived = messages.find((m) => m.seq === shown.arrived?.seq);
    put({
      title: got.title,
      status: 'ready',
      messages,
      state: fullOr(shown.state, messages),
      arrived: arrived?.withheld && !shown.arrived?.withheld ? null : shown.arrived,
    });
  };

  /** Reads conversation `id` into the present view; rejects when it could not be read. */
  const read = async (id: string): Promise<void> => {
    const { runner, view } = now;
    if (!runner?.get || !kept()) return;
    now.reads += 1;
    const order = now.reads;
    let got: Conversation;
    try {
      got = await runner.get(id);
    } catch (error) {
      if (codeOf(error) === NOT_STORED) return notKept();
      if (view !== now.view || !kept()) return;
      if (codeOf(error) === 'NOT_FOUND') return end('gone');
      throw error;
    }
    if (view === now.view && kept()) take(got, order);
  };
  /** As `read`, where a failure leaves what is on screen. */
  const readQuietly = (id: string) => read(id).catch(() => {});

  /** An answer of `converse` to a question asked in view `view`. */
  const answered = async (asked: Asked, answer: ConverseAnswer, view: number) => {
    tell.changed();
    const id = answer.conversationId;
    if (view !== now.view) {
      // Left meanwhile. Whoever came back to the same conversation gets the answer by reading it.
      if (now.mounted && now.shown.id === id && now.shown.state === 'open') await readQuietly(id);
      return;
    }
    put({ id, title: answer.title });
    // Without a part it may be a withheld one (a repeated question): only a reading tells.
    if (answer.stopped === 'done' && isEmpty(answer.parts)) {
      await readQuietly(id);
      if (view !== now.view) return;
    }
    const top = topOf(now.shown.messages);
    const messages = addExchange(now.shown.messages, [
      questionMessage(asked.messageId, asked.text, answer.seq - 1),
      storedMessage(id, { ...answer, role: 'assistant', withheld: false }),
    ]);
    put({
      messages,
      asked: null,
      arrived: messages.find((m) => m.seq === answer.seq) ?? null,
      state: fullOr(now.shown.state, messages),
    });
    // Asked in another tab too, or an answer that got lost: read what stands between.
    if (answer.seq - 2 > top) await readQuietly(id);
  };

  const failed = (asked: Asked, error: unknown, view: number, stored: boolean) => {
    const code = codeOf(error);
    const over =
      stored && code === 'CONVERSATION_CLOSED'
        ? 'closed'
        : stored && code === 'NOT_FOUND'
          ? 'gone'
          : null;
    if (view !== now.view) {
      if (over) tell.changed();
      return;
    }
    if (over) return end(over);
    put({
      asked: { ...asked, errorKey: errorKey(code), again: !FINAL.has(code) },
      ...(code === 'CONVERSATION_FULL' ? { state: 'full' as const } : {}),
    });
  };

  /** Asks without keeping: the whole conversation goes along each time. */
  const askOnce = async (runner: AskRunner, asked: Asked, view: number) => {
    try {
      const result = await runner.ask(withQuestion(asAskMessages(now.shown.messages), asked.text));
      if (view !== now.view) return;
      if (result.stopped === 'step_limit' || result.answer === '') {
        put({ asked: { ...asked, errorKey: 'error.stepLimit', again: false } });
        return;
      }
      const reply: ShownMessage = {
        key: `${asked.messageId}:answer`,
        seq: null,
        role: 'assistant',
        parts: [{ kind: 'text', text: result.answer }],
        stopped: 'done',
        withheld: false,
      };
      const question = questionMessage(asked.messageId, asked.text, null);
      put({
        messages: [...now.shown.messages, question, reply],
        asked: null,
        arrived: reply,
      });
      tell.changed();
    } catch (error) {
      failed(asked, error, view, false);
    }
  };

  const ask = async (question: Asked) => {
    const { runner, view } = now;
    if (!runner) return;
    const asked = { ...question, errorKey: null };
    put({ asked, arrived: null });
    if (kept() && runner.converse) {
      const { conversationId, messageId, text } = asked;
      let answer: ConverseAnswer;
      try {
        answer = await runner.converse({ conversationId, messageId, text });
      } catch (error) {
        if (codeOf(error) !== NOT_STORED) return failed(asked, error, view, true);
        notKept();
        // Nobody would see the answer of a question that was left.
        if (view === now.view) await askOnce(runner, asked, view);
        return;
      }
      return answered(asked, answer, view);
    }
    await askOnce(runner, asked, view);
  };

  return {
    notKept,
    send(text: string) {
      const { id, state, status, messages, asked } = now.shown;
      const question = text.trim();
      if (question === '' || state !== 'open' || status !== 'ready') return;
      if (asked && asked.errorKey === null) return;
      // A question that failed was never kept, so the new one takes its place; without keeping it
      // stays on screen and is sent along, as before.
      if (asked && !kept()) {
        put({ messages: [...messages, questionMessage(asked.messageId, asked.text, null)] });
      }
      void ask({
        messageId: newId(),
        conversationId: id,
        text: question,
        after: topOf(messages),
        errorKey: null,
        again: false,
      });
    },
    retry() {
      const { asked } = now.shown;
      if (asked?.errorKey) void ask(asked);
    },
    open(id: string) {
      if (!kept()) return;
      now.view += 1;
      const { view } = now;
      put({ ...EMPTY, id, status: 'loading' });
      read(id).catch(() => {
        if (view === now.view && now.shown.status === 'loading') put({ status: 'error' });
      });
    },
    startNew() {
      now.view += 1;
      put(EMPTY);
    },
    async reread() {
      const { id, state } = now.shown;
      if (id !== null && state !== 'closed' && state !== 'gone') await read(id);
    },
  };
}

export function useConversation(): ConversationView {
  const runner = useAsk();
  const [shown, setShown] = useState(EMPTY);
  const [refused, setRefused] = useState(false);
  const [changed, setChanged] = useState(0);
  const now = useRef<Now>({
    runner,
    shown: EMPTY,
    refused: false,
    mounted: false,
    view: 0,
    reads: 0,
    applied: 0,
  });
  now.current.runner = runner;
  // One set for as long as the block is mounted, so that an effect may depend on them.
  const [actions] = useState(() =>
    conversationActions(now.current, {
      shown: setShown,
      refused: () => setRefused(true),
      changed: () => setChanged((n) => n + 1),
    }),
  );
  useEffect(() => {
    const at = now.current;
    at.mounted = true;
    return () => {
      at.mounted = false;
      at.view += 1;
    };
  }, []);

  const { asked, ...view } = shown;
  // A reading can bring the question before its own call is answered: it is then shown once.
  const read =
    asked !== null &&
    view.messages.some(
      (m) =>
        m.role === 'user' &&
        (m.seq ?? 0) > asked.after &&
        m.parts.some((p) => p.kind === 'text' && p.text === asked.text),
    );
  return {
    ...view,
    kept: !refused && runner?.converse !== undefined,
    messages:
      asked && !read
        ? [...view.messages, questionMessage(asked.messageId, asked.text, null)]
        : view.messages,
    pending: asked !== null && asked.errorKey === null,
    failed: asked?.errorKey
      ? { errorKey: asked.errorKey, retry: asked.again ? actions.retry : null }
      : null,
    changed,
    send: actions.send,
    open: actions.open,
    startNew: actions.startNew,
    reread: actions.reread,
    notKept: actions.notKept,
  };
}
