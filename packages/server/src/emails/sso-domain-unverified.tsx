// The notice that a verified company sign-on domain lost its verification (design part 12, 2.17):
// the DNS record `_vanyre-verify.<domain>` was not found for seven days, so the domain no longer
// counts for company sign-on until the record is back and the domain is checked again.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface SsoDomainUnverifiedEmailProps {
  /** The tenant's name. */
  tenant: string;
  /** The domain that is no longer verified. */
  domain: string;
  /** The name of the DNS record that was not found. */
  record: string;
  lang?: string;
}

export function SsoDomainUnverifiedEmail({
  tenant,
  domain,
  record,
  lang = 'en',
}: SsoDomainUnverifiedEmailProps) {
  const t = (key: string) =>
    emailText(`ssoDomainUnverified.${key}`, lang, { tenant, domain, record });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={textStyle}>{t('effect')}</Text>
      <Text style={mutedStyle}>{t('action')}</Text>
    </EmailLayout>
  );
}

export const ssoDomainUnverifiedSubject = (domain: string, lang = 'en'): string =>
  emailText('ssoDomainUnverified.subject', lang, { domain });
