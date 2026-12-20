// The email of one notification (docs/design/part-07.md 2.11 and 4.1). The title and the body
// were built for the recipient (`renderNotification`, under their record store and in their
// language), so they hold only what the recipient may read; the rest of the text comes from
// emailText(). A button opens the notification in the inbox; the footer links to the settings.
import { Button, Link, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface NotificationEmailProps {
  /** The rendered title: the subject and the heading. */
  title: string;
  /** The rendered body, or null. */
  body: string | null;
  /** `https://<tenant host>/inbox?n=<id>`. */
  link: string;
  /** `https://<tenant host>/settings/notifications`. */
  settingsLink: string;
  lang?: string;
  dir?: 'ltr' | 'rtl';
}

const button = {
  backgroundColor: '#111827',
  borderRadius: '6px',
  color: '#ffffff',
  display: 'inline-block',
  fontSize: '15px',
  margin: '16px 0',
  padding: '12px 20px',
  textDecoration: 'none',
};

export function NotificationEmail({
  title,
  body,
  link,
  settingsLink,
  lang = 'en',
  dir = 'ltr',
}: NotificationEmailProps) {
  const t = (key: string) => emailText(`notification.${key}`, lang, { link });
  return (
    <EmailLayout lang={lang} dir={dir} preview={title} heading={title}>
      {body ? <Text style={textStyle}>{body}</Text> : null}
      <Button href={link} style={button}>
        {t('button')}
      </Button>
      <Text style={mutedStyle}>{t('linkHint')}</Text>
      <Text style={mutedStyle}>
        {t('reason')} <Link href={settingsLink}>{t('settings')}</Link>
      </Text>
    </EmailLayout>
  );
}

/** The subject: the rendered title on one line. */
export const notificationSubject = (title: string): string => title.replace(/[\r\n]+/g, ' ').trim();
