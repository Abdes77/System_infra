// Writing a comment in the timeline: mentions by keyboard and pointer, sending, the limits, each
// refusal with the draft kept, and no writing at all where the comments may not be read.
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createORPCClient } from '../../../../apps/client/node_modules/@orpc/client/dist/index.mjs';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
} from '../../src';
import { Composer } from '../../src/blocks/timeline/Composer.tsx';
import { timelineBlock } from '../../src/blocks/timeline/definition.ts';
import { type Draft, fromBody } from '../../src/blocks/timeline/mentions.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click } from '../list/helpers.tsx';
import {
  BEN,
  comment,
  DEAL,
  RECORD,
  refusal,
  SARA,
  type TimelineRuntime,
  timelineRuntime,
} from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(() => loadBlock(timelineBlock));

let m: Mounted | undefined;
afterEach(() => {
  m?.unmount();
  m = undefined;
});

async function show(
  rt: TimelineRuntime,
  settings: object = {},
  options?: { history?: boolean },
): Promise<HTMLElement> {
  m ??= mount();
  await m.render(
    <BlockRuntimeContext.Provider value={rt.runtime(options)}>
      <BlockBoundary
        registry={registry}
        node={{
          id: 'node-1',
          type: 'timeline',
          v: 1,
          settings: { typeId: DEAL, recordId: { var: 'page.deal' }, ...settings },
        }}
      />
    </BlockRuntimeContext.Provider>,
  );
  return m.host;
}

const area = () => document.querySelector('textarea') as HTMLTextAreaElement;
const button = () =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Comment') as
    | HTMLButtonElement
    | undefined;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const alerts = () => [...document.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
const added = () => document.querySelector('[data-slot="timeline-added"]')?.textContent;
const note = () => document.querySelector('[data-slot="timeline-mention-note"]')?.textContent;

/** Puts `value` in the text area as typing does, with the caret at `caret` (else at the end). */
function type(value: string, caret = value.length) {
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  act(() => {
    area().focus();
    set?.call(area(), value);
    area().setSelectionRange(caret, caret);
    area().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function key(name: string, more: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: name,
    bubbles: true,
    cancelable: true,
    ...more,
  });
  act(() => {
    area().dispatchEvent(event);
  });
  return event;
}
const sendKeys = async () => {
  key('Enter', { ctrlKey: true });
  await act(async () => {});
};

describe('the composer', () => {
  it('has its label and a button that is off while there is nothing but spaces', async () => {
    const rt = timelineRuntime();
    await show(rt);
    const label = document.querySelector('label');
    expect(label?.textContent).toBe('Write a comment');
    expect(label?.htmlFor).toBe(area().id);
    expect(area().value).toBe('');
    expect(button()?.disabled).toBe(true);
    type(' \n ');
    expect(button()?.disabled).toBe(true);
    await sendKeys();
    await click(button() ?? null);
    expect(rt.post).not.toHaveBeenCalled();
  });

  it('is not there with "compose" off or comments not shown', async () => {
    await show(timelineRuntime(), { compose: false });
    expect(area()).toBeNull();
    m?.unmount();
    m = undefined;
    await show(timelineRuntime(), { comments: false });
    expect(area()).toBeNull();
  });

  it('posts, empties the text, keeps the focus and says so', async () => {
    const rt = timelineRuntime();
    await show(rt);
    type('Done today');
    await click(button() ?? null);
    expect(rt.post).toHaveBeenCalledExactlyOnceWith({
      typeId: DEAL,
      recordId: RECORD,
      body: 'Done today',
    });
    expect(area().value).toBe('');
    expect(document.activeElement).toBe(area());
    expect(added()).toBe('Comment added');
    type('More');
    expect(added()).toBe('');
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])('sends once with Enter and %o', async (held) => {
    const rt = timelineRuntime();
    let answer = () => {};
    rt.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(comment('new', 0));
        }),
    );
    await show(rt);
    type('One');
    expect(key('Enter').defaultPrevented).toBe(false);
    key('Enter', held);
    key('Enter', held);
    expect(rt.post).toHaveBeenCalledTimes(1);
    expect(area().readOnly).toBe(true);
    expect(area().value).toBe('One');
    expect(button()?.disabled).toBe(true);
    await act(async () => answer());
    expect(area().value).toBe('');
  });

  it.each([
    ['empty', 'VALIDATION', 'Write something first.'],
    ['too_long', 'VALIDATION', 'A comment can have at most 10,000 characters.'],
    ['too_many_mentions', 'VALIDATION', 'A comment can mention at most 20 different people.'],
    ['invalid_parent', 'VALIDATION', 'This comment can no longer be answered.'],
    [undefined, 'FORBIDDEN', 'You cannot comment here.'],
    [undefined, 'UNKNOWN', 'The comment could not be saved.'],
    [undefined, 'INTERNAL', 'The comment could not be saved.'],
  ])('keeps the draft after a refusal (%s, %s) and says why', async (reason, code, text) => {
    const rt = timelineRuntime();
    rt.post.mockRejectedValue({ ...refusal(code), ...(reason ? { reason } : {}) });
    await show(rt);
    type('Keep me');
    await sendKeys();
    expect(alerts()).toEqual([text]);
    expect(area().value).toBe('Keep me');
    expect(button()?.disabled).toBe(false);
    expect(added()).toBe('');
    type('Keep me!');
    expect(alerts()).toEqual([]);
  });

  it('says a body that is too long before sending', async () => {
    const rt = timelineRuntime();
    await show(rt);
    type('😀'.repeat(10_000));
    expect(alerts()).toEqual([]);
    expect(button()?.disabled).toBe(false);
    type('😀'.repeat(10_001));
    expect(alerts()).toEqual(['A comment can have at most 10,000 characters.']);
    expect(button()?.disabled).toBe(true);
    await sendKeys();
    expect(rt.post).not.toHaveBeenCalled();
  });

  it('says 21 different people before sending, and takes 20', async () => {
    const rt = timelineRuntime();
    await show(rt);
    const token = (i: number) => `@[00000000-0000-4000-8000-${String(i).padStart(12, '0')}]`;
    const many = (n: number) => Array.from({ length: n }, (_, i) => token(i)).join(' ');
    type(`${many(20)} ${token(0)}`);
    expect(alerts()).toEqual([]);
    type(many(21));
    expect(alerts()).toEqual(['A comment can mention at most 20 different people.']);
    expect(button()?.disabled).toBe(true);
    await sendKeys();
    expect(rt.post).not.toHaveBeenCalled();
  });

  it('keeps a half typed text when the history feature is switched', async () => {
    const rt = timelineRuntime({ comments: [comment('c1', 1)] });
    await show(rt);
    type('Half ty');
    await show(rt, {}, { history: false });
    expect(area().value).toBe('Half ty');
    await show(rt, {}, { history: true });
    expect(area().value).toBe('Half ty');
  });

  it.each([
    ['comments', 'NOT_FOUND'],
    ['comments', 'FORBIDDEN'],
    ['history', 'NOT_FOUND'],
    ['history', 'FORBIDDEN'],
  ] as const)(
    'offers no writing and shows nothing old once the %s are refused with %s',
    async (feed, code) => {
      const rt = timelineRuntime({ comments: [comment('c1', 1)] });
      const h = await show(rt);
      type('Mine');
      rt[feed].error = refusal(code);
      await show(rt);
      expect(h.querySelector('textarea, button, label')).toBeNull();
      expect(h.textContent).toBe('This record does not exist or you may not see it.');
      // A later success brings the draft back: it was never lost.
      rt[feed].error = null;
      await show(rt);
      expect(area().value).toBe('Mine');
    },
  );

  it('drops a half typed text when another person takes over the session', async () => {
    const rt = timelineRuntime();
    await show(rt);
    type('Of Sara');
    rt.scope = { ...rt.scope, scope: { ...rt.scope.scope, user: { id: BEN } } };
    await show(rt);
    expect(area().value).toBe('');
  });

  // Blocks may not import the runtime: its `post` is stood in for by the same call on a real
  // client, over a faked link, so that a call that sends nothing is seen.
  it('reaches the server through the real client', async () => {
    const sent: [string, unknown][] = [];
    const client = createORPCClient({
      async call(path: readonly string[], input: unknown) {
        sent.push([path.join('.'), input]);
        return { entry: comment('new', 0) };
      },
    }) as unknown as {
      comments: { create(input: unknown): Promise<{ entry: ReturnType<typeof comment> }> };
    };
    const rt = timelineRuntime();
    rt.post.mockImplementation(async (input) => (await client.comments.create(input)).entry);
    await show(rt);
    type('Over the wire');
    await sendKeys();
    expect(sent).toEqual([
      ['comments.create', { typeId: DEAL, recordId: RECORD, body: 'Over the wire' }],
    ]);
    expect(added()).toBe('Comment added');
  });
});

describe('mentions', () => {
  it('is a combobox that opens its list by the word after "@"', async () => {
    const rt = timelineRuntime();
    await show(rt);
    expect(area().getAttribute('role')).toBe('combobox');
    expect(area().getAttribute('aria-expanded')).toBe('false');
    const list = document.getElementById(area().getAttribute('aria-controls') ?? '');
    expect(list?.getAttribute('role')).toBe('listbox');
    expect(list?.hidden).toBe(true);
    type('Hi @');
    expect(note()).toBe('Type a name to mention someone');
    type('Hi @zz');
    expect(note()).toBe('No people match');
    rt.lookup = 'pending';
    type('Hi @z');
    expect(note()).toBe('Loading…');
    rt.lookup = 'success';
    type('Hi @ok');
    expect(note()).toBe('');
    expect(list?.hidden).toBe(false);
    expect(area().getAttribute('aria-expanded')).toBe('true');
    expect(options().map((o) => o.textContent)).toEqual(['Ben Okafor']);
    expect(area().getAttribute('aria-activedescendant')).toBe(options()[0]?.id);
  });

  it('chooses with arrows and Enter or Tab, and never sends while the list is open', async () => {
    const rt = timelineRuntime();
    rt.members = [
      { id: SARA, name: 'Sam' },
      { id: BEN, name: 'Sam' },
    ];
    await show(rt);
    const selected = () => options().map((o) => o.getAttribute('aria-selected'));
    type('@sa');
    expect(selected()).toEqual(['true', 'false']);
    key('ArrowDown');
    expect(selected()).toEqual(['false', 'true']);
    key('ArrowDown');
    key('ArrowUp');
    expect(selected()).toEqual(['false', 'true']);
    expect(area().getAttribute('aria-activedescendant')).toBe(options()[1]?.id);
    expect(key('Enter', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(rt.post).not.toHaveBeenCalled();
    expect(area().value).toBe('@Sam ');
    expect(area().selectionStart).toBe(5);
    expect(options()).toEqual([]);
    type('@Sam @sa');
    expect(key('Tab').defaultPrevented).toBe(true);
    expect(area().value).toBe('@Sam @Sam ');
    expect(key('Tab').defaultPrevented).toBe(false);
    await sendKeys();
    expect(rt.post.mock.calls[0]?.[0].body).toBe(`@[${BEN}] @[${SARA}] `);
  });

  it('chooses by pointer and keeps the focus in the text', async () => {
    const rt = timelineRuntime();
    await show(rt);
    type('Ask @be today', 7);
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    act(() => {
      options()[0]?.dispatchEvent(down);
    });
    expect(down.defaultPrevented).toBe(true);
    await click(options()[0] ?? null);
    expect(area().value).toBe('Ask @Ben Okafor today');
    expect(document.activeElement).toBe(area());
    await sendKeys();
    expect(rt.post.mock.calls[0]?.[0].body).toBe(`Ask @[${BEN}] today`);
  });

  it('keeps a mention that is edited around and drops one edited inside', async () => {
    const rt = timelineRuntime();
    await show(rt);
    const write = async (next: string, caret?: number) => {
      type('@be');
      key('Enter');
      type(next, caret);
      await sendKeys();
      return rt.post.mock.calls.at(-1)?.[0].body;
    };
    expect(await write('👋 @Ben Okafor ', 3)).toBe(`👋 @[${BEN}] `);
    expect(await write('@Ben Okafor thanks')).toBe(`@[${BEN}] thanks`);
    expect(await write('@Ben Okaf ', 9)).toBe('@Ben Okaf ');
    expect(await write('שלום @Ben Okafor ', 5)).toBe(`שלום @[${BEN}] `);
  });

  it('takes its direction from what is written', async () => {
    await show(timelineRuntime());
    expect(area().dir).toBe('auto');
  });

  it('closes on Escape and keeps the text, and on blur', async () => {
    const rt = timelineRuntime();
    await show(rt);
    type('@be');
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(options()).toEqual([]);
    expect(area().value).toBe('@be');
    type('@ben');
    expect(options()).toEqual([]);
    type('@ben @sa');
    expect(options()).toHaveLength(1);
    act(() => area().blur());
    expect(options()).toEqual([]);
    expect(note()).toBe('');
    act(() => area().focus());
    expect(options()).toHaveLength(1);
    expect(key('Escape').defaultPrevented).toBe(true);
    // Nothing is open: Escape is left to whoever stands around.
    expect(key('Escape').defaultPrevented).toBe(false);
  });

  it('keeps Escape from the drawer around while there is a list or a hint to close', async () => {
    await show(timelineRuntime());
    // A drawer listens on the document, while the event goes down.
    const drawer = vi.fn<(e: KeyboardEvent) => void>();
    document.addEventListener('keydown', drawer, true);
    try {
      for (const text of ['Hi @be', 'Hi @', 'Hi @zz']) {
        type('');
        type(text);
        key('Escape');
        expect(drawer).not.toHaveBeenCalled();
        expect(note()).toBe('');
        expect(area().value).toBe(text);
      }
      expect(options()).toEqual([]);
      key('Escape');
      expect(drawer).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', drawer, true);
    }
  });

  it('opens the list in the next comment although it was closed in the one sent', async () => {
    const rt = timelineRuntime();
    await show(rt);
    type('@be');
    key('Escape');
    await sendKeys();
    expect(rt.post).toHaveBeenCalledTimes(1);
    type('@');
    type('@be');
    expect(options()).toHaveLength(1);
  });

  it('asks for nobody at an "@" inside the name of a mention', async () => {
    const rt = timelineRuntime();
    rt.members = [
      { id: SARA, name: 'Sara @Ben' },
      { id: BEN, name: 'Ben' },
    ];
    await show(rt);
    type('@sa');
    key('Enter');
    expect(area().value).toBe('@Sara @Ben ');
    type('@Sara @Ben');
    expect(options()).toEqual([]);
    await sendKeys();
    expect(rt.post.mock.calls[0]?.[0].body).toBe(`@[${SARA}]`);
  });

  it('scrolls the active person into the list', async () => {
    const seen: (string | null)[] = [];
    const proto = HTMLElement.prototype as { scrollIntoView?: unknown };
    const before = proto.scrollIntoView;
    proto.scrollIntoView = function (this: HTMLElement) {
      seen.push(this.textContent);
    };
    try {
      const rt = timelineRuntime();
      rt.members = Array.from({ length: 10 }, (_, i) => ({ id: `${i}`, name: `Sam ${i}` }));
      await show(rt);
      type('@sam');
      key('ArrowUp');
      expect(seen).toEqual(['Sam 0', 'Sam 9']);
    } finally {
      proto.scrollIntoView = before;
    }
  });

  it('works without the people lookup, and "@" opens nothing', async () => {
    const rt = timelineRuntime({ lookup: false });
    await show(rt);
    expect(area().getAttribute('role')).toBeNull();
    type('@be');
    expect(options()).toEqual([]);
    expect(note()).toBe('');
    await sendKeys();
    expect(rt.post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ body: '@be' }));
  });
});

describe('a composer that starts with a stored body', () => {
  async function compose(initial: Draft, onCancel?: () => void) {
    const onSubmit = vi.fn<(body: string) => Promise<void>>(async () => {});
    m = mount();
    await m.render(
      <BlockRuntimeContext.Provider value={timelineRuntime().runtime()}>
        <Composer
          initial={initial}
          label="Edit"
          submitLabel="Save"
          onSubmit={onSubmit}
          onCancel={onCancel}
          autoFocus
        />
      </BlockRuntimeContext.Provider>,
    );
    return onSubmit;
  }
  const BODY = `One\r\n@[${BEN}]\r\ntwo`;

  it('sends it as it was when nothing was typed', async () => {
    const onSubmit = await compose(fromBody(BODY, { [BEN]: 'Ben' }));
    await sendKeys();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(BODY);
  });

  it('keeps the mentions between Windows line ends when something is typed', async () => {
    const onSubmit = await compose(fromBody(BODY, { [BEN]: 'Ben' }));
    expect(area().value).toBe('One\n@Ben\ntwo');
    type('One\n@Ben\ntwo!');
    await sendKeys();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(`One\n@[${BEN}]\ntwo!`);
  });

  it('gives Escape to the list first, then to "Cancel"', async () => {
    const onCancel = vi.fn<() => void>();
    await compose(fromBody('Hi', {}), onCancel);
    type('Hi @be');
    key('Escape');
    expect(onCancel).not.toHaveBeenCalled();
    expect(key('Escape').defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
