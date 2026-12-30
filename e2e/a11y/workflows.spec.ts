// Accessibility scans of the workflow editor on `flows` (e2e/README.md), in the default language and
// in the test language (scan.ts): the list under a refused publish, a tree of three levels, and the
// drawers of a schedule, an approval and an AI step. They are seen by a second administrator, whom
// the test makes: that role reads deals under a condition, so publishing a workflow which reads
// every deal is refused. The tree is also seen at the width of a phone.
import { expect, type Page, test } from '@playwright/test';
import { newId } from '../../packages/db/src/id';
import { signIn, unique } from '../helpers';
import {
  ADMIN_ROLE,
  AMOUNT,
  type Body,
  DEAL,
  type DraftObject,
  drawerOf,
  FLOWS,
  type Flows,
  flows,
  newMember,
  openBuilder,
  openSection,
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
  await expect(slot(page, 'workflow-row')).toHaveCount(2);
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

test('the editor: a refused publish, the tree, the schedule, an approval, an AI step', async ({
  browser,
  page,
}) => {
  test.setTimeout(120_000);
  const roleId = newId();
  person = newMember(roleId);
  const made = ws.then(async (at) => {
    await at.add([await limitedRole(at, roleId)]);
    const [asked] = await Promise.all([at.userId('viewer@flows.test'), at.publish()]);
    const both = workflows(asked);
    await at.add([both.tree, both.schedule]);
    return both;
  });
  ready = made;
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
  try {
    await Promise.all([fromTheList(page, scanned), inSecond()]);
  } finally {
    await second.close();
  }
});
