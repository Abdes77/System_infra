// The product's emails: React Email templates whose texts come from emailText().
import { createElement, type ReactElement } from 'react';
import { render, toPlainText } from 'react-email';
import type { EmailMessage } from '../adapters/email.ts';
import { DigestEmail, type DigestEmailProps, digestSubject } from './digest.tsx';
import { InvitationEmail, type InvitationEmailProps, invitationSubject } from './invitation.tsx';
import {
  NotificationEmail,
  type NotificationEmailProps,
  notificationSubject,
} from './notification.tsx';
import { SignInCodeEmail, type SignInCodeEmailProps, signInCodeSubject } from './sign-in-code.tsx';

export { serviceCreditText } from './service-credit.tsx';
export { emailText } from './text.ts';
export type {
  DigestEmailProps,
  InvitationEmailProps,
  NotificationEmailProps,
  SignInCodeEmailProps,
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

/** The email of one notification, ready for `sendEmail`; its subject is the rendered title. */
export function notificationMessage(
  to: string,
  props: NotificationEmailProps,
): Promise<EmailMessage> {
  return message(to, notificationSubject(props.title), createElement(NotificationEmail, props));
}

/** The daily summary of a user's notifications, ready for `sendEmail`. */
export function digestMessage(to: string, props: DigestEmailProps): Promise<EmailMessage> {
  return message(to, digestSubject(props), createElement(DigestEmail, props));
}
