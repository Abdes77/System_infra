// The email that invites a person to a portal.
import { Button, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface PortalInvitationEmailProps {
  inviter: string;
  portalName: string;
  link: string;
  lang?: string;
}

const button = {
  backgroundColor: '#111827',
  borderRadius: '6px',
  color: '#ffffff',
  display: 'inline-block',
  fontSize: '15px',
  margin: '16px 0',
  padding: '12px 20px',
  textDecoration: 'none',
};

export function PortalInvitationEmail({
  inviter,
  portalName,
  link,
  lang = 'en',
}: PortalInvitationEmailProps) {
  const t = (key: string) =>
    emailText(`portalInvitation.${key}`, lang, { inviter, portal: portalName, link });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Button href={link} style={button}>
        {t('button')}
      </Button>
      <Text style={mutedStyle}>{t('linkHint')}</Text>
      <Text style={mutedStyle}>{t('ignore')}</Text>
    </EmailLayout>
  );
}

export const portalInvitationSubject = (inviter: string, portalName: string, lang = 'en'): string =>
  emailText('portalInvitation.subject', lang, { inviter, portal: portalName });
