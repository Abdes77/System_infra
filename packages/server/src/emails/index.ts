// The product's emails: React Email templates whose texts come from emailText().
import { createElement, type ReactElement } from 'react';
import { render, toPlainText } from 'react-email';
import type { EmailContent } from '../adapters/email.ts';
import { InvitationEmail, type InvitationEmailProps, invitationSubject } from './invitation.tsx';
import { SignInCodeEmail, type SignInCodeEmailProps, signInCodeSubject } from './sign-in-code.tsx';

export { emailText } from './text.ts';
export type { InvitationEmailProps, SignInCodeEmailProps };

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

/** The invitation email, ready for `sendEmail`. */
export function invitationMessage(to: string, props: InvitationEmailProps): Promise<EmailContent> {
  return message(
    to,
    invitationSubject(props.inviter, props.organization, props.lang),
    createElement(InvitationEmail, props),
  );
}
