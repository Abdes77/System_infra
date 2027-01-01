// The rule of a yes that still counts (track TWS1; autobuild/SPEC.md Q45.103), for one given yes. It
// is a file of its own because `serve.ts` cannot take it from `store.ts`, which needs `serve.ts`.
// `YES_HOLDS_IN_MAX` (pages.ts) says the same of all yeses to a version at once;
// `test/sites/holds.test.ts` holds the two to one answer.

/**
 * A condition on `tenant.site_approvals a` beside its version `v`: a yes that still holds, for the
 * content the version has and not withdrawn as late or later.
 */
export const YES_HOLDS = `a.decision = 'yes' and a.sha256 = v.sha256 and not exists (
  select from tenant.site_approvals w
   where w.tenant_id = a.tenant_id and w.version_id = a.version_id
     and w.decision = 'withdrawn' and w.at >= a.at)`;
