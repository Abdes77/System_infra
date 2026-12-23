// The email that announces a move of the workspace's data to its admins (docs/design/part-30.md
// 2.22): planned maintenance, when the read-only window starts (UTC) and how long it is expected
// to last. No link, no id and no reason of staff.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export interface HostingMoveNoticeEmailProps {
  workspace: string;
  windowAt: Date;
  /** Null when the length is not known. */
  expectedMinutes: number | null;
  lang?: string;
}

/** `2026-12-22 21:00 UTC`: times are UTC everywhere. */
const utcText = (at: Date): string => `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const values = (props: HostingMoveNoticeEmailProps) => ({
  workspace: props.workspace,
  at: utcText(props.windowAt),
  minutes: props.expectedMinutes ?? '',
});

function durationOf(props: HostingMoveNoticeEmailProps): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  if (props.expectedMinutes === null) return emailText('hostingMove.durationUnknown', lang, v);
  if (props.expectedMinutes === 1) return emailText('hostingMove.durationOne', lang, v);
  return emailText('hostingMove.duration', lang, v);
}

export function HostingMoveNoticeEmail(props: HostingMoveNoticeEmailProps) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  return (
    <EmailLayout
      lang={lang}
      dir="ltr"
      preview={emailText('hostingMove.preview', lang, v)}
      heading={emailText('hostingMove.heading', lang, v)}
    >
      <Text style={textStyle}>{emailText('hostingMove.intro', lang, v)}</Text>
      <Text style={textStyle}>{durationOf(props)}</Text>
      <Text style={textStyle}>{emailText('hostingMove.meanwhile', lang, v)}</Text>
      <Text style={mutedStyle}>{emailText('hostingMove.note', lang, v)}</Text>
    </EmailLayout>
  );
}

export function hostingMoveNoticeSubject(props: HostingMoveNoticeEmailProps): string {
  return emailText('hostingMove.subject', props.lang ?? 'en', values(props));
}
