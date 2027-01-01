// Accessibility scans of the workflow editor on `flows` (e2e/README.md), in the default language and
// in the test language (scan.ts): the list under a refused publish, a tree of three levels, and the
// drawers of a schedule, an approval and an AI step. They are seen by a second administrator, whom
// the test makes: that role reads deals under a condition, so publishing a workflow which reads
// every deal is refused. The tree is also seen at the width of a phone. Beside them the pages of
// whoever approves and watches: an approval with the question before "Reject", a decided one with
// comments, Settings, Workflows with the dialog of a secret, and the drawer of a failed run.
import { expect, type Page, test } from '@playwright/test';
import { newId } from '../../packages/db/src/id';
import { api, call, signIn, unique } from '../helpers';
import { goTo } from '../journey';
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
  forgetSecret,
  newMember,
  openBuilder,
  openSection,
  readSecret,
  runOf,
  STAGE,
  slot,
  workflow,
} from '../workflows';
import { scanBoth } from './scan';

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
test.use({ viewport: DESKTOP });

// Begun before the browser starts, which takes as long.
let ws: Promise<Flows>;
/** What the test writes into the workspace: nothing of it may come after `restore`. */
let ready: Promise<unknown> | undefined;
/** The second administrator. */
let person: { id: string; email: string } | undefined;
test.beforeEach(() => {
  ws = flows();
  // Said by the test, which waits for it.
  ws.catch(() => {});
});
test.afterEach(async () => {
  await ready?.catch(() => {});
  const { id } = person ?? {};
  person = undefined;
  ready = undefined;
  await (await ws).restore(id ? [id] : []);
});

/** An administrator's role that reads only the deals the person owns, and no amount of a deal. */
async function limitedRole({ ok }: Flows, id: string): Promise<DraftObject> {
  const { layers } = (await ok('builder.draftGet')) as Body;
  const admin = layers
    .flatMap((l: Body) => l.doc.objects)
    .find((o: DraftObject) => o.id === ADMIN_ROLE);
  const own = {
    v: 1,
    root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
  };
  const rules = { ...admin.body.rules, [DEAL]: { ...admin.body.rules[DEAL] } };
  rules[DEAL].read = { allow: true, when: own };
  rules[DEAL].fields = { [AMOUNT]: 'hidden' };
  const name = unique('Second admin');
  return {
    id,
    kind: 'role',
    key: `x_${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_')}`,
    body: { ...admin.body, name: { en: name }, rules },
  };
}

interface Scanned {
  tree: DraftObject;
  schedule: DraftObject;
  /** The ids of two steps of the tree. */
  approval: string;
  ai: string;
}

/** The two workflows of the scans: one with everything in its tree, one on a schedule. */
function workflows(asked: string): Scanned {
  const [first, approval, second, ai, wait, notify] = [
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
    newId(),
  ];
  const deal = unique('Deal won');
  const tree = workflow(deal, {
    trigger: {
      kind: 'record',
      typeId: DEAL,
      on: ['updated'],
      fields: [STAGE],
      when: { formula: `name = "${deal}"` },
    },
    runAs: { kind: 'role', roleId: ADMIN_ROLE },
    start: first,
    steps: [
      // biome-ignore lint/suspicious/noThenProperty: `then` is a member of the format
      { id: first, type: 'condition', when: { formula: 'stage = "won"' }, then: approval },
      {
        id: approval,
        type: 'approval',
        approvers: { users: [asked], roles: [ADMIN_ROLE], userFields: [{ formula: 'owner' }] },
        mode: 'all',
        title: { en: 'Approve {record}' },
        dueHours: 24,
        escalateTo: { roles: [ADMIN_ROLE] },
        approved: second,
        rejected: notify,
      },
      // A problem in the tree of the second administrator, who may not see this field.
      // biome-ignore lint/suspicious/noThenProperty: `then` is a member of the format
      { id: second, type: 'condition', when: { formula: 'ISBLANK(amount)' }, then: ai, else: wait },
      {
        id: ai,
        type: 'ai',
        instruction: { en: 'Which kind of customer is {{ name }}?' },
        output: { kind: 'choice', options: ['New', 'Known'] },
        saveAs: 'answer',
      },
      { id: wait, type: 'wait', hours: 24 },
      { id: notify, type: 'notify', to: { users: [asked] }, title: { en: '{record}' } },
    ],
  });
  const step = newId();
  const schedule = workflow(unique('Every week'), {
    trigger: {
      kind: 'schedule',
      every: 'week',
      weekday: 1,
      hour: 8,
      minute: 0,
      timeZone: 'Europe/Stockholm',
    },
    runAs: { kind: 'role', roleId: ADMIN_ROLE },
    start: step,
    steps: [{ id: step, type: 'wait', hours: 1 }],
  });
  return { tree, schedule, approval, ai };
}

/**
 * What the pages of the runs show, published by the administrator: a button that asks both
 * administrators, one that fails at once, and a workflow an incoming call starts. That one runs as
 * `roleId`, the role of the person who looks: nobody is given the secret of an address whose
 * workflow may do more than they may.
 */
function running(
  asked: string[],
  roleId: string,
): Record<'asks' | 'fails' | 'incoming', DraftObject> {
  const [approval, breaks, checks] = [newId(), newId(), newId()];
  const asks = workflow(unique('Discount'), {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    start: approval,
    steps: [
      {
        id: approval,
        type: 'approval',
        approvers: { users: asked },
        mode: 'all',
        title: { en: 'Approve the discount' },
        dueHours: 24,
      },
    ],
  });
  const fails = workflow(unique('Margin'), {
    trigger: { kind: 'button' },
    runAs: { kind: 'trigger' },
    // One step: until the seed is worked off, every step waits its turn anew.
    start: breaks,
    steps: [{ id: breaks, type: 'condition', when: { formula: '1 / 0 = 1' } }],
  });
  const incoming = workflow(unique('Called'), {
    trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
    runAs: { kind: 'role', roleId },
    start: checks,
    steps: [{ id: checks, type: 'condition', when: { formula: 'ISBLANK(input.title)' } }],
  });
  return { asks, fails, incoming };
}

interface Started {
  /** An approval nobody has decided. */
  open: string;
  /** One the first administrator has approved, with a comment. */
  half: string;
  /** The failed run, and its workflow. */
  run: string;
  fails: string;
}

/** Two runs that ask, one of them half approved, and one that fails: the worker is waited for once. */
async function start(at: Flows, asks: string, fails: string): Promise<Started> {
  const press = async (workflowId: string): Promise<string> =>
    (await at.ok('workflows.start', { workflowId, commandId: newId() })).runId;
  const [first, second, run] = await Promise.all([press(asks), press(asks), press(fails)]);
  const [half, open] = await Promise.all([
    approvalOf(at, first),
    approvalOf(at, second),
    runOf(at, fails, 'failed'),
  ]);
  const comment = 'Fine, the margin is still above twenty percent.';
  await at.ok('approvals.decide', { id: half, decision: 'approve', comment, commandId: newId() });
  return { open, half, run, fails };
}

/** By key: that need not wait until a drawer has slid in or out. */
const openStep = (page: Page, id: string) =>
  slot(slot(page, 'workflow-tree').locator(`[data-step="${id}"]`), 'step-open')
    .first()
    .press('Enter');

/** The list under a refused publish, and from its card the drawer of the schedule. */
async function fromTheRefusal(page: Page, scanned: Scanned): Promise<void> {
  await openSection(page, 'Workflows');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const refused = slot(page, 'refused-workflow');
  await refused.nth(1).waitFor();
  await expect(refused).toHaveCount(2);
  // The two that are refused and the three that are published.
  await expect(slot(page, 'workflow-row')).toHaveCount(5);
  await scanBoth(page, 'workflows, list with a refused publish');

  await refused
    .filter({ hasText: scanned.schedule.body.name.en })
    .getByRole('button', { name: 'Open the workflow' })
    .press('Enter');
  const drawer = drawerOf(page);
  await slot(page, 'workflow-edit-trigger').press('Enter');
  const next = slot(drawer, 'next-runs').getByRole('listitem');
  await next.nth(4).waitFor();
  await expect(next).toHaveCount(5);
  await scanBoth(page, 'workflows, drawer of a schedule');
}

/** From the list two steps of the tree, then all of it, also on a phone. */
async function fromTheList(page: Page, scanned: Scanned): Promise<void> {
  await openSection(page, 'Workflows');
  const name = `Actions for ${scanned.tree.body.name.en}`;
  await page.getByRole('button', { name }).press('Enter');
  await page.getByRole('menuitem', { name: 'Open' }).press('Enter');
  const drawer = drawerOf(page);
  const close = () => slot(drawer, 'drawer-cancel').press('Enter');
  await openStep(page, scanned.approval);
  await drawer.getByRole('button', { name: 'Remove Ines Falk' }).waitFor();
  await scanBoth(page, 'workflows, drawer of an approval');
  await close();
  await openStep(page, scanned.ai);
  const option = drawer.getByRole('textbox', { name: 'Option 2' });
  await option.waitFor();
  await expect(option).toHaveValue('Known');
  await scanBoth(page, 'workflows, drawer of an AI step');
  await close();
  await expect(drawer).toHaveCount(0);

  const steps = slot(page, 'workflow-tree');
  await slot(steps, 'step-issues').waitFor();
  await expect(steps.locator('[data-level="4"]')).toHaveCount(2);
  await scanBoth(page, 'workflows, tree of three levels');

  // On a phone the page does not scroll sideways, however deep the tree.
  await page.setViewportSize(PHONE);
  await expect(steps).toBeVisible();
  const sideways = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  await expect.poll(sideways).toBeLessThanOrEqual(0);
}

/** The approvals, the address with its secret and the failed run, in one window. */
async function fromTheRuns(page: Page, incoming: string, started: Promise<Started>): Promise<void> {
  // First what needs no run: a fresh stack's worker still works off what the seed left it.
  // A finding quotes the markup it is about: the browser is given dots in place of the secret.
  await page.route('**/api/rpc/workflowHooks/create', async (route) => {
    const asked = route.request();
    const answer = await api(FLOWS, new URL(asked.url()).pathname, {
      method: 'POST',
      headers: await asked.allHeaders(),
      body: asked.postData(),
    });
    const body = await answer.json();
    body.json.secret = `whsec_${'.'.repeat(body.json.secret.length - 'whsec_'.length)}`;
    await route.fulfill({ status: answer.status, json: body });
  });
  const address = `/settings/workflows?addresses=${incoming}`;
  await page.goto(`http://${FLOWS}${address}`, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'New address' }).press('Enter');
  const secret = page.getByRole('dialog', { name: 'Copy the secret now' });
  // Looked at without an `expect` first: one that fails would write down what the field holds.
  if (!/^whsec_\.{43}$/.test((await readSecret(page)).secret)) {
    await forgetSecret(page);
    throw new Error('the dialog holds a secret where the scan expects dots');
  }
  await expect(secret.getByLabel('Secret', { exact: true })).toHaveValue(/^whsec_\.{43}$/);
  await scanBoth(page, 'settings of the workflows, the dialog of a secret');
  await secret.getByRole('button', { name: 'I have copied it' }).press('Enter');
  await expect(secret).toHaveCount(0);

  const { open, half, run, fails } = await started;
  const comment = 'Agreed. Next time ask before the offer is sent.';
  const own = { id: half, decision: 'approve', comment, commandId: newId() };
  expect((await call(page, FLOWS, 'approvals.decide', own)).data).toEqual({ state: 'approved' });

  await goTo(page, `/approvals/${open}`);
  await page.getByRole('button', { name: 'Reject' }).press('Enter');
  const question = page.getByRole('dialog', { name: 'Reject this approval?' });
  await question.waitFor();
  await scanBoth(page, 'an approval, the question before rejecting');
  await question.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(question).toHaveCount(0);

  await goTo(page, `/approvals/${half}`);
  await page.getByText(comment, { exact: true }).waitFor();
  await expect(page.locator('[data-person]')).toHaveCount(2);
  await scanBoth(page, 'an approval, decided with comments');

  await goTo(page, `/settings/workflows/runs?workflow=${fails}&run=${run}`);
  const drawer = slot(page, 'run-drawer');
  await drawer.getByRole('button', { name: 'Try again' }).waitFor();
  await expect(drawer.locator('[data-error="invalid_formula"]')).toHaveCount(2);
  await scanBoth(page, 'runs, the drawer of a failed run');
}

test('the editor and the pages of the runs: every state of the workflows a person meets', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const roleId = newId();
  person = newMember(roleId);
  const { id } = person;
  const published = ws.then(async (at) => {
    const [asked, admin] = await Promise.all([at.userId('viewer@flows.test'), at.userId(ADMIN)]);
    const { asks, fails, incoming } = running([admin, id], roleId);
    await at.add([await limitedRole(at, roleId), asks, fails, incoming]);
    await at.publish();
    return { at, asked, asks: asks.id, fails: fails.id, incoming: incoming.id };
  });
  const made = published.then(async ({ at, asked }) => {
    const both = workflows(asked);
    await at.add([both.tree, both.schedule]);
    return both;
  });
  const started = published.then(({ at, asks, fails }) => start(at, asks, fails));
  ready = Promise.allSettled([made, started]);
  // The sign-in itself asks for nothing that depends on the role.
  await signIn(page, person.email, FLOWS);
  await openBuilder(page, made);
  const scanned = await made;
  await page.getByRole('navigation', { name: 'Sections' }).waitFor();
  // A second window of the same person beside the first: a scan mostly waits. (A second tab of one
  // window would draw no frame while the first is in front.) It is opened once the first has its
  // code, because a fresh server compiles that code when it is first asked for.
  const storageState = await page.context().storageState();
  const second = await browser.newContext({ viewport: DESKTOP, storageState });
  const inSecond = async () => {
    const other = await second.newPage();
    await openBuilder(other, made);
    await fromTheRefusal(other, scanned);
  };
  // The third window is for the pages outside the builder.
  const third = await browser.newContext({ viewport: DESKTOP, storageState });
  const { incoming } = await published;
  const inThird = async () => fromTheRuns(await third.newPage(), incoming, started);
  try {
    await Promise.all([fromTheList(page, scanned), inSecond(), inThird()]);
  } finally {
    await Promise.all([second.close(), third.close()]);
  }
});
