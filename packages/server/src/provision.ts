// provision(signupId): a paid signup, or a card-less trial whose address was proven (status
// `trial`, step T06BS07b), becomes a working workspace (docs/ARCHITECTURE.md section 12). The
// parts, each skipped when it is already done so that a repeated or interrupted run completes the
// same tenant:
//   signup_mark_paid (not for a `trial`: it has no payment), provision_tenant (tenant, hostname,
//   billing user, and for a `trial` its end; the signup becomes `provisioned` and keeps the tenant
//   id), the organization with its owner, the first configuration version pinned to the newest CRM
//   template, the default legal entity (design part 14, D5), the owner's `admin` role, and the
//   funnel event `payment_completed` (not for a card-less trial: `signup.verify` recorded its
//   `trial_started`).
// Runs for the same signup in one process share one run. A run cut short after the signup was
// paid (for example a database error while the webhook was answered) is finished by
// `resumeProvision`, which `signup.status` calls while the owner waits: Stripe's retry of the
// webhook would not run it again, because each event id is processed once.
// The tenant row comes before the organization because creating an organization writes its
// audit row into the tenant's database. The owner is not marked verified here: a user whose
// address is not proven yet signs in by code on the first sign-in.
import { CONFIG_SCHEMA_VERSION, ConfigConflictError } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { type Actor, getTenantDb, platformApi, type Signup } from '@erp/db';
import { newId } from '@erp/db/id';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { scrubError } from './adapters/scrub.ts';
import {
  addOrganizationMember,
  type ClientAuth,
  isMember,
  provisionOrganization,
} from './auth/index.ts';
import { organizationExists } from './billing/store.ts';
import { isPlatformHost, tenantDomain } from './domain.ts';

/** `platform_host`: the name is one of the platform's own hosts of test hosting (QDEP.2). */
export type ProvisionRefusal =
  | 'signup_not_found'
  | 'no_owner'
  | 'no_template'
  | 'no_domain'
  | 'platform_host';

export class ProvisionError extends Error {
  constructor(readonly reason: ProvisionRefusal) {
    super(`provision: ${reason}`);
    this.name = 'ProvisionError';
  }
}

export interface ProvisionOptions {
  /** The domain workspaces live under; default `tenantDomain()` (TENANT_DOMAIN, else APP_DOMAIN). */
  domain?: string;
  /** The sign-in instance; default: the shared one. */
  auth?: ClientAuth;
  /**
   * The form the new tenant's configuration is stored in: 1 whole documents, 2 rows per object
   * (docs/design/part-04.md 2.5); default 2. 1 is for rehearsing the move of existing tenants.
   */
  configStorage?: 1 | 2;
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

const running = new Map<string, Promise<Provisioned>>();

/**
 * Turns a paid or `trial` signup into a workspace; safe to run again for the same signup. A call
 * while a run for the same signup is under way in this process returns that run.
 */
export function provision(signupId: string, options: ProvisionOptions = {}): Promise<Provisioned> {
  const current = running.get(signupId);
  if (current) return current;
  const run = provisionRun(signupId, options).finally(() => running.delete(signupId));
  running.set(signupId, run);
  return run;
}

/** How long a paid signup may wait for its workspace before `resumeProvision` finishes it. */
export const RESUME_AFTER_MS = 15_000;
const RESUME_TRACKED_MAX = 10_000;
const waitingSince = new Map<string, number>();

/**
 * Finishes the provisioning of a paid or `trial` signup whose run stopped part-way. The first
 * call for a signup only notes the time; once it has waited `RESUME_AFTER_MS` (so the webhook's
 * or `signup.verify`'s own run had its chance) the next call runs `provision` again. A started
 * signup is never touched: only a verified payment webhook marks a signup paid, and only a
 * proven code makes it a `trial`. Returns true when a run completed; a failed run is logged and
 * tried again after another wait.
 */
export async function resumeProvision(
  signup: Pick<Signup, 'id' | 'status'>,
  options: ProvisionOptions = {},
  now: number = Date.now(),
): Promise<boolean> {
  if (signup.status === 'started') return false;
  const since = waitingSince.get(signup.id);
  if (since === undefined) {
    if (waitingSince.size >= RESUME_TRACKED_MAX) waitingSince.clear();
    waitingSince.set(signup.id, now);
    return false;
  }
  if (now - since < RESUME_AFTER_MS) return false;
  waitingSince.delete(signup.id);
  try {
    await provision(signup.id, options);
    return true;
  } catch (error) {
    console.error(`provision: resuming signup ${signup.id} failed`, scrubError(error));
    return false;
  }
}

/** Forgets the wait of a signup whose workspace is ready. */
export function provisionDone(signupId: string): void {
  waitingSince.delete(signupId);
}

async function provisionRun(signupId: string, options: ProvisionOptions): Promise<Provisioned> {
  const started = performance.now();
  const platform = platformApi();
  const signup: Signup | null = await platform.signup_get(signupId);
  if (!signup) throw new ProvisionError('signup_not_found');
  if (!signup.userId) throw new ProvisionError('no_owner');
  const ownerId = signup.userId;
  const domain = options.domain ?? tenantDomain();
  if (!domain) throw new ProvisionError('no_domain');
  const host = `${signup.subdomain}.${domain}`.toLowerCase();
  // Before anything is written: the platform's own hosts never become a workspace.
  if (isPlatformHost(host)) throw new ProvisionError('platform_host');

  const template = await platform.latest_template('crm');
  if (!template) throw new ProvisionError('no_template');

  // A card-less trial has no payment: `signup_mark_trial` made it `trial`.
  const trial = signup.status === 'trial';
  if (!trial) await platform.signup_mark_paid(signupId);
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
    try {
      await addOrganizationMember(tenantId, ownerId, options.auth);
    } catch (error) {
      // A run in another process may have added the owner at the same moment.
      if (!(await isMember(tenantId, ownerId, options.auth))) throw error;
    }
  }

  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: ownerId, staffId: null, requestId: `provision:${signupId}` };
  if (!(await getPublished(db))) {
    try {
      await commitVersion(db, actor, {
        source: 'provision',
        expectedVersion: null,
        pins: [{ templateId: template.templateId, version: template.version }],
        doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
        storage: options.configStorage ?? 2,
      });
    } catch (error) {
      // A run at the same moment may have made the first version.
      if (!(error instanceof ConfigConflictError) || !(await getPublished(db))) throw error;
    }
  }

  // The tenant's one default legal entity (design part 14, D5), named after the company; a
  // repeated or resumed run finds it and writes nothing.
  await ensureDefaultEntity(db, actor, { name: signup.companyName });

  const adminRoleId = roleIdOf(template.doc, 'admin');
  if (adminRoleId) {
    const held = await getUserRoleIds(db, ownerId);
    if (!held.includes(adminRoleId)) await setUserRoles(db, actor, ownerId, [...held, adminRoleId]);
  }

  // A run again over a provisioned card-less trial: only such a tenant has a `closeAt`.
  const cardless =
    trial ||
    (signup.status === 'provisioned' && (await platform.billing_state(tenantId)).closeAt !== null);
  if (!cardless) await platform.funnel_track(signupId, tenantId, 'payment_completed');
  return { tenantId, host, durationMs: Math.round(performance.now() - started) };
}
