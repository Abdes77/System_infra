// Answering, changing and deleting comments in the timeline (QU09.6): who is offered what, what is
// sent, each refusal, what Escape closes (also inside a real drawer), where the focus goes after
// every way out, and a comment that somebody else deletes while its editor is open.
import { Sheet, SheetContent, SheetTitle } from '@erp/ui';
import { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createORPCClient } from '../../../../apps/client/node_modules/@orpc/client/dist/index.mjs';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
  type TimelineEntry,
} from '../../src';
import { timelineBlock } from '../../src/blocks/timeline/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import {
  BEN,
  change,
  comment,
  DEAL,
  event,
  GONE,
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

const tick = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 5));
  });

interface Shown {
  settings?: object;
  /** Inside a drawer, as a detail page is; it records that it was asked to close. */
  drawer?: (open: boolean) => void;
}
async function show(rt: TimelineRuntime, { settings = {}, drawer }: Shown = {}) {
  m ??= mount();
  const block = (
    <BlockRuntimeContext.Provider value={rt.runtime()}>
      <BlockBoundary
        registry={registry}
        node={{
          id: 'node-1',
          type: 'timeline',
          v: 1,
          settings: { typeId: DEAL, recordId: { var: 'page.deal' }, ...settings },
        }}
      />
    </BlockRuntimeContext.Provider>
  );
  await m.render(
    drawer ? (
      <Sheet open onOpenChange={drawer}>
        <SheetContent closeLabel="Close" aria-describedby={undefined}>
          <SheetTitle>Deal</SheetTitle>
          {block}
        </SheetContent>
      </Sheet>
    ) : (
      block
    ),
  );
}

const q = <E extends Element = HTMLElement>(selector: string) =>
  document.querySelector<E>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const entry = (id: string) => q(`[data-entry-id="${id}"]`) as HTMLElement;
const replyButton = (id: string) => q(`[data-slot="timeline-reply"][data-comment="${id}"]`);
const menuButton = (id: string) => q(`[data-slot="timeline-menu"][data-comment="${id}"]`);
const editor = () => q('[data-slot="timeline-editor"]');
const field = () => q<HTMLTextAreaElement>('[data-slot="timeline-editor"] textarea');
const topField = () => q<HTMLTextAreaElement>('[data-compose] textarea');
const dialog = () => q('[data-slot="timeline-delete-dialog"]');
const items = () => all('[role="menuitem"]');
const byText = (text: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === text) as HTMLButtonElement;
const alerts = () => all('[role="alert"]').map((a) => a.textContent);
const said = () => q('[data-slot="timeline-said"]')?.textContent;
const focused = () => document.activeElement;

async function key(name: string, more: KeyboardEventInit = {}, on = focused()) {
  const e = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more });
  await act(async () => {
    on?.dispatchEvent(e);
  });
  await tick();
  return e;
}
/** What Enter or the space bar do to a button that has the focus. */
async function press(button: HTMLElement | null | undefined) {
  if (!button) throw new Error('press: no button');
  await act(async () => {
    button.focus();
    button.click();
  });
  await tick();
}
/** Opens the menu of a comment with Enter and chooses with the keys. */
async function choose(id: string, item: 'Edit' | 'Delete') {
  act(() => menuButton(id)?.focus());
  await key('Enter');
  const target = items().find((i) => i.textContent === item);
  if (!target) throw new Error(`no item ${item}`);
  act(() => target.focus());
  await key('Enter');
}
async function type(value: string) {
  const area = field() as HTMLTextAreaElement;
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  await act(async () => {
    area.focus();
    set?.call(area, value);
    area.setSelectionRange(value.length, value.length);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const send = () => key('Enter', { ctrlKey: true }, field());

const BODY = `Ask @[${BEN}] and @[${GONE}]`;
/** Sara's own comment, somebody else's with a reply of hers, and an event. */
const feed = (): TimelineEntry[] => [
  comment('mine', 1, { body: BODY, mine: true }),
  comment('answer', 2, { parentId: 'theirs', mine: true }),
  comment('theirs', 3, { author: { id: BEN, name: 'Ben Okafor' } }),
  event('happened', 4, 'Something happened'),
];
const runtime = () => timelineRuntime({ comments: feed() });
/** As the runtime does: what a delete takes away is gone from the list. */
function removes(rt: TimelineRuntime) {
  rt.remove.mockImplementation(async (id) => {
    rt.comments.entries = rt.comments.entries.filter((e) => e.id !== id);
  });
}

describe('what is offered', () => {
  it('"Reply" on comments of the top level, a menu on the own ones, nothing mounted else', async () => {
    const rt = runtime();
    rt.comments.entries.push(
      comment('deleted', 5, { deleted: true, body: '', mine: true }),
      comment('pending', 6, { mine: true, pending: true }),
      comment('alone', 7, { parentId: 'not-loaded' }),
    );
    await show(rt);
    const offered = all('[data-slot="timeline-reply"]').map((b) => b.dataset.comment);
    expect(offered).toEqual(['mine', 'theirs']);
    expect(all('[data-slot="timeline-menu"]').map((b) => b.dataset.comment)).toEqual([
      'mine',
      'answer',
    ]);
    expect(menuButton('mine')?.getAttribute('aria-label')).toBe(
      'Actions for the comment of Sara K.',
    );
    expect(editor()).toBeNull();
    expect(dialog()).toBeNull();
    expect(items()).toEqual([]);
    expect(entry('theirs').tabIndex).toBe(-1);
  });

  it('no "Reply" with "compose" off, and the own comment can still be changed', async () => {
    await show(runtime(), { settings: { compose: false } });
    expect(all('[data-slot="timeline-reply"]')).toEqual([]);
    expect(all('[data-slot="timeline-menu"]')).toHaveLength(2);
    await choose('mine', 'Edit');
    expect(field()).not.toBeNull();
  });

  it.each(['NOT_FOUND', 'FORBIDDEN'])(
    'offers nothing and shows nothing old while the comments are refused with %s',
    async (code) => {
      const rt = runtime();
      await show(rt);
      await press(replyButton('theirs'));
      await type('Half');
      rt.comments.error = refusal(code);
      await show(rt);
      expect(all('textarea, [data-slot="timeline-actions"], [data-slot="timeline-entry"]')).toEqual(
        [],
      );
      rt.comments.error = null;
      await show(rt);
      expect(field()?.value).toBe('Half');
    },
  );
});

describe('the open menu', () => {
  /** A press with a pointer on what lies over the page. */
  async function pressOutside() {
    const shield = q('[data-slot="timeline-menu-shield"]');
    if (!shield) throw new Error('nothing lies over the page');
    // Radix listens for a press outside from the next turn on.
    await act(() => new Promise((done) => setTimeout(done, 0)));
    await act(async () => {
      shield.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
      shield.click();
    });
    await tick();
  }

  // Seen in a browser (TUI09S11): axe `aria-hidden-focus`, serious, and items 32 px high.
  it('hides nothing of the page that can take the focus; its items are as high as a finger needs', async () => {
    await show(runtime());
    act(() => menuButton('mine')?.focus());
    await key('Enter');
    expect(items()).toHaveLength(2);
    for (const item of items()) expect(item.classList.contains('min-h-9')).toBe(true);
    for (const b of all('button')) expect(b.closest('[aria-hidden="true"]')).toBeNull();
  });

  it.each([false, true])(
    'closes on a press outside, which does nothing else, and gives the focus back (drawer: %s)',
    async (inside) => {
      const drawer = vi.fn<(open: boolean) => void>();
      await show(runtime(), inside ? { drawer } : {});
      act(() => menuButton('mine')?.focus());
      await key('Enter');
      expect(items()).toHaveLength(2);
      await pressOutside();
      expect(items()).toEqual([]);
      expect(q('[data-slot="timeline-menu-shield"]')).toBeNull();
      expect(focused()).toBe(menuButton('mine'));
      expect(drawer).not.toHaveBeenCalled();
      expect(editor()).toBeNull();
    },
  );
});

describe('reply', () => {
  it('opens under the comment, posts with its parentId, and goes back to "Reply"', async () => {
    const rt = runtime();
    await show(rt);
    await press(replyButton('theirs'));
    expect(focused()).toBe(field());
    const inTheirs = entry('theirs').querySelector('[data-slot="timeline-editor"]');
    expect(inTheirs?.previousElementSibling?.getAttribute('data-slot')).toBe('timeline-replies');
    await send();
    expect(rt.post).not.toHaveBeenCalled();
    await type('Sure');
    await press(byText('Post reply'));
    expect(rt.post).toHaveBeenCalledExactlyOnceWith({
      typeId: DEAL,
      recordId: RECORD,
      body: 'Sure',
      parentId: 'theirs',
    });
    expect(editor()).toBeNull();
    expect(focused()).toBe(replyButton('theirs'));
    expect(said()).toBe('Comment added');
  });

  it('has one editor in the block at most and keeps what was typed into the other', async () => {
    await show(runtime());
    await press(replyButton('theirs'));
    await type('For Ben');
    await press(replyButton('mine'));
    expect(all('[data-slot="timeline-editor"]')).toHaveLength(1);
    expect(field()?.value).toBe('');
    await choose('mine', 'Edit');
    expect(all('[data-slot="timeline-editor"]')).toHaveLength(1);
    await press(replyButton('theirs'));
    expect(field()?.value).toBe('For Ben');
    // "Cancel" forgets it.
    await press(byText('Cancel', editor() as HTMLElement));
    await press(replyButton('theirs'));
    expect(field()?.value).toBe('');
  });

  it('closes an unchanged editor with Escape, a changed one only with "Cancel"', async () => {
    await show(runtime());
    await press(replyButton('theirs'));
    await key('Escape');
    expect(editor()).toBeNull();
    expect(focused()).toBe(replyButton('theirs'));
    await press(replyButton('theirs'));
    await type('Do not lose me');
    expect((await key('Escape')).defaultPrevented).toBe(true);
    expect(field()?.value).toBe('Do not lose me');
    await press(byText('Cancel', editor() as HTMLElement));
    expect(editor()).toBeNull();
    expect(focused()).toBe(replyButton('theirs'));
  });

  it.each([
    [
      { ...refusal('VALIDATION'), reason: 'invalid_parent' },
      'This comment can no longer be answered.',
    ],
    [refusal('FORBIDDEN'), 'You cannot comment here.'],
    [refusal('INTERNAL'), 'The comment could not be saved.'],
    [refusal('NOT_FOUND'), 'This comment no longer exists.'],
  ])('keeps the text after a refusal %o', async (error, text) => {
    const rt = runtime();
    rt.post.mockRejectedValue(error);
    await show(rt);
    await press(replyButton('theirs'));
    await type('Kept');
    await send();
    expect(alerts()).toEqual([text]);
    expect(field()?.value).toBe('Kept');
    expect(rt.comments.refetch).toHaveBeenCalledTimes(error.code === 'NOT_FOUND' ? 1 : 0);
  });

  it('leaves the next editor alone when the answer for a cancelled one arrives', async () => {
    const rt = runtime();
    let answer = () => {};
    rt.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(comment('new', 0));
        }),
    );
    await show(rt);
    await press(replyButton('theirs'));
    await type('First');
    await send();
    await press(replyButton('mine'));
    await type('Second');
    await act(async () => answer());
    await tick();
    expect(field()?.value).toBe('Second');
    expect(focused()).toBe(field());
    expect(said()).toBe('');
    // The one that was sent is not offered again.
    await press(replyButton('theirs'));
    expect(field()?.value).toBe('');
  });
});

/** What a browser does when the button that has the focus goes off (this DOM leaves it there). */
const dropFocus = () => {
  const button = focused() as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  act(() => {
    button.disabled = false;
    button.blur();
    button.disabled = true;
  });
  expect(focused()).toBe(document.body);
};

describe('a text on its way when another editor opens', () => {
  it.each([
    ['UNKNOWN', 'The comment could not be saved.', 0],
    ['NOT_FOUND', 'This comment no longer exists.', 1],
  ])('comes back when it is refused with %s, which is said', async (code, text, reads) => {
    const rt = runtime();
    let refuse = () => {};
    rt.post.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(refusal(code));
        }),
    );
    await show(rt);
    await press(replyButton('theirs'));
    await type('First');
    await send();
    await press(replyButton('mine'));
    await type('Second');
    await act(async () => refuse());
    await tick();
    expect(field()?.value).toBe('Second');
    expect(focused()).toBe(field());
    expect(said()).toBe(text);
    expect(q('[data-slot="timeline-said"]')?.className).not.toContain('sr-only');
    expect(rt.comments.refetch).toHaveBeenCalledTimes(reads);
    await press(replyButton('theirs'));
    expect(field()?.value).toBe('First');
    expect(field()?.readOnly).toBe(false);
    expect(alerts()).toEqual([text]);
  });

  it('is not sent twice: opened again it is still on its way', async () => {
    const rt = runtime();
    let answer = () => {};
    rt.post.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve(comment('new', 0));
        }),
    );
    await show(rt);
    await press(replyButton('theirs'));
    await type('First');
    await send();
    await press(replyButton('mine'));
    await press(replyButton('theirs'));
    expect(field()?.readOnly).toBe(true);
    await send();
    expect(rt.post).toHaveBeenCalledTimes(1);
    await act(async () => answer());
    await tick();
    expect(editor()).toBeNull();
    expect(focused()).toBe(replyButton('theirs'));
  });

  it('says so when it was cancelled meanwhile and is refused', async () => {
    const rt = runtime();
    let refuse = () => {};
    rt.edit.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(refusal('UNKNOWN'));
        }),
    );
    await show(rt);
    await choose('mine', 'Edit');
    await type('Changed');
    await send();
    await press(byText('Cancel', editor() as HTMLElement));
    await act(async () => refuse());
    await tick();
    expect(said()).toBe('The comment could not be saved.');
  });

  it('forgets a text that was emptied before another editor took its place', async () => {
    await show(runtime());
    await press(replyButton('theirs'));
    await type('For Ben');
    await press(replyButton('mine'));
    await press(replyButton('theirs'));
    expect(field()?.value).toBe('For Ben');
    await type('');
    await press(replyButton('mine'));
    await press(replyButton('theirs'));
    expect(field()?.value).toBe('');
  });
});

describe('edit', () => {
  it('starts from the body with its names, keeps every mention and goes back to the menu', async () => {
    const rt = runtime();
    await show(rt);
    await choose('mine', 'Edit');
    // Who has left stays a token.
    expect(field()?.value).toBe(`Ask @Ben Okafor and @[${GONE}]`);
    expect(focused()).toBe(field());
    expect(field()?.selectionStart).toBe(field()?.value.length);
    expect(entry('mine').querySelector('[data-slot="timeline-body"]')).toBeNull();
    expect(menuButton('mine')).toBeNull();
    await type(`Ask @Ben Okafor and @[${GONE}] today`);
    await press(byText('Save'));
    expect(rt.edit).toHaveBeenCalledExactlyOnceWith('mine', `${BODY} today`);
    expect(editor()).toBeNull();
    expect(focused()).toBe(menuButton('mine'));
    expect(said()).toBe('Comment changed');
  });

  it.each(['pending', 'absent'])(
    'starts with the names of the comment while the lookup is %s',
    async (lookup) => {
      const rt = timelineRuntime({
        comments: [
          comment('mine', 1, {
            body: BODY,
            mine: true,
            mentions: [
              { id: BEN, name: 'Ben Okafor' },
              { id: GONE, name: '' },
            ],
          }),
        ],
        ...(lookup === 'absent' ? { lookup: false as const } : {}),
      });
      rt.members = [];
      await show(rt);
      await choose('mine', 'Edit');
      expect(field()?.value).toBe(`Ask @Ben Okafor and @[${GONE}]`);
      await type(`Ask @Ben Okafor and @[${GONE}]!`);
      await send();
      expect(rt.edit).toHaveBeenCalledExactlyOnceWith('mine', `${BODY}!`);
    },
  );

  it('changes a reply', async () => {
    const rt = runtime();
    await show(rt);
    await choose('answer', 'Edit');
    await type('Better');
    await send();
    expect(rt.edit).toHaveBeenCalledExactlyOnceWith('answer', 'Better');
    expect(focused()).toBe(menuButton('answer'));
  });

  it('calls nothing when the text is as it was, also with Windows line ends', async () => {
    const rt = timelineRuntime({
      comments: [comment('mine', 1, { body: 'One\r\ntwo', mine: true })],
    });
    await show(rt);
    await choose('mine', 'Edit');
    await press(byText('Save'));
    expect(rt.edit).not.toHaveBeenCalled();
    expect(editor()).toBeNull();
    expect(focused()).toBe(menuButton('mine'));
    await choose('mine', 'Edit');
    await type('One\ntwo!');
    await type('One\ntwo');
    await send();
    expect(rt.edit).not.toHaveBeenCalled();
    expect(editor()).toBeNull();
  });

  it('closes an untouched editor with Escape', async () => {
    const rt = runtime();
    await show(rt);
    await choose('mine', 'Edit');
    await key('Escape');
    expect(editor()).toBeNull();
    expect(focused()).toBe(menuButton('mine'));
    expect(rt.edit).not.toHaveBeenCalled();
  });

  it.each([
    [refusal('NOT_FOUND'), 'This comment no longer exists.', 1],
    [refusal('FORBIDDEN'), 'You cannot comment here.', 0],
    [
      { ...refusal('VALIDATION'), reason: 'too_long' },
      'A comment can have at most 10,000 characters.',
      0,
    ],
    [refusal('UNKNOWN'), 'The comment could not be saved.', 0],
  ])('keeps the text after a refusal %o', async (error, text, reads) => {
    const rt = runtime();
    rt.edit.mockRejectedValue(error);
    await show(rt);
    await choose('mine', 'Edit');
    await type('Changed');
    await send();
    expect(alerts()).toEqual([text]);
    expect(field()?.value).toBe('Changed');
    expect(rt.comments.refetch).toHaveBeenCalledTimes(reads);
  });

  it.each([
    ['with replies', [comment('mine', 1, { deleted: true, body: '' })]],
    ['without replies', []],
  ])('keeps the editor when another person deletes the comment %s', async (_name, left) => {
    const rt = timelineRuntime({
      comments: [comment('mine', 1, { mine: true }), event('happened', 4, 'Something')],
    });
    rt.edit.mockRejectedValue(refusal('NOT_FOUND'));
    await show(rt);
    await choose('mine', 'Edit');
    await type('Still here');
    rt.comments.entries = [...left, event('happened', 4, 'Something')];
    await show(rt);
    expect(field()?.value).toBe('Still here');
    expect(focused()).toBe(field());
    expect(entry('mine').textContent).toContain('This comment was deleted');
    await send();
    expect(alerts()).toEqual(['This comment no longer exists.']);
    await press(byText('Cancel', editor() as HTMLElement));
    // Its button is gone with it: on to what follows, or what is left of it.
    expect(focused()).toBe(entry('happened'));
  });

  it('keeps the edited comment in the list when newer changes of the record fill their page', async () => {
    const rt = timelineRuntime({
      comments: [comment('mine', 10, { mine: true })],
      changes: [2, 1].map((v) => change(v, 20 - v * 5 + (v === 1 ? 5 : -5))),
      pages: [25, 2],
    });
    await show(rt);
    await choose('mine', 'Edit');
    await type('Typing');
    // The one older than the comment moves to the next page, which is not loaded.
    rt.history.entries = [change(4, 1), change(3, 2), ...rt.history.entries];
    await show(rt);
    expect(field()?.value).toBe('Typing');
    expect(q('[data-slot="timeline-more"]')).not.toBeNull();
    expect(all('[data-entry-id="mine"]')).toHaveLength(1);
  });

  it('does not call a comment deleted while the list is read anew', async () => {
    const rt = runtime();
    await show(rt);
    await press(replyButton('theirs'));
    await type('Half');
    rt.comments.loading = true;
    await show(rt);
    expect(
      all('[data-slot="timeline-entry"]')
        .map((e) => e.textContent)
        .join(),
    ).not.toContain('This comment was deleted');
    rt.comments.loading = false;
    await show(rt);
    expect(field()?.value).toBe('Half');
  });

  it('keeps the edited comment in the list when newer ones arrive', async () => {
    const rt = timelineRuntime({
      comments: [1, 2, 3, 4, 5].map((i) => comment(`c${i}`, i + 10, { mine: true })),
    });
    await show(rt, { settings: { pageSize: 5 } });
    await choose('c5', 'Edit');
    await type('Typing');
    rt.comments.entries = [comment('new', 0), ...rt.comments.entries];
    await show(rt, { settings: { pageSize: 5 } });
    expect(field()?.value).toBe('Typing');
    expect(focused()).toBe(field());
  });
});

describe('delete', () => {
  it('asks with the first 80 characters and gives up to the menu', async () => {
    const rt = timelineRuntime({
      comments: [comment('mine', 1, { body: `@[${BEN}] ${'😀'.repeat(90)}`, mine: true })],
    });
    await show(rt);
    await choose('mine', 'Delete');
    expect(dialog()?.textContent).toContain('Delete this comment?');
    expect(dialog()?.querySelector('[data-slot="dialog-description"]')?.textContent).toBe(
      `@Ben Okafor ${'😀'.repeat(68)}…`,
    );
    expect(focused()).toBe(byText('Cancel', dialog() as HTMLElement));
    await key('Escape');
    expect(dialog()).toBeNull();
    expect(focused()).toBe(menuButton('mine'));
    await choose('mine', 'Delete');
    await press(byText('Cancel', dialog() as HTMLElement));
    expect(dialog()).toBeNull();
    expect(focused()).toBe(menuButton('mine'));
    expect(rt.remove).not.toHaveBeenCalled();
  });

  it('shows a member who left as the list does, not by the id', async () => {
    const rt = timelineRuntime({ comments: [comment('mine', 1, { body: BODY, mine: true })] });
    await show(rt);
    const shown = q('[data-slot="timeline-body"]')?.textContent;
    await choose('mine', 'Delete');
    const asked = dialog()?.querySelector('[data-slot="dialog-description"]')?.textContent;
    expect(asked).toBe(shown);
    expect(asked).not.toContain(GONE);
  });

  it('takes an editor with it that nothing was typed into, and keeps one with a text', async () => {
    const rt = runtime();
    removes(rt);
    await show(rt);
    await press(replyButton('mine'));
    await choose('mine', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    expect(entry('mine')).toBeNull();
    expect(editor()).toBeNull();
    expect(focused()).toBe(entry('theirs'));

    rt.comments.entries = feed();
    await show(rt);
    await press(replyButton('mine'));
    await type('Not lost');
    await choose('mine', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    expect(field()?.value).toBe('Not lost');
  });

  it('goes back to the menu after a question that ended while the comments were refused', async () => {
    const rt = runtime();
    let answer = () => {};
    rt.remove.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await show(rt);
    await choose('mine', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    rt.comments.error = refusal('FORBIDDEN');
    await show(rt);
    expect(dialog()).toBeNull();
    await act(async () => answer());
    rt.comments.error = null;
    await show(rt);
    await choose('answer', 'Delete');
    await key('Escape');
    expect(focused()).toBe(menuButton('answer'));
  });

  it('has both buttons off while it runs and goes to the next entry', async () => {
    const rt = runtime();
    let answer = () => {};
    rt.remove.mockImplementation(
      (id) =>
        new Promise((resolve) => {
          answer = () => {
            rt.comments.entries = rt.comments.entries.filter((e) => e.id !== id);
            resolve();
          };
        }),
    );
    await show(rt);
    await choose('mine', 'Delete');
    const inside = dialog() as HTMLElement;
    await press(byText('Delete', inside));
    expect(byText('Delete', inside).disabled).toBe(true);
    expect(byText('Cancel', inside).disabled).toBe(true);
    await key('Escape', {}, inside);
    expect(dialog()).not.toBeNull();
    await act(async () => answer());
    await tick();
    expect(rt.remove).toHaveBeenCalledExactlyOnceWith('mine');
    expect(dialog()).toBeNull();
    expect(entry('mine')).toBeNull();
    expect(focused()).toBe(entry('theirs'));
    expect(said()).toBe('Comment deleted');
  });

  it('of a comment with replies leaves it as deleted and goes to the first reply', async () => {
    const rt = timelineRuntime({
      comments: [comment('answer', 1, { parentId: 'mine' }), comment('mine', 2, { mine: true })],
    });
    rt.remove.mockImplementation(async () => {
      rt.comments.entries = [
        comment('answer', 1, { parentId: 'mine' }),
        comment('mine', 2, { mine: true, deleted: true, body: '' }),
      ];
    });
    await show(rt);
    await choose('mine', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    expect(entry('mine').textContent).toContain('This comment was deleted');
    expect(menuButton('mine')).toBeNull();
    expect(replyButton('mine')).toBeNull();
    expect(focused()).toBe(entry('answer'));
  });

  it.each([
    ['the composer', {}, () => topField()],
    ['the heading', { compose: false }, () => q('h3')],
  ])('of the last entry goes to %s', async (_name, settings, target) => {
    const rt = timelineRuntime({ comments: [comment('mine', 1, { mine: true })] });
    removes(rt);
    await show(rt, { settings });
    await choose('mine', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    expect(focused()).toBe(target());
  });

  it('says that the comment is gone, reads again and goes on', async () => {
    const rt = runtime();
    rt.remove.mockRejectedValue(refusal('NOT_FOUND'));
    await show(rt);
    await choose('mine', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    expect(dialog()).toBeNull();
    expect(said()).toBe('This comment no longer exists.');
    expect(q('[data-slot="timeline-said"]')?.className).not.toContain('sr-only');
    expect(rt.comments.refetch).toHaveBeenCalledTimes(1);
    expect(focused()).toBe(entry('theirs'));
  });

  it.each([
    ['FORBIDDEN', 'You cannot delete this comment.'],
    ['INTERNAL', 'The comment could not be deleted.'],
  ])('stays open with the reason after %s', async (code, text) => {
    const rt = runtime();
    await show(rt);
    await choose('mine', 'Delete');
    let refuse = () => {};
    rt.remove.mockImplementation(
      () =>
        new Promise((_resolve, reject) => {
          refuse = () => reject(refusal(code));
        }),
    );
    await press(byText('Delete', dialog() as HTMLElement));
    dropFocus();
    await act(async () => refuse());
    await tick();
    expect(alerts()).toEqual([text]);
    expect(focused()).toBe(byText('Delete', dialog() as HTMLElement));
    expect(byText('Delete', dialog() as HTMLElement).disabled).toBe(false);
    expect(byText('Cancel', dialog() as HTMLElement).disabled).toBe(false);
  });
});

describe('inside a drawer', () => {
  it('gives the first Escape to the editor, the reply, the menu and the question', async () => {
    const drawer = vi.fn<(open: boolean) => void>();
    await show(runtime(), { drawer });
    await press(replyButton('theirs'));
    await key('Escape');
    expect(editor()).toBeNull();
    await press(replyButton('theirs'));
    await type('Changed');
    await key('Escape');
    // Also from its buttons.
    act(() => byText('Cancel', editor() as HTMLElement).focus());
    await key('Escape');
    expect(field()?.value).toBe('Changed');
    await choose('mine', 'Edit');
    act(() => byText('Save').focus());
    await key('Escape');
    expect(editor()).toBeNull();
    act(() => menuButton('mine')?.focus());
    await key('Enter');
    expect(items()).toHaveLength(2);
    await key('Escape');
    expect(items()).toEqual([]);
    await choose('mine', 'Delete');
    await key('Escape');
    expect(dialog()).toBeNull();
    expect(drawer).not.toHaveBeenCalled();
    // With nothing open in the block it is the drawer's.
    await key('Escape');
    expect(drawer).toHaveBeenCalledExactlyOnceWith(false);
  });
});

it('keeps the focus in the editor and the drawer open while a reply is on its way', async () => {
  const drawer = vi.fn<(open: boolean) => void>();
  const rt = runtime();
  rt.post.mockImplementation(() => new Promise(() => {}));
  await show(rt, { drawer });
  await press(replyButton('theirs'));
  await type('Sure');
  await press(byText('Post reply'));
  // Not on the button, which is off now and would lose it.
  expect(focused()).toBe(field());
  await key('Escape');
  expect(field()?.value).toBe('Sure');
  expect(drawer).not.toHaveBeenCalled();
});

// Blocks may not import the runtime (packages/runtime/test/timeline-block.test.tsx has both): its writes are stood in for by the same calls on a real
// client, over a faked link, so that a call that sends nothing is seen.
describe('through the real client', () => {
  it('sends the reply, the edit and the delete', async () => {
    const sent: [string, unknown][] = [];
    const client = createORPCClient({
      async call(path: readonly string[], input: unknown) {
        sent.push([path.join('.'), input]);
        return { entry: comment('new', 0) };
      },
    }) as unknown as {
      comments: Record<'create' | 'edit' | 'remove', (input: unknown) => Promise<never>>;
    };
    const rt = runtime();
    rt.post.mockImplementation((input) => client.comments.create(input));
    rt.edit.mockImplementation((id, body) => client.comments.edit({ id, body }));
    rt.remove.mockImplementation((id) => client.comments.remove({ id }));
    await show(rt);
    await press(replyButton('theirs'));
    await type('Yes');
    await send();
    await choose('mine', 'Edit');
    await type('No');
    await send();
    await choose('answer', 'Delete');
    await press(byText('Delete', dialog() as HTMLElement));
    expect(sent).toEqual([
      ['comments.create', { typeId: DEAL, recordId: RECORD, body: 'Yes', parentId: 'theirs' }],
      ['comments.edit', { id: 'mine', body: 'No' }],
      ['comments.remove', { id: 'answer' }],
    ]);
  });
});

it('drops the open editor when another person takes over the session', async () => {
  const rt = runtime();
  await show(rt);
  await press(replyButton('theirs'));
  await type('Of Sara');
  rt.scope = { ...rt.scope, scope: { ...rt.scope.scope, user: { id: BEN } } };
  await show(rt);
  expect(editor()).toBeNull();
  rt.scope = { ...rt.scope, scope: { ...rt.scope.scope, user: { id: SARA } } };
  await show(rt);
  await press(replyButton('theirs'));
  expect(field()?.value).toBe('');
});
