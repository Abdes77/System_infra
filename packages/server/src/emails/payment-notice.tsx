// The mail to a tenant's admins about a payment that needs them (autobuild/SPEC.md Q45.905): money
// came in that is not our sum, or a payer's bank asks for the money back or has decided. Sent by
// the job `payments.tell` where the tenant has no notification centre. Texts come from the catalog
// namespace `paymentMail`. It names the workspace, the payment's id and the last day, and no payer,
// address or sum: those are in Stripe, where the admin has to look.
import { Text } from 'react-email';
import { EmailLayout, mutedStyle, textStyle } from './layout.tsx';
import { emailText } from './text.ts';

export type PaymentNoticeMailKind = 'differs' | 'dispute_open' | 'dispute_won' | 'dispute_lost';

export interface PaymentNoticeEmailProps {
  kind: PaymentNoticeMailKind;
  /** The workspace's name. */
  workspace: string;
  paymentId: string;
  /** The last day to answer, `YYYY-MM-DD` in UTC; null: the sentence with it is left out. */
  day?: string | null;
  lang?: string;
}

/** The parts every kind has beside its subject. */
type Part = 'preview' | 'heading' | 'intro' | 'action';

const values = (props: PaymentNoticeEmailProps): Record<string, string> => ({
  workspace: props.workspace,
  payment: props.paymentId,
  day: props.day ?? '',
});

/** The text of a part of the mail of `kind`; the catalog keys are written out for the key check. */
function textOf(props: PaymentNoticeEmailProps, part: Part): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'differs':
      return emailText(`paymentMail.differs.${part}`, lang, v);
    case 'dispute_open':
      return emailText(`paymentMail.dispute_open.${part}`, lang, v);
    case 'dispute_won':
      return emailText(`paymentMail.dispute_won.${part}`, lang, v);
    case 'dispute_lost':
      return emailText(`paymentMail.dispute_lost.${part}`, lang, v);
  }
}

export function PaymentNoticeEmail(props: PaymentNoticeEmailProps) {
  const lang = props.lang ?? 'en';
  const v = values(props);
  function t(part: Part): string {
    return textOf(props, part);
  }
  return (
    <EmailLayout lang={lang} dir="ltr" preview={t('preview')} heading={t('heading')}>
      <Text style={textStyle}>{t('intro')}</Text>
      {props.day ? (
        <Text style={textStyle}>{emailText('paymentMail.deadline', lang, v)}</Text>
      ) : null}
      <Text style={textStyle}>{t('action')}</Text>
      <Text style={textStyle}>{emailText('paymentMail.payment', lang, v)}</Text>
      <Text style={mutedStyle}>{emailText('paymentMail.note', lang, v)}</Text>
    </EmailLayout>
  );
}

export function paymentNoticeSubject(props: PaymentNoticeEmailProps): string {
  const lang = props.lang ?? 'en';
  const v = values(props);
  switch (props.kind) {
    case 'differs':
      return emailText('paymentMail.differs.subject', lang, v);
    case 'dispute_open':
      return emailText('paymentMail.dispute_open.subject', lang, v);
    case 'dispute_won':
      return emailText('paymentMail.dispute_won.subject', lang, v);
    case 'dispute_lost':
      return emailText('paymentMail.dispute_lost.subject', lang, v);
  }
}
