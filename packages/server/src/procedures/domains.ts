// `domains`: the custom domain of a workspace. The request path has checked the feature
// `domains.custom` and the grant `customize` before a handler runs. The platform row is reached
// only through `platform_api.domain_request` and `domain_activate`; see ../custom-domains.ts.
// `domainRequestError` is the error mapping of a request, shared with `portalDomains.request`.
import { PlatformApiError } from '@erp/db';
import { HostingConflictError, HostingUnavailableError } from '../adapters/hosting.ts';
import { listDomains, removeCustomDomain, requestDomain, verifyDomain } from '../custom-domains.ts';
import { DomainProofError } from '../domain-proof.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'domain',
  place: 'settings',
  labelKey: 'shell:domain.menu',
  icon: 'globe',
  opens: { route: '/settings/domain' },
  feature: 'domains.custom',
  right: 'customize',
  order: 70,
  soldApart: { aboutKey: 'shell:domain.about' },
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (raise: Raise, code: string): Error =>
  raise.VALIDATION?.({ data: { issues: [{ path: 'hostname', code }] } }) as Error;

/**
 * The answer to a refused request of a custom name (`domains.request`, `portalDomains.request`):
 * `INVALID_HOSTNAME`, `RESERVED_HOSTNAME` and `TOO_MANY_DOMAINS` are `VALIDATION` on path
 * `hostname` with `invalid`, `reserved` and `too_many`; `HOSTNAME_TAKEN` and a hosting that holds
 * the name are `CONFLICT` `hostname_taken`; a name another workspace held before is `CONFLICT`
 * `hostname_proof` with the record that proves it; a hosting project that cannot be used is `NOT_FOUND`,
 * like a missing feature. Any other error is returned as it is, to be thrown.
 */
export function domainRequestError(errors: unknown, error: unknown): unknown {
  const raise = errors as Raise;
  if (error instanceof HostingConflictError) {
    return raise.CONFLICT?.({ data: { reason: 'hostname_taken' } });
  }
  if (error instanceof DomainProofError) {
    return raise.CONFLICT?.({ data: { reason: 'hostname_proof', record: error.record } });
  }
  if (error instanceof HostingUnavailableError) return raise.NOT_FOUND?.();
  if (error instanceof PlatformApiError) {
    // The tenant removed the name while it was being requested.
    if (error.code === 'DOMAIN_NOT_FOUND') return raise.NOT_FOUND?.();
    if (error.code === 'INVALID_HOSTNAME') return invalid(raise, 'invalid');
    if (error.code === 'RESERVED_HOSTNAME') return invalid(raise, 'reserved');
    if (error.code === 'TOO_MANY_DOMAINS') return invalid(raise, 'too_many');
    if (error.code === 'HOSTNAME_TAKEN') {
      return raise.CONFLICT?.({ data: { reason: 'hostname_taken' } });
    }
  }
  return error;
}

export const domains = {
  list: impl.domains.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { domains: await listDomains(t.tenant.id) };
  }),

  request: impl.domains.request.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return await requestDomain(t.tenant.id, t.actor, input.hostname);
    } catch (error) {
      throw domainRequestError(errors, error);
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
