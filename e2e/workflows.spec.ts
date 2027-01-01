// An administrator builds a workflow in the browser, on `flows` (e2e/README.md): it starts when the
// stage of a deal changes, its condition is written wrong first, both of its paths have steps, one
// of them asks a person, and one is moved. A button of a page runs a second workflow. One publish
// brings both. Then they run: a deal is won, the button is pressed on its page, a colleague sees the
// number and approves, and the administrator reads the runs. Last, a signed call to a new address
// starts a third workflow. The workspace is then put back as it was.
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { newId } from '../packages/db/src/id';
import { SIGNATURE_HEADER, signWebhookBody } from '../packages/server/src/workflows/hook-signature';
import { api, call, openSettings, settingsNames, signIn, unique } from './helpers';
import {
  ADMIN,
  ADMIN_ROLE,
  approvalOf,
  type Body,
  byWorker,
  DEAL,
  drawerOf,
  FLOWS,
  type Flows,
  flows,
  forgetSecret,
  NAME,
  openSection,
  pageHolds,
  readSecret,
  runOf,
  STAGE,
  slot,
  workflow,
} from './workflows';

const SALES = 'sales@flows.test';

// Begun before the browser starts, which takes as long.
let ws: Promise<Flows>;
/** The window of the colleague. */
let beside: BrowserContext | undefined;
test.beforeEach(() => {
  ws = flows();
  // Said by the test, which waits for it.
  ws.catch(() => {});
});
test.afterEach(async ({ page }) => {
  try {
    await forgetSecret(page);
    await beside?.close();
  } finally {
    // Also when the browser itself has failed: the next test finds the workspace as this one did.
    beside = undefined;
    await (await ws).restore();
  }
});

/** The colleague sees the number, opens what waits and approves; what is not theirs is not there. */
async function colleagueApproves(
  page: Page,
  { title, open, others }: { title: string; open: number; others: Promise<string> },
): Promise<void> {
  // The number is the shell's: read aloud after the name of the entry, and drawn beside it.
  const said = (n: number) => `Approvals ${n} ${n === 1 ? 'approval' : 'approvals'} waiting`;
  const entry = (name: string) => page.getByRole('link', { name, exact: true });
  await page.goto(`http://${FLOWS}/`, { waitUntil: 'commit' });
  await entry(said(open + 1)).waitFor();
  await expect(slot(entry(said(open + 1)), 'nav-badge')).toHaveText(String(open + 1));
  await entry(said(open + 1)).click();
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
  const comment = 'Fine with me.';
  await page.getByLabel('Comment (optional)').fill(comment);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByText('You approved it.').waitFor();
  await entry(open === 0 ? 'Approvals' : said(open)).waitFor();
  await page.getByRole('tab', { name: 'Decided' }).click();
  await page.getByRole('link', { name: title }).click();
  // The decision that is kept, beside the comment: the note above is only what the page said.
  await page.getByText(comment, { exact: true }).waitFor();
  await expect(page.locator('[data-person]')).toHaveText([/ \(you\)Approved · .*Fine with me\.$/]);

  const notThere = page.getByRole('heading', { level: 1, name: 'Page not found' });
  await page.goto(`http://${FLOWS}/approvals/${await others}`, { waitUntil: 'commit' });
  await notThere.waitFor();
  // An entry with a lock has its name too: there is neither.
  expect(await settingsNames(page, FLOWS)).not.toContain('Workflows');
  await page.goto(`http://${FLOWS}/settings/workflows`, { waitUntil: 'commit' });
  await notThere.waitFor();
}

test('a workflow is built, runs, is approved and read; a button and a signed call run two more', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const at = await ws;
  const { ok, objects, add, open, userId } = at;
  const name = unique('Won');
  // What the button and the call run is not the point here, so it is written through the API. The
  // button asks somebody else than the colleague.
  const [asks, checks] = [newId(), newId()];
  const button = workflow(unique('Press'), {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: asks,
    steps: [
      {
        id: asks,
        type: 'approval',
        approvers: { roles: [ADMIN_ROLE] },
        mode: 'any',
        title: { en: 'Pressed' },
      },
    ],
  });
  const incoming = workflow(unique('Called'), {
    trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
    runAs: { kind: 'role', roleId: ADMIN_ROLE },
    start: checks,
    steps: [{ id: checks, type: 'condition', when: { formula: 'input.title = "From the site"' } }],
  });
  const logged: string[] = [];
  page.on('console', (message) => logged.push(message.text()));
  beside = await browser.newContext();
  const colleague = await beside.newPage();
  const openOf = async (): Promise<number> =>
    (await call(colleague, FLOWS, 'me.get')).data.approvals.open;
  const [sales, deal, waiting] = await Promise.all([
    userId(SALES),
    ok('records.create', { typeId: DEAL, values: { [NAME]: name, [STAGE]: 'lead' } }),
    signIn(colleague, SALES, FLOWS).then(openOf),
    add([button, incoming]),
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
  await panel.getByRole('textbox', { name: 'Text in en' }).fill('Ask for a discount');
  await panel.getByRole('button', { name: 'Add an action: On click' }).click();
  await panel.getByLabel('Action', { exact: true }).selectOption('runWorkflow');
  await panel.getByLabel('Workflow', { exact: true }).selectOption(button.id);
  /** What is stored of the new workflow, and what the click of the button does. */
  const stored = async () => {
    const all = await objects();
    const dashboard = all.find((o) => o.key === 'dashboard');
    const click = /"click":(\{[^{}]*\})/.exec(JSON.stringify(dashboard?.body ?? null))?.[1];
    return {
      dashboard: dashboard?.id,
      made: all.find((o) => o.kind === 'workflow' && o.body?.name.en === name),
      click: click ? JSON.parse(click) : undefined,
    };
  };
  const runs = { do: 'runWorkflow', workflowId: button.id };

  // --- One publish brings both, exactly as they were built.
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await slot(page, 'draft-state').getByText('No unpublished changes').waitFor();
  expect(await open()).toBe(false);
  const { made, click, dashboard } = await stored();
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

  // --- The deal is won. While the worker brings the approval, the button is pressed on its page.
  const won = made?.id ?? '';
  await ok('records.update', {
    typeId: DEAL,
    id: deal.id,
    expectedVersion: deal.version,
    values: { [STAGE]: 'won' },
  });
  const asked = byWorker('the colleague has one approval more', async () =>
    (await openOf()) === waiting + 1 ? true : undefined,
  );
  const pressed = async () => {
    await page.goto(`http://${FLOWS}/p/${dashboard}`, { waitUntil: 'commit' });
    await page.getByRole('button', { name: 'Ask for a discount', exact: true }).click();
    await page.getByText('Workflow started', { exact: true }).waitFor();
    const [run] = (await ok('workflows.runs', { workflowId: button.id })).items;
    return approvalOf(at, run.id);
  };
  const press = pressed();
  await Promise.all([
    asked.then(() =>
      colleagueApproves(colleague, {
        title: `Please approve ${name}`,
        open: waiting,
        others: press,
      }),
    ),
    press,
  ]);

  // --- Settings, Workflows: a run in 7 days, and what it did.
  await runOf(at, won, 'done');
  await openSettings(page, FLOWS, 'Workflows');
  await page.getByRole('link', { name: `Runs in 7 days: 1, ${name}` }).click();
  const rows = page.locator('[data-run]');
  await rows.getByText(name, { exact: true }).first().waitFor();
  await expect(rows).toHaveCount(1);
  await expect(slot(rows, 'started-by')).toHaveText(`A change to a record · ${ADMIN} (you)`);
  await rows.getByRole('button', { name: `Open the run of ${name}` }).press('Enter');
  const run = slot(page, 'run-drawer');
  await run.getByRole('list', { name: 'Steps' }).waitFor();
  // In the order they ran, and none of the other lane.
  await expect(run.getByRole('list', { name: 'Steps' }).getByRole('listitem')).toHaveText([
    /^Condition.*Done.*Took the path “If true”\.$/,
    /^Ask for approval.*Done.*Approved\.$/,
  ]);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).press('Enter');
  await expect(run).toHaveCount(0);

  // --- The run of the button, started by whoever pressed it.
  await slot(page, 'workflow-filter').selectOption(button.id);
  await expect(slot(rows, 'started-by')).toHaveText(`A button · ${ADMIN} (you)`);
  await expect(rows.locator('[data-status]')).toHaveText('Waiting');

  // --- A new address: its secret is read once, and a call signed with it starts the third.
  await page.getByRole('link', { name: 'All workflows' }).click();
  const actions = `Actions for ${incoming.body.name.en}`;
  await page.getByRole('button', { name: actions }).press('Enter');
  await page.getByRole('menuitem', { name: 'Addresses' }).press('Enter');
  await page.getByRole('button', { name: 'New address' }).press('Enter');
  const { address, secret } = await readSecret(page);
  const shown = await pageHolds(page, secret);
  await page.getByRole('button', { name: 'I have copied it' }).press('Enter');
  await page.locator('[data-secret-dialog]').waitFor({ state: 'detached' });
  // Only yes or no is compared, so no message can hold it.
  expect(shown, 'the open dialog shows the secret').toBe(true);
  expect(await pageHolds(page, secret), 'the page still holds the secret').toBe(false);
  expect(
    logged.some((line) => line.includes(secret)),
    'the console holds the secret',
  ).toBe(false);
  await slot(page, 'url').getByText(address, { exact: true }).waitFor();
  const body = JSON.stringify({ title: 'From the site' });
  const signedWith = (key: string) =>
    api(FLOWS, new URL(address).pathname, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [SIGNATURE_HEADER]: signWebhookBody(key, body, new Date()),
      },
      body,
    });
  // The same call signed with something else is refused, and starts nothing.
  expect((await signedWith(`${secret}x`)).status).toBe(404);
  const answer = await signedWith(secret);
  expect(answer.status).toBe(202);
  const { runId } = await answer.json();
  expect(await runOf(at, incoming.id, 'done')).toMatchObject({ id: runId, triggerKind: 'webhook' });
  expect((await ok('workflows.runs', { workflowId: incoming.id })).items).toHaveLength(1);
});
