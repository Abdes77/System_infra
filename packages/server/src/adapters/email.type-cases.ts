// Type cases of `EmailMessage` (design part 9, 2.23). Every send must say whose mail it is, and
// `pnpm typecheck` is what enforces it: Vitest does not typecheck, and the package's tsconfig
// includes only `src`, so these cases live here and not in a test file. Each function below is
// exported and never called; each `@ts-expect-error` line must stay an error, or typecheck fails
// with "Unused '@ts-expect-error' directive". `test/email/union.test.ts` checks the file is here.
import { type EmailResult, sendEmail, type TenantMail } from './email.ts';

const content = { to: 'someone@example.test', subject: 'Hello', html: '<p>Hi</p>', text: 'Hi' };
const member: TenantMail = { id: 't', audience: 'member', kind: 'k' };

/** Neither platform nor tenant mail: refused. */
export function caseNeither(): Promise<EmailResult> {
  // @ts-expect-error a message must choose `platform: true` or `tenant`
  return sendEmail({ ...content });
}

/** Both platform and tenant mail: refused. */
export function caseBoth(): Promise<EmailResult> {
  // @ts-expect-error a message cannot be platform mail and tenant mail at once
  return sendEmail({ ...content, platform: true, tenant: member });
}

/** Tenant mail that does not say whether it goes to a member or outside: refused. */
export function caseNoAudience(): Promise<EmailResult> {
  // @ts-expect-error tenant mail names its audience
  return sendEmail({ ...content, tenant: { id: 't', kind: 'k' } });
}

/** The two choices that are accepted. */
export function caseAccepted(): Promise<EmailResult>[] {
  return [
    sendEmail({ ...content, platform: true }),
    sendEmail({ ...content, tenant: { ...member, audience: 'external' } }),
  ];
}
