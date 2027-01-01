// The page of one workflow: what it shows, name and switch, the function that is off, and the
// drawer every form is in.
import { Button } from '@erp/ui';
import { act, createElement, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type BuilderContextValue, BuilderProvider } from '../../src/context.tsx';
import { EditorDrawer } from '../../src/workflow-editor/EditorDrawer.tsx';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';
import {
  ALL_FEATURES,
  button,
  DEAL,
  dialog,
  flow,
  focused,
  memorySource,
  ON_BUTTON,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  rowOf,
  SALES,
  STEP,
  STEP_2,
  settle,
  setWidth,
} from './helpers.tsx';
import { appears } from './wait.ts';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

async function open(options: Parameters<typeof openWorkflows>[0] = {}, key = 'a_deal') {
  const opened = await openWorkflows(options);
  view = opened.view;
  await press((await openMenu(opened.host, key))('Open'), 'Enter');
  return opened;
}

const slot = (name: string, root: ParentNode = document.body) =>
  root.querySelector<HTMLElement>(`[data-slot="${name}"]`);
/** Waits for the check: 400 ms after the page opened. */
const found = (name: string) =>
  vi.waitFor(
    async () => {
      await settle();
      expect(slot(name)).not.toBeNull();
    },
    { timeout: 10_000 },
  );
const nameBox = () =>
  dialog()?.querySelector<HTMLInputElement>('[data-slot="localized-row"] input');
const toggle = () => document.body.querySelector<HTMLElement>('[role="switch"]');

describe('the page of one workflow', () => {
  it('shows name, description, switch, the two cards and the place of the tree', async () => {
    const source = memorySource({
      workflows: [
        {
          id: ON_DEAL,
          key: 'a_deal',
          body: flow(
            'Tell sales',
            { kind: 'button', typeId: DEAL },
            { description: { en: 'Says hello' } },
          ),
        },
      ],
    });
    const { host } = await open({ source });
    const page = slot('workflow-page', host) as HTMLElement;
    expect(page.querySelector('h2')?.textContent).toBe('Tell sales');
    expect(focused().textContent).toBe('Tell sales');
    expect(slot('workflow-description')?.textContent).toBe('Says hello');
    expect(toggle()?.getAttribute('aria-checked')).toBe('false');
    expect(slot('workflow-starts')?.textContent).toContain('Button on Deal');
    expect(slot('workflow-rights')?.textContent).toContain('Sales');
    expect(slot('workflow-rights')?.textContent).toContain('exactly what this role may');
    // Staff, who have no `api.workflows`, are not told of a check their publishing does not make.
    expect(slot('workflow-rights')?.textContent).not.toContain('publish it');
    expect(slot('workflow-tree')?.textContent).toContain('0 steps');
    expect(slot('workflow-no-steps')?.textContent).toContain('cannot be published');
    await settle(600);
    // The check in the browser is loaded when it is first needed.
    await appears(() => (slot('check-checking') ? null : true), 'it is still checking');
    expect(slot('check-none')).toBeNull();
    expect(host.textContent).not.toContain('workflowEditor');
  });

  it('says the problems that belong to no step in words', async () => {
    const source = memorySource({
      workflows: [
        {
          id: ON_DEAL,
          key: 'a_deal',
          body: flow(
            'Bad',
            {
              kind: 'schedule',
              every: 'hour',
              minute: 0,
              timeZone: 'Europe/Stockholm',
            },
            { runAs: { kind: 'trigger' }, steps: [{ id: STEP, type: 'wait', hours: 1 }] },
          ),
        },
      ],
    });
    await open({ source });
    expect(slot('workflow-rights')?.textContent).toContain('The person who starts it');
    await found('workflow-issues');
    expect(slot('workflow-issues')?.textContent).toContain(
      'A schedule or an incoming call must run with the rights of a role.',
    );
    expect(slot('workflow-issues')?.textContent).toContain('No step is marked as the first one.');
    // A list of problems is drawn as one.
    expect(slot('workflow-issues')?.querySelector('ul')?.classList.contains('list-disc')).toBe(
      true,
    );
    expect(document.body.textContent).not.toContain('run_as_required');
  });

  it('shows a skeleton while it checks, says a failed check and checks again', async () => {
    let fail = true;
    const check = vi.fn(async () => {
      if (fail) throw new Error('server words');
      return { issues: [], features: [] };
    });
    await open({ check }, 'a_deal');
    expect(slot('check-checking')?.textContent).toBe('Checking for problems');
    expect(slot('workflow-rights')?.textContent).toContain('can publish it');
    await found('check-failed');
    expect(document.body.textContent).not.toContain('server words');
    fail = false;
    await press(button('Check again'), 'Enter');
    // The button is gone; the focus is not lost with it.
    expect(focused().textContent).toBe('Tell sales');
    await found('check-none');
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('switches on at once', async () => {
    const { source } = await open({}, 'c_button');
    await click(toggle());
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(source.live().find((w) => w.id === ON_BUTTON)?.body.enabled).toBe(true);
    expect(toggle()?.getAttribute('aria-checked')).toBe('true');
  });

  it('changes nothing in a read-only workspace', async () => {
    const { source } = await open({ stage: 'restricted' });
    await click(toggle());
    await click(slot('workflow-edit-name'));
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
    expect(toggle()?.getAttribute('aria-disabled')).toBe('true');
  });

  it('with the keyboard alone: open, change the name, back to its row', async () => {
    const { host, source } = await open();
    await press(slot('workflow-edit-name'), 'Enter');
    await setValue(nameBox(), 'Tell everyone');
    await press(slot('drawer-save'), 'Enter');
    expect(dialog()).toBeNull();
    expect(focused().dataset.slot).toBe('workflow-edit-name');
    expect(source.live().find((w) => w.id === ON_DEAL)?.body.name).toEqual({ en: 'Tell everyone' });
    await press(button('Back to the list'), 'Enter');
    expect(focused().getAttribute('aria-label')).toBe('Actions for Tell everyone');
    expect(rowOf(host, 'a_deal').textContent).toContain('Tell everyone');
  });

  it('says why a name cannot be saved, and keeps the drawer', async () => {
    const { source } = await open();
    await click(slot('workflow-edit-name'));
    await setValue(nameBox(), ' ');
    expect(dialog()?.textContent).toContain('Give it a name in English');
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBe('true');
    await click(slot('drawer-save'));
    expect(source.calls).toEqual([]);
    expect(dialog()).not.toBeNull();
  });

  it('keeps the drawer and what was typed when the server refuses, and says so there', async () => {
    const source = memorySource();
    await open({ source });
    await click(slot('workflow-edit-name'));
    await setValue(nameBox(), 'Kept');
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await click(slot('drawer-save'));
    await settle();
    expect(slot('workflow-refused', dialog() as HTMLElement)?.textContent).toBe(
      'You may not make this change.',
    );
    expect(nameBox()?.value).toBe('Kept');
    expect(document.body.textContent).not.toContain('server words');
  });

  it('asks before the workflow is removed and goes back to the list', async () => {
    const { host, source } = await open(
      { features: ['core', 'builder', 'workflows.core'] },
      'b_monday',
    );
    await found('feature-off');
    await click(slot('feature-off-workflow'));
    await press(button('Remove', dialog() as HTMLElement), 'Enter');
    expect(source.calls.map((c) => c[0]?.op)).toEqual(['remove']);
    expect(slot('workflow-page', host)).toBeNull();
    expect(focused().getAttribute('aria-label')).toBe('Actions for Check deal');
  });

  it('gives the focus back when the workflow is not removed: cancelled, or refused', async () => {
    const source = memorySource();
    await open({ source, features: ['core', 'builder', 'workflows.core'] }, 'b_monday');
    await found('feature-off');
    await press(slot('feature-off-workflow'), 'Enter');
    await press(button('Cancel', dialog() as HTMLElement), 'Enter');
    expect(dialog()).toBeNull();
    expect(focused().dataset.slot).toBe('feature-off-workflow');
    await press(slot('feature-off-workflow'), 'Enter');
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await press(button('Remove', dialog() as HTMLElement), 'Enter');
    expect(dialog()).toBeNull();
    expect(slot('workflow-refused')).not.toBeNull();
    expect(focused().dataset.slot).toBe('feature-off-workflow');
  });

  it('says in the drawer that a function is off when the check answers after it opened', async () => {
    const { source } = await open(
      {
        check: async () => ({ issues: [], features: ['workflows.schedule'] }),
      },
      'b_monday',
    );
    await click(slot('workflow-edit-name'));
    await setValue(nameBox(), 'Typed');
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBeNull();
    await found('feature-off');
    const save = slot('drawer-save') as HTMLElement;
    expect(save.getAttribute('aria-disabled')).toBe('true');
    const why = document.getElementById(save.getAttribute('aria-describedby') ?? '');
    expect(why?.textContent).toContain('Nothing in this workflow can be saved');
    expect(nameBox()?.value).toBe('Typed');
    await click(save);
    expect(source.calls).toEqual([]);
  });

  it('says what a description needs when its English text is taken away', async () => {
    const source = memorySource({
      workflows: [
        {
          id: ON_DEAL,
          key: 'a_deal',
          body: flow('Two', { kind: 'button' }, { description: { en: 'Hello', de: 'Hallo' } }),
        },
      ],
    });
    await open({ source });
    await click(slot('workflow-edit-name'));
    const rows = dialog()?.querySelectorAll<HTMLInputElement>('[data-slot="localized-row"] input');
    expect([...(rows ?? [])].map((r) => r.value)).toEqual(['Two', 'Hello', 'Hallo']);
    await setValue(rows?.[1], '');
    expect(dialog()?.textContent).toContain('A description needs an English text');
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBe('true');
  });

  it('has nothing that cannot wrap at 390 px', async () => {
    setWidth(390);
    const { host } = await open();
    const page = slot('workflow-page', host) as HTMLElement;
    expect(page.className).toContain('min-w-0');
    expect(page.querySelector('table')).toBeNull();
    for (const card of ['workflow-starts', 'workflow-rights', 'workflow-tree']) {
      expect(slot(card)?.className).toContain('break-words');
    }
  });
});

describe('a function that is off', () => {
  const approvals = (steps: number) => [
    {
      id: ON_DEAL,
      key: 'a_deal',
      body: flow(
        'Asks',
        { kind: 'button' },
        {
          enabled: true,
          start: STEP,
          steps: [
            {
              id: STEP,
              type: 'approval' as const,
              title: { en: 'Ok?' },
              approvers: { roles: [SALES] },
              mode: 'any',
              ...(steps === 2 ? { approved: STEP_2 } : {}),
            } as never,
            ...(steps === 2
              ? [
                  {
                    id: STEP_2,
                    type: 'approval' as const,
                    title: { en: 'Sure?' },
                    approvers: { roles: [SALES] },
                    mode: 'any',
                  } as never,
                ]
              : []),
          ],
        },
      ),
    },
  ];
  const without = (key: string) => ALL_FEATURES.filter((f) => f !== key);

  it.each([1, 2])('%i step needs it: locked, and one operation removes all', async (steps) => {
    const source = memorySource({ workflows: approvals(steps) });
    await open({ source, features: without('workflows.approvals') });
    await found('feature-off');
    const note = slot('feature-off') as HTMLElement;
    expect(note.textContent).toContain('Switched off for this workspace: approvals');
    expect(note.textContent).toContain(`takes ${steps} step`);
    await click(toggle());
    await click(slot('workflow-edit-name'));
    expect(source.calls).toEqual([]);
    expect(dialog()).toBeNull();
    await click(slot('feature-off-steps'));
    await settle();
    expect(source.calls).toHaveLength(1);
    expect(source.calls[0]).toHaveLength(1);
    expect(source.live()[0]?.body.steps).toEqual([]);
    expect(source.live()[0]?.body.start).toBeUndefined();
    expect(slot('feature-off')).toBeNull();
    expect(toggle()?.getAttribute('aria-disabled')).toBeNull();
  });

  it('the trigger needs it: only removing the workflow is offered', async () => {
    const source = memorySource();
    await open({ source, features: without('workflows.schedule') }, 'b_monday');
    await found('feature-off');
    expect(slot('feature-off')?.textContent).toContain('running on a schedule');
    // The function's name is never cut off at the end of a line.
    expect(slot('alert-title', slot('feature-off') as HTMLElement)?.style.display).toBe('block');
    expect(slot('feature-off-steps')).toBeNull();
    await click(slot('feature-off-workflow'));
    await press(button('Remove', dialog() as HTMLElement), 'Enter');
    expect(source.calls.map((c) => c.map((o) => o.op))).toEqual([['remove']]);
  });
});

describe('EditorDrawer', () => {
  interface Props {
    dirty?: boolean;
    onSave?: () => Promise<boolean>;
    canSave?: boolean;
  }

  async function drawer({ dirty = false, onSave = async () => true, canSave = true }: Props = {}) {
    const closed = vi.fn();
    function Page() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <Button type="button" onClick={() => setOpen(true)}>
            Open it
          </Button>
          <EditorDrawer
            open={open}
            title="A drawer"
            dirty={dirty}
            canSave={canSave}
            cannotSaveReason="Not yet"
            onSave={onSave}
            onClose={() => {
              closed();
              setOpen(false);
            }}
          >
            <input aria-label="field" />
          </EditorDrawer>
        </>
      );
    }
    view = mount();
    const value = { store: { refusedCode: null, error: null, refused: [] } };
    await view.render(
      createElement(
        BuilderProvider,
        { value: value as unknown as BuilderContextValue },
        createElement(Page),
      ),
    );
    await press(button('Open it'), 'Enter');
    return closed;
  }

  const WAYS: [string, () => Promise<void>][] = [
    ['Cancel', () => press(slot('drawer-cancel'), 'Enter')],
    ['the close button', () => press(button('Close'), 'Enter')],
    ['Escape', () => press(focused(), 'Escape')],
    [
      'a click outside',
      async () => {
        await settle();
        const overlay = slot('sheet-overlay') as HTMLElement;
        await act(async () => {
          overlay.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
          overlay.click();
        });
        await settle();
      },
    ],
  ];

  // By the sheet's own slot others know a drawer: the way back of the focus from a page, and the scan
  // of where windows stand (`e2e/a11y/scan.ts`).
  it('is a sheet like every other', async () => {
    await drawer();
    expect(dialog()?.getAttribute('data-slot')).toBe('sheet-content');
    expect(dialog()?.contains(slot('editor-drawer'))).toBe(true);
  });

  it.each(WAYS)('%s closes a clean drawer and gives the focus back', async (_n, leave) => {
    const closed = await drawer();
    await leave();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(focused().textContent).toBe('Open it');
  });

  it.each(WAYS)('%s with changes asks first', async (_n, leave) => {
    const closed = await drawer({ dirty: true });
    await leave();
    expect(closed).not.toHaveBeenCalled();
    expect(slot('drawer-discard')).not.toBeNull();
    await press(button('Keep editing'), 'Enter');
    expect(slot('drawer-discard')).toBeNull();
    expect(slot('editor-drawer')).not.toBeNull();
    await leave();
    await press(button('Discard changes'), 'Enter');
    expect(closed).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(focused().textContent).toBe('Open it');
  });

  it.each(WAYS)('%s does nothing while it saves', async (_n, leave) => {
    let done: (ok: boolean) => void = () => undefined;
    const onSave = vi.fn(() => new Promise<boolean>((r) => (done = r)));
    const closed = await drawer({ dirty: true, onSave });
    await press(slot('drawer-save'), 'Enter');
    await press(slot('drawer-save'), 'Enter');
    expect(onSave).toHaveBeenCalledTimes(1);
    await leave();
    expect(closed).not.toHaveBeenCalled();
    expect(slot('drawer-discard')).toBeNull();
    await act(async () => done(true));
    await settle();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(focused().textContent).toBe('Open it');
  });

  it('stays after a refused save, with what was typed', async () => {
    const closed = await drawer({ dirty: true, onSave: async () => false });
    await setValue(dialog()?.querySelector('[aria-label="field"]'), 'typed');
    await press(slot('drawer-save'), 'Enter');
    expect(closed).not.toHaveBeenCalled();
    expect(dialog()?.querySelector<HTMLInputElement>('[aria-label="field"]')?.value).toBe('typed');
  });

  it('says why it cannot be saved and ignores Save', async () => {
    const onSave = vi.fn(async () => true);
    await drawer({ canSave: false, onSave });
    const save = slot('drawer-save') as HTMLElement;
    expect(save.getAttribute('aria-disabled')).toBe('true');
    const why = document.getElementById(save.getAttribute('aria-describedby') ?? '');
    expect(why?.textContent).toBe('Not yet');
    await press(save, 'Enter');
    expect(onSave).not.toHaveBeenCalled();
  });
});
