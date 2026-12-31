// Helpers of the print suites (design part 10): a tenant on the seeded CRM template with the
// print templates of this folder published as the tenant's own objects, and the print features
// switched on by one `platform.tenant_overrides` row (no test plan has `print.*`). Attachment
// rows and their bytes are written as the product's upload would leave them.
import type { BlockNode, ConfigObject, LocalizedText } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { objectStore } from '../../src/adapters/object-store.ts';
import { printAccess } from '../../src/print/access.ts';
import { COMPANY, crmWorkspace, DEAL, ROLE_IDS, type Workspace } from '../procedures/support.ts';

/** The features a print suite switches on (no plan has them). */
export const PRINT_FEATURES = ['print.templates', 'print.emails', 'files.attachments'] as const;

/** An attachment field of deals that holds images; `SECRET_IMAGE` is hidden from `HIDING_ROLE`. */
export const IMAGE_FIELD = newId();
export const SECRET_IMAGE = newId();
/** Reads and updates every deal, never sees `SECRET_IMAGE`. */
export const HIDING_ROLE = newId();

/** The templates of the workspace. */
export const TEMPLATES = {
  /** A print template of deals, for everyone. */
  deal: newId(),
  /** A second print template of deals, only for the role `admin`. */
  adminOnly: newId(),
  /** A print template of companies. */
  company: newId(),
  /** An e-mail template about deals. */
  email: newId(),
  /** A page that is no template (its root is a `text` block). */
  plain: newId(),
  /** A `print.document` whose settings do not parse (no `typeId`). */
  broken: newId(),
} as const;

const attachmentField = (id: string, key: string, order: number): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, type: 'attachment', name: { en: key }, order },
  }) as ConfigObject;

const allow = { allow: true };
const hidingRole: ConfigObject = {
  id: HIDING_ROLE,
  kind: 'role',
  key: 'x_print_hiding',
  rev: 1,
  body: {
    name: { en: 'Print hiding' },
    grants: {},
    rules: { [DEAL]: { read: allow, update: allow, fields: { [SECRET_IMAGE]: 'hidden' } } },
  },
} as ConfigObject;

interface PageInput {
  id: string;
  key: string;
  title: LocalizedText;
  type: string;
  settings: Record<string, unknown>;
  feature?: string;
  roles?: string[];
  v?: number;
}

/** A page whose root block is `type` with `settings`, with the page parameter `id`. */
export function templatePage(input: PageInput): ConfigObject {
  return {
    id: input.id,
    kind: 'page',
    key: input.key,
    rev: 1,
    body: {
      title: input.title,
      params: [{ name: 'id', type: 'id', required: true }],
      vars: [],
      root: {
        id: newId(),
        type: input.type,
        v: input.v ?? 1,
        settings: input.settings,
        ...(input.type === 'print.document' ? { slots: { header: [], body: [], footer: [] } } : {}),
      },
      ...(input.feature ? { feature: input.feature } : {}),
      ...(input.roles ? { roles: input.roles } : {}),
    },
  } as ConfigObject;
}

/** The tenant objects every print workspace publishes. */
export function printObjects(): ConfigObject[] {
  return [
    attachmentField(IMAGE_FIELD, 'x_print_image', 300),
    attachmentField(SECRET_IMAGE, 'x_print_secret', 301),
    hidingRole,
    templatePage({
      id: TEMPLATES.deal,
      key: 'x_print_deal',
      title: { en: 'Deal sheet', fr: 'Fiche affaire' },
      type: 'print.document',
      settings: { typeId: DEAL },
      feature: 'print.templates',
    }),
    templatePage({
      id: TEMPLATES.adminOnly,
      key: 'x_print_admin',
      title: { en: 'Admin sheet', fr: 'Fiche admin' },
      type: 'print.document',
      settings: { typeId: DEAL, paper: 'Letter' },
      feature: 'print.templates',
      roles: [ROLE_IDS.admin],
    }),
    templatePage({
      id: TEMPLATES.company,
      key: 'x_print_company',
      title: { en: 'Company sheet' },
      type: 'print.document',
      settings: { typeId: COMPANY },
      feature: 'print.templates',
    }),
    templatePage({
      id: TEMPLATES.email,
      key: 'x_print_email',
      title: { en: 'Deal mail' },
      type: 'email.document',
      settings: { typeId: DEAL, subject: { en: 'About your deal' } },
      feature: 'print.emails',
    }),
    templatePage({
      id: TEMPLATES.plain,
      key: 'x_print_plain',
      title: { en: 'Plain page' },
      type: 'text',
      settings: { text: { en: 'Not a template' } },
    }),
    templatePage({
      id: TEMPLATES.broken,
      key: 'x_print_broken',
      title: { en: 'Broken sheet' },
      type: 'print.document',
      settings: { paper: 'A4' },
      feature: 'print.templates',
    }),
  ];
}

/** Switches `features` on for `tenantId` with one override row. */
export async function grantFeatures(tenantId: string, features: readonly string[]): Promise<void> {
  const on = Object.fromEntries(features.map((k) => [k, true]));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, JSON.stringify(on)],
    );
  });
}

export interface PrintWorkspace extends Workspace {
  /** The published configuration version (1 after provisioning). */
  version: number;
}

/**
 * A CRM workspace (`crmWorkspace`) with `printObjects()` and `extra` published as the tenant's
 * own objects and `PRINT_FEATURES` switched on.
 */
export async function printWorkspace(extra: ConfigObject[] = []): Promise<PrintWorkspace> {
  const ws = await crmWorkspace('standard', [...printObjects(), ...extra]);
  await grantFeatures(ws.tenantId, PRINT_FEATURES);
  return { ...ws, version: 1 };
}

const seedActor = { userId: null, staffId: null, requestId: 'server-print-seed' };

/**
 * Publishes the next version of the tenant's own objects: `printObjects()` and `objects`
 * (format 2, so a theme may be among them).
 */
export async function republish(ws: PrintWorkspace, objects: ConfigObject[]): Promise<void> {
  await commitVersion(ws.db, seedActor, {
    source: 'upgrade',
    expectedVersion: ws.version,
    pins: [ws.pin],
    doc: { schemaVersion: 2, objects: [...printObjects(), ...objects] },
  });
  ws.version += 1;
}

/** The print access of member `userId` (never null here). */
export async function accessOf(ws: Workspace, userId: string) {
  const found = await printAccess(ws.db, ws.tenantId, userId, `print-test-${newId()}`);
  if (!found) throw new Error('no print access');
  return found;
}

/** Runs `sql` in the tenant as the owner of the tables. */
export const inTenant = <T>(tenantId: string, sql: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(sql, params);
    await c.query('commit');
    return rows as T[];
  });

/**
 * An attachment uploaded by `userId` and scanned `clean`, held by no record yet: its row and its
 * bytes in the active object store. The row's `content_type` is `contentType` whatever the bytes.
 */
export async function attachmentOf(
  tenantId: string,
  userId: string,
  bytes: Uint8Array,
  contentType: string,
  name = 'image',
): Promise<string> {
  const id = newId();
  const store = objectStore();
  if (!store) throw new Error('no object store');
  await store.write({ tenantId, fileId: id, contentType, bytes });
  await inTenant(
    tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, 'attachment', $2, $3, $4, 'clean',
             $5::uuid)`,
    [id, name, contentType, bytes.byteLength, userId],
  );
  return id;
}

/** A block node of `type` (version 1) with `settings` and, for a root, its slots. */
export function printBlock(
  type: string,
  settings: BlockNode['settings'],
  slots?: Record<string, BlockNode[]>,
): BlockNode {
  return { id: newId(), type, v: 1, settings, ...(slots ? { slots } : {}) };
}

/**
 * A template page `id` whose root is `root`, with the page parameter `id`, for everyone (step
 * T10AS16: templates with blocks in their slots, which `templatePage` leaves empty).
 */
export function pageWithRoot(id: string, key: string, root: BlockNode, title = key): ConfigObject {
  return {
    id,
    kind: 'page',
    key,
    rev: 1,
    body: {
      title: { en: title },
      params: [{ name: 'id', type: 'id', required: true }],
      vars: [],
      root,
      feature: root.type === 'email.document' ? 'print.emails' : 'print.templates',
    },
  } as ConfigObject;
}

/** A field object of deals (`typeId` default `DEAL`). */
export function dealField(
  id: string,
  key: string,
  body: Record<string, unknown>,
  typeId: string = DEAL,
): ConfigObject {
  return {
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order: 400, ...body },
  } as unknown as ConfigObject;
}
