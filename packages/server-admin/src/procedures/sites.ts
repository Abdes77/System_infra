// `staff.sites.*` (track TWS12; docs/design/part-45.md section 13; autobuild/SPEC.md Q45.1201 to
// Q45.1203, Q45.1209): here the input is checked and each refusal becomes an error of the contract; the
// rules are those of `../sites`. What a call opens of a tenant goes through `staffTenantDb`, once a call.
//
// Staff's own reason stands in `platform.staff_audit` alone. The name of a site, which is the tenant's
// own text, is only ever answered.
import { authDb, type TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { normaliseHostname } from '@erp/server';
import { isHostname } from '@erp/server/domain';
import {
  AutomationMissingError,
  builderNow,
  buildSite,
  clearStaffSite,
  closeSiteReport,
  decodeReportsCursor,
  decodeSitesCursor,
  EndStopError,
  endStaffStop,
  giveMainDomain,
  listSiteReports,
  listStaffSites,
  logMainDomain,
  lookAtFlagged,
  MainDomainError,
  ReportDoneError,
  readSiteReport,
  readStaffSite,
  SiteFlagError,
  SiteSwitchChangedError,
  stopStaffSite,
  storedSiteSwitch,
  storeSiteSwitch,
  WISH_MAX,
} from '../sites/index.ts';
import { type StaffTenantAccess, staffTenantDb } from '../tenant-access.ts';
import { type AdminContext, impl } from './base.ts';
import { assertFresh } from './fresh.ts';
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
function reasonOf(text: string, path = 'reason'): { reason: string; issues: Issue[] } {
  const reason = cleanReason(text);
  const issues = reasonIssues(text).map(({ code }) => ({ path, code }));
  if (issues.length === 0 && reason.length < REASON_MIN) issues.push({ path, code: 'too_short' });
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

/** The refusals of `../sites` as errors of the contract. */
function refusalOf(errors: unknown, error: unknown): unknown {
  if (error instanceof NotFoundError) return (errors as Raise).NOT_FOUND?.();
  if (error instanceof ReportDoneError) return conflict(errors, 'already_done');
  if (error instanceof AutomationMissingError) return conflict(errors, 'automation_missing');
  if (
    error instanceof EndStopError ||
    error instanceof MainDomainError ||
    error instanceof SiteFlagError
  ) {
    return conflict(errors, error.reason);
  }
  return error;
}

async function tenantNameOf(errors: unknown, tenantId: string): Promise<string> {
  const [tenant] = await authDb('admin').query<{ name: string }>(
    'select name from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (!tenant) throw (errors as Raise).NOT_FOUND?.();
  return tenant.name;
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
  const tenantName = await tenantNameOf(errors, tenantId);
  const db = await staffTenantDb(context, tenantId, access, 'admin');
  try {
    return await work({ tenantId, siteId, db, tenantName });
  } catch (error) {
    throw refusalOf(errors, error);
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

// The names come first and the company's database after them, unlike above: a company that may not have
// them is refused without a trace in its log, and they can be taken from one whose database takes no
// writes any more (its deletion began). Such a call takes them and then answers that conflict.
export const sitesGiveMainDomain = impl.staff.sites.giveMainDomain.handler(
  async ({ input, context, errors }) => {
    assertFresh(context, errors);
    const { on } = input;
    const { reason, issues } = reasonOf(input.reason);
    refuse(errors, [...idIssues({ tenantId: input.tenantId, siteId: input.siteId }), ...issues]);
    const named = { tenantId: input.tenantId.toLowerCase(), siteId: input.siteId.toLowerCase() };
    await tenantNameOf(errors, named.tenantId);
    const changed = await giveMainDomain({ ...named, on }).catch((error: unknown) => {
      throw refusalOf(errors, error);
    });
    const note = () => record(context, named, { on, reason, changed });
    if (changed) await note();
    return onSite(context, errors, named, 'sites_write', async (site) => {
      const { staffId } = context.staff;
      const actor = { userId: null, staffId, requestId: context.requestId };
      if (changed) await logMainDomain(site.db, actor, { siteId: site.siteId, on });
      const answer = await shown(site);
      if (!changed) await note();
      return answer;
    });
  },
);

export const sitesLook = impl.staff.sites.look.handler(async ({ input, context, errors }) => {
  const { tenantId, siteId, versionId } = input;
  refuse(errors, idIssues({ tenantId, siteId, versionId }));
  return onSite(context, errors, input, 'sites_read', (site) =>
    lookAtFlagged(site.db, { siteId: site.siteId, versionId: versionId.toLowerCase() }),
  );
});

export const sitesClear = impl.staff.sites.clear.handler(async ({ input, context, errors }) => {
  const { tenantId, siteId, versionId, flagId } = input;
  const { reason, issues } = reasonOf(input.reason);
  refuse(errors, [...idIssues({ tenantId, siteId, versionId, flagId }), ...issues]);
  return onSite(context, errors, input, 'sites_write', async (site) => {
    const { staffId } = context.staff;
    const actor = { userId: null, staffId, requestId: context.requestId };
    const cleared = { versionId: versionId.toLowerCase(), flagId: flagId.toLowerCase() };
    await clearStaffSite(site.db, actor, { siteId: site.siteId, ...cleared });
    await record(context, site, { ...cleared, reason });
    return shown(site);
  });
});

// A report is a platform row and the company is not told of it: no tenant database is opened here.
export const sitesReportsList = impl.staff.sites.reports.list.handler(async ({ input, errors }) => {
  const { state, tenantId, siteId } = input;
  const cursor = input.cursor === undefined ? null : decodeReportsCursor(input.cursor);
  refuse(errors, [
    ...(tenantId === undefined ? [] : idIssues({ tenantId })),
    ...(siteId === undefined ? [] : idIssues({ siteId })),
    ...(input.cursor !== undefined && cursor === null
      ? [{ path: 'cursor', code: 'invalid_cursor' }]
      : []),
  ]);
  return listSiteReports({ state, tenantId, siteId }, cursor);
});

export const sitesReportsClose = impl.staff.sites.reports.close.handler(
  async ({ input, context, errors }) => {
    const { reason: note, issues } = reasonOf(input.note, 'note');
    refuse(errors, [...idIssues({ id: input.id }), ...issues]);
    const id = input.id.toLowerCase();
    try {
      await authDb('admin').transaction(async (tx) => {
        const { staffId } = context.staff;
        const { tenantId, siteId } = await closeSiteReport(tx, { id, note, staffId });
        await context.audit.record(tx, { target: `tenant:${tenantId}`, detail: { siteId } });
      });
      return await readSiteReport(id);
    } catch (error) {
      throw refusalOf(errors, error);
    }
  },
);

export const sitesBuild = impl.staff.sites.build.handler(async ({ input, context, errors }) => {
  const wish = input.wish === undefined ? '' : cleanReason(input.wish);
  const { siteId } = input;
  refuse(errors, [
    ...idIssues({ tenantId: input.tenantId, ...(siteId === undefined ? {} : { siteId }) }),
    ...([...wish].length > WISH_MAX ? [{ path: 'wish', code: 'too_long' }] : []),
  ]);
  const tenantId = input.tenantId.toLowerCase();
  await tenantNameOf(errors, tenantId);
  try {
    // First, so that a company's log tells of no visit that did nothing.
    const start = builderNow();
    const db = await staffTenantDb(context, tenantId, 'sites_write', 'admin');
    const { buildId } = await buildSite(db, start, {
      siteId: siteId?.toLowerCase() ?? null,
      wish: wish === '' ? null : wish,
      staffId: context.staff.staffId,
      requestId: context.requestId,
    });
    await context.audit.record(undefined, { target: `tenant:${tenantId}`, detail: { buildId } });
    return { started: true as const, buildId };
  } catch (error) {
    throw refusalOf(errors, error);
  }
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
