// The world of the isolation suite: two tenants, A (the attacker's) and B (the target), built
// the way the product builds them. Both share one record type with its fields and one role (same
// ids, as two tenants on one template have) and each has a record type, a field, a page, a role,
// records, an invitation, a subscription, a signup, a logo, an uploaded attachment, a staff access
// row, an `http` connection with a secret, an org unit, a group, a sending domain, a noted email
// send, a notification, a push subscription, a comment, a print template and a queued print
// output of its own. Both pin the CRM template (the same ids in both, as two tenants on one
// template have), so each binds its inbox to the template's inbox types and has a test channel
// whose route is claimed (track TINB), and a lead with a conversation and an inbound message
// stored by the ingest and a failed outbound message (TINBS17); the shared role reads and writes
// the inbox types. Push is configured for the suite: a VAPID pair of `pnpm push:keys`, the fake
// push service in a temp folder, and every push host resolving to a public address. Every name,
// value and address of B carries B's subdomain, so any
// answer that holds B's data shows it. Each tenant's owner also has three attachments no record
// holds (T03S21): an unfinished upload, one completed whose scan was never queued, and a clean one
// two days old that the daily sweep would remove. Each tenant also has a published workflow of its
// own (a button on the shared type, run as the person who clicks, one `notify` step) and, written
// with the row factories of packages/db/test/tenant-rows.ts, its definition row, a run with one
// queued step run, an open approval of that run with the owner as its assignee, an incoming-call
// hook and a schedule row of the workflow (T08ES03). Each tenant also has, made the way
// `inbox.channels.create` makes them (TINB2S10), a WhatsApp channel through a `whatsapp_cloud`
// connection of its own (its number and business account proven against the world's fake Graph
// API, both routes claimed), a second `whatsapp_cloud` connection of a number no channel uses yet
// (the valid `inbox.channels.create`), and a widget channel (its key and signing secret made by
// the server, its route claimed). The fake Graph API answers only `graph.facebook.com`: the gate
// of every other host stays the process's own.
// Each tenant's schedule is bound to the CRM
// booking type (the shared role reads and writes bookings), has meeting rules with a slot every 30
// minutes, one meeting its owner booked through `schedule.book`, a `google_calendar` connection
// not signed in (TSCH2S06), and a `calendly` connection with its token sealed, not linked (TSCHS09). Each tenant has a customer portal: an enabled
// settings row, an invited portal user, and an active one signed in on the tenant's portal host
// (`portalHostFor`) the way a person signs in, by an emailed code (T20AS11, T20AS12, T20AS14), and an
// active public link of the owner to a record, whose token the world keeps (T20DS03a).
// Each tenant has a default legal entity, as provisioning makes it, and a manual USD to SEK rate of
// its own (T14ES05, T14ES06), and that entity a Swedish tax registration (T15KS06). Each has an
// intake project of its owner (`seedIntake`, TIMPS1S03): a finished collect run, an uploaded file
// with its bytes in the store, a staged table, a ledger and a proposed set-up (TIMPCS03).
// Each has a draft invoice and a posted one with a payment (T15IS06, T15IS09, T15IS10).
// Each tenant has two webhook endpoints with a sealed secret: an active one with a failed delivery
// and a paused one with a held delivery (T09ES04). Each tenant's owner shared two
// screens as links nobody was mailed (TAS5S05).
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type ConfigDoc, FEATURE_KEYS, type Pin } from '@erp/config';
import { applyDraftOps, commitVersion, getDraft, listVersions, publish } from '@erp/config/server';
import { commitChange, getTenantDb, platformApi, type SqlRunner, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn, withTenantConn } from '@erp/db/testing';
import { createTestEgress, startTestServer } from '@erp/egress/testing';
import {
  listGroups,
  listOrgUnits,
  saveGroup,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { ensureDefaultEntity, getEntity } from '@erp/records/entities';
import { recordTablesOf } from '@erp/records/testing';
import { canonicalJson } from '@erp/workflow';
import { generateVapidKeys } from '../../../../tools/push/keys.mjs';
import { readTemplate, seedTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { insertSql, inTenant } from '../../../db/test/contract/support.ts';
import {
  documentWrite,
  draftInvoice,
  must,
  OK,
  postOutcome,
  put,
} from '../../../db/test/documents/support.ts';
import { heldConn } from '../../../db/test/held-conn.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { storeFile } from '../../src/adapters/files.ts';
import { type MockFixture, setMockFixtures } from '../../src/adapters/model.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { setPushLookup } from '../../src/adapters/push.ts';
import { addOrganizationMember, createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import {
  connectionPin,
  createConnection,
  googleCalendar,
  readConnection,
  sealSecrets,
} from '../../src/connectors/index.ts';
import { permissionsVersion } from '../../src/context.ts';
import { bindInbox, publishedSchema } from '../../src/inbox/binding.ts';
import { createChannel } from '../../src/inbox/channels/store.ts';
import { INBOX_INGEST_JOB, ingestStaged } from '../../src/inbox/ingest.ts';
import { bindLeads } from '../../src/inbox/leads/binding.ts';
import { suggestMerge } from '../../src/inbox/leads/match.ts';
import { GRAPH_HOST } from '../../src/inbox/meta/graph.ts';
import { queueOutbound } from '../../src/inbox/outbound.ts';
import { inboxRecords } from '../../src/inbox/records.ts';
import { INBOX_MESSAGE_STAGED, stageInbound } from '../../src/inbox/stage.ts';
import { INTAKE_FILE_KIND } from '../../src/kept-files/keep.ts';
import { setRate } from '../../src/money/manual-rates.ts';
import { commitNotify } from '../../src/notifications/notify.ts';
import { subscribePush } from '../../src/notifications/push-subscriptions.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';
import { createOutput } from '../../src/print/outputs.ts';
import { bindSchedule } from '../../src/schedule/binding.ts';
import { readScheduleSettings, setScheduleSettings } from '../../src/schedule/settings.ts';
import { createGroup } from '../../src/scim/groups.ts';
import { GROUP_SCHEMA } from '../../src/scim/patch.ts';
import { provisioningHooks } from '../../src/scim/provision.ts';
import { createScimToken } from '../../src/scim/tokens.ts';
import { createShare } from '../../src/share/store.ts';
import { approveVersion, passEveryLook, saveVersion } from '../../src/sites/index.ts';
import { saveSsoConnection } from '../../src/sso/connections.ts';
import {
  portalSignIn,
  seedTenant,
  signInAs,
  type TestApp,
  type TestSession,
} from '../../src/testing.ts';
import { newWebhookSecret } from '../../src/webhooks/sign.ts';
import { definitionHash } from '../../src/workflows/runs.ts';
import { defineFakeOAuthConnector } from '../connectors/oauth-fake.ts';
import { pngOfRaster, quarters } from '../images/files.ts';
import { plantPaidPayment } from '../isolation-inputs/payments.ts';
import { PLATFORM_TEST } from '../isolation-inputs/platform-api.ts';
import { pickSlots, SCHEDULE_WORLD_RULES, slotsAhead } from '../isolation-inputs/schedule.ts';
import { siteDocOf } from '../isolation-inputs/sites.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import { addCalendlyConnection } from '../schedule/calendly-support.ts';
import { seedRecording } from '../voice/recordings-support.ts';
import { catalogPlatformTables, catalogTables, type Fingerprint, whole } from './whole.ts';

export const APP_DOMAIN = process.env.APP_DOMAIN ?? 'erp.test';
export const APP_HOST = `app.${APP_DOMAIN}`;
/** The plan of the world's tenants: every tenant feature key. */
export const PLAN = 'isolation';
/** The plan of a world's signup: public, since only a plan that is sold starts a trial. */
export const SIGNUP_PLAN = 'isolation-signup';

const actor = { userId: null, staffId: null, requestId: 'k1-isolation-seed' };

// ---- the world's fake Graph API (TINB2S10) ----

/** The numbers each WhatsApp business account of the world lists. */
const graphNumbers = new Map<string, string[]>();
let graphReady: Promise<void> | null = null;

/** A Graph id (digits) of its own for each call. */
const graphId = (): string =>
  `7${Date.now().toString().slice(-8)}${Math.floor(Math.random() * 1e6)
    .toString()
    .padStart(6, '0')}`;

/**
 * Starts the world's fake Graph API once per process and sends only `graph.facebook.com` to it:
 * a business account's numbers (`/{waba}/phone_numbers`) and an empty template list. Every other
 * host goes through the gate the process had before.
 */
function useWorldGraph(): Promise<void> {
  graphReady ??= (async () => {
    const server = await startTestServer((req) => {
      const path = req.path.replace(/^\/v\d+\.\d+/, '');
      const listed = /^\/(\d+)\/phone_numbers$/.exec(path);
      const body = listed
        ? { data: (graphNumbers.get(listed[1] as string) ?? []).map((id) => ({ id })) }
        : /^\/\d+\/message_templates$/.test(path)
          ? { data: [] }
          : null;
      return {
        status: body === null ? 400 : 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? { error: { message: 'Unknown path', code: 100 } }),
      };
    });
    const fake = createTestEgress({
      resolve: { [GRAPH_HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [GRAPH_HOST]: { address: '127.0.0.1', port: server.port } },
    });
    const previous = egress();
    setEgressForTests({
      check: (url, policy) => previous.check(url, policy),
      request: (req, policy) =>
        new URL(req.url).hostname === GRAPH_HOST
          ? fake.request(req, policy)
          : previous.request(req, policy),
    });
  })();
  return graphReady;
}

/** A `whatsapp_cloud` connection of the tenant for a number of `waba` the fake lists. */
async function whatsappConnection(
  db: TenantDb,
  sentinel: string,
  waba: string,
): Promise<{ id: string; phone: string }> {
  const phone = graphId();
  graphNumbers.set(waba, [...(graphNumbers.get(waba) ?? []), phone]);
  const created = await createConnection(
    db,
    actor,
    {
      id: newId(),
      key: `x_${sentinel}_wa_${hex(6)}`,
      name: `${sentinel} whatsapp connection`,
      connector: 'whatsapp_cloud',
      settings: { phoneNumberId: phone, businessAccountId: waba },
      secrets: { accessToken: `${sentinel}-whatsapp-token` },
    },
    { features: FEATURE_KEYS },
  );
  return { id: created.id, phone };
}
const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);
const en = (text: string) => ({ en: text });
/** The lead map of the CRM template (TINB4S08). */
const leadMap = JSON.parse(
  readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
) as unknown;

/** The inbox's record types of the CRM template (docs/design/part-36.md 4.2 and 13 L1). */
const INBOX_TYPE_IDS = [
  '0190f200-0000-7000-8000-000000036001',
  '0190f200-0000-7000-8000-000000036002',
  '0190f200-0000-7000-8000-000000036003',
];
/** The schedule's booking type of the CRM template (docs/design/part-37.md, TSCHS02). */
const SCHEDULE_BOOKING_TYPE_ID = '0190f200-0000-7000-8000-000000037201';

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
  /** The address of the member `ids.spareId` (holds the shared role; a case may remove them). */
  spareEmail: string;
  /** Ids of this tenant alone (not shared with the other tenant): an answer to A never holds one. */
  ownIds: string[];
  /** A record type that exists only in the tenant's open draft. */
  draftTypeId: string;
  /**
   * The active portal user `ids.portalActiveUserId`, signed in on `ids.portalHost`: the `cookie`
   * request header of its session (`erp_portal=<token>`) and its address.
   */
  portal: { cookie: string; portalUserId: string; email: string };
  /** The token of the public link `ids.portalLinkId` (its row holds the hash only). */
  portalLink: { token: string };
}
/** The invoice types of the CRM template (docs/design/part-15.md 4.6). */
const INVOICE_TYPE_IDS = {
  invoice: '01a2a4c9-29a4-74a2-b780-eafb8b022a24',
  line: '01a2a4c9-29a4-74a3-8200-19f8b537aca8',
  tax: '01a2a4c9-29a4-74a4-8390-8472b4460e50',
} as const;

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

/** The payment account of a tenant: named after its id, without dashes, which no account id has. */
const paymentAccountIdOf = (tenantId: string): string => `k1acct_${tenantId.replaceAll('-', '')}`;

/** The plan `isolation` with every tenant feature key (keys added later are added here too), never `admin.core`, `staff` or `lifecycle.auto_delete` (it deletes). */
async function ensurePlan(): Promise<void> {
  const features = FEATURE_KEYS.filter(
    (key) => key !== 'admin.core' && key !== 'staff' && key !== 'lifecycle.auto_delete',
  );
  await onHeld('platform', async (c) => {
    await c.query(
      'insert into platform.plans (key, name) values ($1, $1) on conflict (key) do nothing',
      [PLAN],
    );
    await c.query(
      `insert into platform.plans (key, name, public) values ($1, $1, true)
       on conflict (key) do nothing`,
      [SIGNUP_PLAN],
    );
    await c.query(
      'insert into platform.features (key) select unnest($1::text[]) on conflict do nothing',
      [features],
    );
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, unnest($2::text[]) on conflict do nothing`,
      [PLAN, features],
    );
  });
}

/** The body of the tenant's own workflow: a button on the shared type, one `notify` step. */
function workflowBody(shared: World['shared'], own: Record<string, string>, sentinel: string) {
  return {
    name: en(`${sentinel} workflow`),
    enabled: true,
    trigger: { kind: 'button', typeId: shared.sharedTypeId },
    runAs: { kind: 'trigger' },
    start: own.stepId,
    steps: [
      {
        id: own.stepId,
        type: 'notify',
        to: { roles: [shared.roleId] },
        title: en(`${sentinel} notice`),
      },
    ],
  };
}

/** A record the portal user made, and that or the record they stand for: the tenant's portal role. */
const OWN_NODE = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
const PORTAL_OWN = { v: 1, root: OWN_NODE };
const PORTAL_REACH = {
  v: 1,
  root: {
    op: 'or',
    args: [{ op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } }, OWN_NODE],
  },
};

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
          rules: {
            [shared.sharedTypeId]: rule,
            [own.typeId as string]: rule,
            ...Object.fromEntries(INBOX_TYPE_IDS.map((id) => [id, rule])),
            [SCHEDULE_BOOKING_TYPE_ID]: rule,
            ...Object.fromEntries(Object.values(INVOICE_TYPE_IDS).map((id) => [id, rule])),
            [INVOICE_TYPE_IDS.invoice]: {
              ...rule,
              actions: { post: { allow: true }, pay: { allow: true } },
            },
          },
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
        id: own.portalRoleId,
        kind: 'role',
        key: 'x_own_portal_role',
        rev: 1,
        body: {
          name: en(`${sentinel} portal role`),
          audience: 'portal',
          grants: {},
          rules: {
            [shared.sharedTypeId]: {
              read: { allow: true, when: PORTAL_REACH },
              create: all,
              update: { allow: true, when: PORTAL_REACH },
              delete: { allow: true, when: PORTAL_OWN },
            },
          },
        },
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
        id: own.portalLinkPageId,
        kind: 'page',
        key: 'x_own_link_page',
        rev: 1,
        body: {
          title: en(`${sentinel} link page`),
          roles: [own.portalRoleId as string],
          params: [{ name: 'item', type: 'id', required: true }],
          vars: [],
          root: { id: newId(), type: 'text', v: 1, settings: { text: en(`${sentinel} link`) } },
        },
      },
      {
        id: own.workflowId,
        kind: 'workflow',
        key: 'x_own_workflow',
        rev: 1,
        body: workflowBody(shared, own, sentinel),
      },
      {
        id: own.dataSourceId,
        kind: 'data_source',
        key: 'x_own_source',
        rev: 1,
        body: {
          name: en(`${sentinel} source`),
          kind: 'connector',
          connectionKey: `x_${sentinel}`,
          operation: 'request',
          input: { method: 'GET', path: `/${sentinel}/orders` },
          params: [],
          rows: { format: 'json', pointer: '/items' },
          columns: [
            { key: 'number', name: en(`${sentinel} number`), type: 'text', from: '/number' },
          ],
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
      {
        id: own.reportPageId,
        kind: 'page',
        key: 'x_own_report',
        rev: 1,
        body: {
          title: en(`${sentinel} report`),
          params: [],
          vars: [
            { name: 'from', type: 'date' },
            { name: 'to', type: 'date' },
          ],
          feature: 'reports.pages',
          root: {
            id: newId(),
            type: 'stack',
            v: 1,
            settings: {},
            children: [
              {
                id: newId(),
                type: 'report.params',
                v: 1,
                settings: {
                  items: [
                    { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'last12Months' },
                  ],
                },
              },
              {
                id: newId(),
                type: 'report.table',
                v: 1,
                settings: {
                  typeId: shared.sharedTypeId,
                  title: en(`${sentinel} table`),
                  range: { fieldId: 'createdAt', fromVar: 'from', toVar: 'to' },
                  groupBy: { field: shared.nameFieldId },
                  measures: [{ key: 'n', fn: 'count' }],
                },
              },
              {
                id: newId(),
                type: 'report.export',
                v: 1,
                settings: { formats: ['pdf', 'xlsx'] },
              },
            ],
          },
        },
      },
    ],
  };
}

/** Rows of a tenant, each from its row factory with the values given (T08ES03). */
export async function seedWorkflowRows(
  tenantId: string,
  rows: { table: string; values: Record<string, unknown> }[],
): Promise<void> {
  for (const { table, values } of rows) {
    const factory = tenantRows[table];
    if (!factory) throw new Error(`world: no row factory of tenant.${table}`);
    const row = { ...factory(tenantId).row, ...values, tenant_id: tenantId };
    const { text, params } = insertSql(table, row as Parameters<typeof insertSql>[1]);
    await asBuildOwner(tenantId, text, params);
  }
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
  return withTenantConn('migrator', 'tenant', tenantId, (c) => c.query(sql, params));
}

/**
 * `asTableOwner` for the rows of the build, on the kept connection (`held`) instead of one of its
 * own per row. Only the build uses it: a case that runs statements side by side needs its own
 * connection, as the runs on the kept one take turns.
 */
const asBuildOwner = (tenantId: string, sql: string, params: unknown[] = []) =>
  onHeld('tenant', (c) => ownerTransaction(c, tenantId, sql, params));

/** One statement in a transaction of its own, for the tenant. */
async function ownerTransaction(
  c: SqlRunner,
  tenantId: string,
  sql: string,
  params: unknown[],
): Promise<Record<string, unknown>[]> {
  await c.query('begin');
  await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
  const rows = await c.query(sql, params);
  await c.query('commit');
  return rows;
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

/** The field of a CRM type that holds a column of its table. */
const columnsOfType = (typeId: string) => {
  const { doc } = readTemplate(join(templatesDir, 'crm')) as { doc: ConfigDoc };
  return (column: string): string => {
    const field = doc.objects.find((o) => {
      const body = o.body as { typeId?: string; column?: string } | undefined;
      return o.kind === 'field' && body?.typeId === typeId && body.column === column;
    });
    if (!field) throw new Error(`world: no field holds the column ${column}`);
    return field.id;
  };
};

/** The CRM template, seeded (or found seeded) on the platform, as a pin. */
async function crmPin(): Promise<Pin> {
  const crm = readTemplate(join(templatesDir, 'crm')) as { id: string };
  const seeded = await withConn('admin', 'platform', (conn) =>
    seedTemplate(conn, actor, join(templatesDir, 'crm')),
  );
  return { templateId: crm.id, version: seeded.version };
}

/** The member of both tenants: created once, the address proven as `seedTenant` proves one. */
async function dualUser(email: string): Promise<string> {
  const userId = await findOrCreateUser(email);
  const context = await instanceOf(createAuth()).$context;
  await context.internalAdapter.updateUser(userId, { emailVerified: true });
  return userId;
}

interface TenantPlan {
  sentinel: string;
  /** Published versions besides the first. */
  extraVersions: number;
  /** What both tenants use, made once before either is built. */
  crm: Pin;
  dualId: string;
  /** The tenant's manual USD to SEK `spot` rate: its day (different per tenant) and value. */
  manualRate: { day: string; rate: string };
}

/** The question of the tenant's stored chat conversation. */
const aiQuestion = (sentinel: string): string =>
  `${sentinel} question: how many records are there?`;

/** What the stand-in model does with `aiQuestion`: it proposes two records of the shared type. */
function proposalFixture(shared: World['shared'], sentinel: string): MockFixture {
  const proposeRecord = (name: string) => ({
    name: 'propose_create',
    input: {
      typeId: shared.sharedTypeId,
      values: { [shared.nameFieldId]: `${sentinel} ${name}` },
    },
  });
  return {
    match: aiQuestion(sentinel),
    steps: [
      { toolCalls: [proposeRecord('proposed'), proposeRecord('spare proposed')] },
      { text: 'Proposed.' },
    ],
  };
}

async function buildTenant(
  app: TestApp,
  shared: World['shared'],
  plan: TenantPlan,
): Promise<Tenant> {
  const { sentinel } = plan;
  const email = (who: string) => `${who}.${sentinel}@example.test`;
  const ownerEmail = email('owner');
  const siteHost = `site.${sentinel}.example.test`;
  const siteId = newId();
  const seeded = await seedTenant({
    subdomain: sentinel,
    plan: PLAN,
    users: [ownerEmail, email('member'), email('spare')],
  });
  await addOrganizationMember(seeded.tenantId, plan.dualId);
  const db = getTenantDb(seeded.tenantId);
  const user = (address: string) => seeded.users[address] as string;
  // The owner pays: `billing.portal` is theirs. Written before any request reads the tenant.
  await onHeld('platform', (c) =>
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
    workflowId: newId(),
    stepId: newId(),
    printPageId: newId(),
    printEmailPageId: newId(),
    reportPageId: newId(),
    portalRoleId: newId(),
    portalLinkPageId: newId(),
    dataSourceId: newId(),
  };
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [plan.crm],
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

  const members = [ownerEmail, email('member'), email('spare')].map(user);
  for (const userId of [...members, plan.dualId]) {
    await setUserRoles(db, actor, userId, [shared.roleId]);
  }
  // The logo before the first request too: the app keeps the tenant a request resolved, its branding
  // included, for a few seconds (`workspaceResolver`), so a logo set later would be missing from
  // the answers until then.
  const fileId = await storeFile(db, actor, {
    kind: 'logo',
    contentType: 'image/png',
    bytes: logoBytes(sentinel),
  });
  await platformApi('admin').branding_set(seeded.tenantId, { logoFileId: fileId });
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
  await asBuildOwner(
    seeded.tenantId,
    `update tenant.file_objects set status = 'clean', scanned_at = now()
      where id = $1::uuid and status = 'scanning'`,
    [attachmentFileId],
  );
  // Three attachments of the owner that no record holds.
  const uploadingFileId = await startUpload(app, owner, seeded.host, `${sentinel} unfinished`);
  const unscannedFileId = await startUpload(app, owner, seeded.host, `${sentinel} unscanned`);
  await asBuildOwner(
    seeded.tenantId,
    `update tenant.file_objects set status = 'scanning' where id = $1::uuid`,
    [unscannedFileId],
  );
  const staleFileId = await startUpload(app, owner, seeded.host, `${sentinel} stale`);
  await asBuildOwner(
    seeded.tenantId,
    `update tenant.file_objects
        set status = 'clean', scanned_at = now() - interval '2 days',
            created_at = now() - interval '2 days'
      where id = $1::uuid`,
    [staleFileId],
  );
  // A file kept for the owner by a job (part 40): clean, held by no record, bytes stored.
  const keptFileId = newId();
  const keptBytes = new TextEncoder().encode(`${sentinel} kept`);
  await asBuildOwner(
    seeded.tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by,
        created_at, scanned_at)
     values ($1::uuid, $2::uuid, $3, $4, 'text/plain', $5, $6, 'clean', $7::uuid,
             now() - interval '10 minutes', now() - interval '9 minutes')`,
    [
      seeded.tenantId,
      keptFileId,
      INTAKE_FILE_KIND,
      `${sentinel} kept.txt`,
      keptBytes.byteLength,
      createHash('sha256').update(keptBytes).digest('hex'),
      user(ownerEmail),
    ],
  );
  const keptStore = objectStore();
  if (!keptStore) throw new Error('world: no object store');
  await keptStore.write({
    tenantId: seeded.tenantId,
    fileId: keptFileId,
    contentType: 'text/plain',
    bytes: keptBytes,
  });
  const assistantFiles = await seedAssistantFiles(seeded.tenantId, sentinel, user(ownerEmail));
  const site = await seedSite(seeded.tenantId, siteId, sentinel, user(ownerEmail));
  await seedSiteVisits(seeded.tenantId, siteId, site.siteVersionId, sentinel, {
    typeId: shared.sharedTypeId,
    recordId,
  });
  const platform = platformApi('client');
  const signup = await platform.signup_create({
    id: newId(),
    email: ownerEmail,
    userId: user(ownerEmail),
    companyName: `${sentinel} signup`,
    subdomain: `${sentinel}s`,
    planKey: SIGNUP_PLAN,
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
  // A connection of the fake code-flow connector `oauth_probe` (`connections.oauth.*`), no secret.
  const oauthConnection = await createConnection(
    db,
    actor,
    {
      id: newId(),
      key: `o_${sentinel}`,
      name: `${sentinel} oauth connection`,
      connector: OAUTH_PROBE.key,
      settings: {},
    },
    { features: FEATURE_KEYS },
  );
  // The inbox and its lead assessment bound to the published types, and a test channel made the way
  // `inbox.channels.create` makes it (its route claimed, its signing secret sealed).
  await bindInbox(db, actor, await publishedSchema(seeded.tenantId));
  await bindLeads(db, actor, await publishedSchema(seeded.tenantId), leadMap);
  const inboxChannel = await createChannel(db, actor, {
    kind: 'test',
    name: `${sentinel} test channel`,
    externalId: `${sentinel}-test-account`,
    settings: {},
    secrets: { secret: `${sentinel}-signing-secret` },
  });
  const inbox = await seedInbox(db, seeded.tenantId, sentinel, inboxChannel.id);
  const schedule = await seedSchedule(db, as, sentinel);
  const knowledge = await seedKnowledge(seeded.tenantId, sentinel);
  // A WhatsApp channel and a widget channel made by `inbox.channels.create`'s store (TINB2S10),
  // and a spare connection of another number of the same business account.
  await useWorldGraph();
  const waba = graphId();
  const waConnection = await whatsappConnection(db, sentinel, waba);
  const waSpare = await whatsappConnection(db, sentinel, waba);
  const waChannel = await createChannel(
    db,
    actor,
    {
      kind: 'whatsapp',
      name: `${sentinel} whatsapp channel`,
      externalId: waConnection.phone,
      connectionId: waConnection.id,
    },
    { features: FEATURE_KEYS },
  );
  const widgetChannel = await createChannel(db, actor, {
    kind: 'widget',
    name: `${sentinel} widget channel`,
    settings: {
      allowedOrigins: [`https://${sentinel}.example.test`],
      greeting: `Hello from ${sentinel}`,
    },
  });
  const paymentId = await plantPaidPayment(
    seeded.tenantId,
    paymentAccountIdOf(seeded.tenantId),
    sentinel,
  );
  const subscriptionId = newId();
  const intakeOfferId = newId();
  const memberRowId = await onHeld('platform', async (c) => {
    await c.query(
      `insert into auth.subscription (id, plan, reference_id, status, seats)
       values ($1::uuid, $2, $3::uuid, 'active', 100)`,
      [subscriptionId, PLAN, seeded.tenantId],
    );
    const [row] = await c.query(
      'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [seeded.tenantId, user(email('member'))],
    );
    // What the company paid (TAB2S02a): one invoice line, its invoice named after the tenant id.
    await c.query(
      `insert into platform.revenue_entries
         (source, source_id, line, tenant_id, user_id, signed_up_at, amount_minor, currency,
          paid_at, period_from, period_to)
       values ('invoice', $1, 'k1-line', $2::uuid, $3::uuid, now(), 4900, 'EUR', now(), now(),
               now() + interval '30 days')`,
      [`k1-in-${seeded.tenantId}`, seeded.tenantId, user(ownerEmail)],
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
    // The inbox route of the tenant (TINBS01): the test channel's account named after the tenant
    // id, held by a channel with the id of its record.
    await c.query(
      `insert into platform.inbox_routes (kind, external_id, tenant_id, channel_id)
       values ('test', $1, $2::uuid, $3::uuid)`,
      [`k1-route-${seeded.tenantId}`, seeded.tenantId, recordId],
    );
    // A type move of the tenant's own type (TS10AS02), with a staff request; never ddl_pending.
    await c.query(
      `insert into platform.record_type_moves
         (tenant_id, type_id, state, live_count, requested_at, requested_by)
       values ($1::uuid, $2::uuid, 'flagged', 30000, now(), $3::uuid)`,
      [seeded.tenantId, own.typeId, recordId],
    );
    // The script of the tenant (T19AS10): key `k1_script`, its name the sentinel, an `active`
    // version whose code holds the sentinel too, and a live deployment of that version.
    const scriptId = newId();
    const scriptVersionId = newId();
    await c.query(
      `insert into platform.scripts (id, tenant_id, key, name, purpose, created_by, updated_by)
       values ($1::uuid, $2::uuid, 'k1_script', $3, 'K1 isolation script.', $4::uuid, $4::uuid)`,
      [scriptId, seeded.tenantId, `${sentinel} script`, user(ownerEmail)],
    );
    await c.query(
      `insert into platform.script_versions
         (id, script_id, tenant_id, number, state, source, compiled, author_id, author_name,
          role_key, connections, approval, submitted_at, activated_at)
       values ($1::uuid, $2::uuid, $3::uuid, 1, 'active', $4, $4, $5::uuid, 'K1', 'k1_role',
               $6::jsonb, 'second_staff', now(), now())`,
      [
        scriptVersionId,
        scriptId,
        seeded.tenantId,
        `export default () => '${sentinel} code'`,
        user(ownerEmail),
        JSON.stringify([{ key: 'k1_conn', host: `k1-${sentinel}.example.test` }]),
      ],
    );
    await c.query(`update platform.scripts set active_version_id = $2::uuid where id = $1::uuid`, [
      scriptId,
      scriptVersionId,
    ]);
    await c.query(
      `insert into platform.script_deployments (name, tenant_id, version_id)
       values ($1, $2::uuid, $3::uuid)`,
      [`erp-s-${scriptVersionId.replaceAll('-', '')}`, seeded.tenantId, scriptVersionId],
    );
    // An OAuth flow in progress of the tenant (TOAUS01): a state stored under the SHA-256 of
    // `k1-state-<tenant id>`, so the swapped calls of `oauth_state_put` meet it (never
    // overwritten); its verifier box carries the sentinel, so a peek or take of it would leak.
    await c.query(
      `insert into platform.oauth_states (state_hash, tenant_id, connection_id, code_verifier_box)
       values ($1, $2::uuid, $3::uuid, $4::jsonb)`,
      [
        createHash('sha256').update(`k1-state-${seeded.tenantId}`).digest('hex'),
        seeded.tenantId,
        recordId,
        JSON.stringify({ v: 1, data: `${sentinel} verifier` }),
      ],
    );
    // One hour of API key use of the tenant (T09AS01): the key id is the id of its record, the
    // caller address carries the sentinel, so a read of it would leak.
    await c.query(
      `insert into platform.api_key_hours (tenant_id, key_id, hour, calls, addresses)
       values ($1::uuid, $2::uuid, date_trunc('hour', now(), 'UTC'), 1, array[$3::text])`,
      [seeded.tenantId, recordId, `${sentinel} address`],
    );
    // The Calendly route of the tenant (TSCHS03b): a key named after the tenant id, held by a
    // connection with the id of its record.
    await c.query(
      `insert into platform.schedule_hook_routes (kind, external_id, tenant_id, connection_id)
       values ('test', $1, $2::uuid, $3::uuid)`,
      [`k1-sroute-${seeded.tenantId}`, seeded.tenantId, recordId],
    );
    // Refused acts of a test of the tenant (TAB3S02a): the test has the id of its record, the code
    // is the sentinel.
    await c.query(
      `insert into platform.experiment_touches
         (kind, test_id, version, code, day, tenant_id, count, last_at)
       values ('k1.touch', $1::uuid, 'b', $2, (now() at time zone 'utc')::date, $3::uuid, 3, now())`,
      [recordId, sentinel, seeded.tenantId],
    );
    // The payment account of the tenant (TWS9S02), named after the tenant id.
    await c.query(
      `insert into platform.payment_accounts (account_id, tenant_id, provider, state, checked_at)
       values ($1, $2::uuid, 'stripe', 'ready', now())`,
      [paymentAccountIdOf(seeded.tenantId), seeded.tenantId],
    );
    // Tests with real visitors (TAB1S04): one running platform test that both tenants share, the
    // tenant's owner as a unit of it, the staff index row of a test with the id of the tenant's
    // record, and the tenant's switch (testing stays on) with the sentinel as its reason.
    await c.query(
      `insert into platform.experiments (id, kind, subject, name, delivery, watched_by, state,
              versions, stages, goals, min_days, max_days, origin, started_at, intake_until)
       values ($1::uuid, 'isolation.kind', $1, 'K1', 'drawn', 'engine', 'running', $2::jsonb,
               $3::jsonb, $4::jsonb, 1, 2, 'staff', now(), now() + interval '2 days')
       on conflict do nothing`,
      [
        PLATFORM_TEST,
        JSON.stringify(
          ['a', 'b'].map((key) => ({
            key,
            ref: key,
            content: null,
            droppedAt: null,
            dropCode: null,
          })),
        ),
        JSON.stringify([{ no: 1, from: new Date().toISOString(), shares: { a: 5000, b: 5000 } }]),
        JSON.stringify([{ key: 'paid', measure: 'share', role: 'winner', afterHours: 24 }]),
      ],
    );
    await c.query(
      `insert into platform.experiment_units (test_id, unit, version, stage, share, user_id, seen_at)
       values ($1::uuid, 'user:' || $2::text, 'a', 1, 5000, $2::uuid, now())`,
      [PLATFORM_TEST, user(ownerEmail)],
    );
    // The company itself as a unit of that test, and totals handed in under its id: the two rows of
    // TAB1 and TAB2 that hold a tenant's id as text.
    await c.query(
      `insert into platform.experiment_units (test_id, unit, version, stage, share, seen_at)
       values ($1::uuid, $2, 'b', 1, 5000, now())`,
      [PLATFORM_TEST, seeded.tenantId],
    );
    await c.query(
      `insert into platform.experiment_totals
         (test_id, goal, stage, version, source, n, sum, squares, hits, seq)
       values ($1::uuid, 'paid', 1, 'b', $2, 3, 1, 1, 1, 1)`,
      [PLATFORM_TEST, seeded.tenantId],
    );
    await c.query(
      `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev)
       values ($1::uuid, $2::uuid, 'isolation.kind', 'running', 1)`,
      [seeded.tenantId, recordId],
    );
    await c.query(
      `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
       values ('tenant:' || $1::text, $1::uuid, false, $2, $3::uuid)`,
      [seeded.tenantId, `${sentinel} reason`, newId()],
    );
    // What a version of an automation did for the tenant on a day, and its switch (track TSI1): a
    // key no code registers, and a switch that switches nothing.
    await c.query(
      `insert into platform.automation_totals
         (key, number, trial_id, stage, tenant_id, day, seq, units, counted, runs, failures,
          touches, mosts, quiet, figures)
       values ('isolation.world', 1, '00000000-0000-0000-0000-000000000000', 0, $1::uuid,
               (timezone('UTC', now()))::date, 1, 1, 1, 1, 0, 0, 0, '{}', '{}')`,
      [seeded.tenantId],
    );
    await c.query(
      `insert into platform.automation_switches (scope, key, tenant_id)
       values ('tenant', 'isolation.world', $1::uuid)`,
      [seeded.tenantId],
    );
    // A name of the tenant's website (TWS1S01): active, a domain of its own, named after the tenant.
    await c.query(
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
       values ($1, $2::uuid, $3::uuid, 'custom', 'active', now())`,
      [siteHost, seeded.tenantId, siteId],
    );
    // What staff see of that website in their list (TWS12S01).
    await c.query(
      `insert into platform.site_states
         (tenant_id, site_id, status, flagged, live_at, read_at, looked_on, look_failed)
       values ($1::uuid, $2::uuid, 'live', false, now(), now(), current_date, 0)`,
      [seeded.tenantId, siteId],
    );
    // Its numbers of an hour that is over (TWS12S07b).
    await c.query(
      `insert into platform.site_measures (tenant_id, site_id, hour, kind, count)
       select $1::uuid, $2::uuid, date_trunc('hour', now()) - interval '2 hours', k, 5
         from unnest(array['requests', 'errors']) k`,
      [seeded.tenantId, siteId],
    );
    // What a visitor reported of it (TWS12S07a).
    await c.query(
      `insert into platform.site_reports
         (id, command_id, tenant_id, site_id, version_id, private, page, reason, text, email,
          suspect, new_sender)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, false, 'home', 'fraud', $6, $7,
               false, true)`,
      [
        ...[newId(), newId(), seeded.tenantId, siteId, newId()],
        ...[`Report ${siteHost}`, `visitor@${siteHost}`],
      ],
    );
    // An open offer of the tenant to the shelf of learned import profiles (TIMPL1S03): its text and
    // its unfamiliar header are the sentinel.
    await c.query(
      `insert into platform.intake_profile_offers
         (id, tenant_id, offered_by, state, signatures, body, unfamiliar)
       values ($1::uuid, $2::uuid, $3::uuid, 'offered', array[$4::text], $5::text::jsonb,
               array[$6::text])`,
      [
        intakeOfferId,
        seeded.tenantId,
        user(ownerEmail),
        createHash('sha256').update(`k1-offer-${seeded.tenantId}`).digest('hex'),
        JSON.stringify({ version: 1, from: [`${sentinel} header`] }),
        `${sentinel} header`,
      ],
    );
    return String(row?.id);
  });
  // The keys of the sign-in functions (migration 0100): a session token of the owner on the
  // tenant's host, and a sign-in code row named by the tenant id, its value the sentinel.
  const verificationId = newId();
  const verificationIdentifier = `k1-code:${seeded.tenantId}`;
  const sessionToken = await onHeld('platform', async (c) => {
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

  // The tenant's default legal entity, as provisioning makes it, its name holding the sentinel.
  const entity = await ensureDefaultEntity(db, actor, { name: `${sentinel} entity` });
  // A manual USD to SEK rate of the tenant alone, its note holding the sentinel.
  await setRate(
    { db, actor, tenant: { id: seeded.tenantId, name: sentinel }, limits: {} },
    {
      base: 'USD',
      quote: 'SEK',
      day: plan.manualRate.day,
      rate: plan.manualRate.rate,
      note: `${sentinel} rate`,
    },
  );

  // A tax registration of that entity (part 15), its VAT number the sentinel. Plain SQL: the entity
  // has no country, so the product would refuse it until a country pack is applied.
  const taxRegistrationId = newId();
  await asBuildOwner(
    seeded.tenantId,
    `insert into tenant.tax_registrations
       (tenant_id, id, legal_entity_id, country, scheme, vat_number, valid_from)
     values ($1::uuid, $2::uuid, $3::uuid, 'SE', 'vat', $4, '2020-01-01')`,
    [seeded.tenantId, taxRegistrationId, entity.id, sentinel],
  );

  // A draft invoice of the entity with one line (T15IS04), made as the owner makes
  // one; the buyer's name, a person's, and the line's text carry the sentinel.
  const invoiceFields = columnsOfType(INVOICE_TYPE_IDS.invoice);
  const lineFields = columnsOfType(INVOICE_TYPE_IDS.line);
  const invoiced = async (typeId: string, values: Record<string, unknown>): Promise<string> => {
    const res = await as.call('records.create', { typeId, values });
    if (res.status !== 200) throw new Error(`world: records.create answered ${res.status}`);
    return (res.data as { id: string }).id;
  };
  const invoiceId = await invoiced(INVOICE_TYPE_IDS.invoice, {
    [invoiceFields('legal_entity_id')]: entity.id,
    [invoiceFields('buyer_name')]: `${sentinel} buyer`,
  });
  await invoiced(INVOICE_TYPE_IDS.line, {
    [lineFields('invoice_id')]: invoiceId,
    [lineFields('description')]: `${sentinel} service`,
    [lineFields('quantity')]: 1,
    [lineFields('unit_price')]: { amount: 4711, currency: entity.baseCurrency },
  });
  // A second one, posted (T15IS09). With SQL: the entity has no country pack to post it by, and no
  // record event starts jobs in every test that runs the tenant's jobs to their end.
  const invoicePaymentId = newId();
  const postedInvoiceId = await inTenant(
    'admin',
    'tenant',
    seeded.tenantId,
    async (c) => {
      const owned = { owner_id: user(ownerEmail), created_by: user(ownerEmail) };
      const id = await draftInvoice(c, seeded.tenantId, entity.id, {
        ...owned,
        type_id: INVOICE_TYPE_IDS.invoice,
        currency: entity.baseCurrency,
        buyer_name: `${sentinel} buyer`,
      });
      await documentWrite(c, true);
      await put(c, 'rt_invoice_line', {
        ...owned,
        tenant_id: seeded.tenantId,
        id: newId(),
        type_id: INVOICE_TYPE_IDS.line,
        invoice_id: id,
        position: 1,
        description: `${sentinel} service`,
        quantity: 1,
        unit_price: 4711,
        unit_price_currency: entity.baseCurrency,
        net_amount: 4711,
        net_amount_currency: entity.baseCurrency,
        tax_category: 'S',
        tax_rate: 25,
        posted_tax_code: 'S25',
      });
      // What a posting and the payment below leave on the invoice.
      const money = (column: string, amount: number) =>
        `${column} = ${amount}, ${column}_currency = $2`;
      await must(
        c,
        `update tenant.rt_invoice
            set ${money('net_total', 4711)}, ${money('tax_total', 1178)}, ${money('total', 5889)},
                ${money('credited_amount', 0)}, ${money('paid_amount', 100)},
                ${money('open_amount', 5789)}, payment_state = 'partial'
          where id = $1::uuid`,
        [id, entity.baseCurrency],
      );
      const outcome = await postOutcome(c, id);
      if (outcome !== OK) throw new Error(`world: posting the invoice answered ${outcome}`);
      // Its payment (T15IS10).
      await put(c, 'invoicing_payments', {
        tenant_id: seeded.tenantId,
        id: invoicePaymentId,
        document_id: id,
        legal_entity_id: entity.id,
        paid_on: '2026-01-15',
        amount: 100,
        currency: entity.baseCurrency,
        method: 'bank',
        reference: `${sentinel} reference`,
        note: `${sentinel} note`,
      });
      return id;
    },
    true,
  );

  // What a version of an automation did for the tenant (track TSI1): the row its totals above count,
  // so that a change or a removal of another tenant's units is seen, not only a new one.
  await asBuildOwner(
    seeded.tenantId,
    `insert into tenant.automation_units (tenant_id, key, unit, number, runs)
     values ($1::uuid, 'isolation.world', $2, 1, 1)`,
    [seeded.tenantId, sentinel],
  );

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
  // The workflow's rows: its definition, a run of the owner's click on the record with one queued
  // step run, an open approval of that run (the owner its assignee), a hook and a schedule row.
  const body = workflowBody(shared, own, sentinel);
  const defHash = definitionHash(body);
  const wf = { runId: newId(), stepRunId: newId(), approvalId: newId(), hookId: newId() };
  const ownerId = user(ownerEmail);
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'workflow_definitions',
      values: { workflow_id: own.workflowId, hash: defHash, body: JSON.parse(canonicalJson(body)) },
    },
    {
      table: 'workflow_runs',
      values: {
        id: wf.runId,
        workflow_id: own.workflowId,
        def_hash: defHash,
        config_version: Math.max(...versions.map((v) => v.version)),
        trigger_kind: 'button',
        trigger_key: `btn:${newId()}`,
        type_id: shared.sharedTypeId,
        record_id: recordId,
        started_by: ownerId,
        principal_kind: 'user',
        principal_user_id: ownerId,
        status: 'running',
      },
    },
    {
      table: 'workflow_step_runs',
      values: { id: wf.stepRunId, run_id: wf.runId, step_id: own.stepId, seq: 1, status: 'queued' },
    },
    {
      table: 'workflow_approvals',
      values: {
        id: wf.approvalId,
        run_id: wf.runId,
        step_run_id: wf.stepRunId,
        workflow_id: own.workflowId,
        type_id: shared.sharedTypeId,
        record_id: recordId,
        title: en(`${sentinel} approval`),
      },
    },
    {
      table: 'workflow_approval_assignees',
      values: { approval_id: wf.approvalId, user_id: ownerId },
    },
    { table: 'workflow_hooks', values: { id: wf.hookId, workflow_id: own.workflowId } },
    { table: 'workflow_schedules', values: { workflow_id: own.workflowId } },
  ]);
  // The owner has a layer of their own (TUP5S02), arranged the menu (TUP1S05) and has two pages
  // (TUP3S02), whose titles and screens carry the sentinel, so an answer that holds one shows it.
  const personalPageId = newId();
  const sparePersonalPageId = newId();
  const ownPage = (id: string, title: string, position: number) => ({
    table: 'personal_pages',
    values: {
      id,
      user_id: ownerId,
      title: `${sentinel} ${title}`,
      screen: { blocks: [{ id: newId(), type: 'text', text: `${sentinel} ${title} text` }] },
      position,
    },
  });
  await seedWorkflowRows(seeded.tenantId, [
    { table: 'personal_users', values: { user_id: ownerId, has_layout: true, has_pages: true } },
    ownPage(personalPageId, 'own page', 0),
    ownPage(sparePersonalPageId, 'spare own page', 1),
    {
      table: 'personal_layouts',
      values: { user_id: ownerId, layout: { root: { order: [sentinel], hidden: [] } } },
    },
  ]);
  // An API key of the owner (T09AS09) and one hour of its use; its name and the caller address
  // carry the sentinel, so an answer that holds them shows it.
  const apiKeyId = newId();
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'api_keys',
      values: {
        id: apiKeyId,
        name: `${sentinel} key`,
        role_id: own.roleId,
        created_by: ownerId,
      },
    },
  ]);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.api_key_hours (tenant_id, key_id, hour, calls, addresses)
       values ($1::uuid, $2::uuid, date_trunc('hour', now(), 'UTC'), 1, array[$3::text])`,
      [seeded.tenantId, apiKeyId, `${sentinel} caller`],
    ),
  );
  const webhooks = await seedWebhooks(seeded.tenantId, sentinel, shared, recordId);
  // The customer portal's settings (T20AS11): an enabled row (version 1) whose title carries the
  // sentinel, so an answer that holds it shows it.
  await seedWorkflowRows(seeded.tenantId, [
    { table: 'portal_settings', values: { enabled: true, title: en(`${sentinel} portal`) } },
  ]);
  // One invited portal user (T20AS12) whose name and address carry the sentinel.
  const portalUserId = newId();
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'portal_users',
      values: {
        id: portalUserId,
        email: `portal.${sentinel}@example.test`,
        name: `${sentinel} portal user`,
        status: 'invited',
      },
    },
  ]);
  // An active portal user (T20AS14) whose name and address carry the sentinel, signed in on the
  // tenant's portal host through the sign-in routes (a code by email, then its check), as a
  // person signs in; they hold the tenant's portal role and stand for its record: the portal session of isolation/portal.test.ts. The plan `isolation` has the
  // feature `portal` and the settings row above is enabled.
  const portalHost = portalHostFor(sentinel);
  const portalEmail = `portal.active.${sentinel}@example.test`;
  const portalActiveUserId = newId();
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'portal_users',
      values: {
        id: portalActiveUserId,
        email: portalEmail,
        name: `${sentinel} portal member`,
        status: 'invited',
        role_ids: [own.portalRoleId],
        record_type_id: shared.sharedTypeId,
        record_id: recordId,
      },
    },
  ]);
  const portalSession = await portalSignIn(portalEmail, portalHost);
  if (portalSession.portalUserId !== portalActiveUserId) {
    throw new Error('world: the portal sign-in signed in another portal user');
  }
  // An active public link of the owner to that record through that role (T20DS03a), with the page
  // `portalLinks.create` would take; its note carries the sentinel. The row holds the token's hash,
  // the world keeps the token.
  const portalLinkId = newId();
  const portalLinkToken = newPortalToken();
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'portal_links',
      values: {
        id: portalLinkId,
        token_hash: portalTokenHash(portalLinkToken),
        record_type_id: shared.sharedTypeId,
        record_id: recordId,
        role_id: own.portalRoleId,
        page_id: own.portalLinkPageId,
        param_name: 'item',
        note: `${sentinel} link`,
        expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        revoked_at: null,
        created_by: user(ownerEmail),
      },
    },
  ]);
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
  // Two kept voice recordings of the owner (TAS3S05), the second past its day: `voice.recordings.sweep`
  // of another tenant would take it if it looked beyond its own.
  const voiceRecording = await seedRecording(seeded.tenantId, user(ownerEmail));
  const oldRecording = await seedRecording(seeded.tenantId, user(ownerEmail), {
    ageHours: 31 * 24,
  });
  // A report export of each format the owner asked for (part 10, T10B), `queued`: the jobs
  // `reports.export.pdf` and `reports.export.xlsx` make them.
  const reportOutput = async (format: 'pdf' | 'xlsx'): Promise<string> => {
    const outputId = newId();
    await commitChange(db, {
      actor: { userId: user(ownerEmail), staffId: null, requestId: actor.requestId },
      action: 'report.export_requested',
      object: { kind: 'print_output', id: outputId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) =>
        createOutput(tx, {
          id: outputId,
          userId: user(ownerEmail),
          source: 'report',
          format,
          pageId: own.reportPageId,
          lang: 'en',
          vars: {},
          permVersion: permissionsVersion(
            [shared.roleId],
            Math.max(...versions.map((v) => v.version)),
          ),
        }),
      audit: (row) => ({ outputId: row.id, pageId: own.reportPageId, format }),
      events: (row) => [{ topic: 'report.export_requested', payload: { outputId: row.id } }],
    });
    return outputId;
  };
  const reportPdfOutputId = await reportOutput('pdf');
  const reportXlsxOutputId = await reportOutput('xlsx');
  // Two screens the owner shared as links (part 46), nobody mailed: with an address the job would
  // mail them among A's first runs.
  const sharedLink = async (name: string): Promise<string> => {
    const share = await createShare(
      db,
      { userId: user(ownerEmail), staffId: null, requestId: actor.requestId },
      {
        kind: 'link',
        title: `${sentinel} ${name}`,
        note: `${sentinel} ${name} note`,
        screen: {
          format: 1,
          title: `${sentinel} ${name}`,
          root: { id: newId(), type: 'text', v: 1, settings: { text: en(`${sentinel} ${name}`) } },
        },
        typeIds: [],
        permissionsVersion: null,
        lang: 'en',
        timeZone: 'UTC',
        addresses: [],
        commandId: newId(),
      },
    );
    return share.id;
  };
  const sharedScreenId = await sharedLink('shared screen');
  const spareSharedScreenId = await sharedLink('spare shared screen');
  // A link and a copy the owner mails, `queued` as rows without the job's event: the first job case
  // runs whatever waits, and the case of `screens.share.send` would find them sent.
  const sharedScreenMailId = newId();
  const sharedScreenCopyId = newId();
  const mailedShare = (id: string, kind: 'link' | 'copy') => ({
    table: 'shared_screens',
    values: {
      id,
      owner_id: user(ownerEmail),
      kind,
      title: `${sentinel} mailed ${kind}`,
      note: `${sentinel} mailed ${kind} note`,
      screen: {
        format: 1,
        title: '',
        root: {
          id: newId(),
          type: 'text',
          v: 1,
          settings: { text: en(`${sentinel} mailed ${kind} text`) },
          children: [
            {
              id: newId(),
              type: 'list',
              v: 1,
              settings: {
                typeId: shared.sharedTypeId,
                columns: [{ field: shared.nameFieldId }],
              },
            },
          ],
        },
      },
      permissions_version:
        kind === 'copy'
          ? permissionsVersion([shared.roleId], Math.max(...versions.map((v) => v.version)))
          : null,
      state: 'queued',
      recipients: [{ n: 1, address: `${kind}.${sentinel}@example.test`, state: 'queued' }],
      command_id: newId(),
    },
  });
  await seedWorkflowRows(seeded.tenantId, [
    mailedShare(sharedScreenMailId, 'link'),
    mailedShare(sharedScreenCopyId, 'copy'),
  ]);
  // A CSV import of the owner (T06CS05b), `running`, with one chunk whose cell is the sentinel.
  const importId = newId();
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'imports',
      values: {
        id: importId,
        type_id: shared.sharedTypeId,
        mode: 'create',
        status: 'running',
        header: ['name'],
        rows: 1,
        created_by: user(ownerEmail),
      },
    },
    {
      table: 'import_chunks',
      values: {
        import_id: importId,
        lines: [{ commandId: newId(), cells: [`${sentinel} import`] }],
      },
    },
  ]);
  const intake = await seedIntake({
    tenantId: seeded.tenantId,
    subdomain: sentinel,
    ownerId: user(ownerEmail),
    sharedTypeId: shared.sharedTypeId,
    recordId,
  });
  // A paused scheduled import of the owner (T09FS07b) over the connection above.
  const importScheduleId = newId();
  const outside = await readConnection(db, connection.id);
  if (!outside) throw new Error('world: the connection is gone');
  await seedWorkflowRows(seeded.tenantId, [
    {
      table: 'import_schedules',
      values: {
        id: importScheduleId,
        name: `${sentinel} schedule`,
        connection_id: connection.id,
        connection_pin: connectionPin(outside),
        rows: { format: 'json', pointer: '/items' },
        mapping: [{ from: '/name', fieldId: shared.nameFieldId }],
        type_id: shared.sharedTypeId,
        owner_user_id: user(ownerEmail),
        status: 'paused',
      },
    },
  ]);
  // Offline use allowed for every member (part 21) and one active device of the owner, its label
  // the sentinel's, written as `offline.settingsSet` and `offline.enroll` write them.
  const offlineDeviceId = newId();
  await commitChange(db, {
    actor: { userId: user(ownerEmail), staffId: null, requestId: actor.requestId },
    action: 'offline.device_enroll',
    object: { kind: 'offline_device', id: offlineDeviceId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.offline_settings
           (tenant_id, allowed, max_days, role_ids, consent_at, consent_by, updated_by)
         values ($1::uuid, true, 3, null, now(), $2::uuid, $2::uuid)`,
        [tx.tenantId, user(ownerEmail)],
      );
      await tx.query(
        `insert into tenant.offline_devices (tenant_id, id, user_id, label)
         values ($1::uuid, $2::uuid, $3::uuid, $4)`,
        [tx.tenantId, offlineDeviceId, user(ownerEmail), `${sentinel} device`],
      );
      return { deviceId: offlineDeviceId, label: `${sentinel} device` };
    },
    audit: (result) => result,
    events: (result) => [
      {
        topic: 'offline.device_enrolled',
        payload: { deviceId: result.deviceId, userId: user(ownerEmail) },
      },
    ],
  });
  // A stored chat conversation of the owner (T13DS03a), asked through the real `ai.converse`
  // (the scripted stand-in model answers); its title is the question, which names the sentinel. The
  // answer proposes two records of the shared type (`proposalFixture`), for `ai.actionConfirm` and
  // `ai.actionDismiss`.
  const aiMessageId = newId();
  const asked = await as.call('ai.converse', {
    conversationId: null,
    messageId: aiMessageId,
    text: aiQuestion(sentinel),
  });
  if (asked.status !== 200) {
    throw new Error(`world: ai.converse answered ${asked.status} ${JSON.stringify(asked.data)}`);
  }
  const { conversationId: aiConversationId, message } = asked.data as {
    conversationId: string;
    message: { parts: { kind: string; proposalId?: string }[] };
  };
  const [aiProposalId, aiSpareProposalId] = message.parts.flatMap((p) => p.proposalId ?? []);
  if (!aiProposalId || !aiSpareProposalId) {
    throw new Error(`world: ai.converse proposed nothing: ${JSON.stringify(message.parts)}`);
  }
  // A second one for `ai.conversationRemove` (T13DS03b): removing it leaves the first in place.
  const askedSpare = await as.call('ai.converse', {
    conversationId: null,
    messageId: newId(),
    text: `${sentinel} spare question: how many records are there?`,
  });
  if (askedSpare.status !== 200) {
    throw new Error(
      `world: ai.converse answered ${askedSpare.status} ${JSON.stringify(askedSpare.data)}`,
    );
  }
  const aiSpareConversationId = (askedSpare.data as { conversationId: string }).conversationId;
  const assistantTurns = await seedAssistantTurns(seeded.tenantId, sentinel, user(ownerEmail), {
    assistantTurnId: aiMessageId,
    conversationId: aiConversationId,
  });
  // A single sign-on connection (part 12), a draft: no discovery, no event that ends a session.
  const ssoConnection = await saveSsoConnection(
    db,
    actor,
    {
      protocol: 'oidc',
      name: `${sentinel} sign-on`,
      status: 'draft',
      oidc: {
        issuer: `https://idp.${sentinel}.example.com`,
        clientId: `${sentinel}-client`,
        clientSecret: `${sentinel}-client-secret`,
      },
    },
    (roleIds) => [...roleIds],
  );
  // A directory token (part 12): the second of the two a tenant may have is left to the calls.
  const scimToken = await createScimToken(db, actor, `${sentinel} directory`);
  // A group of that directory. It has no members, so no map a call saves changes anybody's access.
  const directoryGroup = await createGroup(
    { db, tokenId: scimToken.id, auth: undefined, hooks: provisioningHooks() },
    { schemas: [GROUP_SCHEMA], displayName: `${sentinel} directory group` },
  );
  const ids: TenantIds = {
    tenantId: seeded.tenantId,
    host: seeded.host,
    subdomain: sentinel,
    siteHost,
    siteId,
    ...site,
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
    keptFileId,
    ...assistantFiles,
    ...assistantTurns,
    staffAccessId,
    connectionId: connection.id,
    oauthConnectionId: oauthConnection.id,
    dataSourceId: own.dataSourceId,
    importScheduleId,
    importScheduleVersion: 1,
    inboxChannelId: inboxChannel.id,
    inboxChannelVersion: inboxChannel.version,
    inboxWaChannelId: waChannel.id,
    inboxWaSpareConnectionId: waSpare.id,
    inboxWaSpareNumber: waSpare.phone,
    inboxWidgetChannelId: widgetChannel.id,
    inboxWidgetChannelVersion: widgetChannel.version,
    inboxLeadId: inbox.leadId,
    inboxOtherLeadId: inbox.otherLeadId,
    inboxSuggestionId: inbox.suggestionId,
    inboxConversationId: inbox.conversationId,
    inboxConversationVersion: 0,
    inboxMessageId: inbox.messageId,
    inboxFailedMessageId: inbox.failedMessageId,
    knowledgeSourceId: knowledge.sourceId,
    knowledgeSourceVersion: 1,
    knowledgeItemId: knowledge.itemId,
    knowledgeItemVersion: 1,
    version: Math.max(...versions.map((v) => v.version)),
    draftRev: 0,
    latestVersion: 0,
    recordVersion: 0,
    orgUnitId: unit.id,
    orgUnitVersion: unit.version,
    groupId: group.id,
    groupVersion: group.version,
    entityId: entity.id,
    entityVersion: entity.version,
    taxRegistrationId,
    invoiceId,
    postedInvoiceId,
    invoicePaymentId,
    manualRateDay: plan.manualRate.day,
    notificationId,
    pushEndpoint,
    pushSubscriptionId: subscribed.id,
    workflowId: own.workflowId,
    runId: wf.runId,
    stepRunId: wf.stepRunId,
    approvalId: wf.approvalId,
    hookId: wf.hookId,
    commentId,
    printPageId: own.printPageId,
    printEmailPageId: own.printEmailPageId,
    printOutputId,
    voiceRecordingId: voiceRecording.id,
    reportPageId: own.reportPageId,
    reportPdfOutputId,
    reportXlsxOutputId,
    sharedScreenId,
    spareSharedScreenId,
    sharedScreenMailId,
    sharedScreenCopyId,
    personalPageId,
    sparePersonalPageId,
    importId,
    ...intake,
    offlineDeviceId,
    scheduleBookingId: schedule.bookingId,
    scheduleSlotId: schedule.slotId,
    scheduleSettingsVersion: 0,
    scheduleCalendlyConnectionId: schedule.calendlyConnectionId,
    aiConversationId,
    aiMessageId,
    aiSpareConversationId,
    aiProposalId,
    aiSpareProposalId,
    scheduleCalendarConnectionId: schedule.calendarConnectionId,
    scheduleCalendarId: `calendar@${sentinel}.example.test`,
    ssoConnectionId: ssoConnection.id,
    scimTokenId: scimToken.id,
    directoryGroupId: directoryGroup.id,
    paymentAccountId: paymentAccountIdOf(seeded.tenantId),
    paymentId,
    intakeOfferId,
    portalSettingsVersion: 1,
    portalUserId,
    portalUserVersion: 1,
    portalHost,
    portalActiveUserId,
    portalRoleId: own.portalRoleId,
    portalRecordId: recordId,
    portalLinkPageId: own.portalLinkPageId,
    portalLinkId,
    apiKeyId,
    ...webhooks,
  };
  const tenant: Tenant = {
    ids,
    sentinel,
    db,
    owner,
    ownerApp,
    ownerEmail,
    memberEmail: email('member'),
    spareEmail: email('spare'),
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
      ids.keptFileId,
      ids.assistantFileId,
      ids.expiredAssistantFileId,
      ids.assistantWorkingTurnId,
      ids.staffAccessId,
      ids.connectionId,
      ids.oauthConnectionId,
      ids.dataSourceId,
      ids.importScheduleId,
      ids.inboxChannelId,
      ids.inboxWaChannelId,
      waConnection.id,
      ids.inboxWaSpareConnectionId,
      ids.inboxWidgetChannelId,
      widgetChannel.externalId,
      ids.inboxLeadId,
      ids.inboxOtherLeadId,
      ids.inboxSuggestionId,
      ids.inboxConversationId,
      ids.inboxMessageId,
      ids.inboxFailedMessageId,
      ids.knowledgeSourceId,
      ids.knowledgeItemId,
      draftType.id,
      ids.orgUnitId,
      ids.groupId,
      ids.entityId,
      ids.taxRegistrationId,
      ids.invoiceId,
      ids.postedInvoiceId,
      ids.invoicePaymentId,
      ids.notificationId,
      ids.pushEndpoint,
      ids.pushSubscriptionId,
      ids.workflowId,
      ids.runId,
      ids.stepRunId,
      ids.approvalId,
      ids.hookId,
      ids.commentId,
      ids.printPageId,
      ids.printEmailPageId,
      ids.printOutputId,
      ids.voiceRecordingId,
      voiceRecording.fileId,
      oldRecording.id,
      oldRecording.fileId,
      ids.reportPageId,
      ids.reportPdfOutputId,
      ids.reportXlsxOutputId,
      ids.sharedScreenId,
      ids.spareSharedScreenId,
      ids.sharedScreenMailId,
      ids.sharedScreenCopyId,
      ids.personalPageId,
      ids.sparePersonalPageId,
      ids.importId,
      ids.intakeProjectId,
      ids.intakeRunId,
      ids.intakeSourceId,
      ids.intakeFileId,
      ids.intakeObjectKey,
      ids.offlineDeviceId,
      ids.scheduleBookingId,
      ids.scheduleCalendlyConnectionId,
      ids.aiConversationId,
      ids.aiMessageId,
      ids.aiSpareConversationId,
      ids.aiProposalId,
      ids.aiSpareProposalId,
      ids.scheduleCalendarConnectionId,
      ids.ssoConnectionId,
      ids.scimTokenId,
      ids.directoryGroupId,
      ids.paymentAccountId,
      ids.paymentId,
      ids.intakeOfferId,
      ids.portalUserId,
      ids.portalActiveUserId,
      ids.portalRoleId,
      ids.portalLinkPageId,
      ids.portalLinkId,
      portalLinkToken,
      ids.apiKeyId,
      ids.webhookEndpointId,
      ids.webhookDeliveryId,
      ids.webhookPausedEndpointId,
      // The token of the portal session: an answer to A that holds B's shows it.
      portalSession.cookie.slice(portalSession.cookie.indexOf('=') + 1),
    ],
    draftTypeId: draftType.id,
    portal: { cookie: portalSession.cookie, portalUserId: portalActiveUserId, email: portalEmail },
    portalLink: { token: portalLinkToken },
  };
  await refresh(tenant);
  return tenant;
}

/**
 * The outgoing webhooks of a tenant (T09ES04), written as rows: two endpoints for the shared type
 * as the owner's role, their name and address carrying the sentinel, each with a sealed secret of
 * its own. The first has a `failed` delivery; the second is `paused` and has a `held` one.
 */
async function seedWebhooks(
  tenantId: string,
  sentinel: string,
  shared: World['shared'],
  recordId: string,
): Promise<Pick<TenantIds, 'webhookEndpointId' | 'webhookDeliveryId' | 'webhookPausedEndpointId'>> {
  const ids = {
    webhookEndpointId: newId(),
    webhookDeliveryId: newId(),
    webhookPausedEndpointId: newId(),
  };
  const host = `hooks.${sentinel}.example.test`;
  const typeId = shared.sharedTypeId;
  const endpoint = (id: string, name: string, state: Record<string, unknown> = {}) => ({
    table: 'webhook_endpoints',
    values: {
      id,
      name: `${sentinel} ${name}`,
      url: `https://${host}/${sentinel}/${name}`,
      host,
      // Wants nothing a suite writes, so the jobs of other cases add no delivery.
      events: ['webhooktest.nothing'],
      type_ids: [typeId],
      role_id: shared.roleId,
      secret_box: sealSecrets(tenantId, id, { current: newWebhookSecret() }),
      ...state,
    },
  });
  const about = { topic: 'record.deleted', type_id: typeId, record_id: recordId };
  await seedWorkflowRows(tenantId, [
    endpoint(ids.webhookEndpointId, 'receiver'),
    endpoint(ids.webhookPausedEndpointId, 'paused', {
      status: 'paused',
      paused_reason: 'failing',
    }),
    {
      table: 'webhook_deliveries',
      values: {
        ...about,
        id: ids.webhookDeliveryId,
        endpoint_id: ids.webhookEndpointId,
        status: 'failed',
        attempts: 7,
        last_status: 500,
        last_code: 'http_500',
      },
    },
    {
      table: 'webhook_deliveries',
      values: { ...about, endpoint_id: ids.webhookPausedEndpointId, status: 'held' },
    },
  ]);
  return ids;
}

/**
 * The schedule of a tenant (TSCHS09): bound to the CRM booking type, `SCHEDULE_WORLD_RULES` saved,
 * one meeting booked by the owner on a day of `slotsAhead`, through `schedule.slots` and `schedule.book` (its title and
 * customer carry the sentinel), and a `calendly` connection with the test token sealed in its box,
 * not linked (the valid calls of `schedule.calendly.*` link it against the fake of Calendly), and a
 * `google_calendar` connection without tokens, not linked (`schedule.calendars.*`; without a token
 * no job calls the vendor for it). Answers the booking, a second free slot and the connections.
 */
async function seedSchedule(
  db: TenantDb,
  as: ReturnType<TestApp['as']>,
  sentinel: string,
): Promise<{
  bookingId: string;
  slotId: string;
  calendlyConnectionId: string;
  calendarConnectionId: string;
}> {
  await bindSchedule(db, actor, await publishedSchema(db.tenantId));
  const { version } = await readScheduleSettings(db);
  await setScheduleSettings(db, actor, SCHEDULE_WORLD_RULES, version);
  const offered = await as.call('schedule.slots', slotsAhead());
  const slots = (offered.data as { slots?: { id: string }[] }).slots ?? [];
  const [first, second] = pickSlots(slots);
  if (offered.status !== 200 || !first || !second) {
    throw new Error(`world: schedule.slots answered ${offered.status} with ${slots.length} slots`);
  }
  const booked = await as.call('schedule.book', {
    slotId: first.id,
    title: `${sentinel} meeting`,
    customer: { name: `${sentinel} customer`, email: `meeting@${sentinel}.example.test` },
    notes: `${sentinel} notes`,
    commandId: newId(),
  });
  if (booked.status !== 200) {
    throw new Error(
      `world: schedule.book answered ${booked.status} ${JSON.stringify(booked.data)}`,
    );
  }
  const calendlyConnectionId = await addCalendlyConnection(db, actor);
  const calendarConnectionId = newId();
  await createConnection(
    db,
    actor,
    {
      id: calendarConnectionId,
      key: `g_${sentinel}`,
      name: `${sentinel} google calendar`,
      connector: googleCalendar.key,
      settings: {},
    },
    { features: FEATURE_KEYS },
  );
  return {
    bookingId: (booked.data as { id: string }).id,
    slotId: second.id,
    calendlyConnectionId,
    calendarConnectionId,
  };
}

/**
 * The knowledge base of a tenant (TKNWS09): its website source, `ready` (no crawl queued, so the
 * valid `crawl` is not refused `knowledge_crawl_running`), and one fact a person wrote, both
 * named after the tenant. Written with plain SQL as the migrator (no audit row, no event, no job);
 * the same rows again (`on conflict do nothing`) when a call removed the source.
 */
export async function seedKnowledge(
  tenantId: string,
  sentinel: string,
  ids: { sourceId: string; itemId: string } = { sourceId: newId(), itemId: newId() },
): Promise<{ sourceId: string; itemId: string }> {
  const host = `www.${sentinel}.example.com`;
  await onHeld('tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.knowledge_sources (tenant_id, id, url, host, status)
       values ($1::uuid, $2::uuid, $3, $4, 'ready') on conflict do nothing`,
      [tenantId, ids.sourceId, `https://${host}/`, host],
    );
    await c.query(
      `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content)
       values ($1::uuid, $2::uuid, 'manual', 'services', $3, $4) on conflict do nothing`,
      [
        tenantId,
        ids.itemId,
        `${sentinel} roof repairs`,
        `${sentinel} repairs roofs and gutters across the county.`,
      ],
    );
    await c.query('commit');
  });
  return ids;
}

/** The ids of a tenant's intake project and of what stands in it. */
export type IntakeIds = Pick<
  TenantIds,
  'intakeProjectId' | 'intakeRunId' | 'intakeSourceId' | 'intakeFileId' | 'intakeObjectKey'
>;
/** The tenant whose intake project `seedIntake` writes: its owner, and the record it "imported". */
export type IntakeHome = Pick<
  TenantIds,
  'tenantId' | 'subdomain' | 'ownerId' | 'sharedTypeId' | 'recordId'
>;

/** The file of a tenant's intake project: one person whose name carries the sentinel. */
export const intakeCsv = (sentinel: string): Uint8Array =>
  new TextEncoder().encode(`Id,Name\n1,${sentinel} person\n`);

/** The set-up of a tenant's intake project (TIMPCS03): one new record type with the sentinel in its label. */
function seededSetup(sentinel: string, objectId: string) {
  const type = { key: 'visit', label: `${sentinel} visit`, pluralLabel: `${sentinel} visits` };
  const item = {
    key: `type:${type.key}`,
    kind: 'type',
    label: type.label,
    detail: type.pluralLabel,
    objectId,
    choice: 'create',
    notes: ['needs_roles_grant'],
  };
  return { wishes: { language: 'en', types: [type], fields: [], options: [] }, items: [item] };
}

/**
 * The intake project of a tenant (TIMPS1S03; docs/design/part-40-core.md section 3), plain rows as
 * the import will write them: the project of the owner named after the sentinel, a finished
 * `collect` run, one uploaded source with its `file_objects` row (kind `intake_source`) and its
 * bytes in the active store (size and hash are theirs), one table with one staged row, a key, a page of
 * what the source says about itself, the link of that row to `recordId`, its ledger row, and a set-up
 * nobody settled (`intake_setup`, TIMPCS03).
 *
 * With `ids` it puts the project of those ids back as it was: every row of the project and of its
 * runs goes first, those a call or a job added too, then the rows and the bytes are written again.
 */
export async function seedIntake(
  home: IntakeHome,
  ids: IntakeIds = {
    intakeProjectId: newId(),
    intakeRunId: newId(),
    intakeSourceId: newId(),
    intakeFileId: newId(),
    intakeObjectKey: `${home.subdomain} contacts`,
  },
): Promise<IntakeIds> {
  const { tenantId, subdomain } = home;
  const {
    intakeProjectId: project,
    intakeRunId: run,
    intakeSourceId: source,
    intakeFileId: file,
    intakeObjectKey: objectKey,
  } = ids;
  const person = `${subdomain} person`;
  const bytes = intakeCsv(subdomain);
  const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
  const name = `${subdomain} contacts.csv`;
  const cells = ['1', person];
  const now = new Date().toISOString();
  const object = { project_id: project, object_no: 1 };
  const link = { source_object: objectKey, source_key: 'i:1', run_id: run };
  const record = { type_id: home.sharedTypeId, record_id: home.recordId };
  const rows: [string, Record<string, unknown>][] = [
    [
      'intake_projects',
      { id: project, name: `${subdomain} project`, owner_user_id: home.ownerId, state: 'open' },
    ],
    [
      'intake_runs',
      {
        id: run,
        project_id: project,
        kind: 'collect',
        state: 'done',
        counts: { objects: { [objectKey]: { rows: 1 } } },
        started_at: now,
        finished_at: now,
      },
    ],
    [
      'file_objects',
      {
        id: file,
        kind: 'intake_source',
        name,
        content_type: 'text/csv',
        size: bytes.byteLength,
        sha256: sha256(bytes),
        status: 'scanning',
        uploaded_by: home.ownerId,
      },
    ],
    [
      'intake_sources',
      {
        id: source,
        project_id: project,
        file_id: file,
        name,
        size: bytes.byteLength,
        state: 'uploaded',
      },
    ],
    [
      'intake_objects',
      {
        ...object,
        object_key: objectKey,
        source_id: source,
        name: objectKey,
        columns: ['Id', 'Name'],
        signature: sha256('id\nname'),
        rows: 1,
        bytes: JSON.stringify(cells).length,
        state: 'ready',
      },
    ],
    ['intake_rows', { ...object, row_no: 1, cells }],
    ['intake_keys', { ...object, column_no: 1, key_hash: sha256(person), row_no: 1 }],
    ['intake_source_info', { project_id: project, run_id: run, items: [{ name: person }] }],
    ['intake_links', { ...link, ...record, project_id: project, record_version: 1 }],
    ['intake_writes', { ...link, ...record, command_id: newId(), object_no: 1, row_no: 1 }],
    // The project's own id is its revision, so that the row comes back the same.
    [
      'intake_setup',
      {
        project_id: project,
        revision: project,
        ...seededSetup(subdomain, project),
        plan_version: 0,
      },
    ],
  ];
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `delete from tenant.intake_writes where run_id = $1::uuid or run_id in
         (select id from tenant.intake_runs where project_id = $2::uuid)`,
      [run, project],
    );
    await c.query(
      `delete from tenant.file_objects where kind = 'intake_source' and (id = $1::uuid or id in
         (select file_id from tenant.intake_sources where project_id = $2::uuid))`,
      [file, project],
    );
    for (const table of [
      'intake_setup',
      'intake_links',
      'intake_source_info',
      'intake_keys',
      'intake_rows',
      'intake_objects',
      'intake_sources',
      'intake_runs',
    ]) {
      await c.query(`delete from tenant.${table} where project_id = $1::uuid`, [project]);
    }
    await c.query('delete from tenant.intake_projects where id = $1::uuid', [project]);
    for (const [table, values] of rows) {
      const row = { ...tenantRows[table]?.(tenantId).row, ...values, tenant_id: tenantId };
      const { text, params } = insertSql(table, row as Parameters<typeof insertSql>[1]);
      await c.query(text, params);
    }
    await c.query('commit');
  });
  await objectStore()?.write({ tenantId, fileId: file, contentType: 'text/csv', bytes });
  return {
    intakeProjectId: project,
    intakeRunId: run,
    intakeSourceId: source,
    intakeFileId: file,
    intakeObjectKey: objectKey,
  };
}

/**
 * Two turns of the owner with the assistant (TAS1S04), as plain rows, so that building a world asks
 * no model and does not depend on the stop that staff set for everyone: one that is done, with the
 * stored answer of `conversationId` to the message of its id, and one that is `working`.
 */
async function seedAssistantTurns(
  tenantId: string,
  sentinel: string,
  ownerId: string,
  { assistantTurnId, conversationId }: { assistantTurnId: string; conversationId: string },
): Promise<{ assistantTurnId: string; assistantWorkingTurnId: string }> {
  const assistantWorkingTurnId = newId();
  await onHeld('tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.assistant_turns
         (tenant_id, id, user_id, conversation_id, state, text, access_digest, created_at, expires_at)
       select $1::uuid, t.id, $2::uuid, $3::uuid, t.state, t.text, c.access_digest, now(),
              now() + interval '1 day'
         from tenant.ai_conversations c,
              (values ($4::uuid, 'done', ''), ($5::uuid, 'working', $6 || ' turn')) t(id, state, text)
        where c.tenant_id = $1::uuid and c.id = $3::uuid`,
      [tenantId, ownerId, conversationId, assistantTurnId, assistantWorkingTurnId, sentinel],
    );
    await c.query('commit');
  });
  return { assistantTurnId, assistantWorkingTurnId };
}

/**
 * The files the owner handed to the assistant (TAS9): one read and one whose row is expired. One
 * statement of plain SQL on the migrator's held connection, no bytes in the store; the same rows
 * again (`on conflict do nothing`) when a call removed them.
 */
export async function seedAssistantFiles(
  tenantId: string,
  sentinel: string,
  ownerId: string,
  ids: { assistantFileId: string; expiredAssistantFileId: string } = {
    assistantFileId: newId(),
    expiredAssistantFileId: newId(),
  },
): Promise<{ assistantFileId: string; expiredAssistantFileId: string }> {
  const { assistantFileId, expiredAssistantFileId } = ids;
  await onHeld('tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `with upload as (
       insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', $5 || ' offer.txt', 'text/plain', 10,
               repeat('a', 64), 'clean', $4::uuid)
       on conflict do nothing)
     insert into tenant.assistant_files
       (tenant_id, file_id, user_id, kind, state, sha256, pages, lines, expires_at)
     values
       ($1::uuid, $2::uuid, $4::uuid, 'text', 'ready', repeat('a', 64), 1,
        jsonb_build_array(jsonb_build_array(1, $5 || ' line')), now() + interval '24 hours'),
       ($1::uuid, $3::uuid, $4::uuid, 'text', 'ready', repeat('b', 64), 1,
        jsonb_build_array(jsonb_build_array(1, $5 || ' line')), now() - interval '1 hour')
     on conflict do nothing`,
      [tenantId, assistantFileId, expiredAssistantFileId, ownerId, sentinel],
    );
    await c.query('commit');
  });
  return { assistantFileId, expiredAssistantFileId };
}

/**
 * An inbound message from the customer `name` of a tenant, staged on its test channel and stored by
 * the ingest: a lead, its conversation and the message.
 */
async function receiveFrom(
  db: TenantDb,
  tenantId: string,
  sentinel: string,
  channelId: string,
  name: string,
): Promise<{ leadId: string; conversationId: string; messageId: string }> {
  const staged = await stageInbound(
    db,
    { id: channelId, kind: 'test' },
    {
      channel: 'test',
      externalAccountId: `${sentinel}-test-account`,
      externalMessageId: `${sentinel}-message-of-${name}`,
      externalThreadId: null,
      sender: {
        externalId: `${sentinel}-${name}`,
        displayName: `${sentinel} ${name}`,
        phone: null,
        email: `${name}@${sentinel}.example.test`,
      },
      sentAt: new Date().toISOString(),
      kind: 'text',
      text: `${sentinel} asks about a roof`,
      attachments: [],
      location: null,
      interactiveReply: null,
      reaction: null,
      replyToExternalMessageId: null,
      email: null,
      metadata: {},
    },
    { requestId: actor.requestId },
  );
  const eventId = newId();
  await ingestStaged({
    job: INBOX_INGEST_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: {
      id: eventId,
      topic: INBOX_MESSAGE_STAGED,
      payload: { messageId: staged.messageId },
      createdAt: new Date(),
    },
    idempotencyKey: `${INBOX_INGEST_JOB}:${eventId}`,
    commit: (change) => commitChange(db, change),
  });
  const [stored] = await db.read((tx) =>
    tx.query<{ state: string; conversation_id: string; lead_id: string | null }>(
      `select m.state, m.conversation_id, i.lead_id
         from tenant.inbox_messages m
         join tenant.inbox_threads t
           on t.tenant_id = m.tenant_id and t.conversation_id = m.conversation_id
         join tenant.inbox_identities i on i.tenant_id = t.tenant_id and i.id = t.identity_id
        where m.tenant_id = $1::uuid and m.message_id = $2::uuid`,
      [tx.tenantId, staged.messageId],
    ),
  );
  if (stored?.state !== 'stored' || !stored.lead_id) {
    throw new Error(`world: the ingest left the message ${stored?.state ?? 'missing'}`);
  }
  return {
    leadId: stored.lead_id,
    conversationId: stored.conversation_id,
    messageId: staged.messageId,
  };
}

/**
 * The inbox's records of a tenant (TINBS17): a message from a customer named after the sentinel, then
 * an outbound reply the send job failed (`failed`, so `inbox.messages.retry` has one to queue
 * again); and a second customer, with the open suggestion that the two leads are one person
 * (TINB4S08: `conversation_key`, which no job merges without a member; both are proven people, so
 * only a confirmed merge joins them).
 */
async function seedInbox(
  db: TenantDb,
  tenantId: string,
  sentinel: string,
  channelId: string,
): Promise<{
  leadId: string;
  conversationId: string;
  messageId: string;
  failedMessageId: string;
  otherLeadId: string;
  suggestionId: string;
}> {
  const other = await receiveFrom(db, tenantId, sentinel, channelId, 'neighbour');
  const first = await receiveFrom(db, tenantId, sentinel, channelId, 'customer');
  const { store } = await inboxRecords(tenantId, { requestId: actor.requestId });
  const reply = await queueOutbound(
    db,
    actor,
    { conversationId: first.conversationId, author: 'system', text: `${sentinel} reply` },
    store,
  );
  await commitChange(db, {
    actor,
    action: 'k1.inbox.fail',
    object: { kind: 'inbox_message', id: reply.messageId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `update tenant.inbox_messages
            set state = 'failed', error_code = 'send_failed', failed_at = now(), updated_at = now()
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tx.tenantId, reply.messageId],
      );
    },
    audit: () => ({}),
    events: () => [{ topic: 'k1.inbox.failed', payload: { messageId: reply.messageId } }],
  });
  const suggestionId = await commitChange(db, {
    actor,
    action: 'k1.inbox.suggest',
    object: { kind: 'lead', id: first.leadId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      suggestMerge(tx, {
        leadId: first.leadId,
        otherLeadId: other.leadId,
        reason: 'conversation_key',
        keyKind: 'phone',
      }),
    audit: () => ({}),
    events: () => [{ topic: 'k1.inbox.suggested', payload: { leadId: first.leadId } }],
  });
  if (!suggestionId) throw new Error('world: the merge suggestion was not written');
  return {
    ...first,
    failedMessageId: reply.messageId,
    otherLeadId: other.leadId,
    suggestionId,
  };
}

/**
 * Reads the live values of a tenant again: draft rev, newest version, the versions of the
 * record, the inbox channel, the inbox conversation, the schedule settings, the scheduled import,
 * the website, the org unit, the group and the legal entity.
 */
export async function refresh(t: Tenant): Promise<void> {
  // Separate reads that depend on nothing of each other, so they run at the same time.
  const [versions, { records }, units, groups, entity] = await Promise.all([
    listVersions(t.db),
    // The record table of the tenant's own storage state (the seam of @erp/records/testing): the
    // run's layout for the world's tenants, and still right for a tenant moved to the other one.
    recordTablesOf(t.db),
    listOrgUnits(t.db),
    listGroups(t.db),
    getEntity(t.db, t.ids.entityId),
  ]);
  t.ids.latestVersion = Math.max(0, ...versions.map((v) => v.version));
  const [row] = await onHeld('tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.ids.tenantId]);
    // One statement: the record's version (no row when it is not there) and beside it the others.
    // The draft's rev alone, not `getDraft`: that builds and checks the draft's whole document,
    // which took most of a refresh.
    const rows = await c.query(
      `select r.version,
              (select version from tenant.inbox_channels where id = $2::uuid) as "channelVersion",
              (select version from ${records} where id = $3::uuid) as "conversationVersion",
              (select version from tenant.schedule_settings where tenant_id = $4::uuid)
                as "scheduleVersion",
              (select version from tenant.knowledge_sources where id = $5::uuid)
                as "knowledgeSourceVersion",
              (select version from tenant.knowledge_items where id = $6::uuid)
                as "knowledgeItemVersion",
              (select version from tenant.inbox_channels where id = $7::uuid) as "widgetVersion",
              (select version from tenant.import_schedules where id = $8::uuid)
                as "importScheduleVersion",
              (select rev from tenant.sites where id = $9::uuid) as "siteRev",
              (select draft_rev from tenant.config_state where tenant_id = $4::uuid) as "draftRev"
         from ${records} r where r.id = $1::uuid`,
      [
        t.ids.recordId,
        t.ids.inboxChannelId,
        t.ids.inboxConversationId,
        t.ids.tenantId,
        t.ids.knowledgeSourceId,
        t.ids.knowledgeItemId,
        t.ids.inboxWidgetChannelId,
        t.ids.importScheduleId,
        t.ids.siteId,
      ],
    );
    await c.query('commit');
    return rows;
  });
  // The record exists from the build on (removal is soft): no row means the table of the run's
  // layout is not the tenant's, and a version guessed from nothing would prove nothing.
  if (!row) {
    throw new Error(`refresh: ${records} holds no row ${t.ids.recordId} of tenant A`);
  }
  t.ids.draftRev = Number(row.draftRev ?? 0);
  t.ids.recordVersion = Number(row.version);
  t.ids.inboxChannelVersion = Number(row.channelVersion ?? 1);
  t.ids.inboxWidgetChannelVersion = Number(row.widgetVersion ?? 1);
  t.ids.inboxConversationVersion = Number(row.conversationVersion ?? 1);
  t.ids.scheduleSettingsVersion = Number(row.scheduleVersion ?? 0);
  t.ids.knowledgeSourceVersion = Number(row.knowledgeSourceVersion ?? 1);
  t.ids.knowledgeItemVersion = Number(row.knowledgeItemVersion ?? 1);
  t.ids.importScheduleVersion = Number(row.importScheduleVersion ?? 1);
  t.ids.siteRev = Number(row.siteRev ?? 1);
  const unit = units.find((u) => u.id === t.ids.orgUnitId);
  const group = groups.find((g) => g.id === t.ids.groupId);
  t.ids.orgUnitVersion = unit?.version ?? 1;
  t.ids.groupVersion = group?.version ?? 1;
  t.ids.entityVersion = entity?.version ?? 1;
}

/**
 * The fake code-flow connector of the suite (`connections.oauth.*`) and its client id and secret,
 * so `connections.oauth.start` of A's own connection answers its URL; and the client of the
 * `google_calendar` connector, for `schedule.calendars.connect`.
 */
const OAUTH_PROBE = defineFakeOAuthConnector({
  key: 'oauth_probe',
  host: 'oauth-probe.example.test',
  flow: 'code',
});
function configureOAuth(): void {
  for (const { key, oauth } of [OAUTH_PROBE, googleCalendar]) {
    if (oauth === undefined) throw new Error(`the connector ${key} has no oauth`);
    // The variables the connector names (`OAUTH_FAKE_OAUTH_PROBE_*`), test values only.
    process.env[oauth.clientIdEnv] = 'k1-oauth-probe-client';
    process.env[oauth.clientSecretEnv] = 'k1-oauth-probe-secret';
  }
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

/**
 * The tenant's website (TWS1S09), named after it: live, with a version before the live one, and a
 * third that is only approved for a test, which a call can withdraw, comment on or show. Beside it a
 * clean picture of the owner that no record and no website holds. The look at suspicious websites is
 * the stand-in from here on, for the calls of the suite too.
 */
async function seedSite(
  tenantId: string,
  siteId: string,
  sentinel: string,
  ownerId: string,
): Promise<Pick<TenantIds, 'siteVersionId' | 'siteVersionSha' | 'siteRev' | 'siteFileId'>> {
  const db = getTenantDb(tenantId);
  const actor = { userId: ownerId, staffId: null, requestId: `k1-site-${newId()}` };
  await asBuildOwner(
    tenantId,
    'insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, $3)',
    [tenantId, siteId, `${sentinel} website`],
  );
  passEveryLook();
  const agreed = async (n: number, purpose: 'go_live' | 'test' = 'go_live') => {
    const doc = siteDocOf(`${sentinel} ${n}`);
    const saved = await saveVersion(
      db,
      actor,
      { siteId, doc, origin: 'person', basedOn: null },
      FEATURE_KEYS,
    );
    const { versionId, sha256 } = saved;
    const yes = { siteId, versionId, sha256, purpose, expectedRev: n } as const;
    return { ...saved, ...(await approveVersion(db, actor, yes)) };
  };
  await agreed(1);
  await agreed(2);
  const spare = await agreed(3, 'test');

  const siteFileId = newId();
  const bytes = pngOfRaster(quarters(64, 48));
  await asBuildOwner(
    tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by, scanned_at)
     values ($1::uuid, $2::uuid, 'attachment', $3, 'image/png', $4, $5, 'clean', $6::uuid, now())`,
    [
      tenantId,
      siteFileId,
      `${sentinel} picture.png`,
      bytes.byteLength,
      createHash('sha256').update(bytes).digest('hex'),
      ownerId,
    ],
  );
  const store = objectStore();
  if (!store) throw new Error('world: no object store');
  await store.write({ tenantId, fileId: siteFileId, contentType: 'image/png', bytes });
  return {
    siteVersionId: spare.versionId,
    siteVersionSha: spare.sha256,
    siteRev: spare.rev,
    siteFileId,
  };
}

/**
 * How the website was used (TWS3S12): ten days ago enough visits for its figures to tell of a page
 * named after the tenant, and a visitor whose visit led to the record.
 */
async function seedSiteVisits(
  tenantId: string,
  siteId: string,
  versionId: string,
  sentinel: string,
  lead: { typeId: string; recordId: string },
): Promise<void> {
  const visitorId = newId();
  const of = [tenantId, siteId, versionId];
  await asBuildOwner(
    tenantId,
    `insert into tenant.site_days (tenant_id, site_id, version_id, day, page_key, kind, n)
     select $1::uuid, $2::uuid, $3::uuid, (now() at time zone 'UTC')::date - 10, $4, k, 7
       from unnest(array['visit', 'view', 'click']) as k`,
    [...of, `${sentinel}-page`],
  );
  await asBuildOwner(
    tenantId,
    `insert into tenant.site_visitors
       (tenant_id, id, site_id, token_hash, basis, scripted, marketing, landing)
     values ($1::uuid, $2::uuid, $3::uuid, $4, 'yes', true, true, $5)`,
    [
      ...[tenantId, visitorId, siteId, createHash('sha256').update(visitorId).digest('hex')],
      `/?utm_source=${sentinel}`,
    ],
  );
  await asBuildOwner(
    tenantId,
    `insert into tenant.site_outcomes
       (tenant_id, site_id, version_id, id, page_key, section_id, via, source_id, kind, at,
        type_id, record_id, lead_type_id, lead_record_id, visitor_id, consent)
     values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'contact', 'form', $6::uuid, 'lead', now(),
        $7::uuid, $8::uuid, $7::uuid, $8::uuid, $9::uuid, 'granted')`,
    [...of, newId(), `${sentinel}-page`, newId(), lead.typeId, lead.recordId, visitorId],
  );
}

/** Builds the world: A with one published version, B with three, both with an open draft. */
export async function createWorld(app: TestApp): Promise<World> {
  configurePush();
  configureOAuth();
  // Where a new website gets its free address (`sites.create`).
  process.env.SITES_DOMAIN = 'sites.k1.example.test';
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
  // What A and B share, once and before either: the plan above, the CRM template and the user who
  // is a member of both. Everything in `buildTenant` after that is the tenant's own (its rows, its
  // addresses, its platform rows by its id), so the two are built at once.
  const crm = await crmPin();
  const dualEmail = `dual.k1${run}@example.test`;
  const dualId = await dualUser(dualEmail);
  const sentinels = { a: `k1a${run}`, b: `k1b${run}` };
  // The stand-in model's fixtures are one list for the process: set for both before either.
  setMockFixtures(Object.values(sentinels).map((s) => proposalFixture(shared, s)));
  const [a, b] = await Promise.all([
    buildTenant(app, shared, {
      sentinel: sentinels.a,
      extraVersions: 0,
      crm,
      dualId,
      manualRate: { day: '2026-01-05', rate: '10.5' },
    }),
    buildTenant(app, shared, {
      sentinel: sentinels.b,
      extraVersions: 2,
      crm,
      dualId,
      manualRate: { day: '2026-01-06', rate: '99' },
    }),
  ]).finally(() => setMockFixtures([]));
  const [onA, outsider] = await Promise.all([
    signInAs(dualEmail, a.ids.host),
    signInAs(`outsider.k1${run}@example.test`, b.ids.host),
  ]);
  return { a, b, dual: { userId: dualId, email: dualEmail, onA }, outsider, shared };
}

/**
 * The migrator's connections for the reads `fingerprint` and `refresh` repeat after every case,
 * kept open between them (`heldConn`): a fresh connection per read loads the catalog entries of
 * every tenant table and partition again, which cost most of a fingerprint. Five seconds without a
 * read, for a longer case between two of them: a new connection plans the one statement over every
 * table again, which takes as long as five readings.
 */
const HELD_MS = 5_000;
const held = {
  tenant: heldConn('migrator', 'tenant', HELD_MS),
  platform: heldConn('migrator', 'platform', HELD_MS),
};
const onHeld = <T>(target: 'tenant' | 'platform', fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  held[target].run(fn);

const TENANT_TABLES_SQL = `select c.relname::text as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`;

/** Tables of schema `tenant`, from the catalog. */
export async function tenantTables(): Promise<string[]> {
  const rows = await withConn('migrator', 'tenant', (c) => c.query(TENANT_TABLES_SQL));
  return rows.map((r) => String(r.name));
}

/** The names of the statements prepared on each held connection, by their text. */
const prepared = new WeakMap<SqlRunner, Map<string, string>>();

/**
 * Runs `text` (no parameters) on `c` as a prepared statement, prepared at its first run on that
 * connection: PostgreSQL plans a statement over every tenant table once and not at every call,
 * which took longer than running it. Every call reads the rows as they are then.
 */
async function queryPrepared<R extends Record<string, unknown>>(c: SqlRunner, text: string) {
  const names = prepared.get(c) ?? new Map<string, string>();
  prepared.set(c, names);
  let name = names.get(text);
  if (name === undefined) {
    name = `k1_${names.size + 1}`;
    await c.query(`prepare ${name} as ${text}`);
    names.set(text, name);
  }
  return c.query<R>(`execute ${name}`);
}

/** An id as an SQL literal, for the text of a prepared statement. */
const uuidLiteral = (id: string): string => {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Error(`no uuid: ${id}`);
  return `'${id}'`;
};

/**
 * Everything of tenant B a caller could change, as text: its rows in every tenant table, its
 * organization, members, invitations, subscriptions and sessions, and its platform rows. Of
 * `usage_daily` the request counters are left out: every request to B's host counts, refused or not.
 */
async function readFingerprint(t: Tenant): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const ofTenant = onHeld('tenant', async (c) => {
    await c.query('begin');
    try {
      // The statement below spans every table: PostgreSQL would start parallel workers for it,
      // which takes longer than reading one tenant's rows. The result is the same either way.
      await c.query(
        `select set_config('app.tenant_id', $1, true),
                set_config('max_parallel_workers_per_gather', '0', true)`,
        [t.ids.tenantId],
      );
      const tables = (await queryPrepared(c, TENANT_TABLES_SQL)).map((r) => String(r.name));
      // One statement for all tables: per table the same count and hash as a query of its own.
      const rows = await queryPrepared<{ i: number; n: number; h: string }>(
        c,
        tables
          .map(
            (table, i) =>
              `select ${i} as i, count(*)::int as n,
                      coalesce(md5(string_agg(x::text, '|' order by x::text)), '') as h
                 from tenant."${table}" x`,
          )
          .join('\nunion all\n'),
      );
      for (const row of rows) out[`tenant.${tables[Number(row.i)]}`] = `${row.n}:${row.h}`;
    } finally {
      await c.query('commit');
    }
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
    'platform.tenant_prices': ['x::text', 'platform.tenant_prices x where x.tenant_id = $1::uuid'],
    'platform.tenant_overrides': [
      'x::text',
      'platform.tenant_overrides x where x.tenant_id = $1::uuid',
    ],
    // The days its data is kept: staff write them, `workspace_end` answers them (migration 5990).
    'platform.tenant_retention': [
      'x::text',
      'platform.tenant_retention x where x.tenant_id = $1::uuid',
    ],
    'platform.signups': [
      'x::text',
      'platform.signups x where x.tenant_id = $1::uuid or x.user_id = $2::uuid',
    ],
    // The payment page of B's signup: the table names the signup only (migration 5981).
    'platform.signup_checkouts': [
      'x::text',
      `platform.signup_checkouts x where x.signup_id in (
         select s.id from platform.signups s
          where s.tenant_id = $1::uuid or s.user_id = $2::uuid)`,
    ],
    // The alerts the client role writes about a payment (migrations 5980 to 5987), under
    // `subject_id`. The other rules are those of the fleet tick, which reads every tenant at once.
    'platform.alerts': [
      'x::text',
      `platform.alerts x where x.rule like 'billing%' and x.subject_id in (
         select $1::uuid::text union all
         select s.id::text from platform.signups s
          where s.tenant_id = $1::uuid or s.user_id = $2::uuid)`,
    ],
    // Also what a deleted company of B's owner paid: such a row names the person alone.
    'platform.revenue_entries': [
      'x::text',
      'platform.revenue_entries x where x.tenant_id = $1::uuid or x.user_id = $2::uuid',
    ],
    'platform.handoffs': ['x::text', 'platform.handoffs x where x.tenant_id = $1::uuid'],
    'platform.meter_reports': ['x::text', 'platform.meter_reports x where x.tenant_id = $1::uuid'],
    'platform.email_domains': ['x::text', 'platform.email_domains x where x.tenant_id = $1::uuid'],
    'platform.email_sends': ['x::text', 'platform.email_sends x where x.tenant_id = $1::uuid'],
    'platform.email_tenant_state': [
      'x::text',
      'platform.email_tenant_state x where x.tenant_id = $1::uuid',
    ],
    'platform.inbox_routes': ['x::text', 'platform.inbox_routes x where x.tenant_id = $1::uuid'],
    'platform.record_type_moves': [
      'x::text',
      'platform.record_type_moves x where x.tenant_id = $1::uuid',
    ],
    'platform.tenant_config_state': [
      'x::text',
      'platform.tenant_config_state x where x.tenant_id = $1::uuid',
    ],
    'platform.scripts': ['x::text', 'platform.scripts x where x.tenant_id = $1::uuid'],
    'platform.script_versions': [
      'x::text',
      'platform.script_versions x where x.tenant_id = $1::uuid',
    ],
    'platform.script_deployments': [
      'x::text',
      'platform.script_deployments x where x.tenant_id = $1::uuid',
    ],
    'platform.script_tenant_policy': [
      'x::text',
      'platform.script_tenant_policy x where x.tenant_id = $1::uuid',
    ],
    'platform.script_operations': [
      'x::text',
      'platform.script_operations x where x.tenant_id = $1::uuid',
    ],
    'platform.oauth_states': ['x::text', 'platform.oauth_states x where x.tenant_id = $1::uuid'],
    'platform.api_key_hours': ['x::text', 'platform.api_key_hours x where x.tenant_id = $1::uuid'],
    'platform.hostname_holds': [
      'x::text',
      'platform.hostname_holds x where x.tenant_id = $1::uuid',
    ],
    'platform.hosting_calls': ['x::text', 'platform.hosting_calls x where x.tenant_id = $1::uuid'],
    'platform.portal_domains': [
      'x::text',
      'platform.portal_domains x where x.tenant_id = $1::uuid',
    ],
    'platform.site_domains': ['x::text', 'platform.site_domains x where x.tenant_id = $1::uuid'],
    'platform.site_states': ['x::text', 'platform.site_states x where x.tenant_id = $1::uuid'],
    'platform.site_measures': ['x::text', 'platform.site_measures x where x.tenant_id = $1::uuid'],
    'platform.site_reports': ['x::text', 'platform.site_reports x where x.tenant_id = $1::uuid'],
    'platform.schedule_hook_routes': [
      'x::text',
      'platform.schedule_hook_routes x where x.tenant_id = $1::uuid',
    ],
    // Not `experiment_kinds`: it names no tenant, and other test files write kinds meanwhile.
    'platform.experiment_touches': [
      'x::text',
      'platform.experiment_touches x where x.tenant_id = $1::uuid',
    ],
    // Staff code alone writes it; `tenant_settles` and `settling_tenants` (4534) read it for erp_client.
    'platform.tenant_operations': [
      'x::text',
      'platform.tenant_operations x where x.tenant_id = $1::uuid',
    ],
    // Staff code alone writes it; the making of a signup or a workspace asks it for a name (6011).
    'platform.deletion_certificates': [
      'x::text',
      'platform.deletion_certificates x where x.tenant_id = $1::uuid',
    ],
    'platform.payment_accounts': [
      'x::text',
      'platform.payment_accounts x where x.tenant_id = $1::uuid',
    ],
    // No column names the tenant (`catalogPlatformTables` does not find these two): a unit may be a
    // company, by its id, or a person, as `user:<id>`; a source of totals may be a tenant's id.
    'platform.experiment_units': [
      'x::text',
      `platform.experiment_units x where x.user_id = $2::uuid
         or x.unit in ($1::text, 'user:' || $2::text)`,
    ],
    'platform.experiment_totals': [
      'x::text',
      'platform.experiment_totals x where x.source = $1::text',
    ],
    'platform.trial_uses': ['x::text', 'platform.trial_uses x where x.tenant_id = $1::uuid'],
    'platform.billing_notices': [
      'x::text',
      'platform.billing_notices x where x.tenant_id = $1::uuid',
    ],
    'platform.funnel_events': ['x::text', 'platform.funnel_events x where x.tenant_id = $1::uuid'],
    // What a request to B's host counts, refused or not, and what the sweep over every tenant sets
    // are left out; what B used of anything else is compared.
    'platform.usage_daily': [
      'x::text',
      `platform.usage_daily x
         where x.tenant_id = $1::uuid and x.metric not like 'over.%'
           and x.metric not in ('api_calls', 'api_errors', 'records', 'storage_bytes', 'seats')`,
    ],
    'platform.ads_pace_tenants': [
      'x::text',
      'platform.ads_pace_tenants x where x.tenant_id = $1::uuid',
    ],
    'platform.ads_alarms': ['x::text', 'platform.ads_alarms x where x.tenant_id = $1::uuid'],
    'platform.experiment_index': [
      'x::text',
      'platform.experiment_index x where x.tenant_id = $1::uuid',
    ],
    'platform.experiment_switches': [
      'x::text',
      'platform.experiment_switches x where x.tenant_id = $1::uuid',
    ],
    'platform.automation_totals': [
      'x::text',
      'platform.automation_totals x where x.tenant_id = $1::uuid',
    ],
    'platform.automation_switches': [
      'x::text',
      'platform.automation_switches x where x.tenant_id = $1::uuid',
    ],
    'platform.intake_profile_offers': [
      'x::text',
      'platform.intake_profile_offers x where x.tenant_id = $1::uuid',
    ],
  };
  // One statement for all entries, the ids in its text.
  const entries = Object.entries(platform);
  const tenantId = uuidLiteral(t.ids.tenantId);
  const ownerId = uuidLiteral(t.ids.ownerId);
  const selects = entries.map(([, [expr, from, key]], i) => {
    const first = key === 'owner' ? ownerId : tenantId;
    const filled = from.replace(/\$([12])\b/g, (_, n: string) => (n === '1' ? first : ownerId));
    return `select ${i} as i, (select coalesce(string_agg(${expr}, '|' order by ${expr}), '')
              from ${filled}) as v`;
  });
  const [rows] = await Promise.all([
    onHeld('platform', (c) =>
      queryPrepared<{ i: number; v: string | null }>(c, selects.join('\nunion all\n')),
    ),
    ofTenant,
  ]);
  for (const row of rows) {
    out[(entries[Number(row.i)] as [string, unknown])[0]] = String(row.v ?? '');
  }
  return out;
}

/**
 * The fingerprint of a tenant (`readFingerprint`), checked against the catalog: it throws, naming
 * the tables, when it does not hold one entry for every tenant table, or none of the platform rows
 * (whole.ts).
 */
export const fingerprint = (t: Tenant): Promise<Fingerprint> =>
  whole(
    () => readFingerprint(t),
    () => onHeld('tenant', catalogTables),
    // One entry of each schema the second statement of the reading covers, and the tables that hold a
    // tenant's id as text or under a name that no catalog finds.
    [
      'auth.organization',
      'platform.tenants',
      'platform.alerts',
      'platform.signup_checkouts',
      'platform.experiment_units',
      'platform.experiment_totals',
    ],
    () => onHeld('platform', catalogPlatformTables),
  );
export { changed, type Fingerprint, partOf } from './whole.ts';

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
