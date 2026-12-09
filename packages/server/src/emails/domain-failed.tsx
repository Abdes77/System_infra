// The alert that a verified sending domain no longer verifies (design part 9, 2.28): the
// provider no longer finds its DNS records, so the workspace's mail goes from the fallback
// address until the records are put right and the domain is checked again.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface DomainFailedEmailProps {
  /** The tenant's name. */
  tenant: string;
  /** The sending domain that failed its re-check. */
  domain: string;
  lang?: string;
}

export function DomainFailedEmail({ tenant, domain, lang = 'en' }: DomainFailedEmailProps) {
  const t = (key: string) => emailText(`domainFailed.${key}`, lang, { tenant, domain });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={textStyle}>{t('fallback')}</Text>
      <Text style={mutedStyle}>{t('action')}</Text>
    </EmailLayout>
  );
}

export const domainFailedSubject = (domain: string, lang = 'en'): string =>
  emailText('domainFailed.subject', lang, { domain });
