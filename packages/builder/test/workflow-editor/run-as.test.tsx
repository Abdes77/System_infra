// The form of whose rights a workflow runs with: the person or a role, and what is said of each.
import { treeIssues, type WorkflowBody, workflowBodySchema } from '@erp/workflow';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { byLabel, click, type Mounted, setValue } from '../forms/helpers.tsx';
import { CUSTOMERS } from './fixtures.ts';
import {
  dialog,
  flow,
  focused,
  id,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  SALES,
  settle,
  setWidth,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
  setWidth(1024);
});

const slot = (name: string, root: ParentNode = document.body) =>
  root.querySelector<HTMLElement>(`[data-slot="${name}"]`);
const drawer = () => slot('editor-drawer') as HTMLElement;
const radio = (value: string) =>
  drawer().querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`);
const role = () => byLabel(drawer(), 'Role') as HTMLSelectElement | null;

async function open(
  runAs: WorkflowBody['runAs'],
  trigger: WorkflowBody['trigger'] = { kind: 'button' },
  options: Parameters<typeof openWorkflows>[0] = {},
  without: string[] = [],
) {
  const source = memorySource({
    without,
    workflows: [{ id: ON_DEAL, key: 'a_deal', body: flow('Tell sales', trigger, { runAs }) }],
  });
  const opened = await openWorkflows({ source, ...options });
  view = opened.view;
  await press((await openMenu(opened.host, 'a_deal'))('Open'), 'Enter');
  await press(slot('workflow-edit-rights'), 'Enter');
  return source;
}

const save = () => press(slot('drawer-save'), 'Enter');
const stored = (source: ReturnType<typeof memorySource>) =>
  source.live().find((w) => w.id === ON_DEAL)?.body as WorkflowBody;

describe('whose rights', () => {
  const table: [string, WorkflowBody['runAs'], () => Promise<void>, WorkflowBody['runAs']][] = [
    [
      'from the person to a role',
      { kind: 'trigger' },
      async () => {
        await click(radio('role'));
        await setValue(role(), SALES);
      },
      { kind: 'role', roleId: SALES },
    ],
    [
      'from a role to the person',
      { kind: 'role', roleId: SALES },
      async () => click(radio('trigger')),
      { kind: 'trigger' },
    ],
  ];

  it.each(table)('%s', async (_name, from, type, expected) => {
    const source = await open(from);
    await type();
    await save();
    expect(source.calls).toHaveLength(1);
    expect(stored(source).runAs).toEqual(expected);
    expect(workflowBodySchema.safeParse(stored(source)).success).toBe(true);
    expect(treeIssues(stored(source))).toEqual([]);
    expect(focused().dataset.slot).toBe('workflow-edit-rights');
  });

  it('offers no role of the portal, which no run can act as; a stored one is said', async () => {
    await open({ kind: 'role', roleId: SALES });
    expect([...(role()?.options ?? [])].map((o) => o.value)).toEqual(['', SALES]);
    view?.unmount();
    document.body.innerHTML = '';
    await open({ kind: 'role', roleId: CUSTOMERS });
    expect(role()?.selectedOptions[0]?.textContent).toBe('A removed role');
    // The card behind the form says the same.
    expect(slot('workflow-rights')?.textContent).toContain('A removed role');
  });

  it.each<[WorkflowBody['runAs']]>([[{ kind: 'trigger' }], [{ kind: 'role', roleId: SALES }]])(
    'shows %o as stored and sends nothing untouched',
    async (runAs) => {
      const source = await open(runAs);
      expect(radio('trigger')?.checked).toBe(runAs.kind === 'trigger');
      expect(radio('role')?.checked).toBe(runAs.kind === 'role');
      expect(role()?.value).toBe(runAs.kind === 'role' ? SALES : undefined);
      await save();
      expect(dialog()).toBeNull();
      expect(source.calls).toEqual([]);
    },
  );

  it.each<[WorkflowBody['runAs']]>([[{ kind: 'trigger' }], [{ kind: 'role', roleId: SALES }]])(
    'opens %o with the focus on what is chosen',
    async (runAs) => {
      await open(runAs);
      expect(focused()).toBe(radio(runAs.kind));
      expect(radio(runAs.kind)?.checked).toBe(true);
    },
  );

  it('is drawn as the other form drawers: white, an 18 px title, semibold labels, foot and body in line', async () => {
    await open({ kind: 'role', roleId: SALES });
    const sheet = drawer().closest('[role="dialog"]') as HTMLElement;
    const title = sheet.querySelector('[data-slot="sheet-title"]') as HTMLElement;
    const body = slot('drawer-body', sheet) as HTMLElement;
    const foot = body.nextElementSibling as HTMLElement;
    expect(foot.contains(slot('drawer-save', sheet))).toBe(true);
    expect([...sheet.classList]).toContain('bg-card');
    expect([...title.classList]).toEqual(expect.arrayContaining(['text-lg', 'font-bold']));
    expect([...body.classList]).toEqual(
      expect.arrayContaining(['p-6', '[&_[data-slot=label]]:font-semibold']),
    );
    expect([...foot.classList]).toContain('px-6');
  });

  it.each<[string, WorkflowBody['trigger']]>([
    ['a schedule', { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' }],
    ['an incoming call', { kind: 'webhook', inputs: [] }],
  ])('does not offer the person for %s', async (_name, trigger) => {
    const source = await open({ kind: 'trigger' }, trigger);
    expect(drawer().querySelector('input[type="radio"]')).toBeNull();
    expect(role()?.value).toBe('');
    await vi.waitFor(
      async () => {
        await settle();
        expect(drawer().textContent).toContain('must run with the rights of a role');
      },
      { timeout: 10_000 },
    );
    expect(role()?.getAttribute('aria-invalid')).toBe('true');
    await save();
    expect(source.calls).toEqual([]);
  });

  it('says that there is no role yet, and cannot be saved as one', async () => {
    const source = await open({ kind: 'trigger' }, { kind: 'button' }, {}, [SALES]);
    expect(slot('run-as-no-roles')).toBeNull();
    await click(radio('role'));
    expect(slot('run-as-no-roles')?.textContent).toBe(
      'There is no role yet. Make one in the section Roles.',
    );
    expect([...(role()?.options ?? [])].map((o) => o.value)).toEqual(['']);
    await save();
    expect(source.calls).toEqual([]);
    await click(radio('trigger'));
    expect(slot('run-as-no-roles')).toBeNull();
    await save();
    expect(dialog()).toBeNull();
    expect(source.calls).toEqual([]);
  });

  it('says so at once for a schedule, which needs a role', async () => {
    const source = await open(
      { kind: 'trigger' },
      { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' },
      {},
      [SALES],
    );
    expect(slot('run-as-no-roles')).not.toBeNull();
    expect(drawer().querySelector('input[type="radio"]')).toBeNull();
    await save();
    expect(source.calls).toEqual([]);
  });

  it('says a failed check in the drawer, marks nothing, and checks again', async () => {
    const issue = { path: 'runAs.roleId', code: 'missing_ref' };
    const check = vi.fn(async () => ({ issues: [issue], features: [] as string[] }));
    await open({ kind: 'role', roleId: id(99) }, { kind: 'button' }, { check });
    const says = (text: string) =>
      vi.waitFor(
        async () => {
          await settle();
          expect(drawer().textContent).toContain(text);
        },
        { timeout: 10_000 },
      );
    await says('Something it names no longer exists, or you may not see it.');
    check.mockRejectedValueOnce(new Error('server words'));
    await setValue(role(), SALES);
    await says('The check for problems did not work.');
    expect(role()?.getAttribute('aria-invalid')).toBeNull();
    expect(role()?.value).toBe(SALES);
    await press(slot('drawer-check-failed')?.querySelector('button'), 'Enter');
    expect(slot('drawer-check-failed')).toBeNull();
    await says('Something it names no longer exists, or you may not see it.');
  });

  it('a save of the rights leaves every other member as it was', async () => {
    const source = await open(
      { kind: 'trigger' },
      { kind: 'schedule', every: 'day', hour: 0, minute: 0, timeZone: 'Asia/Tokyo' },
    );
    const before = structuredClone(stored(source));
    await setValue(role(), SALES);
    await save();
    expect(stored(source)).toEqual({ ...before, runAs: { kind: 'role', roleId: SALES } });
  });

  it('never trades the role of a schedule for the person', async () => {
    const source = await open(
      { kind: 'role', roleId: SALES },
      { kind: 'schedule', every: 'hour', minute: 0, timeZone: 'UTC' },
    );
    await setValue(role(), '');
    expect(drawer().textContent).toContain('Choose a role.');
    await save();
    expect(source.calls).toEqual([]);
  });

  it('shows a role that is gone, says so there, and takes another', async () => {
    const source = await open({ kind: 'role', roleId: id(99) });
    expect(role()?.selectedOptions[0]?.textContent).toBe('A removed role');
    await vi.waitFor(
      async () => {
        await settle();
        expect(drawer().textContent).toContain(
          'Something it names no longer exists, or you may not see it.',
        );
      },
      { timeout: 10_000 },
    );
    await setValue(role(), SALES);
    await save();
    expect(stored(source).runAs).toEqual({ kind: 'role', roleId: SALES });
  });

  it('cannot be saved as a role that is not chosen', async () => {
    const source = await open({ kind: 'trigger' });
    await click(radio('role'));
    expect(drawer().textContent).toContain('Choose a role.');
    expect(slot('drawer-save')?.getAttribute('aria-disabled')).toBe('true');
    await save();
    expect(source.calls).toEqual([]);
  });

  it('says what each choice means, and the check on publishing to a member only', async () => {
    const check = vi.fn(async () => ({ issues: [], features: [] }));
    await open({ kind: 'trigger' }, { kind: 'button' }, { check });
    expect(drawer().textContent).toContain('exactly what that person may');
    expect(drawer().textContent).toContain('Only somebody who may do all of this can publish it');
    await click(radio('role'));
    expect(drawer().textContent).toContain('exactly what this role may');
  });

  it('says nothing of publishing to staff', async () => {
    await open({ kind: 'trigger' });
    expect(drawer().textContent).not.toContain('publish it');
  });

  it('asks before Cancel drops a change and keeps the form after a failed save', async () => {
    const source = await open({ kind: 'trigger' });
    await click(radio('role'));
    await setValue(role(), SALES);
    await press(slot('drawer-cancel'), 'Enter');
    expect(slot('drawer-discard')).not.toBeNull();
    await press(
      [...document.body.querySelectorAll('button')].find((b) => b.textContent === 'Keep editing'),
      'Enter',
    );
    source.refuse = Object.assign(new Error('server words'), { code: 'FORBIDDEN' });
    await save();
    expect(role()?.value).toBe(SALES);
    expect(slot('workflow-refused', drawer())?.textContent).toBe('You may not make this change.');
  });
});
