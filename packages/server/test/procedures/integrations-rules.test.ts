// `integrations.rules.*` (TINTS10; autobuild/SPEC.md Q37.76, Q37.72; docs/design/part-37.md
// section 3): the valid calls with their audit rows and events, the version check, and the save
// check: a rule can never push what its saver could not read, nor run as a role wider than the
// saver. A mapping or condition naming a field hidden from the saver or from the role is
// `unknown_field`, a type-mismatched condition is the record store's `type_mismatch`, a saver who
// does not hold all of the role is `run_as_exceeds` (also when only the role's conditions exceed),
// another tenant's connection is `connection_missing`, a vendor's feature off is `feature_off`, a
// role that reads nothing of the type is `role_reads_nothing`; `update` cannot move a rule to
// another connection, object or type, and no answer holds a token.
import { type ConfigObject, effectiveConfig, rolesOf } from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import type { Actor } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { coverIssues } from '@erp/permissions';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import type { Expr } from '@erp/records/expr';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { conditionIssues, publishedHolder } from '../../src/workflows/publish-check.ts';
import { addConnection } from '../integrations/fake-vendors.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from './support.ts';

/** Reads deals whose name starts with `Sync`, never their amount. */
const SYNC_ROLE = '0190f300-0000-7000-8000-00000000fa01';
/** Reads no type at all. */
const BLIND_ROLE = '0190f300-0000-7000-8000-00000000fa02';
/** Reads every deal and every field of it. */
const FULL_ROLE = '0190f300-0000-7000-8000-00000000fa03';
/** The saver's own role: may edit workflows; reads every deal, never its probability. */
const SAVER_ROLE = '0190f300-0000-7000-8000-00000000fa04';
/** Reads the deals whose probability is over 10 and hides the probability: a condition wider than the saver. */
const COND_HIDDEN_ROLE = '0190f300-0000-7000-8000-00000000fa05';
/** Reads the deals in stage `lead` and hides the probability: the saver holds all of it. */
const COND_VISIBLE_ROLE = '0190f300-0000-7000-8000-00000000fa06';

const TOKEN = 'tok-rules-planted-4e9b1a';
const B_TOKEN = 'tok-rules-planted-b-77c0d2';

const expr = (root: Expr['root']): Expr => ({ v: 1, root });

const role = (id: string, key: string, body: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: {}, ...body },
  }) as ConfigObject;

const roles: ConfigObject[] = [
  role(SYNC_ROLE, 'x_rules_sync', {
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'startsWith', left: { field: NAME }, right: { value: 'Sync' } }),
        },
        fields: { [AMOUNT]: 'hidden' },
      },
    },
  }),
  role(BLIND_ROLE, 'x_rules_blind', {}),
  role(FULL_ROLE, 'x_rules_full', { rules: { [DEAL]: { read: { allow: true } } } }),
  role(SAVER_ROLE, 'x_rules_saver', {
    grants: { 'config.edit.workflows': true },
    rules: { [DEAL]: { read: { allow: true }, fields: { [PROBABILITY]: 'hidden' } } },
  }),
  role(COND_HIDDEN_ROLE, 'x_rules_cond_hidden', {
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'gt', left: { field: PROBABILITY }, right: { value: 10 } }),
        },
        fields: { [PROBABILITY]: 'hidden' },
      },
    },
  }),
  role(COND_VISIBLE_ROLE, 'x_rules_cond_visible', {
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({ op: 'eq', left: { field: STAGE }, right: { value: 'lead' } }),
        },
        fields: { [PROBABILITY]: 'hidden' },
      },
    },
  }),
];

interface Issue {
  path: string;
  code: string;
}
interface RuleItem {
  id: string;
  name: string;
  connectionId: string;
  object: string;
  typeId: string;
  events: string[];
  roleId: string;
  mapping: { source: string; target: string; transform?: string }[];
  conditions: unknown;
  active: boolean;
  version: number;
  updatedAt: string;
}

const actor: Actor = { userId: null, staffId: null, requestId: 'integrations-rules-test' };
const app = testApp();
let ws: Workspace;
/** Another tenant with a hubspot connection of its own. */
let other: Workspace;
let hubspot: string;
let housecall: string;
let otherHubspot: string;
/** Every answer of this file, to prove that none holds a token. */
const answers: string[] = [];

async function setFeatures(tenantId: string, features: Record<string, boolean>): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of Object.keys(features)) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features`,
      [tenantId, JSON.stringify(features)],
    );
  });
}

/** Runs `text` in the workspace's tenant as the migrator, which reads every tenant table. */
const asMigrator = <T>(text: string, params: unknown[] = [], w: Workspace = ws): Promise<T[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });

type Who = 'admin' | 'limited' | 'viewer';
const call = async <T = unknown>(
  procedure: string,
  input?: unknown,
  who: Who = 'admin',
  w: Workspace = ws,
) => {
  const res = await answer<T>(app.as(w.members[who].session, w.host).call(procedure, input));
  answers.push(JSON.stringify(res.data));
  return res;
};
const issuesOf = (data: unknown): Issue[] =>
  ((data as { data?: { issues?: Issue[] } }).data?.issues ?? []) as Issue[];
const reasonOf = (data: unknown): string | undefined =>
  (data as { data?: { reason?: string } }).data?.reason;

/** A valid create input: deals to HubSpot contacts, read as the sync role. */
const ruleInput = (over: Record<string, unknown> = {}) => ({
  name: 'Deals to HubSpot',
  connectionId: hubspot,
  object: 'contacts',
  typeId: DEAL,
  events: ['created', 'updated'],
  roleId: SYNC_ROLE,
  mapping: [{ source: NAME, target: 'firstname' }],
  ...over,
});

const listed = async (): Promise<RuleItem[]> => {
  const res = await call<{ items: RuleItem[] }>('integrations.rules.list');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.items;
};

const create = (over: Record<string, unknown> = {}, who: Who = 'admin') =>
  call<{ id: string; version: number }>('integrations.rules.create', ruleInput(over), who);

/** Asserts a refusal of the save check with exactly these issues (in any order). */
async function refused(over: Record<string, unknown>, want: Issue[], who: Who = 'admin') {
  const res = await create(over, who);
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  const sort = (xs: Issue[]) =>
    [...xs].sort((a, b) => (a.path + a.code < b.path + b.code ? -1 : 1));
  expect(sort(issuesOf(res.data))).toEqual(sort(want));
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', roles);
  other = await crmWorkspace('standard');
  for (const w of [ws, other]) {
    await setFeatures(w.tenantId, { 'integrations.core': true, 'integrations.hubspot': true });
  }
  // The `limited` member saves as SAVER_ROLE: may edit workflows, never sees the probability.
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [SAVER_ROLE]);
  hubspot = await addConnection(ws.db, actor, {
    connector: 'hubspot',
    secrets: { token: TOKEN },
  });
  // Housecall Pro's feature key stays off for the tenant (`addConnection` names it itself).
  housecall = await addConnection(ws.db, actor, {
    connector: 'housecall_pro',
    secrets: { apiKey: TOKEN },
  });
  otherHubspot = await addConnection(other.db, actor, {
    connector: 'hubspot',
    secrets: { token: B_TOKEN },
  });
}, 180_000);

describe('integrations.rules: the valid calls', () => {
  let id: string;

  it('create adds a rule with the saver, its audit row and its event', async () => {
    const conditions = expr({ op: 'eq', left: { field: STAGE }, right: { value: 'lead' } });
    const res = await create({ conditions });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.version).toBe(1);
    id = res.data.id;
    const item = (await listed()).find((r) => r.id === id);
    expect(item).toMatchObject({
      id,
      name: 'Deals to HubSpot',
      connectionId: hubspot,
      object: 'contacts',
      typeId: DEAL,
      events: ['created', 'updated'],
      roleId: SYNC_ROLE,
      mapping: [{ source: NAME, target: 'firstname' }],
      conditions,
      active: true,
      version: 1,
    });
    const [row] = await asMigrator<{ created_by: string | null }>(
      'select created_by::text from tenant.integration_sync_rules where id = $1::uuid',
      [id],
    );
    expect(row?.created_by).toBe(ws.members.admin.userId);
    const audit = await asMigrator<{ action: string; actor_user_id: string; detail: unknown }>(
      `select action, actor_user_id::text, detail from tenant.audit_log
        where object_id = $1 order by at`,
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual(['integrations.rule.create']);
    expect(audit[0]?.actor_user_id).toBe(ws.members.admin.userId);
    const events = await asMigrator<{ payload: unknown }>(
      `select payload from tenant.outbox where topic = 'integrations.rule.saved'
        and payload->>'id' = $1`,
      [id],
    );
    expect(events.map((e) => e.payload)).toEqual([{ id }]);
  });

  it('create with the id the client made; the same id again is CONFLICT', async () => {
    const own = newId();
    const made = await create({ id: own });
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect(made.data.id).toBe(own);
    const again = await create({ id: own });
    expect(again.status).toBe(409);
    expect(reasonOf(again.data)).toBe('id_taken');
  });

  it('update changes the rule at its version and runs the save check again', async () => {
    const res = await call<{ version: number }>('integrations.rules.update', {
      id,
      version: 1,
      name: 'Renamed',
      events: ['updated'],
      roleId: COND_VISIBLE_ROLE,
      mapping: [
        { source: NAME, target: 'firstname', transform: 'first_name' },
        { source: NAME, target: 'lastname', transform: 'last_name' },
      ],
      conditions: null,
      active: false,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.version).toBe(2);
    const item = (await listed()).find((r) => r.id === id);
    expect(item).toMatchObject({
      name: 'Renamed',
      connectionId: hubspot,
      object: 'contacts',
      typeId: DEAL,
      events: ['updated'],
      roleId: COND_VISIBLE_ROLE,
      conditions: null,
      active: false,
      version: 2,
    });
    expect(item?.mapping).toHaveLength(2);
    const audit = await asMigrator<{ action: string }>(
      'select action from tenant.audit_log where object_id = $1 order by at',
      [id],
    );
    expect(audit.map((a) => a.action)).toEqual([
      'integrations.rule.create',
      'integrations.rule.update',
    ]);
  });

  it('update at a stale version is CONFLICT, and so is remove', async () => {
    const stale = await call('integrations.rules.update', { id, version: 1, name: 'Stale' });
    expect(stale.status).toBe(409);
    expect(reasonOf(stale.data)).toBe('version');
    const gone = await call('integrations.rules.remove', { id, version: 1 });
    expect(gone.status).toBe(409);
    expect((await listed()).find((r) => r.id === id)?.name).toBe('Renamed');
  });

  it('update refused by the save check changes nothing', async () => {
    const res = await call('integrations.rules.update', { id, version: 2, roleId: BLIND_ROLE });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'roleId', code: 'role_reads_nothing' }]);
    expect((await listed()).find((r) => r.id === id)?.roleId).toBe(COND_VISIBLE_ROLE);
  });

  it('remove deletes the rule; its journal rows stay', async () => {
    const recordId = newId();
    await asMigrator(
      `insert into tenant.integration_events (tenant_id, id, rule_id, record_id, type_id, event,
         idempotency_key)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, 'created', $6)`,
      [ws.tenantId, newId(), id, recordId, DEAL, `${newId()}:${id}`],
    );
    const res = await call('integrations.rules.remove', { id, version: 2 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    expect((await listed()).some((r) => r.id === id)).toBe(false);
    const journal = await asMigrator(
      'select id from tenant.integration_events where rule_id = $1',
      [id],
    );
    expect(journal).toHaveLength(1);
    const events = await asMigrator<{ payload: unknown }>(
      `select payload from tenant.outbox where topic = 'integrations.rule.removed'
        and payload->>'id' = $1`,
      [id],
    );
    expect(events.map((e) => e.payload)).toEqual([{ id }]);
    const again = await call('integrations.rules.remove', { id, version: 2 });
    expect(again.status).toBe(404);
  });

  it('a member without the grant config.edit.workflows is FORBIDDEN', async () => {
    expect((await call('integrations.rules.list', undefined, 'viewer')).status).toBe(403);
    expect((await create({}, 'viewer')).status).toBe(403);
  });

  it('a saver who is not an administrator saves a rule as a role they hold all of', async () => {
    const res = await create({ roleId: COND_VISIBLE_ROLE }, 'limited');
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });
});

describe('integrations.rules: the save check', () => {
  it('a mapping naming a field hidden from the role is unknown_field', async () => {
    // The admin reads the amount; the sync role hides it.
    await refused({ mapping: [{ source: AMOUNT, target: 'firstname' }] }, [
      { path: 'mapping.0.source', code: 'unknown_field' },
    ]);
  });

  it('a mapping naming a field hidden from the saver is unknown_field', async () => {
    // The saver never sees the probability; the full role does (so the saver does not hold it).
    await refused(
      { roleId: FULL_ROLE, mapping: [{ source: PROBABILITY, target: 'firstname' }] },
      [
        { path: 'mapping.0.source', code: 'unknown_field' },
        { path: 'roleId', code: 'run_as_exceeds' },
      ],
      'limited',
    );
    // As a role that hides it too, the field is still unknown and the saver holds the role.
    await refused(
      { roleId: COND_VISIBLE_ROLE, mapping: [{ source: PROBABILITY, target: 'firstname' }] },
      [{ path: 'mapping.0.source', code: 'unknown_field' }],
      'limited',
    );
  });

  it('a mapping naming no field of the type, or no target of the object, is refused', async () => {
    await refused({ mapping: [{ source: newId(), target: 'no_such_target!' }] }, [
      { path: 'mapping.0.target', code: 'invalid_format' },
    ]);
    await refused({ mapping: [{ source: newId(), target: 'firstname' }] }, [
      { path: 'mapping.0.source', code: 'unknown_field' },
    ]);
    await refused({ object: 'deals', mapping: [{ source: NAME, target: 'description' }] }, [
      { path: 'mapping.required.dealname', code: 'missing_required' },
    ]);
  });

  it('a condition naming a field hidden from the role is unknown_field', async () => {
    const conditions = expr({
      op: 'gt',
      left: { field: AMOUNT },
      right: { value: { amount: 1, currency: 'EUR' } },
    });
    await refused({ conditions }, [{ path: 'conditions', code: 'unknown_field' }]);
  });

  it('a condition naming a field hidden from the saver is unknown_field', async () => {
    const conditions = expr({ op: 'gt', left: { field: PROBABILITY }, right: { value: 5 } });
    await refused(
      { roleId: COND_VISIBLE_ROLE, conditions },
      [{ path: 'conditions', code: 'unknown_field' }],
      'limited',
    );
  });

  it('a condition of a field no type has is unknown_field', async () => {
    const conditions = expr({ op: 'eq', left: { field: newId() }, right: { value: 'x' } });
    await refused({ conditions }, [{ path: 'conditions', code: 'unknown_field' }]);
  });

  it('a type-mismatched condition is type_mismatch, a malformed one invalid_shape', async () => {
    const conditions = expr({ op: 'eq', left: { field: NAME }, right: { value: 5 } });
    await refused({ conditions }, [{ path: 'conditions', code: 'type_mismatch' }]);
    await refused({ conditions: { v: 1, root: { op: 'nope' } } }, [
      { path: 'conditions', code: 'invalid_shape' },
    ]);
  });

  it('a saver who does not hold all of the role is run_as_exceeds', async () => {
    await refused({ roleId: FULL_ROLE }, [{ path: 'roleId', code: 'run_as_exceeds' }], 'limited');
  });

  it('run_as_exceeds also when only the role’s conditions exceed the saver', async () => {
    // The role hides what the saver hides and reads fewer deals (coverIssues finds nothing), but
    // its condition names the probability, which the saver cannot see (conditionIssues).
    const published = await loadConfigInput(ws.tenantId);
    const stack = { layers: published.layers, doc: published.doc };
    const saverId = ws.members.limited.userId;
    const holder = publishedHolder(stack, await getUserRoleIds(ws.db, saverId), saverId, null);
    const [condRole] = rolesOf(effectiveConfig(stack), [COND_HIDDEN_ROLE]);
    if (condRole === undefined) throw new Error('no role');
    expect(coverIssues(holder, condRole)).toEqual([]);
    expect(conditionIssues(holder, condRole).length).toBeGreaterThan(0);
    await refused(
      { roleId: COND_HIDDEN_ROLE },
      [{ path: 'roleId', code: 'run_as_exceeds' }],
      'limited',
    );
    // The same role with a condition on a field the saver reads is held.
    const held = await create({ roleId: COND_VISIBLE_ROLE }, 'limited');
    expect(held.status, JSON.stringify(held.data)).toBe(200);
  });

  it('a role that reads nothing of the type is role_reads_nothing; a gone one role_gone', async () => {
    await refused({ roleId: BLIND_ROLE }, [{ path: 'roleId', code: 'role_reads_nothing' }]);
    await refused({ roleId: newId() }, [{ path: 'roleId', code: 'role_gone' }]);
  });

  it('a type that is not in the published schema is unknown_type', async () => {
    await refused({ typeId: newId() }, [{ path: 'typeId', code: 'unknown_type' }]);
  });

  it('another tenant’s connection is connection_missing, and its row is unchanged', async () => {
    const before = await asMigrator(
      'select * from tenant.integration_connections where id = $1::uuid',
      [otherHubspot],
      other,
    );
    await refused({ connectionId: otherHubspot }, [
      { path: 'connectionId', code: 'connection_missing' },
    ]);
    await refused({ connectionId: newId() }, [
      { path: 'connectionId', code: 'connection_missing' },
    ]);
    const after = await asMigrator(
      'select * from tenant.integration_connections where id = $1::uuid',
      [otherHubspot],
      other,
    );
    expect(after).toEqual(before);
    const rules = await asMigrator('select id from tenant.integration_sync_rules', [], other);
    expect(rules).toEqual([]);
  });

  it('another tenant’s rule is not found by update or remove', async () => {
    const theirs = await call<{ id: string }>(
      'integrations.rules.create',
      ruleInput({ connectionId: otherHubspot, roleId: COND_VISIBLE_ROLE }),
      'admin',
      other,
    );
    // The other tenant has no such role: the check refuses it there too.
    expect(theirs.status).toBe(422);
    const id = newId();
    await asMigrator(
      `insert into tenant.integration_sync_rules (tenant_id, id, name, connection_id, object,
         type_id, events, role_id, mapping)
       values ($1::uuid, $2::uuid, 'B rule', $3::uuid, 'contacts', $4::uuid,
         array['created']::text[], $5::uuid, '[]'::jsonb)`,
      [other.tenantId, id, otherHubspot, DEAL, newId()],
      other,
    );
    expect((await call('integrations.rules.update', { id, version: 1, name: 'Mine' })).status).toBe(
      404,
    );
    expect((await call('integrations.rules.remove', { id, version: 1 })).status).toBe(404);
    expect((await listed()).some((r) => r.id === id)).toBe(false);
    const [row] = await asMigrator<{ name: string; version: number }>(
      'select name, version from tenant.integration_sync_rules where id = $1::uuid',
      [id],
      other,
    );
    expect(row).toEqual({ name: 'B rule', version: 1 });
  });

  it('a connection whose vendor feature is off is feature_off', async () => {
    await refused(
      {
        connectionId: housecall,
        object: 'customers',
        mapping: [{ source: NAME, target: 'first_name' }],
      },
      [{ path: 'connectionId', code: 'feature_off' }],
    );
  });

  it('an object the adapter does not have is unknown_object', async () => {
    await refused({ object: 'tickets' }, [{ path: 'object', code: 'unknown_object' }]);
  });

  it('update runs the save check with the caller as the saver, not the rule’s first saver', async () => {
    // The administrator saves a rule as the full role (which reads the probability) mapping the
    // amount; a saver who never sees the probability may not change it, not even its name, and
    // may not point it at a field hidden from them.
    const full = await create({ roleId: FULL_ROLE });
    expect(full.status, JSON.stringify(full.data)).toBe(200);
    const renamed = await call(
      'integrations.rules.update',
      { id: full.data.id, version: 1, name: 'Mine now' },
      'limited',
    );
    expect(renamed.status, JSON.stringify(renamed.data)).toBe(422);
    expect(issuesOf(renamed.data)).toEqual([{ path: 'roleId', code: 'run_as_exceeds' }]);
    const held = await create({ roleId: COND_VISIBLE_ROLE });
    expect(held.status, JSON.stringify(held.data)).toBe(200);
    const hiddenSource = await call(
      'integrations.rules.update',
      { id: held.data.id, version: 1, mapping: [{ source: PROBABILITY, target: 'firstname' }] },
      'limited',
    );
    expect(hiddenSource.status, JSON.stringify(hiddenSource.data)).toBe(422);
    expect(issuesOf(hiddenSource.data)).toEqual([
      { path: 'mapping.0.source', code: 'unknown_field' },
    ]);
    const hiddenCondition = await call(
      'integrations.rules.update',
      {
        id: held.data.id,
        version: 1,
        conditions: expr({ op: 'gt', left: { field: PROBABILITY }, right: { value: 5 } }),
      },
      'limited',
    );
    expect(hiddenCondition.status).toBe(422);
    expect(issuesOf(hiddenCondition.data)).toEqual([{ path: 'conditions', code: 'unknown_field' }]);
    const items = await listed();
    expect(items.find((r) => r.id === full.data.id)).toMatchObject({
      name: 'Deals to HubSpot',
      version: 1,
    });
    expect(items.find((r) => r.id === held.data.id)).toMatchObject({
      mapping: [{ source: NAME, target: 'firstname' }],
      conditions: null,
      version: 1,
    });
  });

  it('update cannot change the connection, the object or the type', async () => {
    const made = await create();
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const id = made.data.id;
    for (const moved of [{ connectionId: housecall }, { object: 'deals' }, { typeId: newId() }]) {
      const res = await call('integrations.rules.update', { id, version: 1, ...moved });
      expect(res.status, JSON.stringify(moved)).toBe(400);
    }
    const item = (await listed()).find((r) => r.id === id);
    expect(item).toMatchObject({
      connectionId: hubspot,
      object: 'contacts',
      typeId: DEAL,
      version: 1,
    });
  });
});

describe('integrations.rules: no answer holds a token', () => {
  it('neither tenant’s token is in any answer of this file', async () => {
    await listed();
    expect(answers.length).toBeGreaterThan(20);
    for (const text of answers) {
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(B_TOKEN);
      expect(text).not.toContain('secret_box');
    }
  });
});
