// provision(signupId): a paid signup, or a card-less trial whose address was proven (status
// `trial`, step T06BS07b), becomes a working workspace (docs/ARCHITECTURE.md section 12). The
// parts, each skipped when it is already done so that a repeated or interrupted run completes the
// same tenant:
//   signup_mark_paid (not for a `trial`: it has no payment), provision_tenant (tenant, hostname,
//   billing user, and for a `trial` its end; the signup becomes `provisioned` and keeps the tenant
//   id), its address on the hosting project of its region (`attachWorkspaceHost`; the control
//   plane's region has the wildcard), the organization with its owner, the owner's `admin` role,
//   the default legal entity (design part 14, D5), the first configuration version pinned to the
//   newest CRM template, and the funnel event `payment_completed` (not for a card-less trial:
//   `signup.verify` recorded its `trial_started`).
// The first configuration version is the mark that the workspace is made: a later run changes no
// member and no role, so a founder the workspace removed or demoted stays so (`provisionState`).
// Runs for the same signup in one process share one run. A run cut short after the signup was
// paid (for example a database error while the webhook was answered) is finished by
// `resumeProvision`, which `signup.status` calls while the owner waits, and by Stripe's next delivery
// of the webhook (TUI08S12c), which can take an hour and also writes the subscription row and the
// seat limit (an event counts as processed only when its work is done, `billing/events.ts`).
// The tenant row comes before the organization because creating an organization writes its
// audit row into the tenant's database. The owner is not marked verified here: a user whose
// address is not proven yet signs in by code on the first sign-in.
// Until track TS7E the control plane makes the workspaces of every region (docs/design/part-31.md
// 2.18): this file alone reaches the database of another one, inside `withCrossRegion`, and a
// regional deployment makes none.
import { CONFIG_SCHEMA_VERSION, ConfigConflictError, effectiveConfig, type Pin } from '@erp/config';
import { commitVersion, getPublished, layersOf, publishedVersionIn } from '@erp/config/server';
import {
  type Actor,
  appRegion,
  currentDbRole,
  getTenantDb,
  isRegionalDeployment,
  platformApi,
  type Signup,
  type TenantDb,
  withCrossRegion,
} from '@erp/db';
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
import { delegationIn } from './delegation.ts';
import { isPlatformHost, tenantDomain } from './domain.ts';
import { withAdminRoles } from './industry/roles.ts';
import { servedHere } from './regions/guard.ts';
import { attachWorkspaceHost } from './regions/workspace-host.ts';

/**
 * `platform_host`: the name is one of the platform's own hosts of test hosting (QDEP.2);
 * `not_control_plane`: a client process of a regional deployment, which makes no workspace.
 */
export type ProvisionRefusal =
  | 'not_control_plane'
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

/**
 * The roles of the founder before the first version is written: what they hold, `adminRoleId`, and with
 * it the roles for admins of the modules among `first.pins`, the pins that version will have.
 */
export async function founderRoles(
  tenantId: string,
  held: readonly string[],
  adminRoleId: string,
  first: { pins: readonly Pin[]; doc: unknown },
): Promise<string[]> {
  const { pins, doc } = first;
  const layers = await layersOf(pins);
  const stack = { version: 0, layers, doc };
  const published = { ...stack, pins, effective: effectiveConfig(stack) };
  const change = { before: held, after: [...held, adminRoleId] };
  return withAdminRoles(tenantId, change, delegationIn(stack), published);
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
 * proven code makes it a `trial`. Nor is a signup whose workspace is made (`provisionState`), also
 * when its founder is no member of it any more. Returns true when a run completed; a failed run is logged and
 * tried again after another wait.
 */
export async function resumeProvision(
  signup: Pick<Signup, 'id' | 'status'> &
    Partial<Pick<Signup, 'tenantId'>> & {
      /** The region of its tenant; default the one of this deployment. */
      region?: string;
    },
  options: ProvisionOptions = {},
  now: number = Date.now(),
): Promise<boolean> {
  if (signup.status === 'started') return false;
  if (signup.tenantId && (await provisionState(signup.tenantId, signup.region)) !== 'unfinished') {
    waitingSince.delete(signup.id);
    return false;
  }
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
  if (isRegionalDeployment() && currentDbRole() === 'client') {
    throw new ProvisionError('not_control_plane');
  }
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
  const region = await regionAt(host, tenantId);

  const result = () => ({
    tenantId,
    host,
    durationMs: Math.round(performance.now() - started),
  });
  const db = getTenantDb(tenantId);
  const actor: Actor = { userId: ownerId, staffId: null, requestId: `provision:${signupId}` };
  const state = await provisionState(tenantId, region);
  if (state === 'closed') return result();
  if (state === 'unfinished') {
    // Before the workspace: without its address nobody is told it is ready, and a later run asks
    // again.
    await attachWorkspaceHost(host, region);
    await inRegion(region, () =>
      makeWorkspace({ signup, ownerId, tenantId, host, template, db, actor, options }),
    );
  }

  // A run again over a provisioned card-less trial: only such a tenant has a `closeAt`.
  const cardless =
    trial ||
    (signup.status === 'provisioned' && (await platform.billing_state(tenantId)).closeAt !== null);
  if (!cardless) await platform.funnel_track(signupId, tenantId, 'payment_completed');
  return result();
}

/** Runs `fn` on the database of `region`: in the provisioning scope when it is not served here. */
const inRegion = <T>(region: string, fn: () => Promise<T>): Promise<T> =>
  servedHere(region) ? fn() : withCrossRegion('provision', fn);

/**
 * How far provisioning of a tenant of `region` (default the one of this deployment) is. `done`:
 * its first configuration version exists, which every run writes last, so the founder was made a
 * member and the admin before it; from then on both are the workspace's to change and no run
 * touches them. `closed`: a tenant without a configuration that is no longer active is being
 * deleted, not made.
 */
export type ProvisionState = 'done' | 'unfinished' | 'closed';
export async function provisionState(
  tenantId: string,
  region: string = appRegion(),
): Promise<ProvisionState> {
  const published = await inRegion(region, () => getTenantDb(tenantId).read(publishedVersionIn));
  if (published !== null) return 'done';
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime?.status === 'active' ? 'unfinished' : 'closed';
}

/**
 * The region of the tenant its hostname names. One that names this tenant no more says nothing of
 * its region: this deployment's then, so a database of another one is refused.
 */
async function regionAt(host: string, tenantId: string): Promise<string> {
  const placed = await platformApi().resolve_host(host);
  return placed?.tenantId === tenantId ? placed.region : appRegion();
}

/** `provisionState` of a signup's workspace, wherever it lives; null while it has none. */
export async function signupProvisionState(
  signup: Pick<Signup, 'subdomain' | 'tenantId'>,
): Promise<ProvisionState | null> {
  if (!signup.tenantId) return null;
  const host = `${signup.subdomain}.${tenantDomain()}`.toLowerCase();
  return provisionState(signup.tenantId, await regionAt(host, signup.tenantId));
}

/** Another run finished the workspace meanwhile: its roles are no longer provisioning's to write. */
class AlreadyDone extends Error {}

/**
 * The organization with the founder in it, their `admin` role, the default legal entity and, last,
 * the first configuration version, each skipped when an interrupted run made it already.
 */
async function makeWorkspace(run: {
  signup: Signup;
  ownerId: string;
  tenantId: string;
  host: string;
  template: { templateId: string; version: number; doc: unknown };
  db: TenantDb;
  actor: Actor;
  options: ProvisionOptions;
}): Promise<void> {
  const { signup, ownerId, tenantId, host, template, db, actor, options } = run;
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

  const first = {
    pins: [{ templateId: template.templateId, version: template.version }],
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
  };
  const adminRoleId = roleIdOf(template.doc, 'admin');
  const held = await getUserRoleIds(db, ownerId);
  if (adminRoleId && !held.includes(adminRoleId)) {
    const roleIds = await founderRoles(tenantId, held, adminRoleId, first);
    await setUserRoles(db, actor, ownerId, roleIds, {
      // Under the lock of role assignments: a run in another process may have finished since, and
      // the workspace may have taken the role away again.
      decide: async ({ tx }) => {
        if ((await publishedVersionIn(tx)) !== null) throw new AlreadyDone();
        return { keepHeld: [], issues: [] };
      },
    }).catch((error: unknown) => {
      if (!(error instanceof AlreadyDone)) throw error;
    });
  }

  // The tenant's one default legal entity (design part 14, D5), named after the company; a
  // resumed run finds it and writes nothing.
  await ensureDefaultEntity(db, actor, { name: signup.companyName });

  // Last: this version is the mark that the workspace is made (`provisionState`).
  try {
    await commitVersion(db, actor, {
      source: 'provision',
      expectedVersion: null,
      ...first,
      storage: options.configStorage ?? 2,
    });
  } catch (error) {
    // A run at the same moment may have made the first version.
    if (!(error instanceof ConfigConflictError) || !(await getPublished(db))) throw error;
  }
}
