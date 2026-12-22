// The email with the six-digit code that signs a person in to a portal.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface PortalCodeEmailProps {
  code: string;
  minutes: number;
  portalName: string;
  lang?: string;
}

const codeStyle = {
  color: '#111827',
  fontFamily: 'Menlo, Consolas, monospace',
  fontSize: '32px',
  fontWeight: 700,
  letterSpacing: '6px',
  margin: '24px 0',
};

export function PortalCodeEmail({ code, minutes, portalName, lang = 'en' }: PortalCodeEmailProps) {
  const t = (key: string) =>
    emailText(`portalCode.${key}`, lang, { code, minutes, portal: portalName });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={codeStyle}>{code}</Text>
      <Text style={mutedStyle}>{t('ignore')}</Text>
    </EmailLayout>
  );
}

export const portalCodeSubject = (code: string, portalName: string, lang = 'en'): string =>
  emailText('portalCode.subject', lang, { code, portal: portalName });
