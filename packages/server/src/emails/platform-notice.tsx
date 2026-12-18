// A generic notice to platform staff (docs/design/part-11.md 2.21: the alert email). The caller
// passes every word of the notice (title, body, link label, footer reason), already resolved from
// its own catalog; this template holds only its layout and the "or open this link" line, from
// emailText(). It is platform mail: never sent for a tenant.
import { Button, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface PlatformNoticeEmailProps {
  /** The subject and the heading. */
  title: string;
  /** The body: what happened and what to do. */
  body: string;
  /** The page the notice is about, an absolute URL. */
  link: string;
  /** The words of the button. */
  linkLabel: string;
  /** The footer: why the reader gets this email. */
  reason: string;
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

export function PlatformNoticeEmail({
  title,
  body,
  link,
  linkLabel,
  reason,
  lang = 'en',
  dir = 'ltr',
}: PlatformNoticeEmailProps) {
  return (
    <EmailLayout lang={lang} dir={dir} preview={title} heading={title}>
      <Text style={textStyle}>{body}</Text>
      <Button href={link} style={button}>
        {linkLabel}
      </Button>
      <Text style={mutedStyle}>{emailText('platformNotice.linkHint', lang, { link })}</Text>
      <Text style={mutedStyle}>{reason}</Text>
    </EmailLayout>
  );
}

/** The subject: the title on one line. */
export const platformNoticeSubject = (title: string): string =>
  title.replace(/[\r\n]+/g, ' ').trim();
