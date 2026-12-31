// Test support of checklists (track TPREP1): documents, a tenant for the store with an
// administrator acting in it, a workspace of signed-in people whose roles hold the grants given,
// and what the tables hold.
import type { ConfigObject } from '@erp/config';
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
import { createTestTenant, pollUntil, withConn } from '@erp/db/testing';
import type { RoleGrants } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import type { ChecklistDoc, ChecklistItem } from '@erp/preparation';
import type { RecordStore } from '@erp/records';
import {
  type ChecklistReader,
  publishTemplate,
  type SaveTemplateInput,
  type Subject,
  saveTemplate,
  startOnRecord,
  type TemplateAdmin,
  type TemplateRef,
} from '../../src/checklists/index.ts';
import { accessFor } from '../../src/context.ts';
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

/** Waits until somebody waits for a lock that the change of `tx` holds. */
export async function blockedBy(tx: TenantWriteTx): Promise<void> {
  const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
  await withConn('migrator', 'tenant', (c) =>
    pollUntil(async () => {
      const [row] = await c.query<{ waits: boolean }>(
        `select exists (select 1 from pg_stat_activity a
                         where $1::int = any(pg_blocking_pids(a.pid))) as waits`,
        [Number(own?.pid)],
      );
      return row?.waits === true;
    }),
  );
}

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

/** Switches another feature of one tenant on or off, beside those of `setChecklists`. */
export const setFeature = (tenantId: string, key: string, on: boolean): Promise<void> =>
  withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
    await c.query(
      `update platform.tenant_overrides set features = features || $2::jsonb
        where tenant_id = $1::uuid`,
      [tenantId, JSON.stringify({ [key]: on })],
    );
  });

export interface ChecklistOffice<Who extends string> {
  tenantId: string;
  host: string;
  db: TenantDb;
  users: Record<Who, string>;
  sessions: Record<Who, TestSession>;
}

/** The two record types of an office with records, and the name field of each. */
export const CAR = '0190f350-0000-7000-8000-0000000000a1';
export const CAR_NAME = '0190f350-0000-7000-8000-0000000000a2';
export const DEAL = '0190f350-0000-7000-8000-0000000000b1';
export const DEAL_NAME = '0190f350-0000-7000-8000-0000000000b2';

export type RecordRight = 'none' | 'read' | 'change';
/** What a role may do with every car and with every deal. */
export interface RecordRights {
  car: RecordRight;
  deal: RecordRight;
}

const typeObjects = (id: string, fieldId: string, key: string, name: string) =>
  [
    {
      ...{ id, kind: 'record_type', key, rev: 1 },
      body: {
        ...{ name: { en: name }, pluralName: { en: `${name}s` } },
        ...{ storage: 'json', labelFieldId: fieldId },
      },
    },
    {
      ...{ id: fieldId, kind: 'field', key: `${key}_name`, rev: 1 },
      body: { typeId: id, type: 'text', name: { en: 'Name' }, order: 10 },
    },
  ] as unknown as ConfigObject[];

function ruleOf(right: RecordRight) {
  const all = { allow: true };
  if (right === 'none') return {};
  return right === 'read' ? { read: all } : { read: all, create: all, update: all, delete: all };
}

/**
 * A workspace with the feature on and one signed-in member for each entry of `people`; with
 * `records` it has cars and deals, and each member's role the rights given there.
 */
export async function checklistOffice<Who extends string>(
  people: Record<Who, RoleGrants>,
  records?: Record<Who, RecordRights>,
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
      objects: [
        ...(records
          ? [
              ...typeObjects(CAR, CAR_NAME, 'x_car', 'Car'),
              ...typeObjects(DEAL, DEAL_NAME, 'x_deal', 'Deal'),
            ]
          : []),
        ...members.map(({ who, grants, roleId }) => ({
          ...{ id: roleId, kind: 'role' as const, key: `x_${who}`, rev: 1 },
          body: {
            ...{ name: { en: who }, grants },
            rules: records
              ? { [CAR]: ruleOf(records[who].car), [DEAL]: ruleOf(records[who].deal) }
              : {},
          },
        })),
      ],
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

// ---------- records and checklists of an office ----------

/** Who has which rights in the tests of who may read, change and start. */
export const RIGHTS = {
  /** Changes cars and deals. */
  owner: { car: 'change', deal: 'change' },
  /** Changes cars and reads no deal. */
  seller: { car: 'change', deal: 'none' },
  /** Reads cars and changes deals. */
  buyer: { car: 'read', deal: 'change' },
  /** Reads cars and nothing else. */
  viewer: { car: 'read', deal: 'none' },
  nobody: { car: 'none', deal: 'none' },
} as const satisfies Record<string, RecordRights>;
export type Role = keyof typeof RIGHTS;
export const ROLES = Object.keys(RIGHTS) as Role[];

export type RecordOffice = ChecklistOffice<Role>;
/** A workspace with cars, deals and one member for each of `RIGHTS`, without any grant. */
export const recordOffice = (): Promise<RecordOffice> =>
  checklistOffice(
    Object.fromEntries(ROLES.map((who) => [who, {}])) as Record<Role, RoleGrants>,
    RIGHTS,
  );

/** The name of a member as the callers below give it. */
export const nameOf = (who: Role): string => `Name of ${who}`;

/** A member as the procedures hand them to the functions, with the record store of a request. */
export async function callerOf(
  office: RecordOffice,
  who: Role,
  more: Partial<Actor> = {},
): Promise<ChecklistReader> {
  const { tenantId, db, users } = office;
  const actor: Actor = {
    ...{ userId: users[who], staffId: null, requestId: `checklists-test-${newId()}` },
    ...more,
  };
  const user = { id: users[who] };
  const features = [CHECKLISTS_FEATURE];
  const { store, schema, policy } = await accessFor({ tenantId, user, features, db, actor });
  const names = new Map(ROLES.map((role) => [users[role], nameOf(role)]));
  return {
    ...{ db, store, access: { schema, policy }, actor },
    people: async (ids) =>
      new Map(ids.flatMap((id) => (names.has(id) ? [[id, names.get(id) as string]] : []))),
  };
}

const newRecord = async (store: RecordStore, typeId: string, field: string, name: string) => ({
  typeId,
  id: (await store.create(typeId, { values: { [field]: name } })).id,
});
export const newCar = (c: ChecklistReader, name = 'Red car'): Promise<Subject> =>
  newRecord(c.store, CAR, CAR_NAME, name);
export const newDeal = (c: ChecklistReader, name = 'Big deal'): Promise<Subject> =>
  newRecord(c.store, DEAL, DEAL_NAME, name);

/** Who writes the templates of an office. */
export const templateAdmin = ({ db }: Pick<RecordOffice, 'db'>): TemplateAdmin => ({
  ...{ db, limits: {} },
  schema: { types: [{ id: CAR }, { id: DEAL }] } as unknown as TemplateAdmin['schema'],
  actor: { userId: null, staffId: null, requestId: 'checklists-test-templates' },
});
/** A published template (version 2 of its row); answers its id. */
export async function publishedTemplate(
  office: Pick<RecordOffice, 'db'>,
  more: Partial<SaveTemplateInput> = {},
): Promise<string> {
  const input = newTemplate(more);
  const admin = templateAdmin(office);
  await saveTemplate(admin, input);
  await publishTemplate(admin, { commandId: newId(), id: input.id, expectedVersion: 1 });
  return input.id;
}

/** The input of a start with a new id. */
export const startOf = (template: TemplateRef, subject: Subject) => ({
  ...{ commandId: newId(), id: newId() },
  ...{ template, subject },
});
/** Starts a checklist and answers its id. */
export async function started(
  c: ChecklistReader,
  template: TemplateRef,
  subject: Subject,
): Promise<string> {
  return (await startOnRecord(c, startOf(template, subject))).id;
}

/** Hangs a checklist on one more record, as the test's own row. */
export const hangOn = (tenantId: string, checklistId: string, { typeId, id }: Subject) =>
  stored(
    tenantId,
    `insert into tenant.checklist_subjects (tenant_id, type_id, record_id, checklist_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid)`,
    [typeId, id, checklistId],
  );

/** Puts a checklist into a state, as the test's own change of its row. */
export const putInState = (
  tenantId: string,
  checklistId: string,
  state: 'draft' | 'complete' | 'locked',
) =>
  stored(
    tenantId,
    `update tenant.checklists
        set state = case when $3::text = 'draft' then 'draft' else 'complete' end,
            completed_at = case when $3::text = 'draft' then null else now() end,
            locked_at = case when $3::text = 'locked' then now() end,
            locked_by_type = case when $3::text = 'locked' then $2::uuid end,
            locked_by_id = case when $3::text = 'locked' then $2::uuid end
      where tenant_id = $1::uuid and id = $2::uuid`,
    [checklistId, state],
  );
/**
 * Two answers to `damage` side by side, as the test's own rows: `ok` of nobody who is a member and
 * `fail` beside it. The checklist and the answer have version 2 afterwards.
 */
export async function disagreeOn(tenantId: string, checklistId: string): Promise<void> {
  const at = '2026-05-06T07:08:09.123Z';
  const rival = { state: 'fail', value: null, note: null, by: newId(), linkId: null };
  await stored(
    tenantId,
    `update tenant.checklists set version = 2 where tenant_id = $1::uuid and id = $2::uuid`,
    [checklistId],
  );
  await stored(
    tenantId,
    `insert into tenant.checklist_answers
       (tenant_id, checklist_id, item_key, state, answered_by, answered_at, rival, version)
     values ($1::uuid, $2::uuid, 'damage', 'ok', $3::uuid, $4::timestamptz, $5::text::jsonb, 2)`,
    [checklistId, newId(), at, JSON.stringify({ ...rival, at, version: 2 })],
  );
}
/** Gives a checklist to a person to fill in. */
export const giveTo = (tenantId: string, checklistId: string, userId: string | null) =>
  stored(
    tenantId,
    'update tenant.checklists set filler_id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
    [checklistId, userId],
  );

/** A photo as the test writes it. */
export interface PhotoSpec {
  /** The state of its file, default `clean`; null: there is no file any more. */
  scan?: 'scanning' | 'clean' | 'infected' | 'failed' | null;
  link?: string;
  setAside?: string;
  /** A file the checklist let go. */
  released?: boolean;
}
let photoPosition = 0;
/**
 * A photo of a checklist with its file as the checklist keeps it, as the test's own rows, whatever
 * state the checklist is in and however many it has.
 */
export async function photoOf(
  tenantId: string,
  checklistId: string,
  itemKey: string,
  spec: PhotoSpec = {},
): Promise<{ id: string; fileId: string }> {
  const [id, fileId] = [newId(), newId()];
  const { scan = 'clean', link = null, setAside = null, released = false } = spec;
  if (scan !== null) {
    await stored(
      tenantId,
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, attached_at, detached_at)
       values ($1::uuid, $2::uuid, 'attachment', 'front.jpg', 'image/jpeg', 10, $3, now(),
               case when $4::boolean then now() end)`,
      [fileId, scan, released],
    );
  }
  photoPosition += 1;
  await stored(
    tenantId,
    `insert into tenant.checklist_photos
       (tenant_id, id, checklist_id, item_key, file_id, position, link_id, set_aside_at,
        set_aside_reason)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::int, $7::uuid,
             case when $8::text is not null then now() end, $8::text)`,
    [id, checklistId, itemKey, fileId, photoPosition, link, setAside],
  );
  return { id, fileId };
}

/** How many checklists the workspace has. */
export const checklistCount = async (tenantId: string): Promise<number> => {
  const [row] = await stored<{ n: number }>(
    tenantId,
    'select count(*)::int as n from tenant.checklists where tenant_id = $1::uuid',
  );
  return Number(row?.n);
};
