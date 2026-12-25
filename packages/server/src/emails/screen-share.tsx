// The mail of a shared screen (docs/design/part-46.md, track TAS5): one template for a link and
// for a copy whose PDF is attached by the caller. It must not be usable to imitate us: what the
// sender typed is data, and the headline is ours. Sender and workspace are one line each; a typed
// title and the note stand quoted under the sender's name, line by line, so the plain text has `> `
// before every line of them. No link is made of anything typed: the only link target is the address
// of the live screen. A title with a web address is left out of the subject.
import { Button, Text } from 'react-email';
import { hasSomethingToSee, holdsWebAddress, plainLine } from '../share/plain-line.ts';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { shareTitle } from './screen-share-title.tsx';
import { emailText } from './text.ts';

export interface ScreenShareEmailProps {
  kind: 'link' | 'copy';
  sender: string;
  workspace: string;
  title: string;
  note: string | null;
  /** The address of the live screen; null for a copy. */
  link: string | null;
  /** The address belongs to nobody of this workspace. */
  external: boolean;
  /** A copy: parts that are not in it. */
  missing: number;
  lang: string;
  dir: 'ltr' | 'rtl';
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

const quote = {
  borderInlineStart: '3px solid #d1d5db',
  margin: '0 0 16px',
  paddingInlineStart: '12px',
};

// Characters that turn the direction of the text around them, so that it reads as something else.
const BIDI_CONTROLS = /[\u202a-\u202e\u2066-\u2069]/g;
// Whatever a mail program may show as the end of a line.
const LINE_ENDS = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;

const oneLine = (value: string): string => plainLine(value.replace(BIDI_CONTROLS, ''));

/** The lines of the note; none when there is no note or nothing in it can be seen. */
function noteLines(note: string | null): string[] {
  const text = (note ?? '').replace(BIDI_CONTROLS, '').trim();
  if (!hasSomethingToSee(text)) return [];
  return text.split(LINE_ENDS).map((line) => line.replace(/\p{Cc}/gu, ' '));
}

/** The typed one-line texts as the mail uses them. */
function cleaned(props: ScreenShareEmailProps) {
  const title = shareTitle(oneLine(props.title), props.lang);
  return {
    sender: oneLine(props.sender),
    workspace: oneLine(props.workspace),
    title,
    // The catalog's own title is not something the sender typed.
    typed: title !== emailText('sharedScreen.defaultTitle', props.lang),
  };
}

/** What the sender typed, under a sentence of ours that says whose it is. */
function Quoted({ intro, lines }: { intro: string; lines: string[] }) {
  return (
    <>
      <Text style={textStyle}>{intro}</Text>
      <blockquote style={quote}>
        {lines.map((line, i) => (
          <Text key={i} style={textStyle}>
            {line}
          </Text>
        ))}
      </blockquote>
    </>
  );
}

export function ScreenShareEmail(props: ScreenShareEmailProps) {
  const { kind, external, missing, lang, dir } = props;
  const { sender, workspace, title, typed } = cleaned(props);
  const link = kind === 'link' ? props.link : null;
  const lines = noteLines(props.note);
  // One pass over the catalog text: `{{link}}` typed by the sender stays those letters.
  const values = { sender, workspace, link: link ?? '', count: missing };
  const t = (key: string) => emailText(`sharedScreen.${key}`, lang, values);
  return (
    <EmailLayout lang={lang} dir={dir} preview={t('from')} heading={t('heading')}>
      <Text style={textStyle}>{t('from')}</Text>
      {typed ? <Quoted intro={t('titled')} lines={[title]} /> : null}
      {lines.length >= 1 ? <Quoted intro={t('wrote')} lines={lines} /> : null}
      {link ? (
        <>
          <Button href={link} style={button}>
            {t('button')}
          </Button>
          <Text style={mutedStyle}>{t('linkHint')}</Text>
          <Text style={textStyle}>{t('access')}</Text>
          {external ? <Text style={textStyle}>{t('external')}</Text> : null}
        </>
      ) : null}
      {kind === 'copy' ? <Text style={textStyle}>{t('copy')}</Text> : null}
      {kind === 'copy' && missing >= 1 ? (
        <Text style={textStyle}>{missing === 1 ? t('missingOne') : t('missingOther')}</Text>
      ) : null}
      <Text style={mutedStyle}>{t('reason')}</Text>
    </EmailLayout>
  );
}

export function screenShareSubject(props: ScreenShareEmailProps): string {
  const { sender, title } = cleaned(props);
  const shown = holdsWebAddress(title) ? emailText('sharedScreen.defaultTitle', props.lang) : title;
  return emailText('sharedScreen.subject', props.lang, { sender, title: shown });
}
