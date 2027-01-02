// The product's emails: React Email templates whose texts come from emailText().
import { createElement, type ReactElement } from 'react';
import { render, toPlainText } from 'react-email';
import type { EmailContent } from '../adapters/email.ts';
import {
  BillingNoticeEmail,
  type BillingNoticeEmailProps,
  type BillingNoticeMailKind,
  billingNoticeSubject,
} from './billing-notice.tsx';
import { DigestEmail, type DigestEmailProps, digestSubject } from './digest.tsx';
import {
  DomainFailedEmail,
  type DomainFailedEmailProps,
  domainFailedSubject,
} from './domain-failed.tsx';
import {
  DomainNoticeEmail,
  type DomainNoticeEmailProps,
  type DomainNoticeKind,
  type DomainNoticeScope,
  domainNoticeSubject,
} from './domain-notice.tsx';
import { InvitationEmail, type InvitationEmailProps, invitationSubject } from './invitation.tsx';
import {
  NotificationEmail,
  type NotificationEmailProps,
  notificationSubject,
} from './notification.tsx';
import {
  PasswordCodeEmail,
  type PasswordCodeEmailProps,
  passwordCodeSubject,
} from './password-code.tsx';
import {
  PaymentNoticeEmail,
  type PaymentNoticeEmailProps,
  type PaymentNoticeMailKind,
  paymentNoticeSubject,
} from './payment-notice.tsx';
import {
  PlatformNoticeEmail,
  type PlatformNoticeEmailProps,
  platformNoticeSubject,
} from './platform-notice.tsx';
import { PortalCodeEmail, type PortalCodeEmailProps, portalCodeSubject } from './portal-code.tsx';
import {
  PortalInvitationEmail,
  type PortalInvitationEmailProps,
  portalInvitationSubject,
} from './portal-invitation.tsx';
import {
  type MailPrice,
  PriceChangeEmail,
  type PriceChangeEmailProps,
  type PriceChangeMailKind,
  priceChangeSubject,
} from './price-change.tsx';
import {
  ScreenShareEmail,
  type ScreenShareEmailProps,
  screenShareSubject,
} from './screen-share.tsx';
import {
  SecurityNoticeEmail,
  type SecurityNoticeEmailProps,
  type SecurityNoticeKind,
  securityNoticeSubject,
} from './security-notice.tsx';
import {
  SendingPausedEmail,
  type SendingPausedEmailProps,
  sendingPausedSubject,
} from './sending-paused.tsx';
import { SignInCodeEmail, type SignInCodeEmailProps, signInCodeSubject } from './sign-in-code.tsx';
import {
  SsoDomainUnverifiedEmail,
  type SsoDomainUnverifiedEmailProps,
  ssoDomainUnverifiedSubject,
} from './sso-domain-unverified.tsx';
import {
  SsoLinkCodeEmail,
  type SsoLinkCodeEmailProps,
  ssoLinkCodeSubject,
} from './sso-link-code.tsx';
import {
  StaffAccessEmail,
  type StaffAccessEmailProps,
  staffAccessSubject,
} from './staff-access.tsx';
import {
  TenantExportedEmail,
  type TenantExportedEmailProps,
  tenantExportedSubject,
} from './tenant-exported.tsx';
import { TestEmail, type TestEmailProps, testSubject } from './test-message.tsx';
import {
  WebhookPausedEmail,
  type WebhookPausedEmailProps,
  webhookPausedSubject,
} from './webhook-paused.tsx';

/** The address check of the sending code (tenant mail, workflow emails), for other senders. */
export { plausibleAddress } from '../email/sender.ts';
export { SECURITY_NOTICE_KINDS } from './security-notice.tsx';
export { serviceCreditText } from './service-credit.tsx';
export { catalogText, emailText, type TextCatalog } from './text.ts';
export type {
  BillingNoticeEmailProps,
  BillingNoticeMailKind,
  DigestEmailProps,
  DomainFailedEmailProps,
  DomainNoticeEmailProps,
  DomainNoticeKind,
  DomainNoticeScope,
  InvitationEmailProps,
  MailPrice,
  NotificationEmailProps,
  PasswordCodeEmailProps,
  PaymentNoticeEmailProps,
  PaymentNoticeMailKind,
  PlatformNoticeEmailProps,
  PortalCodeEmailProps,
  PortalInvitationEmailProps,
  PriceChangeEmailProps,
  PriceChangeMailKind,
  ScreenShareEmailProps,
  SecurityNoticeEmailProps,
  SecurityNoticeKind,
  SendingPausedEmailProps,
  SignInCodeEmailProps,
  SsoDomainUnverifiedEmailProps,
  SsoLinkCodeEmailProps,
  StaffAccessEmailProps,
  TenantExportedEmailProps,
  TestEmailProps,
  WebhookPausedEmailProps,
};

async function message(to: string, subject: string, element: ReactElement): Promise<EmailContent> {
  const html = await render(element);
  return { to, subject, html, text: toPlainText(html) };
}

/** The sign-in code email, ready for `sendEmail`. */
export function signInCodeMessage(to: string, props: SignInCodeEmailProps): Promise<EmailContent> {
  return message(
    to,
    signInCodeSubject(props.code, props.lang),
    createElement(SignInCodeEmail, props),
  );
}

/** What the password-code email says beside its code: all its text depends on. */
type PasswordCodeLook = Omit<PasswordCodeEmailProps, 'code'>;

/**
 * Stands for the code in the kept email. As long as a code (the preview is padded by its length),
 * and of private-use characters, which no text of ours and no code holds.
 */
export const CODE_PLACEHOLDER = '\uE000\uE001\uE002\uE003\uE004\uE005';
/** How many looks are kept (one today: English, ten minutes); the oldest goes first. */
export const PASSWORD_CODE_LOOKS = 20;
const passwordCodeLooks = new Map<string, Promise<{ html: string; text: string }>>();

/**
 * The password-code email with the placeholder for its code, rendered once per process and look.
 * Rendering is synchronous work that would slow the requests beside it, and only a known address
 * gets this email (THREAT_MODEL.md, SM-1). No code ever reaches what is kept.
 */
export function passwordCodeLook(look: PasswordCodeLook): Promise<{ html: string; text: string }> {
  const { minutes, lang = 'en' } = look;
  const key = `${minutes}:${lang}`;
  const kept = passwordCodeLooks.get(key);
  if (kept) return kept;
  const made = message(
    '',
    '',
    createElement(PasswordCodeEmail, { code: CODE_PLACEHOLDER, minutes, lang }),
  ).then(({ html, text }) => ({ html, text }));
  passwordCodeLooks.set(key, made);
  for (const oldest of passwordCodeLooks.keys()) {
    if (passwordCodeLooks.size <= PASSWORD_CODE_LOOKS) break;
    passwordCodeLooks.delete(oldest);
  }
  made.catch(() => passwordCodeLooks.delete(key));
  return made;
}

/** The email with the code that sets a password (design 2.12), ready for `sendEmail`. */
export async function passwordCodeMessage(
  to: string,
  { code, ...look }: PasswordCodeEmailProps,
): Promise<EmailContent> {
  if (!/^\d{6}$/.test(code)) throw new Error('password code email: not a six-digit code');
  const kept = await passwordCodeLook(look);
  const filled = (part: string): string => {
    if (!part.includes(CODE_PLACEHOLDER)) throw new Error('password code email: no place for it');
    return part.replaceAll(CODE_PLACEHOLDER, code);
  };
  return {
    to,
    subject: passwordCodeSubject(code, look.lang),
    html: filled(kept.html),
    text: filled(kept.text),
  };
}

/** A security notice about the person's own sign-in (design 4.3), ready for `sendEmail`. */
export function securityNoticeMessage(
  to: string,
  props: SecurityNoticeEmailProps,
): Promise<EmailContent> {
  return message(to, securityNoticeSubject(props), createElement(SecurityNoticeEmail, props));
}

/** The invitation email, ready for `sendEmail`. */
export function invitationMessage(to: string, props: InvitationEmailProps): Promise<EmailContent> {
  return message(
    to,
    invitationSubject(props.inviter, props.organization, props.lang),
    createElement(InvitationEmail, props),
  );
}

/** The email of one notification, ready for `sendEmail`; its subject is the rendered title. */
export function notificationMessage(
  to: string,
  props: NotificationEmailProps,
): Promise<EmailContent> {
  return message(to, notificationSubject(props.title), createElement(NotificationEmail, props));
}

/** The daily summary of a user's notifications, ready for `sendEmail`. */
export function digestMessage(to: string, props: DigestEmailProps): Promise<EmailContent> {
  return message(to, digestSubject(props), createElement(DigestEmail, props));
}

/** The alert that a tenant's mail to outside addresses was paused, ready for `sendEmail`. */
export function sendingPausedMessage(
  to: string,
  props: SendingPausedEmailProps,
): Promise<EmailContent> {
  return message(
    to,
    sendingPausedSubject(props.tenant, props.lang),
    createElement(SendingPausedEmail, props),
  );
}

/** The alert that a verified sending domain failed its daily re-check, ready for `sendEmail`. */
export function domainFailedMessage(
  to: string,
  props: DomainFailedEmailProps,
): Promise<EmailContent> {
  return message(
    to,
    domainFailedSubject(props.domain, props.lang),
    createElement(DomainFailedEmail, props),
  );
}

/** The notice that a company sign-on domain lost its verification, ready for `sendEmail`. */
export function ssoDomainUnverifiedMessage(
  to: string,
  props: SsoDomainUnverifiedEmailProps,
): Promise<EmailContent> {
  return message(
    to,
    ssoDomainUnverifiedSubject(props.domain, props.lang),
    createElement(SsoDomainUnverifiedEmail, props),
  );
}

/** The email with the code that links single sign-on to a known person, ready for `sendEmail`. */
export function ssoLinkCodeMessage(
  to: string,
  props: SsoLinkCodeEmailProps,
): Promise<EmailContent> {
  return message(
    to,
    ssoLinkCodeSubject(props.code, props.lang),
    createElement(SsoLinkCodeEmail, props),
  );
}

/** The alert that the platform paused a webhook, ready for `sendEmail`. */
export function webhookPausedMessage(
  to: string,
  props: WebhookPausedEmailProps,
): Promise<EmailContent> {
  return message(
    to,
    webhookPausedSubject(props.tenant, props.lang),
    createElement(WebhookPausedEmail, props),
  );
}

/** The test message of the email settings, ready for `sendEmail`. */
export function testMessage(to: string, props: TestEmailProps): Promise<EmailContent> {
  return message(to, testSubject(props.tenant, props.lang), createElement(TestEmail, props));
}

/** The email that staff exported the data of the workspace, ready for `sendEmail`. */
export function tenantExportedMessage(
  to: string,
  props: TenantExportedEmailProps,
): Promise<EmailContent> {
  return message(to, tenantExportedSubject(props), createElement(TenantExportedEmail, props));
}

/** The staff-access email (a staff member signed in as a user), ready for `sendEmail`. */
export function staffAccessMessage(
  to: string,
  props: StaffAccessEmailProps,
): Promise<EmailContent> {
  return message(to, staffAccessSubject(props), createElement(StaffAccessEmail, props));
}

/**
 * The email about a custom domain of the workspace, a portal address or a website address
 * (expired, failing, disconnected), ready for `sendEmail`.
 */
export function domainNoticeMessage(
  to: string,
  props: DomainNoticeEmailProps,
): Promise<EmailContent> {
  return message(to, domainNoticeSubject(props), createElement(DomainNoticeEmail, props));
}

/** The platform's billing reminder of one kind (docs/design/part-06.md 4.3), ready for `sendEmail`. */
export function billingNoticeMessage(
  to: string,
  props: BillingNoticeEmailProps,
): Promise<EmailContent> {
  return message(to, billingNoticeSubject(props), createElement(BillingNoticeEmail, props));
}

/** What a company is told of another price of its plan (Q42.304), ready for `sendEmail`. */
export function priceChangeMessage(
  to: string,
  props: PriceChangeEmailProps,
): Promise<EmailContent> {
  return message(to, priceChangeSubject(props), createElement(PriceChangeEmail, props));
}

/** What an admin has to know of a payment of the tenant's customer, ready for `sendEmail`. */
export function paymentNoticeMessage(
  to: string,
  props: PaymentNoticeEmailProps,
): Promise<EmailContent> {
  return message(to, paymentNoticeSubject(props), createElement(PaymentNoticeEmail, props));
}

/**
 * A notice to platform staff (an alert), ready for `sendEmail` as platform mail; every word but
 * the "or open this link" line is the caller's.
 */
export function platformNoticeMessage(
  to: string,
  props: PlatformNoticeEmailProps,
): Promise<EmailContent> {
  return message(to, platformNoticeSubject(props.title), createElement(PlatformNoticeEmail, props));
}

/** The sign-in code email of a portal, ready for `sendEmail`. */
export function portalCodeMessage(to: string, props: PortalCodeEmailProps): Promise<EmailContent> {
  return message(
    to,
    portalCodeSubject(props.code, props.portalName, props.lang),
    createElement(PortalCodeEmail, props),
  );
}

/** The invitation to a portal, ready for `sendEmail`. */
export function portalInvitationMessage(
  to: string,
  props: PortalInvitationEmailProps,
): Promise<EmailContent> {
  return message(
    to,
    portalInvitationSubject(props.inviter, props.portalName, props.lang),
    createElement(PortalInvitationEmail, props),
  );
}

/** The mail of a shared screen, a link or a copy; the caller attaches the PDF of a copy. */
export function screenShareMessage(
  to: string,
  props: ScreenShareEmailProps,
): Promise<EmailContent> {
  return message(to, screenShareSubject(props), createElement(ScreenShareEmail, props));
}
