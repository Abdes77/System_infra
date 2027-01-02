// The platform's own billing reminder mails (docs/design/part-06.md 4.3 "Background", Q6.43,
// Q6.44): an overdue payment, a trial that ends soon (`trial_ending` without a card, `trial_card` with
// one that is charged then, `trial_cancelled` with one that is not), the entry into `restricted`,
// `shut` and `closed`, and the end of a cancelled subscription (autobuild/SPEC.md D10): `ending` until when
// the workspace can be used, `ending_open` until when it stays open though the subscription is over, `ended`
// that access ended. Sent by the job `billing.notice` to the person responsible for payment or the admins.
// Texts come from the catalog namespace `billingMail`. No price, amount or card data is in them.
// The link leads to the billing page on the workspace's host; a closed workspace, or one without
// a host that resolves to it, gets the mail without a link and a text that says so.
import { Button, Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export type BillingNoticeMailKind =
  | 'payment_failed'
  | 'trial_ending'
  | 'trial_card'
  | 'trial_cancelled'
  | 'restricted'
  | 'shut'
  | 'closed'
  | 'ending'
  | 'ending_open'
  | 'ended';

export interface BillingNoticeEmailProps {
  kind: BillingNoticeMailKind;
  /** The workspace's name. */
  workspace: string;
  /** The billing page on the workspace's host; null when the mail goes without a link. */
  link: string | null;
  /**
   * The date the text names: `payment_failed` when the workspace becomes read-only,
   * the three of a trial when it ends, `restricted` when it can no longer be used, `ending` and
   * `ending_open` the day access stops, `ended` the day it stopped. Absent: the sentence with the
   * date is left out.
   */
  date?: Date | null | undefined;
  /** `trial_cancelled`, `ending` and `ended`: the day the data is kept until; absent: not said. */
  keepUntil?: Date | null | undefined;
  /**
   * `payment_failed`, `restricted` and `shut` of a subscription that is over: the days paying opens the
   * workspace for; absent: not said.
   */
  payOpensDays?: number | null | undefined;
  /**
   * `trial_ending`, `restricted`, `ending`, `ending_open` and `ended`: the title of the offer the workspace can go on
   * with; absent: not said.
   */
  nextOffer?: string | null | undefined;
  /** The day that offer can be taken from; absent: now. */
  nextOfferFrom?: Date | null | undefined;
  lang?: string;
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
      return emailText(`billingMail.payment_failed.${part}`, lang, v);
    case 'trial_ending':
      return emailText(`billingMail.trial_ending.${part}`, lang, v);
    case 'trial_card':
      return emailText(`billingMail.trial_card.${part}`, lang, v);
    case 'trial_cancelled':
      return emailText(`billingMail.trial_cancelled.${part}`, lang, v);
    case 'restricted':
      return emailText(`billingMail.restricted.${part}`, lang, v);
    case 'shut':
      return emailText(`billingMail.shut.${part}`, lang, v);
    case 'closed':
      return emailText(`billingMail.closed.${part}`, lang, v);
    case 'ending':
      return emailText(`billingMail.ending.${part}`, lang, v);
    case 'ending_open':
      return emailText(`billingMail.ending_open.${part}`, lang, v);
    case 'ended':
      return emailText(`billingMail.ended.${part}`, lang, v);
  }
}

/**
 * The sentence with the date: every kind but `shut` and `closed` has one; it is left out without a
 * date. The catalog keys are written out for the key check.
 */
function deadlineOf(props: BillingNoticeEmailProps): string | null {
  if (!props.date) return null;
  const lang = props.lang ?? 'en';
  const v = values(props);
  if (props.kind === 'payment_failed') {
    return emailText('billingMail.payment_failed.deadline', lang, v);
  }
  if (props.kind === 'trial_ending') return emailText('billingMail.trial_ending.deadline', lang, v);
  if (props.kind === 'trial_card') return emailText('billingMail.trial_card.deadline', lang, v);
  if (props.kind === 'trial_cancelled') {
    return emailText('billingMail.trial_cancelled.deadline', lang, v);
  }
  if (props.kind === 'restricted') return emailText('billingMail.restricted.deadline', lang, v);
  if (props.kind === 'ending') return emailText('billingMail.ending.deadline', lang, v);
  if (props.kind === 'ending_open') return emailText('billingMail.ending_open.deadline', lang, v);
  if (props.kind === 'ended') return emailText('billingMail.ended.deadline', lang, v);
  return null;
}

/** How long the data is kept, of the kinds that say it. */
function keptOf(props: BillingNoticeEmailProps): string | null {
  const says =
    props.kind === 'trial_cancelled' || props.kind === 'ending' || props.kind === 'ended';
  if (!says || !props.keepUntil) return null;
  return emailText('billingMail.kept', props.lang ?? 'en', { keep: dayText(props.keepUntil) });
}

/**
 * What follows the action: the offer that can be taken instead of a plan; of a debt after the end, what paying
 * does; of a cancelled trial, the way back.
 */
function afterActionOf(props: BillingNoticeEmailProps): string | null {
  const lang = props.lang ?? 'en';
  const namesOffer =
    props.kind === 'trial_ending' ||
    props.kind === 'restricted' ||
    props.kind === 'ending' ||
    props.kind === 'ending_open' ||
    props.kind === 'ended';
  if (namesOffer && props.nextOffer) {
    const offer = props.nextOffer;
    return props.nextOfferFrom
      ? emailText('billingMail.nextOfferFrom', lang, { offer, from: dayText(props.nextOfferFrom) })
      : emailText('billingMail.nextOffer', lang, { offer });
  }
  if (props.kind === 'trial_cancelled') {
    return emailText('billingMail.trial_cancelled.takeBack', lang, values(props));
  }
  const debt =
    props.kind === 'payment_failed' || props.kind === 'restricted' || props.kind === 'shut';
  if (!debt || !props.payOpensDays) return null;
  return emailText('billingMail.payOpens', lang, { days: props.payOpensDays });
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
  const kept = keptOf(props);
  const afterAction = afterActionOf(props);
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      {deadline ? <Text style={textStyle}>{deadline}</Text> : null}
      {kept ? <Text style={textStyle}>{kept}</Text> : null}
      <Text style={textStyle}>{t('action')}</Text>
      {afterAction ? <Text style={textStyle}>{afterAction}</Text> : null}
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
      return emailText('billingMail.payment_failed.subject', lang, v);
    case 'trial_ending':
      return emailText('billingMail.trial_ending.subject', lang, v);
    case 'trial_card':
      return emailText('billingMail.trial_card.subject', lang, v);
    case 'trial_cancelled':
      return emailText('billingMail.trial_cancelled.subject', lang, v);
    case 'restricted':
      return emailText('billingMail.restricted.subject', lang, v);
    case 'shut':
      return emailText('billingMail.shut.subject', lang, v);
    case 'closed':
      return emailText('billingMail.closed.subject', lang, v);
    case 'ending':
      return emailText('billingMail.ending.subject', lang, v);
    case 'ending_open':
      return emailText('billingMail.ending_open.subject', lang, v);
    case 'ended':
      return emailText('billingMail.ended.subject', lang, v);
  }
}
