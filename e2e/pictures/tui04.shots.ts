// The pictures of the workflows (track TUI04), every screen at desktop and phone width, written as
// JPEG into `autobuild/archive/TUI04/reports/TUI04-screens/` for the owner's page. The names are `SHOTS` of
// autobuild/archive/TUI04/steps/tui04-checks.mjs. The workspace is `flows`, renamed to a company, with data that
// reads like real work; it is made anew by the reset before every run, so nothing is put back.
// The secret of an address never reaches the page: the browser is given dots in its place.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Browser, type BrowserContext, expect, type Page, test } from '@playwright/test';
import { newId } from '../../packages/db/src/id';
import { literal, psql } from '../../tools/db/lib.mjs';
import { api, call, signIn } from '../helpers';
import {
  ADMIN,
  ADMIN_ROLE,
  AMOUNT,
  approvalOf,
  type Body,
  DEAL,
  type DraftObject,
  drawerOf,
  FLOWS,
  type Flows,
  flows,
  NAME,
  newMember,
  openSection,
  runOf,
  STAGE,
  slot,
  workflow,
} from '../workflows';
import { SIZES, type Size, still } from './pictures';

const OUT = join(import.meta.dirname, '../../autobuild/archive/TUI04/reports/TUI04-screens');
const HOST = 'https://hooks.northwind.example.com';
const BOTH: Size[] = ['desktop', 'phone'];

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

let ws: Flows;
let context: BrowserContext;
let page: Page;
/** What the runs and approvals of the later pictures are made of. */
const made: Record<string, string> = {};

/** A window of the given person, with the addresses of incoming calls shown under a company's host. */
async function windowOf(browser: Browser, email: string) {
  const one = await browser.newContext({ viewport: SIZES.desktop, deviceScaleFactor: 2 });
  await one.route('**/api/rpc/workflowHooks/{list,create}', async (route) => {
    const asked = route.request();
    const answer = await api(FLOWS, new URL(asked.url()).pathname, {
      method: 'POST',
      headers: await asked.allHeaders(),
      body: asked.postData(),
    });
    const body = await answer.json();
    const shown = (url: string) => url.replace(/^https?:\/\/[^/]+/, HOST);
    if (body.json.items) for (const hook of body.json.items) hook.url = shown(hook.url);
    if (body.json.url) body.json.url = shown(body.json.url);
    // Covered before the dialog is drawn.
    if (body.json.secret) body.json.secret = `whsec_${'•'.repeat(43)}`;
    await route.fulfill({ status: answer.status, json: body });
  });
  const tab = await one.newPage();
  await signIn(tab, email, FLOWS);
  return { context: one, page: tab };
}

test.beforeAll(async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const rename = `update auth."user" set name = 'Sara Khalil' where email = ${literal(ADMIN)}`;
  psql(
    [rename, `update platform.tenants set name = 'Northwind Traders' where subdomain = 'flows'`],
    { db: 'erp_e2e' },
  );
  ws = await flows();
  ({ context, page } = await windowOf(browser, ADMIN));
});

test.afterAll(async () => {
  await context?.close();
});

/** Takes `<name>-<size>.jpg` at both widths; `prepare` brings the part that is meant into sight. */
async function shot(name: string, prepare?: () => Promise<unknown>, at: Page = page) {
  for (const size of BOTH) {
    await at.setViewportSize(SIZES[size]);
    await at.mouse.move(0, 0);
    await prepare?.();
    await still(at);
    await at.screenshot({
      type: 'jpeg',
      quality: 65,
      scale: 'css',
      path: join(OUT, `${name}-${size}.jpg`),
    });
    const sideways = await at.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect.soft(sideways, `${name} ${size} scrolls sideways`).toBeLessThanOrEqual(0);
  }
  await at.setViewportSize(SIZES.desktop);
}

async function go(path: string, ready: string, at: Page = page) {
  await at.goto(`http://${FLOWS}${path}`);
  await expect(at.locator(ready).filter({ visible: true }).first()).toBeVisible();
  await at.waitForLoadState('networkidle');
}

async function builder(section = 'Workflows', at: Page = page) {
  await at.goto(`http://${FLOWS}/builder`);
  await openSection(at, section);
  await at.waitForLoadState('networkidle');
}

async function openWorkflow(name: string) {
  await builder();
  await page.getByRole('button', { name: `Actions for ${name}` }).press('Enter');
  await page.getByRole('menuitem', { name: 'Open' }).press('Enter');
  await slot(page, 'workflow-page').waitFor();
  await page.waitForLoadState('networkidle');
  await expect(slot(page, 'check-checking')).toHaveCount(0);
}

/** The drawer of a step of the tree that is open. */
async function stepDrawer(id: string) {
  await slot(slot(page, 'workflow-tree').locator(`[data-step="${id}"]`), 'step-open')
    .first()
    .press('Enter');
  await drawerOf(page).waitFor();
  await page.waitForLoadState('networkidle');
}

const closeDrawer = async () => {
  await slot(drawerOf(page), 'drawer-cancel').press('Enter');
  const discard = page.getByRole('button', { name: 'Discard changes' });
  await expect
    .poll(async () => (await discard.isVisible()) || (await drawerOf(page).count()) === 0)
    .toBe(true);
  if (await discard.isVisible()) await discard.click();
  await expect(drawerOf(page)).toHaveCount(0);
};

const intoView = (name: string) => () => slot(page, name).first().scrollIntoViewIfNeeded();
const top = (name: string) => () =>
  page
    .locator(name)
    .first()
    .evaluate((el) => el.scrollIntoView({ block: 'start' }));

test('nothing there yet, and a new workflow', async () => {
  await builder();
  await slot(page, 'workflows-empty').waitFor();
  await shot('workflows-empty');
  await page.getByRole('button', { name: 'New workflow' }).click();
  const form = slot(page, 'workflow-form');
  await form.getByRole('radio', { name: /^A field is changed/ }).press(' ');
  await form.getByLabel('Text in en').fill('Discount over 10 %');
  await form.getByLabel('Record type').selectOption(DEAL);
  await shot('workflow-new', () =>
    form.getByRole('radio', { name: /^A field is changed/ }).scrollIntoViewIfNeeded(),
  );
  await go('/approvals', '[role="tablist"]');
  await expect(page.getByText('Nothing waits for you.')).toBeVisible();
  await shot('approvals-empty');
});

test('the workflows of the pictures', async () => {
  const { ok, add, publish, userId } = ws;
  const [sales, admin] = await Promise.all([userId('sales@flows.test'), userId(ADMIN)]);
  const config = (await ok('config.resolved')).config;
  const task = config.recordTypes.find((t: Body) => t.key === 'task');
  const connectionId = newId();
  await ok('connections.create', {
    id: connectionId,
    key: 'x_billing',
    name: 'Billing system',
    connector: 'http',
    settings: { baseUrl: 'https://example.com', auth: 'none' },
  });
  const ids = Object.fromEntries(
    ['cond', 'approve', 'big', 'create', 'email', 'call', 'ai', 'wait', 'tell'].map((k) => [
      k,
      newId(),
    ]),
  ) as Record<string, string>;
  Object.assign(made, ids);
  const discount = workflow('Discount over 10 %', {
    trigger: { kind: 'record', typeId: DEAL, on: ['updated'], fields: [STAGE] },
    runAs: { kind: 'role', roleId: ADMIN_ROLE },
    start: ids.cond,
    steps: [
      {
        id: ids.cond,
        type: 'condition',
        when: { formula: 'stage = "won"' },
        // biome-ignore lint/suspicious/noThenProperty: `then` is a member of the format
        then: ids.approve,
        else: ids.wait,
      },
      {
        id: ids.approve,
        type: 'approval',
        approvers: { users: [sales], roles: [ADMIN_ROLE] },
        mode: 'any',
        title: { en: 'Approve the discount for {record}' },
        dueHours: 24,
        escalateTo: { roles: [ADMIN_ROLE] },
        approved: ids.create,
        rejected: ids.tell,
      },
      {
        id: ids.create,
        type: 'createRecord',
        typeId: task.id,
        values: { [task.fields.find((f: Body) => f.key === 'title').id]: { formula: 'name' } },
        next: ids.email,
      },
      {
        id: ids.email,
        type: 'email',
        to: [{ formula: '"accounts@northwind.example.com"' }],
        subject: { en: 'Discount approved for {{ name }}' },
        body: { en: 'The discount for {{ name }} was approved. Please send the new offer.' },
        next: ids.call,
      },
      {
        id: ids.call,
        type: 'callConnector',
        connectionId,
        operation: 'request',
        input: { method: { en: 'POST' }, path: { en: '/offers' } },
        outputs: [{ name: 'offer_number', pointer: '/number', type: 'text' }],
        saveAs: 'offer',
        next: ids.ai,
      },
      {
        id: ids.ai,
        type: 'ai',
        instruction: { en: 'Which kind of customer is {{ name }}?' },
        output: { kind: 'choice', options: ['New customer', 'Returning customer'] },
        saveAs: 'customer_kind',
      },
      { id: ids.wait, type: 'wait', hours: 48 },
      {
        id: ids.tell,
        type: 'notify',
        to: { users: [sales] },
        title: { en: 'The discount for {record} was rejected' },
      },
    ],
  });
  const weekStep = newId();
  const weekly = workflow('Weekly pipeline review', {
    trigger: {
      kind: 'schedule',
      every: 'week',
      weekday: 1,
      hour: 8,
      minute: 0,
      timeZone: 'Europe/Stockholm',
    },
    runAs: { kind: 'role', roleId: ADMIN_ROLE },
    start: weekStep,
    steps: [{ id: weekStep, type: 'wait', hours: 1 }],
  });
  const askStep = newId();
  const ask = workflow('Ask for a discount', {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: askStep,
    steps: [
      {
        id: askStep,
        type: 'approval',
        approvers: { users: [admin, sales] },
        mode: 'all',
        title: { en: 'Discount of 15 % for Northwind Traders' },
        dueHours: 24,
      },
    ],
  });
  const [first, second] = [newId(), newId()];
  const follow = workflow('Follow up a new offer', {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: first,
    steps: [
      {
        id: first,
        type: 'condition',
        when: { formula: '1 = 1' },
        // biome-ignore lint/suspicious/noThenProperty: `then` is a member of the format
        then: second,
      },
      { id: second, type: 'condition', when: { formula: '2 > 1' } },
    ],
  });
  const marginStep = newId();
  const margin = workflow('Check the margin', {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: marginStep,
    steps: [{ id: marginStep, type: 'condition', when: { formula: '1 / 0 = 1' } }],
  });
  const calledStep = newId();
  const called = workflow('Lead from the website', {
    trigger: { kind: 'webhook', inputs: [{ name: 'company', type: 'text' }] },
    runAs: { kind: 'role', roleId: ADMIN_ROLE },
    start: calledStep,
    steps: [{ id: calledStep, type: 'condition', when: { formula: 'ISBLANK(input.company)' } }],
  });
  // A key may not end with the underscore that the sign "%" leaves.
  discount.key = discount.key.replace(/_+$/, '');
  await add([discount, weekly, ask, follow, margin, called]);
  Object.assign(made, {
    ask: ask.id,
    follow: follow.id,
    margin: margin.id,
    called: called.id,
  });
  await publish();
});

test('the editor', async () => {
  await builder();
  await expect(slot(page, 'workflow-row')).toHaveCount(6);
  await shot('workflows-list');
  await openWorkflow('Weekly pipeline review');
  await slot(page, 'workflow-edit-trigger').press('Enter');
  await slot(drawerOf(page), 'next-runs').getByRole('listitem').nth(4).waitFor();
  await shot('workflow-schedule');
  await closeDrawer();

  await openWorkflow('Discount over 10 %');
  await shot('workflow-editor', () => page.locator('h2').first().scrollIntoViewIfNeeded());
  await shot('workflow-tree-lanes', top('[data-slot="workflow-tree"]'));
  await slot(page, 'workflow-edit-rights').press('Enter');
  await drawerOf(page).getByRole('combobox').first().waitFor();
  await shot('workflow-rights');
  await closeDrawer();

  await stepDrawer(made.cond as string);
  const only = drawerOf(page).getByLabel('Only when', { exact: true });
  await only.fill('stag = "won"');
  await drawerOf(page).getByText('is not a field', { exact: false }).first().waitFor();
  await shot('step-condition-error');
  await closeDrawer();
  for (const [name, id] of [
    ['step-create-record', made.create],
    ['step-email', made.email],
    ['step-approval', made.approve],
    ['step-connected-system', made.call],
    ['step-ai', made.ai],
  ] as const) {
    await stepDrawer(id as string);
    await shot(name);
    await closeDrawer();
  }
});

test('a button of a page', async () => {
  await builder('Pages');
  await slot(page, 'page-list').getByRole('button', { name: 'Dashboard' }).click();
  await slot(page, 'add-block').getByRole('combobox').first().selectOption('button');
  await page.getByRole('button', { name: 'Add block' }).click();
  const panel = slot(page, 'block-panel');
  await panel.getByRole('textbox', { name: 'Text in en' }).fill('Ask for a discount');
  await panel.getByRole('button', { name: 'Add an action: On click' }).click();
  await panel.getByLabel('Action', { exact: true }).selectOption('runWorkflow');
  await panel.getByLabel('Workflow', { exact: true }).selectOption(made.ask as string);
  await page.waitForLoadState('networkidle');
  await shot('button-runs-workflow', () =>
    panel
      .getByLabel('Workflow', { exact: true })
      .evaluate((el) => el.scrollIntoView({ block: 'center' })),
  );
});

test('approvals', async () => {
  const { ok } = ws;
  const press = async (workflowId: string): Promise<string> =>
    (await ok('workflows.start', { workflowId, commandId: newId() })).runId;
  const open = await press(made.ask as string);
  const half = await press(made.ask as string);
  made.open = await approvalOf(ws, open);
  made.half = await approvalOf(ws, half);
  made.done = await press(made.follow as string);
  made.failed = await press(made.margin as string);
  await runOf(ws, made.follow as string, 'done');
  await runOf(ws, made.margin as string, 'failed');
  await go('/approvals', 'main table, main li');
  await shot('approvals-open');
  await go(`/approvals/${made.open}`, '[data-person]');
  await shot('approval');
  await page.getByRole('button', { name: 'Reject' }).click();
  await page.getByRole('dialog', { name: 'Reject this approval?' }).waitFor();
  await shot('approval-reject');
  await call(page, FLOWS, 'approvals.decide', {
    id: made.half,
    decision: 'approve',
    comment: 'Agreed. Next time ask before the offer is sent.',
    commandId: newId(),
  });
  await go(`/approvals/${made.half}`, '[data-person]');
  await shot('approval-decided');
});

test('Settings and the runs', async () => {
  await go('/settings/workflows', '[data-slot="workflow-usage"]');
  await shot('settings-workflows');
  await go(`/settings/workflows?addresses=${made.called}`, '[data-slot="addresses"]');
  await page.getByRole('button', { name: 'New address' }).click();
  const secret = page.getByRole('dialog', { name: 'Copy the secret now' });
  await secret.waitFor();
  await expect(secret.getByLabel('Secret', { exact: true })).toHaveValue(/^whsec_•{43}$/);
  await shot('address-secret-masked');
  await secret.getByRole('button', { name: 'I have copied it' }).click();
  await expect(secret).toHaveCount(0);
  await slot(page, 'url').first().waitFor();
  await shot('settings-workflows-addresses');
  await go('/settings/workflows/runs', '[data-run]');
  await shot('runs');
  for (const [name, id] of [
    ['run-done', made.done],
    ['run-failed', made.failed],
  ] as const) {
    await go(`/settings/workflows/runs?run=${id}`, '[data-slot="run-drawer"] ol');
    await shot(name);
  }
});

test('a refused publish', async ({ browser }) => {
  const { ok, add } = ws;
  const roleId = newId();
  const person = newMember(roleId);
  psql([`update auth."user" set name = 'Jonas Lind' where id = ${literal(person.id)}`], {
    db: 'erp_e2e',
  });
  const { layers } = (await ok('builder.draftGet')) as Body;
  const admin = layers
    .flatMap((l: Body) => l.doc.objects)
    .find((o: DraftObject) => o.id === ADMIN_ROLE);
  const rules = { ...admin.body.rules, [DEAL]: { ...admin.body.rules[DEAL] } };
  rules[DEAL].fields = { [AMOUNT]: 'hidden' };
  const role: DraftObject = {
    id: roleId,
    kind: 'role',
    key: 'x_sales_lead',
    body: { ...admin.body, name: { en: 'Sales lead' }, rules },
  };
  await add([role]);
  await ws.publish();
  const step = newId();
  await add([
    workflow('Tell the owner about a large deal', {
      trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
      runAs: { kind: 'role', roleId: ADMIN_ROLE },
      start: step,
      steps: [{ id: step, type: 'condition', when: { formula: 'ISBLANK(amount)' } }],
    }),
  ]);
  const other = await windowOf(browser, person.email);
  try {
    await builder('Workflows', other.page);
    await other.page.getByRole('button', { name: 'Publish', exact: true }).click();
    await slot(other.page, 'refused-workflow').first().waitFor();
    await shot(
      'publish-refused',
      () => slot(other.page, 'refused-workflow').first().scrollIntoViewIfNeeded(),
      other.page,
    );
  } finally {
    await other.context.close();
  }
});
