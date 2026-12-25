// The platform's own billing reminder mails (docs/design/part-06.md 4.3 "Background", Q6.43,
// Q6.44): an overdue payment, a trial that ends soon, and the entry into `restricted`, `shut` and
// `closed`. Sent by the job `billing.notice` to the person responsible for payment or the admins.
// Texts come from the catalog namespace `billingMail`. No price, amount or card data is in them.
// The link leads to the billing page on the workspace's host; a closed workspace, or one without
// a host that resolves to it, gets the mail without a link and a text that says so.
//
// `words` (part 43) lays other texts over the six of the mail's kind (subject, preview, heading,
// intro, deadline, action) and over nothing else: the button, the lines about the link and the
// sentence that says why somebody gets the mail are always the catalog's.
import { Button, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText, type Words } from './text.ts';

export type BillingNoticeMailKind =
  | 'payment_failed'
  | 'trial_ending'
  | 'restricted'
  | 'shut'
  | 'closed';

export interface BillingNoticeEmailProps {
  kind: BillingNoticeMailKind;
  /** The workspace's name. */
  workspace: string;
  /** The billing page on the workspace's host; null when the mail goes without a link. */
  link: string | null;
  /**
   * The date the text names: `payment_failed` when the workspace becomes read-only,
   * `trial_ending` when the trial ends, `restricted` when it can no longer be used. Absent: the
   * sentence with the date is left out.
   */
  date?: Date | null | undefined;
  lang?: string;
  /** Words laid over the catalog (part 43). */
  words?: Words | undefined;
}

/** The parts every kind has; the subject and the sentence with the date are read by kind below. */
type Part = 'preview' | 'heading' | 'intro' | 'action';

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

/** `2026-12-08`: a UTC day, as every time in the product. */
const dayText = (at: Date): string => at.toISOString().slice(0, 10);

interface MailValues {
  [name: string]: string;
  workspace: string;
  date: string;
  link: string;
}

function values(props: BillingNoticeEmailProps): MailValues {
  return {
    workspace: props.workspace,
    date: props.date ? dayText(props.date) : '',
    link: props.link ?? '',
  };
}

/** The text of a part of the mail of `kind`; the catalog keys are written out for the key check. */
function textOf(props: BillingNoticeEmailProps, part: Part): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'payment_failed':
      return emailText(`billingMail.payment_failed.${part}`, lang, v, props.words);
    case 'trial_ending':
      return emailText(`billingMail.trial_ending.${part}`, lang, v, props.words);
    case 'restricted':
      return emailText(`billingMail.restricted.${part}`, lang, v, props.words);
    case 'shut':
      return emailText(`billingMail.shut.${part}`, lang, v, props.words);
    case 'closed':
      return emailText(`billingMail.closed.${part}`, lang, v, props.words);
  }
}

/**
 * The sentence with the date: `payment_failed`, `trial_ending` and `restricted` have one; it is
 * left out without a date. The catalog keys are written out for the key check.
 */
function deadlineOf(props: BillingNoticeEmailProps): string | null {
  if (!props.date) return null;
  const lang = props.lang ?? 'en';
  const v = values(props);
  if (props.kind === 'payment_failed') {
    return emailText('billingMail.payment_failed.deadline', lang, v, props.words);
  }
  if (props.kind === 'trial_ending')
    return emailText('billingMail.trial_ending.deadline', lang, v, props.words);
  if (props.kind === 'restricted')
    return emailText('billingMail.restricted.deadline', lang, v, props.words);
  return null;
}

export function BillingNoticeEmail(props: BillingNoticeEmailProps) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  const t = (part: Part): string => textOf(props, part);
  const common = (key: 'button' | 'linkHint' | 'noLink' | 'closedNoLink' | 'note'): string => {
    switch (key) {
      case 'button':
        return emailText('billingMail.button', lang, v);
      case 'linkHint':
        return emailText('billingMail.linkHint', lang, v);
      case 'noLink':
        return emailText('billingMail.noLink', lang, v);
      case 'closedNoLink':
        return emailText('billingMail.closedNoLink', lang, v);
      case 'note':
        return emailText('billingMail.note', lang, v);
    }
  };
  const withoutLink = props.kind === 'closed' ? common('closedNoLink') : common('noLink');
  const deadline = deadlineOf(props);
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      {deadline ? <Text style={textStyle}>{deadline}</Text> : null}
      <Text style={textStyle}>{t('action')}</Text>
      {props.link ? (
        <Button href={props.link} style={button}>
          {common('button')}
        </Button>
      ) : null}
      <Text style={mutedStyle}>{props.link ? common('linkHint') : withoutLink}</Text>
      <Text style={mutedStyle}>{common('note')}</Text>
    </EmailLayout>
  );
}

export function billingNoticeSubject(props: BillingNoticeEmailProps): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'payment_failed':
      return emailText('billingMail.payment_failed.subject', lang, v, props.words);
    case 'trial_ending':
      return emailText('billingMail.trial_ending.subject', lang, v, props.words);
    case 'restricted':
      return emailText('billingMail.restricted.subject', lang, v, props.words);
    case 'shut':
      return emailText('billingMail.shut.subject', lang, v, props.words);
    case 'closed':
      return emailText('billingMail.closed.subject', lang, v, props.words);
  }
}
