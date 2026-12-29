// The chat block (step S096): the message list and input call `useAsk` and nothing else, the
// conversation goes to the runtime whole, a failure shows the catalog text of its code, and a
// tenant without the feature gets nothing.
import { readFileSync } from 'node:fs';
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskAnswer,
  type AskMessage,
  type AskPart,
  type AskRunner,
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import {
  errorKey,
  MAX_MESSAGES,
  proposalErrorKey,
  withQuestion,
} from '../../src/blocks/chat/conversation.ts';
import { chatBlock } from '../../src/blocks/chat/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, setValue, wait } from '../list/helpers.tsx';

const node = (settings: Record<string, unknown> = {}): BlockNode =>
  ({
    id: '0190a2c4-0000-7000-8000-0000000000c1',
    type: 'chat',
    v: 1,
    settings,
  }) as BlockNode;

let view: Mounted;
let registry: BlockRegistry;
const asked: AskMessage[][] = [];
const ask = vi.fn<AskRunner['ask']>();

const runtime = (
  features: string[],
  withAsk = true,
  more: Partial<AskRunner> = {},
): BlockRuntime => {
  const unused = (): never => {
    throw new Error('not used by the chat block');
  };
  return {
    features,
    useRecords: unused,
    useRecord: unused,
    useTotals: unused,
    useLabels: unused,
    useAction: unused,
    usePageScope: unused,
    ...(withAsk ? { useAsk: () => ({ ask, ...more }) } : {}),
  };
};

beforeAll(async () => {
  await chatBlock.component();
});
beforeEach(() => {
  view = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  asked.length = 0;
  ask.mockReset();
  ask.mockImplementation(async (messages) => {
    asked.push([...messages]);
    return { answer: 'You have 3 deals.', stopped: 'done' } satisfies AskAnswer;
  });
});
afterEach(() => view.unmount());

async function show(rt: BlockRuntime, settings: Record<string, unknown> = {}) {
  await view.render(
    <BlockRuntimeContext.Provider value={rt}>
      <BlockBoundary registry={registry} node={node(settings)} emit={() => {}} />
    </BlockRuntimeContext.Provider>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="chat-block"]'); i++) await wait(10);
}
const q = (sel: string) => view.host.querySelector(sel);
const send = async (text: string) => {
  await setValue(q('input'), text);
  await click(q('button[type="submit"]'));
  await wait(10);
};

describe('chat block', () => {
  it('sends the question and shows the answer after it', async () => {
    await show(runtime(['core', 'ai.chat']));
    expect(q('[role="log"]')?.textContent).toContain('Ask a question about your records');
    await send('How many deals?');
    expect(asked).toEqual([[{ role: 'user', content: 'How many deals?' }]]);
    const items = [...view.host.querySelectorAll('[role="log"] [data-role]')];
    expect(items.map((li) => li.getAttribute('data-role'))).toEqual(['user', 'assistant']);
    expect(items[1]?.textContent).toContain('You have 3 deals.');
    expect((q('input') as HTMLInputElement).value).toBe('');
  });

  it('sends the whole conversation with each new question', async () => {
    await show(runtime(['core', 'ai.chat']));
    await send('First?');
    await send('Second?');
    expect(asked[1]).toEqual([
      { role: 'user', content: 'First?' },
      { role: 'assistant', content: 'You have 3 deals.' },
      { role: 'user', content: 'Second?' },
    ]);
  });

  it('ignores an empty question and disables sending while one is open', async () => {
    let finish: (a: AskAnswer) => void = () => {};
    ask.mockImplementation(() => new Promise<AskAnswer>((r) => (finish = r)));
    await show(runtime(['core', 'ai.chat']));
    await send('   ');
    expect(ask).not.toHaveBeenCalled();
    await send('Slow?');
    expect(ask).toHaveBeenCalledTimes(1);
    expect(q('[data-slot="chat-block"] [role="status"]')?.textContent).toContain(
      'Looking at the records',
    );
    expect((q('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
    await setValue(q('input'), 'More?');
    await click(q('button[type="submit"]'));
    expect(ask).toHaveBeenCalledTimes(1);
    finish({ answer: 'Done.', stopped: 'done' });
    await wait(10);
    expect(q('[role="log"]')?.textContent).toContain('Done.');
  });

  it('shows the catalog text of the failure and keeps the question', async () => {
    ask.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'DAILY_LIMIT' }));
    await show(runtime(['core', 'ai.chat']));
    await send('Too many?');
    expect(q('[role="alert"]')?.textContent).toContain('daily limit');
    expect(q('[role="log"] [data-role="user"]')?.textContent).toContain('Too many?');
    ask.mockRejectedValueOnce(new Error('boom'));
    await send('Again?');
    expect(q('[role="alert"]')?.textContent).toContain('could not be answered');
  });

  it('shows the catalog texts of a declined question and of an unavailable assistant', async () => {
    ask.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'AI_DECLINED' }));
    await show(runtime(['core', 'ai.chat']));
    await send('Decline?');
    expect(q('[role="alert"]')?.textContent).toContain('declined to answer');
    ask.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'AI_UNAVAILABLE' }));
    await send('Anyone there?');
    expect(q('[role="alert"]')?.textContent).toContain('not available right now');
  });

  it('says so when the model ran out of steps', async () => {
    ask.mockResolvedValueOnce({ answer: '', stopped: 'step_limit' });
    await show(runtime(['core', 'ai.chat']));
    await send('Endless?');
    expect(q('[role="alert"]')?.textContent).toContain('too many steps');
    expect(view.host.querySelectorAll('[data-role="assistant"]')).toHaveLength(0);
  });

  it('takes its heading and input hint from the settings, in the language of the page', async () => {
    await show(runtime(['core', 'ai.chat']), {
      title: { en: 'Ask the books' },
      placeholder: { en: 'Type here' },
    });
    expect(q('h2')?.textContent).toBe('Ask the books');
    expect(q('input')?.getAttribute('placeholder')).toBe('Type here');
  });

  it('asks and answers as before when the runner has every member and answers hold proposals', async () => {
    const proposal: AskPart = {
      kind: 'proposal',
      proposalId: '0190a2c4-0000-7000-8000-0000000000c2',
      action: 'create',
      state: 'proposed',
      expiresAt: '2026-01-01T01:00:00.000Z',
      typeId: 'deal',
      values: { title: 'New deal' },
    };
    const parts: AskPart[] = [{ kind: 'text', text: 'Shall I?' }, proposal];
    const createdAt = '2026-01-01T00:00:00.000Z';
    const more = {
      converse: vi.fn(async () => ({
        conversationId: 'c1',
        title: 'T',
        seq: 2,
        createdAt,
        stopped: 'done' as const,
        answer: 'Shall I?',
        parts,
      })),
      list: vi.fn(async () => ({ items: [], nextCursor: null })),
      get: vi.fn(async () => ({
        id: 'c1',
        title: 'T',
        closed: false,
        closedReason: null,
        messages: [
          {
            seq: 2,
            role: 'assistant' as const,
            parts,
            stopped: 'done' as const,
            withheld: false,
            createdAt,
          },
        ],
      })),
      remove: vi.fn(async () => {}),
      confirm: vi.fn(async () => ({ state: 'confirmed' as const })),
      dismiss: vi.fn(async () => {}),
    } satisfies Required<Omit<AskRunner, 'ask'>>;
    ask.mockImplementation(async (messages) => {
      asked.push([...messages]);
      return { answer: 'You have 3 deals.', stopped: 'done', parts };
    });
    await show(runtime(['core', 'ai.chat', 'ai.history', 'ai.actions'], true, more));
    await send('First?');
    await send('Second?');
    expect(asked[1]).toEqual([
      { role: 'user', content: 'First?' },
      { role: 'assistant', content: 'You have 3 deals.' },
      { role: 'user', content: 'Second?' },
    ]);
    const items = [...view.host.querySelectorAll('[role="log"] [data-role]')];
    expect(items.map((li) => li.getAttribute('data-role'))).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(items[3]?.textContent).toContain('You have 3 deals.');
    expect(q('[role="alert"]')).toBeNull();
    for (const member of Object.values(more)) expect(member).not.toHaveBeenCalled();
  });

  it('shows a short notice when the runtime has no chat', async () => {
    await show(runtime(['core', 'ai.chat'], false));
    expect(q('[data-slot="chat-block"]')?.textContent).toContain('not available');
    expect(q('input')).toBeNull();
  });

  it('renders nothing for a tenant without the feature ai.chat', async () => {
    await show(runtime(['core']));
    await wait(30);
    expect(q('[data-slot="chat-block"]')).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('chat conversation helpers', () => {
  it('keeps at most what one call may carry and starts with the user', () => {
    let messages: AskMessage[] = [];
    for (let n = 0; n < MAX_MESSAGES; n += 1) {
      messages = withQuestion(messages, `q${n}`);
      messages.push({ role: 'assistant', content: `a${n}` });
    }
    const next = withQuestion(messages, 'last');
    expect(next.length).toBeLessThanOrEqual(MAX_MESSAGES);
    expect(next[0]?.role).toBe('user');
    expect(next.at(-1)).toEqual({ role: 'user', content: 'last' });
  });

  it('maps an error code to a catalog key', () => {
    expect(errorKey('DAILY_LIMIT')).toBe('error.dailyLimit');
    expect(errorKey('FORBIDDEN')).toBe('error.forbidden');
    expect(errorKey('TENANT_LOCKED')).toBe('error.locked');
    expect(errorKey('TENANT_READ_ONLY')).toBe('error.readOnly');
    expect(errorKey('AI_DECLINED')).toBe('error.declined');
    expect(errorKey('AI_UNAVAILABLE')).toBe('error.unavailable');
    expect(errorKey('TENANT_MOVING')).toBe('error.moving');
    expect(errorKey(undefined)).toBe('error.failed');
  });

  it('maps the refusals of a stored conversation to their history keys', () => {
    expect(errorKey('CONVERSATION_CLOSED')).toBe('history.closed');
    expect(errorKey('CONVERSATION_FULL')).toBe('history.full');
  });

  it('maps the refusals of a proposal to keys that are in the catalog', () => {
    const cases = [
      ['CONFLICT', 'proposal.error.conflict'],
      ['FORBIDDEN', 'proposal.error.forbidden'],
      ['NOT_FOUND', 'proposal.error.forbidden'],
      ['VALIDATION', 'proposal.error.invalid'],
      ['QUOTA_EXCEEDED', 'proposal.error.limit'],
      ['PROPOSAL_LIMIT', 'proposal.error.limit'],
      ['PROPOSAL_EXPIRED', 'proposal.error.expired'],
      ['PROPOSAL_NOT_OPEN', 'proposal.error.notOpen'],
      ['PROPOSAL_WITHHELD', 'proposal.error.withheld'],
      ['TENANT_READ_ONLY', 'error.readOnly'],
      ['CONVERSATION_CLOSED', 'history.closed'],
      ['UNKNOWN', 'proposal.error.failed'],
      [undefined, 'proposal.error.failed'],
    ] as const;
    const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as {
      records: { chat: unknown };
    };
    const textOf = (key: string) =>
      key
        .split('.')
        .reduce<unknown>((at, k) => (at as Record<string, unknown>)?.[k], en.records.chat);
    for (const [code, key] of cases) {
      expect(proposalErrorKey(code), String(code)).toBe(key);
      expect(textOf(key), key).toEqual(expect.any(String));
    }
  });
});
