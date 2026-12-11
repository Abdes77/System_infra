// The world of the isolation suite: two tenants, A (the attacker's) and B (the target), built
// the way the product builds them. Both share one record type with its fields and one role (same
// ids, as two tenants on one template have) and each has a record type, a field, a page, a role,
// records, an invitation, a subscription, a signup, a logo, an uploaded attachment, a staff access
// row, an `http` connection with a secret, an org unit, a group, a sending domain, a noted email
// send, a notification, a push subscription, a comment, a print template and a queued print
// output of its own. Push is configured for the suite: a VAPID pair of `pnpm push:keys`, the fake
// push service in a temp folder, and every push host resolving to a public address. Every name,
// value and address of B carries B's subdomain, so any
// answer that holds B's data shows it. Each tenant's owner also has three attachments no record
// holds (T03S21): an unfinished upload, one completed whose scan was never queued, and a clean one
// two days old that the daily sweep would remove.
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FEATURE_KEYS } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, listVersions, publish } from '@erp/config/server';
import { commitChange, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import {
  listGroups,
  listOrgUnits,
  saveGroup,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { recordTablesOf } from '@erp/records/testing';
import { generateVapidKeys } from '../../../../tools/push/keys.mjs';
import { storeFile } from '../../src/adapters/files.ts';
import { setPushLookup } from '../../src/adapters/push.ts';
import { createConnection } from '../../src/connectors/index.ts';
import { permissionsVersion } from '../../src/context.ts';
import { commitNotify } from '../../src/notifications/notify.ts';
import { subscribePush } from '../../src/notifications/push-subscriptions.ts';
import { createOutput } from '../../src/print/outputs.ts';
import { seedTenant, signInAs, type TestApp, type TestSession } from '../../src/testing.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';

export const APP_DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
export const APP_HOST = `app.${APP_DOMAIN}`;
/** The plan of the world's tenants: every tenant feature key. */
export const PLAN = 'isolation';

const actor = { userId: null, staffId: null, requestId: 'k1-isolation-seed' };
const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);
const en = (text: string) => ({ en: text });

export interface Tenant {
  ids: TenantIds;
  /** The tenant's subdomain: it is in every name, value and address of the tenant. */
  sentinel: string;
  db: TenantDb;
  /** The owner, signed in on the tenant's host. */
  owner: TestSession;
  /** The owner, signed in on `app.<domain>`. */
  ownerApp: TestSession;
  ownerEmail: string;
  /** The address of the member `ids.memberId` (holds the shared role, as the owner does). */
  memberEmail: string;
  /** Ids of this tenant alone (not shared with the other tenant): an answer to A never holds one. */
  ownIds: string[];
  /** A record type that exists only in the tenant's open draft. */
  draftTypeId: string;
}
export interface World {
  a: Tenant;
  b: Tenant;
  /** A member of both tenants, signed in on A's host. */
  dual: { userId: string; email: string; onA: TestSession };
  /** A user who is no member of B, signed in on B's host. */
  outsider: TestSession;
  shared: {
    sharedTypeId: string;
    nameFieldId: string;
    uniqueFieldId: string;
    refFieldId: string;
    /** A `multiReference` field of the shared type, pointing at the shared type (part 03). */
    multiRefFieldId: string;
    /** A `reference` field of the shared type with `onDelete: 'cascade'` (part 03). */
    cascadeFieldId: string;
    /** A `text` field of the shared type with `autoNumber` (part 03). */
    numberFieldId: string;
    /** An `attachment` field of the shared type (part 03). */
    attachmentFieldId: string;
    roleId: string;
  };
}

/** The plan `isolation` with every tenant feature key (keys added later are added here too), never `admin.core` or `staff`. */
async function ensurePlan(): Promise<void> {
  const features = FEATURE_KEYS.filter((key) => key !== 'admin.core' && key !== 'staff');
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      'insert into platform.plans (key, name) values ($1, $1) on conflict (key) do nothing',
      [PLAN],
    );
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
      await c.query(
        'insert into platform.plan_features (plan_key, feature_key) values ($1, $2) on conflict do nothing',
        [PLAN, key],
      );
    }
  });
}

/** The objects of a tenant's first configuration: the shared ones and its own. */
function provisionDoc(shared: World['shared'], own: Record<string, string>, sentinel: string) {
  const all = { allow: true };
  const rule = { read: all, create: all, update: all, delete: all };
  return {
    schemaVersion: 1,
    objects: [
      {
        id: shared.sharedTypeId,
        kind: 'record_type',
        key: 'x_item',
        rev: 1,
        body: {
          name: en('Item'),
          pluralName: en('Items'),
          storage: 'json',
          labelFieldId: shared.nameFieldId,
        },
      },
      {
        id: shared.nameFieldId,
        kind: 'field',
        key: 'x_name',
        rev: 1,
        body: { typeId: shared.sharedTypeId, type: 'text', name: en('Name'), order: 10 },
      },
      {
        id: shared.uniqueFieldId,
        kind: 'field',
        key: 'x_code',
        rev: 1,
        body: {
          typeId: shared.sharedTypeId,
          type: 'text',
          name: en('Code'),
          order: 15,
          unique: true,
        },
      },
      {
        id: shared.refFieldId,
        kind: 'field',
        key: 'x_link',
        rev: 1,
        body: {
          typeId: shared.sharedTypeId,
          type: 'reference',
          name: en('Link'),
          order: 20,
          targetTypeId: shared.sharedTypeId,
        },
      },
      {
        id: shared.multiRefFieldId,
        kind: 'field',
        key: 'x_links',
        rev: 1,
        body: {
          typeId: shared.sharedTypeId,
          type: 'multiReference',
          name: en('Links'),
          order: 25,
          targetTypeId: shared.sharedTypeId,
        },
      },
      {
        id: shared.cascadeFieldId,
        kind: 'field',
        key: 'x_parent',
        rev: 1,
        body: {
          typeId: shared.sharedTypeId,
          type: 'reference',
          name: en('Parent'),
          order: 30,
          targetTypeId: shared.sharedTypeId,
          onDelete: 'cascade',
        },
      },
      {
        id: shared.numberFieldId,
        kind: 'field',
        key: 'x_number',
        rev: 1,
        body: {
          typeId: shared.sharedTypeId,
          type: 'text',
          name: en('Number'),
          order: 35,
          autoNumber: { prefix: 'N-', digits: 5 },
        },
      },
      {
        id: shared.attachmentFieldId,
        kind: 'field',
        key: 'x_files',
        rev: 1,
        body: {
          typeId: shared.sharedTypeId,
          type: 'attachment',
          name: en('Files'),
          order: 40,
        },
      },
      {
        id: shared.roleId,
        kind: 'role',
        key: 'x_admin',
        rev: 1,
        body: {
          name: en('Admin'),
          grants: { customize: true, manageMembers: true },
          rules: { [shared.sharedTypeId]: rule, [own.typeId as string]: rule },
        },
      },
      {
        id: own.typeId,
        kind: 'record_type',
        key: 'x_own',
        rev: 1,
        body: {
          name: en(`${sentinel} type`),
          pluralName: en(`${sentinel} types`),
          storage: 'json',
        },
      },
      {
        id: own.fieldId,
        kind: 'field',
        key: 'x_own_field',
        rev: 1,
        body: { typeId: own.typeId, type: 'text', name: en(`${sentinel} field`), order: 10 },
      },
      {
        id: own.roleId,
        kind: 'role',
        key: 'x_own_role',
        rev: 1,
        body: { name: en(`${sentinel} role`), grants: {}, rules: {} },
      },
      {
        id: own.pageId,
        kind: 'page',
        key: 'x_own_page',
        rev: 1,
        body: {
          title: en(`${sentinel} page`),
          params: [],
          vars: [],
          root: { id: newId(), type: 'text', v: 1, settings: { text: en(`${sentinel} text`) } },
        },
      },
      {
        id: own.printPageId,
        kind: 'page',
        key: 'x_own_print',
        rev: 1,
        body: {
          title: en(`${sentinel} print`),
          params: [{ name: 'id', type: 'id', required: true }],
          vars: [],
          feature: 'print.templates',
          root: {
            id: newId(),
            type: 'print.document',
            v: 1,
            settings: { typeId: shared.sharedTypeId },
            slots: {
              header: [],
              body: [
                {
                  id: newId(),
                  type: 'print.field',
                  v: 1,
                  settings: { fieldId: shared.nameFieldId },
                },
              ],
              footer: [],
            },
          },
        },
      },
      {
        id: own.printEmailPageId,
        kind: 'page',
        key: 'x_own_print_email',
        rev: 1,
        body: {
          title: en(`${sentinel} mail`),
          params: [{ name: 'id', type: 'id', required: true }],
          vars: [],
          feature: 'print.emails',
          root: {
            id: newId(),
            type: 'email.document',
            v: 1,
            settings: { typeId: shared.sharedTypeId, subject: en(`${sentinel} mail {= x_name }`) },
            slots: {
              body: [
                {
                  id: newId(),
                  type: 'print.field',
                  v: 1,
                  settings: { fieldId: shared.nameFieldId },
                },
              ],
            },
          },
        },
      },
    ],
  };
}

/** A record type of the tenant alone, added to its draft. */
const addTypeOp = (sentinel: string, key: string) => {
  const id = newId();
  return {
    id,
    op: {
      op: 'add' as const,
      object: {
        id,
        kind: 'record_type' as const,
        key,
        body: {
          name: en(`${sentinel} ${key}`),
          pluralName: en(`${sentinel} ${key}s`),
          storage: 'json',
        },
      },
    },
  };
};

/** A PNG signature followed by the sentinel: what `/api/files/:id` would leak. */
const logoBytes = (sentinel: string): Uint8Array =>
  new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...new TextEncoder().encode(sentinel),
  ]);

/**
 * An upload of `who` on `host` started as the product starts one: `files.uploadStart`, then the
 * bytes to the link (status `uploading`, not completed). The bytes and the name carry `label`.
 */
export async function startUpload(
  app: TestApp,
  who: TestSession,
  host: string,
  label: string,
): Promise<string> {
  const bytes = new TextEncoder().encode(`${label} upload`);
  const started = await app.as(who, host).call('files.uploadStart', {
    name: `${label}.txt`,
    size: bytes.byteLength,
    contentType: 'text/plain',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  if (started.status !== 200) {
    throw new Error(`world: files.uploadStart answered ${started.status}`);
  }
  const { fileId, upload } = started.data as {
    fileId: string;
    upload: { url: string; method: string; headers: Record<string, string> };
  };
  const put = await app.fetch(
    new Request(new URL(upload.url, `https://${host}`), {
      method: upload.method,
      headers: upload.headers,
      body: bytes,
    }),
  );
  if (put.status !== 200) throw new Error(`world: the upload answered ${put.status}`);
  return fileId;
}

/** Runs `sql` in tenant `tenantId` as the owner of the tables (what a job writes, set by hand). */
export async function asTableOwner(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(sql, params);
    await c.query('commit');
    return rows;
  });
}

/**
 * An attachment of `who`, uploaded as the product uploads one: `files.uploadStart`, the bytes
 * to the link, `files.uploadComplete` (status `scanning`, attached to no record, `files.scan`
 * queued).
 */
export async function uploadAttachment(
  app: TestApp,
  owner: TestSession,
  host: string,
  sentinel: string,
) {
  const bytes = new TextEncoder().encode(`${sentinel} attachment`);
  const as = app.as(owner, host);
  const started = await as.call('files.uploadStart', {
    name: `${sentinel}.txt`,
    size: bytes.byteLength,
    contentType: 'text/plain',
    sha256: createHash('sha256').update(bytes).digest('hex'),
  });
  if (started.status !== 200) {
    throw new Error(`world: files.uploadStart answered ${started.status}`);
  }
  const { fileId, upload } = started.data as {
    fileId: string;
    upload: { url: string; method: string; headers: Record<string, string> };
  };
  const put = await app.fetch(
    new Request(new URL(upload.url, `https://${host}`), {
      method: upload.method,
      headers: upload.headers,
      body: bytes,
    }),
  );
  if (put.status !== 200) throw new Error(`world: the upload answered ${put.status}`);
  const completed = await as.call('files.uploadComplete', { fileId });
  if (completed.status !== 200) {
    throw new Error(`world: files.uploadComplete answered ${completed.status}`);
  }
  return fileId;
}

interface TenantPlan {
  sentinel: string;
  /** Published versions besides the first. */
  extraVersions: number;
  dualEmail: string;
}

async function buildTenant(
  app: TestApp,
  shared: World['shared'],
  plan: TenantPlan,
): Promise<{ tenant: Tenant; draftTypeId: string; dualId: string }> {
  const { sentinel } = plan;
  const email = (who: string) => `${who}.${sentinel}@example.test`;
  const ownerEmail = email('owner');
  const seeded = await seedTenant({
    subdomain: sentinel,
    plan: PLAN,
    users: [ownerEmail, email('member'), email('spare'), plan.dualEmail],
  });
  const db = getTenantDb(seeded.tenantId);
  const user = (address: string) => seeded.users[address] as string;
  // The owner pays: `billing.portal` is theirs. Written before any request reads the tenant.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [seeded.tenantId, user(ownerEmail)],
    ),
  );
  const own = {
    typeId: newId(),
    fieldId: newId(),
    roleId: newId(),
    pageId: newId(),
    printPageId: newId(),
    printEmailPageId: newId(),
  };
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: provisionDoc(shared, own, sentinel),
    storage: 2,
  });
  for (let i = 0; i < plan.extraVersions; i += 1) {
    const draft = await getDraft(db);
    const { op } = addTypeOp(sentinel, `x_v${i + 2}`);
    const view = await applyDraftOps(db, actor, { expectedRev: draft?.rev ?? 0, ops: [op] });
    const versions = await listVersions(db);
    await publish(db, actor, {
      baseVersion: Math.max(...versions.map((v) => v.version)),
      expectedRev: view.rev,
    });
  }
  // An open draft with an object of the tenant alone.
  const draftType = addTypeOp(sentinel, 'x_draft_only');
  const draft = await getDraft(db);
  await applyDraftOps(db, actor, { expectedRev: draft?.rev ?? 0, ops: [draftType.op] });

  for (const address of [ownerEmail, email('member'), email('spare'), plan.dualEmail]) {
    await setUserRoles(db, actor, user(address), [shared.roleId]);
  }
  const owner = await signInAs(ownerEmail, seeded.host);
  const ownerApp = await signInAs(ownerEmail, APP_HOST);
  const as = app.as(owner, seeded.host);
  const record = async (name: string): Promise<string> => {
    const res = await as.call('records.create', {
      typeId: shared.sharedTypeId,
      values: { [shared.nameFieldId]: `${sentinel} ${name}` },
    });
    if (res.status !== 200) throw new Error(`world: records.create answered ${res.status}`);
    return (res.data as { id: string }).id;
  };
  const recordId = await record('record');
  const spareRecordId = await record('spare record');
  const invited = await as.call('members.invite', {
    email: email('invitee'),
    roleIds: [shared.roleId],
  });
  if (invited.status !== 200) throw new Error(`world: members.invite answered ${invited.status}`);
  const invitationId = (invited.data as { id: string }).id;

  const fileId = await storeFile(db, actor, {
    kind: 'logo',
    contentType: 'image/png',
    bytes: logoBytes(sentinel),
  });
  const attachmentFileId = await uploadAttachment(app, owner, seeded.host, sentinel);
  // The record holds the attachment: the save claims the file for the attachment field.
  const attached = await as.call('records.update', {
    typeId: shared.sharedTypeId,
    id: recordId,
    expectedVersion: 1,
    values: { [shared.attachmentFieldId]: [attachmentFileId] },
  });
  if (attached.status !== 200) {
    throw new Error(`world: attaching the file answered ${attached.status}`);
  }
  // The scanner's verdict on it, as `files.scan` writes it: the file can be downloaded.
  await asTableOwner(
    seeded.tenantId,
    `update tenant.file_objects set status = 'clean', scanned_at = now()
      where id = $1::uuid and status = 'scanning'`,
    [attachmentFileId],
  );
  // Three attachments of the owner that no record holds.
  const uploadingFileId = await startUpload(app, owner, seeded.host, `${sentinel} unfinished`);
  const unscannedFileId = await startUpload(app, owner, seeded.host, `${sentinel} unscanned`);
  await asTableOwner(
    seeded.tenantId,
    `update tenant.file_objects set status = 'scanning' where id = $1::uuid`,
    [unscannedFileId],
  );
  const staleFileId = await startUpload(app, owner, seeded.host, `${sentinel} stale`);
  await asTableOwner(
    seeded.tenantId,
    `update tenant.file_objects
        set status = 'clean', scanned_at = now() - interval '2 days',
            created_at = now() - interval '2 days'
      where id = $1::uuid`,
    [staleFileId],
  );
  const platform = platformApi('client');
  await platformApi('admin').branding_set(seeded.tenantId, { logoFileId: fileId });
  const signup = await platform.signup_create({
    id: newId(),
    email: ownerEmail,
    userId: user(ownerEmail),
    companyName: `${sentinel} signup`,
    subdomain: `${sentinel}s`,
    planKey: PLAN,
    seats: 1,
  });
  // An `http` connection with a secret, made the way `connections.create` makes it.
  const connection = await createConnection(
    db,
    actor,
    {
      id: newId(),
      key: `x_${sentinel}`,
      name: `${sentinel} connection`,
      connector: 'http',
      settings: { baseUrl: `https://api.${sentinel}.example.test/v1`, auth: 'bearer' },
      secrets: { token: `${sentinel}-token` },
    },
    { features: FEATURE_KEYS },
  );
  const subscriptionId = newId();
  const memberRowId = await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into auth.subscription (id, plan, reference_id, status, seats)
       values ($1::uuid, $2, $3::uuid, 'active', 100)`,
      [subscriptionId, PLAN, seeded.tenantId],
    );
    const [row] = await c.query(
      'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [seeded.tenantId, user(email('member'))],
    );
    // Tenant mail's platform rows (T09CS01), derived from ids the registry knows: a verified
    // sending domain named after the subdomain and a noted send of the tenant's own record.
    await c.query(
      `insert into platform.email_domains (domain, tenant_id, status, provider, verified_at)
       values ($1, $2::uuid, 'verified', 'resend', now())`,
      [`k1-${sentinel}.example.test`, seeded.tenantId],
    );
    await c.query(
      `insert into platform.email_sends (provider_id, tenant_id, message_id)
       values ($1, $2::uuid, $3::uuid)`,
      [`k1-send-${seeded.tenantId}`, seeded.tenantId, recordId],
    );
    return String(row?.id);
  });
  // The keys of the sign-in functions (migration 0100): a session token of the owner on the
  // tenant's host, and a sign-in code row named by the tenant id, its value the sentinel.
  const verificationId = newId();
  const verificationIdentifier = `k1-code:${seeded.tenantId}`;
  const sessionToken = await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into auth.verification (id, identifier, value, expires_at)
       values ($1::uuid, $2, $3, now() + interval '1 day')`,
      [verificationId, verificationIdentifier, `${sentinel} code`],
    );
    const [row] = await c.query(
      `select token from auth.session where user_id = $1::uuid and tenant_id = $2::uuid
        order by created_at limit 1`,
      [user(ownerEmail), seeded.tenantId],
    );
    if (!row) throw new Error('world: the owner has no session on the tenant host');
    return String(row.token);
  });

  // A support sign-in of staff into the tenant (`tenant.staff_access`, item 1.13), written the way
  // the hand-off route writes it; the staff name carries the sentinel.
  const staffAccessId = newId();
  await commitChange(db, {
    actor: { userId: user(email('member')), staffId: newId(), requestId: actor.requestId },
    action: 'staff_access.start',
    object: { kind: 'staff_access', id: staffAccessId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.staff_access
           (tenant_id, id, handoff_id, staff_id, staff_name, user_id, started_at, expires_at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, now(),
                 now() + interval '1 hour')`,
        [tx.tenantId, staffAccessId, newId(), newId(), `${sentinel} staff`, user(email('member'))],
      );
      return { id: staffAccessId };
    },
    audit: (result) => result,
    events: (result) => [{ topic: 'staff_access.started', payload: result }],
  });

  // An org unit and a group of the tenant alone (the group's key is the same in every tenant),
  // with the member in both.
  const unit = await saveOrgUnit(db, actor, {
    parentId: null,
    kind: 'branch',
    code: sentinel,
    name: en(`${sentinel} unit`),
  });
  const group = await saveGroup(db, actor, { key: 'k1_group', name: en(`${sentinel} group`) });
  await setMembership(db, actor, user(email('member')), [{ orgUnitId: unit.id, isPrimary: true }], {
    groupIds: [group.id],
  });

  // A notification of the owner about the tenant's own record, whose label carries the sentinel.
  const notified = await commitNotify(db, actor, {
    kind: 'system.test',
    userIds: [user(ownerEmail)],
    actorUserId: null,
    typeId: shared.sharedTypeId,
    recordId,
  });
  const [notificationId] = notified.ids;
  if (notified.created !== 1 || !notificationId) {
    throw new Error('world: commitNotify created no notification for the owner');
  }

  // A device of the owner registered for push; its endpoint carries the sentinel.
  const pushEndpoint = `https://fcm.googleapis.com/fcm/send/${sentinel}-${newId()}`;
  const subscribed = await subscribePush(db, actor, user(ownerEmail), pushEndpoint, 'k1-world');

  // A comment of the owner on the tenant's record (T07CS03), posted as the product posts one; its
  // body carries the sentinel and a mention of the member, so an answer that holds it shows it.
  const commented = await as.call('comments.create', {
    typeId: shared.sharedTypeId,
    recordId,
    body: `${sentinel} comment for @[${user(email('member'))}]`,
  });
  if (commented.status !== 200) {
    throw new Error(`world: comments.create answered ${commented.status}`);
  }
  const commentId = (commented.data as { entry: { id: string } }).entry.id;

  const versions = await listVersions(db);
  // A print output the owner asked for (part 10), `queued`: the job `print.render` makes it.
  const printOutputId = newId();
  await commitChange(db, {
    actor: { userId: user(ownerEmail), staffId: null, requestId: actor.requestId },
    action: 'print.requested',
    object: { kind: 'print_output', id: printOutputId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      createOutput(tx, {
        id: printOutputId,
        userId: user(ownerEmail),
        pageId: own.printPageId,
        typeId: shared.sharedTypeId,
        recordId,
        lang: 'en',
        permVersion: permissionsVersion(
          [shared.roleId],
          Math.max(...versions.map((v) => v.version)),
        ),
      }),
    audit: (row) => ({
      outputId: row.id,
      pageId: own.printPageId,
      typeId: shared.sharedTypeId,
      recordId,
    }),
    events: (row) => [{ topic: 'print.requested', payload: { outputId: row.id } }],
  });
  const ids: TenantIds = {
    tenantId: seeded.tenantId,
    host: seeded.host,
    subdomain: sentinel,
    ownerId: user(ownerEmail),
    memberId: user(email('member')),
    spareId: user(email('spare')),
    memberRowId,
    invitationId,
    subscriptionId,
    ownerEmail,
    sessionToken,
    verificationId,
    verificationIdentifier,
    signupId: signup.id,
    sharedTypeId: shared.sharedTypeId,
    nameFieldId: shared.nameFieldId,
    uniqueFieldId: shared.uniqueFieldId,
    numberFieldId: shared.numberFieldId,
    attachmentFieldId: shared.attachmentFieldId,
    typeId: own.typeId,
    fieldId: own.fieldId,
    pageId: own.pageId,
    roleId: own.roleId,
    recordId,
    spareRecordId,
    fileId,
    attachmentFileId,
    uploadingFileId,
    unscannedFileId,
    staleFileId,
    staffAccessId,
    connectionId: connection.id,
    version: Math.max(...versions.map((v) => v.version)),
    draftRev: 0,
    latestVersion: 0,
    recordVersion: 0,
    orgUnitId: unit.id,
    orgUnitVersion: unit.version,
    groupId: group.id,
    groupVersion: group.version,
    notificationId,
    pushEndpoint,
    pushSubscriptionId: subscribed.id,
    commentId,
    printPageId: own.printPageId,
    printEmailPageId: own.printEmailPageId,
    printOutputId,
  };
  const tenant: Tenant = {
    ids,
    sentinel,
    db,
    owner,
    ownerApp,
    ownerEmail,
    memberEmail: email('member'),
    ownIds: [
      ids.tenantId,
      ids.ownerId,
      ids.memberId,
      ids.spareId,
      ids.memberRowId,
      ids.invitationId,
      ids.subscriptionId,
      ids.sessionToken,
      ids.verificationId,
      ids.signupId,
      ids.typeId,
      ids.fieldId,
      ids.pageId,
      ids.roleId,
      ids.recordId,
      ids.spareRecordId,
      ids.fileId,
      ids.attachmentFileId,
      ids.uploadingFileId,
      ids.unscannedFileId,
      ids.staleFileId,
      ids.staffAccessId,
      ids.connectionId,
      draftType.id,
      ids.orgUnitId,
      ids.groupId,
      ids.notificationId,
      ids.pushEndpoint,
      ids.pushSubscriptionId,
      ids.commentId,
      ids.printPageId,
      ids.printEmailPageId,
      ids.printOutputId,
    ],
    draftTypeId: draftType.id,
  };
  await refresh(tenant);
  return { tenant, draftTypeId: draftType.id, dualId: user(plan.dualEmail) };
}

/**
 * Reads the live values of a tenant again: draft rev, newest version, the versions of the
 * record, the org unit and the group.
 */
export async function refresh(t: Tenant): Promise<void> {
  const draft = await getDraft(t.db);
  const versions = await listVersions(t.db);
  t.ids.draftRev = draft?.rev ?? 0;
  t.ids.latestVersion = Math.max(0, ...versions.map((v) => v.version));
  // The record table of the tenant's own storage state (the seam of @erp/records/testing): the
  // run's layout for the world's tenants, and still right for a tenant moved to the other one.
  const { records } = await recordTablesOf(t.db);
  const [row] = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    const rows = await c.query(`select version from ${records} where id = $1::uuid`, [
      t.ids.recordId,
    ]);
    await c.query('commit');
    return rows;
  });
  // The record exists from the build on (removal is soft): no row means the table of the run's
  // layout is not the tenant's, and a version guessed from nothing would prove nothing.
  if (!row) {
    throw new Error(`refresh: ${records} holds no row ${t.ids.recordId} of tenant A`);
  }
  t.ids.recordVersion = Number(row.version);
  const unit = (await listOrgUnits(t.db)).find((u) => u.id === t.ids.orgUnitId);
  const group = (await listGroups(t.db)).find((g) => g.id === t.ids.groupId);
  t.ids.orgUnitVersion = unit?.version ?? 1;
  t.ids.groupVersion = group?.version ?? 1;
}

/**
 * Push for the suite: a VAPID pair, the fake push service in a temp folder (no push leaves the
 * process), and the adapter's lookup seam answering a public address for every host.
 */
function configurePush(): void {
  const keys = generateVapidKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.VAPID_SUBJECT = 'mailto:k1@example.test';
  process.env.FAKE_PUSH_DIR = mkdtempSync(join(tmpdir(), 'k1-push-'));
  setPushLookup(async () => [{ address: '142.250.74.10', family: 4 }]);
}

/** Builds the world: A with one published version, B with three, both with an open draft. */
export async function createWorld(app: TestApp): Promise<World> {
  configurePush();
  await ensurePlan();
  const run = hex(10);
  const shared = {
    sharedTypeId: newId(),
    nameFieldId: newId(),
    uniqueFieldId: newId(),
    refFieldId: newId(),
    multiRefFieldId: newId(),
    cascadeFieldId: newId(),
    numberFieldId: newId(),
    attachmentFieldId: newId(),
    roleId: newId(),
  };
  const dualEmail = `dual.k1${run}@example.test`;
  const a = await buildTenant(app, shared, { sentinel: `k1a${run}`, extraVersions: 0, dualEmail });
  const b = await buildTenant(app, shared, { sentinel: `k1b${run}`, extraVersions: 2, dualEmail });
  const onA = await signInAs(dualEmail, a.tenant.ids.host);
  const outsider = await signInAs(`outsider.k1${run}@example.test`, b.tenant.ids.host);
  return {
    a: a.tenant,
    b: b.tenant,
    dual: { userId: a.dualId, email: dualEmail, onA },
    outsider,
    shared,
  };
}

/** Tables of schema `tenant`, from the catalog. */
export async function tenantTables(): Promise<string[]> {
  const rows = await withConn('migrator', 'tenant', (c) =>
    c.query(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
    ),
  );
  return rows.map((r) => String(r.name));
}

/**
 * Everything of tenant B a caller could change, as text: its rows in every tenant table, its
 * organization, members, invitations, subscriptions and sessions, and its platform rows. The
 * request counters (`usage_daily`) are left out: every request to B's host counts, refused or not.
 */
export async function fingerprint(t: Tenant): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const tables = await tenantTables();
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    for (const table of tables) {
      const [row] = await c.query(
        `select count(*)::int as n, coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h
           from tenant."${table}" x`,
      );
      out[`tenant.${table}`] = `${row?.n}:${row?.h}`;
    }
    await c.query('commit');
  });
  // [what of a row counts, the rows of B]; `$1` is B's tenant id, `$2` its owner's user id; with
  // a third element `owner`, `$1` is the owner's user id.
  const platform: Record<string, [string, string, 'owner'?]> = {
    'auth.organization': ['x::text', 'auth.organization x where x.id = $1::uuid'],
    'auth.member': ['x::text', 'auth.member x where x.organization_id = $1::uuid'],
    'auth.invitation': ['x::text', 'auth.invitation x where x.organization_id = $1::uuid'],
    'auth.subscription': ['x::text', 'auth.subscription x where x.reference_id = $1::uuid'],
    'auth.session': ['x.id::text', 'auth.session x where x.tenant_id = $1::uuid'],
    // The owner's user row, its time of last change aside (a sign-in may move it).
    'auth.user': [
      '(x.id, x.name, x.email, x.email_verified, x.image)::text',
      'auth."user" x where x.id = $1::uuid',
      'owner',
    ],
    'auth.verification': [
      'x::text',
      `auth.verification x where x.identifier = 'k1-code:' || $1::text`,
    ],
    'platform.tenants': ['x::text', 'platform.tenants x where x.id = $1::uuid'],
    'platform.tenant_domains': [
      'x::text',
      'platform.tenant_domains x where x.tenant_id = $1::uuid',
    ],
    'platform.tenant_billing': [
      'x::text',
      'platform.tenant_billing x where x.tenant_id = $1::uuid',
    ],
    'platform.tenant_overrides': [
      'x::text',
      'platform.tenant_overrides x where x.tenant_id = $1::uuid',
    ],
    'platform.signups': [
      'x::text',
      'platform.signups x where x.tenant_id = $1::uuid or x.user_id = $2::uuid',
    ],
    'platform.handoffs': ['x::text', 'platform.handoffs x where x.tenant_id = $1::uuid'],
    'platform.email_domains': ['x::text', 'platform.email_domains x where x.tenant_id = $1::uuid'],
    'platform.email_sends': ['x::text', 'platform.email_sends x where x.tenant_id = $1::uuid'],
    'platform.email_tenant_state': [
      'x::text',
      'platform.email_tenant_state x where x.tenant_id = $1::uuid',
    ],
  };
  await withConn('migrator', 'platform', async (c) => {
    for (const [name, [expr, from, key]] of Object.entries(platform)) {
      const params =
        key === 'owner'
          ? [t.ids.ownerId]
          : from.includes('$2')
            ? [t.ids.tenantId, t.ids.ownerId]
            : [t.ids.tenantId];
      const [row] = await c.query(
        `select coalesce(string_agg(${expr}, '|' order by ${expr}), '') as v from ${from}`,
        params,
      );
      out[name] = String(row?.v ?? '');
    }
  });
  return out;
}

/** The entries of two fingerprints that differ. */
export function changed(before: Record<string, string>, after: Record<string, string>): string[] {
  return Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k]);
}

/**
 * What of tenant B an answer holds: B's sentinel anywhere, or an id of B alone other than those
 * the caller sent (`sent`). An error answer may name the ids it was given; a sentinel never.
 */
export function leaksOf(answer: unknown, b: Tenant, sent: readonly string[] = []): string[] {
  const text = JSON.stringify(answer ?? null);
  const found: string[] = [];
  if (text.includes(b.sentinel)) found.push(`B's data (${b.sentinel})`);
  for (const id of b.ownIds) {
    if (!sent.includes(id) && text.includes(id)) found.push(`B's id ${id}`);
  }
  return found;
}
