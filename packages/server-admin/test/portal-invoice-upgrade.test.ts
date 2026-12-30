// A workspace whose portal shows invoices takes the CRM version that brings the fields of US sales
// tax (finding T15U-F3, step T15US12; permissions.md §3.12). It has a portal role from before, which
// can say nothing of the four fields between the company and its tax provider, and a public link through
// it. Staff upgrade it through `upgrades.*`: the role stays as it is, its members see the new
// fields, and neither a person of the portal nor the link is shown one, with no change by anybody.
// "The version before" is the template without the fields of migration 1540; the template is the
// test's own.
import { join } from 'node:path';
import { type ConfigDoc, type ConfigObject, DRAFT_OPS_MAX, effectiveConfig } from '@erp/config';
import { commitVersion, loadConfigInput, resetLoaderCaches } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  type TestSession,
  testApp,
} from '@erp/server/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { opsBetween, readTemplate, templatesDir } from '../../../tools/seed/templates.mjs';
import { inTenant } from '../../db/test/contract/support.ts';
import { documentWrite, must } from '../../db/test/documents/support.ts';
import { portalHostFor } from '../../server/src/portal/domain.ts';
import { newPortalToken } from '../../server/src/portal/session.ts';
import { overrideFeatures } from '../../server/test/permissions/support.ts';
import { seedLink } from '../../server/test/portal/link-rows.ts';
import { signInStaff, staffApp } from '../src/testing.ts';
import { ensureFeatures } from './overrides/support.ts';

// ---------- the template before and after ----------

const after = readTemplate(join(templatesDir, 'crm')).doc;
const typeIdOf = (o: ConfigObject): string | undefined => (o.body as { typeId?: string }).typeId;
const idOf = (kind: string, key: string, typeId?: string): string => {
  const found = after.objects.find(
    (o) => o.kind === kind && o.key === key && (typeId === undefined || typeIdOf(o) === typeId),
  );
  if (!found) throw new Error(`the CRM template has no ${kind} ${key}`);
  return found.id;
};
const [INVOICE, LINE, TAX, COMPANY, PRODUCT] = [
  'invoice',
  'invoice_line',
  'invoice_tax',
  'company',
  'product',
].map((key) => idOf('record_type', key)) as [string, string, string, string, string];
/** Between the company and its tax provider. */
const INTERNAL = {
  tax_state: 'waiting',
  tax_calculation_ref: 'taxcalc_upgradetest',
  tax_account_ref: 'acct_upgradeTest01',
  tax_transaction_ref: 'tax_upgradetest',
};
const internal = Object.keys(INTERNAL).map((key) => idOf('field', key, INVOICE));
/** Every field of migration 1540, by type. */
const NEW = new Set([
  ...internal,
  ...['buyer_line1', 'buyer_city', 'buyer_region', 'buyer_postal_code'].map((key) =>
    idOf('field', key, INVOICE),
  ),
  idOf('field', 'credits_line', LINE),
  ...[
    'line',
    'jurisdiction_level',
    'jurisdiction_region',
    'jurisdiction_name',
    'jurisdiction_code',
    'taxability_reason',
  ].map((key) => idOf('field', key, TAX)),
  ...['address_line1', 'city', 'region', 'postal_code', 'tax_exempt'].map((key) =>
    idOf('field', key, COMPANY),
  ),
  idOf('field', 'tax_class', PRODUCT),
]);
/** Without an object of `NEW`, and without a word of one in a role. */
const before: ConfigDoc = {
  ...after,
  objects: after.objects
    .filter((o) => !NEW.has(o.id))
    .map((o) => {
      if (o.kind !== 'role') return o;
      const body = structuredClone(o.body) as unknown as {
        rules: Record<string, { fields?: Record<string, string> }>;
      };
      for (const { fields } of Object.values(body.rules)) {
        for (const id of Object.keys(fields ?? {})) if (NEW.has(id)) delete fields?.[id];
      }
      return { ...o, body } as unknown as ConfigObject;
    }),
};

// ---------- the workspace ----------

const actor = { userId: null, staffId: null, requestId: 'portal-invoice-upgrade-test' };
const [ROLE, PAGE] = [newId(), newId()];
const en = (text: string) => ({ en: text });
const own = [
  {
    id: ROLE,
    kind: 'role',
    key: 'x_invoice_reader',
    rev: 1,
    body: {
      name: en('Invoice reader'),
      audience: 'portal',
      grants: {},
      rules: { [INVOICE]: { read: { allow: true } } },
    },
  },
  {
    id: PAGE,
    kind: 'page',
    key: 'x_invoice_page',
    rev: 1,
    body: {
      title: en('Your invoice'),
      roles: [ROLE],
      params: [{ name: 'invoice', type: 'id', required: true }],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: { text: en('Your invoice') } },
    },
  },
] as unknown as ConfigObject[];

const staff = staffApp();
let staffCookie = '';
let templateId = '';
let tenantId = '';
let host = '';
let admin: TestSession;
let invoiceId = '';
interface Answer {
  status: number;
  data: unknown;
}
const ok = async <T>(answer: Promise<Answer>, label: string): Promise<T> => {
  const { status, data } = await answer;
  expect(status, `${label} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
};
const staffCall = <T>(name: string, input: unknown): Promise<T> =>
  ok<T>(staff.call(name, input, staffCookie), name);

beforeAll(async () => {
  await ensureFeatures('invoicing.core', 'money.entities', 'portal', 'portal.links');
  staffCookie = (await signInStaff('owner')).cookie;
  const mark = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const key = `invportal_${mark}`;
  templateId = (await staffCall<{ id: string }>('templates.create', { key, name: key })).id;
  let draftRev = 0;
  const empty = { schemaVersion: after.schemaVersion, objects: [] } as ConfigDoc;
  for (const [from, to] of [
    [empty, before],
    [before, after],
  ] as const) {
    const ops = opsBetween(from, to);
    for (let at = 0; at < ops.length; at += DRAFT_OPS_MAX) {
      const some = ops.slice(at, at + DRAFT_OPS_MAX);
      await staffCall('templates.draftApply', { templateId, draftRev, ops: some });
      draftRev += 1;
    }
    await staffCall('templates.publish', { templateId });
  }

  const email = `owner.${mark}@example.test`;
  const seeded = await seedTenant({ subdomain: `inp${mark}`, plan: 'standard', users: [email] });
  ({ tenantId, host } = seeded);
  await overrideFeatures(tenantId, {
    'invoicing.core': true,
    'money.entities': true,
    portal: true,
    'portal.links': true,
  });
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: after.schemaVersion, objects: own },
  });
  await setUserRoles(db, actor, seeded.users[email] as string, [idOf('role', 'admin')]);
  admin = await signInAs(email, host);
  const { id: legalEntity } = await ok<{ id: string }>(
    asMember('money.entities.create', {
      code: 'UPG',
      name: 'Upgraded Inc',
      baseCurrency: 'USD',
      country: 'US',
    }),
    'money.entities.create',
  );
  invoiceId = (
    await ok<{ id: string }>(
      asMember('records.create', {
        typeId: INVOICE,
        values: {
          [idOf('field', 'legal_entity', INVOICE)]: legalEntity,
          [idOf('field', 'buyer_name', INVOICE)]: 'Shown Buyer',
        },
      }),
      'records.create',
    )
  ).id;
}, 120_000);
afterAll(async () => {
  if (tenantId) await purgeTenant(tenantId);
});

const asMember = (path: string, input?: unknown): Promise<Answer> =>
  testApp({ roles: createRoleCache({ ttlMs: 0 }) })
    .as(admin, host)
    .call(path, input);

it('the fields between the company and its tax provider come by an upgrade, and the portal role of before shows none of them', async () => {
  const portalHost = portalHostFor(host.split('.')[0] as string);
  const email = `visitor.${newId().slice(-12)}@example.test`;
  await seedPortalUser({ tenantId, email, roleIds: [ROLE] });
  const session = await portalSignIn(email, portalHost);
  const token = newPortalToken();
  await seedLink(tenantId, admin.userId, {
    typeId: INVOICE,
    recordId: invoiceId,
    roleId: ROLE,
    pageId: PAGE,
    paramName: 'invoice',
    token,
  });
  const portal = portalApp();
  const readers = {
    person: (path: string, input?: unknown) => portal.as(session, portalHost).call(path, input),
    link: (path: string, input?: unknown) => portal.asLink(token, portalHost).call(path, input),
  };
  /** All each reader is told, with the invoice among it. */
  const told = async () => {
    const texts: Record<string, string> = {};
    for (const [name, ask] of Object.entries(readers)) {
      const answers = [
        await ok(ask('portal.config'), `${name} config`),
        await ok(ask('portal.records.list', { typeId: INVOICE }), `${name} list`),
        await ok(ask('portal.records.get', { typeId: INVOICE, id: invoiceId }), `${name} get`),
      ];
      texts[name] = JSON.stringify(answers);
      expect(texts[name], name).toContain('Shown Buyer');
    }
    return texts;
  };
  const roleNow = async () => {
    const { objects } = effectiveConfig(await loadConfigInput(tenantId));
    return objects.find((o) => o.id === ROLE)?.body;
  };
  const role = await roleNow();
  await told();

  const { results } = await staffCall<{ results: { ok: boolean }[] }>('upgrades.apply', {
    tenantIds: [tenantId],
    target: { templateId, version: 2 },
  });
  expect(results).toMatchObject([{ ok: true }]);
  resetLoaderCaches();
  // Something in each field, as a posting and its retry leave it.
  await inTenant(
    'admin',
    'tenant',
    tenantId,
    async (c) => {
      await documentWrite(c, true);
      const columns = Object.keys(INTERNAL).map((column, i) => `${column} = $${i + 2}`);
      await must(
        c,
        `update tenant.rt_invoice set ${columns.join(', ')}, version = version + 1
          where id = $1::uuid`,
        [invoiceId, ...Object.values(INTERNAL)],
      );
    },
    true,
  );

  expect(await roleNow(), 'the role is as it was').toEqual(role);
  for (const [name, text] of Object.entries(await told())) {
    for (const hidden of [...internal, ...Object.values(INTERNAL).slice(1)]) {
      expect(text, name).not.toContain(hidden);
    }
    // The fields for the buyer that came with them are shown.
    expect(text, name).toContain(idOf('field', 'buyer_region', INVOICE));
  }
  // The control: a member sees the four.
  const row = await ok<{ values: Record<string, unknown> }>(
    asMember('records.get', { typeId: INVOICE, id: invoiceId }),
    'records.get',
  );
  expect(internal.map((id) => row.values[id])).toEqual(Object.values(INTERNAL));
}, 60_000);
