// provision(signupId): a paid signup becomes a working workspace (docs/ARCHITECTURE.md section
// 12). The parts, each skipped when it is already done so that a repeated or interrupted run
// completes the same tenant:
//   signup_mark_paid, provision_tenant (tenant, hostname, billing user; the signup becomes
//   `provisioned` and keeps the tenant id), the organization with its owner, the first
//   configuration version pinned to the newest CRM template, the owner's `admin` role, and the
//   funnel event `payment_completed`.
// The tenant row comes before the organization because creating an organization writes its
// audit row into the tenant's database. The owner is not marked verified here: a user whose
// address is not proven yet signs in by code on the first sign-in.
import { ConfigConflictError } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { type Actor, getTenantDb, platformApi, type Signup } from '@erp/db';
import { newId } from '@erp/db/id';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import {
  addOrganizationMember,
  type ClientAuth,
  isMember,
  provisionOrganization,
} from './auth/index.ts';
import { organizationExists } from './billing/store.ts';
import { appDomain } from './domain.ts';

export type ProvisionRefusal = 'signup_not_found' | 'no_owner' | 'no_template' | 'no_domain';

export class ProvisionError extends Error {
  constructor(readonly reason: ProvisionRefusal) {
    super(`provision: ${reason}`);
    this.name = 'ProvisionError';
  }
}

export interface ProvisionOptions {
  /** The domain workspaces live under; default `APP_DOMAIN` without its port. */
  domain?: string;
  /** The sign-in instance; default: the shared one. */
  auth?: ClientAuth;
}

export interface Provisioned {
  tenantId: string;
  /** `<subdomain>.<domain>`, the hostname of the workspace. */
  host: string;
  /** How long the run took, in milliseconds. */
  durationMs: number;
}

interface RoleObject {
  kind?: string;
  key?: string;
  id?: string;
}

/** The id of the template's role with this key. */
function roleIdOf(doc: unknown, key: string): string | null {
  const parsed = (typeof doc === 'string' ? JSON.parse(doc) : doc) as { objects?: RoleObject[] };
  const found = parsed.objects?.find((o) => o.kind === 'role' && o.key === key);
  return typeof found?.id === 'string' ? found.id : null;
}

/** Turns a paid signup into a workspace; safe to run again for the same signup. */
export async function provision(
  signupId: string,
  options: ProvisionOptions = {},
): Promise<Provisioned> {
  const started = performance.now();
  const platform = platformApi();
  const signup: Signup | null = await platform.signup_get(signupId);
  if (!signup) throw new ProvisionError('signup_not_found');
  if (!signup.userId) throw new ProvisionError('no_owner');
  const ownerId = signup.userId;
  const domain = options.domain ?? appDomain();
  if (!domain) throw new ProvisionError('no_domain');
  const host = `${signup.subdomain}.${domain}`.toLowerCase();

  const template = await platform.latest_template('crm');
  if (!template) throw new ProvisionError('no_template');

  await platform.signup_mark_paid(signupId);
  // For a provisioned signup this returns the tenant it already has.
  const tenantId = await platform.provision_tenant(signupId, newId(), ownerId, host);

  if (!(await organizationExists(tenantId))) {
    try {
      await provisionOrganization(tenantId, signup.companyName, ownerId, options.auth, host);
    } catch (error) {
      // A run at the same moment may have made it.
      if (!(await organizationExists(tenantId))) throw error;
    }
  }
  if (!(await isMember(tenantId, ownerId, options.auth))) {
    await addOrganizationMember(tenantId, ownerId, options.auth);
  }

  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: ownerId, staffId: null, requestId: `provision:${signupId}` };
  if (!(await getPublished(db))) {
    try {
      await commitVersion(db, actor, {
        source: 'provision',
        expectedVersion: null,
        pins: [{ templateId: template.templateId, version: template.version }],
        doc: { schemaVersion: 1, objects: [] },
      });
    } catch (error) {
      // A run at the same moment may have made the first version.
      if (!(error instanceof ConfigConflictError) || !(await getPublished(db))) throw error;
    }
  }

  const adminRoleId = roleIdOf(template.doc, 'admin');
  if (adminRoleId) {
    const held = await getUserRoleIds(db, ownerId);
    if (!held.includes(adminRoleId)) await setUserRoles(db, actor, ownerId, [...held, adminRoleId]);
  }

  await platform.funnel_track(signupId, tenantId, 'payment_completed');
  return { tenantId, host, durationMs: Math.round(performance.now() - started) };
}
