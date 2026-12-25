// T20BS03, item 6 (design part 20, 2.10): no workflow runs as, asks or tells a portal role. The check
// of the workflow editor answers `missing_ref` at `runAs.roleId`, `trigger.roles`, the recipients and
// the approvers that name one, exactly as for a role that does not exist; a publish refuses a
// workflow of the tenant whose `runAs` is a portal role, with `missing_ref` at the workflow and the body
// path in its message. A template workflow the tenant did not change and staff's work are not judged,
// as today, and such a run ends `role_gone`.
import type { ConfigObject, ConfigStack } from '@erp/config';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { workflowCheck } from '../../src/procedures/workflows.ts';
import { testApp } from '../../src/testing.ts';
import { RunFailure } from '../../src/workflows/errors.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { publishedHolder, workflowPublishIssues } from '../../src/workflows/publish-check.ts';
import { overrideFeatures, type View } from '../permissions/support.ts';
import { crmWorkspace, DEAL, type Workspace } from '../procedures/support.ts';

const [TEMPLATE, TICKET, SECRET] = [newId(), newId(), newId()];
const [EDITOR, MEMBER, PORTAL, NOTIFY, ASK] = [newId(), newId(), newId(), newId(), newId()];
const WF = newId();
const USER = newId();
type Obj = Record<string, unknown>;
const all = { allow: true };
const entry = (id: string, kind: string, key: string, body: Obj): Obj => ({
  id,
  kind,
  key,
  rev: 1,
  body,
});
const role = (id: string, key: string, body: Obj) =>
  entry(id, 'role', key, { name: { en: key }, grants: {}, rules: {}, ...body });
const reads = { [TICKET]: { read: all, fields: { [SECRET]: 'hidden' } } };
const base = [
  entry(TICKET, 'record_type', 'x_ticket', {
    name: { en: 'Ticket' },
    pluralName: { en: 'Tickets' },
    storage: 'json',
  }),
  entry(SECRET, 'field', 'x_secret', {
    typeId: TICKET,
    type: 'text',
    name: { en: 'Secret' },
    order: 1,
  }),
  role(EDITOR, 'x_editor', { grants: { customize: true }, rules: reads }),
  role(MEMBER, 'x_member', { rules: reads }),
  role(PORTAL, 'x_portal', { audience: 'portal', rules: reads }),
];
const bodyOf = (more: Obj = {}, to: string = MEMBER): Obj => ({
  name: { en: 'A workflow' },
  enabled: true,
  trigger: { kind: 'record', typeId: TICKET, on: ['created'] },
  runAs: { kind: 'trigger' },
  start: NOTIFY,
  steps: [{ id: NOTIFY, type: 'notify', to: { roles: [to] }, title: { en: 'New' } }],
  ...more,
});
const as = (roleId: string) => ({ runAs: { kind: 'role', roleId } });
const workflow = (body: Obj) => entry(WF, 'workflow', 'x_wf', body);
const stack = (own: Obj[], template: Obj[] = []): ConfigStack =>
  ({
    layers: [{ templateId: TEMPLATE, version: 1, doc: { schemaVersion: 2, objects: template } }],
    doc: { schemaVersion: 2, objects: own },
  }) as unknown as ConfigStack;
const EMPTY = stack(base);
const holder = publishedHolder(EMPTY, [EDITOR], USER, null);

const checked = (body: Obj, draft = EMPTY) =>
  workflowCheck({
    id: WF,
    body,
    draft,
    holder,
    features: ['workflows.core', 'workflows.approvals'],
  }).issues;
const published = (after: ConfigStack, before = EMPTY, staff = false) =>
  workflowPublishIssues({ holder, staff, activeLimit: 50, before, after });
const missing = (path: string) => ({ path, code: 'missing_ref' });

describe('workflows.check', () => {
  const approval = (roleId: string, escalate?: string) =>
    bodyOf({
      start: ASK,
      steps: [
        {
          id: ASK,
          type: 'approval',
          approvers: { roles: [roleId] },
          mode: 'any',
          title: { en: 'Approve' },
          ...(escalate === undefined ? {} : { dueHours: 24, escalateTo: { roles: [escalate] } }),
        },
      ],
    });
  /** Each place a workflow names a role, with the path of its answer. */
  const places: [string, (roleId: string) => Obj, string][] = [
    ['the service role', (id) => bodyOf(as(id)), 'runAs.roleId'],
    [
      'a role of the trigger',
      (id) => bodyOf({ trigger: { kind: 'button', typeId: TICKET, roles: [EDITOR, id] } }),
      'trigger.roles.1',
    ],
    ['a recipient', (id) => bodyOf({}, id), `steps.${NOTIFY}.to.roles.0`],
    ['an approver', (id) => approval(id), `steps.${ASK}.approvers.roles.0`],
    ['who is told late', (id) => approval(MEMBER, id), `steps.${ASK}.escalateTo.roles.0`],
  ];

  it.each(places)(
    '%s: a portal role is answered as a role that does not exist',
    (_, make, path) => {
      expect(checked(make(PORTAL))).toEqual([missing(path)]);
      expect(checked(make(newId()))).toEqual([missing(path)]);
      expect(checked(make(MEMBER))).toEqual([]);
    },
  );

  it('also in a template workflow the tenant did not change', () => {
    const draft = (roleId: string) => stack([], [...base, workflow(bodyOf(as(roleId)))]);
    for (const [roleId, issues] of [
      [PORTAL, [missing('runAs.roleId')]],
      [MEMBER, []],
    ] as const) {
      expect(checked(bodyOf(as(roleId)), draft(roleId))).toEqual(issues);
    }
  });
});

describe('a publish', () => {
  const refusal = (paths: string[]) => ({
    path: `objects.${WF}`,
    code: 'missing_ref',
    message: JSON.stringify(paths),
  });

  it('refuses a new or changed workflow that runs as a portal role', () => {
    const asPortal = stack([...base, workflow(bodyOf(as(PORTAL)))]);
    const asMember = stack([...base, workflow(bodyOf(as(MEMBER)))]);
    expect(published(asPortal)).toEqual([refusal(['runAs.roleId'])]);
    expect(published(asPortal, asMember)).toEqual([refusal(['runAs.roleId'])]);
    expect(published(asMember)).toEqual([]);
    // Beside a name hidden from the publisher, in one issue.
    const trigger = { kind: 'record', typeId: TICKET, on: ['updated'], fields: [SECRET] };
    expect(published(stack([...base, workflow(bodyOf({ ...as(PORTAL), trigger }))]))).toEqual([
      refusal(['trigger.fields.0', 'runAs.roleId']),
    ]);
  });

  it('does not judge a disabled one, an unchanged template workflow or the work of staff', () => {
    const body = bodyOf(as(PORTAL));
    expect(published(stack([...base, workflow({ ...body, enabled: false })]))).toEqual([]);
    const template = stack([], [...base, workflow(body)]);
    expect(published(template, template)).toEqual([]);
    expect(published(template, stack([], base))).toEqual([]);
    expect(published(stack([...base, workflow(body)]), EMPTY, true)).toEqual([]);
  });
});

describe('through the API', () => {
  const CUSTOMER = newId();
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', [
      role(CUSTOMER, 'x_customer', {
        audience: 'portal',
        rules: { [DEAL]: { read: all } },
      }) as unknown as ConfigObject,
    ]);
    await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(ws.tenantId);
  });

  it('check and publish refuse it, and a run as the portal role ends role_gone', async () => {
    const app = testApp();
    const call = async (path: string, input?: unknown) =>
      (await app.as(ws.members.admin.session, ws.host).call(path, input)) as {
        status: number;
        data: unknown;
      };
    const trigger = { kind: 'record', typeId: DEAL, on: ['created'] };
    const body = bodyOf({ ...as(CUSTOMER), trigger }, CUSTOMER);
    const check = await call('workflows.check', { id: WF, body });
    expect((check.data as { issues: unknown }).issues).toEqual([
      missing('runAs.roleId'),
      missing(`steps.${NOTIFY}.to.roles.0`),
    ]);
    const { rev } = ((await call('builder.draftGet')).data as { draft: View }).draft;
    const applied = await call('builder.draftApply', {
      expectedRev: rev,
      ops: [{ op: 'add', object: { id: WF, kind: 'workflow', key: 'x_wf', body } }],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    const res = await call('builder.publish', {
      baseVersion: view.baseVersion,
      expectedRev: view.rev,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect((res.data as { data: { issues: unknown } }).data.issues).toEqual([
      { path: `objects.${WF}`, code: 'missing_ref', message: JSON.stringify(['runAs.roleId']) },
    ]);
    await expect(
      principalOf(ws.db, { kind: 'role', userId: null, roleId: CUSTOMER }, 'portal-roles-test'),
    ).rejects.toEqual(new RunFailure('role_gone'));
  });
});
