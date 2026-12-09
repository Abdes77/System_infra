// The three emails about a custom domain that tell a tenant's admins what the clock rules did
// (docs/design/part-01.md 2.7, item 1.10): the request expired, the domain fails its check, the
// domain was disconnected. Each names the hostname and says what to do.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export type DomainNoticeKind = 'expired' | 'failing' | 'deactivated';

export interface DomainNoticeEmailProps {
  kind: DomainNoticeKind;
  hostname: string;
  /** `failing`: when the domain is disconnected if the check keeps failing. */
  deactivatesAt?: Date | undefined;
  lang?: string;
}

/** `2026-12-08 14:30 UTC`: times are UTC everywhere. */
const utcText = (at: Date): string => `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

function values(props: DomainNoticeEmailProps) {
  return {
    hostname: props.hostname,
    deadline: props.deactivatesAt ? utcText(props.deactivatesAt) : '',
  };
}

/** The text of a part of the email of `kind`; the catalog keys are written out for the key check. */
function textOf(props: DomainNoticeEmailProps, part: 'preview' | 'heading' | 'intro' | 'action') {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'expired':
      return emailText(`domainExpired.${part}`, lang, v);
    case 'failing':
      return emailText(`domainFailing.${part}`, lang, v);
    case 'deactivated':
      return emailText(`domainDeactivated.${part}`, lang, v);
  }
}

export function DomainNoticeEmail(props: DomainNoticeEmailProps) {
  const lang = props.lang ?? 'en';
  function t(part: 'preview' | 'heading' | 'intro' | 'action'): string {
    return textOf(props, part);
  }
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={textStyle}>{t('action')}</Text>
      <Text style={mutedStyle}>{emailText('domainNotice.note', lang, values(props))}</Text>
    </EmailLayout>
  );
}

export function domainNoticeSubject(props: DomainNoticeEmailProps): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  if (props.kind === 'expired') return emailText('domainExpired.subject', lang, v);
  if (props.kind === 'failing') return emailText('domainFailing.subject', lang, v);
  return emailText('domainDeactivated.subject', lang, v);
}
