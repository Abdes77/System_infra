// The email with the six-digit code that links a tenant's single sign-on to a person who already has
// an account (docs/design/part-12.md 2.17 rule 3). It says what entering the code does.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface SsoLinkCodeEmailProps {
  code: string;
  minutes: number;
  /** The tenant's name. */
  tenant: string;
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

export function SsoLinkCodeEmail({ code, minutes, tenant, lang = 'en' }: SsoLinkCodeEmailProps) {
  const t = (key: string) => emailText(`ssoLinkCode.${key}`, lang, { code, minutes, tenant });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={codeStyle}>{code}</Text>
      <Text style={textStyle}>{t('effect')}</Text>
      <Text style={mutedStyle}>{t('ignore')}</Text>
    </EmailLayout>
  );
}

export const ssoLinkCodeSubject = (code: string, lang = 'en'): string =>
  emailText('ssoLinkCode.subject', lang, { code });
