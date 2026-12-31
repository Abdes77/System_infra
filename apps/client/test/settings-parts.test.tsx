// The shared parts of the settings pages (TUI06S01a): the form drawer (each way of closing while
// clean, dirty and saving; the focus; submitting once), the page frame with its states, and what
// is read from a refused call. The catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { Button, Dialog, DialogContent, DialogTitle, Input } from '@erp/ui';
import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/api', () => ({
  errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
}));

import { FormDrawer, type FormDrawerProps } from '../src/views/settings/parts/FormDrawer';
import { PageFrame, type PageState } from '../src/views/settings/parts/PageFrame';
import { conflictReason, issuesOf } from '../src/views/settings/parts/problem';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});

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
});

/** Lets the focus moves run, which the dialog primitives put off by a timer. */
async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

async function render(node: ReactNode) {
  await act(async () => root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>));
  await settle();
}

const drawer = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const question = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');

function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}

async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}

/** Escape where the focus is. */
async function pressEscape() {
  await act(async () => {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  await settle();
}

/**
 * A click on the page behind the drawer or dialog, as a browser does it: the press takes the focus
 * from the field, then the click follows.
 */
async function clickOutside() {
  const overlay = document.querySelector<HTMLElement>('[data-slot="sheet-overlay"]');
  if (!overlay) throw new Error('no overlay');
  await act(async () => {
    overlay.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }),
    );
    (document.activeElement as HTMLElement | null)?.blur();
    overlay.click();
  });
  await settle();
}

/**
 * Enter in a field, as a browser does it: a key nobody stopped presses the form's first submit
 * button (HTML, "implicit submission"), which happy-dom leaves out.
 */
async function enter(field: HTMLInputElement) {
  await act(async () => {
    const go = field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
    const submit = field.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (go && submit && !submit.disabled) submit.click();
  });
  await settle();
}

const onSubmit = vi.fn();
const onClose = vi.fn();

function Page(props: Partial<FormDrawerProps>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open it</Button>
      <FormDrawer
        open={open}
        title="Add a company"
        dirty={false}
        saving={false}
        onSubmit={onSubmit}
        onClose={() => {
          onClose();
          setOpen(false);
        }}
        {...props}
      >
        {props.children ?? <Input aria-label="Name" />}
      </FormDrawer>
    </>
  );
}

async function openPage(props: Partial<FormDrawerProps> = {}) {
  onSubmit.mockReset();
  onClose.mockReset();
  await render(<Page {...props} />);
  await click(button('Open it'));
  expect(drawer()).not.toBeNull();
}

const field = () => drawer()?.querySelector('input') as HTMLInputElement;
const WAYS: [string, () => Promise<void>][] = [
  ['Cancel', () => click(button('Cancel', drawer()))],
  ['the cross', () => click(button('Close', drawer()))],
  ['Escape', pressEscape],
  ['a click outside', clickOutside],
];

describe('FormDrawer', () => {
  it('has its title, its description and the focus in the first field', async () => {
    await openPage({ description: 'Fields marked * are required.' });
    const labelled = document.getElementById(drawer()?.getAttribute('aria-labelledby') ?? '');
    expect(labelled?.textContent).toBe('Add a company');
    const described = document.getElementById(drawer()?.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('Fields marked * are required.');
    expect(document.activeElement).toBe(field());
    expect(field().form?.noValidate).toBe(true);
  });

  describe.each(WAYS)('closed by %s', (name, leave) => {
    it('closes at once while nothing was typed, and gives the focus back', async () => {
      await openPage();
      await leave();
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(question()).toBeNull();
      expect(drawer()).toBeNull();
      expect(document.activeElement).toBe(button('Open it'));
    });

    it('asks while something was typed; staying keeps it, leaving closes', async () => {
      await openPage({ dirty: true });
      field().value = 'Acme';
      await leave();
      expect(onClose).not.toHaveBeenCalled();
      expect(question()?.textContent).toContain('Leave without saving?');
      const names = [...(question()?.querySelectorAll('button') ?? [])].map((b) => b.textContent);
      expect(names.slice(0, 2)).toEqual(['Keep editing', 'Leave without saving']);
      expect(document.activeElement).toBe(button('Keep editing'));

      await click(button('Keep editing'));
      expect(question()).toBeNull();
      expect(onClose).not.toHaveBeenCalled();
      expect(field().value).toBe('Acme');
      const back = { Cancel: 'Cancel', 'the cross': 'Close' }[name];
      expect(document.activeElement).toBe(back ? button(back, drawer()) : field());

      await leave();
      await click(button('Leave without saving'));
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(question()).toBeNull();
      expect(drawer()).toBeNull();
      expect(document.activeElement).toBe(button('Open it'));
    });

    it('stays while it saves, without a question', async () => {
      await openPage({ dirty: true, saving: true });
      await leave();
      expect(onClose).not.toHaveBeenCalled();
      expect(question()).toBeNull();
      expect(drawer()).not.toBeNull();
    });
  });

  it('takes Escape at the question as "Keep editing"', async () => {
    await openPage({ dirty: true });
    await pressEscape();
    expect(question()).not.toBeNull();
    await pressEscape();
    expect(question()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field());
  });

  it('gives the focus back when the page takes the drawer away with the question open', async () => {
    function Mounted() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button onClick={() => setOpen(true)}>Open it</Button>
          {open ? (
            <FormDrawer
              open
              dirty
              saving={false}
              title="Add"
              onSubmit={onSubmit}
              onClose={() => setOpen(false)}
            >
              <Input aria-label="Name" />
            </FormDrawer>
          ) : null}
        </>
      );
    }
    await render(<Mounted />);
    await click(button('Open it'));
    await pressEscape();
    await click(button('Leave without saving'));
    expect(drawer()).toBeNull();
    expect(document.activeElement).toBe(button('Open it'));
  });

  it('does not open again with the question after the page closed it', async () => {
    const at = (open: boolean) => (
      <FormDrawer
        open={open}
        dirty
        saving={false}
        title="Add"
        onSubmit={onSubmit}
        onClose={onClose}
      >
        <Input aria-label="Name" />
      </FormDrawer>
    );
    await render(at(true));
    await pressEscape();
    expect(question()).not.toBeNull();
    await render(at(false));
    await render(at(true));
    expect(drawer()).not.toBeNull();
    expect(question()).toBeNull();
  });

  it('submits once by Enter in a field and once by the button', async () => {
    await openPage();
    await enter(field());
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await click(button('Save'));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not submit again while it saves, and keeps its buttons focusable', async () => {
    await openPage({ saving: true });
    await enter(field());
    const save = button('Saving…');
    await click(save);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(save.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    expect(button('Cancel').disabled).toBe(false);
    expect(document.activeElement).toBe(save);
  });

  it('says beside the button why it cannot be saved', async () => {
    await openPage({ canSave: false, cannotSaveReason: 'Choose a country first.' });
    const save = button('Save');
    expect(save.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    const reason = document.getElementById(save.getAttribute('aria-describedby') ?? '');
    expect(reason?.textContent).toBe('Choose a country first.');
    expect(reason?.parentElement).toBe(save.parentElement);
    await click(save);
    await enter(field());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('shows the refusal above the footer as an alert, and the text of its own button', async () => {
    await openPage({ problem: 'Someone else changed this.', saveLabel: 'Add' });
    const alert = drawer()?.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe('Someone else changed this.');
    const footer = drawer()?.querySelector('[data-slot="sheet-footer"]') as HTMLElement;
    expect(alert?.compareDocumentPosition(footer)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(drawer()?.querySelector('[data-slot="form-drawer-body"]')?.contains(footer)).toBe(false);
    expect(button('Add', footer).type).toBe('submit');
  });

  it('leaves the form of a dialog opened from a field alone', async () => {
    const inner = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    await openPage({
      children: (
        <Dialog open>
          <DialogContent showCloseButton={false} aria-describedby={undefined}>
            <DialogTitle>Inner</DialogTitle>
            <form onSubmit={inner}>
              <Button type="submit">Inner save</Button>
            </form>
          </DialogContent>
        </Dialog>
      ),
    });
    await click(button('Inner save'));
    expect(inner).toHaveBeenCalledTimes(1);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('PageFrame', () => {
  const frame = (state?: PageState) => (
    <PageFrame
      title="Company"
      help="The companies of this workspace."
      action={<Button>Add</Button>}
      {...(state === undefined ? {} : { state })}
    >
      <Button>In the table</Button>
    </PageFrame>
  );
  const text = () => host.textContent ?? '';

  it('has its head and its content', async () => {
    await render(frame());
    const section = host.querySelector('section');
    // A wide table scrolls in its own box: what stands in the page never widens the window.
    expect(section?.className).toContain('[contain:inline-size]');
    expect(host.querySelector('h1')?.textContent).toBe('Company');
    expect(section?.getAttribute('aria-labelledby')).toBe(host.querySelector('h1')?.id);
    expect(text()).toContain('The companies of this workspace.');
    expect(button('Add')).toBeDefined();
    expect(text()).toContain('In the table');
  });

  it('lets the title take the focus only where the page names it', async () => {
    await render(frame());
    const plain = host.querySelector('h1');
    expect([plain?.hasAttribute('tabindex'), plain?.hasAttribute('data-slot')]).toEqual([
      false,
      false,
    ]);
    await render(<PageFrame title="Company" titleSlot="company-title" />);
    const title = host.querySelector<HTMLElement>('[data-slot="company-title"]');
    expect(title?.textContent).toBe('Company');
    title?.focus();
    expect(document.activeElement).toBe(title);
  });

  it('says that it loads', async () => {
    await render(frame({ kind: 'loading' }));
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading…');
    expect(host.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(text()).not.toContain('In the table');
  });

  it('says what is empty, with its button', async () => {
    await render(
      frame({ kind: 'empty', text: 'No company yet.', action: <Button>Add your company</Button> }),
    );
    expect(text()).toContain('No company yet.');
    expect(button('Add your company')).toBeDefined();
    expect(text()).not.toContain('In the table');
  });

  it('shows an error with "Try again", which keeps the focus until the answer is there', async () => {
    const onRetry = vi.fn();
    const failed: PageState = { kind: 'error', onRetry };
    await render(frame(failed));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('This could not be loaded.');
    const again = button('Try again');
    await click(again);
    expect(onRetry).toHaveBeenCalledTimes(1);

    await render(frame({ kind: 'loading' }));
    expect(document.activeElement).toBe(again);
    expect(again.isConnected).toBe(true);
    expect(again.disabled).toBe(false);
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Loading…');
    await click(again);
    expect(onRetry).toHaveBeenCalledTimes(1);

    // It failed again: the same button works again.
    await render(frame(failed));
    expect(document.activeElement).toBe(again);
    await click(again);
    expect(onRetry).toHaveBeenCalledTimes(2);

    await render(frame({ kind: 'loading' }));
    await render(frame({ kind: 'ready' }));
    expect(text()).toContain('In the table');
    expect(text()).not.toContain('Try again');
    expect(document.activeElement).toBe(host.querySelector('[data-slot="page-state"]'));

    // A later load that nobody pressed for is an ordinary one.
    await render(frame({ kind: 'loading' }));
    expect(host.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
  });

  it('shows a later load as an ordinary one after a retry that failed too', async () => {
    const failed: PageState = { kind: 'error', onRetry: () => {} };
    await render(frame(failed));
    await click(button('Try again'));
    await render(frame({ kind: 'loading' }));
    await render(frame(failed));
    expect(document.activeElement).toBe(button('Try again'));

    // The page loads something else (another filter), without a press on "Try again".
    await render(frame({ kind: 'loading' }));
    expect(host.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('shows the words of the page for its error and leaves the focus where the person went', async () => {
    await render(frame({ kind: 'error', onRetry: () => {}, text: 'No answer.' }));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('No answer.');
    await click(button('Try again'));
    await render(frame({ kind: 'loading' }));
    button('Add').focus();
    await render(frame({ kind: 'ready' }));
    expect(document.activeElement).toBe(button('Add'));
  });
});

describe('a refused call', () => {
  it('gives the issues of a VALIDATION answer only', () => {
    const issues = [{ path: 'code', code: 'required', message: 'Required' }];
    expect(issuesOf({ code: 'VALIDATION', data: { issues } })).toEqual(issues);
    expect(issuesOf({ code: 'VALIDATION', data: { issues: [null, { path: 'x' }] } })).toEqual([]);
    expect(issuesOf({ code: 'VALIDATION' })).toEqual([]);
    expect(issuesOf({ code: 'CONFLICT', data: { issues } })).toEqual([]);
    expect(issuesOf(null)).toEqual([]);
  });

  it('gives the reason of a CONFLICT answer only', () => {
    expect(conflictReason({ code: 'CONFLICT', data: { reason: 'version' } })).toBe('version');
    expect(conflictReason({ code: 'CONFLICT', data: { reason: 3 } })).toBeUndefined();
    expect(conflictReason({ code: 'CONFLICT' })).toBeUndefined();
    expect(conflictReason({ code: 'FORBIDDEN', data: { reason: 'version' } })).toBeUndefined();
    expect(conflictReason(null)).toBeUndefined();
  });
});
