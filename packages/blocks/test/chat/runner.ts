// A runner of the chat that keeps conversations as the server does: every call waits until the
// test settles it, so that a test says which answer comes first.
import { act } from 'react';
import { vi } from 'vitest';
import type {
  AskAnswer,
  AskMessage,
  AskPart,
  AskRunner,
  Conversation,
  ConversationMessage,
  ConversationPage,
  ConverseAnswer,
  ConverseInput,
  ProposalOutcome,
} from '../../src';

export interface Call<I, O> {
  input: I;
  resolve(value: O): Promise<void>;
  /** Fails with a code; the message holds the marker no screen may show. */
  fail(code?: string, issues?: { path: string; code: string }[], more?: object): Promise<void>;
}

/** Stands in the message of every error; no screen may show it. */
export const MARKER = 'SERVERWORDS';

function queue<I, O>() {
  const calls: Call<I, O>[] = [];
  const call = (input: I) =>
    new Promise<O>((resolve, reject) => {
      calls.push({
        input,
        resolve: (value) => act(async () => resolve(value)),
        fail: (code, issues, more = {}) =>
          act(async () =>
            reject(
              Object.assign(
                new Error(`${MARKER} ${code}`),
                code ? { code } : {},
                issues ? { issues } : {},
                more,
              ),
            ),
          ),
      });
    });
  return { calls, call };
}

export interface FakeRunner {
  runner: AskRunner;
  asked: Call<readonly AskMessage[], AskAnswer>[];
  conversed: Call<ConverseInput, ConverseAnswer>[];
  got: Call<string, Conversation>[];
}

/** As `fakeRunner`, where the list and deleting wait for the test too. */
export function listRunner() {
  const fake = fakeRunner();
  const listed = queue<string | undefined, ConversationPage>();
  const removed = queue<string, void>();
  fake.runner = { ...fake.runner, list: listed.call, remove: removed.call };
  return { ...fake, listed: listed.calls, removed: removed.calls };
}

/** As `fakeRunner`, where a proposal can be decided; both calls wait for the test. */
export function decideRunner() {
  const fake = fakeRunner();
  const confirmed = queue<string, ProposalOutcome>();
  const dismissed = queue<string, void>();
  // Spies, so that a test reads everything the block passes along.
  const confirm = vi.fn(confirmed.call);
  const dismiss = vi.fn(dismissed.call);
  fake.runner = { ...fake.runner, confirm, dismiss };
  return { ...fake, confirm, dismiss, confirmed: confirmed.calls, dismissed: dismissed.calls };
}

export function fakeRunner(): FakeRunner {
  const asked = queue<readonly AskMessage[], AskAnswer>();
  const conversed = queue<ConverseInput, ConverseAnswer>();
  const got = queue<string, Conversation>();
  return {
    asked: asked.calls,
    conversed: conversed.calls,
    got: got.calls,
    runner: {
      ask: asked.call,
      converse: conversed.call,
      get: got.call,
      list: async () => ({ items: [], nextCursor: null }),
      remove: async () => {},
    },
  };
}

const createdAt = '2026-01-01T00:00:00.000Z';
export const words = (text: string): AskPart[] => [{ kind: 'text', text }];

/** The answer of `converse` at number `seq` of conversation `id`. */
export const answer = (
  id: string,
  seq: number,
  parts: AskPart[],
  stopped: ConverseAnswer['stopped'] = 'done',
): ConverseAnswer => ({
  conversationId: id,
  title: `Title of ${id}`,
  seq,
  createdAt,
  stopped,
  parts,
  answer: parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n\n'),
});

export const question = (seq: number, text: string): ConversationMessage => ({
  seq,
  role: 'user',
  parts: words(text),
  stopped: null,
  withheld: false,
  createdAt,
});
export const reply = (
  seq: number,
  parts: AskPart[],
  more: Partial<ConversationMessage> = {},
): ConversationMessage => ({
  seq,
  role: 'assistant',
  parts,
  stopped: 'done',
  withheld: false,
  createdAt,
  ...more,
});
export const conversation = (
  id: string,
  messages: ConversationMessage[],
  closed = false,
): Conversation => ({
  id,
  title: `Title of ${id}`,
  closed,
  closedReason: closed ? 'access_changed' : null,
  messages,
});
