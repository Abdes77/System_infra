// The email with the six-digit code that sets a password (docs/design/part-05.md 2.12). It says
// that setting a password ends every session of the person.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface PasswordCodeEmailProps {
  code: string;
  minutes: number;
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

export function PasswordCodeEmail({ code, minutes, lang = 'en' }: PasswordCodeEmailProps) {
  const t = (key: string) => emailText(`passwordCode.${key}`, lang, { code, minutes });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={codeStyle}>{code}</Text>
      <Text style={textStyle}>{t('sessions')}</Text>
      <Text style={mutedStyle}>{t('ignore')}</Text>
    </EmailLayout>
  );
}

export const passwordCodeSubject = (code: string, lang = 'en'): string =>
  emailText('passwordCode.subject', lang, { code });
