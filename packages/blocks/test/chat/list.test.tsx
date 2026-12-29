// The list of one's conversations (step TUI16S05): pages, opening, a new one, deleting after a
// question, and nothing of it where nothing is kept. The block is the real one.
import type { BlockNode } from '@erp/config';
import { act, StrictMode } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BlockBoundary,
  type BlockRegistry,
  type BlockRuntime,
  BlockRuntimeContext,
  type ConversationItem,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { chatBlock } from '../../src/blocks/chat/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, setValue, wait } from '../list/helpers.tsx';
import { answer, conversation, listRunner, MARKER, question, reply, words } from './runner.ts';

const NODE = {
  id: '0190a2c4-0000-7000-8000-0000000000c1',
  type: 'chat',
  v: 1,
  settings: {},
} as BlockNode;

let page: Mounted;
let registry: BlockRegistry;
let fake: ReturnType<typeof listRunner>;

beforeAll(async () => {
  await chatBlock.component();
});
beforeEach(() => {
  page = mount();
  registry = createRegistry();
  registerStandardBlocks(registry);
  fake = listRunner();
});
afterEach(() => page.unmount());

async function show(features = ['core', 'ai.chat', 'ai.history']) {
  const unused = (): never => {
    throw new Error('not used by the chat block');
  };
  const runtime: BlockRuntime = {
    features,
    useRecords: unused,
    useRecord: unused,
    useTotals: unused,
    useLabels: unused,
    useAction: unused,
    usePageScope: unused,
    useAsk: () => fake.runner,
  };
  await page.render(
    <StrictMode>
      <BlockRuntimeContext.Provider value={runtime}>
        <BlockBoundary registry={registry} node={NODE} emit={() => {}} />
      </BlockRuntimeContext.Provider>
    </StrictMode>,
  );
  for (let i = 0; i < 100 && !q('[data-slot="chat-block"]'); i++) await wait(10);
}

const q = <E extends Element = HTMLElement>(sel: string) => document.querySelector<E>(sel);
const listRoot = () => q('[data-slot="conversation-list"]');
const dialog = () => q('[role="dialog"]');
const named = (name: string, root: ParentNode | null = listRoot()) =>
  [...(root?.querySelectorAll('button') ?? [])].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
const titles = () => [...(listRoot()?.querySelectorAll('li bdi') ?? [])].map((b) => b.textContent);
const item = (n: number, more: Partial<ConversationItem> = {}): ConversationItem => ({
  id: `c${n}`,
  title: `Talk ${n}`,
  updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 1000 - n)).toISOString(),
  closed: false,
  ...more,
});
const last = <T,>(calls: T[]): T => {
  const call = calls.at(-1);
  if (!call) throw new Error('no such call');
  return call;
};
/** Shows the block with this first page. */
async function listed(items: ConversationItem[], nextCursor: string | null = null) {
  await show();
  // StrictMode reads twice; the newer reading is the one that counts.
  await last(fake.listed).resolve({ items, nextCursor });
}
const openTalk = async (n: number) => {
  await click(named(`Talk ${n}`));
  await last(fake.got).resolve(
    conversation(`c${n}`, [question(1, `Q${n}?`), reply(2, words(`A${n}.`))]),
  );
};
const escapeKey = (el: Element | null) =>
  act(async () => {
    el?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });

describe('the list of conversations', () => {
  it('shows loading, then the entries with their day, and marks the open one', async () => {
    await show();
    expect(listRoot()?.querySelector('[data-slot="skeleton"]')).not.toBeNull();
    await last(fake.listed).resolve({
      items: [item(1), item(2, { closed: true })],
      nextCursor: null,
    });
    expect(titles()).toEqual(['Talk 1', 'Talk 2']);
    expect(q('nav')?.getAttribute('aria-label')).toBe('Conversations');
    const meta = (n: number) =>
      document.getElementById(named(`Talk ${n}`)?.getAttribute('aria-describedby') ?? '')
        ?.textContent;
    expect(meta(1)).toContain('2026');
    expect(meta(1)).not.toContain('Closed');
    expect(meta(2)).toContain('Closed');
    expect(named('Talk 1')?.getAttribute('aria-current')).toBeNull();
    await openTalk(1);
    expect(named('Talk 1')?.getAttribute('aria-current')).toBe('true');
    expect(q('[role="log"]')?.textContent).toContain('A1.');
    await click(named('New conversation'));
    expect(named('Talk 1')?.getAttribute('aria-current')).toBeNull();
    expect(q('[role="log"]')?.textContent).not.toContain('A1.');
    expect(document.activeElement).toBe(q('input'));
    expect(fake.conversed).toHaveLength(0);
  });

  it('says that there are none', async () => {
    await listed([]);
    expect(listRoot()?.textContent).toContain('No conversations yet.');
  });

  it('loads more without showing one twice', async () => {
    await listed([item(1), item(2)], 'after-2');
    await click(named('Load more'));
    await click(named('Load more'));
    expect(fake.listed.at(-1)?.input).toBe('after-2');
    expect(fake.listed.filter((c) => c.input === 'after-2')).toHaveLength(1);
    await last(fake.listed).fail('TENANT_MOVING');
    expect(titles()).toEqual(['Talk 1', 'Talk 2']);
    expect(listRoot()?.textContent).toContain('No more conversations could be loaded.');
    await click(named('Load more'));
    await last(fake.listed).resolve({ items: [item(2), item(3)], nextCursor: 'after-3' });
    expect(titles()).toEqual(['Talk 1', 'Talk 2', 'Talk 3']);

    // An answer in a new one: the first page is read again, the pages shown stay behind it.
    await setValue(q('input'), 'New?');
    await click(q('button[type="submit"]'));
    const before = fake.listed.length;
    await last(fake.conversed).resolve(answer('c0', 2, words('Yes.')));
    expect(fake.listed).toHaveLength(before + 1);
    expect(last(fake.listed).input).toBeUndefined();
    await last(fake.listed).resolve({ items: [item(0), item(1)], nextCursor: 'after-1' });
    expect(titles()).toEqual(['Talk 0', 'Talk 1', 'Talk 2', 'Talk 3']);
    expect(named('Talk 0')?.getAttribute('aria-current')).toBe('true');
    await click(named('Load more'));
    expect(last(fake.listed).input).toBe('after-3');
    await last(fake.listed).resolve({ items: [item(4)], nextCursor: null });
    expect(titles()).toEqual(['Talk 0', 'Talk 1', 'Talk 2', 'Talk 3', 'Talk 4']);
    expect(named('Load more')).toBeUndefined();
  });

  it('moves the focus to the first new entry when the last page takes the button away', async () => {
    await listed([item(1)], 'after-1');
    named('Load more')?.focus();
    await click(named('Load more'));
    await last(fake.listed).resolve({ items: [item(1), item(2), item(3)], nextCursor: null });
    expect(named('Load more')).toBeUndefined();
    expect(document.activeElement).toBe(named('Talk 2'));
  });

  it('leaves out a page that belongs to a list started again meanwhile', async () => {
    await listed([item(5), item(6)], 'after-6');
    await click(named('Load more'));
    const more = last(fake.listed);
    await setValue(q('input'), 'New?');
    await click(q('button[type="submit"]'));
    await last(fake.conversed).resolve(answer('c0', 2, words('Yes.')));
    // Nothing in common with what is shown: what stands between is not known yet.
    await last(fake.listed).resolve({ items: [item(0), item(1)], nextCursor: 'after-1' });
    await more.resolve({ items: [item(7)], nextCursor: null });
    expect(titles()).toEqual(['Talk 0', 'Talk 1']);
    await click(named('Load more'));
    expect(last(fake.listed).input).toBe('after-1');
  });

  it('starts over from the first page when the server refuses the cursor', async () => {
    await listed([item(1), item(2)], 'after-2');
    await click(named('Load more'));
    await last(fake.listed).fail('VALIDATION', [{ path: 'cursor', code: 'invalid_cursor' }]);
    expect(last(fake.listed).input).toBeUndefined();
    expect(titles()).toEqual(['Talk 1', 'Talk 2']);
    // The refused cursor and what stood before it go, even where the pages have entries in common.
    await last(fake.listed).resolve({ items: [item(1)], nextCursor: 'anew-1' });
    expect(titles()).toEqual(['Talk 1']);
    expect(q('[role="alert"]')).toBeNull();
    await click(named('Load more'));
    expect(last(fake.listed).input).toBe('anew-1');

    // Reading the first page fails too: what is shown stays, and "Load more" can be pressed again.
    await last(fake.listed).fail('VALIDATION', [{ path: 'cursor', code: 'invalid_cursor' }]);
    await last(fake.listed).fail('TENANT_MOVING');
    expect(titles()).toEqual(['Talk 1']);
    expect(listRoot()?.textContent).toContain('No more conversations could be loaded.');
    named('Load more')?.focus();
    await click(named('Load more'));
    await last(fake.listed).fail('VALIDATION', [{ path: 'cursor', code: 'invalid_cursor' }]);
    await last(fake.listed).resolve({ items: [item(1)], nextCursor: null });
    expect(titles()).toEqual(['Talk 1']);
    expect(q('[role="alert"]')).toBeNull();
    // Nothing new came and the button is gone.
    expect(document.activeElement).toBe(named('New conversation'));
  });

  it('starts over when only an entry that moved up is on both pages', async () => {
    await listed([item(5), item(6)], 'after-6');
    await setValue(q('input'), 'New?');
    await click(q('button[type="submit"]'));
    await last(fake.conversed).resolve(answer('c0', 2, words('Yes.')));
    // Talk 6 got an answer elsewhere; what stands between it and Talk 5 is not known yet.
    const moved = item(6, { updatedAt: item(1).updatedAt });
    await last(fake.listed).resolve({ items: [item(0), moved], nextCursor: 'after-moved' });
    expect(titles()).toEqual(['Talk 0', 'Talk 6']);
    await click(named('Load more'));
    expect(last(fake.listed).input).toBe('after-moved');
  });

  it('deletes after the question', async () => {
    await listed([item(1), item(2)]);
    const opener = named('Delete: Talk 2');
    opener?.focus();
    await click(opener);
    expect(dialog()?.textContent).toContain('Delete this conversation?');
    expect(dialog()?.textContent).toContain('Talk 2');
    expect(dialog()?.textContent).toContain('Proposals that are not confirmed end with it.');
    expect(fake.removed).toHaveLength(0);
    await click(named('Cancel', dialog()));
    await wait(10);
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(fake.removed).toHaveLength(0);

    await click(opener);
    await click(named('Delete', dialog()));
    expect(last(fake.removed).input).toBe('c2');
    expect(named('Delete', dialog())?.disabled).toBe(true);
    expect(named('Cancel', dialog())?.disabled).toBe(true);
    await escapeKey(dialog());
    expect(dialog()).not.toBeNull();
    await last(fake.removed).fail('TENANT_MOVING');
    expect(dialog()?.textContent).toContain('The conversation could not be deleted.');
    expect(document.body.innerHTML).not.toContain(MARKER);
    expect(document.activeElement).toBe(named('Delete', dialog()));
    await click(named('Delete', dialog()));
    await last(fake.removed).resolve();
    await wait(10);
    expect(dialog()).toBeNull();
    expect(titles()).toEqual(['Talk 1']);
    expect(document.activeElement).toBe(named('New conversation'));
  });

  it('counts one that is gone already as deleted', async () => {
    await listed([item(1)]);
    await click(named('Delete: Talk 1'));
    await click(named('Delete', dialog()));
    await last(fake.removed).fail('NOT_FOUND');
    await wait(10);
    expect(dialog()).toBeNull();
    expect(titles()).toEqual([]);
  });

  it('deleting the open conversation', async () => {
    await listed([item(1), item(2)]);
    await openTalk(1);
    await click(named('Delete: Talk 1'));
    await click(named('Delete', dialog()));
    await last(fake.removed).resolve();
    await wait(10);
    expect(q('[role="log"]')?.textContent).toContain('Ask a question about your records');
    expect(q('[role="log"]')?.textContent).not.toContain('A1.');
    expect(titles()).toEqual(['Talk 2']);
    await setValue(q('input'), 'Next?');
    await click(q('button[type="submit"]'));
    expect(last(fake.conversed).input.conversationId).toBeNull();
  });

  it('the entry follows what opening it finds: closed, or gone', async () => {
    await listed([item(1), item(2)]);
    await click(named('Talk 1'));
    await last(fake.got).resolve(conversation('c1', [], true));
    expect(page.host.textContent).toContain('ended because your access changed');
    expect(named('Talk 1')?.closest('li')?.textContent).toContain('Closed');
    named('Talk 2')?.focus();
    await click(named('Talk 2'));
    await last(fake.got).fail('NOT_FOUND');
    expect(page.host.textContent).toContain('This conversation no longer exists.');
    expect(titles()).toEqual(['Talk 1']);
    // The entry took the focus with it: the notice's own "New conversation" has it.
    expect(document.activeElement?.textContent).toBe('New conversation');
    expect(listRoot()?.contains(document.activeElement)).toBe(false);
  });

  it('a failed list says so and tries again', async () => {
    await show();
    await last(fake.listed).fail('TENANT_MOVING');
    expect(listRoot()?.textContent).toContain('The conversations could not be loaded.');
    expect(document.body.innerHTML).not.toContain(MARKER);
    await click(named('Try again'));
    expect(document.activeElement).toBe(named('New conversation'));
    await last(fake.listed).resolve({ items: [item(1)], nextCursor: null });
    expect(titles()).toEqual(['Talk 1']);
  });

  it('opens above the messages by its button, and Escape closes it', async () => {
    await listed([item(1)]);
    const toggle = named('Conversations');
    const nav = q('nav');
    expect(toggle?.getAttribute('aria-controls')).toBe(nav?.id);
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(nav?.classList.contains('hidden')).toBe(true);
    await click(toggle);
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    expect(nav?.classList.contains('hidden')).toBe(false);
    await escapeKey(named('Talk 1') ?? null);
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    await click(toggle);
    await openTalk(1);
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('Escape of the page around the list, or while a word is composed, leaves it open', async () => {
    await listed([item(1)]);
    const toggle = named('Conversations');
    await click(toggle);
    await escapeKey(q('input'));
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
    await act(async () => {
      named('Talk 1')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }),
      );
    });
    expect(toggle?.getAttribute('aria-expanded')).toBe('true');
  });

  it('reads its first page again when it is opened, and when somebody comes back to it', async () => {
    await listed([item(2), item(3)], 'after-3');
    const toggle = named('Conversations');
    let reads = fake.listed.length;
    await click(toggle);
    expect(fake.listed.length).toBeGreaterThan(reads);
    expect(last(fake.listed).input).toBeUndefined();
    // What is shown stays until the answer is there, and when there is none.
    expect(titles()).toEqual(['Talk 2', 'Talk 3']);
    await last(fake.listed).fail('TENANT_MOVING');
    expect(titles()).toEqual(['Talk 2', 'Talk 3']);

    reads = fake.listed.length;
    await act(async () => named('Talk 2')?.focus());
    await act(async () => q('input')?.focus());
    // One reading for coming in, none for a step inside.
    expect(fake.listed).toHaveLength(reads + 1);
    await last(fake.listed).resolve({ items: [item(1), item(2), item(3)], nextCursor: 'after-3' });
    expect(titles()).toEqual(['Talk 1', 'Talk 2', 'Talk 3']);

    // A closed list is not read for it.
    await click(toggle);
    reads = fake.listed.length;
    await act(async () => q('input')?.blur());
    await act(async () => q('input')?.focus());
    expect(fake.listed).toHaveLength(reads);
  });

  it('takes the focus back from a drawer around it that took it when "Load more" went', async () => {
    await listed([item(1)], 'after-1');
    await click(named('Load more'));
    page.host.tabIndex = -1;
    await act(async () => page.host.focus());
    await last(fake.listed).resolve({ items: [item(2)], nextCursor: null });
    expect(document.activeElement).toBe(named('Talk 2'));
  });
});

describe('where nothing is kept', () => {
  it('shows no list when nothing is kept', async () => {
    let calls = 0;
    const count = async (): Promise<never> => {
      calls += 1;
      throw new Error('not to be called');
    };
    fake.runner = { ask: fake.runner.ask, list: count, remove: count };
    await show(['core', 'ai.chat']);
    expect(listRoot()).toBeNull();
    expect(page.host.innerHTML).not.toContain('conversation-list');
    expect(calls).toBe(0);
  });

  it('a preview shows no list and no error', async () => {
    await show();
    await last(fake.listed).fail('HISTORY_UNAVAILABLE');
    expect(listRoot()).toBeNull();
    expect(q('[role="alert"]')).toBeNull();
    expect(named('Try again', page.host)).toBeUndefined();
    expect(page.host.textContent).toContain('This conversation is not kept');
  });

  it('a delete that is told so takes the list away', async () => {
    await listed([item(1)]);
    await click(named('Delete: Talk 1'));
    await click(named('Delete', dialog()));
    await last(fake.removed).fail('HISTORY_UNAVAILABLE');
    expect(listRoot()).toBeNull();
    expect(q('[role="alert"]')).toBeNull();
  });
});
