// `portalDomains`: the portal on names of the tenant's own (docs/design/part-20.md 2.23 and 4.4,
// T20E). The request path has checked the feature `portal.domains` (`request`, `verify`) and the
// grant `customize` before a handler runs. The same lifecycle as `domains.*` (../custom-domains.ts, the surface
// `PORTAL_DOMAINS`): the platform row through `platform_api.portal_domain_*`, the DNS check on the
// portal hosting project, and removal ends the portal sessions made on the name. While the portal
// hosting project cannot be used (`portalDomainsAvailable`), `request` and `verify` answer
// `NOT_FOUND` like a missing feature before anything is asked; `list` and `remove` still answer.
import {
  listDomainsOn,
  PORTAL_DOMAINS,
  portalDomainsAvailable,
  removeDomainOn,
  requestDomainOn,
  verifyDomainOn,
} from '../custom-domains.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';
import { domainRequestError } from './domains.ts';

registerShellEntries({
  key: 'portal-domain',
  place: 'settings',
  labelKey: 'portalSettings:domain.menu',
  icon: 'globe',
  opens: { route: '/settings/portal/domain' },
  feature: 'portal.domains',
  right: 'customize',
  order: 74,
});

export const portalDomains = {
  list: impl.portalDomains.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { domains: await listDomainsOn(PORTAL_DOMAINS, t.tenant.id) };
  }),

  request: impl.portalDomains.request.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (!portalDomainsAvailable()) throw errors.NOT_FOUND();
    try {
      return await requestDomainOn(PORTAL_DOMAINS, t.tenant.id, t.actor, input.hostname);
    } catch (error) {
      throw domainRequestError(errors, error);
    }
  }),

  verify: impl.portalDomains.verify.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (!portalDomainsAvailable()) throw errors.NOT_FOUND();
    const domain = await verifyDomainOn(PORTAL_DOMAINS, t.tenant.id, t.actor, input.hostname);
    if (!domain) throw errors.NOT_FOUND();
    return domain;
  }),

  remove: impl.portalDomains.remove.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (!(await removeDomainOn(PORTAL_DOMAINS, t.tenant.id, t.actor, input.hostname))) {
      throw errors.NOT_FOUND();
    }
    return { hostname: input.hostname };
  }),
};
