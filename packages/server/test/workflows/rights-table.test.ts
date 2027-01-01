// Who may see, start, approve, cancel, retry and read the workflows (autobuild/archive/TUI04/steps/TUI04S17.md,
// QU04.12): the table of `rights-table.ts`, one test for each member and action. A cell says what
// the answer is and everything it tells; the test fails for a thing told that the cell does not
// name as well. A refusal changes nothing, and is the same for what is not there. One workspace, in
// which a saved deal has started a run that waits for an approval.
import { readFileSync } from 'node:fs';
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, discardDraft, getDraft, getPublished, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { adminContract, procedurePaths } from '../../../api-contract-admin/src/index.ts';
import { setMockFixtures } from '../../src/adapters/model.ts';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { setPublicPlansForTests } from '../../src/shell/plans.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { setHookRuntime, setStepRuntime } from '../../src/workflows/testing.ts';
import { supportSession } from '../device/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  ACTIONS,
  type ActionKey,
  type Answered,
  MEMBERS,
  type MemberKey,
  TABLE,
  TOLD,
  type Told,
} from './rights-table.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  configureJobs({});
  setPublicPlansForTests(null);
  await closeConnections();
  vi.resetModules();
});

type App = ReturnType<typeof testApp>;
type Obj = Record<string, unknown>;
type Person = { userId: string; session: { cookie: string } };
interface Result {
  status: number;
  data: unknown;
}

const seedActor = { userId: null, staffId: null, requestId: 'workflows-rights-table-seed' };
const ROLE = {
  editor: newId(),
  publisher: newId(),
  conditional: newId(),
  asked: newId(),
  /** Reads and writes every deal, its amount included: what a workflow runs as. */
  bot: newId(),
  nobodys: newId(),
};
const W = {
  mine: newId(),
  theirs: newId(),
  anyone: newId(),
  saved: newId(),
  tellPerson: newId(),
  tellRole: newId(),
  asks: newId(),
  wait: newId(),
  fail: newId(),
  hook: newId(),
};
const NAMES = {
  mine: 'Mine to start',
  theirs: 'Theirs to start',
  anyone: 'Anyone may start',
  saved: 'After a saved deal',
};
const LEAD = 'Quiet Falcon';
const WON = 'Loud Heron';
const SAVER = 'Grace Saver';
const AMOUNT_HELD = 987_654;

const all = { allow: true };
const role = (id: string, key: string, grants: Obj, rules: Obj = {}) =>
  ({ id, kind: 'role', key, rev: 1, body: { name: { en: key }, grants, rules } }) as ConfigObject;
const everyDeal = { [DEAL]: { read: all, create: all, update: all }, [COMPANY]: { read: all } };
const edits = { 'config.edit.workflows': true };
const publishes = { ...edits, 'config.publish': true };
const onlyWon = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } };
const roles = [
  role(ROLE.editor, 'x_rt_editor', edits, everyDeal),
  role(ROLE.publisher, 'x_rt_publisher', publishes, everyDeal),
  role(ROLE.conditional, 'x_rt_conditional', publishes, {
    [DEAL]: { read: { allow: true, when: onlyWon }, fields: { [AMOUNT]: 'hidden' } },
    [COMPANY]: { read: all },
  }),
  role(ROLE.asked, 'x_rt_asked', {}),
  role(ROLE.bot, 'x_rt_bot', {}, everyDeal),
  role(ROLE.nobodys, 'x_rt_nobodys', {}),
];

const asPerson = { kind: 'trigger' };
const asBot = { kind: 'role', roleId: ROLE.bot };
const step = (more: Obj): Obj => ({ id: newId(), ...more });
const nothing = () => step({ type: 'condition', when: { formula: '1 = 1' } });
/** On deals, calculated from the amount when it is published. */
const CALCULATED = newId();
const calculated = (formula: string) =>
  ({
    id: CALCULATED,
    kind: 'field',
    key: 'x_rt_calculated',
    rev: 1,
    body: {
      typeId: DEAL,
      type: 'number',
      name: { en: 'Calculated' },
      order: 901,
      computed: { formula },
    },
  }) as ConfigObject;
const flow = (id: string, name: string, trigger: Obj, does: Obj, runAs: Obj = asPerson) =>
  ({
    id,
    kind: 'workflow',
    key: `x_rt_${id.slice(-12)}`,
    rev: 1,
    body: { name: { en: name }, enabled: true, trigger, runAs, start: does.id, steps: [does] },
  }) as ConfigObject;
const onDeals = { kind: 'button', typeId: DEAL };
const asking = (title: string) =>
  step({ type: 'approval', approvers: { roles: [ROLE.asked] }, mode: 'any', title: { en: title } });
const dealCreated = { kind: 'record', typeId: DEAL, on: ['created'] };
const mail = (body: string) =>
  step({
    type: 'email',
    to: [{ formula: '"somebody@example.test"' }],
    subject: { en: 'A deal' },
    body: { en: body },
  });

let ws: Workspace;
let other: Workspace;
let main: App;
let apps: Partial<Record<MemberKey, App>>;
let sessions: Partial<Record<MemberKey, { cookie: string }>>;
let told: Record<Exclude<Told, 'secret'>, string[]>;
/** What the refused calls are about. */
const at = { lead: '', won: '', run: '', approval: '', waiting: '', failed: '', hook: '' };

const freshApp = () => testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
const headersOf = (m: MemberKey): Record<string, string> =>
  m === 'previewReadOnly'
    ? { [PREVIEW_HEADER]: '1' }
    : m === 'previewRole'
      ? { [PREVIEW_HEADER]: 'live', [PREVIEW_ROLES_HEADER]: ROLE.conditional }
      : {};
const workspaceOf = (m: MemberKey) => (m === 'other' ? other : ws);
const sessionOf = (m: MemberKey) => {
  const own = sessions[m];
  if (own) return own;
  return workspaceOf(m).members.admin.session;
};

async function callOn(
  app: App,
  host: string,
  session: { cookie: string },
  procedure: string,
  input: unknown,
  headers: Record<string, string> = {},
): Promise<Result> {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : null };
}
/** The call as the member of the table makes it: with their session, workspace and headers. */
const callAs = (m: MemberKey, procedure: string, input?: unknown) =>
  callOn(apps[m] ?? main, workspaceOf(m).host, sessionOf(m), procedure, input, headersOf(m));
const ok = async <T>(res: Promise<Result>, label: string): Promise<T> => {
  const { status, data } = await res;
  if (status !== 200) throw new Error(`${label} answered ${status} ${JSON.stringify(data)}`);
  return data as T;
};
/** The administrator without anything special: what the fixtures of a cell are made with. */
const asAdmin = <T>(procedure: string, input?: unknown) =>
  ok<T>(callOn(main, ws.host, ws.members.admin.session, procedure, input), procedure);

const asOwner = <T extends Obj>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(sql, [ws.tenantId, ...params]);
    await c.query('commit');
    return rows as T[];
  });
const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

/** What a refused call may not change. */
const stateNow = async () => ({
  runs: await asOwner(
    `select id, status from tenant.workflow_runs where tenant_id = $1::uuid order by id`,
  ),
  approvals: await asOwner(
    `select id, state from tenant.workflow_approvals where tenant_id = $1::uuid order by id`,
  ),
  hooks: await asOwner(
    `select id, rotated_at, disabled_at from tenant.workflow_hooks where tenant_id = $1::uuid
      order by id`,
  ),
  version: (await getPublished(ws.db))?.version,
});

// ---------- the draft ----------

let draftIs: 'none' | 'open' = 'none';
async function applyDraft(ops: unknown[]) {
  const draft = await getDraft(ws.db);
  return applyDraftOps(ws.db, seedActor, { expectedRev: draft?.rev ?? 0, ops: ops as never });
}
async function dropDraft() {
  const draft = await getDraft(ws.db);
  if (draft?.open) await discardDraft(ws.db, seedActor, { expectedRev: draft.rev });
  draftIs = 'none';
}
/**
 * The draft moved the amount, which the conditional reader may not see, to a type he may read, and
 * gave the field calculated from it a formula without anything hidden.
 */
async function draftOfChecks() {
  if (draftIs === 'open') return;
  await dropDraft();
  await applyDraft([
    {
      op: 'update',
      id: AMOUNT,
      body: { typeId: COMPANY, type: 'money', name: { en: 'Amount' }, order: 900 },
    },
    { op: 'update', id: calculated('1 + 1').id, body: calculated('1 + 1').body },
  ]);
  draftIs = 'open';
}
/** `workflows.check` of a button on `typeId` whose step looks at the field `name`. */
async function checkOf(m: MemberKey, typeId: string, name: string): Promise<Result> {
  await draftOfChecks();
  const does = step({ type: 'condition', when: { formula: `NOT ISBLANK(${name})` } });
  const { body } = flow(W.mine, 'Checked', { kind: 'button', typeId }, does);
  return callAs(m, 'workflows.check', { id: W.mine, body });
}
const problems = (data: unknown) =>
  (data as { issues: { code: string }[] }).issues.map((i) => i.code);
async function publishOf(m: MemberKey, object: ConfigObject): Promise<Result> {
  await dropDraft();
  const { rev: _rev, ...added } = object as ConfigObject & { rev: number };
  const view = await applyDraft([{ op: 'add', object: added }]);
  const res = await callAs(m, 'builder.publish', {
    baseVersion: view.baseVersion,
    expectedRev: view.rev,
  });
  await dropDraft();
  return res;
}

// ---------- what an action needs of its own when it is to succeed ----------

const startByAdmin = async (workflowId: string) =>
  (await asAdmin<{ runId: string }>('workflows.start', { workflowId, commandId: newId() })).runId;
const approvalOf = async (runId: string) => {
  const [row] = await asOwner<{ id: string }>(
    'select id from tenant.workflow_approvals where tenant_id = $1::uuid and run_id = $2::uuid',
    [runId],
  );
  if (!row) throw new Error('the run asked for no approval');
  return row.id;
};
const hookByAdmin = async () => {
  const id = newId();
  await asAdmin('workflowHooks.create', { id, workflowId: W.hook });
  return id;
};
/** A conversation in which the person of `m` was proposed the start anyone may make. */
async function proposedTo(m: MemberKey): Promise<string> {
  const text = `Please ${newId()}`;
  setMockFixtures([
    {
      match: text,
      steps: [
        { toolCalls: [{ name: 'propose_workflow', input: { workflowId: W.anyone } }] },
        { text: 'Proposed.' },
      ],
    },
  ]);
  // The proposal of the other workspace is one of this one; who may be proposed nothing gets the
  // administrator's.
  const own = m === 'support' ? 'admin' : m;
  const { message } = await ok<{ message: { parts: { proposalId?: string }[] } }>(
    callOn(
      main,
      ws.host,
      m === 'other' ? ws.members.admin.session : sessionOf(own),
      'ai.converse',
      {
        conversationId: null,
        messageId: newId(),
        text,
      },
    ),
    'ai.converse',
  );
  const id = message.parts.find((p) => p.proposalId)?.proposalId;
  if (!id) throw new Error('nothing was proposed');
  return id;
}

interface Run {
  /** The call; with `gone`, the same about something that is not there. */
  call(m: MemberKey, target?: string): Promise<Result>;
  /** What the call is about when it is to succeed: made anew, because the call changes it. */
  fresh?(m: MemberKey): Promise<string>;
  /** What the call is about when it is refused. */
  target?(m: MemberKey): string | Promise<string>;
  /** The answer is the same for a thing that is not there (for these members). */
  sameWhenGone?: true | ((m: MemberKey) => boolean);
  /** What `is` of the cell is compared with. */
  is?(data: unknown): unknown;
}

const keysAt = (list: { key: string; locked?: string }[] | undefined, key: string) => {
  const entry = list?.find((e) => e.key === key);
  return entry ? (entry.locked ? 'locked' : 'open') : 'none';
};

const RUN: Record<ActionKey, Run> = {
  open: { call: (m) => callAs(m, 'builder.draftGet') },
  checkMoved: { call: (m) => checkOf(m, COMPANY, 'amount'), is: problems },
  checkRewritten: { call: (m) => checkOf(m, DEAL, 'x_rt_calculated'), is: problems },
  publishCovered: {
    call: (m) => publishOf(m, flow(newId(), 'Covered', { kind: 'button' }, nothing())),
  },
  publishBeyond: {
    call: (m) => publishOf(m, flow(newId(), 'Beyond', { kind: 'button' }, nothing(), asBot)),
  },
  publishPerson: {
    call: (m) =>
      publishOf(
        m,
        flow(
          newId(),
          'Names the person',
          { kind: 'record', typeId: DEAL, on: ['deleted'] },
          mail('{{ trigger_user }}'),
        ),
      ),
  },
  startListed: {
    call: (m) => callAs(m, 'workflows.start', { workflowId: W.mine, commandId: newId() }),
  },
  startNotListed: {
    call: (m) => callAs(m, 'workflows.start', { workflowId: W.theirs, commandId: newId() }),
  },
  startUnreadable: {
    target: () => at.lead,
    sameWhenGone: true,
    call: (m, recordId = at.lead) =>
      callAs(m, 'workflows.start', { workflowId: W.anyone, recordId, commandId: newId() }),
  },
  list: { call: (m) => callAs(m, 'workflows.list') },
  runs: { call: (m) => callAs(m, 'workflows.runs', { workflowId: W.saved }) },
  runGet: {
    target: () => at.run,
    sameWhenGone: true,
    call: (m, runId = at.run) => callAs(m, 'workflows.runGet', { runId }),
  },
  cancelOne: {
    target: () => at.waiting,
    fresh: () => startByAdmin(W.wait),
    sameWhenGone: true,
    call: (m, runId) => callAs(m, 'workflows.cancel', { runId }),
    is: (data) => (data as { cancelled: number }).cancelled,
  },
  cancelAll: {
    target: () => W.saved,
    fresh: async () => {
      await startByAdmin(W.asks);
      return W.asks;
    },
    call: (m, workflowId) => callAs(m, 'workflows.cancel', { workflowId }),
    is: (data) => (data as { cancelled: number }).cancelled,
  },
  retry: {
    target: () => at.failed,
    fresh: async () => {
      await runJobs();
      return at.failed;
    },
    sameWhenGone: true,
    call: (m, runId) => callAs(m, 'workflows.retry', { runId }),
  },
  hooksList: {
    call: (m) => callAs(m, 'workflowHooks.list', { workflowId: W.hook }),
    is: (data) => {
      const { items, mayIssue } = data as { items: unknown[]; mayIssue: boolean };
      return { some: items.length > 0, mayIssue };
    },
  },
  hooksCreate: {
    call: (m) => callAs(m, 'workflowHooks.create', { id: newId(), workflowId: W.hook }),
  },
  hooksRotate: {
    target: () => at.hook,
    fresh: hookByAdmin,
    // He is refused the secret of an address that he sees in the list.
    sameWhenGone: (m) => m !== 'conditional',
    call: (m, id) => callAs(m, 'workflowHooks.rotate', { id }),
  },
  hooksRemove: {
    target: () => at.hook,
    fresh: hookByAdmin,
    sameWhenGone: true,
    call: (m, id) => callAs(m, 'workflowHooks.remove', { id }),
  },
  approvalsList: {
    call: (m) => callAs(m, 'approvals.list', { filter: 'open' }),
    is: (data) => (data as { open: number }).open,
  },
  approvalsGet: {
    target: () => at.approval,
    sameWhenGone: true,
    call: (m, id = at.approval) => callAs(m, 'approvals.get', { id }),
    is: (data) => {
      const { title, record } = data as { title: string; record: unknown };
      return { title, record };
    },
  },
  approvalsDecide: {
    target: () => at.approval,
    fresh: async () => {
      const runId = await startByAdmin(W.asks);
      await runJobs();
      return approvalOf(runId);
    },
    sameWhenGone: true,
    call: (m, id) => callAs(m, 'approvals.decide', { id, decision: 'approve', commandId: newId() }),
    is: (data) => (data as { state: string }).state,
  },
  notices: {
    call: (m) => callAs(m, 'notifications.list', {}),
    is: (data) =>
      (data as { items: { title: string; actor: { name: string } | null }[] }).items
        .map((i) => `${i.title} | ${i.actor?.name ?? 'nobody'}`)
        .sort(),
  },
  me: {
    call: (m) => callAs(m, 'me.get'),
    is: (data) => {
      const { shell } = data as {
        shell?: {
          menu: { key: string }[];
          settings: { key: string }[];
          numbers: { key: string; count: number }[];
        };
      };
      return [
        `approvals ${keysAt(shell?.menu, 'approvals')}`,
        `workflows ${keysAt(shell?.settings, 'workflows')}`,
        `number ${shell?.numbers.find((n) => n.key === 'approvals')?.count ?? 'none'}`,
      ].join(', ');
    },
  },
  propose: {
    call: (m) => {
      const text = `Please ${newId()}`;
      setMockFixtures([
        {
          match: text,
          steps: [
            {
              toolCalls: [
                { name: 'propose_workflow', input: { workflowId: W.anyone } },
                { name: 'propose_workflow', input: { workflowId: W.theirs } },
              ],
            },
            { text: 'Proposed.' },
          ],
        },
      ]);
      return callAs(m, 'ai.converse', { conversationId: null, messageId: newId(), text });
    },
    is: (data) =>
      (data as { message: { parts: { kind: string }[] } }).message.parts.filter(
        (p) => p.kind === 'proposal',
      ).length,
  },
  confirm: {
    target: proposedTo,
    fresh: proposedTo,
    // The proposal is his own, only what it starts is gone.
    sameWhenGone: (m) => m !== 'coreOff',
    call: (m, proposalId) => callAs(m, 'ai.actionConfirm', { proposalId }),
  },
};

/** `ok`, or the code of a refusal with what it is about: the codes of its issues. */
function answerOf({ status, data }: Result): string {
  if (status === 200) return 'ok';
  const { code, data: more } = data as {
    code: string;
    data?: { issues?: { code: string }[]; reason?: string };
  };
  return [
    code,
    ...(more?.issues?.map((i) => i.code) ?? []),
    ...(more?.reason ? [more.reason] : []),
  ].join(' ');
}
function toldBy({ data }: Result): Told[] {
  const text = JSON.stringify(data) ?? '';
  const found = (Object.keys(told) as (keyof typeof told)[]).filter((k) =>
    told[k].some((part) => text.includes(part)),
  );
  return [
    ...found,
    ...(typeof (data as { secret?: unknown } | null)?.secret === 'string'
      ? (['secret'] as const)
      : []),
  ].sort();
}

/** One more member of the workspace. */
async function join(name: string): Promise<Person> {
  const email = `${unique(name)}@example.test`;
  const userId = await findOrCreateUser(email);
  await addOrganizationMember(ws.tenantId, userId);
  return { userId, session: await signInAs(email, ws.host) };
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [calculated('IF(ISBLANK(amount), 1, 2)'), ...roles]);
  other = await crmWorkspace('standard');
  const { admin, sales, viewer, limited } = ws.members;
  const plain = ws.mover;
  const asked = await join('asked');
  const saver = await join('saver');
  for (const [person, held] of [
    [sales, [ROLE.editor]],
    [viewer, [ROLE.publisher]],
    [limited, [ROLE.conditional]],
    [asked, [ROLE.asked]],
    [saver, [ROLE_IDS.sales]],
    [plain, []],
  ] as [Person, string[]][]) {
    await setUserRoles(ws.db, seedActor, person.userId, held);
  }
  await withConn('migrator', 'platform', async (c) => {
    for (const [name, { userId }] of [
      [SAVER, saver],
      ['Ada Admin', admin],
    ] as const) {
      await c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]);
    }
  });
  const own = [ROLE_IDS.admin, ROLE.editor, ROLE.publisher, ROLE.conditional, ROLE.asked];
  const everyone = [admin, sales, viewer, limited, asked, plain].map((p) => p.userId);
  const telling = (title: string) =>
    step({ type: 'notify', to: { users: everyone }, title: { en: title }, record: 'trigger' });
  await applyDraft(
    [
      flow(W.mine, NAMES.mine, { ...onDeals, roles: own }, nothing()),
      flow(W.theirs, NAMES.theirs, { ...onDeals, roles: [ROLE.nobodys] }, nothing()),
      flow(W.anyone, NAMES.anyone, onDeals, nothing()),
      flow(W.saved, NAMES.saved, dealCreated, asking('Approve {record} of {actor}'), asBot),
      flow(W.tellPerson, 'Tells as the person', dealCreated, telling('By a person: {record}')),
      flow(W.tellRole, 'Tells as a role', dealCreated, telling('By a role: {record}'), asBot),
      flow(W.asks, 'Asks', { kind: 'button' }, asking('Once more')),
      flow(W.wait, 'Waits', { kind: 'button' }, step({ type: 'wait', hours: 24 })),
      flow(
        W.fail,
        'Fails',
        { kind: 'button' },
        step({ type: 'createRecord', typeId: COMPANY, values: {} }),
      ),
      flow(W.hook, 'Is called', { kind: 'webhook', inputs: [] }, nothing(), asBot),
    ].map(({ rev: _rev, ...object }) => ({ op: 'add', object })),
  );
  const draft = await getDraft(ws.db);
  await publish(ws.db, seedActor, {
    baseVersion: draft?.baseVersion ?? 0,
    expectedRev: draft?.rev ?? 0,
  });

  const features = {
    'workflows.core': true,
    'workflows.approvals': true,
    'workflows.incoming': true,
    'notifications.inbox': true,
    'ai.chat': true,
    'ai.history': true,
    'ai.actions': true,
    'ai.route_eu': false,
    [ROLE_PREVIEW_FEATURE]: true,
  };
  await overrideFeatures(ws.tenantId, features);
  await overrideFeatures(other.tenantId, features);
  // A public plan has the workflows: where they are off, the menu shows them locked.
  setPublicPlansForTests(async () => [
    {
      key: 'x-rights-plan',
      name: 'With workflows',
      description: {},
      seatMin: 1,
      seatMax: null,
      sort: 1,
      features: ['core', 'workflows.core'],
      limits: {},
    },
  ]);
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  setHookRuntime(runtimeReader());
  main = freshApp();
  sessions = {
    editor: sales.session,
    publisher: viewer.session,
    conditional: limited.session,
    asked: asked.session,
    plain: plain.session,
    support: await supportSession(main, limited.userId, ws),
  };
  // Each app reads the state of the workspace once and keeps it, so the state can be put back.
  apps = {};
  for (const [m, key] of [
    ['coreOff', 'workflows.core'],
    ['approvalsOff', 'workflows.approvals'],
    ['incomingOff', 'workflows.incoming'],
  ] as const) {
    await overrideFeatures(ws.tenantId, { [key]: false });
    apps[m] = freshApp();
    await ok(callAs(m, 'me.get'), 'me.get');
    await overrideFeatures(ws.tenantId, { [key]: true });
  }
  await overdueFor(15);
  apps.readOnly = freshApp();
  await ok(callAs('readOnly', 'me.get'), 'me.get');
  await overdueFor(null);
  await asAdmin('me.get');

  const deal = (by: Person, name: string, stage: string) =>
    ok<{ id: string }>(
      callOn(main, ws.host, by.session, 'records.create', {
        typeId: DEAL,
        values: {
          [NAME]: name,
          [STAGE]: stage,
          [AMOUNT]: { amount: AMOUNT_HELD, currency: 'EUR' },
        },
        commandId: newId(),
      }),
      'records.create',
    );
  at.lead = (await deal(saver, LEAD, 'lead')).id;
  at.won = (await deal(admin, WON, 'won')).id;
  await runJobs();
  const [run] = await asOwner<{ id: string }>(
    `select id from tenant.workflow_runs
      where tenant_id = $1::uuid and workflow_id = $2::uuid and record_id = $3::uuid`,
    [W.saved, at.lead],
  );
  at.run = run?.id ?? '';
  at.approval = await approvalOf(at.run);
  at.waiting = await startByAdmin(W.wait);
  // The person who was asked may create no company.
  at.failed = (
    await ok<{ runId: string }>(
      callAs('asked', 'workflows.start', { workflowId: W.fail, commandId: newId() }),
      'workflows.start',
    )
  ).runId;
  at.hook = await hookByAdmin();
  await runJobs();
  told = {
    lead: [LEAD, at.lead],
    won: [WON, at.won],
    saver: [SAVER, saver.userId],
    amount: [String(AMOUNT_HELD)],
    mine: [NAMES.mine],
    theirs: [NAMES.theirs],
    anyone: [NAMES.anyone],
    saved: [NAMES.saved],
    field: [AMOUNT],
    run: [at.run],
    address: ['/api/hooks/'],
  };
}, 240_000);

afterAll(async () => {
  setMockFixtures([]);
  setStepRuntime(null);
  setHookRuntime(null);
  await closeJobsHarness();
  if (ws) {
    await overdueFor(null);
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
    );
  }
  resetJobs();
  await removeSupportStaff();
}, 30_000);

async function overdueFor(days: number | null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, $2, now())
       on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
      [ws.tenantId, days === null ? null : new Date(Date.now() - days * 86_400_000)],
    ),
  );
}

const MEMBER_KEYS = Object.keys(MEMBERS) as MemberKey[];
const ACTION_KEYS = Object.keys(ACTIONS) as ActionKey[];
const sources = new Map<string, string>();
const sourceOf = (file: string) => {
  const found = sources.get(file) ?? readFileSync(file, 'utf8');
  sources.set(file, found);
  return found;
};

it('has a cell for every member and every action, and no other', () => {
  expect([...Object.keys(told), 'secret'].sort()).toEqual(Object.keys(TOLD).sort());
  // What is looked for in every answer is there to be found.
  for (const part of Object.values(told).flat()) expect(part.length).toBeGreaterThan(3);
  expect(Object.keys(TABLE).sort()).toEqual([...ACTION_KEYS].sort());
  for (const action of ACTION_KEYS) {
    expect(Object.keys(TABLE[action]).sort(), action).toEqual([...MEMBER_KEYS].sort());
  }
});

it('knows nobody of another workspace on the address of this one', async () => {
  const { session } = other.members.admin;
  for (const [procedure, input] of [
    ['workflows.runGet', { runId: at.run }],
    ['approvals.get', { id: at.approval }],
    ['workflowHooks.list', { workflowId: W.hook }],
  ] as const) {
    const res = await callOn(main, ws.host, session, procedure, input);
    expect([answerOf(res), toldBy(res)], procedure).toEqual(['UNAUTHENTICATED', []]);
  }
});

describe.each(ACTION_KEYS)('%s', (action) => {
  const { call, fresh, target, sameWhenGone, is } = RUN[action];
  it.each(MEMBER_KEYS)(
    '%s',
    async (member) => {
      const cell = TABLE[action][member];
      if ('file' in cell) {
        expect(sourceOf(cell.file)).toContain(`'${cell.title}'`);
        return;
      }
      if ('noProcedureOf' in cell) {
        const groups = procedurePaths(adminContract).map((path) => path.split('.')[0]);
        expect(groups).toContain('tenantConfig');
        expect(groups).not.toContain(cell.noProcedureOf);
        return;
      }
      // Another workspace asks for what is of this one, so its calls change nothing here either.
      const works = cell.answer === 'ok' && member !== 'other';
      const about = await (works && fresh ? fresh : target)?.(member);
      const before = works ? null : await stateNow();
      const result = await call(member, about);
      const seen: Answered = {
        answer: answerOf(result),
        tells: toldBy(result),
        ...(is && result.status === 200 ? { is: is(result.data) } : {}),
      };
      expect(seen).toEqual({ ...cell, tells: [...(cell.tells ?? [])].sort() });
      if (works) return;
      expect(await stateNow()).toEqual(before);
      // What is not theirs and what is not there are one answer.
      if (typeof sameWhenGone === 'function' ? sameWhenGone(member) : sameWhenGone)
        expect(await call(member, newId())).toEqual(result);
    },
    30_000,
  );
});
