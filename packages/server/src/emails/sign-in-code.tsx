// The email with a six-digit sign-in code.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface SignInCodeEmailProps {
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

export function SignInCodeEmail({ code, minutes, lang = 'en' }: SignInCodeEmailProps) {
  const t = (key: string) => emailText(`signInCode.${key}`, lang, { code, minutes });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={codeStyle}>{code}</Text>
      <Text style={mutedStyle}>{t('ignore')}</Text>
    </EmailLayout>
  );
}

export const signInCodeSubject = (code: string, lang = 'en'): string =>
  emailText('signInCode.subject', lang, { code });
