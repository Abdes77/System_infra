// The workflow publish check judges the publisher with their attributes (step T12CS07; design part
// 12, 2.7, 2.8; part 8, 2.25): `builder.publish` reads the holder's units through the process-wide
// attribute cache when a live role of the published configuration names a role variable, so a
// condition of the holder's own role with `user.primaryOrgUnit` counts as theirs. A member of unit
// A may publish a workflow that runs as a role reading the deals of unit A; a member of unit B,
// holding the same role, may not (`run_as_exceeds`), and nothing is written. The service role is
// published by the workspace's setup: a role whose condition differs as written from the
// publisher's own is never covered by it (T12DS06, design part 12, 2.13), so publishing it through
// the API would be refused `exceeds_own_rights` for both members, whatever their attributes.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures, type View } from '../permissions/support.ts';
import { answer, crmWorkspace, DEAL, type Member, type Workspace } from '../procedures/support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'publish-attributes-test' };
const BRANCH = newId();
const PUBLISHER = newId();
const SVC_A = newId();
const WF = newId();
const onBranch = (right: Record<string, unknown>) => ({
  v: 1,
  root: { op: 'eq', left: { field: BRANCH }, right },
});

const branchField = {
  id: BRANCH,
  kind: 'field',
  key: 'x_branch',
  rev: 1,
  body: { typeId: DEAL, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
} as ConfigObject;
/** Edits and publishes the configuration; reads the deals of the holder's primary unit. */
const publisherRole = {
  id: PUBLISHER,
  kind: 'role',
  key: 'x_publisher',
  rev: 1,
  body: {
    name: { en: 'Publisher' },
    grants: { customize: true },
    rules: {
      [DEAL]: { read: { allow: true, when: onBranch({ var: 'user.primaryOrgUnit' }) } },
    },
  },
} as ConfigObject;

let ws: Workspace;
let unitA: string;
const app = testApp();
const call = (m: Member, path: string, input?: unknown) =>
  answer<unknown>(app.as(m.session, ws.host).call(path, input));

beforeAll(async () => {
  ws = await crmWorkspace('standard', [branchField, publisherRole]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  unitA = (
    await saveOrgUnit(ws.db, seedActor, { parentId: null, kind: 'department', name: { en: 'A' } })
  ).id;
  const unitB = (
    await saveOrgUnit(ws.db, seedActor, { parentId: null, kind: 'department', name: { en: 'B' } })
  ).id;
  for (const [m, unitId] of [
    [ws.mover, unitA],
    [ws.members.limited, unitB],
  ] as const) {
    await setUserRoles(ws.db, seedActor, m.userId, [PUBLISHER]);
    await setMembership(ws.db, seedActor, m.userId, [{ orgUnitId: unitId, isPrimary: true }]);
  }
  // The service role, reading the deals of unit A, published by the setup.
  const draft = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: [
      {
        op: 'add',
        object: {
          id: SVC_A,
          kind: 'role',
          key: 'x_svc_a',
          body: {
            name: { en: 'Deals of A' },
            grants: {},
            rules: { [DEAL]: { read: { allow: true, when: onBranch({ value: unitA }) } } },
          },
        },
      },
    ] as never,
  });
  await publish(ws.db, seedActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
}, 120_000);

describe('builder.publish judges the publisher with their own attributes', () => {
  it('a workflow running as the role of unit A: refused for the member of B, published by the member of A', async () => {
    const step = newId();
    const ops = [
      {
        op: 'add',
        object: {
          id: WF,
          kind: 'workflow',
          key: 'x_deals_of_a',
          body: {
            name: { en: 'Deals of A' },
            enabled: true,
            trigger: { kind: 'record', typeId: DEAL, on: ['created'] },
            runAs: { kind: 'role', roleId: SVC_A },
            start: step,
            steps: [
              { id: step, type: 'notify', to: { roles: [PUBLISHER] }, title: { en: 'A deal' } },
            ],
          },
        },
      },
    ];
    const draft = await call(ws.mover, 'builder.draftGet');
    expect(draft.status, JSON.stringify(draft.data)).toBe(200);
    const { rev } = (draft.data as { draft: View }).draft;
    const applied = await call(ws.mover, 'builder.draftApply', { expectedRev: rev, ops });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const view = applied.data as View;
    const target = { baseVersion: view.baseVersion, expectedRev: view.rev };

    const refused = await call(ws.members.limited, 'builder.publish', target);
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);
    const failure = refused.data as {
      code: string;
      data: { issues: { path: string; code: string }[] };
    };
    expect(failure.code).toBe('VALIDATION');
    expect(failure.data.issues.map((i) => [i.path, i.code])).toEqual([
      [`objects.${WF}`, 'run_as_exceeds'],
    ]);

    const published = await call(ws.mover, 'builder.publish', target);
    expect(published.status, JSON.stringify(published.data)).toBe(200);
    expect((published.data as { version: number }).version).toBe(view.baseVersion + 1);
  });
});
