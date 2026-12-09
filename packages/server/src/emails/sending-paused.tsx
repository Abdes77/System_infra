// The alert that a tenant's mail to outside addresses was paused (design part 9, 2.31): too
// many of its messages of the last 7 days bounced or drew complaints. Mail to members goes on.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface SendingPausedEmailProps {
  /** The tenant's name. */
  tenant: string;
  /** Why the tenant was paused. */
  reason: 'bounce_rate' | 'complaint_rate';
  lang?: string;
}

export function SendingPausedEmail({ tenant, reason, lang = 'en' }: SendingPausedEmailProps) {
  const t = (key: string) => emailText(`sendingPaused.${key}`, lang, { tenant });
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>
        {reason === 'bounce_rate' ? t('bounceRate') : t('complaintRate')}
      </Text>
      <Text style={textStyle}>{t('members')}</Text>
      <Text style={mutedStyle}>{t('resume')}</Text>
    </EmailLayout>
  );
}

export const sendingPausedSubject = (tenant: string, lang = 'en'): string =>
  emailText('sendingPaused.subject', lang, { tenant });
