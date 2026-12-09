// The email that tells a tenant's admins a staff member signed in as one of their users. It names
// the staff member (display name only), the user and the time; never the staff member's email
// address or the reason.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface StaffAccessEmailProps {
  staffName: string;
  userName: string;
  /** The user's email address; empty when the user has none on record. */
  userEmail: string;
  startedAt: Date;
  expiresAt: Date;
  lang?: string;
}

/** `2026-12-08 14:30 UTC`: times are UTC everywhere. */
export const utcText = (at: Date): string =>
  `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const userLabel = (name: string, email: string): string =>
  name && email && name !== email ? `${name} (${email})` : name || email;

function values(props: StaffAccessEmailProps) {
  return {
    staff: props.staffName,
    user: userLabel(props.userName, props.userEmail),
    start: utcText(props.startedAt),
    end: utcText(props.expiresAt),
  };
}

export function StaffAccessEmail(props: StaffAccessEmailProps) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  const t = (key: string) => emailText(`staffAccess.${key}`, lang, v);
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      <Text style={textStyle}>{t('window')}</Text>
      <Text style={mutedStyle}>{t('note')}</Text>
    </EmailLayout>
  );
}

export const staffAccessSubject = (props: StaffAccessEmailProps): string =>
  emailText('staffAccess.subject', props.lang ?? 'en', values(props));
