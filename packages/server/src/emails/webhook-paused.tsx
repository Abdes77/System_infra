// The alert that the platform paused a webhook (design part 9, 2.19): which endpoint, why, and
// what to do. It carries no link (there is no page for webhooks yet), and of the address only the
// host: a receiver may keep a token in the path.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface WebhookPausedEmailProps {
  /** The tenant's name. */
  tenant: string;
  /** The endpoint's name. */
  endpoint: string;
  /** The host of its address. */
  host: string;
  /** Why the endpoint was paused. */
  reason: 'failing' | 'role_gone';
  lang?: string;
}

export function WebhookPausedEmail({
  tenant,
  endpoint,
  host,
  reason,
  lang = 'en',
}: WebhookPausedEmailProps) {
  const t = (key: string) => emailText(`webhookPaused.${key}`, lang, { tenant, endpoint, host });
  const failing = reason === 'failing';
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={textStyle}>{failing ? t('failing') : t('roleGone')}</Text>
      <Text style={mutedStyle}>{failing ? t('failingAction') : t('roleGoneAction')}</Text>
    </EmailLayout>
  );
}

export const webhookPausedSubject = (tenant: string, lang = 'en'): string =>
  emailText('webhookPaused.subject', lang, { tenant });
