// The product's emails: React Email templates whose texts come from emailText().
import { createElement, type ReactElement } from 'react';
import { render, toPlainText } from 'react-email';
import type { EmailMessage } from '../adapters/email.ts';
import {
  DomainNoticeEmail,
  type DomainNoticeEmailProps,
  type DomainNoticeKind,
  domainNoticeSubject,
} from './domain-notice.tsx';
import { InvitationEmail, type InvitationEmailProps, invitationSubject } from './invitation.tsx';
import { SignInCodeEmail, type SignInCodeEmailProps, signInCodeSubject } from './sign-in-code.tsx';
import {
  StaffAccessEmail,
  type StaffAccessEmailProps,
  staffAccessSubject,
} from './staff-access.tsx';

export { serviceCreditText } from './service-credit.tsx';
export { emailText } from './text.ts';
export type {
  DomainNoticeEmailProps,
  DomainNoticeKind,
  InvitationEmailProps,
  SignInCodeEmailProps,
  StaffAccessEmailProps,
};

async function message(to: string, subject: string, element: ReactElement) {
  const html = await render(element);
  return { to, subject, html, text: toPlainText(html) };
}

/** The sign-in code email, ready for `sendEmail`. */
export function signInCodeMessage(to: string, props: SignInCodeEmailProps): Promise<EmailMessage> {
  return message(
    to,
    signInCodeSubject(props.code, props.lang),
    createElement(SignInCodeEmail, props),
  );
}

/** The invitation email, ready for `sendEmail`. */
export function invitationMessage(to: string, props: InvitationEmailProps): Promise<EmailMessage> {
  return message(
    to,
    invitationSubject(props.inviter, props.organization, props.lang),
    createElement(InvitationEmail, props),
  );
}

/** The staff-access email (a staff member signed in as a user), ready for `sendEmail`. */
export function staffAccessMessage(
  to: string,
  props: StaffAccessEmailProps,
): Promise<EmailMessage> {
  return message(to, staffAccessSubject(props), createElement(StaffAccessEmail, props));
}

/** The email about a custom domain (expired, failing, disconnected), ready for `sendEmail`. */
export function domainNoticeMessage(
  to: string,
  props: DomainNoticeEmailProps,
): Promise<EmailMessage> {
  return message(to, domainNoticeSubject(props), createElement(DomainNoticeEmail, props));
}
