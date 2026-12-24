// The tenants the staff server cannot delete, export or archive whole (track TS7B, joined with
// T11F by track TS7E): those another region than the control plane's serves. The staff server has
// the object store and the ops store of the EU only and nothing takes the workspace's address off
// its region's hosting project: a deletion would leave its files and its address behind, an export
// would lack its files, and what is kept of its audit log would lie in the EU, all without a word
// (security review of track TS7B, F3 and F4). It goes with finding TS7B-F4 of
// autobuild/FINDINGS.md.
//
// Asked by the procedures `tenants.delete` and `tenants.export` before anything is written, by the
// runners of both kinds before anything is read or removed (whoever made the operation), and by the
// hourly parts `autoDeletions` and `archiveRuns`, which make none for such a tenant or database.
import { CONTROL_PLANE_REGION, servedDatabaseRegions, servingRegion } from '@erp/db';

/** The reason of the procedures' `CONFLICT` and the code of an operation that ends with it. */
export const OTHER_REGION = 'other_region';

/** Whether another region's deployment serves `region` (`platform.tenants.region`). */
export const servedElsewhere = (region: string): boolean =>
  servingRegion(region) !== CONTROL_PLANE_REGION;

/** The regions the control plane's deployment serves, for a query: all but `servedElsewhere`. */
export const servedHere = (): string[] => servedDatabaseRegions(CONTROL_PLANE_REGION);
