// The test message of the email settings (design part 9, 4.4): an administrator sends it to their
// own address to see how the workspace's mail arrives, from which sender and with which reply
// address.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface TestEmailProps {
  /** The tenant's name. */
  tenant: string;
  lang?: string;
}

export function TestEmail({ tenant, lang = 'en' }: TestEmailProps) {
  const t = (key: string) => emailText(`testMessage.${key}`, lang, { tenant });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={mutedStyle}>{t('note')}</Text>
    </EmailLayout>
  );
}

export const testSubject = (tenant: string, lang = 'en'): string =>
  emailText('testMessage.subject', lang, { tenant });
