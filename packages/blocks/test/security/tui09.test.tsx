// The blocks of the CRM pages against somebody without the right, hostile text and a lost connection
// (step TUI09S17, QU09.22): the server's refusal is said in words and nothing typed is lost, a
// comment is never more than its text, a hidden field leaves no trace, a double press sends one
// write, and a block that is gone leaves no timer and no listener behind. What the server refuses,
// and to whom, is proven on it: `packages/server/test/crm-pages.test.ts`, `crm-template.test.ts`
// and `isolation/comments.test.ts`.
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ActionRunner,
  BlockBoundary,
  type BlockDataError,
  type BlockRuntime,
  BlockRuntimeContext,
  createRegistry,
  loadBlock,
  registerStandardBlocks,
  type TimelineEntry,
} from '../../src';
import { calendarRuntime, DUE, ITEM, record, TITLE as SUBJECT } from '../calendar/helpers.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { formRuntime, formType, setValue, TITLE, TYPE } from '../form/helpers.tsx';
import { node as printNode, printRuntime } from '../print-button/helpers.tsx';
import {
  BEN,
  change,
  comment,
  DEAL,
  dealType,
  GONE,
  HIDDEN,
  refusal,
  STATUS,
  type TimelineRuntime,
  timelineRuntime,
} from '../timeline/helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
beforeAll(async () => {
  for (const type of ['timeline', 'form', 'detail', 'calendar', 'print.button', 'tabs']) {
    const definition = registry.get(type);
    if (!definition) throw new Error(`no block ${type}`);
    await loadBlock(definition);
  }
});

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});

const q = <E extends Element = HTMLElement>(selector: string) =>
  document.querySelector<E>(selector);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const alerts = () =>
  all('[role="alert"]')
    .map((a) => a.textContent)
    .filter(Boolean);
const byText = (text: string) =>
  all('button').findLast((b) => b.textContent === text) as HTMLButtonElement | undefined;

const show = (runtime: BlockRuntime, type: string, settings: object) =>
  view.render(
    <BlockRuntimeContext.Provider value={runtime}>
      <BlockBoundary
        registry={registry}
        node={{ id: 'node-1', type, v: 1, settings } as unknown as BlockNode}
        emit={() => {}}
      />
    </BlockRuntimeContext.Provider>,
  );

async function press(target: HTMLElement | null | undefined) {
  if (!target) throw new Error('press: no button');
  await act(async () => {
    target.focus();
    target.click();
  });
}
/** Two presses one right after the other, as a double click and a held Enter send them. */
async function pressTwice(target: HTMLElement | null | undefined) {
  await press(target);
  if (target?.isConnected) await press(target);
  await settle();
}
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
async function key(name: string, on: Element | null = document.activeElement) {
  await act(async () => {
    on?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
  });
  await settle();
}
async function write(area: HTMLTextAreaElement | null, value: string) {
  if (!area) throw new Error('write: no field');
  await act(async () => {
    area.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(area, value);
    area.setSelectionRange(value.length, value.length);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const never = <T,>() => new Promise<T>(() => {});

// ---------- the blocks as the tests open them ----------

const timeline = { typeId: DEAL, recordId: { var: 'page.deal' } };
const composer = () => q<HTMLTextAreaElement>('[data-compose] textarea');
const editor = () => q<HTMLTextAreaElement>('[data-slot="timeline-editor"] textarea');
async function choose(id: string, item: 'Edit' | 'Delete') {
  act(() => q(`[data-slot="timeline-menu"][data-comment="${id}"]`)?.focus());
  await key('Enter');
  const target = all('[role="menuitem"]').find((i) => i.textContent === item);
  act(() => target?.focus());
  await key('Enter');
}
const openTimeline = async (entries: TimelineEntry[]): Promise<TimelineRuntime> => {
  const rt = timelineRuntime({ comments: entries });
  await show(rt.runtime(), 'timeline', timeline);
  return rt;
};

/** A runtime of the form and the detail block whose writes the test answers. */
function recordRuntime(actions: Partial<ActionRunner>) {
  const base = formType();
  const type = { ...base, access: { ...base.access, delete: { allow: true } } };
  const { runtime } = formRuntime({ type: type as ResolvedRecordType });
  const runner = { ...runtime.useAction(), ...actions };
  return { ...runtime, useAction: () => runner };
}
const form = (mode: 'create' | 'edit') => ({
  typeId: TYPE,
  mode,
  ...(mode === 'edit' ? { recordId: { var: 'page.item' } } : {}),
  sections: [{ fields: [TITLE] }],
});
const titleInput = () => q<HTMLInputElement>('[data-slot="form-block"] input');
const detail = {
  typeId: TYPE,
  recordId: { var: 'page.item' },
  sections: [{ fields: [TITLE] }],
  showDelete: true,
};
const refuse = (error: BlockDataError) => vi.fn(async () => Promise.reject(error));

const TASK = record(ITEM, { [DUE]: '2030-02-12', [SUBJECT]: 'Report' });
async function openCalendar(update: ActionRunner['updateRecord']) {
  const rt = calendarRuntime({ rows: [TASK] });
  rt.updateRecord.mockImplementation(update);
  await show(rt.runtime, 'calendar', {
    sources: [{ typeId: ITEM, startFieldId: DUE, titleFieldId: SUBJECT }],
  });
  return rt;
}
/** Opens "Move to…" of the entry by keyboard and types another day. */
async function askMove() {
  const entry = q(`[data-entry-key="0:${TASK.id}"]`);
  act(() => entry?.focus());
  await key('Enter');
  await press(q('[data-slot="calendar-menu-move"]'));
  await setValue(q('[data-slot="calendar-move-input"]'), '2030-02-20');
}
const move = () => q<HTMLButtonElement>('[data-slot="calendar-move-submit"]');

// ---------- the cases ----------

describe('a member on what is another person’s: the refusal is text and nothing typed is lost', () => {
  const FORBIDDEN = refusal('FORBIDDEN');

  it.each([
    ['an edited record', 'edit'],
    ['a line added to it', 'create'],
  ] as const)('%s', async (_name, mode) => {
    const sent = refuse(FORBIDDEN);
    const runtime = recordRuntime({ createRecord: sent, updateRecord: sent });
    await show(runtime, 'form', form(mode));
    await setValue(titleInput(), 'Mine now');
    await press(byText('Save'));
    await settle();
    expect(sent).toHaveBeenCalledTimes(1);
    expect(alerts()).toEqual(['The record could not be saved.']);
    expect(titleInput()?.value).toBe('Mine now');
  });

  it('a deleted record', async () => {
    const removeRecord = refuse(FORBIDDEN);
    await show(recordRuntime({ removeRecord }), 'detail', detail);
    await press(q('[data-slot="detail-delete"]'));
    await press(q('[data-slot="detail-delete-confirm"]'));
    await settle();
    expect(removeRecord).toHaveBeenCalledTimes(1);
    expect(alerts()).toEqual(['You may not delete this record.']);
    await press(q('[data-slot="detail-delete-cancel"]'));
    expect(q('[data-slot="detail-block"]')?.textContent).toContain('Item 7');
  });

  it('an entry moved in the calendar', async () => {
    const rt = await openCalendar(refuse({ code: 'FORBIDDEN', message: 'Not allowed' }));
    await askMove();
    await press(move());
    await settle();
    expect(rt.updateRecord).toHaveBeenCalledTimes(1);
    expect(q('[data-slot="calendar-message"]')?.textContent).toBe('Not allowed');
    const entry = q(`[data-entry-key="0:${TASK.id}"]`);
    expect(entry?.closest('[data-day]')?.getAttribute('data-day')).toBe('2030-02-12');
  });

  it('a comment of a support session', async () => {
    const rt = await openTimeline([]);
    rt.post.mockRejectedValue(FORBIDDEN);
    await write(composer(), 'From support');
    await press(byText('Comment'));
    await settle();
    expect(alerts()).toEqual(['You cannot comment here.']);
    expect(composer()?.value).toBe('From support');
  });
});

describe('a lost connection', () => {
  // What the runtime gives: the browser's words where no answer came, and a bare code from the
  // device itself (`OfflineError`, `packages/runtime/src/data/errors.ts`).
  it.each([
    ['UNKNOWN', 'Failed to fetch'],
    ['OFFLINE', 'OFFLINE'],
  ])('in the calendar is said in words of the catalog (%s)', async (code, message) => {
    await openCalendar(refuse({ code, message }));
    await askMove();
    await press(move());
    await settle();
    expect(q('[data-slot="calendar-message"]')?.textContent).toBe('Report could not be moved.');
    expect(document.body.textContent).not.toContain(message);
  });
});

describe('hostile text in a comment', () => {
  const RLO = '\u202e';
  const body = (id = 'c1') =>
    q(`[data-entry-id="${id}"] [data-slot="timeline-body"]`) as HTMLElement;
  const hostile: [string, string][] = [
    ['markup', '<img src=x onerror="globalThis.hit=1"><script>globalThis.hit=1</script> &lt;b&gt;'],
    ['a link that is a script', 'javascript:alert(1) [x](javascript:alert(1)) data:text/html,<b>'],
    ['bidirectional control characters', `${RLO}gnp.exe\u2066 abc\u2069 \u200fdef\u202c`],
    ['10,000 characters without a space', 'x'.repeat(10_000)],
    ['zero-width text', '\u200b\u200c\u200d\u2060\ufeff'],
    [
      'tokens that look like a mention',
      `@[not-an-id] @[] @[${GONE.slice(1)}] @ [${BEN}] @[${BEN} ] @[<b>] \uff20[${BEN}]`,
    ],
  ];

  it.each(hostile)('%s is shown as the text it is', async (_name, text) => {
    await openTimeline([comment('c1', 1, { body: text }), comment('c2', 2)]);
    expect(body().textContent).toBe(text);
    expect(body().querySelectorAll('*:not(span)')).toHaveLength(0);
    // The text of a comment ends with it: a block of its own, whose direction it alone decides.
    expect(body().tagName).toBe('DIV');
    expect(body('c2').textContent).toBe('Comment c2');
    expect((globalThis as { hit?: unknown }).hit).toBeUndefined();
  });

  it.each(hostile)(
    '%s is sent as it was typed, and edited without a change to it',
    async (_name, text) => {
      const rt = await openTimeline([comment('own', 1, { body: text, mine: true })]);
      await write(composer(), text);
      await press(byText('Comment'));
      await settle();
      expect(rt.post.mock.calls.map(([input]) => input.body)).toEqual([text]);
      await choose('own', 'Edit');
      await write(editor(), `${text}!`);
      await press(byText('Save'));
      await settle();
      // Over 10,000 characters it is not sent, which is said, and the text stays.
      const over = text.length >= 10_000;
      expect(rt.edit.mock.calls).toEqual(over ? [] : [['own', `${text}!`]]);
      if (over) {
        expect(alerts()).toEqual(['A comment can have at most 10,000 characters.']);
        expect(editor()?.value).toBe(`${text}!`);
      }
    },
  );

  it('an address shows where it leads: it ends at a control character and reads from left to right', async () => {
    const text = `${RLO}https://bank.example/${RLO}moc.live https://ok.example/a\u2066b`;
    await openTimeline([comment('c1', 1, { body: text })]);
    const links = [...body().querySelectorAll('a')];
    expect(links.map((a) => [a.getAttribute('href'), a.textContent, a.dir])).toEqual([
      ['https://bank.example/', 'https://bank.example/', 'ltr'],
      ['https://ok.example/a', 'https://ok.example/a', 'ltr'],
    ]);
    expect(body().textContent).toBe(text);
  });

  it('is shown in the question before a delete as text too', async () => {
    await openTimeline([comment('own', 1, { body: '<img src=x onerror=1>', mine: true })]);
    await choose('own', 'Delete');
    const dialog = q('[data-slot="timeline-delete-dialog"]');
    expect(dialog?.textContent).toContain('<img src=x onerror=1>');
    expect(dialog?.querySelector('img')).toBeNull();
  });
});

describe('a field hidden from the person', () => {
  it('leaves no trace in the history: no id, no name and no value', async () => {
    const rt = timelineRuntime({
      changes: [
        change(3, 1, { changes: { [HIDDEN]: ['old secret', 'new secret'] } }),
        change(2, 2, { changes: { [HIDDEN]: [null, 'old secret'], [STATUS]: ['new', 'won'] } }),
      ],
      types: [dealType()],
    });
    await show(rt.runtime(), 'timeline', timeline);
    const html = view.host.innerHTML;
    for (const trace of [HIDDEN, 'secret']) expect(html).not.toContain(trace);
    expect(q('[data-entry-id="version-3"]')?.textContent).toContain('changed the record');
    expect(q('[data-entry-id="version-2"]')?.textContent).toContain('changed Status');
  });
});

describe('the comments told apart', () => {
  /** The name a screen reader says: the texts `aria-labelledby` points at, in order. */
  const nameOf = (button: HTMLElement) =>
    (button.getAttribute('aria-labelledby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id))
      .map((e) => e?.getAttribute('aria-label') ?? e?.textContent)
      .join(' ');

  it('every "Reply" and every menu has a name of its own, which begins with the text shown', async () => {
    const ben = { author: { id: BEN, name: 'Ben Okafor' } };
    await openTimeline([
      comment('a', 1, { mine: true }),
      comment('b', 2, { mine: true }),
      comment('c', 3, ben),
    ]);
    const replies = all('[data-slot="timeline-reply"]').map(nameOf);
    expect(new Set(replies).size).toBe(3);
    for (const name of replies) expect(name).toMatch(/^Reply (Sara K\.|Ben Okafor) .*2026/);
    const menus = all('[data-slot="timeline-menu"]').map(nameOf);
    expect(new Set(menus).size).toBe(2);
    for (const name of menus) expect(name).toMatch(/^Actions for the comment of Sara K\. .*2026/);
    // The open menu has the name of the button that opened it.
    act(() => q('[data-slot="timeline-menu"][data-comment="b"]')?.focus());
    await key('Enter');
    const [menu, ...others] = all('[role="menu"]');
    expect(others).toEqual([]);
    expect(nameOf(menu as HTMLElement)).toBe(menus[1]);
  });
});

describe('a double press sends one write', () => {
  it('Comment', async () => {
    const rt = await openTimeline([]);
    rt.post.mockImplementation(never);
    await write(composer(), 'Once');
    await pressTwice(byText('Comment'));
    expect(rt.post).toHaveBeenCalledTimes(1);
  });

  it('Comment, when the answer is there before the second press', async () => {
    const rt = await openTimeline([]);
    await write(composer(), 'Once');
    await pressTwice(byText('Comment'));
    expect(rt.post).toHaveBeenCalledTimes(1);
  });

  it('Post reply', async () => {
    const rt = await openTimeline([comment('c1', 1)]);
    rt.post.mockImplementation(never);
    await press(q('[data-slot="timeline-reply"]'));
    await write(editor(), 'Once');
    await pressTwice(byText('Post reply'));
    expect(rt.post).toHaveBeenCalledTimes(1);
  });

  it('Save of an edited comment, and Delete of one', async () => {
    const rt = await openTimeline([comment('c1', 1, { mine: true })]);
    rt.edit.mockImplementation(never);
    rt.remove.mockImplementation(never);
    await choose('c1', 'Edit');
    await write(editor(), 'Once');
    await pressTwice(byText('Save'));
    expect(rt.edit).toHaveBeenCalledTimes(1);
    await press(byText('Cancel'));
    await choose('c1', 'Delete');
    await pressTwice(byText('Delete'));
    expect(rt.remove).toHaveBeenCalledTimes(1);
  });

  it.each(['create', 'edit'] as const)('Save of a form that will %s', async (mode) => {
    const sent = vi.fn(() => never<never>());
    await show(recordRuntime({ createRecord: sent, updateRecord: sent }), 'form', form(mode));
    await setValue(titleInput(), 'Once');
    await pressTwice(byText('Save'));
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('Delete of a record', async () => {
    const removeRecord = vi.fn(() => never<void>());
    await show(recordRuntime({ removeRecord }), 'detail', detail);
    await press(q('[data-slot="detail-delete"]'));
    await pressTwice(q('[data-slot="detail-delete-confirm"]'));
    expect(removeRecord).toHaveBeenCalledTimes(1);
  });

  it('Move of a calendar entry', async () => {
    const rt = await openCalendar(never);
    await askMove();
    await pressTwice(move());
    expect(rt.updateRecord).toHaveBeenCalledTimes(1);
  });

  it('Download PDF, and Try again', async () => {
    const rt = printRuntime();
    rt.render.mockRejectedValueOnce(refusal('UNKNOWN'));
    await show(rt.runtime, 'print.button', printNode().settings);
    await press(q('[data-slot="print-button-block"] button'));
    await settle();
    rt.render.mockImplementation(never);
    await pressTwice(byText('Try again'));
    expect(rt.render).toHaveBeenCalledTimes(2);
  });
});

describe('a long text', () => {
  it('of the print button wraps in it, as a menu title does', async () => {
    const label = 'Download the offer with all of its lines and the terms of the delivery';
    const rt = printRuntime();
    await show(rt.runtime, 'print.button', { ...printNode().settings, label: { en: label } });
    const button = byText(label);
    const classes = button?.className.split(/\s+/) ?? [];
    expect(classes).toEqual(expect.arrayContaining(['whitespace-normal', 'max-w-full', 'h-auto']));
    for (const fixed of ['whitespace-nowrap', 'h-9', 'max-sm:h-11']) {
      expect(classes).not.toContain(fixed);
    }
  });
});

describe('a block that is gone', () => {
  /** What was added to the window and the document and not taken away, by its name. */
  function listeners() {
    const held = new Set<string>();
    const ids = new Map<unknown, number>();
    for (const [n, target] of [window, document].entries()) {
      const nameOf = (type: string, fn: unknown, options: unknown) => {
        if (!ids.has(fn)) ids.set(fn, ids.size);
        const capture =
          typeof options === 'object' ? (options as EventListenerOptions)?.capture : options;
        return `${n ? 'document' : 'window'} ${type} ${ids.get(fn)} ${Boolean(capture)}`;
      };
      const { addEventListener, removeEventListener } = target;
      vi.spyOn(target, 'addEventListener').mockImplementation((type, fn, options) => {
        held.add(nameOf(type, fn, options));
        addEventListener.call(target, type, fn, options);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((type, fn, options) => {
        held.delete(nameOf(type, fn, options));
        removeEventListener.call(target, type, fn, options);
      });
    }
    return () => [...held];
  }

  /** How many timeouts and intervals set from now on are still to come. */
  function timers() {
    const running = new Set<unknown>();
    const { setTimeout: later, setInterval: every, clearTimeout: drop } = globalThis;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      const id: unknown = later(() => {
        running.delete(id);
        fn();
      }, ms);
      running.add(id);
      return id;
    }) as typeof setTimeout);
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
      const id: unknown = every(fn, ms);
      running.add(id);
      return id;
    }) as typeof setInterval);
    for (const name of ['clearTimeout', 'clearInterval'] as const) {
      vi.spyOn(globalThis, name).mockImplementation((id) => {
        running.delete(id);
        drop(id);
      });
    }
    return () => running.size;
  }

  const opened: [string, () => Promise<unknown>][] = [
    [
      'the timeline with an open editor and a list of people',
      async () => {
        await openTimeline([comment('c1', 1, { mine: true })]);
        await choose('c1', 'Edit');
        await write(editor(), 'x @be');
        expect(all('[role="option"]')).toHaveLength(1);
      },
    ],
    [
      'the timeline with the question before a delete',
      async () => {
        await openTimeline([comment('c1', 1, { mine: true })]);
        await choose('c1', 'Delete');
        expect(q('[data-slot="timeline-delete-dialog"]')).not.toBeNull();
      },
    ],
    [
      'the detail with its delete on the way',
      async () => {
        await show(recordRuntime({ removeRecord: () => never() }), 'detail', detail);
        await press(q('[data-slot="detail-delete"]'));
        await press(q('[data-slot="detail-delete-confirm"]'));
        expect(q('[data-slot="detail-delete-dialog"]')).not.toBeNull();
      },
    ],
    [
      'the calendar with "Move to…" open',
      async () => {
        await openCalendar(never);
        await askMove();
        expect(q('[data-slot="calendar-move-dialog"]')).not.toBeNull();
      },
    ],
    [
      'the print button with a file on the way',
      async () => {
        const rt = printRuntime();
        await show(rt.runtime, 'print.button', printNode().settings);
        await press(q('[data-slot="print-button-block"] button'));
        await settle();
        expect(q('[role="dialog"]')).not.toBeNull();
      },
    ],
  ];

  it.each(opened)('%s: no timer and no listener stays', async (_name, open) => {
    // Once before: what a library adds once for the whole page is there already.
    await open();
    view.unmount();
    await settle();
    view = mount();
    const held = listeners();
    const running = timers();
    await open();
    view.unmount();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(held()).toEqual([]);
    expect(running()).toBe(0);
    view = mount();
  });
});
