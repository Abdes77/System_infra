// `@erp/ui/page-parts` (TBLK1S04): the frame, each of its states and the drawer show the texts they
// are given and no word of their own. How they behave (focus, closing, saving, retrying) is tested
// with the catalog of the client in apps/client/test/settings-parts.test.tsx.
import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FormDrawer,
  type FormDrawerProps,
  type FormDrawerTexts,
  PageFrame,
  type PageFrameTexts,
  type PageState,
  PageStateView,
  SELECT_CLASS,
  usePhone,
  useReturnFocus,
} from '../src/components/page-parts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FRAME: PageFrameTexts = { loading: '[loading]', loadFailed: '[failed]', tryAgain: '[again]' };
const DRAWER: FormDrawerTexts = {
  close: '[close]',
  cancel: '[cancel]',
  save: '[save]',
  saving: '[saving]',
  leaveTitle: '[leave title]',
  leaveText: '[leave text]',
  leaveKeep: '[keep]',
  leaveLeave: '[leave]',
};

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

/** Lets the focus moves run, which the dialog primitives put off by a timer. */
async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function render(node: ReactNode) {
  await act(async () => root.render(node));
  await settle();
}

/** Every text a person sees or hears in it: the text nodes, and the attributes that hold words. */
function words(within: Element | null): string[] {
  if (!within) throw new Error('nothing is drawn');
  const found: string[] = [];
  const read = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) found.push(node.textContent);
    if (node instanceof Element) {
      for (const name of [
        'aria-label',
        'aria-description',
        'aria-roledescription',
        'aria-valuetext',
        'title',
        'alt',
        'placeholder',
      ]) {
        const value = node.getAttribute(name);
        if (value) found.push(value);
      }
    }
    for (const child of node.childNodes) read(child);
  };
  read(within);
  return found;
}

const drawer = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const question = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');

async function click(name: string, within: ParentNode = document) {
  const found = [...within.querySelectorAll('button')].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  found.focus();
  await act(async () => found.click());
  await settle();
}

describe('PageFrame', () => {
  const frame = (state?: PageState) => (
    <PageFrame
      title="[title]"
      help="[help]"
      action={<button type="button">[action]</button>}
      texts={FRAME}
      {...(state === undefined ? {} : { state })}
    >
      [content]
    </PageFrame>
  );
  const HEAD = ['[title]', '[help]', '[action]'];
  const onRetry = () => {};

  it.each<[string, PageState | undefined, string[]]>([
    ['without a state', undefined, ['[content]']],
    ['ready', { kind: 'ready' }, ['[content]']],
    ['loading', { kind: 'loading' }, ['[loading]']],
    ['failed', { kind: 'error', onRetry }, ['[failed]', '[again]']],
    [
      'failed, in the words of the page',
      { kind: 'error', onRetry, text: '[why]' },
      ['[why]', '[again]'],
    ],
    ['empty', { kind: 'empty', text: '[empty]', action: '[first]' }, ['[empty]', '[first]']],
  ])('%s: shows its head and the given texts only', async (_, state, below) => {
    await render(frame(state));
    expect(words(host)).toEqual([...HEAD, ...below]);
  });

  it('says that it loads again while the pressed button stays', async () => {
    await render(frame({ kind: 'error', onRetry }));
    await click('[again]');
    await render(frame({ kind: 'loading' }));
    expect(words(host)).toEqual([...HEAD, '[failed]', '[again]', '[loading]']);
    expect(document.activeElement?.textContent).toBe('[again]');
  });

  it('is only its title when nothing else is given', async () => {
    await render(<PageFrame title="[title]" texts={FRAME} />);
    expect(words(host)).toEqual(['[title]']);
  });

  it('has its states for one list of a page, too', async () => {
    await render(<PageStateView state={{ kind: 'loading' }} texts={FRAME} />);
    expect(words(host)).toEqual(['[loading]']);
    await render(
      <PageStateView state={{ kind: 'ready' }} texts={FRAME}>
        [list]
      </PageStateView>,
    );
    expect(words(host)).toEqual(['[list]']);
  });
});

describe('FormDrawer', () => {
  const onSubmit = vi.fn();
  const onClose = vi.fn();
  const draw = (props: Partial<FormDrawerProps> = {}) =>
    render(
      <FormDrawer
        open
        title="[title]"
        texts={DRAWER}
        dirty={false}
        saving={false}
        onSubmit={onSubmit}
        onClose={onClose}
        {...props}
      >
        [fields]
      </FormDrawer>,
    );

  it.each<[string, Partial<FormDrawerProps>, string[]]>([
    ['open', {}, ['[title]', '[fields]', '[cancel]', '[save]', '[close]']],
    ['saving', { saving: true }, ['[title]', '[fields]', '[cancel]', '[saving]', '[close]']],
    [
      'with everything a page can say',
      { description: '[about]', problem: '[refused]', saveLabel: '[add]' },
      ['[title]', '[about]', '[fields]', '[refused]', '[cancel]', '[add]', '[close]'],
    ],
    [
      'not to be saved',
      { canSave: false, cannotSaveReason: '[reason]' },
      ['[title]', '[fields]', '[reason]', '[cancel]', '[save]', '[close]'],
    ],
    [
      'without a save button',
      { canSave: false, cannotSaveReason: '[reason]', noSave: true },
      ['[title]', '[fields]', '[reason]', '[cancel]', '[close]'],
    ],
    [
      'with a word of its own for closing',
      { cancelLabel: '[done]', noSave: true },
      ['[title]', '[fields]', '[done]', '[close]'],
    ],
  ])('%s: shows the given texts only', async (_, props, expected) => {
    await draw(props);
    expect(words(drawer())).toEqual(expected);
    expect(question()).toBeNull();
  });

  it('asks in the given texts before typed text is lost', async () => {
    onClose.mockReset();
    await draw({ dirty: true });
    await click('[cancel]');
    expect(words(question())).toEqual([
      '[leave title]',
      '[leave text]',
      '[keep]',
      '[leave]',
      '[close]',
    ]);
    await click('[keep]');
    expect(question()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await click('[cancel]');
    await click('[leave]');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks in the words of the page when it has its own question', async () => {
    onClose.mockReset();
    const leave = { title: '[sure]', text: '[shown once]', keep: '[stay]', leave: '[go]' };
    await draw({ dirty: true, leave });
    await click('[cancel]');
    expect(words(question())).toEqual(['[sure]', '[shown once]', '[stay]', '[go]', '[close]']);
    await click('[stay]');
    expect(question()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    await click('[cancel]');
    await click('[go]');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('gives the focus to what the page names when what opened it is gone', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      const [row, setRow] = useState(true);
      return (
        <>
          <button type="button">[beside]</button>
          {row ? (
            <button type="button" onClick={() => setOpen(true)}>
              [open]
            </button>
          ) : null}
          <FormDrawer
            open={open}
            title="[title]"
            texts={DRAWER}
            dirty={false}
            saving={false}
            onSubmit={onSubmit}
            onClose={() => {
              setRow(false);
              setOpen(false);
            }}
            focusElsewhere={() => host.querySelector('button')}
          >
            <input />
          </FormDrawer>
        </>
      );
    }
    await render(<Page />);
    await click('[open]');
    await click('[cancel]');
    expect(drawer()).toBeNull();
    expect(document.activeElement?.textContent).toBe('[beside]');
  });

  it('gives the focus back to what opened it', async () => {
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            [open]
          </button>
          <FormDrawer
            open={open}
            title="[title]"
            texts={DRAWER}
            dirty={false}
            saving={false}
            onSubmit={onSubmit}
            onClose={() => setOpen(false)}
          >
            <input />
          </FormDrawer>
        </>
      );
    }
    await render(<Page />);
    await click('[open]');
    expect(document.activeElement).toBe(drawer()?.querySelector('input'));
    await click('[cancel]');
    expect(drawer()).toBeNull();
    expect(document.activeElement?.textContent).toBe('[open]');
  });
});

describe('the small parts', () => {
  it('gives the focus back to what had it, and keeps the primitive from moving it', async () => {
    let focus: ReturnType<typeof useReturnFocus> | undefined;
    function Opened() {
      focus = useReturnFocus();
      return <input />;
    }
    await render(
      <>
        <button type="button">[opener]</button>
        <Opened />
      </>,
    );
    const opener = host.querySelector('button');
    opener?.focus();
    focus?.onOpenAutoFocus();
    host.querySelector('input')?.focus();
    const closing = new Event('close', { cancelable: true });
    focus?.onCloseAutoFocus(closing);
    expect(closing.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(opener);
  });

  it('follows the width of the screen, and lets go of it at the end', async () => {
    const media = Object.assign(new EventTarget(), { matches: false });
    const asked = vi
      .spyOn(window, 'matchMedia')
      .mockReturnValue(media as unknown as MediaQueryList);
    const added = vi.spyOn(media, 'addEventListener');
    const removed = vi.spyOn(media, 'removeEventListener');
    const Row = () => (usePhone() ? '[card]' : '[row]');
    await render(<Row />);
    expect(asked).toHaveBeenCalledWith('(max-width: 639px)');
    expect(words(host)).toEqual(['[row]']);
    media.matches = true;
    await act(async () => media.dispatchEvent(new Event('change')));
    expect(words(host)).toEqual(['[card]']);
    await render(null);
    // It listens anew at each drawing: every listener it added is taken away again.
    expect(added).toHaveBeenCalled();
    expect(removed.mock.calls).toEqual(added.mock.calls);
  });

  it('draws a select by its logical sides', () => {
    expect(SELECT_CLASS).toContain('border-input');
    expect(SELECT_CLASS).not.toMatch(/(^|\s)(\S+:)?(m|p)[lr]-|left|right/);
  });
});
