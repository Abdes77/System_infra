// The chat's question runner of the data layer (step S096): present only with the feature
// `ai.chat`, it calls `ai.ask` and turns the daily limit into a code of its own. With
// `ai.history` as well (step T13DS08) it also works on the user's stored conversations, and with
// `ai.actions` on top (step T13BS05) it decides the changes an answer proposed.
import {
  type AskPart,
  type AskRunner,
  type ProposalOutcome,
  useAsk,
  useRecords,
  useTotals,
} from '@erp/blocks';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { computedKey } from '../../src/data/keys.ts';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import {
  FakeApiError,
  fakeApi,
  flush,
  type Mounted,
  meOf,
  mountRuntime,
  row,
  titles,
} from './helpers.tsx';

let mounted: Mounted | undefined;
let runner: AskRunner | null | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  runner = undefined;
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
});

function Probe() {
  runner = useAsk();
  return null;
}

function withChat(features: string[], ask = vi.fn()) {
  const fake = fakeApi();
  fake.me.mockResolvedValue({ ...meOf(), features });
  return { fake: { ...fake, api: { ...fake.api, ai: { ask } } }, ask };
}

describe('useAsk', () => {
  it('is null for a tenant without ai.chat, even when the client has the procedure', async () => {
    const { fake, ask } = withChat(['core']);
    mounted = await mountRuntime(fake.api, <Probe />);
    expect(runner).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });

  it('calls ai.ask with the messages and gives back the answer', async () => {
    const ask = vi.fn(async () => ({ answer: 'Three.', stopped: 'done' as const, steps: 2 }));
    const { fake } = withChat(['core', 'ai.chat'], ask);
    mounted = await mountRuntime(fake.api, <Probe />);
    const messages = [{ role: 'user' as const, content: 'How many?' }];
    await expect(runner?.ask(messages)).resolves.toEqual({ answer: 'Three.', stopped: 'done' });
    expect(ask).toHaveBeenCalledWith({ messages });
  });

  it('turns the daily limit into the code DAILY_LIMIT and keeps other codes', async () => {
    const ask = vi
      .fn()
      .mockRejectedValueOnce(
        new FakeApiError('VALIDATION', { issues: [{ path: 'aiRequests', code: 'daily_limit' }] }),
      )
      .mockRejectedValueOnce(new FakeApiError('TENANT_LOCKED'));
    const { fake } = withChat(['core', 'ai.chat'], ask);
    mounted = await mountRuntime(fake.api, <Probe />);
    const messages = [{ role: 'user' as const, content: 'Hi' }];
    await expect(runner?.ask(messages)).rejects.toMatchObject({ code: 'DAILY_LIMIT' });
    await expect(runner?.ask(messages)).rejects.toMatchObject({ code: 'TENANT_LOCKED' });
  });
});

const CONVERSATION = '0190a2c4-0000-7000-8000-000000000001';
const MESSAGE = '0190a2c4-0000-7000-8000-000000000002';
const RECORD = '0190a2c4-0000-7000-8000-000000000003';
const PROPOSAL = '0190a2c4-0000-7000-8000-000000000004';
const parts: AskPart[] = [
  { kind: 'text', text: 'Two are open.' },
  { kind: 'record', typeId: 'deal', id: RECORD },
  { kind: 'table', typeId: 'deal', ids: [RECORD], fieldIds: ['title'] },
  { kind: 'chart', typeId: 'deal', query: { typeId: 'deal', measures: [] }, chart: 'bar' },
  {
    kind: 'proposal',
    proposalId: PROPOSAL,
    action: 'update',
    state: 'proposed',
    expiresAt: '2026-01-01T01:00:00.000Z',
    typeId: 'deal',
    recordId: RECORD,
    values: { title: 'Renamed' },
  },
];
const CHAT = ['core', 'ai.chat'];
const HISTORY = ['core', 'ai.chat', 'ai.history'];
const MEMBERS = ['converse', 'list', 'get', 'remove'] as const;
const exchange = { conversationId: CONVERSATION, messageId: MESSAGE, text: 'Which are open?' };

function historyApi() {
  return {
    ask: vi.fn(),
    converse: vi.fn(async () => ({
      conversationId: CONVERSATION,
      title: 'Which are open?',
      message: { seq: 2, parts, stopped: 'done' as const, createdAt: '2026-01-01T00:00:00.000Z' },
    })),
    conversationList: vi.fn(async () => ({
      items: [
        { id: CONVERSATION, title: 'T', updatedAt: '2026-01-01T00:00:00.000Z', closed: true },
      ],
      nextCursor: 'next',
    })),
    conversationGet: vi.fn(async () => ({
      id: CONVERSATION,
      title: 'T',
      closed: true,
      closedReason: 'access_changed' as const,
      messages: [],
    })),
    conversationRemove: vi.fn(async () => ({ ok: true as const })),
  };
}

async function mountHistory(
  features: string[],
  ai: Partial<ReturnType<typeof historyApi>> = historyApi(),
  support: { staffId: string; expiresAt: string } | null = null,
) {
  const fake = fakeApi();
  fake.me.mockResolvedValue({ ...meOf(), features, support } as ReturnType<typeof meOf>);
  mounted = await mountRuntime({ ...fake.api, ai } as unknown as RuntimeApi, <Probe />);
}

const membersOf = (r: AskRunner | null | undefined) => Object.keys(r ?? {}).sort();

describe('useAsk and stored conversations', () => {
  it('has only ask without ai.history, also when the client has the procedures', async () => {
    await mountHistory(CHAT);
    expect(membersOf(runner)).toEqual(['ask']);
  });

  it('has only ask in a support session', async () => {
    await mountHistory(HISTORY, historyApi(), {
      staffId: 's1',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    expect(membersOf(runner)).toEqual(['ask']);
  });

  it('has only ask when the client lacks one of the procedures', async () => {
    const { conversationRemove: _, ...ai } = historyApi();
    await mountHistory(HISTORY, ai);
    expect(membersOf(runner)).toEqual(['ask']);
  });

  it('is null with ai.history but without ai.chat', async () => {
    await mountHistory(['core', 'ai.history']);
    expect(runner).toBeNull();
  });

  it('calls ai.converse and gives the text, the parts and the conversation', async () => {
    const ai = historyApi();
    await mountHistory(HISTORY, ai);
    expect(membersOf(runner)).toEqual(['ask', ...MEMBERS].sort());
    await expect(runner?.converse?.(exchange)).resolves.toEqual({
      conversationId: CONVERSATION,
      title: 'Which are open?',
      seq: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      stopped: 'done',
      answer: 'Two are open.',
      parts,
    });
    expect(ai.converse).toHaveBeenCalledWith(exchange);
  });

  it('lists, reads and removes conversations through their procedures', async () => {
    const ai = historyApi();
    await mountHistory(HISTORY, ai);
    await expect(runner?.list?.()).resolves.toMatchObject({
      items: [{ id: CONVERSATION, closed: true }],
      nextCursor: 'next',
    });
    expect(ai.conversationList).toHaveBeenLastCalledWith({});
    await runner?.list?.('next');
    expect(ai.conversationList).toHaveBeenLastCalledWith({ cursor: 'next' });
    await expect(runner?.get?.(CONVERSATION)).resolves.toMatchObject({
      closed: true,
      closedReason: 'access_changed',
      messages: [],
    });
    expect(ai.conversationGet).toHaveBeenCalledWith({ id: CONVERSATION });
    await expect(runner?.remove?.(CONVERSATION)).resolves.toBeUndefined();
    expect(ai.conversationRemove).toHaveBeenCalledWith({ id: CONVERSATION });
  });

  it('turns the refusals of a conversation into codes of their own', async () => {
    const ai = historyApi();
    await mountHistory(HISTORY, ai);
    const cases = [
      ['conversation_closed', 'CONVERSATION_CLOSED'],
      ['conversation_full', 'CONVERSATION_FULL'],
      ['support_session', 'HISTORY_UNAVAILABLE'],
      ['preview', 'HISTORY_UNAVAILABLE'],
      ['daily_limit', 'DAILY_LIMIT'],
      ['feature_off', 'VALIDATION'],
    ] as const;
    for (const [issue, code] of cases) {
      ai.converse.mockRejectedValueOnce(
        new FakeApiError('VALIDATION', { issues: [{ path: '', code: issue }] }),
      );
      await expect(runner?.converse?.(exchange)).rejects.toMatchObject({ code });
    }
    const preview = new FakeApiError('VALIDATION', { issues: [{ path: '', code: 'preview' }] });
    ai.conversationList.mockRejectedValueOnce(preview);
    await expect(runner?.list?.()).rejects.toMatchObject({ code: 'HISTORY_UNAVAILABLE' });
    ai.conversationGet.mockRejectedValueOnce(new FakeApiError('NOT_FOUND'));
    await expect(runner?.get?.(CONVERSATION)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    ai.conversationRemove.mockRejectedValueOnce(preview);
    await expect(runner?.remove?.(CONVERSATION)).rejects.toMatchObject({
      code: 'HISTORY_UNAVAILABLE',
    });
  });

  it('keeps one runner across renders when the client makes new procedures per read', async () => {
    // An oRPC client answers each property read with a new proxy.
    const fake = fakeApi();
    fake.me.mockResolvedValue({ ...meOf(), features: ACTIONS });
    const api = new Proxy(fake.api, {
      get: (target, key, receiver) =>
        key === 'ai' ? actionsApi() : Reflect.get(target, key, receiver),
    });
    const host = document.createElement('div');
    const root = createRoot(host);
    const client = createRuntimeQueryClient();
    mounted = { client, unmount: () => act(async () => root.unmount()) };
    const draw = (n: number) =>
      act(async () =>
        root.render(
          <RuntimeDataProvider api={api} queryClient={client}>
            <Probe />
            <span>{n}</span>
          </RuntimeDataProvider>,
        ),
      );
    await draw(1);
    await flush();
    const first = runner;
    expect(membersOf(first)).toEqual(['ask', 'confirm', 'dismiss', ...MEMBERS].sort());
    await draw(2);
    await flush();
    expect(host.textContent).toBe('2');
    expect(runner).toBe(first);
  });

  it('declares the parts as the API contract does', () => {
    type Converse = NonNullable<NonNullable<RuntimeApi['ai']>['converse']>;
    type AnswerPart = Awaited<ReturnType<Converse>>['message']['parts'][number];
    expectTypeOf<AskPart>().toExtend<AnswerPart>();
    expectTypeOf<AnswerPart>().toExtend<AskPart>();
    // Assignability does not see an optional key that only one side has.
    type Keys<P> = P extends { kind: infer K } ? [K, keyof P] : never;
    expectTypeOf<Keys<AskPart>>().toEqualTypeOf<Keys<AnswerPart>>();
    type Query<P> = Extract<P, { kind: 'chart' }> extends { query: infer Q } ? Q : never;
    expectTypeOf<keyof Query<AskPart>>().toEqualTypeOf<keyof Query<AnswerPart>>();
    type QueryScope<P> = Query<P> extends { scope?: infer S } ? NonNullable<S> : never;
    expectTypeOf<keyof QueryScope<AskPart>>().toEqualTypeOf<keyof QueryScope<AnswerPart>>();
  });
});

const ACTIONS = [...HISTORY, 'ai.actions'];
const issue = (code: string) =>
  new FakeApiError('VALIDATION', { issues: [{ path: 'proposalId', code }] });

function actionsApi() {
  return {
    ...historyApi(),
    actionConfirm: vi.fn(
      async (_input: { proposalId: string }): Promise<ProposalOutcome> => ({
        state: 'confirmed',
        typeId: 'task',
        recordId: 'a',
        version: 2,
      }),
    ),
    actionDismiss: vi.fn(async (_input: { proposalId: string }) => ({
      state: 'dismissed' as const,
    })),
  };
}

/** Mounts the runner beside a list and a total of `task` and a list of `deal`. */
function Reads() {
  runner = useAsk();
  const tasks = useRecords({ typeId: 'task' });
  useRecords({ typeId: 'deal' });
  useTotals({ typeId: 'task', measures: [{ fn: 'count' }] });
  return (
    <ul>
      {tasks.rows.map((r) => (
        <li key={r.id}>{String(r.values.title)}</li>
      ))}
    </ul>
  );
}

async function mountActions(ai = actionsApi()) {
  const fake = fakeApi();
  fake.me.mockResolvedValue({ ...meOf(), features: ACTIONS });
  mounted = await mountRuntime({ ...fake.api, ai } as unknown as RuntimeApi, <Reads />);
  const listsOf = (typeId: string) =>
    fake.list.mock.calls.filter(([input]) => input.typeId === typeId).length;
  return { ai, fake, listsOf };
}

describe('useAsk and proposed changes', () => {
  it('has confirm and dismiss with the three features and both procedures', async () => {
    await mountHistory(ACTIONS, actionsApi());
    expect(membersOf(runner)).toEqual(['ask', 'confirm', 'dismiss', ...MEMBERS].sort());
  });

  it('has neither without ai.actions, without ai.history or in a support session', async () => {
    await mountHistory(HISTORY, actionsApi());
    expect(membersOf(runner)).toEqual(['ask', ...MEMBERS].sort());
    await mounted?.unmount();
    await mountHistory([...CHAT, 'ai.actions'], actionsApi());
    expect(membersOf(runner)).toEqual(['ask']);
    await mounted?.unmount();
    const support = { staffId: 's1', expiresAt: '2027-01-01T00:00:00.000Z' };
    await mountHistory(ACTIONS, actionsApi(), support);
    expect(membersOf(runner)).toEqual(['ask']);
  });

  it.each(['actionConfirm', 'actionDismiss'] as const)(
    'has neither, but its conversations, when the client lacks %s',
    async (missing) => {
      await mountHistory(ACTIONS, { ...actionsApi(), [missing]: undefined });
      expect(membersOf(runner)).toEqual(['ask', ...MEMBERS].sort());
    },
  );

  it('confirms by id, answers the outcome and reads the type again, not another one', async () => {
    const { ai, fake, listsOf } = await mountActions();
    expect([listsOf('task'), listsOf('deal')]).toEqual([1, 1]);
    expect(fake.totals).toHaveBeenCalledTimes(1);
    await expect(runner?.confirm?.(PROPOSAL)).resolves.toEqual({
      state: 'confirmed',
      typeId: 'task',
      recordId: 'a',
      version: 2,
    });
    expect(ai.actionConfirm.mock.calls).toEqual([[{ proposalId: PROPOSAL }]]);
    await flush();
    expect([listsOf('task'), listsOf('deal')]).toEqual([2, 1]);
    expect(fake.totals).toHaveBeenCalledTimes(2);
    expect(fake.totals).toHaveBeenLastCalledWith(expect.objectContaining({ fresh: true }));
  });

  it('reads the calculated values again: a formula may read what the action changed', async () => {
    await mountActions();
    const key = computedKey('t1', 'deal', ['a']);
    mounted?.client.setQueryData(key, { rows: [] });
    await runner?.confirm?.(PROPOSAL);
    expect(mounted?.client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('reads nothing again after a confirm that names no type', async () => {
    const { ai, fake, listsOf } = await mountActions();
    ai.actionConfirm.mockResolvedValueOnce({ state: 'confirmed', runId: MESSAGE });
    await expect(runner?.confirm?.(PROPOSAL)).resolves.toEqual({
      state: 'confirmed',
      runId: MESSAGE,
    });
    await flush();
    expect([listsOf('task'), listsOf('deal')]).toEqual([1, 1]);
    expect(fake.totals).toHaveBeenCalledTimes(1);
  });

  it('puts the current row of a conflict into the cache', async () => {
    const { ai } = await mountActions();
    expect(titles()).toEqual(['A', 'B']);
    const current = row('a', { title: 'Theirs' }, 5);
    ai.actionConfirm.mockRejectedValueOnce(new FakeApiError('CONFLICT', { current }));
    await expect(runner?.confirm?.(PROPOSAL)).rejects.toMatchObject({ code: 'CONFLICT', current });
    await flush();
    expect(titles()).toEqual(['Theirs', 'B']);
  });

  it('turns the refusals of a proposal into codes of their own', async () => {
    const { ai, listsOf } = await mountActions();
    const cases = [
      [issue('expired'), 'PROPOSAL_EXPIRED'],
      [issue('not_open'), 'PROPOSAL_NOT_OPEN'],
      [issue('answer_withheld'), 'PROPOSAL_WITHHELD'],
      [issue('limit_runs'), 'PROPOSAL_LIMIT'],
      [issue('conversation_closed'), 'CONVERSATION_CLOSED'],
      [issue('support_session'), 'HISTORY_UNAVAILABLE'],
      [issue('required'), 'VALIDATION'],
      [new FakeApiError('CONFLICT', { reason: 'command_used' }), 'CONFLICT'],
      [new FakeApiError('FORBIDDEN'), 'FORBIDDEN'],
      [new FakeApiError('QUOTA_EXCEEDED'), 'QUOTA_EXCEEDED'],
      [new FakeApiError('TENANT_READ_ONLY'), 'TENANT_READ_ONLY'],
    ] as const;
    for (const [error, code] of cases) {
      ai.actionConfirm.mockRejectedValueOnce(error);
      await expect(runner?.confirm?.(PROPOSAL)).rejects.toMatchObject({ code });
      ai.actionDismiss.mockRejectedValueOnce(error);
      await expect(runner?.dismiss?.(PROPOSAL)).rejects.toMatchObject({ code });
    }
    await flush();
    expect(listsOf('task')).toBe(1);
  });

  it('dismisses by id and reads nothing again', async () => {
    const { ai, listsOf } = await mountActions();
    await expect(runner?.dismiss?.(PROPOSAL)).resolves.toBeUndefined();
    expect(ai.actionDismiss.mock.calls).toEqual([[{ proposalId: PROPOSAL }]]);
    await flush();
    expect(listsOf('task')).toBe(1);
  });

  it('declares the outcome as the API contract does', () => {
    type Confirm = NonNullable<NonNullable<RuntimeApi['ai']>['actionConfirm']>;
    type Outcome = Awaited<ReturnType<Confirm>>;
    expectTypeOf<ProposalOutcome>().toExtend<Outcome>();
    expectTypeOf<Outcome>().toExtend<ProposalOutcome>();
    expectTypeOf<keyof ProposalOutcome>().toEqualTypeOf<keyof Outcome>();
  });
});
