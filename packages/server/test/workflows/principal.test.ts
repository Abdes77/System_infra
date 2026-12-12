// The principal of a workflow run (docs/design/part-08.md 2.36, 4.5; step T08ES02). A `user`
// principal is the member as a request of theirs: membership read now from the sign-in library,
// the store built by `accessFor` with the tenant's features, so the run reads exactly what that
// member's request reads (here the `limited` member, who never sees a deal's amount); a member
// removed since fails with `principal_gone`. A `role` principal is the live role of the published
// configuration with the policy of `buildServicePolicy`, and its actor has no user; a role
// removed by a later version fails with `role_gone`. `principalFor` names the request
// `wf:<run id>:<step run id>`; `principalOf` builds one without a run.
import type { ConfigObject } from '@erp/config';
import { effectiveConfig, rolesOf } from '@erp/config';
import { commitVersion, getPublished, loadConfigInput } from '@erp/config/server';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { buildServicePolicy } from '@erp/permissions';
import { beforeAll, describe, expect, it } from 'vitest';
import { accessFor } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import { RunFailure } from '../../src/workflows/errors.ts';
import { principalFor, principalOf } from '../../src/workflows/principal.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

/** A role of the tenant that reads deals; a later version removes it. */
const DOOMED_ROLE = '0190f300-0000-7000-8000-00000000e201';
const doomedRole = {
  id: DOOMED_ROLE,
  kind: 'role',
  key: 'x_doomed',
  rev: 1,
  body: { name: { en: 'Doomed' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
} as ConfigObject;

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}

const app = testApp();
let ws: Workspace;
let dealId: string;
const as = (m: Member) => app.as(m.session, ws.host);

beforeAll(async () => {
  ws = await crmWorkspace('standard', [doomedRole]);
  const created = await answer<Row>(
    as(ws.members.admin).call('records.create', {
      typeId: DEAL,
      values: {
        [NAME]: 'Principal deal',
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 1234, currency: 'EUR' },
      },
    }),
  );
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  dealId = created.data.id;
}, 120_000);

const failureOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
  } catch (error) {
    expect(error).toBeInstanceOf(RunFailure);
    return (error as RunFailure).code;
  }
  throw new Error('expected a RunFailure');
};

describe('a user principal', () => {
  it('reads exactly what that member’s request reads', async () => {
    const limited = ws.members.limited;
    const principal = await principalOf(
      ws.db,
      { kind: 'user', userId: limited.userId, roleId: null },
      'wf-principal-test',
    );
    expect(principal).toMatchObject({ kind: 'user', userId: limited.userId, roleId: null });
    expect(principal.actor).toEqual({
      userId: limited.userId,
      staffId: null,
      requestId: 'wf-principal-test',
    });
    const viaRequest = await answer<Row>(
      as(limited).call('records.get', { typeId: DEAL, id: dealId }),
    );
    expect(viaRequest.status, JSON.stringify(viaRequest.data)).toBe(200);
    const viaRun = await principal.store.get(DEAL, dealId);
    expect(JSON.parse(JSON.stringify(viaRun.values))).toEqual(viaRequest.data.values);
    expect(viaRun.values).toHaveProperty(NAME, 'Principal deal');
    expect(viaRun.values).not.toHaveProperty(AMOUNT);
    // The same access a request of theirs builds.
    const runtime = await platformApi().tenant_runtime(ws.tenantId);
    const access = await accessFor({
      tenantId: ws.tenantId,
      user: { id: limited.userId },
      features: runtime?.features ?? [],
      db: ws.db,
      actor: principal.actor,
    });
    expect(principal.policy).toEqual(access.policy);
    // The admin's principal sees the amount, as the admin's request does.
    const admin = await principalOf(
      ws.db,
      { kind: 'user', userId: ws.members.admin.userId, roleId: null },
      'wf-principal-test',
    );
    expect((await admin.store.get(DEAL, dealId)).values).toHaveProperty(AMOUNT, {
      amount: 1234,
      currency: 'EUR',
    });
  });

  it('a member removed since: principal_gone', async () => {
    const mover = ws.mover;
    const ref = { kind: 'user' as const, userId: mover.userId, roleId: null };
    await expect(principalOf(ws.db, ref, 'wf-principal-test')).resolves.toMatchObject({
      kind: 'user',
    });
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        mover.userId,
      ]),
    );
    expect(await failureOf(principalOf(ws.db, ref, 'wf-principal-test'))).toBe('principal_gone');
    // A user who never was a member, and no user at all.
    expect(
      await failureOf(
        principalOf(ws.db, { kind: 'user', userId: newId(), roleId: null }, 'wf-principal-test'),
      ),
    ).toBe('principal_gone');
    expect(
      await failureOf(
        principalOf(ws.db, { kind: 'user', userId: null, roleId: null }, 'wf-principal-test'),
      ),
    ).toBe('principal_gone');
  });
});

describe('a role principal', () => {
  it('decides as buildServicePolicy of the published role, and its actor has no user', async () => {
    const principal = await principalOf(
      ws.db,
      { kind: 'role', userId: null, roleId: LIMITED_ROLE },
      'wf-principal-role',
    );
    const effective = effectiveConfig(await loadConfigInput(ws.tenantId));
    expect(principal).toMatchObject({ kind: 'role', userId: null, roleId: LIMITED_ROLE });
    expect(principal.policy).toEqual(buildServicePolicy(rolesOf(effective, [LIMITED_ROLE])));
    expect(principal.actor).toEqual({
      userId: null,
      staffId: null,
      requestId: 'wf-principal-role',
    });
    const row = await principal.store.get(DEAL, dealId);
    expect(row.values).toHaveProperty(NAME, 'Principal deal');
    expect(row.values).not.toHaveProperty(AMOUNT);
  });

  it('a role removed by a later published version: role_gone', async () => {
    const ref = { kind: 'role' as const, userId: null, roleId: DOOMED_ROLE };
    await expect(principalOf(ws.db, ref, 'wf-principal-role')).resolves.toMatchObject({
      roleId: DOOMED_ROLE,
    });
    const published = await getPublished(ws.db);
    if (!published) throw new Error('no published version');
    const doc = published.doc as { schemaVersion: number; objects: { id: string }[] };
    await commitVersion(
      ws.db,
      { userId: null, staffId: null, requestId: 'wf-principal-role' },
      {
        source: 'upgrade',
        expectedVersion: published.version,
        pins: published.pins,
        doc: { ...doc, objects: doc.objects.filter((o) => o.id !== DOOMED_ROLE) },
      },
    );
    expect(await failureOf(principalOf(ws.db, ref, 'wf-principal-role'))).toBe('role_gone');
    expect(
      await failureOf(
        principalOf(ws.db, { kind: 'role', userId: null, roleId: newId() }, 'wf-principal-role'),
      ),
    ).toBe('role_gone');
  });
});

describe('principalFor', () => {
  it('builds the run’s principal with the request id wf:<run id>:<step run id>', async () => {
    const runId = newId();
    const stepRunId = newId();
    const byUser = await principalFor(
      ws.db,
      {
        id: runId,
        principalKind: 'user',
        principalUserId: ws.members.viewer.userId,
        principalRoleId: null,
      },
      stepRunId,
    );
    expect(byUser.actor).toEqual({
      userId: ws.members.viewer.userId,
      staffId: null,
      requestId: `wf:${runId}:${stepRunId}`,
    });
    const byRole = await principalFor(
      ws.db,
      { id: runId, principalKind: 'role', principalUserId: null, principalRoleId: LIMITED_ROLE },
      stepRunId,
    );
    expect(byRole.actor).toEqual({
      userId: null,
      staffId: null,
      requestId: `wf:${runId}:${stepRunId}`,
    });
    expect(byRole.kind).toBe('role');
  });
});
