// The seam for making a website for a company (autobuild/SPEC.md Q45.1207, step TWS12S07b). Staff ask
// with `staff.sites.build`; the automation that makes websites (track TWS4) sets who answers. Nobody
// does today, and staff are then told so. What is made is a proposal: a version goes online by the yes
// of a person of the company alone (`approveVersion` of store.ts refuses everybody else).

/** What staff asked for. */
export interface SiteBuildRequest {
  tenantId: string;
  /** A website the company has, or null for a new one. */
  siteId: string | null;
  /** The staff member's own words; they go into no log. */
  wish: string | null;
  staffId: string;
  requestId: string;
}

/** Starts the making and answers its id at once; the work itself goes on elsewhere. */
export type SiteBuilder = (request: SiteBuildRequest) => Promise<{ buildId: string }>;

let builder: SiteBuilder | null = null;

/** Sets who makes websites; null: nobody does. */
export function setSiteBuilder(start: SiteBuilder | null): void {
  builder = start;
}

/** Who makes websites, or null. */
export const siteBuilder = (): SiteBuilder | null => builder;
