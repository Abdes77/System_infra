// A light tenant whose published configuration has the invoice types (step T15DS10), for the K1 and
// K2 cases of part 15. Only a template layer may bring these types (configuration.md §4.2) and no
// shipped template has them yet, so `invoiceTemplate` publishes `invoiceDoc` as a template of its
// own key, the way `pnpm seed:templates` publishes a folder, and `invoiceWorkspace` pins a new
// tenant to it. The members, each with a role of its own, are signed in.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { seedTemplate } from '../../../../tools/seed/templates.mjs';
import {
  invoiceDoc,
  invoiceSchema,
  withServicePlace,
} from '../../../records/test/documents/support.ts';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

/** The template of the invoice types, as the `base.layer` of a tenant's patch names it. */
export const INVOICE_TEMPLATE_ID = '0190a5e0-0000-7000-8000-0000000f0b01';
const TEMPLATE = {
  id: INVOICE_TEMPLATE_ID,
  key: 'test_invoicing',
  name: 'Invoice types of the tests',
};
const actor = { userId: null, staffId: null, requestId: 'test.finance.invoice-template' };

/** Publishes the template when it is missing or changed; answers the pin of its newest version. */
export async function invoiceTemplate(): Promise<Pin> {
  const folder = mkdtempSync(join(tmpdir(), 'erp-invoice-template-'));
  try {
    mkdirSync(join(folder, 'objects'));
    writeFileSync(join(folder, 'template.json'), JSON.stringify(TEMPLATE));
    // With the optional column too, so that K1 and K2 meet every column of the tables.
    const objects = invoiceDoc({}, withServicePlace(invoiceSchema()));
    writeFileSync(join(folder, 'objects', 'types.json'), JSON.stringify({ objects }));
    // Two test files at once: `seedTemplate` runs the seeds of one key one after another.
    const seeded = await withConn('admin', 'platform', (conn) => seedTemplate(conn, actor, folder));
    return { templateId: TEMPLATE.id, version: seeded.version };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface InvoiceRole {
  /** Whether the role holds the grant `customize`; default no. */
  customize?: boolean;
  /** Its rules by record type id; default none. */
  rules?: Record<string, object>;
}
export interface InvoiceWorkspaceSpec<Name extends string> {
  /** One signed-in member per role. */
  roles: Record<Name, InvoiceRole>;
  /** Feature keys on for the tenant beside those of the test plan. */
  features?: readonly string[];
  /** False: no template is pinned, so the tenant has no invoice type. */
  template?: boolean;
  /** Objects of the tenant's own document beside the roles: fields, patches of the template's. */
  objects?: readonly ConfigObject[];
}
export interface InvoiceMember {
  userId: string;
  session: TestSession;
}
export interface InvoiceWorkspace<Name extends string = string> {
  tenantId: string;
  host: string;
  db: TenantDb;
  members: Record<Name, InvoiceMember>;
}

export async function invoiceWorkspace<Name extends string>(
  spec: InvoiceWorkspaceSpec<Name>,
): Promise<InvoiceWorkspace<Name>> {
  const people = (Object.entries(spec.roles) as [Name, InvoiceRole][]).map(([name, role]) => ({
    name,
    role,
    roleId: newId(),
    email: `${unique(name)}@example.test`,
  }));
  const pins = spec.template === false ? [] : [await invoiceTemplate()];
  const tenant = await seedTenant({
    subdomain: unique('inv'),
    plan: 'standard',
    users: people.map((p) => p.email),
  });
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins,
    doc: {
      schemaVersion: 1,
      objects: [
        ...(spec.objects ?? []),
        ...people.map(
          ({ name, role, roleId }) =>
            ({
              id: roleId,
              kind: 'role',
              key: `x_${name}`,
              rev: 1,
              body: {
                name: { en: name },
                grants: role.customize ? { customize: true } : {},
                rules: role.rules ?? {},
              },
            }) as ConfigObject,
        ),
      ],
    },
  });
  for (const key of spec.features ?? []) await grantTenantFeature(tenant.tenantId, key);
  const members = {} as Record<Name, InvoiceMember>;
  for (const { name, roleId, email } of people) {
    const userId = tenant.users[email] as string;
    await setUserRoles(db, actor, userId, [roleId]);
    members[name] = { userId, session: await signInAs(email, tenant.host) };
  }
  return { tenantId: tenant.tenantId, host: tenant.host, db, members };
}
