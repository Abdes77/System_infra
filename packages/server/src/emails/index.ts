// The product's emails: React Email templates whose texts come from emailText().
import { createElement, type ReactElement } from 'react';
import { render, toPlainText } from 'react-email';
import type { EmailMessage } from '../adapters/email.ts';
import { InvitationEmail, type InvitationEmailProps, invitationSubject } from './invitation.tsx';
import { SignInCodeEmail, type SignInCodeEmailProps, signInCodeSubject } from './sign-in-code.tsx';
import {
  StaffAccessEmail,
  type StaffAccessEmailProps,
  staffAccessSubject,
} from './staff-access.tsx';

export { emailText } from './text.ts';
export type { InvitationEmailProps, SignInCodeEmailProps, StaffAccessEmailProps };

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
