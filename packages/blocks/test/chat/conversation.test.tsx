// A kept conversation (step TUI16S04): the block asks with `converse`, sends a question again under
// its own id, takes the server's word on what a conversation or an answer has become, and says an
// arrived answer once. The block is the real one; the view its hook gives is noted, so that a test
// opens and rereads a conversation as the list and the cards do.
import type { BlockNode } from '@erp/config';
import { act, StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AskPart,
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { MAX_MESSAGES } from '../../src/blocks/chat/conversation.ts';
import { chatBlock } from '../../src/blocks/chat/definition.ts';
import type { ConversationView } from '../../src/blocks/chat/useConversation.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, setValue, wait } from '../list/helpers.tsx';
import {
  answer,
  conversation,
  type FakeRunner,
  fakeRunner,
  MARKER,
  question,
  reply,
  words,
} from './runner.ts';

const noted = vi.hoisted(() => ({ view: null as unknown }));
vi.mock('../../src/blocks/chat/useConversation.ts', async (original) => {
  const real = await original<typeof import('../../src/blocks/chat/useConversation.ts')>();
  return {
    ...real,
    useConversation: () => {
      const view = real.useConversation();
      noted.view = view;
      return view;
    },
  };
});
const now = () => noted.view as ConversationView;

const NODE = {
  id: '0190a2c4-0000-7000-8000-0000000000c1',
  type: 'chat',
  v: 1,
  settings: {},
} as BlockNode;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let page: Mounted;
let registry: BlockRegistry;
let fake: FakeRunner;

beforeAll(async () => {
  await chatBlock.component();
});
beforeEach(() => {
  page = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  fake = fakeRunner();
});
afterEach(() => {
  page.unmount();
  vi.restoreAllMocks();
});

async function show(strict = false) {
  const unused = (): never => {
    throw new Error('no page is open');
  };
  const runtime: BlockRuntime = {
    features: ['core', 'ai.chat', 'ai.history'],
    useRecords: unused,
    useRecord: unused,
    useTotals: unused,
    useLabels: unused,
    useAction: unused,
    usePageScope: unused,
    useAsk: () => fake.runner,
  };
  const tree = (
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary registry={registry} node={NODE} emit={() => {}} />
    </BlockRuntimeContext.Provider>
  );
  await page.render(strict ? <StrictMode>{tree}</StrictMode> : tree);
  for (let i = 0; i < 100 && !q('[data-slot="chat-block"]'); i++) await wait(10);
}
const q = <E extends Element = HTMLElement>(sel: string) => page.host.querySelector<E>(sel);
const send = async (text: string) => {
  await setValue(q('input'), text);
  await click(q('button[type="submit"]'));
};
/** A button of the conversation; the list beside it has its own (list.test.tsx). */
const button = (name: string) =>
  [...page.host.querySelectorAll('button')].find(
    (b) => b.textContent === name && !b.closest('[data-slot="conversation-list"]'),
  );
const log = () => q('[role="log"]')?.textContent ?? '';
const said = () => q('[role="status"]')?.textContent ?? '';
const alert = () => q('[role="alert"]')?.textContent ?? null;
/** What is drawn, one line a message. */
const lines = () =>
  [...page.host.querySelectorAll('[role="log"] [data-role]')].map((li) => li.textContent);
const last = <T,>(calls: T[]): T => {
  const call = calls.at(-1);
  if (!call) throw new Error('no such call');
  return call;
};
const open = async (id: string) => act(async () => now().open(id));
/** Starts a reading; `done` is settled by the test's call (in an object, so it is not awaited). */
const reread = async () => {
  let done: Promise<void> = Promise.resolve();
  await act(async () => {
    done = now().reread();
    done.catch(() => {});
  });
  return { done };
};
/** A conversation that was opened: "One?", "First answer." */
const opened = async () => {
  await open('c1');
  await last(fake.got).resolve(
    conversation('c1', [question(1, 'One?'), reply(2, words('First answer.'))]),
  );
};

describe('asking in a kept conversation', () => {
  it('shows the question at once and the answer after it, in one conversation', async () => {
    await show(true);
    expect(now().kept).toBe(true);
    expect(page.host.textContent).not.toContain('is not kept');
    await send('  How many deals?  ');
    expect(lines()).toEqual(['You:How many deals?']);
    expect(fake.conversed[0]?.input).toEqual({
      conversationId: null,
      messageId: expect.stringMatching(UUID),
      text: 'How many deals?',
    });
    expect(now()).toMatchObject({ pending: true, changed: 0 });
    await last(fake.conversed).resolve(answer('c1', 2, words('Three.')));
    expect(lines()).toEqual(['You:How many deals?', 'Assistant:Three.']);
    expect(now()).toMatchObject({ id: 'c1', title: 'Title of c1', pending: false, changed: 1 });
    expect(now().messages.map((m) => m.seq)).toEqual([1, 2]);
    await send('And tasks?');
    expect(last(fake.conversed).input.conversationId).toBe('c1');
    expect(last(fake.conversed).input.messageId).not.toBe(fake.conversed[0]?.input.messageId);
    expect(fake.got).toHaveLength(0);
    expect(fake.asked).toHaveLength(0);
  });

  it('sends the same message id again', async () => {
    await show();
    await send('Lost?');
    await last(fake.conversed).fail();
    expect(alert()).toBe('The question could not be answered. Try again.');
    expect(lines()).toEqual(['You:Lost?']);
    await click(button('Try again'));
    expect(fake.conversed).toHaveLength(2);
    expect(fake.conversed[1]?.input).toEqual(fake.conversed[0]?.input);
    expect(alert()).toBeNull();
    expect(document.activeElement).toBe(q('input'));
    await last(fake.conversed).resolve(answer('c1', 2, words('Found.')));
    expect(lines()).toEqual(['You:Lost?', 'Assistant:Found.']);
    expect(button('Try again')).toBeUndefined();
  });

  it('a new text after a failed one gets a new id and takes its place', async () => {
    await show();
    await send('Lost?');
    await last(fake.conversed).fail('AI_UNAVAILABLE');
    await send('Other?');
    expect(fake.conversed[1]?.input.text).toBe('Other?');
    expect(fake.conversed[1]?.input.messageId).not.toBe(fake.conversed[0]?.input.messageId);
    expect(lines()).toEqual(['You:Other?']);
  });

  it.each([
    ['DAILY_LIMIT', 'daily limit', false],
    ['FORBIDDEN', 'You may not ask questions here.', false],
    ['TENANT_LOCKED', 'This workspace is locked.', false],
    ['TENANT_READ_ONLY', 'read-only until the payment', false],
    ['AI_DECLINED', 'The assistant declined to answer this.', false],
    ['AI_UNAVAILABLE', 'The assistant is not available right now.', true],
    ['TENANT_MOVING', 'This workspace is being moved.', true],
    ['SOMETHING_ELSE', 'The question could not be answered. Try again.', true],
    [undefined, 'The question could not be answered. Try again.', true],
  ])('says %s in words of the catalog, never of the server', async (code, text, again) => {
    await show();
    await send('Why?');
    await last(fake.conversed).fail(code);
    expect(alert()).toContain(text);
    expect(button('Try again') !== undefined).toBe(again);
    expect(now().failed?.retry !== null).toBe(again);
    expect(lines()).toEqual(['You:Why?']);
    expect(page.host.innerHTML).not.toContain(MARKER);
  });

  it('asks one question at a time', async () => {
    await show();
    await send('First?');
    await act(async () => {
      now().send('Second?');
      now().send('Third?');
    });
    expect(fake.conversed).toHaveLength(1);
    await last(fake.conversed).resolve(answer('c1', 2, words('One.')));
    await act(async () => {
      now().send('Second?');
      now().send('Third?');
    });
    expect(fake.conversed).toHaveLength(2);
  });

  it('an answer for a conversation left behind', async () => {
    await show();
    await send('Slow?');
    const slow = last(fake.conversed);
    await act(async () => now().startNew());
    expect(now().pending).toBe(false);
    await send('Quick?');
    await last(fake.conversed).resolve(answer('c2', 2, words('Quick answer.')));
    const before = now().changed;
    await slow.resolve(answer('c1', 2, words('Slow answer.')));
    expect(lines()).toEqual(['You:Quick?', 'Assistant:Quick answer.']);
    expect(now()).toMatchObject({ id: 'c2', changed: before + 1 });
    expect(said()).toBe('Assistant: Quick answer.');
    expect(fake.got).toHaveLength(0);
  });

  it('a failure for a conversation left behind says nothing', async () => {
    await show();
    await send('Slow?');
    await opened();
    await fake.conversed[0]?.fail('CONVERSATION_CLOSED');
    expect(now()).toMatchObject({ state: 'open', failed: null, changed: 1 });
    expect(lines()).toEqual(['You:One?', 'Assistant:First answer.']);
  });

  it('who comes back to the conversation gets the late answer by reading it again', async () => {
    await show();
    await opened();
    await send('Two?');
    await act(async () => now().startNew());
    await opened();
    expect(fake.got).toHaveLength(2);
    await last(fake.conversed).resolve(answer('c1', 4, words('Late.')));
    expect(lines()).toHaveLength(2);
    expect(fake.got).toHaveLength(3);
    await last(fake.got).resolve(
      conversation('c1', [
        question(1, 'One?'),
        reply(2, words('First answer.')),
        question(3, 'Two?'),
        reply(4, words('Late.')),
      ]),
    );
    expect(lines()).toHaveLength(4);
  });

  it('nothing is asked or drawn after the block is gone', async () => {
    await show();
    await send('Slow?');
    page.unmount();
    page = mount();
    await last(fake.conversed).resolve(answer('c1', 2, []));
    expect(fake.got).toHaveLength(0);
  });

  it('reads what another tab asked in between', async () => {
    await show();
    await opened();
    await send('Three?');
    await last(fake.conversed).resolve(answer('c1', 6, words('Third.')));
    expect(fake.got).toHaveLength(2);
    await last(fake.got).resolve(
      conversation('c1', [
        question(1, 'One?'),
        reply(2, words('First answer.')),
        question(3, 'Two?'),
        reply(4, words('Second.')),
        question(5, 'Three?'),
        reply(6, words('Third.')),
      ]),
    );
    expect(now().messages.map((m) => m.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(said()).toBe('Assistant: Third.');
  });
});

describe('without keeping', () => {
  it('falls back to ask when nothing is kept', async () => {
    await show();
    await send('First?');
    await last(fake.conversed).fail('HISTORY_UNAVAILABLE');
    expect(now()).toMatchObject({ kept: false, pending: true, failed: null });
    expect(fake.asked).toHaveLength(1);
    expect(fake.asked[0]?.input).toEqual([{ role: 'user', content: 'First?' }]);
    await last(fake.asked).resolve({ answer: 'Yes.', stopped: 'done' });
    expect(lines()).toEqual(['You:First?', 'Assistant:Yes.']);
    expect(page.host.textContent).toContain(
      'This conversation is not kept: it ends at the latest when you reload or close this page.',
    );
    await act(async () => now().startNew());
    await send('Second?');
    expect(fake.conversed).toHaveLength(1);
    expect(fake.asked).toHaveLength(2);
    expect(alert()).toBeNull();
  });

  it('the list says so while a question is on its way: it is asked once', async () => {
    await show();
    await send('First?');
    await act(async () => now().notKept());
    expect(now()).toMatchObject({ kept: false, pending: true });
    expect(fake.asked).toHaveLength(0);
    await last(fake.conversed).fail('HISTORY_UNAVAILABLE');
    expect(fake.asked).toHaveLength(1);
    await last(fake.asked).fail('AI_UNAVAILABLE');
    await click(button('Try again'));
    expect(fake.conversed).toHaveLength(1);
    expect(fake.asked).toHaveLength(2);
    expect(fake.asked[1]?.input).toEqual([{ role: 'user', content: 'First?' }]);
  });

  it('opening says so: an empty conversation that can be asked in', async () => {
    await show();
    await open('c1');
    await last(fake.got).fail('HISTORY_UNAVAILABLE');
    expect(now()).toMatchObject({ kept: false, id: null, status: 'ready', state: 'open' });
    expect(alert()).toBeNull();
    await open('c1');
    expect(fake.got).toHaveLength(1);
    await send('First?');
    expect(fake.asked).toHaveLength(1);
  });

  it('a failed question stays and goes along with the next', async () => {
    fake.runner = { ask: fake.runner.ask };
    await show();
    await send('First?');
    await last(fake.asked).fail('DAILY_LIMIT');
    await send('Second?');
    expect(lines()).toEqual(['You:First?', 'You:Second?']);
    expect(last(fake.asked).input.map((m) => m.content)).toEqual(['First?', 'Second?']);
  });
});

describe('reading a conversation again', () => {
  const stored = () => conversation('c1', [question(1, 'One?'), reply(2, words('First answer.'))]);

  it('a reread that began before the answer does not remove it', async () => {
    await show();
    await opened();
    await send('Two?');
    await reread();
    await last(fake.conversed).resolve(answer('c1', 4, words('Second answer.')));
    await last(fake.got).resolve(stored());
    expect(lines()).toEqual([
      'You:One?',
      'Assistant:First answer.',
      'You:Two?',
      'Assistant:Second answer.',
    ]);
    expect(said()).toBe('Assistant: Second answer.');
  });

  it('a reread that ends after the answer does not remove it', async () => {
    await show();
    await opened();
    await reread();
    await send('Two?');
    await last(fake.got).resolve(stored());
    await last(fake.conversed).resolve(answer('c1', 4, words('Second answer.')));
    expect(now().messages.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
    await reread();
    await last(fake.got).resolve(stored());
    expect(now().messages.map((m) => m.seq)).toEqual([1, 2, 3, 4]);
  });

  it('a pending and a failed question survive a reread', async () => {
    await show();
    await opened();
    await send('Two?');
    await reread();
    await last(fake.got).resolve(stored());
    expect(lines().at(-1)).toBe('You:Two?');
    expect(now().pending).toBe(true);
    await last(fake.conversed).fail();
    await reread();
    await last(fake.got).resolve(stored());
    expect(lines().at(-1)).toBe('You:Two?');
    expect(button('Try again')).toBeDefined();
    await click(button('Try again'));
    expect(fake.conversed[1]?.input).toEqual(fake.conversed[0]?.input);
  });

  it('a question the reread already holds is drawn once', async () => {
    await show();
    await opened();
    await send('Two?');
    const all = [...stored().messages, question(3, 'Two?'), reply(4, words('Second answer.'))];
    await reread();
    await last(fake.got).resolve(conversation('c1', all));
    expect(lines().filter((l) => l === 'You:Two?')).toHaveLength(1);
    await last(fake.conversed).resolve(answer('c1', 4, words('Second answer.')));
    expect(lines()).toHaveLength(4);
    expect(now()).toMatchObject({ pending: false, arrived: { seq: 4 } });
  });

  it('the one started later wins, whichever settles first', async () => {
    await show();
    await opened();
    await reread();
    await reread();
    const [, older, newer] = fake.got;
    await newer?.resolve(conversation('c1', [question(1, 'One?'), reply(2, words('Newer.'))]));
    await older?.resolve(conversation('c1', [question(1, 'One?'), reply(2, words('Older.'))]));
    expect(lines()[1]).toBe('Assistant:Newer.');
  });

  it('a withheld answer loses its parts, its place in the announcement too; its question stays', async () => {
    await show();
    await send('One?');
    await last(fake.conversed).resolve(answer('c1', 2, words('A secret.')));
    const item = q('[data-role="assistant"]');
    await reread();
    await last(fake.got).resolve(
      conversation('c1', [question(1, 'One?'), reply(2, words('A secret.'), { withheld: true })]),
    );
    expect(lines()).toEqual([
      'You:One?',
      'Assistant:This answer uses records you may no longer read, so it is not shown.',
    ]);
    expect(page.host.innerHTML).not.toContain('A secret.');
    expect(now().arrived).toBeNull();
    // The message keeps its element: what stands in it is not built anew by a reading.
    expect(q('[data-role="assistant"]')).toBe(item);
  });

  it('a failed reread rejects and leaves everything as it is', async () => {
    await show();
    await opened();
    const { done } = await reread();
    const refused = expect(done).rejects.toThrow();
    await last(fake.got).fail('TENANT_MOVING');
    await refused;
    expect(lines()).toHaveLength(2);
    expect(alert()).toBeNull();
  });
});

describe('the states of a conversation', () => {
  const none = () => {
    expect(q('input')).toBeNull();
    expect(button('New conversation')).toBeDefined();
  };
  const CLOSED = 'This conversation ended because your access changed. Start a new one.';
  const GONE = 'This conversation no longer exists. Start a new one.';
  const FULL = 'This conversation is full. Start a new one.';

  it('shows nothing of a closed conversation', async () => {
    await show();
    await send('One?');
    await last(fake.conversed).resolve(answer('c1', 2, words('A secret.')));
    await send('Two?');
    await reread();
    await last(fake.got).resolve(conversation('c1', [], true));
    expect(now()).toMatchObject({ state: 'closed', id: 'c1', messages: [], pending: false });
    expect(alert()).toBe(CLOSED);
    expect(page.host.innerHTML).not.toContain('secret');
    expect(page.host.innerHTML).not.toContain('One?');
    none();
    const { changed } = now();
    // The answer that was on its way does not come back into it.
    await last(fake.conversed).resolve(answer('c1', 4, words('A second secret.')));
    expect(page.host.innerHTML).not.toContain('secret');
    expect(now().changed).toBe(changed + 1);
    await reread();
    expect(fake.got).toHaveLength(1);
  });

  it.each([
    ['CONVERSATION_CLOSED', 'closed', CLOSED],
    ['NOT_FOUND', 'gone', GONE],
  ])('%s of a question: %s, and a new one can be started', async (code, state, text) => {
    await show();
    await opened();
    await send('Two?');
    await last(fake.conversed).fail(code);
    expect(now()).toMatchObject({ state, messages: [], failed: null, changed: 1 });
    expect(alert()).toBe(text);
    expect(lines()).toEqual([]);
    none();
    // The input went away with the focus in it.
    expect(document.activeElement).toBe(button('New conversation'));
    await click(button('New conversation'));
    expect(now()).toMatchObject({ state: 'open', id: null });
    expect(document.activeElement).toBe(q('input'));
    expect(log()).toContain('Ask a question about your records');
  });

  it('gone when it is opened or read again', async () => {
    await show();
    await open('c1');
    await last(fake.got).fail('NOT_FOUND');
    expect(now().state).toBe('gone');
    expect(alert()).toBe(GONE);
    await opened();
    await reread();
    await last(fake.got).fail('NOT_FOUND');
    expect(lines()).toEqual([]);
    none();
  });

  it('full: read, but not asked in; by the code or by its number of messages', async () => {
    await show();
    await opened();
    await send('Two?');
    await last(fake.conversed).fail('CONVERSATION_FULL');
    expect(alert()).toBe(FULL);
    expect(page.host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(lines()).toHaveLength(3);
    none();
    const many = Array.from({ length: MAX_MESSAGES }, (_, i) =>
      i % 2 === 0 ? question(i + 1, `q${i}`) : reply(i + 1, words(`a${i}`)),
    );
    await open('c2');
    await last(fake.got).resolve(conversation('c2', many.slice(0, MAX_MESSAGES - 2)));
    expect(now().state).toBe('open');
    await send('Last?');
    await last(fake.conversed).resolve(answer('c2', MAX_MESSAGES, words('The end.')));
    expect(now().state).toBe('full');
    expect(lines()).toHaveLength(MAX_MESSAGES);
    expect(page.host.textContent).toContain(FULL);
    expect(alert()).toBeNull();
    none();
  });

  it('loading, then not loaded: said, and tried again', async () => {
    await show();
    await open('c1');
    expect(log()).toContain('Loading the conversation…');
    await setValue(q('input'), 'Early?');
    expect(q<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    await last(fake.got).fail('TENANT_MOVING');
    expect(alert()).toBe('The conversation could not be loaded.');
    expect(page.host.innerHTML).not.toContain(MARKER);
    none();
    await click(button('Try again'));
    expect(fake.got.map((g) => g.input)).toEqual(['c1', 'c1']);
    await last(fake.got).resolve(conversation('c1', [question(1, 'One?'), reply(2, words('A.'))]));
    expect(lines()).toHaveLength(2);
    expect(document.activeElement).toBe(q('input'));
  });

  it('stored answers that were declined, ran out of steps or are withheld say so', async () => {
    await show();
    await open('c1');
    await last(fake.got).resolve(
      conversation('c1', [
        question(1, 'a?'),
        reply(2, [], { stopped: 'declined' }),
        question(3, 'b?'),
        reply(4, [], { stopped: 'step_limit' }),
        question(5, 'c?'),
        reply(6, [], { withheld: true }),
        question(7, 'd?'),
        reply(8, []),
      ]),
    );
    expect(lines().filter((_, i) => i % 2 === 1)).toEqual([
      'Assistant:The assistant declined to answer this.',
      'Assistant:The question needed too many steps. Ask something narrower.',
      'Assistant:This answer uses records you may no longer read, so it is not shown.',
      'Assistant:The assistant gave no answer. Ask in other words.',
    ]);
  });

  it('an answer without parts is explained', async () => {
    await show();
    await send('One?');
    await last(fake.conversed).resolve(answer('c1', 2, []));
    // Whether it is withheld is asked first; until then it is on its way.
    expect(fake.got.map((g) => g.input)).toEqual(['c1']);
    expect(now().pending).toBe(true);
    await last(fake.got).resolve(conversation('c1', [question(1, 'One?'), reply(2, [])]));
    expect(lines()[1]).toBe('Assistant:The assistant gave no answer. Ask in other words.');
    expect(said()).toBe('Assistant: The assistant gave no answer. Ask in other words.');
    await send('Two?');
    await last(fake.conversed).resolve(answer('c1', 4, []));
    await last(fake.got).resolve(
      conversation('c1', [
        question(1, 'One?'),
        reply(2, []),
        question(3, 'Two?'),
        reply(4, [], { withheld: true }),
      ]),
    );
    expect(lines()[3]).toContain('records you may no longer read');
    expect(said()).toContain('records you may no longer read');
    await send('Three?');
    await last(fake.conversed).resolve(answer('c1', 6, []));
    await last(fake.got).fail();
    expect(lines()[5]).toContain('The assistant gave no answer.');
    expect(now()).toMatchObject({ pending: false, failed: null });
  });
});

describe('what is drawn and said', () => {
  const table: AskPart = { kind: 'table', typeId: 't', ids: ['r1'], fieldIds: ['f1'] };

  it('announces an arrived answer once', async () => {
    const heard: string[] = [];
    await show();
    const region = q('[role="status"]') as HTMLElement;
    const watch = new MutationObserver(() => heard.push(region.textContent ?? ''));
    watch.observe(region, { childList: true, characterData: true, subtree: true });
    await send('One?');
    expect(log()).toContain('Looking at the records…');
    const parts: AskPart[] = [
      ...words('## Deals\n\n- **Two** open\n- one _won_'),
      table,
      table,
      { kind: 'record', typeId: 't', id: 'r1' },
    ];
    await last(fake.conversed).resolve(answer('c1', 2, parts));
    await reread();
    await last(fake.got).resolve(conversation('c1', [question(1, 'One?'), reply(2, parts)]));
    await setValue(q('input'), 'Typing');
    await wait(5);
    watch.disconnect();
    expect(heard).toEqual([
      'Looking at the records…',
      'Assistant: Deals Two open one won With 2 tables. With 1 record.',
    ]);
    // No other live region holds the answer.
    expect(q('[role="log"]')?.getAttribute('aria-live')).toBe('off');
    expect(q('[role="log"]')?.contains(region)).toBe(false);
    const live = page.host.querySelectorAll(
      '[role="status"], [role="alert"], [aria-live="polite"], [aria-live="assertive"], output',
    );
    expect([...live]).toEqual([region]);
  });

  it('an opened conversation says its title only, and a failure says no old answer again', async () => {
    await show();
    await opened();
    expect(said()).toBe('Title of c1');
    await send('Two?');
    await last(fake.conversed).resolve(answer('c1', 4, words('Second.')));
    expect(said()).toBe('Assistant: Second.');
    await send('Three?');
    await last(fake.conversed).fail('DAILY_LIMIT');
    expect(said()).toBe('');
  });

  it('draws the text of an answer as elements, and nothing that could be followed or pressed', async () => {
    await show();
    await send('One?');
    const text =
      '# Big\n\nSome **bold** and _soft_ words.\n\n### Small\n\n1. first\n2. second\n\n<b>raw</b> [here](https://x.test) ![p](https://x.test/p.png)';
    await last(fake.conversed).resolve(answer('c1', 2, [...words(text), table]));
    const item = q('[data-role="assistant"]') as HTMLElement;
    expect(item.querySelector('h4')?.textContent).toBe('Big');
    expect(item.querySelector('h6')?.textContent).toBe('Small');
    expect(item.querySelector('strong')?.textContent).toBe('bold');
    expect(item.querySelector('em')?.textContent).toBe('soft');
    expect(item.querySelectorAll('ol > li')).toHaveLength(2);
    expect(item.querySelector('a, img, button, b, [data-slot]')).toBeNull();
    expect(item.textContent).toContain('<b>raw</b> [here](https://x.test)');
    // The other parts stand under the bubble, in the same item.
    expect(item.lastElementChild?.textContent).toBe('Not available');
    expect(item.lastElementChild?.querySelector('h4')).toBeNull();
  });

  it('has its heading with the mark of the AI, and only one h2', async () => {
    await show();
    expect(q('h2')?.textContent).toBe('Ask about your records');
    expect(q('[data-slot="badge"]')?.textContent).toBe('AI');
    expect(q('[data-slot="badge"]')?.getAttribute('data-variant')).toBe('signal');
    expect(page.host.querySelector('h1')).toBeNull();
  });

  it('keeps the focus in the input and brings a new answer into view, still when asked for', async () => {
    const scroll = vi.fn();
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scroll);
    const media = vi.spyOn(window, 'matchMedia');
    media.mockReturnValue({ matches: false } as MediaQueryList);
    await show();
    await opened();
    expect(scroll).not.toHaveBeenCalled();
    await setValue(q('input'), 'Two?');
    q('button[type="submit"]')?.focus();
    await click(q('button[type="submit"]'));
    expect(document.activeElement).toBe(q('input'));
    await last(fake.conversed).resolve(answer('c1', 4, words('Second.')));
    expect(document.activeElement).toBe(q('input'));
    expect(scroll.mock.calls).toEqual([[{ block: 'nearest', behavior: 'smooth' }]]);
    media.mockReturnValue({ matches: true } as MediaQueryList);
    await send('Three?');
    await last(fake.conversed).resolve(answer('c1', 6, words('Third.')));
    expect(scroll.mock.calls[1]).toEqual([{ block: 'nearest', behavior: 'auto' }]);
    expect(media).toHaveBeenLastCalledWith('(prefers-reduced-motion: reduce)');
  });

  it('stands without an open page', async () => {
    // Every hook of a page or of records throws in this runtime.
    await show();
    await opened();
    await send('Two?');
    await last(fake.conversed).resolve(answer('c1', 4, [...words('Second.'), table]));
    expect(lines()).toHaveLength(4);
    expect(q('input')).not.toBeNull();
  });
});
