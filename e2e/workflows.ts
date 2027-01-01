// What the tests of the workflows share: the workspace `flows` (e2e/README.md) with an open and a
// closed end, workflows written through the API, the way to the section of the builder, the wait for
// the worker, and the secret of an address, which stands in nothing a run leaves behind.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { newId } from '../packages/db/src/id';
import { literal, psql } from '../tools/db/lib.mjs';
import { type ApiSession, apiSignIn, tenantHost, unique } from './helpers';

export const FLOWS = tenantHost('flows');
export const ADMIN = 'admin@flows.test';

/** What tools/e2e/reset.mjs gives the workspace. */
const KEYS = [
  'workflows.core',
  'workflows.schedule',
  'workflows.incoming',
  'workflows.approvals',
  'workflows.connectors',
  'workflows.ai',
  'connectors.core',
  'connectors.http',
];

/** Ids of the CRM template (templates/crm/objects). */
export const DEAL = '0190f200-0000-7000-8000-000000000103';
export const NAME = '0190f200-0000-7000-8000-000000011301';
export const AMOUNT = '0190f200-0000-7000-8000-000000011304';
export const STAGE = '0190f200-0000-7000-8000-000000011305';
export const ADMIN_ROLE = '0190f200-0000-7000-8000-000000002001';

// biome-ignore lint/suspicious/noExplicitAny: a body as the format has it; the server judges it
export type Body = any;
export interface DraftObject {
  id: string;
  kind: string;
  key: string;
  body?: Body;
}

export interface Flows {
  session: ApiSession;
  /** A call that must be answered with 200; its data. */
  ok(procedure: string, input?: unknown): Promise<Body>;
  /** The objects of the workspace's own document: the draft's, else the published one's. */
  objects(): Promise<DraftObject[]>;
  /** Writes objects into the draft. */
  add(objects: DraftObject[]): Promise<void>;
  publish(): Promise<void>;
  /** Whether a draft is open. */
  open(): Promise<boolean>;
  /** The id of a member. */
  userId(email: string): Promise<string>;
  /**
   * Puts the workspace back as the test found it, also after a failure: without its workflows, their
   * addresses, open runs and open approvals, and without the members the test made (`newMember`).
   */
  restore(members?: readonly string[]): Promise<void>;
}

/**
 * A new member of `flows` with this role, which may be published a moment later: a person's roles
 * are kept for 30 s from the first request, the role itself is of the published version.
 */
export function newMember(roleId: string): { id: string; email: string } {
  const email = `${unique('flows')}@e2e.test`;
  const id = newId();
  const viewer = `(select id from auth."user" where email = 'viewer@flows.test')`;
  psql(
    [
      `insert into auth."user" (id, name, email, email_verified)
       values (${literal(id)}, '', ${literal(email)}, true)`,
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       select gen_random_uuid(), organization_id, ${literal(id)}, role, now()
         from auth.member where user_id = ${viewer}`,
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select tenant_id, ${literal(id)}, ${literal(roleId)}
         from tenant.user_roles where user_id = ${viewer}`,
    ],
    { db: 'erp_e2e' },
  );
  return { id, email };
}

/** The administrator's session on `flows`, without an open draft. */
export async function flows(): Promise<Flows> {
  const session = await apiSignIn(ADMIN, FLOWS);
  const ok: Flows['ok'] = async (procedure, input = {}) => {
    const res = await session.call(procedure, input);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  };
  const draft = async () => (await ok('builder.draftGet')).draft;
  const newest = async (): Promise<number> => (await ok('builder.versions')).versions[0].version;
  const discard = async () => {
    const { open, rev } = await draft();
    if (open) await ok('builder.draftDiscard', { expectedRev: rev });
  };
  const listed = async (): Promise<{ id: string; triggerKind: string }[]> =>
    (await ok('workflows.list')).items;
  /** No outside system reaches the workflow any more. */
  const closeAddresses = async (workflowId: string) => {
    const { items } = await ok('workflowHooks.list', { workflowId });
    for (const hook of items) if (!hook.disabled) await ok('workflowHooks.remove', { id: hook.id });
  };

  const [me] = await Promise.all([ok('me.get'), discard()]);
  expect(me.features).toEqual(expect.arrayContaining(KEYS));
  const [found, before] = await Promise.all([newest(), listed()]);

  return {
    session,
    ok,
    objects: async () => (await draft()).doc.objects,
    open: async () => (await draft()).open,
    async add(objects) {
      const { rev } = await draft();
      const ops = objects.map((object) => ({ op: 'add', object }));
      await ok('builder.draftApply', { expectedRev: rev, ops });
    },
    async publish() {
      const { baseVersion, rev } = await draft();
      await ok('builder.publish', { baseVersion, expectedRev: rev });
    },
    async userId(email) {
      const all = (await ok('members.list')).members as { userId: string; email: string }[];
      const id = all.find((m) => m.email === email)?.userId;
      expect(id, email).toBeTruthy();
      return id as string;
    },
    async restore(members = []) {
      const [now] = await Promise.all([
        listed(),
        discard(),
        ...members.map((userId) => ok('members.remove', { userId })),
      ]);
      const made = now.filter((w) => !before.some((b) => b.id === w.id));
      for (const w of made) if (w.triggerKind === 'webhook') await closeAddresses(w.id);
      if ((await newest()) > found) await ok('builder.rollback', { toVersion: found });
      // After the rollback nothing starts them any more.
      for (const { id } of made) await ok('workflows.cancel', { workflowId: id });
    },
  };
}

/** A workflow as the builder writes it into the draft: `name` is unique, so its key is too. */
export const workflow = (name: string, body: Body): DraftObject => ({
  id: newId(),
  kind: 'workflow',
  key: `x_${name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '_')}`,
  body: { name: { en: name }, enabled: true, ...body },
});

/**
 * Opens the builder while the workspace is still made ready: its code loads at once, and what it asks
 * of the workspace waits for `ready`.
 */
export async function openBuilder(page: Page, ready: Promise<unknown>): Promise<void> {
  const asked = '**/api/rpc/**';
  await page.route(asked, async (route) => {
    await ready;
    await route.continue();
  });
  await page.goto(`http://${FLOWS}/builder`, { waitUntil: 'commit' });
  await ready;
  await page.unroute(asked);
}

/** Opens a section of the builder. */
export async function openSection(page: Page, name: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name, exact: true })
    .click();
}

/** A part of the builder by its slot. */
export const slot = (within: Page | Locator, name: string): Locator =>
  within.locator(`[data-slot="${name}"]`);

/** The drawer that is open. */
export const drawerOf = (page: Page): Locator => slot(page, 'editor-drawer');

/**
 * Asks until the worker has done its part, and gives what `ask` found then. How long it took stands
 * in the report of the run (an annotation), so that waiting is told from the way of the person.
 */
export async function byWorker<T>(what: string, ask: () => Promise<T | undefined>): Promise<T> {
  const from = Date.now();
  let found: T | undefined;
  const look = async () => {
    found = await ask();
    return found !== undefined;
  };
  // On a fresh stack it first works off what the seed left: up to 18 s here, more on a slower machine.
  await expect.poll(look, { message: what, intervals: [150], timeout: 60_000 }).toBe(true);
  const description = `${what}: ${Date.now() - from} ms`;
  test.info().annotations.push({ type: 'worker', description });
  return found as T;
}

/** The newest run of a workflow of the test, once the worker has brought it to this status. */
export const runOf = ({ ok }: Flows, workflowId: string, status: string): Promise<Body> =>
  byWorker(`a run is ${status}`, async () => {
    const [run] = (await ok('workflows.runs', { workflowId })).items;
    return run?.status === status ? run : undefined;
  });

/** The approval a run asks for, once the worker has got there. */
export const approvalOf = ({ ok }: Flows, runId: string): Promise<string> =>
  byWorker('a run asks', async () => {
    const { steps } = await ok('workflows.runGet', { runId });
    return steps.at(-1)?.output.approvalId as string | undefined;
  });

/** The dialog that shows the secret of an address once. */
const secretDialog = (page: Page): Locator => page.locator('[data-secret-dialog]');

/**
 * Reads the address and its secret. While the dialog is open no `expect` looks at the page: one that
 * fails writes what every field holds into the report, and so does the end of a failed test
 * (`error-context.md`), which is why `forgetSecret` goes into the `afterEach`.
 */
export async function readSecret(page: Page): Promise<{ address: string; secret: string }> {
  const dialog = secretDialog(page);
  await dialog.waitFor();
  try {
    return {
      address: await slot(dialog, 'address-value').inputValue(),
      secret: await slot(dialog, 'secret-value').inputValue(),
    };
  } catch {
    // The error of Playwright would quote the field.
    throw new Error('the secret could not be read from its dialog');
  }
}

/**
 * Leaves the page when a test ended with that dialog open, before anything writes down the page; also
 * with the drawer of the addresses alone, where the dialog may still be on its way.
 */
export async function forgetSecret(page: Page): Promise<void> {
  if ((await slot(page, 'addresses').count()) > 0) await page.goto('about:blank');
}

/** Whether the page holds this text: in its markup, a field, its address or what the browser keeps. */
export const pageHolds = (page: Page, text: string): Promise<boolean> =>
  page.evaluate((asked) => {
    const fields = [...document.querySelectorAll('input, textarea')];
    return [
      document.documentElement.outerHTML,
      ...fields.map((field) => (field as HTMLInputElement).value),
      window.location.href,
      JSON.stringify(window.history.state),
      JSON.stringify({ ...window.localStorage }),
      JSON.stringify({ ...window.sessionStorage }),
    ].some((held) => held?.includes(asked));
  }, text);
