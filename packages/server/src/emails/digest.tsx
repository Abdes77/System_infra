// The daily summary of a user's notifications (docs/design/part-07.md 2.11 and 4.1). Each item is
// a title built for the recipient (`renderMany`, under their record store and in their language),
// so it holds only what the recipient may read, linked to the notification in the inbox; what is
// beyond the listed items is counted as "and n more". Every other text comes from emailText().
import { Button, Link, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface DigestEmailItem {
  /** The rendered title of one notification. */
  title: string;
  /** `https://<tenant host>/inbox?n=<id>`. */
  link: string;
}

export interface DigestEmailProps {
  /** The listed notifications, newest first. */
  items: DigestEmailItem[];
  /** How many notifications of the summary are not listed. */
  more: number;
  /** `https://<tenant host>/inbox`. */
  inboxLink: string;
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
const item = { ...textStyle, margin: '4px 0' };

/** How many notifications the summary covers: the listed ones and the rest. */
const totalOf = (props: Pick<DigestEmailProps, 'items' | 'more'>): number =>
  props.items.length + Math.max(0, props.more);

export function DigestEmail({
  items,
  more,
  inboxLink,
  settingsLink,
  lang = 'en',
  dir = 'ltr',
}: DigestEmailProps) {
  const count = totalOf({ items, more });
  // The notifications not listed; 0 hides the line.
  const rest = Math.max(0, more);
  const t = (key: string) => emailText(`digest.${key}`, lang, { count });
  return (
    <EmailLayout lang={lang} dir={dir} preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      {items.map((entry) => (
        <Text key={entry.link} style={item}>
          <Link href={entry.link}>{entry.title}</Link>
        </Text>
      ))}
      {rest ? (
        <Text style={item}>
          <Link href={inboxLink}>{emailText('digest.more', lang, { count: rest })}</Link>
        </Text>
      ) : null}
      <Button href={inboxLink} style={button}>
        {t('button')}
      </Button>
      <Text style={mutedStyle}>
        {t('reason')} <Link href={settingsLink}>{t('settings')}</Link>
      </Text>
    </EmailLayout>
  );
}

/** The subject: the number of notifications the summary covers. */
export const digestSubject = (props: Pick<DigestEmailProps, 'items' | 'more' | 'lang'>): string =>
  emailText('digest.subject', props.lang ?? 'en', { count: totalOf(props) });
