// `staff.sites.*` (track TWS12; docs/design/part-45.md section 13; autobuild/SPEC.md Q45.1201 to
// Q45.1203): here the input is checked and each refusal becomes an error of the contract; the rules are
// those of `../sites`. What a call opens of a tenant goes through `staffTenantDb`, once a call.
//
// Staff's own reason stands in `platform.staff_audit` alone. The name of a site, which is the tenant's
// own text, is only ever answered.
import { authDb, type TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { normaliseHostname } from '@erp/server';
import { isHostname } from '@erp/server/domain';
import {
  decodeSitesCursor,
  EndStopError,
  endStaffStop,
  listStaffSites,
  readStaffSite,
  SiteSwitchChangedError,
  stopStaffSite,
  storedSiteSwitch,
  storeSiteSwitch,
} from '../sites/index.ts';
import { type StaffTenantAccess, staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';
import { cleanReason, reasonIssues } from './overrides.ts';

type Issue = { path: string; code: string };
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASON_MIN = 3;

const refuse = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } });
};
const conflict = (errors: unknown, reason: string) =>
  (errors as Raise).CONFLICT?.({ data: { reason } });

const idIssues = (ids: Record<string, string>): Issue[] =>
  Object.entries(ids).flatMap(([path, id]) =>
    UUID.test(id) ? [] : [{ path, code: 'invalid_id' }],
  );

/** The reason without what the database cannot store, and what is wrong with it. */
function reasonOf(text: string): { reason: string; issues: Issue[] } {
  const reason = cleanReason(text);
  const issues = reasonIssues(text);
  if (issues.length === 0 && reason.length < REASON_MIN) {
    issues.push({ path: 'reason', code: 'too_short' });
  }
  return { reason, issues };
}

interface Named {
  tenantId: string;
  siteId: string;
}
interface Opened extends Named {
  db: TenantDb;
  tenantName: string;
}

/**
 * Runs `work` on the tenant's database, opened and logged once. A tenant that does not exist and a
 * site the tenant does not have are `NOT_FOUND` alike.
 */
async function onSite<T>(
  context: AdminContext,
  errors: unknown,
  named: Named,
  access: Extract<StaffTenantAccess, 'sites_read' | 'sites_write'>,
  work: (opened: Opened) => Promise<T>,
): Promise<T> {
  const tenantId = named.tenantId.toLowerCase();
  const siteId = named.siteId.toLowerCase();
  const [tenant] = await authDb('admin').query<{ name: string }>(
    'select name from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) throw (errors as Raise).NOT_FOUND?.();
  const db = await staffTenantDb(context, tenantId, access, 'admin');
  try {
    return await work({ tenantId, siteId, db, tenantName: tenant.name });
  } catch (error) {
    if (error instanceof NotFoundError) throw (errors as Raise).NOT_FOUND?.();
    if (error instanceof EndStopError) throw conflict(errors, error.reason);
    throw error;
  }
}

const shown = ({ db, tenantName, siteId }: Opened) => readStaffSite(db, tenantName, siteId);

/** The audit row of a change, right after it: it stands also when the answer cannot be read then. */
const record = (context: AdminContext, { tenantId, siteId }: Named, detail: object) =>
  context.audit.record(undefined, { target: `tenant:${tenantId}`, detail: { siteId, ...detail } });

export const sitesList = impl.staff.sites.list.handler(async ({ input, errors }) => {
  const { tenantId, status, flagged } = input;
  const address = input.address === undefined ? undefined : normaliseHostname(input.address);
  const cursor = input.cursor === undefined ? null : decodeSitesCursor(input.cursor);
  refuse(errors, [
    ...(tenantId === undefined ? [] : idIssues({ tenantId })),
    ...(address === undefined || isHostname(address)
      ? []
      : [{ path: 'address', code: 'invalid_hostname' }]),
    ...(input.cursor !== undefined && cursor === null
      ? [{ path: 'cursor', code: 'invalid_cursor' }]
      : []),
  ]);
  return listStaffSites({ tenantId, status, flagged, address }, cursor);
});

export const sitesGet = impl.staff.sites.get.handler(async ({ input, context, errors }) => {
  refuse(errors, idIssues({ tenantId: input.tenantId, siteId: input.siteId }));
  return onSite(context, errors, input, 'sites_read', shown);
});

export const sitesStop = impl.staff.sites.stop.handler(async ({ input, context, errors }) => {
  const { code } = input;
  const { reason, issues } = reasonOf(input.reason);
  refuse(errors, [...idIssues({ tenantId: input.tenantId, siteId: input.siteId }), ...issues]);
  return onSite(context, errors, input, 'sites_write', async (site) => {
    const { staffId } = context.staff;
    const actor = { userId: null, staffId, requestId: context.requestId };
    const changed = await stopStaffSite(site.db, actor, { siteId: site.siteId, code });
    await record(context, site, { code, reason, changed });
    return shown(site);
  });
});

export const sitesEndStop = impl.staff.sites.endStop.handler(async ({ input, context, errors }) => {
  const { expectedRev } = input;
  const { reason, issues } = reasonOf(input.reason);
  refuse(errors, [...idIssues({ tenantId: input.tenantId, siteId: input.siteId }), ...issues]);
  return onSite(context, errors, input, 'sites_write', async (site) => {
    const { staffId } = context.staff;
    const actor = { userId: null, staffId, requestId: context.requestId };
    await endStaffStop(site.db, actor, { siteId: site.siteId, expectedRev });
    await record(context, site, { reason });
    return shown(site);
  });
});

export const sitesGetSwitch = impl.staff.sites.getSwitch.handler(() => storedSiteSwitch());

export const sitesSwitch = impl.staff.sites.switch.handler(async ({ input, context, errors }) => {
  const { on, expected } = input;
  const { reason, issues } = reasonOf(input.reason);
  refuse(errors, issues);
  const change = { on, expected, reason, staffId: context.staff.staffId };
  try {
    return await authDb('admin').transaction((tx) => storeSiteSwitch(tx, change, context.audit));
  } catch (error) {
    if (!(error instanceof SiteSwitchChangedError)) throw error;
    throw conflict(errors, 'stale');
  }
});
