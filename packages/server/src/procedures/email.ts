// `emailDomains`, `emailSenders` and `emailSettings`: the sending domains, senders and settings
// of a workspace. The request path has checked the feature `email.domains` and the grant
// `customize` before a handler runs. The work is in ../email/domains.ts, senders.ts and
// settings.ts; here its refusals become the API's errors, the mapping every email procedure
// group uses (docs/DECISIONS.md, T09CS07): a refusal is `VALIDATION` with one issue on the path
// of the input member refused (`domain` for the domain procedures), a taken name or a stale
// version `CONFLICT` with its reason, a domain or sender the tenant does not hold `NOT_FOUND`.
import {
  addEmailDomain,
  checkEmailDomain,
  EmailDomainConflict,
  EmailDomainRefused,
  listEmailDomains,
  removeEmailDomain,
} from '../email/domains.ts';
import {
  checkEmailSuppression,
  EmailLogRefused,
  listEmailLog,
  removeEmailSuppression,
} from '../email/log.ts';
import {
  createEmailSender,
  EmailSenderConflict,
  EmailSenderRefused,
  listEmailSenders,
  removeEmailSender,
  updateEmailSender,
} from '../email/senders.ts';
import {
  EmailSettingsStale,
  EmailTestLimited,
  getEmailSettings,
  sendTestEmail,
  setEmailSettings,
} from '../email/settings.ts';
import { tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'email',
  place: 'settings',
  labelKey: 'shell:email.menu',
  icon: 'mail',
  opens: { route: '/settings/email' },
  feature: 'email.domains',
  right: 'customize',
  order: 80,
});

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
  return mappedSender(raise, error);
}

/** The API error of a sender or settings refusal or conflict; anything else unchanged. */
function mappedSender(raise: Raise, error: unknown): unknown {
  if (error instanceof EmailSenderRefused) return emailRefusal(raise, error.path, error.code);
  if (error instanceof EmailSenderConflict) return emailConflict(raise, error.reason);
  if (error instanceof EmailSettingsStale) return emailConflict(raise, error.reason);
  if (error instanceof EmailTestLimited) return emailRefusal(raise, 'senderId', error.code);
  return error;
}

/** The API error of a refused cursor or address; anything else unchanged. */
function mappedLog(raise: Raise, error: unknown): unknown {
  if (error instanceof EmailLogRefused) return emailRefusal(raise, error.path, error.code);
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

export const emailSenders = {
  list: impl.emailSenders.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    return { items: await listEmailSenders(t.tenant.id) };
  }),

  create: impl.emailSenders.create.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return await createEmailSender(t.tenant.id, t.actor, input);
    } catch (error) {
      throw mappedSender(errors as unknown as Raise, error);
    }
  }),

  update: impl.emailSenders.update.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    const { id, ...patch } = input;
    let found: boolean;
    try {
      found = await updateEmailSender(t.tenant.id, t.actor, id, patch);
    } catch (error) {
      throw mappedSender(errors as unknown as Raise, error);
    }
    if (!found) throw errors.NOT_FOUND();
    return { ok: true as const };
  }),

  remove: impl.emailSenders.remove.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    if (!(await removeEmailSender(t.tenant.id, t.actor, input.id))) throw errors.NOT_FOUND();
    return { ok: true as const };
  }),
};

export const emailSettings = {
  get: impl.emailSettings.get.handler(async ({ context }) => {
    const t = tenantContext(context);
    return getEmailSettings(t.tenant.id);
  }),

  set: impl.emailSettings.set.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return await setEmailSettings(t.tenant.id, t.actor, input);
    } catch (error) {
      throw mappedSender(errors as unknown as Raise, error);
    }
  }),

  sendTest: impl.emailSettings.sendTest.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    let result: Awaited<ReturnType<typeof sendTestEmail>>;
    try {
      result = await sendTestEmail(t.tenant, t.user, input.senderId);
    } catch (error) {
      throw mappedSender(errors as unknown as Raise, error);
    }
    if (!result) throw errors.NOT_FOUND();
    return result;
  }),
};

export const emailLog = {
  list: impl.emailLog.list.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return await listEmailLog(t.tenant.id, input);
    } catch (error) {
      throw mappedLog(errors as unknown as Raise, error);
    }
  }),
};

export const emailSuppressions = {
  check: impl.emailSuppressions.check.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return await checkEmailSuppression(t.tenant.id, input.address);
    } catch (error) {
      throw mappedLog(errors as unknown as Raise, error);
    }
  }),

  remove: impl.emailSuppressions.remove.handler(async ({ context, input, errors }) => {
    const t = tenantContext(context);
    try {
      return { ok: await removeEmailSuppression(t.tenant.id, t.actor, input.address) };
    } catch (error) {
      throw mappedLog(errors as unknown as Raise, error);
    }
  }),
};
