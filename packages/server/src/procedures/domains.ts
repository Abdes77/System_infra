// `domains`: the custom domain of a workspace. The request path has checked the feature
// `domains.custom` and the grant `customize` before a handler runs. The platform row is reached
// only through `platform_api.domain_request` and `domain_activate`; see ../custom-domains.ts.
import { PlatformApiError } from '@erp/db';
import { HostingConflictError } from '../adapters/hosting.ts';
import { listDomains, removeCustomDomain, requestDomain, verifyDomain } from '../custom-domains.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (raise: Raise, code: string): Error =>
  raise.VALIDATION?.({ data: { issues: [{ path: 'hostname', code }] } }) as Error;

export const domains = {
  list: impl.domains.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { domains: await listDomains(t.tenant.id) };
  }),

  request: impl.domains.request.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const raise = errors as unknown as Raise;
    try {
      return await requestDomain(t.tenant.id, t.actor, input.hostname);
    } catch (error) {
      if (error instanceof HostingConflictError) {
        throw raise.CONFLICT?.({ data: { reason: 'hostname_taken' } });
      }
      if (error instanceof PlatformApiError) {
        if (error.code === 'INVALID_HOSTNAME') throw invalid(raise, 'invalid');
        if (error.code === 'RESERVED_HOSTNAME') throw invalid(raise, 'reserved');
        if (error.code === 'TOO_MANY_DOMAINS') throw invalid(raise, 'too_many');
        if (error.code === 'HOSTNAME_TAKEN') {
          throw raise.CONFLICT?.({ data: { reason: 'hostname_taken' } });
        }
      }
      throw error;
    }
  }),

  verify: impl.domains.verify.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const domain = await verifyDomain(t.tenant.id, t.actor, input.hostname);
    if (!domain) throw errors.NOT_FOUND();
    return domain;
  }),

  remove: impl.domains.remove.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (!(await removeCustomDomain(t.tenant.id, t.actor, input.hostname))) throw errors.NOT_FOUND();
    return { hostname: input.hostname };
  }),
};
