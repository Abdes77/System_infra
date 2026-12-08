// `emailDomains`: the sending domains of a workspace. The request path has checked the feature
// `email.domains` and the grant `customize` before a handler runs. The work is in
// ../email/domains.ts; here its refusals become the API's errors, the mapping every email
// procedure group uses (docs/DECISIONS.md, T09CS07): a refusal is `VALIDATION` with one issue on
// path `domain`, a taken name `CONFLICT` with its reason, a domain the tenant does not hold
// `NOT_FOUND`.
import {
  addEmailDomain,
  checkEmailDomain,
  EmailDomainConflict,
  EmailDomainRefused,
  listEmailDomains,
  removeEmailDomain,
} from '../email/domains.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** `VALIDATION` with one issue: `code` on `path`. */
export const emailRefusal = (raise: Raise, path: string, code: string): Error =>
  raise.VALIDATION?.({ data: { issues: [{ path, code }] } }) as Error;

/** `CONFLICT` with its reason. */
export const emailConflict = (raise: Raise, reason: string): Error =>
  raise.CONFLICT?.({ data: { reason } }) as Error;

/** The API error of a domain refusal or conflict; anything else unchanged. */
function mapped(raise: Raise, error: unknown): unknown {
  if (error instanceof EmailDomainRefused) return emailRefusal(raise, 'domain', error.code);
  if (error instanceof EmailDomainConflict) return emailConflict(raise, error.reason);
  return error;
}

export const emailDomains = {
  list: impl.emailDomains.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    return listEmailDomains(t.tenant.id);
  }),

  add: impl.emailDomains.add.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return await addEmailDomain(t.tenant.id, t.actor, input.domain);
    } catch (error) {
      throw mapped(errors as unknown as Raise, error);
    }
  }),

  check: impl.emailDomains.check.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    let domain: Awaited<ReturnType<typeof checkEmailDomain>>;
    try {
      domain = await checkEmailDomain(t.tenant.id, t.actor, input.domain);
    } catch (error) {
      throw mapped(errors as unknown as Raise, error);
    }
    if (!domain) throw errors.NOT_FOUND();
    return domain;
  }),

  remove: impl.emailDomains.remove.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (!(await removeEmailDomain(t.tenant.id, t.actor, input.domain))) throw errors.NOT_FOUND();
    return { ok: true as const };
  }),
};
