// The email that invites a person to a workspace.
import { Button, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface InvitationEmailProps {
  inviter: string;
  organization: string;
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

export function InvitationEmail({
  inviter,
  organization,
  link,
  lang = 'en',
}: InvitationEmailProps) {
  const t = (key: string) => emailText(`invitation.${key}`, lang, { inviter, organization, link });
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

export const invitationSubject = (inviter: string, organization: string, lang = 'en'): string =>
  emailText('invitation.subject', lang, { inviter, organization });
