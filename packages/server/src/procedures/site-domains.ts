// `siteDomains`: the names of the tenant's own for one of its websites (track TWS1, step S09,
// docs/design/part-45.md). The request path has checked the grant `customize` before a handler runs,
// and for `request` and `verify` the feature `sites.domains`: without it a workspace still sees the
// names it has and gives them back. The same lifecycle as `portalDomains.*` (../custom-domains.ts)
// with the surface of the one site (`siteDomainsOn`), so a name of another site is not found. Each
// call first asks whether the site is this tenant's. While the websites' hosting project cannot be
// used (`siteDomainsAvailable`), `request` and `verify` answer `NOT_FOUND` like a missing feature;
// `list` and `remove` still answer.
import {
  listDomainsOn,
  removeDomainOn,
  requestDomainOn,
  verifyDomainOn,
} from '../custom-domains.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { siteDomainsAvailable, siteDomainsOn } from '../sites/domains.ts';
import { readSite } from '../sites/store.ts';
import { impl } from './base.ts';
import { domainRequestError } from './domains.ts';
import { siteAnswer } from './sites.ts';

/** The names of a site of this tenant; another tenant's is not there. */
async function surfaceOf(t: TenantContext, siteId: string) {
  await readSite(t.db, siteId);
  return siteDomainsOn(siteId);
}

export const siteDomains = {
  list: impl.siteDomains.list.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const surface = await surfaceOf(t, input.siteId);
      return { domains: await listDomainsOn(surface, t.tenant.id) };
    }),
  ),

  request: impl.siteDomains.request.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const surface = await surfaceOf(t, input.siteId);
      if (!siteDomainsAvailable()) throw errors.NOT_FOUND();
      try {
        return await requestDomainOn(surface, t.tenant.id, t.actor, input.hostname);
      } catch (error) {
        throw domainRequestError(errors, error);
      }
    }),
  ),

  verify: impl.siteDomains.verify.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const surface = await surfaceOf(t, input.siteId);
      if (!siteDomainsAvailable()) throw errors.NOT_FOUND();
      const domain = await verifyDomainOn(surface, t.tenant.id, t.actor, input.hostname);
      if (!domain) throw errors.NOT_FOUND();
      return domain;
    }),
  ),

  remove: impl.siteDomains.remove.handler(({ context, input, errors }) =>
    siteAnswer(errors, async () => {
      const t = tenantContext(context);
      const surface = await surfaceOf(t, input.siteId);
      if (!(await removeDomainOn(surface, t.tenant.id, t.actor, input.hostname))) {
        throw errors.NOT_FOUND();
      }
      return { hostname: input.hostname };
    }),
  ),
};
