// An administrator builds a workflow in the browser, on `flows` (e2e/README.md): it starts when the
// stage of a deal changes, its condition is written wrong first, both of its paths have steps, one
// of them asks a person, and one is moved. A button of a page runs a second workflow. One publish
// brings both; the workspace is then put back as it was.
import { expect, test } from '@playwright/test';
import { newId } from '../packages/db/src/id';
import { signIn, unique } from './helpers';
import {
  ADMIN,
  type Body,
  DEAL,
  drawerOf,
  FLOWS,
  type Flows,
  flows,
  openSection,
  STAGE,
  slot,
  workflow,
} from './workflows';

// Begun before the browser starts, which takes as long.
let ws: Promise<Flows>;
test.beforeEach(() => {
  ws = flows();
  // Said by the test, which waits for it.
  ws.catch(() => {});
});
test.afterEach(async () => {
  await (await ws).restore();
});

test('a workflow with a condition, two paths and an approval, and a button that runs another', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { ok, objects, add, open, userId } = await ws;
  const name = unique('Won');
  // What the button runs is not the point here, so it is written through the API.
  const wait = newId();
  const button = workflow(unique('Press'), {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: wait,
    steps: [{ id: wait, type: 'wait', hours: 1 }],
  });
  const [sales] = await Promise.all([
    userId('sales@flows.test'),
    add([button]),
    signIn(page, ADMIN, FLOWS),
  ]);
  await page.goto(`http://${FLOWS}/builder`, { waitUntil: 'commit' });
  await openSection(page, 'Workflows');

  // --- A new workflow: when the stage of a deal is changed.
  await page.getByRole('button', { name: 'New workflow' }).press('Enter');
  const form = slot(page, 'workflow-form');
  await form.getByRole('radio', { name: /^A field is changed/ }).press(' ');
  await form.getByLabel('Text in en').fill(name);
  await form.getByLabel('Record type').selectOption(DEAL);
  await form.getByRole('button', { name: 'Add', exact: true }).press('Enter');
  await form.getByLabel('Fields to watch').selectOption(STAGE);
  await form.getByRole('button', { name: 'Create workflow' }).press('Enter');
  const tree = slot(page, 'workflow-tree');
  const drawer = drawerOf(page);
  // By key: that need not wait until the drawer or a menu has slid in. What stands behind an open
  // drawer has no role, so the next step waits until it is closed. And `waitFor` sees a thing at
  // once, where `expect` looks ever less often.
  const save = () => slot(drawer, 'drawer-save').press('Enter');
  /** Adds a step at a place, which opens its form. */
  const addStep = async (place: string, type: string) => {
    await tree.getByRole('button', { name: place, exact: true }).press('Enter');
    await page.getByRole('menuitem', { name: type, exact: true }).press('Enter');
  };

  // --- It starts only for a deal of this test.
  await slot(page, 'workflow-edit-trigger').press('Enter');
  await drawer.getByLabel('Only when (optional)').fill(`name = "${name}"`);
  await save();

  // --- A condition: the names come into sight in the drawer; a mistake is said at its place, and
  // is mended.
  await addStep('Add step at the start', 'Condition');
  const only = drawer.getByLabel('Only when', { exact: true });
  await only.fill('sta');
  const option = drawer.getByRole('listbox').getByRole('option').first();
  await expect(option).toHaveText(/^Stage/);
  await expect(option).toBeInViewport({ ratio: 1 });
  await only.fill('stag = "won"');
  const problem = '"stag" is not a field, relation or variable you can use here.';
  await drawer.getByText(problem).first().waitFor();
  await expect(only).toHaveAccessibleDescription(new RegExp(problem));
  await expect(only).toHaveAttribute('aria-invalid', 'true');
  await only.fill('stage = "won"');
  await save();

  // --- Each path has a step; one asks a person.
  await addStep('Add step after Condition, in If true', 'Ask for approval');
  const person = drawer.getByRole('combobox', { name: 'Ask: find a person' });
  await person.fill('Tom');
  await page.getByRole('option', { name: 'Tomas Berg' }).waitFor();
  await person.press('Enter');
  await expect(drawer.getByRole('button', { name: 'Remove Tomas Berg' })).toBeVisible();
  await save();
  for (const place of ['Condition', 'Wait']) {
    await addStep(`Add step after ${place}, in Otherwise`, 'Wait');
    await slot(drawer, 'drawer-cancel').press('Enter');
  }

  // --- The second wait goes before the first. The page says so, and finds nothing wrong any more.
  await tree.getByRole('button', { name: 'Actions for Wait (2)' }).press('Enter');
  await page.getByRole('menuitem', { name: 'Move up' }).press('Enter');
  await slot(page, 'tree-status').getByText('Wait (2) was moved up.').waitFor();
  await page.getByRole('switch', { name: 'On' }).click();
  await expect(page.getByRole('switch', { name: 'On' })).toBeChecked();
  await expect(slot(tree, 'step-issues')).toHaveCount(0);

  // --- A button of a page runs the other workflow.
  await openSection(page, 'Pages');
  await slot(page, 'page-list').getByRole('button', { name: 'Dashboard' }).click();
  await slot(page, 'add-block').getByRole('combobox').first().selectOption('button');
  await page.getByRole('button', { name: 'Add block' }).click();
  const panel = slot(page, 'block-panel');
  await panel.getByRole('button', { name: 'Add an action: On click' }).click();
  await panel.getByLabel('Action', { exact: true }).selectOption('runWorkflow');
  await panel.getByLabel('Workflow', { exact: true }).selectOption(button.id);
  /** What is stored of the new workflow, and what the click of the button does. */
  const stored = async () => {
    const all = await objects();
    const click = /"click":(\{[^{}]*\})/.exec(
      JSON.stringify(all.find((o) => o.key === 'dashboard')?.body ?? null),
    )?.[1];
    return {
      made: all.find((o) => o.kind === 'workflow' && o.body?.name.en === name),
      click: click ? JSON.parse(click) : undefined,
    };
  };
  const runs = { do: 'runWorkflow', workflowId: button.id };

  // --- One publish brings both, exactly as they were built.
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await slot(page, 'draft-state').getByText('No unpublished changes').waitFor();
  expect(await open()).toBe(false);
  const { made, click } = await stored();
  expect(click).toEqual(runs);
  /** The ids of the steps of a type; `''` where there is none, which no step has. */
  const idOf = (type: string, nth = 0): string => {
    const ids = made?.body.steps.filter((s: Body) => s.type === type).map((s: Body) => s.id);
    return ids?.sort()[nth] ?? '';
  };
  const [condition, approval] = [idOf('condition'), idOf('approval')];
  // An id holds the time it was made: the wait added last stands first.
  const [first, second] = [idOf('wait', 1), idOf('wait', 0)];
  expect(made?.body).toEqual({
    name: { en: name },
    enabled: true,
    trigger: {
      kind: 'record',
      typeId: DEAL,
      on: ['updated'],
      fields: [STAGE],
      when: { formula: `name = "${name}"` },
    },
    runAs: { kind: 'trigger' },
    start: condition,
    steps: expect.any(Array),
  });
  const steps = new Map(made?.body.steps.map((s: { id: string }) => [s.id, s]));
  expect(Object.fromEntries(steps)).toEqual({
    [condition]: {
      id: condition,
      type: 'condition',
      when: { formula: 'stage = "won"' },
      // biome-ignore lint/suspicious/noThenProperty: `then` is a member of the format
      then: approval,
      else: first,
    },
    [approval]: {
      id: approval,
      type: 'approval',
      approvers: { users: [sales] },
      mode: 'any',
      title: { en: 'Please approve {record}' },
    },
    [first]: { id: first, type: 'wait', hours: 24, next: second },
    [second]: { id: second, type: 'wait', hours: 24 },
  });
  const { items } = await ok('workflows.list');
  expect(items.find((w: { id: string }) => w.id === made?.id)).toMatchObject({ enabled: true });
  expect(items.find((w: { id: string }) => w.id === button.id)).toMatchObject({ enabled: true });
});
