// The two emails of the portal (design part 20, 2.5, 2.6, 4.2). The sign-in code is platform mail
// (never held, limited or suppressed, so the portal users of a tenant in its trial can sign in);
// it is counted as `emails_sent` for the portal's own tenant only. The invitation is tenant mail
// to someone outside the workspace (its `email_messages` row names the portal user). Neither
// opens a transaction: callers send after their `commitChange`. Neither logs an address or a code.
import { type EmailResult, type SendEmailOptions, sendEmail } from '../adapters/email.ts';
import { scrubError } from '../adapters/scrub.ts';
import { portalCodeMessage, portalInvitationMessage } from '../emails/index.ts';

/** Minutes a portal sign-in code is valid (`PORTAL_CODE_TTL_S` of 10 minutes). */
const DEFAULT_CODE_MINUTES = 10;

export interface PortalCodeEmail {
  tenantId: string;
  to: string;
  code: string;
  portalName: string;
  /** Minutes the code is valid; 10 when left out. */
  minutes?: number;
}

export interface PortalInvitationEmail {
  tenantId: string;
  to: string;
  inviterName: string;
  portalName: string;
  /** The sign-in link of the portal with `#email=<address>`; the caller builds it. */
  url: string;
  /** The invited portal user: the message's `ref`, so the log says whom it was for. */
  portalUserId: string;
}

/** Sends the sign-in code as platform mail, counted for `tenantId`'s `emails_sent`. */
export async function sendPortalCode(
  input: PortalCodeEmail,
  options: SendEmailOptions = {},
): Promise<EmailResult> {
  try {
    const content = await portalCodeMessage(input.to, {
      code: input.code,
      minutes: input.minutes ?? DEFAULT_CODE_MINUTES,
      portalName: input.portalName,
    });
    return await sendEmail({ ...content, platform: true, tenantId: input.tenantId }, options);
  } catch (error) {
    console.error(`portal: code email failed ${scrubError(error)}`);
    throw error;
  }
}

/** Sends the invitation as tenant mail (audience external, kind `portal.invitation`). */
export async function sendPortalInvitation(
  input: PortalInvitationEmail,
  options: SendEmailOptions = {},
): Promise<EmailResult> {
  try {
    const content = await portalInvitationMessage(input.to, {
      inviter: input.inviterName,
      portalName: input.portalName,
      link: input.url,
    });
    return await sendEmail(
      {
        ...content,
        tenant: {
          id: input.tenantId,
          audience: 'external',
          kind: 'portal.invitation',
          ref: { kind: 'portal_user', id: input.portalUserId },
        },
      },
      options,
    );
  } catch (error) {
    console.error(`portal: invitation email failed ${scrubError(error)}`);
    throw error;
  }
}
