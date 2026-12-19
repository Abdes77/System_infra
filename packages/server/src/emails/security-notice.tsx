// The security notice a person gets about their own sign-in (docs/design/part-05.md 4.3): one
// template, six texts. A password was set; an authenticator was added, removed, or removed by
// support; a passkey was added or removed. Each says when, and what to do if it was not them.
// The notice box is laid out with logical sides (`start`, `end`), so the direction `rtl`
// mirrors it.
import { Section, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export type SecurityNoticeKind =
  | 'password-set'
  | 'authenticator-added'
  | 'authenticator-removed'
  | 'authenticator-removed-by-support'
  | 'passkey-added'
  | 'passkey-removed';

/** The six kinds, in the order of the catalog. */
export const SECURITY_NOTICE_KINDS: readonly SecurityNoticeKind[] = [
  'password-set',
  'authenticator-added',
  'authenticator-removed',
  'authenticator-removed-by-support',
  'passkey-added',
  'passkey-removed',
];

export interface SecurityNoticeEmailProps {
  notice: SecurityNoticeKind;
  /** When it happened. */
  at: Date;
  lang?: string;
  dir?: 'ltr' | 'rtl';
}

interface NoticeTexts {
  subject: string;
  preview: string;
  heading: string;
  intro: string;
}

/** `2026-12-08 14:30 UTC`: times are UTC everywhere. */
const utcText = (at: Date): string => `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** The texts of one kind; the catalog keys are written out for the key check. */
function textsOf(notice: SecurityNoticeKind, lang: string, at: Date): NoticeTexts {
  const v = { at: utcText(at) };
  switch (notice) {
    case 'password-set':
      return {
        subject: emailText('securityNotice.passwordSet.subject', lang, v),
        preview: emailText('securityNotice.passwordSet.preview', lang, v),
        heading: emailText('securityNotice.passwordSet.heading', lang, v),
        intro: emailText('securityNotice.passwordSet.intro', lang, v),
      };
    case 'authenticator-added':
      return {
        subject: emailText('securityNotice.authenticatorAdded.subject', lang, v),
        preview: emailText('securityNotice.authenticatorAdded.preview', lang, v),
        heading: emailText('securityNotice.authenticatorAdded.heading', lang, v),
        intro: emailText('securityNotice.authenticatorAdded.intro', lang, v),
      };
    case 'authenticator-removed':
      return {
        subject: emailText('securityNotice.authenticatorRemoved.subject', lang, v),
        preview: emailText('securityNotice.authenticatorRemoved.preview', lang, v),
        heading: emailText('securityNotice.authenticatorRemoved.heading', lang, v),
        intro: emailText('securityNotice.authenticatorRemoved.intro', lang, v),
      };
    case 'authenticator-removed-by-support':
      return {
        subject: emailText('securityNotice.authenticatorRemovedBySupport.subject', lang, v),
        preview: emailText('securityNotice.authenticatorRemovedBySupport.preview', lang, v),
        heading: emailText('securityNotice.authenticatorRemovedBySupport.heading', lang, v),
        intro: emailText('securityNotice.authenticatorRemovedBySupport.intro', lang, v),
      };
    case 'passkey-added':
      return {
        subject: emailText('securityNotice.passkeyAdded.subject', lang, v),
        preview: emailText('securityNotice.passkeyAdded.preview', lang, v),
        heading: emailText('securityNotice.passkeyAdded.heading', lang, v),
        intro: emailText('securityNotice.passkeyAdded.intro', lang, v),
      };
    case 'passkey-removed':
      return {
        subject: emailText('securityNotice.passkeyRemoved.subject', lang, v),
        preview: emailText('securityNotice.passkeyRemoved.preview', lang, v),
        heading: emailText('securityNotice.passkeyRemoved.heading', lang, v),
        intro: emailText('securityNotice.passkeyRemoved.intro', lang, v),
      };
  }
}

/** The box that holds what happened: a bar on the start side, padding on both sides. */
const noticeBox = {
  borderInlineStart: '4px solid #d97706',
  paddingInlineStart: '12px',
  paddingInlineEnd: '12px',
  textAlign: 'start' as const,
};

export function SecurityNoticeEmail({
  notice,
  at,
  lang = 'en',
  dir = 'ltr',
}: SecurityNoticeEmailProps) {
  const texts = textsOf(notice, lang, at);
  return (
    <EmailLayout lang={lang} dir={dir} preview={texts.preview} heading={texts.heading}>
      <Section style={noticeBox}>
        <Text style={textStyle}>{texts.intro}</Text>
      </Section>
      <Text style={textStyle}>{emailText('securityNotice.notYou', lang)}</Text>
      <Text style={mutedStyle}>{emailText('securityNotice.reason', lang)}</Text>
    </EmailLayout>
  );
}

export const securityNoticeSubject = (props: SecurityNoticeEmailProps): string =>
  textsOf(props.notice, props.lang ?? 'en', props.at).subject;
