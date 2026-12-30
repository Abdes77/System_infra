// Test support of checklists (track TPREP1): documents, a tenant for the store with an
// administrator acting in it, a workspace of signed-in people whose roles hold the grants given,
// and what the tables hold.
import { commitVersion } from '@erp/config/server';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  OUTBOX_SOURCE,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import type { RoleGrants } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import type { ChecklistDoc, ChecklistItem } from '@erp/preparation';
import type { SaveTemplateInput, TemplateAdmin } from '../../src/checklists/index.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

// ---------- documents ----------

/** A point that is fine or not. */
export const point = (
  key: string,
  label = key,
  more: Partial<ChecklistItem> = {},
): ChecklistItem => ({
  key,
  kind: 'check',
  label: { en: label },
  help: null,
  required: true,
  ...more,
});
/** A choice of the options `{ key: label }`. */
export const choice = (key: string, options: Record<string, string>): ChecklistItem =>
  point(key, key, {
    kind: 'choice',
    options: Object.entries(options).map(([option, en]) => ({ key: option, label: { en } })),
  });
/** A document of one section with these points. */
export const docOf = (...items: ChecklistItem[]): ChecklistDoc => ({
  format: 1,
  sections: [{ key: 'all', label: { en: 'All' }, items }],
});

// ---------- a tenant for the store ----------

/** The one record type the store's tests know. */
export const TYPE = '0190f350-0000-7000-8000-000000000001';

export interface StoreTenant extends TemplateAdmin {
  tenantId: string;
  userId: string;
}

/**
 * A new tenant and an administrator acting in it; no sign-in, no configuration. It has written once:
 * the first write of a tenant makes its row in `hosting`, and every other write waits for that one,
 * so calls "at once" in a tenant without it would come one after the other.
 */
export async function storeTenant(limits: Record<string, number> = {}): Promise<StoreTenant> {
  const { tenantId } = await createTestTenant();
  const userId = newId();
  const t: StoreTenant = {
    tenantId,
    userId,
    db: getTenantDb(tenantId),
    actor: { userId, staffId: null, requestId: `checklists-test-${userId}` },
    schema: { types: [{ id: TYPE }] } as unknown as TemplateAdmin['schema'],
    limits,
  };
  await inChange(t, async () => {});
  return t;
}

/** The input of a save of a new template; `more` changes it. */
export const newTemplate = (more: Partial<SaveTemplateInput> = {}): SaveTemplateInput => ({
  commandId: newId(),
  id: newId(),
  expectedVersion: null,
  name: { en: 'Arrival' },
  typeIds: [],
  classKeys: [],
  doc: docOf(point('damage')),
  ...more,
});

/** One change of a module, in which it calls our functions. */
export const inChange = <T>(
  t: Pick<StoreTenant, 'db' | 'actor'>,
  run: (c: { tx: TenantWriteTx; actor: Actor }) => Promise<T>,
): Promise<T> =>
  commitChange(t.db, {
    actor: t.actor,
    action: 'checklists_test.change',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => run({ tx, actor: t.actor }),
    audit: () => ({}),
    events: () => [{ topic: 'checklists_test.noise', payload: {} }],
  });

// ---------- what the tables hold ----------

/** Rows of a query as the migrator reads them; `$1` is the tenant id. */
export const stored = <R>(tenantId: string, sql: string, params: unknown[] = []): Promise<R[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = (await c.query(sql, [tenantId, ...params])) as R[];
    await c.query('commit');
    return rows;
  });

export interface StoredVersion {
  id: string;
  templateId: string;
  number: number | null;
  sha256: string | null;
  by: string | null;
  published: boolean;
}
/** Every version of the tenant's templates, a draft last. */
export const versionsOf = (tenantId: string): Promise<StoredVersion[]> =>
  stored(
    tenantId,
    `select id::text as id, template_id::text as "templateId", number, sha256,
            published_by::text as by, published_at is not null as published
       from tenant.checklist_template_versions where tenant_id = $1::uuid
      order by template_id, number nulls last`,
  );

export const templateCount = async (tenantId: string): Promise<number> => {
  const [row] = await stored<{ n: number }>(
    tenantId,
    'select count(*)::int as n from tenant.checklist_templates where tenant_id = $1::uuid',
  );
  return Number(row?.n);
};

/** The audit rows and the events about templates, the oldest first. */
export async function trailOf(tenantId: string) {
  const [audit, events] = await Promise.all([
    stored<{ action: string; by: string | null; detail: Record<string, unknown> }>(
      tenantId,
      `select action, actor_user_id::text as by, detail from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and action like 'checklist.%' order by id`,
    ),
    stored<{ payload: Record<string, unknown> }>(
      tenantId,
      `select payload from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic = 'checklist.template.changed' order by id`,
    ),
  ]);
  return { audit, events };
}

// ---------- a workspace with people ----------

export const CHECKLISTS_FEATURE = 'checklists.core';

/** Switches the feature of one tenant on or off, and sets limits of its own. */
export async function setChecklists(
  tenantId: string,
  on: boolean,
  limits: Record<string, number> = {},
): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      CHECKLISTS_FEATURE,
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features, limits)
       values ($1::uuid, $2::jsonb, $3::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || excluded.features,
             limits = platform.tenant_overrides.limits || excluded.limits`,
      [tenantId, JSON.stringify({ [CHECKLISTS_FEATURE]: on }), JSON.stringify(limits)],
    );
  });
}

export interface ChecklistOffice<Who extends string> {
  tenantId: string;
  host: string;
  db: TenantDb;
  users: Record<Who, string>;
  sessions: Record<Who, TestSession>;
}

/** A workspace with the feature on and one signed-in member for each entry of `people`. */
export async function checklistOffice<Who extends string>(
  people: Record<Who, RoleGrants>,
): Promise<ChecklistOffice<Who>> {
  const subdomain = unique('chk');
  const seedActor: Actor = { userId: null, staffId: null, requestId: 'checklists-office' };
  const members = (Object.entries(people) as [Who, RoleGrants][]).map(([who, grants]) => ({
    ...{ who, grants, roleId: newId() },
    email: `${who}.${subdomain}@checklists.example.test`,
  }));
  const seeded = await seedTenant({
    subdomain,
    plan: 'standard',
    users: members.map((m) => m.email),
  });
  const { tenantId, host } = seeded;
  const db = getTenantDb(tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: members.map(({ who, grants, roleId }) => ({
        ...{ id: roleId, kind: 'role' as const, key: `x_${who}`, rev: 1 },
        body: { name: { en: who }, grants, rules: {} },
      })),
    },
  });
  const users = {} as Record<Who, string>;
  const sessions = {} as Record<Who, TestSession>;
  for (const { who, email, roleId } of members) {
    users[who] = seeded.users[email] as string;
    await setUserRoles(db, seedActor, users[who], [roleId]);
    sessions[who] = await signInAs(email, host);
  }
  await setChecklists(tenantId, true);
  return { tenantId, host, db, users, sessions };
}
